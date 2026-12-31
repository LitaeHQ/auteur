// The playhead follows elapsed seconds. Late frames sample the current pose once, never replay a backlog.
#include "runtime/camera_director.h"
#include "engine/builds/b1794606036.h"
#include "runtime/expr_vm.h"
#include "engine/attach.h"
#include "engine/perception.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <memory>

bool ksIsNativeRefused(uint64_t id);
bool ksTimelineCalls(const Json&, Json&, std::string&);
bool ksTimelineCondition(const Json&, bool&, std::string&);

namespace ks {
namespace {
namespace tn = b1794606036::nat;
constexpr uint64_t kNatGetEntityRotation = 0x3CD34B701F635079ull;  // GET_ENTITY_ROTATION
constexpr uint64_t kNatSetEntityRotation = 0x0121BBE16337CEB2ull;  // SET_ENTITY_ROTATION
constexpr uint64_t kNatGetFrameCount = 0x030EFF3E882056A7ull;       // GET_FRAME_COUNT
constexpr char kProvider[] = "runtime.timeline";
constexpr double kCamFallbackWaitMs = 450.0;
constexpr double kCamMaxStartWaitMs = 1000.0;
constexpr double kStartReadbackWaitMs = 2500.0;
// A track "has its effect" while what it moved, read back on the next frame, is within this of where it put it.
// Three bad readings in a row mark it off, three good ones in a row mark it back on.
constexpr double kEffectTolM = 0.35;
constexpr double kEffectTolDeg = 3.0;  // an entity's turn, as one angle: its three numbers can be written in several ways
constexpr int kEffectRun = 3;
// watchView: one line probe from the camera to its aim point every this many frames (only when asked).
constexpr int kViewEvery = 6;
constexpr int kViewFlags = kProbeMap | kProbeVehicles | kProbeObjects | kProbeGlass;

enum PlayState : uint8_t { PS_Starting, PS_Playing, PS_Paused, PS_Completed, PS_Stopped, PS_Failed };
enum TrackKind : uint8_t { TK_Camera, TK_Entity, TK_Attachment, TK_Native, TK_Value };
enum Ease : uint8_t { EaseLinear, EaseSmooth, EaseIn, EaseOut };
enum Channel { X, Y, Z, Pitch, Roll, Yaw, TX, TY, TZ, Fov, Value, Count };
const char* kChannelNames[] = {"x", "y", "z", "pitch", "roll", "yaw", "tx", "ty", "tz", "fov", "value"};
using Values = std::array<double, Count>;

const char* playStateStr(PlayState st) {
    switch (st) {
    case PS_Starting: return "starting";
    case PS_Playing: return "playing";
    case PS_Paused: return "paused";
    case PS_Completed: return "completed";
    case PS_Stopped: return "stopped";
    case PS_Failed: return "failed";
    }
    return "stopped";
}

const char* trackKindStr(TrackKind k) {
    switch (k) {
    case TK_Camera: return "camera";
    case TK_Entity: return "entity";
    case TK_Attachment: return "attachment";
    case TK_Native: return "native";
    case TK_Value: return "value";
    }
    return "value";
}

// The game's own number of this frame (-1: this build cannot say).
int64_t gameFrame() {
    int64_t f = -1;
    return callInt(kNatGetFrameCount, nullptr, 0, &f) ? f : -1;
}

inline Vec3 vectorAt(const double* v, int i) { return {float(v[i]), float(v[i + 1]), float(v[i + 2])}; }

struct Key {
    double at = 0.0;
    expr::Program program;
    Ease ease = EaseLinear;
    bool cut = false;
};

struct Curve {
    std::vector<Key> keys;

    double sample(const expr::EvalContext& ctx, bool spline) const {
        if (keys.size() == 1) return keys[0].program.eval(ctx);
        auto after = std::upper_bound(keys.begin(), keys.end(), ctx.t,
                                      [](double t, const Key& k) { return t < k.at; });
        if (after == keys.begin()) return after->program.eval(ctx);
        auto before = after - 1;
        const double a = before->program.eval(ctx);
        if (after == keys.end() || after->cut) return a;
        const double b = after->program.eval(ctx);
        double u = (ctx.t - before->at) / (after->at - before->at);
        switch (after->ease) {
        case EaseLinear: break;
        case EaseSmooth: u = u * u * (3.0 - 2.0 * u); break;
        case EaseIn: u *= u; break;
        case EaseOut: u *= 2.0 - u; break;
        }
        if (!spline) return a + (b - a) * u;
        // Catmull-Rom. Never borrow tangents across a cut.
        const double p = (before == keys.begin() || before->cut) ? a : (before - 1)->program.eval(ctx);
        const double q = (after + 1 == keys.end() || (after + 1)->cut) ? b : (after + 1)->program.eval(ctx);
        return a + 0.5 * u * ((b - p) + u * ((2.0 * p - 5.0 * a + 4.0 * b - q) + u * (3.0 * (a - b) + q - p)));
    }
};

// What a track's writes did, read back from the game one frame after each write.
struct Effect {
    bool measurable = false;
    const char* method = "";
    const char* why = "";
    bool havePrev = false;
    Vec3 prev{};
    bool turns = false, havePrevRot = false;  // an entity track with rot: how it was turned, degrees
    Vec3 prevRot{};
    double worstDeg = 0;
    int samples = 0, badRun = 0, goodRun = 0, notRendering = 0;
    double worst = 0, worstAt = 0, last = 0, sum = 0, lastAt = 0, runStart = -1;
    bool off = false, offNotRendering = false;
    double offSince = -1, firstOffAt = -1, offTotal = 0;
    std::vector<std::pair<double, double>> spans;  // closed spans without effect (at most 8 kept)

    void record(double err, bool bad, bool rendering, double t) {
        ++samples;
        sum += err;
        last = err;
        lastAt = t;
        if (!rendering) ++notRendering;
        if (err > worst) { worst = err; worstAt = t; }
        if (bad) {
            goodRun = 0;
            if (badRun++ == 0) runStart = t;
            if (!off && badRun >= kEffectRun) {
                off = true;
                offNotRendering = !rendering;
                offSince = runStart;
                if (firstOffAt < 0) firstOffAt = runStart;
            }
        } else {
            badRun = 0;
            if (off && ++goodRun >= kEffectRun) {
                off = false;
                close(t);
            }
        }
    }
    void close(double t) {
        offTotal += std::max(0.0, t - offSince);
        if (spans.size() < 8) spans.emplace_back(offSince, t);
    }
};

// A cut the playhead passed: the rendered camera read in the frame that sent the new pose (it still shows the last
// picture before the cut) and in the next one (the first picture after it), with the game's numbers of both frames.
struct CutSeen {
    double at = 0, sentAt = 0, afterMs = 0;  // afterMs: how long after `at` the pose was sent
    double stepMs = 0;                       // how long the frame was that passed `at`
    Vec3 before{}, after{};
    int64_t frameBefore = -1, frameAfter = -1;
    double off = 0;                          // from where the new pose was asked for to where the camera then was
    bool closed = false;
};

// watchView: the camera's line to its aim point, probed every kViewEvery frames.
struct ViewWatch {
    bool on = false, blockedNow = false;
    int counter = 0, checks = 0, blocked = 0;
    struct Span { double from = 0, to = 0; std::string by, kind; Vec3 pos{}; };
    std::vector<Span> spans;  // at most 8
};

struct Track {
    std::string name;
    TrackKind kind = TK_Value;
    const char* last = "pending";
    std::string error;
    std::array<Curve, Count> curves;
    Values values{}, initial{};
    uint16_t channelMask = 0;
    uint32_t inputMask = 0;
    bool spline = false, clamped = false, written = false, ended = false, failed = false;
    Ent entity{}, follow{}, aim{};
    int followBone = -1, aimBone = -1;
    int followSlot = -1, aimSlot = -1;  // input snapshot slot when sharing an input entity
    AttachSpec attachment{};
    // Pre-decoded fast path for generic native scalar tracks (zero JSON/heap allocs per frame)
    Json steps;
    uint64_t nativeId = 0;
    uint64_t nativeArgs[32]{};
    int nativeArgCount = 0;
    int slot = -1;
    bool integer = false;
    bool nativeDirect = false;
    std::vector<Ent> watchEnts;
    double at = 0;
    int writes = 0;
    double endedAt = -1;  // playhead seconds when the track stopped (failed)
    Effect effect;
    ViewWatch view;
    Vec3 lastAim{};
    bool haveAim = false;
    std::vector<double> cutTimes;
    std::vector<CutSeen> cuts;  // the last 16

