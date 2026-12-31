// Auteur - Filming frame by frame: a shot is given as the state of every one of its frames, and the game stands still for
// each until that state is read back from it and the capture helper has the picture.
//
// Not a track of the timeline: a timeline follows the clock and leaves out what it is late for. Here nothing goes on before
// the picture is there. For each frame of the film:
//   the state is ordered: positions, rotations, bones, values, the camera;
//   one game frame later it is read back, and only what is not there is ordered again;
//   the frame is offered to the helper (FilmDesk in frametap.h) from the game frame on in which all of it stood;
//   it stands for the game frames the picture needs to come to rest, and the next one is ordered.
// The same frames can also be played live (live: true): on the clock, at their own speed, with nothing held. Between two frames
// of the film the state is mixed, a cue goes off in the first game frame at or after its frame's time, and what stood is read
// back one game frame later. So one plan has one timing, whichever way it is played. film.go says when second 0 is.
//
// The pictures come some game frames later than the state. The helper knows which present belongs to which game frame, so
// nothing waits for that. A frame it could not get is filmed again at the end.
#include "engine/builds/b1794606036.h"
#include "engine/engine.h"
#include "engine/face_hold.h"
#include "engine/hudhide.h"
#include "engine/perception.h"
#include "engine/pose.h"
#include "frametap.h"
#include "runtime/camera_director.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <cmath>
#include <deque>
#include <map>
#include <memory>

bool ksTimelineCalls(const Json&, Json&, std::string&);