    inline bool has(int i) const { return (channelMask & (1u << i)) != 0; }
};

struct Cue {
    double at = 0;
    Json condition, steps, args, result;
    std::string op, pending, error;
    int count = 0;
    bool fired = false, failed = false;
    double firedAt = 0, firedClockMs = -1;
    int64_t firedFrame = -1;
};

struct Sequence {
    int conn = -1;
    uint64_t gen = 0;
    std::string script;  // the mark of the script that started it ("": the client gave none)
    std::string id, error;
    PlayState state = PS_Playing;
    bool loop = false, camera = false, dirty = true, triedCamFallback = false;
    bool hold = false, holding = false;  // hold: keep the camera on the last pose after completing, until stop
    double duration = 0, origin = 0, time = 0, last = 0, totalUs = 0, peakUs = 0;
    // QueryPerformanceCounter milliseconds (the clock of process.hrtime and of capture frames' clockMs): realMs(), while
    // origin and time count nowMs(), which stands still in a pause of the game.
    double requestedClockMs = 0, playingClockMs = -1, endedClockMs = -1, releasedClockMs = -1;
    std::string endedBy;
    int cycles = 0, ticks = 0, skips = 0, samples = 0, playSamples = 0;
    size_t cursor = 0;
    int64_t sentFrame = -1;  // the camera pose last sent, and the game frame it was sent in
    Vec3 sentPos{};
    std::vector<Track> tracks;
    std::vector<Cue> cues;
    expr::CompileEnv env;
    std::vector<Ent> entities;
    std::vector<expr::EntSnapshot> snapshots;
    std::vector<double> params;
    std::vector<double> regs;

    bool active() const { return state == PS_Playing || state == PS_Paused || state == PS_Starting; }
};

std::unique_ptr<Sequence> g_current;
EndedScripts g_dead;  // scripts that died: a timeline of theirs is ended, and none is started any more
int g_serial = 0;

// Per-frame entity existence cache (stack-allocated, zero heap overhead) to avoid redundant DOES_ENTITY_EXIST calls.
struct FrameAliveCache {
    Ent ents[32]{};
    bool alive[32]{};
    int count = 0;