namespace ks {
FilmDesk* tapFilmDesk();
int64_t tapPresents();
int tapPicturesPerFrame();
namespace {

namespace nat = b1794606036::nat;
constexpr char kProvider[] = "engine.film";
constexpr uint64_t kNatGetRotation = 0x3CD34B701F635079ull;    // GET_ENTITY_ROTATION
constexpr uint64_t kNatSetRotation = 0x0121BBE16337CEB2ull;    // SET_ENTITY_ROTATION
constexpr uint64_t kNatRenderedFov = 0xE1AF7095FB508868ull;    // GET_FINAL_RENDERED_CAM_FOV
constexpr uint64_t kNatSetTimeScale = 0xAF7AB7A9697D509Full;   // SET_TIME_SCALE
constexpr uint64_t kNatGetTimeScale = 0xAC6FA54338A21472ull;   // _GET_SCRIPT_TIME_SCALE
constexpr uint64_t kNatGameTimer = 0x582C0998B0981713ull;      // GET_GAME_TIMER
constexpr uint64_t kNatSetVelocity = 0x91692E90E3664484ull;    // SET_ENTITY_VELOCITY
constexpr uint64_t kNatFrameCount = 0x030EFF3E882056A7ull;     // GET_FRAME_COUNT
constexpr uint64_t kNatBoneRotation = 0x8D09B8C0C54C5889ull;   // _GET_HEADING_OF_ENTITY_BONE

constexpr uint64_t kNatSetClock = 0x04D21127C5AD3A60ull;       // SET_CLOCK_TIME
constexpr uint64_t kNatClockHours = 0x3D4E6E6637D30DF7ull;     // GET_CLOCK_HOURS
constexpr uint64_t kNatClockMinutes = 0x47DC2440B1E9DDCEull;  // GET_CLOCK_MINUTES
constexpr uint64_t kNatClockSeconds = 0x9D4A0F7F49EFE541ull;  // GET_CLOCK_SECONDS

constexpr float kTolM = 0.01f, kTolDeg = 0.5f, kTolCamDeg = 0.05f, kTolFov = 0.05f;
constexpr int kPatience = 90;       // game frames until a state that does not come is filmed as not confirmed
constexpr int kPatienceKnown = 24;  // the same, once it did not come in three frames running: the others' bones need up to 14
constexpr double kDirectDeg = 2;    // a bone read as near as this to its own value hangs on the bone above it directly
constexpr double kSpareMs = 15;     // a finished state stands on for the game frame or more that last this long: the helper may be late
constexpr double kEyesMs = 1500;    // the camera stands this long before time stops
constexpr int kReaims = 3;          // a camera that looks at a posed head is aimed again once the head stands
constexpr double kReadyMs = 30000;  // a live take that nobody lets go
constexpr float kLiveTolM = 0.05f, kLiveTolDeg = 1.0f, kLiveTolCamDeg = 0.2f, kLiveTolFov = 0.2f;
constexpr int kTries = 4;
constexpr int kCuts = 6, kCutHolds = 20;
constexpr int kMostFrames = 20000, kMostWho = 64;
constexpr double kDeg = 3.14159265358979323846 / 180.0;

double r3(double v) { return std::round(v * 1000.0) / 1000.0; }

struct Quat { double w = 1, x = 0, y = 0, z = 0; };
Quat operator*(const Quat& a, const Quat& b) {
    return {a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z, a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
            a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w};
}
Quat inv(const Quat& q) { return {q.w, -q.x, -q.y, -q.z}; }
Quat about(int axis, double deg) {
    const double h = deg * kDeg / 2;
    Quat q{std::cos(h)};
    (axis == 0 ? q.x : axis == 1 ? q.y : q.z) = std::sin(h);
    return q;
}
// The game's rotation order 2, as every rotation here is asked and read: about z, then x, then y.
Quat worldTurn(Vec3 d) { return about(2, d.z) * about(0, d.x) * about(1, d.y); }
// What a posed bone's angles mean: about its own x, then y, then z, after what the animation gives it.
Quat boneTurn(Vec3 d) { return about(0, d.x) * about(1, d.y) * about(2, d.z); }
double apart(const Quat& a, const Quat& b) {
    const Quat d = inv(a) * b;
    return 2 * std::atan2(std::sqrt(d.x * d.x + d.y * d.y + d.z * d.z), std::fabs(d.w)) / kDeg;
}

struct Who {
    Ent e{};
    std::string id;
    bool moves = false, turns = false, posed = false, faced = false, had = false;
    bool back = false;   // the game itself moves it during the take (a walk, a drive): put back afterwards as well
    bool watch = false;  // is it to be seen: a line from the camera to it is tried now and then
    Vec3 pos{}, rot{};  // before the take
};
// One bone the shot turns, and the nearest one above it: how the two stand to each other is what is read back.
struct Joint {
    int who = 0, tag = 0, above = 0, index = -1, aboveIndex = -1;
    bool read = false;
    Quat rest, first;   // how it stands without the shot's turn: now, and when the take began
    double moved = 0;   // the farthest these two were apart
    bool known = false; // the animation's own value of it is seen in every frame (pose.cpp), so rest is what holds now
    Quat between;       // the bones between the one above and this one, which that value does not have
};
struct ValueOf {
    std::string name;
    Json steps, read;
    int slot = 0;
    bool integer = false, clock = false, readsFloat = false;  // clock: the time of day, in seconds
    double tol = 0.01, restore = 0;
    bool touched = false;
};
// Ordinary natives, or one operation of the addon. liveOnly: a sound, which has no place in time that is stopped.
struct Cue { std::string name; Json steps, args; std::string op; bool liveOnly = false; };
struct Said { int frame = 0; std::string name, state, reason, pending; double at = -1, clockMs = 0; };
struct Anchor { int who = 0, bone = -1; };  // what a camera can stand by or look at: somebody, or a bone of them
// Where somebody was in the take that is gone on with, and how fast: they are kept on that way.
struct Rail { int who; Vec3 pos, rot, speed; };
struct SeenWho { int who = 0; bool clear = true; std::string by; };
struct Place { int who; Vec3 v; };
struct Turned { int joint; Vec3 deg; };
struct Faced { int who; float clip, curve; };  // a moment of a face that is held (face_hold.h), in seconds; below 0: none
struct Posed { int who; Json bones; };
struct Frame {
    int n = 0;
    bool skip = false;  // played, not filmed: what comes before a take that is gone on with
    std::vector<Rail> rail;
    float railM = 0, railDeg = 0;  // how far they had got from it by themselves
    Vec3 cam{}, camRot{};
    float fov = 50;
    // A camera that goes by somebody: camAt and aim are what is added to so much of each anchor.
    Vec3 camAt{}, aim{};
    float roll = 0;
    bool aims = false, cut = false;  // cut: nothing is mixed on the way from the frame before
    std::vector<std::pair<int, float>> camOn, aimOn;
    std::vector<Place> move, turn;
    std::vector<Posed> pose;
    std::vector<Turned> joints;
    std::vector<Faced> face;
    std::vector<std::pair<int, double>> set;
    std::vector<int> cues;
    // what came of it
    int tries = 0;
    bool cued = false, done = false, confirmed = false, unread = false;
    float offM = 0, offDeg = 0, offMs = 0;
    int ticks = 0, reaims = 0;
    std::string why;
    // what stood where when it did: seconds since the first frame by the clock and by the game's own time
    double atS = -1, clockMs = 0, gameS = -1;
    Vec3 camWas{}, camRotWas{};
    float fovWas = 0;
    std::vector<std::pair<Vec3, Vec3>> where;
    int hour = -1;  // seconds of the day
    std::vector<SeenWho> seen;
    std::string through;  // what the camera went through on its way here
    bool goesBy() const { return aims || !camOn.empty(); }
};

enum State { kLoading, kWaits, kEyes, kHolds, kCutting, kMeasured, kReady, kPlays, kSteps, kOrders, kStands, kEnds, kRestores, kOver };
const char* kStateName[] = {"loading", "starting", "starting", "starting", "measuring", "measuring", "ready", "playing", "filming", "filming", "filming", "filming", "restoring", "over"};

struct Take {
    int64_t id = 0;
    std::string name;
    int conn = -1;
    uint64_t gen = 0;
    State st = kLoading;
    std::string end;  // finished, stopped, failed
    std::string why;
    bool pictures = true, runs = false;
    bool live = false, witness = false;
    bool hud = true, hidden = false;  // asked to keep the game's own signs; they are away
    std::string hudWhy;
    double eyesMs = kEyesMs, goAt = 0;
    float tolM = kTolM, tolDeg = kTolDeg, tolCamDeg = kTolCamDeg, tolFov = kTolFov;
    std::vector<Anchor> anchors;
    std::vector<Json> after;  // natives called when it is over, before anybody is put back
    std::vector<Said> said;
    Frame sent;               // live: what the last game frame was asked for
    int sentAt = -1, missed = 0, viewEvery = 1;
    Vec3 camBefore{};
    bool hadCam = false;
    int settle = -1;
    double fps = 30;
    int total = 0;
    std::vector<Who> who;
    std::vector<Joint> joints;
    std::vector<ValueOf> values;
    std::vector<Cue> cues;
    std::vector<Frame> frames;
    std::deque<int> todo;
    int cur = -1;
    int shown = -1;             // the frame whose bones stand confirmed, whichever is ordered next
    std::vector<int> finished;  // in the order they were done
    // the loop
    double since = 0;           // nowMs() at which this state began
    int64_t tick = 0, last = 0, ordered = 0, stood = 0, cutAt = 0;
    int64_t stoodAt = 0;     // stood, as the helper counts (mark)
    int cut = 0, blind = 0, rounds = 0, badRun = 0, holds = 0;
    int64_t seq = 0, startSeq = 0;
    std::map<int64_t, int> out;       // offered and not answered yet: seq -> frame
    std::map<int64_t, double> outAt;
    int64_t gapLow = 0, gapHigh = 0;  // presents less game frames, while it was measured
    int gapOff = 0;
    int per = 1;             // pictures the game shows to a frame it works out: more than one with frame generation
    int64_t countsFrame = -1, countNow = 0, countBefore = 0;  // the presents there had been in this game frame, and in the one before
    double gameStart = -1, frameMs = 16, lastTickAt = 0, startedAt = 0, endedAt = 0, scaleWas = 1;
    bool scaled = false;
    int retakes = 0;
    Json restored = Json::array();
    void go(State s) { st = s; since = nowMs(); }
};
std::unique_ptr<Take> g_take;
int64_t g_next = 0;

int64_t gameFrame(int64_t fallback) {
    int64_t f = -1;
    // The simulator does not count its frames.
    return !simAdapter() && hasNative(kNatFrameCount) && callInt(kNatFrameCount, nullptr, 0, &f) && f >= 0 ? f : fallback;
}
bool clockHasSeconds() { return !simAdapter() && hasNative(kNatClockSeconds); }
bool gameClock(double& ms) {
    int64_t t = 0;
    if (!hasNative(kNatGameTimer) || !callInt(kNatGameTimer, nullptr, 0, &t)) return false;
    ms = double(int32_t(t));
    return true;
}
void timeScale(Take& t, float s) {
    if (!hasNative(kNatSetTimeScale)) return;
    if (!t.scaled) {
        float was = 1;
        if (hasNative(kNatGetTimeScale) && callFloat(kNatGetTimeScale, nullptr, 0, &was) && was > 0 && was <= 1) t.scaleWas = was;
        t.scaled = true;
    }
    const uint64_t a[1] = {fCell(s)};
    callVoid(kNatSetTimeScale, a, 1);
}
bool readPos(Ent e, Vec3& out) {
    const uint64_t a[3] = {e.a, e.b, 0};
    return callVec3(nat::kGetEntityCoords, a, 3, &out);
}
bool readRot(Ent e, Vec3& deg) {
    const uint64_t a[3] = {e.a, e.b, 2};
    if (!callVec3(kNatGetRotation, a, 3, &deg)) return false;
    if (!simAdapter()) deg = Vec3{float(deg.x / kDeg), float(deg.y / kDeg), float(deg.z / kDeg)};
    return true;
}
void setPos(Ent e, Vec3 p) {
    uint64_t a[8] = {e.a, e.b, 0, 0, 0, 0, 0, fCell(-1)};
    packVec3(p, a[2], a[3]);
    callVoid(nat::kSetEntityCoordsNoOffset, a, 8);
}
void setRot(Ent e, Vec3 d) {
    uint64_t a[6] = {e.a, e.b, 0, 0, 2, 1};
    packVec3(Vec3{float(d.x * kDeg), float(d.y * kDeg), float(d.z * kDeg)}, a[2], a[3]);
    callVoid(kNatSetRotation, a, 6);
}
// How a bone stands in the world.
bool boneStands(Ent e, int index, Quat& out) {
    const uint64_t a[5] = {e.a, e.b, uint64_t(int64_t(index)), 0, 2};
    Vec3 r{};
    if (index < 0 || !hasNative(kNatBoneRotation) || !callVec3(kNatBoneRotation, a, 5, &r)) return false;
    out = worldTurn(Vec3{float(r.x / kDeg), float(r.y / kDeg), float(r.z / kDeg)});
    return true;
}
bool jointStands(const Take& t, const Joint& j, Quat& out) {
    Quat a, b;
    if (!boneStands(t.who[j.who].e, j.aboveIndex, a) || !boneStands(t.who[j.who].e, j.index, b)) return false;
    out = inv(a) * b;
    return true;
}
void keepRest(Joint& j, const Quat& q) { j.rest = q; j.moved = std::max(j.moved, apart(j.first, q)); }
// What is asked for is a turn from what the animation gives, and that is not still while a frame waits: a person's own pose
// goes on a little in time that stands, and in a take of eight people one moved by five degrees while the others' bones were
// on their way. So where the animation's value is seen, the bone is held against the value it has now.
void restSeen(const Take& t, Joint& j) {
    float v[4];
    if (!pose::bare(t.who[j.who].e, j.tag, v)) { j.known = false; return; }
    const Quat own{v[3], v[0], v[1], v[2]};
    if (!j.known) {
        j.between = j.rest * inv(own);
        if (apart(j.between, Quat{}) < kDirectDeg) j.between = Quat{};
        j.known = true;
    }
    keepRest(j, j.between * own);
}
// The one place that poses bones: whatever decides when the game takes them is behind this operation.
bool poseBones(Take& t, const Posed& p, std::string& why) {
    std::string err;
    const Json r = dispatchRuntimeOp("pose.bones", Json::object().set("entity", entStr(t.who[p.who].e)).set("bones", p.bones), t.conn, t.gen, err);
    t.who[p.who].posed = true;
    if (err.empty() && r.str("state") == "dispatched") return true;
    why = err.empty() ? r.str("reason", "a bone was refused") : err;
    return false;
}
bool sendValue(ValueOf& v, double x, std::string& err) {
    v.touched = true;
    if (v.clock) {
        const int s = (int(std::llround(x)) % 86400 + 86400) % 86400;
        const uint64_t a[4] = {uint64_t(s / 3600), uint64_t(s / 60 % 60), uint64_t(s % 60), 0};
        if (callVoid(kNatSetClock, a, 4)) return true;
        err = "the clock could not be set";
        return false;
    }
    Json steps = v.steps, out;
    for (auto& kv : steps.a.back().o) if (kv.first == "args") kv.second.a[size_t(v.slot)] = v.integer ? Json(std::round(x)) : Json::object().set("f", x);
    return ksTimelineCalls(steps, out, err);
}
// What it is now; false when it has nothing to be read with.
bool readValue(const ValueOf& v, double& x) {
    if (v.clock) {
        int64_t h = 0, m = 0, s = 0;
        if (!callInt(kNatClockHours, nullptr, 0, &h) || !callInt(kNatClockMinutes, nullptr, 0, &m)) return false;
        if (hasNative(kNatClockSeconds)) callInt(kNatClockSeconds, nullptr, 0, &s);
        x = double(int32_t(h)) * 3600 + double(int32_t(m)) * 60 + double(int32_t(s));
        return true;
    }
    Json r;
    std::string err;
    uint64_t cell = 0;
    if (v.read.a.empty() || !ksTimelineCalls(v.read, r, err) || r.a.empty()) return false;
    const Json* c = r.a.back().get("cells");
    if (!c || c->a.empty() || !parseCell(c->a.front().s, cell)) return false;
    x = v.readsFloat ? double(cellF(cell)) : double(int32_t(cell));
    return true;
}

// ---- One frame of the film -------------------------------------------------------------------
struct Seen {
    bool ok = true;
    bool cam = true;
    std::vector<int> moves, turns;  // the ones that are not there, by their place in the frame's list
    std::vector<int> posers;
    std::vector<int> faces;
    std::vector<int> values;
    bool strayed = false;
    float offM = 0, offDeg = 0;
    std::string why;
    void off(const std::string& what) { ok = false; if (why.size() < 240) why += (why.empty() ? "" : "; ") + what; }
};
std::string by(double v, const char* unit) { char b[40]; snprintf(b, sizeof b, " is %.3g %s off", v, unit); return b; }

void fireCue(Take& t, int c, int n, double atS) {
    const Cue& q = t.cues[c];
    Said x;
    x.frame = n, x.name = q.name, x.at = atS, x.clockMs = realMs();
    if (q.liveOnly && !t.live) {
        x.state = "left out";
        x.reason = "a sound has no place in time that is stopped";
    } else if (!q.op.empty()) {
        const Json r = dispatchRuntimeOp(q.op, q.args, t.conn, t.gen, x.reason);
        x.pending = r.str("_asyncOpId");
        x.state = !x.reason.empty() ? "failed" : !x.pending.empty() ? "dispatched" : r.str("state", "dispatched");
        if (x.reason.empty()) x.reason = r.str("reason");
    } else {
        Json r;
        x.state = ksTimelineCalls(q.steps, r, x.reason) ? "dispatched" : "failed";
    }
    t.said.push_back(std::move(x));
}
// What the operations that take some frames have answered since.
void hearCues(Take& t) {
    for (Said& x : t.said) {
        if (x.pending.empty()) continue;
        Json r;
        std::string err;
        if (!pollRuntimeOp(x.pending, r, err)) continue;
        x.pending.clear();
        x.state = err.empty() ? r.str("state", "dispatched") : "failed";
        x.reason = err.empty() ? r.str("reason") : err;
    }
}

// Where an anchor is. Somebody the shot itself moves is where the frame puts them: the game has not worked it out yet.
bool anchorAt(const Take& t, const Frame& f, const Anchor& a, Vec3& out) {
    const Ent e = t.who[a.who].e;
    Vec3 now{};
    if (!entityExists(e) || !readPos(e, now)) return false;
    out = now;
    if (a.bone >= 0 && !readEntityBoneWorldPos(e, a.bone, {}, out)) return false;
    for (const Place& p : f.move) if (p.who == a.who) out = Vec3{out.x + p.v.x - now.x, out.y + p.v.y - now.y, out.z + p.v.z - now.z};
    return true;
}
bool sumOf(const Take& t, const Frame& f, Vec3 base, const std::vector<std::pair<int, float>>& on, Vec3& out) {
    for (const auto& [i, w] : on) {
        Vec3 p{};
        if (!anchorAt(t, f, t.anchors[i], p)) return false;
        base = Vec3{base.x + p.x * w, base.y + p.y * w, base.z + p.z * w};
    }
    out = base;
    return true;
}
// Works out the camera of a frame that goes by somebody. Somebody who is gone leaves it where it was.
void aimCamera(const Take& t, Frame& f) {
    if (!f.goesBy()) return;
    Vec3 pos{}, aim{};
    if (sumOf(t, f, f.camAt, f.camOn, pos)) f.cam = pos;
    if (f.aims && sumOf(t, f, f.aim, f.aimOn, aim) && dist3(f.cam, aim) > 1e-3f) f.camRot = lookAtRotDeg(f.cam, aim, f.roll);
}

// What stands where in this frame, and whether the camera sees whom it should: the evidence of a take.
void witness(Take& t, Frame& f, const Frame& set, double atS) {
    f.atS = atS;
    f.clockMs = realMs();
    double clock = 0;
    if (gameClock(clock)) { if (t.gameStart < 0) t.gameStart = clock - f.n * 1000.0 / t.fps; f.gameS = (clock - t.gameStart) / 1000; }
    f.camWas = set.cam, f.camRotWas = set.camRot, f.fovWas = set.fov;
    if (!t.witness) return;
    ValueOf day;
    day.clock = true;
    double hour = 0;
    if (readValue(day, hour)) f.hour = int(hour);
    f.where.clear();
    for (const Who& w : t.who) {
        Vec3 p{}, r{};
        if (entityExists(w.e)) { readPos(w.e, p); readRot(w.e, r); }
        f.where.push_back({p, r});
    }
    std::string why;
    const auto named = [](const RayHit& h) { const std::string id = h.entity.valid() ? ledgerIdOf(h.entity) : ""; return !id.empty() ? id : h.entity.valid() ? entStr(h.entity) : std::string("the world"); };
    if (t.hadCam && !f.cut) {
        RayHit h;
        const float away = dist3(t.camBefore, set.cam);
        if (away > 0.005f && away < 20 && raycast(t.camBefore, set.cam, kProbeMap | kProbeObjects | kProbeVehicles, Ent{}, h, &why) && h.answered && h.hit) f.through = named(h);
    }
    t.camBefore = set.cam;
    t.hadCam = true;
    f.seen.clear();
    if (f.n % t.viewEvery) return;
    for (size_t i = 0; i < t.who.size(); ++i) {
        const Who& w = t.who[i];
        Vec3 p{};
        if (!w.watch || !entityExists(w.e)) continue;
        if (entityKind(w.e) != "ped" || !readEntityBoneWorldPos(w.e, 21030, {}, p)) { p = f.where[i].first; p.z += 0.4f; }
        const float away = dist3(set.cam, p);
        if (away < 0.6f || away > 300) continue;
        // Both ways, because a surface stops a line only from the front: a camera inside a wall sees out of it. It ends short
        // of them, so that what they wear or sit in does not count.
        const float k = (away - 0.4f) / away;
        const Vec3 beside{set.cam.x + (p.x - set.cam.x) * k, set.cam.y + (p.y - set.cam.y) * k, set.cam.z + (p.z - set.cam.z) * k};
        SeenWho x;
        x.who = int(i);
        RayHit h;
        if (raycast(set.cam, beside, kProbeAll, w.e, h, &why) && h.answered && h.hit) x.clear = false, x.by = named(h);
        else if (raycast(beside, set.cam, kProbeMap | kProbeObjects, w.e, h, &why) && h.answered && h.hit) x.clear = false, x.by = named(h);
        f.seen.push_back(std::move(x));
    }
}

// People who act by themselves do not go exactly the same way twice, and cars less so. Where the frames before and after are
// those of another take they are put back onto its way, frame by frame, so that it never gets to be more than a small step.
constexpr float kRailPedM = 0.015f, kRailPedDeg = 1.5f, kRailTolM = 0.05f, kRailTolDeg = 3.0f;
bool sits(Ent e) {
    const uint64_t a[5] = {e.a, e.b, 0, 0, 0};
    bool in = false;
    return entityKind(e) == "ped" && hasNative(nat::kIsPedInAnyVehicle) && callBool(nat::kIsPedInAnyVehicle, a, 5, &in) && in;
}
void keepOnWay(Take& t, Frame& f) {
    for (const Rail& r : f.rail) {
        const Ent e = t.who[r.who].e;
        Vec3 p{}, d{};
        if (!entityExists(e) || sits(e) || !readPos(e, p) || !readRot(e, d)) continue;
        const float off = dist3(p, r.pos), turn = float(apart(worldTurn(d), worldTurn(r.rot)));
        f.railM = std::max(f.railM, off), f.railDeg = std::max(f.railDeg, turn);
        // A person is left alone where nobody would see it: being placed can end what they do with their hands.
        const bool person = entityKind(e) == "ped";
        if (!person || off > kRailPedM) setPos(e, r.pos);
        if (!person || turn > kRailPedDeg) setRot(e, r.rot);
        if (!person) {
            uint64_t a[4] = {e.a, e.b, 0, 0};
            packVec3(r.speed, a[2], a[3]);
            callVoid(kNatSetVelocity, a, 4);
        }
    }
}

void order(Take& t, Frame& f, const Seen* s) {
    const auto all = [&](size_t n, const std::vector<int>& some) { std::vector<int> r; if (s) return some; for (size_t i = 0; i < n; ++i) r.push_back(int(i)); return r; };
    static const std::vector<int> none;
    for (int i : all(f.move.size(), s ? s->moves : none)) setPos(t.who[f.move[i].who].e, f.move[i].v);
    for (int i : all(f.turn.size(), s ? s->turns : none)) setRot(t.who[f.turn[i].who].e, f.turn[i].v);
    if (!s || s->strayed) keepOnWay(t, f);
    std::string err;
    for (int i : all(f.pose.size(), s ? s->posers : none)) if (!poseBones(t, f.pose[i], err) && f.why.empty()) f.why = "bones of " + t.who[f.pose[i].who].id + ": " + err;
    for (int i : all(f.face.size(), s ? s->faces : none)) if (!facehold::moment(t.who[f.face[i].who].e, f.face[i].clip, f.face[i].curve) && f.why.empty()) f.why = "the face of " + t.who[f.face[i].who].id + " is not held any more";
    for (int i : all(f.set.size(), s ? s->values : none)) {
        err.clear();
        if (!sendValue(t.values[f.set[i].first], f.set[i].second, err) && f.why.empty()) f.why = t.values[f.set[i].first].name + ": " + err;
    }
    if (!s || !s->cam) camDirectorApplyPose(f.cam, false, Vec3{}, f.camRot, f.fov, f.camRot.y);
    if (!f.cued) {
        f.cued = true;
        for (int c : f.cues) fireCue(t, c, f.n, double(f.n) / t.fps);
    }
}

void look(Take& t, Frame& f, Seen& s) {
    f.unread = false;
    for (size_t i = 0; i < f.move.size(); ++i) {
        const Who& w = t.who[f.move[i].who];
        Vec3 p{};
        if (!entityExists(w.e)) { s.off(w.id + " is gone"); continue; }
        const float d = readPos(w.e, p) ? dist3(p, f.move[i].v) : 1e9f;
        s.offM = std::max(s.offM, d);
        if (!(d <= t.tolM)) { s.moves.push_back(int(i)); s.off(w.id + by(d, "m")); }
    }
    for (size_t i = 0; i < f.turn.size(); ++i) {
        const Who& w = t.who[f.turn[i].who];
        Vec3 r{};
        const double d = readRot(w.e, r) ? apart(worldTurn(r), worldTurn(f.turn[i].v)) : 360;
        s.offDeg = std::max(s.offDeg, float(d));
        if (!(d <= t.tolDeg)) { s.turns.push_back(int(i)); s.off(w.id + by(d, "degrees")); }
    }
    for (const Rail& k : f.rail) {
        const Who& w = t.who[k.who];
        Vec3 p{}, d{};
        if (!entityExists(w.e)) { s.off(w.id + " is gone"); continue; }
        if (sits(w.e) || !readPos(w.e, p) || !readRot(w.e, d)) continue;
        const float off = dist3(p, k.pos);
        const double turn = apart(worldTurn(d), worldTurn(k.rot));
        if (off <= kRailTolM && turn <= kRailTolDeg) continue;
        s.strayed = true;
        s.off(w.id + (off > kRailTolM ? by(off, "m") : by(turn, "degrees")) + " the way of the take before");
    }
    for (const Turned& j : f.joints) {
        Joint& b = t.joints[j.joint];
        Quat q;
        if (b.read && !t.runs) restSeen(t, b);
        // A clip that goes on turns the bone itself, so there is nothing to hold the angle against.
        if (t.runs || !b.read || !jointStands(t, b, q)) { f.unread = true; continue; }
        const double d = apart(b.rest * boneTurn(j.deg), q);
        s.offDeg = std::max(s.offDeg, float(d));
        if (d <= kTolDeg) continue;
        for (size_t i = 0; i < f.pose.size(); ++i) if (f.pose[i].who == b.who && std::find(s.posers.begin(), s.posers.end(), int(i)) == s.posers.end()) s.posers.push_back(int(i));
        s.off("bone " + std::to_string(b.tag) + " of " + t.who[b.who].id + by(d, "degrees"));
    }
    for (size_t i = 0; i < f.face.size(); ++i) {
        const Faced& x = f.face[i];
        const facehold::Stands now = facehold::stands(t.who[x.who].e, x.clip, x.curve, t.live);
        if (now == facehold::kNotMade) f.unread = true;
        else if (now == facehold::kOff) { s.faces.push_back(int(i)); s.off("the face of " + t.who[x.who].id + " is not at its moment"); }
    }
    for (size_t i = 0; i < f.set.size(); ++i) {
        const ValueOf& v = t.values[f.set[i].first];
        double x = 0;
        if (!readValue(v, x)) { f.unread = true; continue; }
        // The clock may have no seconds to read, and midnight is not far from one second before it.
        double off = std::fabs(x - (v.integer ? std::round(f.set[i].second) : f.set[i].second));
        if (v.clock) off = std::fmod(off, 86400), off = std::min(off, 86400 - off);
        if (off > (v.clock ? clockHasSeconds() ? 1.0 : 60.0 : v.tol)) { s.values.push_back(int(i)); s.off(v.name + " reads " + std::to_string(x)); }
    }
    Vec3 p{}, r{};
    float fov = 0;
    if (!camDirectorIsRendering()) { s.cam = false; s.off("the camera is not on the screen"); return; }
    if (!callVec3(nat::kGetFinalRenderedCamCoord, nullptr, 0, &p) || !callFloat(kNatRenderedFov, nullptr, 0, &fov)) { f.unread = true; return; }
    const uint64_t a[1] = {2};
    const bool rot = callVec3(nat::kGetFinalRenderedCamRot, a, 1, &r);
    if (rot) r = Vec3{float(r.x / kDeg), float(r.y / kDeg), float(r.z / kDeg)};
    const float d = dist3(p, f.cam);
    const double g = rot ? apart(worldTurn(r), worldTurn(f.camRot)) : 0;
    s.offM = std::max(s.offM, d);
    s.offDeg = std::max(s.offDeg, float(g));
    if (!(d <= t.tolM) || !(g <= t.tolCamDeg) || !(std::fabs(fov - f.fov) <= t.tolFov)) {
        s.cam = false;
        s.off("the camera" + (d > t.tolM ? by(d, "m") : g > t.tolCamDeg ? by(g, "degrees") : by(std::fabs(fov - f.fov), "degrees of view")));
    }
}

void finishFrame(Take& t, int at) {
    if (t.frames[at].done) return;
    t.frames[at].done = true;
    t.finished.push_back(at);
}
void finish(Take& t, const char* end, const std::string& why = "") {
    if (t.st >= kRestores) return;
    t.end = end;
    t.why = why;
    t.go(kRestores);
    t.ordered = 0;
}

// Offers the frame that stands now, or says that it has stopped standing.
void offer(Take& t, Frame& f, FilmDesk& d, int settle) {
    FilmSlot& s = d.slot[++t.seq % kFilmSlots];
    s.seq = 0;
    MemoryBarrier();
    s.frame = f.n;
    s.settle = settle >= 0 && settle == t.settle ? (settle + (t.per > 1)) * t.per : settle;
    s.since = t.stoodAt;
    s.until = kFilmStands;
    s.flags = f.confirmed ? 1u : 0u;
    s.offM = f.offM, s.offDeg = f.offDeg, s.ticks = f.ticks;
    s.result = 0;
    MemoryBarrier();
    s.seq = t.seq;
    t.out[t.seq] = t.cur;
    t.outAt[t.seq] = nowMs();
}
// A game frame as the helper counts: by itself, or with frame generation by the presents there had been in it.
int64_t mark(const Take& t, int64_t frame) { return t.per == 1 ? frame : frame >= t.countsFrame ? t.countNow : t.countBefore; }

// What the helper has said since. A frame it has no picture of goes to the end of the list, if the game can stand so again.
void answers(Take& t, FilmDesk& d) {
    for (auto it = t.out.begin(); it != t.out.end();) {
        const FilmSlot& s = d.slot[it->first % kFilmSlots];
        const bool said = s.doneSeq == it->first;
        if (!said && nowMs() - t.outAt[it->first] < 4000 + std::max(0, t.settle) * 100.0) { ++it; continue; }
        const int at = it->second;
        const bool got = said && s.result == 1;
        t.outAt.erase(it->first);
        it = t.out.erase(it);
        Frame& f = t.frames[at];
        if (got) { finishFrame(t, at); continue; }
        if (f.done || at == t.cur) continue;
        if (++f.tries < kTries && !t.runs) { ++t.retakes; t.todo.push_back(at); }
        else { f.why = "no picture of it came in time"; finishFrame(t, at); }
    }
}

void nextFrame(Take& t) {
    while (!t.todo.empty() && t.frames[t.todo.front()].done) t.todo.pop_front();
    if (t.todo.empty()) { t.cur = -1; t.go(kEnds); return; }
    t.cur = t.todo.front();
    t.todo.pop_front();
    t.ordered = 0;
    t.go(t.runs ? kSteps : kOrders);
}
// Time that stands still is not quite still: about a sixtieth of it goes on (a frame never lasts zero), and in a long take
// a person's own pose moves by degrees under the turns of the shot. So how a bone stands by itself is worked out anew
// from every frame that was confirmed, just before the next is ordered: for the bones whose own value is not seen (restSeen).
void restNow(Take& t) {
    if (t.shown < 0) {
        if (std::any_of(t.who.begin(), t.who.end(), [](const Who& w) { return w.posed; })) return;
        for (Joint& j : t.joints) { Quat q; if (j.read && !j.known && jointStands(t, j, q)) keepRest(j, q); }
        return;
    }
    for (const Turned& x : t.frames[t.shown].joints) { Quat q; Joint& j = t.joints[x.joint]; if (j.read && !j.known && jointStands(t, j, q)) keepRest(j, q * inv(boneTurn(x.deg))); }
}
void begin(Take& t, int64_t frame) {
    if (!t.runs) restNow(t);
    t.shown = -1;
    Frame& f = t.frames[t.cur];
    f.ticks = 0;
    f.reaims = 0;
    f.why.clear();
    aimCamera(t, f);
    order(t, f, nullptr);
    t.ordered = t.last = frame;
}
void startCuts(Take& t, FilmDesk& d) {
    ++t.rounds;
    t.cut = t.blind = 0;
    t.cutAt = 0;
    t.gapOff = 0;
    d.flip = 0;
    d.per = t.per = tapPicturesPerFrame();
    d.round = t.rounds;
    d.phase = kFilmMeasures;
    t.go(kCutting);
}

void restore(Take& t) {
    if (t.scaled) timeScale(t, float(t.scaleWas));
    camDirectorReleaseIfOwner(t.name);
    std::string err;
    for (const Json& steps : t.after) { Json out; err.clear(); if (!ksTimelineCalls(steps, out, err)) t.restored.push("afterwards: " + err); }
    for (Who& w : t.who) {
        if (!entityExists(w.e)) continue;
        if (w.faced) facehold::letGo(w.e);
        if (w.posed) {
            for (const Joint& j : t.joints) if (&t.who[j.who] == &w) dispatchRuntimeOp("pose.clear", Json::object().set("entity", entStr(w.e)).set("bone", j.tag), t.conn, t.gen, err);
        }
        if (w.had && (w.moves || w.back)) setPos(w.e, w.pos);
        if (w.had && (w.turns || w.back)) setRot(w.e, w.rot);
    }
    for (ValueOf& v : t.values) if (v.touched) { err.clear(); if (!sendValue(v, v.restore, err)) t.restored.push(v.name + ": " + err); }
}
void checkRestored(Take& t) {
    for (const Who& w : t.who) {
        if (!w.had || !entityExists(w.e)) continue;
        Vec3 p{}, r{};
        if ((w.moves || w.back) && (!readPos(w.e, p) || dist3(p, w.pos) > 0.25f)) t.restored.push(w.id + " is not back where it was");
        if ((w.turns || w.back) && (!readRot(w.e, r) || apart(worldTurn(r), worldTurn(w.rot)) > 5)) t.restored.push(w.id + " is not turned as it was");
    }
    float s = 1;
    if (!simAdapter() && hasNative(kNatGetTimeScale) && callFloat(kNatGetTimeScale, nullptr, 0, &s) && std::fabs(s - t.scaleWas) > 0.01) t.restored.push("the game does not run at its speed");
}

// ---- Live ------------------------------------------------------------------------------------
float shortWay(float a, float b) { const float d = std::fmod(b - a + 540.0f, 360.0f); return (d < 0 ? d + 360.0f : d) - 180.0f; }
Vec3 between(Vec3 a, Vec3 b, float u) { return Vec3{a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u}; }
Vec3 turned(Vec3 a, Vec3 b, float u) { return Vec3{a.x + shortWay(a.x, b.x) * u, a.y + shortWay(a.y, b.y) * u, a.z + shortWay(a.z, b.z) * u}; }
// The state between two frames of the film, as the game is faster than it. Bones only go from frame to frame.
Frame mixed(const Take& t, int i, float u, bool bones) {
    const Frame& a = t.frames[i];
    const Frame* b = size_t(i + 1) < t.frames.size() && !t.frames[i + 1].cut && u > 0 ? &t.frames[i + 1] : nullptr;
    Frame m;
    m.n = a.n, m.cued = true;
    m.move = a.move, m.turn = a.turn, m.set = a.set, m.face = a.face;
    if (bones) m.pose = a.pose;
    m.cam = a.cam, m.camRot = a.camRot, m.fov = a.fov, m.roll = a.roll, m.aims = a.aims;
    if (b) {
        if (a.move.size() == b->move.size())
            for (size_t k = 0; k < m.move.size(); ++k) if (a.move[k].who == b->move[k].who && dist3(a.move[k].v, b->move[k].v) * t.fps < 150) m.move[k].v = between(a.move[k].v, b->move[k].v, u);
        if (a.turn.size() == b->turn.size())
            for (size_t k = 0; k < m.turn.size(); ++k) if (a.turn[k].who == b->turn[k].who) m.turn[k].v = turned(a.turn[k].v, b->turn[k].v, u);
        if (a.face.size() == b->face.size())
            for (size_t k = 0; k < m.face.size(); ++k) if (a.face[k].who == b->face[k].who) m.face[k].clip += (b->face[k].clip - a.face[k].clip) * u, m.face[k].curve += (b->face[k].curve - a.face[k].curve) * u;
        if (a.set.size() == b->set.size())
            for (size_t k = 0; k < m.set.size(); ++k) if (a.set[k].first == b->set[k].first && !t.values[a.set[k].first].integer) m.set[k].second += (b->set[k].second - a.set[k].second) * u;
        m.fov += (b->fov - a.fov) * u;
        m.roll += (b->roll - a.roll) * u;
    }
    // By whom it goes is worked out for both ends with everybody where they are now.
    Vec3 p0 = a.cam, p1 = b ? b->cam : a.cam, q0{}, q1{};
    if (a.goesBy()) sumOf(t, m, a.camAt, a.camOn, p0);
    if (b && b->goesBy()) sumOf(t, m, b->camAt, b->camOn, p1);
    m.cam = b ? between(p0, p1, u) : p0;
    if (a.aims && sumOf(t, m, a.aim, a.aimOn, q0)) {
        if (b && b->aims && sumOf(t, m, b->aim, b->aimOn, q1)) q0 = between(q0, q1, u);
        if (dist3(m.cam, q0) > 1e-3f) m.camRot = lookAtRotDeg(m.cam, q0, m.roll);
    } else if (b && !b->aims) m.camRot = turned(a.camRot, b->camRot, u);
    return m;
}
void play(Take& t) {
    const double s = (realMs() - t.goAt) / 1000;
    if (t.sentAt >= 0) {
        Frame& f = t.frames[t.sentAt];
        if (!f.done) {
            Seen seen;
            look(t, t.sent, seen);
            f.confirmed = seen.ok, f.unread = t.sent.unread || !f.joints.empty();
            f.offM = seen.offM, f.offDeg = seen.offDeg, f.ticks = 1;
            if (!seen.ok) f.why = seen.why;
            finishFrame(t, t.sentAt);
        }
    }
    const int n = int(std::floor(s * t.fps + 1e-6));
    const int last = int(t.frames.size()) - 1, at = std::min(n, last);
    for (int k = t.cur + 1; k <= at; ++k) {
        for (int c : t.frames[k].cues) fireCue(t, c, k, s);
        // Also the last one, when the film was over before the game came to it.
        if (k < at || n > last) { t.frames[k].why = "the game was slower than the film here"; ++t.missed; finishFrame(t, k); }
    }
    if (n > last) return finish(t, "finished");
    const bool fresh = at != t.cur;
    Frame m = mixed(t, at, float(s * t.fps - at), fresh);
    order(t, m, nullptr);
    if (fresh) {
        if (!m.why.empty() && t.frames[at].why.empty()) t.frames[at].why = m.why;
        witness(t, t.frames[at], m, s);
        t.cur = at;
    }
    m.why.clear();
    t.sent = std::move(m);
    t.sentAt = at;
}

void step(Take& t) {
    ++t.tick;
    const double now = nowMs();
    if (t.lastTickAt > 0 && now - t.lastTickAt < 250) t.frameMs += (now - t.lastTickAt - t.frameMs) * 0.1;
    t.lastTickAt = now;
    const int64_t frame = gameFrame(t.tick);
    if (frame != t.countsFrame) { t.countsFrame = frame; t.countBefore = t.countNow; t.countNow = tapPresents(); }
    if (t.st == kLoading) return;
    hearCues(t);
    if (t.st == kOver) return;
    FilmDesk* d = t.pictures ? tapFilmDesk() : nullptr;
    if (t.pictures && !d && t.st < kRestores) return finish(t, "failed", "the game's frames are not being copied");
    if (d && t.st >= kSteps && t.st <= kEnds) {
        answers(t, *d);
        // Presents and game frames run side by side. When they no longer do (a load, a pause), it is measured again.
        const int64_t gap = tapPresents() - frame;
        t.gapOff = t.per == 1 && (gap < t.gapLow - 1 || gap > t.gapHigh + 1) ? t.gapOff + 1 : 0;
        if (t.gapOff > 12) {
            if (t.rounds >= 6) return finish(t, "failed", "the game's pictures and the frames it works out keep running apart, so which picture shows what cannot be told: is frame generation switching on and off?");
            for (const auto& o : t.out) if (!t.frames[o.second].done && o.second != t.cur) t.todo.push_back(o.second);
            if (t.cur >= 0) t.todo.push_front(t.cur);
            t.out.clear();
            t.outAt.clear();
            t.cur = -1;
            if (t.todo.empty()) return finish(t, "finished");  // the last picture had just come
            return startCuts(t, *d);
        }
    }
    switch (t.st) {
    case kWaits: {  // the helper says that it watches
        if (d && d->reader != t.id) {
            if (now - t.since > 15000) finish(t, "failed", "the capture helper did not come to watch this take");
            return;
        }
        std::string err;
        if (!camDirectorEnsure(t.conn, t.gen, t.name, err)) return finish(t, "failed", "the camera: " + err);
        Frame& f = t.frames[t.todo.front()];
        aimCamera(t, f);
        camDirectorApplyPose(f.cam, false, Vec3{}, f.camRot, f.fov, f.camRot.y);
        for (const auto& [v, x] : f.set) sendValue(t.values[v], x, err);  // the hour too: noon is not looked at with night eyes
        t.startedAt = now;
        return t.go(kEyes);
    }
    case kEyes: {
        // The game's exposure gets used to a view over time. Stopped at the cut, the whole take would be as bright as the
        // view before it asked for.
        if ((d || t.live) && now - t.since < t.eyesMs) return;
        std::string err;
        if (t.live) {
            if (!camDirectorIsRendering() && now - t.since < t.eyesMs + 2000) { if (++t.holds % 30 == 0) camDirectorTryFallback(); return; }
            for (Who& w : t.who) w.had = readPos(w.e, w.pos) && readRot(w.e, w.rot);
            return t.go(kReady);
        }
        timeScale(t, 0);
        // A turn that somebody left on a bone of the shot would count as part of how it stands by itself.
        for (const Joint& j : t.joints) dispatchRuntimeOp("pose.clear", Json::object().set("entity", entStr(t.who[j.who].e)).set("bone", j.tag), t.conn, t.gen, err);
        t.holds = 0;
        return t.go(kHolds);
    }
    case kHolds: {  // everything stands: how the bones are without the shot's turns
        if (++t.holds < 6) return;
        if (!camDirectorIsRendering() && now - t.since < 2000) { if (t.holds % 30 == 0) camDirectorTryFallback(); return; }
        for (Joint& j : t.joints) { j.read = jointStands(t, j, j.rest); j.first = j.rest; }
        for (Who& w : t.who) w.had = readPos(w.e, w.pos) && readRot(w.e, w.rot);
        if (d) return startCuts(t, *d);
        return nextFrame(t);
    }
    case kCutting: {  // the camera cuts between two lenses, and the helper sees in which present each cut shows
        const int64_t gap = tapPresents() - frame;
        if (!t.cut || frame - t.cutAt >= kCutHolds) {
            if (t.cut && !camDirectorIsRendering()) ++t.blind;
            if (!t.cut) t.gapLow = t.gapHigh = gap;
            if (++t.cut > kCuts) {
                MemoryBarrier();
                d->first = t.seq + 1;
                d->phase = kFilmFilms;
                return t.go(kMeasured);
            }
            const Frame& f = t.frames[t.todo.front()];
            camDirectorApplyPose(f.cam, false, Vec3{}, f.camRot, t.cut % 2 ? std::max(12.0f, f.fov * 0.45f) : f.fov, f.camRot.y);
            t.cutAt = frame;
            d->flipAt = mark(t, frame);
            MemoryBarrier();
            d->flip = t.cut;
        }
        t.gapLow = std::min(t.gapLow, gap);
        t.gapHigh = std::max(t.gapHigh, gap);
        // Frame generation that began only now: from the start, counted the other way.
        if (t.per == 1 && t.gapHigh - t.gapLow > 40 && t.rounds < 6) startCuts(t, *d);
        return;
    }
    case kMeasured:
        if (d->measured == t.rounds) return nextFrame(t);
        if (now - t.since > 5000) finish(t, "failed", t.blind ? "another camera had the picture in " + std::to_string(t.blind) + " of " + std::to_string(kCuts) + " cuts, so nobody could see in which picture a change shows" : "the capture helper could not tell in which picture a change shows");
        return;
    case kReady:  // everything of the first frame stands, until film.go has said when it begins
        if (!t.goAt && now - t.since > kReadyMs) return finish(t, "failed", "nobody let it begin (film.go)");
        if (!t.goAt || realMs() < t.goAt) {
            Frame m = mixed(t, 0, 0, false);
            order(t, m, nullptr);
            return;
        }
        t.go(kPlays);
        return play(t);
    case kPlays: return play(t);
    case kSteps: {  // the world goes on by exactly one frame of the film
        double clock = 0;
        const Frame& f = t.frames[t.cur];
        // The film's own clock starts with its first frame, not before the camera's cuts: some time passes in those too.
        if (!gameClock(clock)) return finish(t, "failed", "the game's clock cannot be read here, so world: \"runs\" cannot be filmed");
        if (t.gameStart < 0) t.gameStart = clock - f.n * 1000.0 / t.fps;
        const double left = t.gameStart + f.n * 1000.0 / t.fps - clock;
        if (left < 1.5 || now - t.since > 5000) {
            timeScale(t, 0);
            t.frames[t.cur].offMs = float(-left);
            return t.go(kOrders);
        }
        // Not all at once: a game frame is never exactly as long as the last one.
        timeScale(t, float(std::clamp((left > 5 ? left * 0.85 : left) / std::max(1.0, t.frameMs), 0.001, 1.0)));
        return;
    }
    case kOrders: {
        Frame& f = t.frames[t.cur];
        if (!t.ordered) {
            begin(t, frame);
            return;
        }
        if (frame == t.last) return;  // the game has worked out nothing since
        t.last = frame;
        ++f.ticks;
        if (f.goesBy() && f.reaims < kReaims) {
            const Vec3 p = f.cam, r = f.camRot;
            aimCamera(t, f);
            if (dist3(p, f.cam) > 0.002f || apart(worldTurn(r), worldTurn(f.camRot)) > 0.02) {
                ++f.reaims;
                camDirectorApplyPose(f.cam, false, Vec3{}, f.camRot, f.fov, f.camRot.y);
                return;
            }
        }
        Seen s;
        look(t, f, s);
        const bool given = !s.ok && f.ticks >= (t.badRun >= 3 ? kPatienceKnown : kPatience);
        if (!s.ok && !given) { if (f.ticks % 3 == 0) order(t, f, &s); return; }
        f.confirmed = s.ok;
        f.offM = s.offM, f.offDeg = s.offDeg;
        if (!s.ok) f.why = s.why; else f.why.clear();
        t.badRun = s.ok ? 0 : t.badRun + 1;
        if (s.ok) t.shown = t.cur;
        if (f.atS < 0) witness(t, f, f, double(f.n) / t.fps);
        t.stoodAt = mark(t, frame - 1);
        t.stood = frame - 1;  // what was read now, the game had worked out in the frame before
        if (!d || f.skip) { finishFrame(t, t.cur); return nextFrame(t); }
        if (int(t.out.size()) >= kFilmSlots - 1) { --f.ticks; return; }  // no room to say so yet
        const int settle = t.settle >= 0 ? t.settle : f.tries ? -1 : d->settle;
        offer(t, f, *d, settle);
        t.holds = settle;
        return t.go(kStands);
    }
    case kStands: {
        Frame& f = t.frames[t.cur];
        FilmSlot& mine = d->slot[t.seq % kFilmSlots];
        const bool answered = !t.out.count(t.seq);
        // Fixed: it has stood long enough. Else, and where the world goes on after it, the helper says when.
        const bool enough = answered || (t.holds >= 0 && !t.runs && t.per == 1 && !d->busy && frame - t.stood >= t.holds + d->slack + std::clamp(int(std::ceil(kSpareMs / std::max(1.0, t.frameMs))), 1, 8));
        if (enough) {
            if (answered && !f.done) {
                if (++f.tries < kTries) { ++t.retakes; mine.until = mark(t, frame); t.ordered = 0; return t.go(kOrders); }
                f.why = "no picture of it came in time";
                finishFrame(t, t.cur);
            }
            mine.until = mark(t, frame);
            nextFrame(t);
            if (t.st == kOrders) begin(t, frame);  // the next one is ordered in this same game frame
            return;
        }
        if (frame == t.last) return;
        t.last = frame;
        if (!f.confirmed) return;
        Seen s;
        look(t, f, s);
        if (s.ok) return;
        // Something moved it: what the helper has until here counts, and the frame is ordered anew.
        mine.until = mark(t, frame - 1);
        t.shown = -1;
        if (++f.tries >= kTries * 4) return finish(t, "failed", "frame " + std::to_string(f.n) + " does not stay as it was set: " + s.why);
        ++t.retakes;
        t.ordered = 0;
        return t.go(kOrders);
    }
    case kEnds:
        if (!t.out.empty()) return;
        if (!t.todo.empty()) return nextFrame(t);
        return finish(t, "finished");
    case kRestores:
        if (!t.ordered) {
            if (d) { MemoryBarrier(); d->phase = kFilmOver; }
            restore(t);
            t.ordered = 1;
            t.holds = 0;
            return;
        }
        if (++t.holds < 5) return;
        checkRestored(t);
        t.endedAt = now;
        t.go(kOver);
        return;
    default: return;
    }
}

// ---- Operations ------------------------------------------------------------------------------
bool intsIn(const Json* v, std::vector<int>& out, int most) {
    if (!v) return true;
    if (!v->isArr()) return false;
    for (const Json& x : v->a) { if (!x.isNum() || x.n < 0 || x.n >= most) return false; out.push_back(int(x.n)); }
    return true;
}
bool row(const Json& r, size_t n) {
    if (!r.isArr() || r.a.size() != n) return false;
    return std::all_of(r.a.begin(), r.a.end(), [](const Json& v) { return v.isNum() && std::isfinite(v.n); });
}
Vec3 vecAt(const Json& r, size_t i) { return Vec3{float(r.a[i].n), float(r.a[i + 1].n), float(r.a[i + 2].n)}; }

// The steps of one native, as a timeline's own: ordinary calls and no other.
bool stepsIn(const Json* v, Json& out) {
    if (!v || !v->isArr() || v->a.empty() || v->a.size() > 8) return false;
    for (const Json& s : v->a) if (s.str("op") != "call" || s.boolean("unsafe", false) || !s.get("args") || !s.get("args")->isArr()) return false;
    out = *v;
    return true;
}

Json statusOf(const Take& t, size_t since) {
    int confirmed = 0;
    for (int at : t.finished) confirmed += t.frames[at].confirmed;
    Json rows = Json::array();
    size_t i = since;
    for (; i < t.finished.size() && i < since + 500; ++i) {
        const Frame& f = t.frames[t.finished[i]];
        Json r = Json::object().set("frame", f.n).set("confirmed", f.confirmed).set("offMm", r3(f.offM * 1000.0)).set("offDeg", r3(f.offDeg)).set("ticks", f.ticks);
        if (f.skip) r.set("skipped", true);
        if (f.unread) r.set("unread", true);
        if (t.runs) r.set("offMs", r3(f.offMs));
        if (f.tries) r.set("again", f.tries);
        if (!f.why.empty()) r.set("why", f.why);
        if (t.witness && f.atS >= 0) {
            Json where = Json::array(), seen = Json::array();
            for (const auto& [p, h] : f.where) where.push(Json::array().push(r3(p.x)).push(r3(p.y)).push(r3(p.z)).push(r3(h.z)).push(r3(h.x)).push(r3(h.y)));
            for (const SeenWho& x : f.seen) seen.push(Json::array().push(x.who).push(x.clear).push(x.by));
            r.set("at", r3(f.atS)).set("clockMs", r3(f.clockMs)).set("game", r3(f.gameS)).set("where", std::move(where)).set("seen", std::move(seen))
                .set("cam", Json::array().push(r3(f.camWas.x)).push(r3(f.camWas.y)).push(r3(f.camWas.z)).push(r3(f.camRotWas.x)).push(r3(f.camRotWas.y)).push(r3(f.camRotWas.z)).push(r3(f.fovWas)));
            if (!f.through.empty()) r.set("through", f.through);
            if (f.hour >= 0) r.set("hour", f.hour);
            if (!f.rail.empty()) r.set("strayedM", r3(f.railM)).set("strayedDeg", r3(f.railDeg));
        }
        rows.push(std::move(r));
    }
    double moved = 0;
    for (const Joint& j : t.joints) moved = std::max(moved, j.moved);
    const double end = t.endedAt > 0 ? t.endedAt : nowMs();
    Json cues = Json::array();
    for (const Said& x : t.said) cues.push(Json::object().set("frame", x.frame).set("cue", x.name).set("state", x.state).set("reason", x.reason).set("at", r3(x.at)).set("clockMs", r3(x.clockMs)));
    return Json::object().set("film", double(t.id)).set("state", t.st == kOver ? t.end : std::string(kStateName[t.st])).set("reason", t.why)
        .set("total", t.total).set("loaded", int(t.frames.size())).set("done", int(t.finished.size())).set("confirmed", confirmed).set("again", t.retakes)
        .set("measuredTimes", t.rounds).set("gameFrameMs", r3(t.frameMs)).set("ms", t.startedAt > 0 ? r3(end - t.startedAt) : 0.0)
        .set("restMovedDeg", r3(moved)).set("frames", std::move(rows)).set("next", double(i)).set("cues", std::move(cues)).set("missed", t.missed).set("notRestored", t.restored)
        .set("hud", !t.hidden).set("hudWhy", t.hudWhy);
}

// { total, who: [handle], fps, world, pictures, settle, joints: [[who, tag, index, tag above, its index]], values, cues }
Json opStart(const Json& req, int conn, uint64_t gen, std::string& err) {
    simCannot("drawn");
    if (g_take && g_take->st != kOver && g_take->st != kLoading) { err = "film.start: a take is being filmed now (film.stop ends it)"; return {}; }
    auto t = std::make_unique<Take>();
    t->conn = conn;
    t->gen = gen;
    t->total = int(req.num("total", 0));
    if (t->total < 1 || t->total > kMostFrames) { err = "film.start: total is 1 to 20000 frames"; return {}; }
    t->fps = req.num("fps", 30);
    if (!(t->fps >= 1 && t->fps <= 120)) { err = "film.start: fps is 1 to 120"; return {}; }
    const std::string world = req.str("world", "held");
    if (world != "held" && world != "runs") { err = "film.start: world is \"held\" or \"runs\""; return {}; }
    t->runs = world == "runs";
    t->pictures = req.boolean("pictures", true);
    t->live = req.boolean("live", false);
    t->hud = req.boolean("hud", true);
    t->witness = req.boolean("witness", false);
    t->eyesMs = std::clamp(req.num("eyesMs", kEyesMs), 0.0, 10000.0);
    t->viewEvery = std::max(1, int(t->fps / 8));
    if (t->live) {
        if (t->pictures) { err = "film.start: live takes no pictures of its own (pictures: false); a recording of the game does"; return {}; }
        t->runs = true;
        t->tolM = kLiveTolM, t->tolDeg = kLiveTolDeg, t->tolCamDeg = kLiveTolCamDeg, t->tolFov = kLiveTolFov;
    }
    t->settle = int(req.num("settle", -1));
    if (t->settle < -1 || t->settle > 240) { err = "film.start: settle is 0 to 240 game frames, or -1 until the picture stands still"; return {}; }
    if (t->pictures && !tapFilmDesk()) { err = "film.start: ask for the game's frames first (frame.tap)"; return {}; }
    if (const Json* w = req.get("who")) {
        if (!w->isArr() || w->a.size() > kMostWho) { err = "film.start: who is a list of at most 64 entities"; return {}; }
        for (const Json& h : w->a) {
            Who x;
            if (!h.isStr() || (!parseEntStr(h.s, x.e) && !ledgerLookup(h.s, x.e)) || !entityExists(x.e)) { err = "film.start: there is no entity " + h.dump().substr(0, 60); return {}; }
            x.id = ledgerIdOf(x.e);
            if (x.id.empty()) x.id = h.s;
            t->who.push_back(x);
        }
    }
    std::vector<int> some;
    if (!intsIn(req.get("watch"), some, int(t->who.size()))) { err = "film.start: watch are numbers of who"; return {}; }
    for (int i : some) t->who[i].watch = true;
    some.clear();
    if (!intsIn(req.get("back"), some, int(t->who.size()))) { err = "film.start: back are numbers of who"; return {}; }
    for (int i : some) t->who[i].back = true;
    if (const Json* as = req.get("anchors"))
        for (const Json& r : as->a) {
            const Json* who = r.get("who");
            if (!who || !who->isNum() || who->n < 0 || who->n >= double(t->who.size())) { err = "film.start: an anchor is { who, bone? }"; return {}; }
            Anchor a;
            a.who = int(who->n);
            if (const Json* b = r.get("bone")) a.bone = resolvePedBoneId(*b);
            t->anchors.push_back(a);
        }
    if (const Json* as = req.get("after"))
        for (const Json& r : as->a) { Json steps; if (!stepsIn(&r, steps)) { err = "film.start: after is a list of natives"; return {}; } t->after.push_back(std::move(steps)); }
    if (const Json* js = req.get("joints"))
        for (const Json& r : js->a) {
            if (!row(r, 5) || r.a[0].n < 0 || r.a[0].n >= double(t->who.size())) { err = "film.start: a joint is [who, tag, index, tag above, its index]"; return {}; }
            Joint j;
            j.who = int(r.a[0].n), j.tag = int(r.a[1].n), j.index = int(r.a[2].n), j.above = int(r.a[3].n), j.aboveIndex = int(r.a[4].n);
            t->joints.push_back(j);
        }
    if (const Json* vs = req.get("values"))
        for (const Json& r : vs->a) {
            ValueOf v;
            v.name = r.str("name", "value");
            v.slot = int(r.num("slot", -1));
            v.integer = r.boolean("integer", false);
            v.tol = r.num("tolerance", 0.01);
            v.restore = r.num("restore", 0);
            v.readsFloat = r.boolean("readsFloat", true);
            v.clock = r.boolean("clock", false);
            if (v.clock) {
                v.integer = true;
                if (!readValue(v, v.restore)) { err = "film.start: the game's clock cannot be read here"; return {}; }
                t->values.push_back(std::move(v));
                continue;
            }
            if (!stepsIn(r.get("steps"), v.steps) || v.slot < 0 || size_t(v.slot) >= v.steps.a.back().get("args")->a.size() || !r.has("restore")) { err = "film.start: value " + v.name + " needs one native, which argument it is, and what to put back"; return {}; }
            if (r.has("read") && !stepsIn(r.get("read"), v.read)) { err = "film.start: read of value " + v.name + " is one native"; return {}; }
            t->values.push_back(std::move(v));
        }
    if (const Json* cs = req.get("cues"))
        for (const Json& r : cs->a) {
            Cue c;
            c.name = r.str("name", "cue");
            c.liveOnly = r.boolean("liveOnly", false);
            c.op = r.str("op");
            if (const Json* a = r.get("args")) c.args = *a;
            if (c.op.empty() ? !stepsIn(r.get("steps"), c.steps) : c.op.rfind("film.", 0) == 0) { err = "film.start: cue " + c.name + " is one to eight natives, or an operation (op, args)"; return {}; }
            t->cues.push_back(std::move(c));
        }
    t->id = std::max<int64_t>(g_next + 1, int64_t(realMs()));  // also another one than an addon before this one gave
    g_next = t->id;
    t->name = "film:" + std::to_string(t->id);
    g_take = std::move(t);
    return envelope("dispatched", kProvider, g_take->name, Json::object().set("film", double(g_take->id)));
}

Take* takeOf(const Json& req, const char* op, std::string& err) {
    if (g_take && (!req.has("film") || int64_t(req.num("film", 0)) == g_take->id)) return g_take.get();
    err = std::string(op) + ": there is no such take";
    return nullptr;
}

// One frame: { n, cam: [x,y,z, pitch,roll,yaw, fov], move: [[who,x,y,z]], turn: [[who,p,r,y]], pose: [[who, bones]],
// joints: [[joint,x,y,z]], set: [[value,v]], cue: [i], skip }
bool frameIn(Take& t, const Json& j, Frame& f, std::string& err) {
    const auto bad = [&](const char* what) { err = "film.add: frame " + std::to_string(f.n) + ": " + what; return false; };
    f.n = int(j.num("n", -1));
    if (f.n < 0 || (!t.frames.empty() && f.n <= t.frames.back().n)) return bad("n counts up");
    const Json* c = j.get("cam");
    if (!c || !row(*c, 7)) return bad("cam is [x, y, z, pitch, roll, yaw, fov]");
    f.cam = vecAt(*c, 0), f.camRot = vecAt(*c, 3), f.fov = float(c->a[6].n);
    f.camAt = f.cam;
    f.skip = j.boolean("skip", false);
    f.cut = j.boolean("cut", false);
    if (const Json* v = j.get("rail"))
        for (const Json& r : v->a) {
            if (!row(r, 10) || r.a[0].n < 0 || r.a[0].n >= double(t.who.size())) return bad("rail are rows of [who, x, y, z, pitch, roll, yaw, and the speed in metres a second as x, y, z]");
            f.rail.push_back({int(r.a[0].n), vecAt(r, 1), vecAt(r, 4), vecAt(r, 7)});
        }
    const auto shares = [&](const char* key, std::vector<std::pair<int, float>>& to) {
        const Json* v = j.get(key);
        if (!v) return true;
        for (const Json& r : v->a) { if (!row(r, 2) || r.a[0].n < 0 || r.a[0].n >= double(t.anchors.size())) return false; to.push_back({int(r.a[0].n), float(r.a[1].n)}); }
        return true;
    };
    if (!shares("camOn", f.camOn) || !shares("aimOn", f.aimOn)) return bad("camOn and aimOn are rows of [anchor, share]");
    if (const Json* a = j.get("aim")) { if (!row(*a, 3)) return bad("aim is [x, y, z]"); f.aim = vecAt(*a, 0); f.aims = true; f.roll = float(j.num("roll", 0)); }
    const int people = int(t.who.size());
    const auto places = [&](const char* key, std::vector<Place>& to, int most) {
        const Json* v = j.get(key);
        if (!v) return true;
        for (const Json& r : v->a) { if (!row(r, 4) || r.a[0].n < 0 || r.a[0].n >= most) return false; to.push_back({int(r.a[0].n), vecAt(r, 1)}); }
        return true;
    };
    std::vector<Place> js;
    if (!places("move", f.move, people) || !places("turn", f.turn, people)) return bad("move and turn are rows of [who, x, y, z]");
    if (!places("joints", js, int(t.joints.size()))) return bad("joints are rows of [joint, x, y, z]");
    for (const Place& p : js) f.joints.push_back({p.who, p.v});
    if (const Json* v = j.get("pose"))
        for (const Json& r : v->a) {
            if (!r.isArr() || r.a.size() != 2 || !r.a[0].isNum() || r.a[0].n < 0 || r.a[0].n >= people || !r.a[1].isArr()) return bad("pose are rows of [who, bones]");
            f.pose.push_back({int(r.a[0].n), r.a[1]});
        }
    if (const Json* v = j.get("face"))
        for (const Json& r : v->a) { if (!row(r, 3) || r.a[0].n < 0 || r.a[0].n >= people) return bad("face are rows of [who, second of the clip, second of the values]"); f.face.push_back({int(r.a[0].n), float(r.a[1].n), float(r.a[2].n)}); }
    if (const Json* v = j.get("set"))
        for (const Json& r : v->a) { if (!row(r, 2) || r.a[0].n < 0 || r.a[0].n >= double(t.values.size())) return bad("set are rows of [value, number]"); f.set.push_back({int(r.a[0].n), r.a[1].n}); }
    if (!intsIn(j.get("cue"), f.cues, int(t.cues.size()))) return bad("cue are numbers of cues");
    return true;
}
Json opAdd(const Json& req, int, uint64_t, std::string& err) {
    Take* t = takeOf(req, "film.add", err);
    if (!t) return {};
    const Json* fs = req.get("frames");
    if (t->st != kLoading || !fs || !fs->isArr() || t->frames.size() + fs->a.size() > size_t(t->total)) { err = "film.add: frames of a take that is not complete yet"; return {}; }
    for (const Json& j : fs->a) {
        Frame f;
        if (!frameIn(*t, j, f, err)) return {};
        for (const Place& p : f.move) t->who[p.who].moves = true;
        for (const Place& p : f.turn) t->who[p.who].turns = true;
        for (const Faced& p : f.face) t->who[p.who].faced = true;
        t->frames.push_back(std::move(f));
    }
    if (int(t->frames.size()) == t->total) {
        if (t->live && t->frames.back().n != t->total - 1) { err = "film.add: a live take has every frame, from 0 on"; return {}; }
        for (int i = 0; i < t->total; ++i) t->todo.push_back(i);
        if (FilmDesk* d = t->pictures ? tapFilmDesk() : nullptr) {
            d->phase = kFilmNone;
            d->round = d->flip = 0;
            t->seq = std::max<int64_t>(int64_t(d->first), t->id * 100);  // never one that an earlier take has had
            MemoryBarrier();
            d->take = t->id;
        }
        t->go(kWaits);
    }
    return envelope("dispatched", kProvider, t->name, Json::object().set("loaded", int(t->frames.size())).set("total", t->total));
}
Json opStatus(const Json& req, int, uint64_t, std::string& err) {
    simCannot("drawn");
    Take* t = takeOf(req, "film.status", err);
    if (!t) return {};
    return envelope("verified", kProvider, t->name, statusOf(*t, size_t(std::max(0.0, req.num("since", 0)))), Json::object().set("method", "every frame's state is read back from the game before it is filmed"));
}
// When second 0 of a live take is, on the clock of startClockMs and clockMs.
Json opGo(const Json& req, int, uint64_t, std::string& err) {
    Take* t = takeOf(req, "film.go", err);
    if (!t) return {};
    if (t->st != kReady || t->goAt) { err = std::string("film.go: the take is not waiting to begin (") + (t->st == kOver ? t->end : std::string(kStateName[t->st])) + ")"; return {}; }
    const double now = realMs(), at = req.num("atClockMs", now);
    if (at < now - 200 || at > now + kReadyMs) { err = "film.go: atClockMs is at most 30 s from now, and not past"; return {}; }
    t->goAt = at;
    return envelope("dispatched", kProvider, t->name, Json::object().set("film", double(t->id)).set("atClockMs", r3(at)).set("nowClockMs", r3(now)));
}
Json opStop(const Json& req, int, uint64_t, std::string& err) {
    Take* t = takeOf(req, "film.stop", err);
    if (!t) return {};
    if (t->st == kLoading) { t->end = "stopped"; t->go(kOver); }
    finish(*t, "stopped", req.str("why", "it was stopped"));
    return envelope("dispatched", kProvider, t->name, statusOf(*t, t->finished.size()));
}

// Frames that turned out not to be needed: the ones there were are as good. What comes before a frame that is needed is still
// played, where the world runs; the rest is left out.
Json opSkip(const Json& req, int, uint64_t, std::string& err) {
    Take* t = takeOf(req, "film.skip", err);
    if (!t) return {};
    if (t->live || t->st == kLoading || t->st >= kRestores) { err = "film.skip: the take is not being filmed"; return {}; }
    const int from = int(req.num("from", -1)), to = int(req.num("to", -1));
    if (from < 0 || to < from) { err = "film.skip: from and to are the first and the last frame"; return {}; }
    const bool last = to >= t->frames.back().n;
    int left = 0;
    for (auto it = t->todo.begin(); it != t->todo.end();) {
        Frame& f = t->frames[size_t(*it)];
        // One that was filmed and is to be taken again is behind the others: it goes too when it is one of these.
        if (f.n < from || f.n > to) { ++it; continue; }
        if (last || (!t->runs && f.cues.empty())) { it = t->todo.erase(it); ++left; continue; }
        f.skip = true;
        ++it, ++left;
    }
    return envelope("dispatched", kProvider, t->name, Json::object().set("film", double(t->id)).set("skipped", left));
}

bool available(std::string* why) {
    if (simAdapter() || hasNative(kNatSetTimeScale)) return true;
    if (why) *why = "this game build has no SET_TIME_SCALE to hold it with";
    return false;
}
// The game's own signs are away from the first wait of a take to its last frame, unless it asked for them.
void signs() {
    static bool away = false;
    const bool want = g_take && !g_take->hud && g_take->st != kLoading && g_take->st < kRestores;
    if (want == away) return;
    away = want;
    if (want) g_take->hidden = hudHideForFilm(g_take->hudWhy); else hudShowAfterFilm();
}
void tick(double) {
    signs();
    if (g_take) step(*g_take);
}
void disconnect(int conn, uint64_t gen) {
    if (g_take && g_take->conn == conn && g_take->gen == gen) {
        if (g_take->st == kLoading) g_take->go(kOver); else finish(*g_take, "stopped", "the client left");
    }
}
void shutdown() {
    if (!g_take) return;
    if (g_take->st > kWaits && g_take->st < kOver && !(g_take->st == kRestores && g_take->ordered)) restore(*g_take);
    if (FilmDesk* d = g_take->pictures ? tapFilmDesk() : nullptr) d->phase = kFilmOver;
    g_take.reset();
}

const OpModule kFilm{kProvider, available, {
    {"film.start", opStart, "total: frames; fps?: 30; world?: held|runs; pictures?: true; settle?: -1; who: [handle]; joints: [[who, tag, index, tag above, its index]]; values; cues: [{ name, steps | op + args, liveOnly? }]; live?: on the clock, without pictures; eyesMs?; hud?: false takes the game's own signs out of the picture; witness?; watch?, back?: [who]; anchors?: [{ who, bone? }]; after?: [steps]", "none: film.status says what was read back", false},
    {"film.add", opAdd, "film; frames: [{ n, cam: [x,y,z, pitch,roll,yaw deg, fov], camOn?, aim?, aimOn?, roll?, cut?, move, turn, pose, joints, set, cue, skip, rail?: [[who, x,y,z, pitch,roll,yaw, speed x,y,z]] }]", "none: it begins when all are there", false},
    {"film.status", opStatus, "film?; since?: number", "each frame's state read back from the game", false},
    {"film.go", opGo, "film?; atClockMs?: when second 0 of a live take is", "none: film.status says when each frame stood", false},
    {"film.skip", opSkip, "film?; from, to: frames that need no picture", "none: film.status says which frames were filmed", false},
    {"film.stop", opStop, "film?; why?", "none: film.status says when the scene is back", false},
}, {tick, disconnect, shutdown}};

}  // namespace
}  // namespace ks