    bool check(Ent e) {
        for (int i = 0; i < count; ++i) {
            if (ents[i] == e) return alive[i];
        }
        const bool ok = entityExists(e);
        if (count < 32) {
            ents[count] = e;
            alive[count] = ok;
            ++count;
        }
        return ok;
    }
    void record(Ent e, bool ok) {
        if (count < 32) {
            ents[count] = e;
            alive[count] = ok;
            ++count;
        }
    }
};

bool anchor(Ent e, int bone, Vec3& p, FrameAliveCache* cache = nullptr) {
    if (cache ? !cache->check(e) : !entityExists(e)) return false;
    if (bone >= 0) return readEntityBoneWorldPos(e, bone, {}, p);
    uint64_t a[3] = {e.a, e.b, 0};
    return callVec3(tn::kGetEntityCoords, a, 3, &p);
}

// The angle of the one turn between two rotations in degrees, order 2.
double degreesApart(const Vec3& a, const Vec3& b) {
    const auto matrix = [](const Vec3& r, double m[3][3]) {
        const double x = r.x * expr::kDegToRadD, y = r.y * expr::kDegToRadD, z = r.z * expr::kDegToRadD;
        const double cx = std::cos(x), sx = std::sin(x), cy = std::cos(y), sy = std::sin(y), cz = std::cos(z), sz = std::sin(z);
        const double v[3][3] = {{cz * cy - sz * sx * sy, -sz * cx, cz * sy + sz * sx * cy}, {sz * cy + cz * sx * sy, cz * cx, sz * sy - cz * sx * cy}, {-cx * sy, sx, cx * cy}};
        std::copy_n(&v[0][0], 9, &m[0][0]);
    };
    double p[3][3], q[3][3], sum = 0;
    matrix(a, p);
    matrix(b, q);
    for (int i = 0; i < 3; ++i) for (int k = 0; k < 3; ++k) sum += (p[i][k] - q[i][k]) * (p[i][k] - q[i][k]);
    return 2.0 * std::asin(std::min(1.0, std::sqrt(sum / 8.0))) * expr::kRadToDegD;
}
// The game answers in radians, the simulator in degrees.
bool readTurnDeg(Ent e, Vec3& rot) {
    const uint64_t a[3] = {e.a, e.b, 2};
    if (!callVec3(kNatGetEntityRotation, a, 3, &rot)) return false;
    if (!simAdapter()) rot = {float(rot.x * expr::kRadToDegD), float(rot.y * expr::kRadToDegD), float(rot.z * expr::kRadToDegD)};
    return true;
}

// sentPos: the world position the write asked for (camera, or an entity track with pos), for the next frame's readback.
bool send(const Sequence& s, Track& tr, const double* v, std::string& err, FrameAliveCache* cache = nullptr,
          Vec3* sentPos = nullptr, Vec3* sentRot = nullptr) {
    if (tr.kind == TK_Value) return true;
    auto alive = [&](Ent e) { return cache ? cache->check(e) : entityExists(e); };
    Vec3 pos = vectorAt(v, X), rot = vectorAt(v, Pitch);
    if (tr.kind == TK_Camera) {
        Vec3 aim = vectorAt(v, TX), base{};
        if (tr.follow.valid()) {
            if (tr.followSlot >= 0) {
                const auto& snap = s.snapshots[size_t(tr.followSlot)];
                if (snap.alive == 0.0) { err = "follow entity disappeared"; return false; }
                base = {float(snap.x), float(snap.y), float(snap.z)};
            } else if (!anchor(tr.follow, tr.followBone, base, cache)) {
                err = "follow entity disappeared";
                return false;
            }
            pos = {pos.x + base.x, pos.y + base.y, pos.z + base.z};
        }
        if (tr.aim.valid()) {
            if (tr.aimSlot >= 0) {
                const auto& snap = s.snapshots[size_t(tr.aimSlot)];
                if (snap.alive == 0.0) { err = "aim entity disappeared"; return false; }
                base = {float(snap.x), float(snap.y), float(snap.z)};
            } else if (!anchor(tr.aim, tr.aimBone, base, cache)) {
                err = "aim entity disappeared";
                return false;
            }
            aim = {aim.x + base.x, aim.y + base.y, aim.z + base.z};
        }
        if (!camDirectorApplyPose(pos, tr.has(TX) || tr.aim.valid(), aim, rot, float(v[Fov]), rot.y, &tr.clamped)) {
            err = "camera unavailable";
            return false;
        }
        tr.haveAim = tr.has(TX) || tr.aim.valid();
        tr.lastAim = aim;
        if (sentPos) *sentPos = pos;
        return true;
    }
    if (tr.kind == TK_Native) {
        for (const Ent& we : tr.watchEnts) {
            if (!alive(we)) { err = "entity disappeared"; return false; }
        }
        if (tr.nativeDirect) {
            tr.nativeArgs[tr.slot] = tr.integer ? uint64_t(int64_t(std::llround(v[Value]))) : fCell(float(v[Value]));
            if (!callVoid(tr.nativeId, tr.nativeArgs, tr.nativeArgCount)) {
                err = "native call faulted";
                return false;
            }
            return true;
        }
        auto& step = tr.steps.a.back();
        auto& args = const_cast<Json&>(*step.get("args"));
        args.a[size_t(tr.slot)] = tr.integer ? Json(std::round(v[Value])) : Json::object().set("f", v[Value]);
        Json result;
        return ksTimelineCalls(tr.steps, result, err);
    }
    if (!alive(tr.entity)) { err = "entity disappeared"; return false; }
    if (tr.kind == TK_Attachment) {
        if (!alive(tr.attachment.parent)) { err = "attachment parent disappeared"; return false; }
        tr.attachment.offset = pos;
        tr.attachment.rotDeg = rot;
        attachApply(tr.attachment);
        return true;
    }
    if (tr.has(X)) {
        uint64_t a[8] = {tr.entity.a, tr.entity.b, 0, 0, 0, 0, 0, fCell(-1.0f)};
        packVec3(pos, a[2], a[3]);
        if (!callVoid(tn::kSetEntityCoordsNoOffset, a, 8)) { err = "SET_ENTITY_COORDS_NO_OFFSET faulted"; return false; }
        if (sentPos) *sentPos = pos;
    }
    if (tr.has(Pitch) || tr.has(Roll) || tr.has(Yaw)) {
        // Language and keyframes speak degrees; SET_ENTITY_ROTATION takes radians.
        const Vec3 rotRad{float(rot.x * expr::kDegToRadD), float(rot.y * expr::kDegToRadD), float(rot.z * expr::kDegToRadD)};
        uint64_t a[6] = {tr.entity.a, tr.entity.b, 0, 0, 2, 0};
        packVec3(rotRad, a[2], a[3]);
        if (!callVoid(kNatSetEntityRotation, a, 6)) { err = "SET_ENTITY_ROTATION faulted"; return false; }
        if (sentRot) *sentRot = rot;
    }
    return true;
}

void failTrack(Sequence& s, Track& tr, const std::string& reason) {
    tr.ended = true;
    tr.endedAt = s.time;
    tr.failed = true;
    tr.last = "failed";
    tr.error = reason;
    if (tr.kind == TK_Camera) {
        camDirectorReleaseIfOwner(s.id);
        if (s.releasedClockMs < 0) s.releasedClockMs = realMs();
    }
}

void releaseCamera(Sequence& s) {
    if (s.camera) {
        camDirectorReleaseIfOwner(s.id);
        if (s.releasedClockMs < 0) s.releasedClockMs = realMs();
    }
    s.holding = false;
}

void finish(Sequence& s, PlayState state) {
    if (!s.active()) return;
    s.state = state;
    s.endedClockMs = realMs();
    if (s.endedBy.empty()) s.endedBy = playStateStr(state);
    for (auto& tr : s.tracks) {
        if (tr.view.blockedNow && !tr.view.spans.empty()) tr.view.spans.back().to = s.time;
    }
    for (auto& cue : s.cues) {
        if (!cue.pending.empty()) {
            cancelRuntimeOp(cue.pending);
            cue.pending.clear();
        }
    }
    for (auto i = s.tracks.rbegin(); i != s.tracks.rend(); ++i) {
        if (!i->written || i->kind == TK_Camera || i->kind == TK_Value) continue;
        // Do not try to restore an entity that already vanished.
        if (i->failed) {
            if ((i->kind == TK_Entity || i->kind == TK_Attachment) && !entityExists(i->entity)) continue;
            if (i->kind == TK_Attachment && !entityExists(i->attachment.parent)) continue;
            if (i->kind == TK_Native) {
                bool gone = false;
                for (const Ent& we : i->watchEnts) if (!entityExists(we)) { gone = true; break; }
                if (gone) continue;
            }
        }
        std::string err;
        if (send(s, *i, i->initial.data(), err)) {
            if (!i->failed) i->last = "restore dispatched";
        } else {
            i->last = "restore failed";
            if (!s.error.empty()) s.error += "; ";
            s.error += "restore failed for " + i->name + ": " + err;
        }
    }
    // hold: a completed shot stays on its last pose (a capture still running sees the shot, not the game's camera)
    if (state == PS_Completed && s.hold && s.camera) s.holding = true;
    else releaseCamera(s);
}

int findInputSlot(const Sequence& s, Ent e) {
    for (size_t i = 0; i < s.entities.size(); ++i) {
        if (s.entities[i] == e) return int(i);
    }
    return -1;
}

bool parseTrack(Sequence& s, const Json& j, Track& tr, std::string& err) {
    auto fail = [&](const std::string& why) { err = tr.name + ": " + why; return false; };
    const std::string kindStr = j.str("kind");
    tr.name = j.str("name", kindStr.c_str());
    tr.spline = j.boolean("spline", false);
    if (kindStr == "camera") tr.kind = TK_Camera;
    else if (kindStr == "entity") tr.kind = TK_Entity;
    else if (kindStr == "attachment") tr.kind = TK_Attachment;
    else if (kindStr == "native") tr.kind = TK_Native;
    else if (kindStr == "value") tr.kind = TK_Value;
    else return fail("unknown track kind \"" + kindStr + "\" (use camera, entity, attachment, native or value)");

    if (tr.name.empty() || s.env.entities.count(tr.name)) return fail("give the track a distinct name");
    const auto* keys = j.get("keys");
    if (!keys || keys->a.empty() || keys->a.size() > 128) return fail("supply 1-128 keys");
    double previous = -1.0;
    for (const auto& k : keys->a) {
        const double at = k.num("at", 0);
        const std::string easeStr = k.str("ease", "linear");
        if (at < 0 || at > s.duration || at <= previous) return fail("key times must increase within duration");
        Ease ease = EaseLinear;
        if (easeStr == "linear") ease = EaseLinear;
        else if (easeStr == "smooth") ease = EaseSmooth;
        else if (easeStr == "in") ease = EaseIn;
        else if (easeStr == "out") ease = EaseOut;
        else return fail("ease must be linear, smooth, in or out");
        previous = at;
        bool any = false;
        for (int i = 0; i < Count; ++i) {
            const auto* val = k.get(kChannelNames[i]);
            if (!val) continue;
            Key key{at, {}, ease, k.boolean("cut", false)};
            if (val->isNum()) {
                if (!std::isfinite(val->n)) return fail("non-finite keyframe value");
                key.program = expr::Program::literal(val->n);
            } else if (val->isStr()) {
                if (!expr::compile(val->s, s.env, key.program, err)) return false;
                tr.inputMask |= key.program.entMask;
            } else {
                return fail(std::string(kChannelNames[i]) + " must be a number or expression string");
            }
            tr.curves[i].keys.push_back(std::move(key));
            tr.channelMask |= uint16_t(1u << i);
            any = true;
        }
        if (!any) return fail("empty key");
    }
    if (tr.has(X) != tr.has(Y) || tr.has(X) != tr.has(Z) || tr.has(TX) != tr.has(TY) || tr.has(TX) != tr.has(TZ))
        return fail("position and target require three components");

    if (tr.kind == TK_Camera) {
        if (s.camera || !tr.has(X)) return fail("use one camera track with pos");
        s.camera = true;
        for (const Key& k : tr.curves[X].keys) if (k.cut && k.at > 0) tr.cutTimes.push_back(k.at);
        tr.initial[Fov] = 50.0;
        if (j.has("follow") && !parseReqEnt(j, "follow", tr.follow, err)) return false;
        if (j.has("aim") && !parseReqEnt(j, "aim", tr.aim, err)) return false;
        if (j.has("followBone")) tr.followBone = resolvePedBoneId(*j.get("followBone"));
        if (j.has("bone")) tr.aimBone = resolvePedBoneId(*j.get("bone"));
        if ((tr.has(TX) || tr.aim.valid()) && (tr.has(Pitch) || tr.has(Yaw))) return fail("choose target or rot");
        tr.view.on = j.boolean("watchView", false);
        if (tr.view.on && !(tr.has(TX) || tr.aim.valid())) return fail("watchView needs aim or target keys");
        tr.effect.measurable = hasNative(tn::kGetFinalRenderedCamCoord);
        tr.effect.method = "GET_FINAL_RENDERED_CAM_COORD and IS_CAM_RENDERING, one frame after each pose";
        tr.effect.why = "this build has no GET_FINAL_RENDERED_CAM_COORD";
        if (tr.follow.valid() && tr.followBone < 0) {
            tr.followSlot = findInputSlot(s, tr.follow);
            if (tr.followSlot >= 0) {
                s.env.entityNeeds[size_t(tr.followSlot)] |= expr::NEED_POS;
                tr.inputMask |= (1u << tr.followSlot);
            }
        }
        if (tr.aim.valid() && tr.aimBone < 0) {
            tr.aimSlot = findInputSlot(s, tr.aim);
            if (tr.aimSlot >= 0) {
                s.env.entityNeeds[size_t(tr.aimSlot)] |= expr::NEED_POS;
                tr.inputMask |= (1u << tr.aimSlot);
            }
        }
    } else if (tr.kind == TK_Entity || tr.kind == TK_Attachment) {
        if (!parseReqEnt(j, "entity", tr.entity, err) || !entityExists(tr.entity)) return fail("entity missing");
        Vec3 pos{}, rot{};
        if (tr.kind == TK_Attachment) {
            std::vector<std::string> warnings;
            if (!j.has("offset") || !j.has("rotDeg")) return fail("provide original offset and rot for restoration");
            if (!parseAttachRequest(j, tr.attachment, warnings, err) || !resolveAttachBone(tr.attachment, err)) return false;
            if (!warnings.empty()) return fail(warnings.front());
            if (!attachRead(tr.attachment).toParent) return fail("attach child to parent before starting");
            pos = tr.attachment.offset;
            rot = tr.attachment.rotDeg;
        } else {
            if (!tr.has(X) && !tr.has(Pitch) && !tr.has(Roll) && !tr.has(Yaw)) return fail("entity track needs pos or rot");
            if (tr.has(X) && (!hasNative(tn::kSetEntityCoordsNoOffset) || !anchor(tr.entity, -1, pos))) return fail("position unavailable");
            if (tr.has(Pitch) || tr.has(Yaw) || tr.has(Roll)) {
                if (!hasNative(kNatSetEntityRotation) || !hasNative(kNatGetEntityRotation) ||
                    !readTurnDeg(tr.entity, rot)) return fail("rotation unavailable");
            }
        }
        tr.initial = {pos.x, pos.y, pos.z, rot.x, rot.y, rot.z};
        if (tr.kind == TK_Entity) {
            tr.effect.measurable = true;
            tr.effect.turns = tr.has(Pitch) || tr.has(Roll) || tr.has(Yaw);
            tr.effect.method = !tr.effect.turns ? "GET_ENTITY_COORDS one frame after each write" : tr.has(X) ? "GET_ENTITY_COORDS and GET_ENTITY_ROTATION one frame after each write"
                                                                                                              : "GET_ENTITY_ROTATION one frame after each write";
        } else {
            tr.effect.why = "an attachment's offset is in its parent's space and is not read back";
        }
    } else if (tr.kind == TK_Native) {
        const auto* steps = j.get("steps");
        if (!steps || steps->a.size() != 1 || !steps->a.front().get("args") || !j.has("restore"))
            return fail("provide one native with a numeric restore value");
        const Json& step = steps->a.front();
        if (step.str("op") != "call" || step.boolean("unsafe", false))
            return fail("native track accepts only one ordinary native call");
        const auto* args = step.get("args");
        if (!args || !args->isArr() || args->a.size() > 32) return fail("native call must have at most 32 argument cells");
        tr.slot = int(j.num("slot", -1));
        tr.integer = j.boolean("integer", false);
        if (tr.slot < 0 || size_t(tr.slot) >= args->a.size()) return fail("bad argument index");
        if (!parseCell(step.str("id"), tr.nativeId) || !tr.nativeId || !hasNative(tr.nativeId))
            return fail("native unavailable in this build");
        if (ksIsNativeRefused(tr.nativeId)) return fail("native is refused in this build");
        tr.steps = *steps;
        tr.nativeArgCount = int(args->a.size());
        tr.nativeDirect = true;
        for (size_t ai = 0; ai < args->a.size(); ++ai) {
            if (int(ai) == tr.slot) { tr.nativeArgs[ai] = 0; continue; }
            const Json& el = args->a[ai];
            uint64_t cell = 0;
            if (el.isStr() && parseCell(el.s, cell)) tr.nativeArgs[ai] = cell;
            else if (el.isNum()) tr.nativeArgs[ai] = uint64_t(int64_t(std::llround(el.n)));
            else if (el.t == Json::Bool) tr.nativeArgs[ai] = el.b ? 1ull : 0ull;
            else if (el.isObj() && el.has("f")) tr.nativeArgs[ai] = fCell(float(el.num("f", 0)));
            else { tr.nativeDirect = false; break; }
        }
        if (const auto* watch = j.get("watchEntities")) {
            if (watch->isArr()) {
                for (const auto& w : watch->a) {
                    Ent we{};
                    if (w.isStr() && parseEntStr(w.s, we) && we.valid()) {
                        if (!entityExists(we)) return fail("watched entity missing");
                        tr.watchEnts.push_back(we);
                    }
                }
            }
        }
        tr.initial[Value] = j.num("restore", 0);
        tr.effect.why = "a native track's effect has no general readback";
    }
    if (tr.kind == TK_Value) tr.effect.why = "a value track only computes";

    if ((tr.kind == TK_Value || tr.kind == TK_Native) != tr.has(Value))
        return fail("value required only on scalar or native tracks");
    for (int i = 0; i < Count; ++i) {
        if (tr.has(i) && tr.kind != TK_Camera && (i >= TX && i < Value)) return fail("target and fov need a camera");
        if (!s.env.trackRegs.emplace(tr.name + "." + kChannelNames[i], uint16_t(s.regs.size())).second)
            return fail("duplicate track name");
        s.regs.push_back(tr.initial[i]);
    }
    tr.values = tr.initial;
    return true;
}

bool fire(Sequence& s, Cue& c) {
    if (c.failed) return true;
    std::string cueErr;
    if (!c.pending.empty()) {
        if (!pollRuntimeOp(c.pending, c.result, cueErr)) return true;
        c.pending.clear();
    } else {
        if (c.fired || s.time < c.at) return true;
        bool truth = true;
        if (!c.condition.isNull() && !ksTimelineCondition(c.condition, truth, cueErr)) {
            c.failed = true;
            c.error = cueErr.empty() ? "cue condition failed" : cueErr;
            if (!s.error.empty()) s.error += "; ";
            s.error += c.error;
            return false;
        }
        if (!truth) return true;
        c.fired = true;
        c.firedAt = s.time;
        c.firedClockMs = realMs();
        c.firedFrame = gameFrame();
        ++c.count;
        if (c.op.empty()) {
            if (!ksTimelineCalls(c.steps, c.result, cueErr)) {
                c.failed = true;
                c.error = cueErr.empty() ? "cue call failed" : cueErr;
                if (!s.error.empty()) s.error += "; ";
                s.error += c.error;
                return false;
            }
            return true;
        }
        c.result = dispatchRuntimeOp(c.op, c.args, s.conn, s.gen, cueErr);
        c.pending = c.result.str("_asyncOpId");
        if (!c.pending.empty()) return true;
    }
    if (!cueErr.empty() || !c.result.boolean("ok", true)) {
        c.failed = true;
        c.error = !cueErr.empty() ? cueErr : c.result.str("reason", "cue failed");
        if (!s.error.empty()) s.error += "; ";
        s.error += c.error;
        return false;
    }
    return true;
}

// Reads back where the track's previous write left the thing it moves (the game applies a camera pose or a position
// on the frame it was asked for, so one frame later the rendered camera / the entity shows whether it held).
void measure(Sequence& s, Track& tr, FrameAliveCache& cache, int64_t frame) {
    Effect& e = tr.effect;
    if (!e.measurable || (!e.havePrev && !e.havePrevRot)) return;
    Vec3 got{}, turn{};
    double offDeg = 0;
    bool rendering = true;
    if (tr.kind == TK_Camera) {
        rendering = camDirectorIsRendering();
        if (!callVec3(tn::kGetFinalRenderedCamCoord, nullptr, 0, &got)) return;
    } else {
        if (!cache.check(tr.entity)) return;
        uint64_t a[3] = {tr.entity.a, tr.entity.b, 0};
        if (e.havePrev && !callVec3(tn::kGetEntityCoords, a, 3, &got)) return;
        if (e.havePrevRot) {
            if (!readTurnDeg(tr.entity, turn)) return;
            offDeg = degreesApart(turn, e.prevRot);
            e.worstDeg = std::max(e.worstDeg, offDeg);
        }
    }
    const double err = e.havePrev ? dist3(got, e.prev) : 0.0;
    if (e.havePrev && !tr.cuts.empty() && !tr.cuts.back().closed) {
        CutSeen& c = tr.cuts.back();
        c.after = got;
        c.frameAfter = frame;
        c.off = err;
        c.closed = true;
    }
    for (const double at : tr.cutTimes) {
        if (!e.havePrev || !(s.last < at && s.time >= at) || s.state != PS_Playing) continue;
        if (tr.cuts.size() >= 16) tr.cuts.erase(tr.cuts.begin());
        CutSeen c;
        c.at = at;
        c.sentAt = s.time;
        c.afterMs = (s.time - at) * 1000.0;
        c.stepMs = (s.time - s.last) * 1000.0;
        c.before = got;
        c.frameBefore = frame;
        tr.cuts.push_back(c);
    }
    e.record(err, !rendering || err > kEffectTolM || offDeg > kEffectTolDeg, rendering, s.time);
}

// watchView: is the camera's line to its aim point clear? One probe every kViewEvery frames, never past the budget.
void watchView(Sequence& s, Track& tr, Vec3 camPos, double deadline) {
    ViewWatch& w = tr.view;
    if (++w.counter < kViewEvery || nowMs() > deadline - 0.25) return;
    w.counter = 0;
    const float d = dist3(camPos, tr.lastAim);
    if (d < 0.6f) return;
    // Stop short of the aim point, so the target's own collision and the ground it stands on are not counted.
    const float k = (d - 0.45f) / d;
    const Vec3 to{camPos.x + (tr.lastAim.x - camPos.x) * k, camPos.y + (tr.lastAim.y - camPos.y) * k,
                  camPos.z + (tr.lastAim.z - camPos.z) * k};
    RayHit h;
    if (!raycast(camPos, to, kViewFlags, tr.aim, h, nullptr) || !h.answered) return;
    ++w.checks;
    if (!h.hit) {
        if (w.blockedNow && !w.spans.empty()) w.spans.back().to = s.time;
        w.blockedNow = false;
        return;
    }
    ++w.blocked;
    if (w.blockedNow) {
        if (!w.spans.empty()) w.spans.back().to = s.time;
        return;
    }
    w.blockedNow = true;
    if (w.spans.size() >= 8) return;
    ViewWatch::Span sp;
    sp.from = sp.to = s.time;
    sp.pos = h.pos;
    if (h.entity.valid() && entityExists(h.entity)) {
        sp.kind = entityKind(h.entity);
        sp.by = ledgerIdOf(h.entity);
    } else {
        sp.kind = "map";
    }
    w.spans.push_back(std::move(sp));
}

bool sample(Sequence& s, double deadline) {
    FrameAliveCache aliveCache;
    uint32_t deadMask = 0;
    for (size_t i = 0; i < s.entities.size(); ++i) {
        const uint8_t need = s.env.entityNeeds[i];
        if (!need) continue;
        const Ent e = s.entities[i];
        auto& p = s.snapshots[i];
        const bool isAlive = aliveCache.check(e);
        p.alive = isAlive ? 1.0 : 0.0;
        if (!isAlive) {
            if (need & ~expr::NEED_ALIVE) deadMask |= (1u << i);
            continue;
        }
        uint64_t a[3] = {e.a, e.b, 0};
        float f = 0;
        if (need & expr::NEED_POS) {
            Vec3 v{};
            if (!callVec3(tn::kGetEntityCoords, a, 3, &v)) { deadMask |= (1u << i); continue; }
            p.x = v.x; p.y = v.y; p.z = v.z;
        }
        if (need & expr::NEED_HEADING) {
            if (!callFloat(tn::kGetEntityHeading, a, 2, &f)) { deadMask |= (1u << i); continue; }
            p.headingDeg = f * expr::kRadToDegD;
            p.rx = p.fy = std::cos(f);
            p.ry = std::sin(f);
            p.fx = -p.ry;
        }
        if (need & expr::NEED_SPEED) {
            if (!callFloat(tn::kGetEntitySpeed, a, 2, &f)) { deadMask |= (1u << i); continue; }
            p.speedMs = f;
        }
    }

    expr::EvalContext ctx;
    ctx.t = s.time;
    ctx.dt = std::max(0.0, s.time - s.last);
    ctx.frame = double(s.samples);
    ctx.progress = s.time / s.duration;
    ctx.ents = s.snapshots.data();
    ctx.entCount = s.entities.size();
    ctx.params = s.params.data();
    ctx.paramCount = s.params.size();
    ctx.trackRegs = s.regs.data();
    ctx.trackRegCount = s.regs.size();

    // Evaluate in declaration order. References only resolve to earlier tracks.
    for (size_t n = 0; n < s.tracks.size(); ++n) {
        Track& tr = s.tracks[n];
        if (tr.ended) continue;
        if ((tr.inputMask & deadMask) != 0) {
            failTrack(s, tr, "input entity disappeared");
            continue;
        }
        double* regBase = s.regs.data() + n * Count;
        for (int i = 0; i < Count; ++i) {
            if (!tr.has(i)) continue;
            const double v = tr.curves[i].sample(ctx, tr.spline && i <= Z);
            if (!std::isfinite(v) || std::fabs(v) > 1e8) {
                failTrack(s, tr, "invalid expression result");
                break;
            }
            regBase[i] = v;
        }
    }

    const int64_t frame = s.camera ? gameFrame() : -1;
    const size_t work = s.tracks.size() + s.cues.size();
    for (size_t n = 0; n < work; ++n) {
        if (n > 0 && nowMs() >= deadline) { ++s.skips; return true; }
        const size_t i = s.cursor;
        s.cursor = (i + 1) % work;
        if (i >= s.tracks.size()) {
            if (s.state != PS_Starting) fire(s, s.cues[i - s.tracks.size()]);
            continue;
        }
        Track& tr = s.tracks[i];
        if (tr.ended) continue;
        const double* regBase = s.regs.data() + i * Count;
        const bool live = s.state == PS_Playing || s.state == PS_Paused;
        if (live) measure(s, tr, aliveCache, frame);
        std::string trackErr;
        Vec3 sent{NAN, NAN, NAN}, sentRot{NAN, NAN, NAN};
        if (!send(s, tr, regBase, trackErr, &aliveCache, &sent, &sentRot)) {
            failTrack(s, tr, trackErr.empty() ? "entity or camera unavailable" : trackErr);
            continue;
        }
        if (tr.kind == TK_Camera) { s.sentFrame = frame; s.sentPos = sent; }
        if (tr.effect.measurable) {
            tr.effect.havePrev = live && std::isfinite(sent.x);
            tr.effect.prev = sent;
            tr.effect.havePrevRot = live && tr.effect.turns && std::isfinite(sentRot.x);
            tr.effect.prevRot = sentRot;
        }
        if (tr.view.on && live && tr.haveAim && std::isfinite(sent.x)) watchView(s, tr, sent, deadline);
        std::copy_n(regBase, Count, tr.values.begin());
        tr.written = true;
        tr.at = s.time;
        tr.last = (tr.kind == TK_Value) ? "computed" : "dispatched";
        ++tr.writes;
    }

    s.last = s.time;
    ++s.samples;
    if (s.state == PS_Playing) ++s.playSamples;
    s.dirty = false;

    // If every track failed and no cues remain pending/unfired, end the timeline with the failure reason.
    if (!s.tracks.empty()) {
        bool anyAliveTrack = false;
        std::string firstErr;
        for (const auto& tr : s.tracks) {
            if (!tr.failed) anyAliveTrack = true;
            else if (firstErr.empty()) firstErr = tr.name + ": " + tr.error;
        }
        if (!anyAliveTrack) {
            bool anyActiveCue = false;
            for (const auto& c : s.cues) if (!c.fired && !c.failed) anyActiveCue = true;
            if (!anyActiveCue) {
                if (s.error.empty()) s.error = firstErr;
                return false;
            }
        }
    }
    return true;
}

void advance(Sequence& s, double now, double deadline) {
    if (s.state == PS_Starting) {
        if (!camDirectorIsRendering()) {
            const double waited = now - s.origin;
            if (!s.triedCamFallback && waited >= kCamFallbackWaitMs) {
                s.triedCamFallback = true;
                if (camDirectorTryFallback()) {
                    sample(s, deadline);
                }
            }
            if (waited > kCamMaxStartWaitMs) {
                s.error = "camera did not render";
                finish(s, PS_Failed);
            }
            return;
        }
        s.state = PS_Playing;
        s.origin = now;
        s.playingClockMs = realMs();
    }
    if (s.state == PS_Playing) s.time = std::min(s.duration, (now - s.origin) / 1000.0);
    if (!sample(s, deadline)) {
        if (s.error.empty()) s.error = "timeline failed";
        finish(s, PS_Failed);
        return;
    }
    if (s.time < s.duration || s.state == PS_Paused) return;
    for (const auto& c : s.cues) {
        if (c.failed) continue;
        if (!c.pending.empty() || (!c.fired && c.condition.isNull())) return;
    }
    if (!s.loop) { finish(s, PS_Completed); return; }
    ++s.cycles;
    s.origin = now;
    s.time = s.last = 0;
    for (auto& c : s.cues) { c.fired = false; c.failed = false; c.error.clear(); }
}

void tick(double deadline) {
    if (!g_current || !g_current->active()) return;
    Sequence& s = *g_current;
    if (s.state == PS_Paused && !s.dirty) return;
    const double start = nowMs();
    if (deadline - start < 0.08) { ++s.skips; return; }
    advance(s, start, std::min(deadline, start + 0.75));
    const double us = (nowMs() - start) * 1000.0;
    s.totalUs += us;
    s.peakUs = std::max(s.peakUs, us);
    ++s.ticks;
}


double r3(double v) { return std::round(v * 1000.0) / 1000.0; }
Json vec3j(Vec3 p) { return Json::array().push(r3(p.x)).push(r3(p.y)).push(r3(p.z)); }
std::string secs(double t) {
    char b[32];
    snprintf(b, sizeof b, "%.1f s", t);
    return b;
}
std::string metres(double m) {
    char b[32];
    snprintf(b, sizeof b, "%.2f m", m);
    return b;
}

Json effectJson(const Sequence& s, const Track& t, std::vector<std::string>& problems) {
    const Effect& e = t.effect;
    if (!e.measurable) return Json::object().set("measured", false).set("why", e.why);
    Json spans = Json::array();
    for (const auto& sp : e.spans) spans.push(Json::array().push(r3(sp.first)).push(r3(sp.second)));
    if (e.off) spans.push(Json::array().push(r3(e.offSince)).push(r3(s.time)));
    const double offFor = e.offTotal + (e.off ? std::max(0.0, s.time - e.offSince) : 0.0);
    Json j = Json::object()
                 .set("measured", true)
                 .set("method", e.method)
                 .set("toleranceM", kEffectTolM)
                 .set("samples", e.samples)
                 .set("worstM", r3(e.worst))
                 .set("worstAtS", r3(e.worstAt))
                 .set("finalM", r3(e.last))
                 .set("finalAtS", r3(e.lastAt))
                 .set("meanM", e.samples ? r3(e.sum / e.samples) : 0.0)
                 .set("held", e.samples > 0 && !e.off && e.spans.empty())
                 .set("lostAtS", e.firstOffAt >= 0 ? Json(r3(e.firstOffAt)) : Json())
                 .set("offForS", r3(offFor))
                 .set("offSpans", spans);
    if (t.kind == TK_Camera) j.set("notRenderingSamples", e.notRendering);
    if (e.turns) j.set("toleranceDeg", kEffectTolDeg).set("worstDeg", r3(e.worstDeg));
    const char* what = t.kind == TK_Camera ? "the rendered camera" : "the entity";
    if (e.off) {
        std::string why = what + std::string(" was not where this track put it from ") + secs(e.offSince) +
                          (s.active() ? " until now" : " to the end") + " (worst " + metres(e.worst) + ", last " + metres(e.last) + ")";
        if (t.kind == TK_Camera && e.offNotRendering) why += "; the script camera was not rendering, so the game's own camera was on screen";
        problems.push_back(t.name + ": " + why);
    } else if (!e.spans.empty()) {
        problems.push_back(t.name + ": " + what + " left the track's path for " + secs(offFor) + " starting at " + secs(e.firstOffAt) +
                           " (worst " + metres(e.worst) + "), then followed it again");
    } else if (e.samples == 0 && t.writes > 2 && s.state != PS_Starting) {
        problems.push_back(t.name + ": its effect could not be read back");
    }
    return j;
}

Json viewJson(const Track& t, std::vector<std::string>& problems) {
    const ViewWatch& w = t.view;
    Json spans = Json::array();
    for (const auto& sp : w.spans) {
        Json o = Json::object().set("fromS", r3(sp.from)).set("toS", r3(sp.to)).set("kind", sp.kind).set("pos", vec3j(sp.pos));
        if (!sp.by.empty()) o.set("by", sp.by);
        spans.push(std::move(o));
        problems.push_back(t.name + ": the line from the camera to its target was blocked by " +
                           (sp.by.empty() ? sp.kind : sp.kind + " " + sp.by) + " from " + secs(sp.from) + " to " + secs(sp.to));
    }
    return Json::object().set("checks", w.checks).set("blocked", w.blocked).set("everyFrames", kViewEvery).set("spans", spans);
}

Json status(const Sequence& s, const char* outcome) {
    Json tracks = Json::array(), cues = Json::array();
    std::vector<std::string> problems;
    for (const auto& t : s.tracks) {
        Json v = Json::object();
        for (int i = 0; i < Count; ++i) if (t.has(i)) v.set(kChannelNames[i], t.values[i]);
        Json tj = Json::object()
                      .set("name", t.name)
                      .set("kind", trackKindStr(t.kind))
                      .set("at", t.at)
                      .set("last", t.last)
                      .set("failed", t.failed)
                      .set("values", v)
                      .set("writes", t.writes)
                      .set("fovClamped", t.clamped)
                      .set("effect", effectJson(s, t, problems));
        if (t.view.on) tj.set("view", viewJson(t, problems));
        if (!t.cutTimes.empty()) {
            Json cuts = Json::array();
            for (const CutSeen& c : t.cuts) {
                Json cj = Json::object().set("at", c.at).set("sentAtS", r3(c.sentAt)).set("afterMs", r3(c.afterMs)).set("stepMs", r3(c.stepMs)).set("before", vec3j(c.before));
                if (c.closed) cj.set("after", vec3j(c.after)).set("jumpM", r3(dist3(c.before, c.after))).set("offM", r3(c.off)).set("frames", double(c.frameAfter - c.frameBefore));
                cuts.push(std::move(cj));
            }
            tj.set("cuts", std::move(cuts));
        }
        if (!t.error.empty()) tj.set("error", t.error);
        if (t.failed) {
            tj.set("endedAtS", r3(t.endedAt));
            if (t.endedAt < s.duration - 1e-3)
                problems.push_back(t.name + ": stopped at " + secs(t.endedAt) + " of " + secs(s.duration) + ": " + t.error);
        }
        // After the end: where a moved entity was put back (it is read now, not assumed).
        if (!s.active() && t.kind == TK_Entity && t.has(X) && t.written && entityExists(t.entity)) {
            Vec3 now{};
            uint64_t a[3] = {t.entity.a, t.entity.b, 0};
            if (callVec3(tn::kGetEntityCoords, a, 3, &now)) {
                const double off = dist3(now, vectorAt(t.initial.data(), X));
                tj.set("restoredM", r3(off));
                if (off > 0.5) problems.push_back(t.name + ": put back " + metres(off) + " from where it started");
            }
        }
        tracks.push(std::move(tj));
    }
    for (const auto& c : s.cues) {
        Json cj = Json::object()
                      .set("count", c.count)
                      .set("at", c.firedAt)
                      .set("clockMs", c.firedClockMs >= 0 ? Json(r3(c.firedClockMs)) : Json())
                      .set("frame", c.firedFrame >= 0 ? Json(double(c.firedFrame)) : Json())
                      .set("pending", !c.pending.empty())
                      .set("failed", c.failed)
                      .set("result", c.result);
        if (!c.error.empty()) cj.set("error", c.error);
        cues.push(std::move(cj));
    }
    Json clock = Json::object()
                     .set("nowMs", r3(realMs()))
                     .set("requestedMs", r3(s.requestedClockMs))
                     .set("playingMs", s.playingClockMs >= 0 ? Json(r3(s.playingClockMs)) : Json())
                     .set("endedMs", s.endedClockMs >= 0 ? Json(r3(s.endedClockMs)) : Json())
                     .set("cameraReleasedMs", s.releasedClockMs >= 0 ? Json(r3(s.releasedClockMs)) : Json());
    Json v = Json::object()
                 .set("id", s.id)
                 .set("playback", playStateStr(s.state))
                 .set("seconds", s.time)
                 .set("duration", s.duration)
                 .set("tracks", tracks)
                 .set("cues", cues)
                 .set("loop", s.loop)
                 .set("cycles", s.cycles)
                 .set("error", s.error)
                 .set("frames", s.samples)
                 .set("skipped", s.skips)
                 .set("meanUs", s.ticks ? s.totalUs / s.ticks : 0.0)
                 .set("peakUs", s.peakUs)
                 .set("clock", clock)
                 .set("hold", s.hold)
                 .set("holding", s.holding)
                 .set("ok", problems.empty() && s.state != PS_Failed);
    Json pj = Json::array();
    for (const auto& p : problems) pj.push(p);
    v.set("problems", std::move(pj));
    if (!s.endedBy.empty()) v.set("endedBy", s.endedBy);
    if (s.camera && (s.active() || s.holding)) v.set("camera", camDirectorReadFresh());
    std::string state = outcome;
    if (state == "verified" && !problems.empty()) state = "partial";
    return envelope(state, kProvider, s.id, std::move(v), {}, problems, state == "failed" ? (s.error.empty() ? "timeline failed" : s.error) : "");
}

// The body of timeline.start (and timeline.probe): duration, loop, hold, inputs, params, tracks, cues.
bool parseSequence(const Json& req, Sequence& s, std::string& err) {
    s.duration = req.num("duration", 0);
    s.loop = req.boolean("loop", false);
    s.hold = req.boolean("hold", false);
    if (!(s.duration > 0 && s.duration <= 3600)) { err = "duration must be in (0, 3600] seconds"; return false; }
    if (const auto* inputs = req.get("inputs")) {
        if (!inputs->isObj() || inputs->o.size() > 16) { err = "at most 16 entity inputs"; return false; }
        for (const auto& pair : inputs->o) {
            Ent e{};
            if (!parseReqEnt(*inputs, pair.first.c_str(), e, err)) return false;
            s.env.entities[pair.first] = uint8_t(s.entities.size());
            s.entities.push_back(e);
        }
        s.snapshots.resize(s.entities.size());
        s.env.entityNeeds.resize(s.entities.size(), 0);
    }
    if (const auto* params = req.get("params")) {
        if (!params->isObj() || params->o.size() > 32) { err = "at most 32 numeric params"; return false; }
        for (const auto& pair : params->o) {
            if (!pair.second.isNum() || !std::isfinite(pair.second.n)) {
                err = "param \"" + pair.first + "\" must be a finite number";
                return false;
            }
            s.env.params[pair.first] = uint16_t(s.params.size());
            s.params.push_back(pair.second.n);
        }
    }
    if (const auto* tracks = req.get("tracks")) {
        if (!tracks->isArr() || tracks->a.size() > 16) { err = "at most 16 tracks"; return false; }
        s.tracks.reserve(tracks->a.size());
        for (const auto& j : tracks->a) {
            s.tracks.emplace_back();
            if (!parseTrack(s, j, s.tracks.back(), err)) return false;
        }
    }
    if (const auto* cues = req.get("cues")) {
        if (!cues->isArr() || cues->a.size() > 32) { err = "at most 32 cues"; return false; }
        for (const auto& j : cues->a) {
            Cue c;
            c.at = j.num("at", 0);
            if (c.at < 0 || c.at > s.duration) { err = "cue time outside timeline"; return false; }
            if (const auto* condition = j.get("when")) c.condition = *condition;
            c.op = j.str("op");
            if (const auto* args = j.get("args")) c.args = *args;
            if (const auto* steps = j.get("steps")) c.steps = *steps;
            if (c.op.empty()) {
                if (c.steps.a.empty() || c.steps.a.size() > 8) { err = "cue needs 1-8 calls"; return false; }
                for (const auto& step : c.steps.a) {
                    if (step.str("op") != "call" || step.boolean("unsafe", false)) {
                        err = "cue supports ordinary native calls only";
                        return false;
                    }
                }
            } else if (!isRuntimeOp(c.op) || c.op.find("timeline.") == 0 || c.op.find("camera.") == 0 ||
                       c.op.find("operation.") == 0 || c.args.boolean("async", false)) {
                err = "use a registered operation without async, or a track for camera control";
                return false;
            }
            s.cues.push_back(std::move(c));
        }
    }
    if (s.tracks.empty() && s.cues.empty()) { err = "provide tracks or cues"; return false; }
    return true;
}

// A timeline that completed with hold keeps the camera until stop; a new start from the same client ends it.
bool clearHeld(int conn, uint64_t gen) {
    if (!g_current || !g_current->holding) return true;
    if (g_current->conn != conn || g_current->gen != gen) return false;
    releaseCamera(*g_current);
    return true;
}

void endWith(const std::string& id, const char* why) {
    if (!g_current || g_current->id != id) return;
    if (g_current->active()) g_current->endedBy = why;
    finish(*g_current, PS_Stopped);
    releaseCamera(*g_current);
}

Json start(const Json& req, int conn, uint64_t gen, std::string& err) {
    const std::string script = req.str("script");
    if (g_dead.has(script))
        return envelope("refused", kProvider, "timeline", {}, {}, {}, "the script that asked for this timeline has ended");
    if (g_current && g_current->active())
        return envelope("refused", kProvider, "timeline", {}, {}, {}, "stop the active timeline first");
    if (!clearHeld(conn, gen))
        return envelope("refused", kProvider, "timeline", {}, {}, {}, "another client's finished timeline still holds the camera");
    auto next = std::make_unique<Sequence>();
    auto& s = *next;
    s.conn = conn;
    s.gen = gen;
    s.script = script;
    s.id = "timeline-" + std::to_string(++g_serial);
    if (!parseSequence(req, s, err)) return {};
    if (s.camera) {
        if (!camDirectorEnsure(conn, gen, s.id, err)) return {};
        s.state = PS_Starting;
    }
    s.origin = nowMs();
    s.requestedClockMs = realMs();
    if (!s.camera) s.playingClockMs = s.requestedClockMs;
    g_current = std::move(next);
    if (s.camera && !sample(s, s.origin + 0.75)) finish(s, PS_Failed);
    if (req.boolean("async", false)) return status(s, "dispatched");
    // Answered once the sequence plays and its first writes were read back on a later frame.
    AsyncOp aop;
    aop.op = "timeline.start";
    aop.provider = kProvider;
    aop.target = s.id;
    aop.connId = conn;
    aop.connGen = gen;
    aop.step = [id = s.id, t0 = nowMs()](AsyncOp& self, double) -> bool {
        if (!g_current || g_current->id != id)
            return finishOperation(self, envelope("failed", kProvider, id, {}, {}, {}, "the timeline was replaced before its first frame was read back"));
        Sequence& q = *g_current;
        if (q.state == PS_Failed) return finishOperation(self, status(q, "failed"));
        if (!q.active()) return finishOperation(self, status(q, "verified"));
        bool measurable = false, measured = true;
        for (const auto& t : q.tracks) {
            if (!t.effect.measurable || t.ended) continue;
            measurable = true;
            if (t.effect.samples == 0) measured = false;
        }
        const bool ready = q.state == PS_Playing && q.playSamples >= 2 && (!measurable || measured);
        if (!ready && nowMs() - t0 < kStartReadbackWaitMs) return false;
        Json env = status(q, ready ? "verified" : "partial");
        return finishOperation(self, std::move(env));
    };
    // Given up before it was answered: nobody knows its id, so nobody could ever stop it.
    aop.cleanup = [id = s.id](AsyncOp&) { endWith(id, "the start was cancelled"); };
    return Json::object().set("_asyncOpId", operationStart(std::move(aop)));
}

// The script with this mark died: its timeline ends, also one that only holds its last pose, and also one still to come.
Json over(const Json& req, int, uint64_t, std::string& err) {
    const std::string script = req.str("script");
    if (script.empty()) { err = "timeline.over: give the script's mark"; return {}; }
    g_dead.add(script);
    const bool its = g_current && g_current->script == script && (g_current->active() || g_current->holding);
    const std::string id = its ? g_current->id : "";
    if (its) endWith(id, "its script ended");
    return envelope("verified", kProvider, id.empty() ? "timeline" : id, Json::object().set("ended", its).set("timeline", id));
}

Json settledStatus(const std::string& op, const std::string& id, int conn, uint64_t gen, int frames) {
    return settleLater(op, kProvider, id, conn, gen, frames, [id]() {
        if (!g_current || g_current->id != id)
            return envelope("failed", kProvider, id, {}, {}, {}, "the timeline was replaced meanwhile");
        return status(*g_current, "verified");
    });
}

Json control(const Json& req, int conn, uint64_t gen, std::string& err) {
    const std::string tid = req.str("timelineId");
    // Without an id: the one that runs for this client (scene.keep asks what goes on without having started it).
    if (!g_current || g_current->conn != conn || g_current->gen != gen || (!tid.empty() && g_current->id != tid)) {
        err = "timeline not found on this connection";
        return {};
    }
    auto& s = *g_current;
    const std::string action = req.str("action", "status");
    if (action == "status") return status(s, "verified");
    if (action == "stop") {
        if (s.active()) s.endedBy = "stop";
        finish(s, PS_Stopped);
        releaseCamera(s);
        // Restoration and the camera's release are read back two frames later.
        return settledStatus("timeline.control", s.id, conn, gen, 2);
    }
    if (!s.active()) { err = "timeline ended, start a new one"; return {}; }
    if (action == "pause") s.state = PS_Paused;
    else if (action == "resume") { s.state = PS_Playing; s.origin = nowMs() - 1000.0 * s.time; }
    else if (action == "seek") {
        const double t = req.num("seconds", -1);
        if (t < 0 || t > s.duration) { err = "seek outside duration"; return {}; }
        s.time = s.last = t;
        s.origin = nowMs() - 1000.0 * t;
        s.dirty = true;
        return settledStatus("timeline.control", s.id, conn, gen, 1);
    } else if (action == "loop") {
        s.loop = req.boolean("enabled", true);
    } else if (action == "params") {
        const auto* params = req.get("params");
        if (!params || !params->isObj()) { err = "params must be an object of finite numbers"; return {}; }
        for (const auto& pair : params->o) {
            auto it = s.env.params.find(pair.first);
            if (it == s.env.params.end()) { err = "unknown param \"" + pair.first + "\""; return {}; }
            if (!pair.second.isNum() || !std::isfinite(pair.second.n)) {
                err = "param \"" + pair.first + "\" must be a finite number";
                return {};
            }
            s.params[it->second] = pair.second.n;
        }
        s.dirty = true;
        return settledStatus("timeline.control", s.id, conn, gen, 1);
    } else {
        err = "choose status, pause, resume, loop, seek, params or stop";
        return {};
    }
    // pause, resume and loop change the sequence itself; the answer reads that state back.
    return status(s, "verified");
}

// ---- timeline.probe: the camera path against the world, before it plays ---------------------------------------
struct ProbePoint {
    double t = 0;
    Vec3 pos{}, aim{};
    bool haveAim = false;
};

struct ProbeHit {
    std::string kind, what, by;
    double from = 0, to = 0;
    Vec3 pos{};
};

struct ProbeRun {
    std::unique_ptr<Sequence> seq;
    std::vector<ProbePoint> pts;
    std::vector<ProbeHit> hits;
    size_t next = 0;
    int rays = 0, segments = 0, views = 0, frames = 0;
    Ent ignorePath{}, ignoreView{};
    bool follows = false, truncated = false;
    float margin = 0;  // metres of room asked for beside, above and below the path
    std::string unsupported;
};

// Samples the camera track at n + 1 times with the inputs where they are now (a follow or aim entity that moves
// later moves the path with it).
bool probePoints(Sequence& s, size_t camIdx, int n, std::vector<ProbePoint>& out, std::string& err) {
    for (size_t i = 0; i < s.entities.size(); ++i) {
        const Ent e = s.entities[i];
        auto& p = s.snapshots[i];
        p.alive = entityExists(e) ? 1.0 : 0.0;
        if (p.alive == 0.0) { err = "input entity is gone"; return false; }
        uint64_t a[3] = {e.a, e.b, 0};
        Vec3 v{};
        float f = 0;
        if (callVec3(tn::kGetEntityCoords, a, 3, &v)) { p.x = v.x; p.y = v.y; p.z = v.z; }
        if (callFloat(tn::kGetEntityHeading, a, 2, &f)) {
            p.headingDeg = f * expr::kRadToDegD;
            p.rx = p.fy = std::cos(f);
            p.ry = std::sin(f);
            p.fx = -p.ry;
        }
        if (callFloat(tn::kGetEntitySpeed, a, 2, &f)) p.speedMs = f;
    }
    Track& cam = s.tracks[camIdx];
    Vec3 followBase{}, aimBase{};
    if (cam.follow.valid() && !anchor(cam.follow, cam.followBone, followBase)) { err = "follow entity is gone"; return false; }
    if (cam.aim.valid() && !anchor(cam.aim, cam.aimBone, aimBase)) { err = "aim entity is gone"; return false; }
    for (int k = 0; k <= n; ++k) {
        expr::EvalContext ctx;
        ctx.t = s.duration * k / n;
        ctx.dt = s.duration / n;
        ctx.frame = k;
        ctx.progress = ctx.t / s.duration;
        ctx.ents = s.snapshots.data();
        ctx.entCount = s.entities.size();
        ctx.params = s.params.data();
        ctx.paramCount = s.params.size();
        ctx.trackRegs = s.regs.data();
        ctx.trackRegCount = s.regs.size();
        for (size_t ti = 0; ti <= camIdx; ++ti) {
            Track& tr = s.tracks[ti];
            double* reg = s.regs.data() + ti * Count;
            for (int i = 0; i < Count; ++i) {
                if (!tr.has(i)) continue;
                const double v = tr.curves[i].sample(ctx, tr.spline && i <= Z);
                if (!std::isfinite(v) || std::fabs(v) > 1e8) { err = tr.name + ": invalid value at " + secs(ctx.t); return false; }
                reg[i] = v;
            }
        }
        const double* v = s.regs.data() + camIdx * Count;
        ProbePoint p;
        p.t = ctx.t;
        p.pos = vectorAt(v, X);
        if (cam.follow.valid()) p.pos = {p.pos.x + followBase.x, p.pos.y + followBase.y, p.pos.z + followBase.z};
        if (cam.aim.valid()) {
            p.aim = {float(v[TX] + aimBase.x), float(v[TY] + aimBase.y), float(v[TZ] + aimBase.z)};
            p.haveAim = true;
        } else if (cam.has(TX)) {
            p.aim = vectorAt(v, TX);
            p.haveAim = true;
        }
        out.push_back(p);
    }
    return true;
}

void probeNote(ProbeRun& r, const char* kind, double from, double to, const RayHit& h) {
    std::string what = "map", by;
    if (h.entity.valid() && entityExists(h.entity)) {
        what = entityKind(h.entity);
        by = ledgerIdOf(h.entity);
    }
    if (!r.hits.empty()) {
        ProbeHit& last = r.hits.back();
        if (last.kind == kind && last.what == what && last.by == by && from <= last.to + 1e-6 + r.pts[1].t) {
            last.to = std::max(last.to, to);
            return;
        }
    }
    if (r.hits.size() >= 24) { r.truncated = true; return; }
    r.hits.push_back({kind, what, by, from, to, h.pos});
}

Json probe(const Json& req, int conn, uint64_t gen, std::string& err) {
    auto run = std::make_shared<ProbeRun>();
    run->seq = std::make_unique<Sequence>();
    Sequence& s = *run->seq;
    s.id = "timeline-probe";
    if (!parseSequence(req, s, err)) return {};
    size_t camIdx = s.tracks.size();
    for (size_t i = 0; i < s.tracks.size(); ++i) if (s.tracks[i].kind == TK_Camera) camIdx = i;
    if (camIdx == s.tracks.size()) { err = "timeline.probe checks a camera track: give one"; return {}; }
    const Track& cam = s.tracks[camIdx];
    // About four samples a second, at least 8 and at most 120 segments.
    const int n = std::max(8, std::min(120, int(std::ceil(req.num("perSecond", 4) * s.duration))));
    if (!probePoints(s, camIdx, n, run->pts, err)) return {};
    run->ignorePath = cam.follow.valid() ? cam.follow : cam.aim;
    run->ignoreView = cam.aim;
    run->follows = cam.follow.valid();
    const double margin = req.num("margin", 0);
    if (!(margin >= 0 && margin <= 5)) { err = "margin must be 0 to 5 m"; return {}; }
    run->margin = float(margin);
    const bool wantPath = req.boolean("path", false);
    AsyncOp aop;
    aop.op = "timeline.probe";
    aop.provider = kProvider;
    aop.target = "probe";
    aop.connId = conn;
    aop.connGen = gen;
    aop.step = [run, wantPath](AsyncOp& self, double deadline) -> bool {
        ++run->frames;
        ProbeRun& r = *run;
        int done = 0;
        while (r.next < r.pts.size() && (done == 0 || nowMs() < deadline - 0.3)) {
            const size_t k = r.next++;
            ++done;
            const ProbePoint& p = r.pts[k];
            RayHit h;
            std::string why;
            if (k > 0 && dist3(r.pts[k - 1].pos, p.pos) > 0.02f) {
                ++r.rays;
                ++r.segments;
                if (!raycast(r.pts[k - 1].pos, p.pos, kProbeAll, r.ignorePath, h, &why) && !h.answered) {
                    r.unsupported = why;
                    break;
                }
                if (h.hit) probeNote(r, "path", r.pts[k - 1].t, p.t, h);
                else if (r.margin > 0) {
                    // The same step again to the left, right, above and below by the margin, and out to each of those
                    // points: a path that only just misses a thing shows it filling the picture. Level ground under a
                    // low camera is not something it could run into.
                    const Vec3 a = r.pts[k - 1].pos, d{p.pos.x - a.x, p.pos.y - a.y, p.pos.z - a.z};
                    const float flat = std::hypot(d.x, d.y);
                    const Vec3 side = flat > 1e-4f ? Vec3{-d.y / flat * r.margin, d.x / flat * r.margin, 0} : Vec3{r.margin, 0, 0};
                    for (const Vec3 o : {side, Vec3{-side.x, -side.y, 0}, Vec3{0, 0, r.margin}, Vec3{0, 0, -r.margin}}) {
                        const Vec3 b0{a.x + o.x, a.y + o.y, a.z + o.z}, b1{p.pos.x + o.x, p.pos.y + o.y, p.pos.z + o.z};
                        r.rays += 2;
                        RayHit n;
                        if (!(raycast(p.pos, b1, kProbeAll, r.ignorePath, n, nullptr) && n.hit)) raycast(b0, b1, kProbeAll, r.ignorePath, n, nullptr);
                        if (!n.hit || (o.z < 0 && n.normal.z > 0.7f && !(n.entity.valid() && entityExists(n.entity)))) continue;
                        probeNote(r, "near", r.pts[k - 1].t, p.t, n);
                        break;
                    }
                }
            }
            if (p.haveAim) {
                const float d = dist3(p.pos, p.aim);
                if (d > 0.6f) {
                    const float f = (d - 0.45f) / d;
                    const Vec3 to{p.pos.x + (p.aim.x - p.pos.x) * f, p.pos.y + (p.aim.y - p.pos.y) * f, p.pos.z + (p.aim.z - p.pos.z) * f};
                    ++r.rays;
                    ++r.views;
                    if (!raycast(p.pos, to, kViewFlags, r.ignoreView, h, &why) && !h.answered) {
                        r.unsupported = why;
                        break;
                    }
                    if (h.hit) probeNote(r, "view", p.t, p.t, h);
                }
            }
        }
        if (r.unsupported.empty() && r.next < r.pts.size()) return false;
        if (!r.unsupported.empty())
            return finishOperation(self, envelope("unsupported", kProvider, "probe", {}, {}, {}, "the path could not be probed: " + r.unsupported));
        Json hits = Json::array();
        std::vector<std::string> warnings;
        for (const auto& h : r.hits) {
            Json o = Json::object().set("kind", h.kind).set("fromS", r3(h.from)).set("toS", r3(h.to)).set("what", h.what).set("pos", vec3j(h.pos));
            if (!h.by.empty()) o.set("by", h.by);
            hits.push(std::move(o));
            warnings.push_back(std::string(h.kind == "path" ? "the camera passes through " : h.kind == "near" ? "the camera comes nearer than the margin to " : "the view to the target is blocked by ") +
                               (h.by.empty() ? h.what : h.what + " " + h.by) + " between " + secs(h.from) + " and " + secs(h.to));
        }
        if (r.truncated) warnings.push_back("more than 24 hits: the rest are not listed");
        Json v = Json::object()
                     .set("clear", r.hits.empty())
                     .set("hits", hits)
                     .set("samples", int(r.pts.size()))
                     .set("stepS", r3(r.pts.size() > 1 ? r.pts[1].t : 0))
                     .set("segments", r.segments)
                     .set("views", r.views)
                     .set("marginM", r3(r.margin))
                     .set("rays", r.rays)
                     .set("frames", r.frames)
                     .set("relativeTo", r.follows ? "the follow entity where it stands now (if it moves, the path moves with it)" : "the world");
        if (wantPath) {
            Json path = Json::array();
            for (const auto& p : r.pts) path.push(Json::array().push(r3(p.t)).push(r3(p.pos.x)).push(r3(p.pos.y)).push(r3(p.pos.z)));
            v.set("path", path);
        }
        return finishOperation(self, envelope("verified", kProvider, "probe", std::move(v),
                                              Json::object().set("method", "START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE between consecutive samples and from each sample to the aim point, spread over frames"),
                                              std::move(warnings)));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(aop)));
}

void shutdown() {
    if (g_current) {
        if (g_current->active()) g_current->endedBy = "addon unloaded";
        finish(*g_current, PS_Stopped);
        releaseCamera(*g_current);
    }
    g_current.reset();
}
void disconnect(int conn, uint64_t gen) {
    if (g_current && g_current->conn == conn && g_current->gen == gen) {
        if (g_current->active()) g_current->endedBy = "client disconnected";
        shutdown();
    }
}

}  // namespace

bool timelineMoment(TimelineMoment& out) {
    if (!g_current || !(g_current->active() || g_current->holding)) return false;
    out.id = g_current->id;
    out.playhead = g_current->time;
    out.sentFrame = g_current->sentFrame;
    out.sent = g_current->sentPos;
    return true;
}

namespace {
const OpModule kTimelineModule{kProvider, nullptr, {
    {"timeline.start", start, "duration (seconds), tracks, inputs?, params?, cues?, loop?, hold?, async?", "answers once playing and the first writes were read back a frame later; status reads every measurable track back each frame", true},
    {"timeline.control", control, "timelineId, action: pause|resume|seek|loop|params|stop|status, seconds?, enabled?, params?", "playhead, sampled channels, per-track effect readback, frame cost; stop and seek answer after the next frames", true},
    {"timeline.over", over, "script: the mark timeline.start was given", "ends the timeline of a script that died and refuses one it still asks for"},
    {"timeline.probe", probe, "same body as timeline.start (one camera track); perSecond?: 4; margin?: 0 (metres of room asked for around the path); path?: bool", "line probes along the sampled camera path and from it to the aim point, spread over frames", true}
}, {tick, disconnect, shutdown}};

}  // namespace
}  // namespace ks
