// What the camera did, frame by frame, as the game itself says it (runtime/camera_trace.cpp).
//
// A client that asks for the camera every so often sees some frames and misses others: whether a cut jumped within one
// frame cannot be told that way. Here the addon reads the final rendered camera in every frame of its script thread and
// keeps the rows; beside each stands what the timeline asked for in that frame and the game's own frame number, so a
// frame that was missed shows. A trace belongs to nobody: it goes on when the client that started it is gone, because
// what the camera does then is one of the things to be seen.
#include "runtime/camera_director.h"
#include "engine/attach.h"
#include "engine/builds/b1794606036.h"
#include "engine/perception.h"

#include <algorithm>
#include <cmath>
#include <memory>

bool ksTimelineCalls(const Json&, Json&, std::string&);

namespace ks {
namespace {

namespace nat = b1794606036::nat;
constexpr uint64_t kNatGetFrameCount = 0x030EFF3E882056A7ull;            // GET_FRAME_COUNT
constexpr uint64_t kNatGetGameplayCamCoord = 0xF467A691A6ACDFDFull;      // GET_GAMEPLAY_CAM_COORD
constexpr uint64_t kNatIsGameplayCamRendering = 0xB7CB1BED799F158Eull;   // IS_GAMEPLAY_CAM_RENDERING
constexpr uint64_t kNatGetFinalRenderedCamFov = 0xE1AF7095FB508868ull;   // GET_FINAL_RENDERED_CAM_FOV
constexpr char kProvider[] = "engine.cameratrace";
constexpr size_t kMaxTraces = 4;
constexpr size_t kMaxRows = 9000;  // two minutes at 75 frames a second
constexpr float kToDeg = 57.29577951f;
constexpr uint64_t kNatBoneWorldPos = 0xCB97E35A7D305AF1ull;             // GET_WORLD_POSITION_OF_ENTITY_BONE(entity, index)
constexpr size_t kMaxSteps = 32;

struct Row {
    int64_t frame = -1;
    double clockMs = 0, gameMs = 0;
    Vec3 pos{}, rotDeg{}, own{};
    float fov = 0;
    bool pose = false, haveOwn = false, ownRendering = false, script = false;
    int timeline = -1;  // index into ids; -1: none was playing or holding
    double playhead = 0;
    int64_t sentFrame = -1;
    Vec3 sent{};
    bool haveWatch = false;
    Vec3 head{}, foot{};
    Json read;
};

struct Trace {
    std::string id;
    double startMs = 0, forMs = 0;
    // The one thing here that has an owner: the trace may go on without its client, a slowed game may not.
    double slowMs = 0;
    std::string script;  // the mark of the script that asked for it
    int slowConn = -1;
    uint64_t slowGen = 0;
    bool running = true;
    std::string endedBy;
    Ent watch{};
    // Head, left foot, right foot. Looked up by name: the bone tags GTA V used all answer the same point on this build.
    int watchBone[3] = {-1, -1, -1};
    Json steps;
    std::string readError;
    std::vector<std::string> ids;
    std::vector<Row> rows;
};
std::vector<std::unique_ptr<Trace>> g_traces;
int g_serial = 0;
EndedScripts g_over;  // scripts that are over, dead or done: none slows the game any more, and their traces make room

double r4(double v) { return std::round(v * 10000.0) / 10000.0; }
Json vecJson(Vec3 v) { return Json::array().push(r4(v.x)).push(r4(v.y)).push(r4(v.z)); }

Trace* find(const std::string& id) {
    for (auto& t : g_traces) if (t->id == id) return t.get();
    return nullptr;
}

void takeRow(Trace& t) {
    Row r;
    r.clockMs = realMs();
    r.gameMs = nowMs();
    callInt(kNatGetFrameCount, nullptr, 0, &r.frame);
    r.pose = callVec3(nat::kGetFinalRenderedCamCoord, nullptr, 0, &r.pos);
    uint64_t order[1] = {2};
    Vec3 rad{};
    if (callVec3(nat::kGetFinalRenderedCamRot, order, 1, &rad)) r.rotDeg = {rad.x * kToDeg, rad.y * kToDeg, rad.z * kToDeg};
    else r.pose = false;
    if (!callFloat(kNatGetFinalRenderedCamFov, nullptr, 0, &r.fov)) r.pose = false;
    r.haveOwn = callVec3(kNatGetGameplayCamCoord, nullptr, 0, &r.own);
    callBool(kNatIsGameplayCamRendering, nullptr, 0, &r.ownRendering);
    r.script = camDirectorIsRendering();
    TimelineMoment m;
    if (timelineMoment(m)) {
        auto at = std::find(t.ids.begin(), t.ids.end(), m.id);
        r.timeline = int(at - t.ids.begin());
        if (at == t.ids.end()) t.ids.push_back(m.id);
        r.playhead = m.playhead;
        r.sentFrame = m.sentFrame;
        r.sent = m.sent;
    }
    if (t.watch.valid() && entityExists(t.watch)) {
        Vec3 at[3]{};
        bool all = true;
        for (int i = 0; i < 3 && all; ++i) {
            uint64_t a[3] = {t.watch.a, t.watch.b, uint64_t(int64_t(t.watchBone[i]))};
            all = t.watchBone[i] >= 0 && callVec3(kNatBoneWorldPos, a, 3, &at[i]);
        }
        if (all) {
            r.head = at[0];
            r.foot = {(at[1].x + at[2].x) / 2, (at[1].y + at[2].y) / 2, std::min(at[1].z, at[2].z)};
            r.haveWatch = true;
        }
    }
    if (!t.steps.a.empty()) {
        std::string err;
        if (!ksTimelineCalls(t.steps, r.read, err) && t.readError.empty()) t.readError = err.empty() ? "a call to read failed" : err;
    }
    t.rows.push_back(std::move(r));
}

void tick(double) {
    for (auto& t : g_traces) {
        if (!t->running) continue;
        if (nowMs() - t->startMs > t->forMs || t->rows.size() >= kMaxRows) {
            t->running = false;
            t->endedBy = t->rows.size() >= kMaxRows ? "full" : "time";
            continue;
        }
        takeRow(*t);
    }
}

Json stateJson(const Trace& t) {
    Json v = Json::object().set("trace", t.id).set("running", t.running).set("rows", int(t.rows.size())).set("seconds", t.forMs / 1000).set("slowMs", t.slowMs);
    if (!t.endedBy.empty()) v.set("endedBy", t.endedBy);
    if (!t.readError.empty()) v.set("readError", t.readError);
    return v;
}

// A row on the wire is an array: a minute of them as objects would be megabytes of names.
Json rowJson(const Trace& t, const Row& r) {
    Json j = Json::array();
    j.push(double(r.frame)).push(r4(r.clockMs)).push(r4(r.gameMs));
    j.push(r.pose ? vecJson(r.pos) : Json()).push(r.pose ? vecJson(r.rotDeg) : Json()).push(r.pose ? Json(r4(r.fov)) : Json());
    j.push(r.script).push(r.ownRendering).push(r.haveOwn ? vecJson(r.own) : Json());
    if (r.timeline >= 0) j.push(t.ids[size_t(r.timeline)]).push(r4(r.playhead)).push(double(r.sentFrame)).push(r.sentFrame >= 0 ? vecJson(r.sent) : Json());
    else j.push(Json()).push(Json()).push(Json()).push(Json());
    j.push(r.haveWatch ? vecJson(r.head) : Json()).push(r.haveWatch ? vecJson(r.foot) : Json());
    j.push(r.read);
    return j;
}

Json opTrace(const Json& req, int conn, uint64_t gen, std::string& err) {
    const std::string action = req.str("action", "start");
    if (action == "start") {
        auto t = std::make_unique<Trace>();
        const double seconds = req.num("seconds", 10);
        if (!(seconds > 0 && seconds <= 120)) { err = "camera.trace: seconds must be in (0, 120]"; return {}; }
        const double slow = req.num("slowMs", 0);
        if (!(slow >= 0 && slow <= 100)) { err = "camera.trace: slowMs must be 0 to 100"; return {}; }
        if (req.has("watch")) {
            if (!parseReqEnt(req, "watch", t->watch, err)) return {};
            const char* const names[3] = {"skel_head", "skel_l_foot", "skel_r_foot"};
            for (int i = 0; i < 3; ++i) t->watchBone[i] = boneIndexByName(t->watch, names[i]);
        }
        if (const Json* steps = req.get("steps")) {
            if (!steps->isArr() || steps->a.size() > kMaxSteps) { err = "camera.trace: read takes at most 16 native calls"; return {}; }
            t->steps = *steps;
        }
        // A row is only as good as the natives behind it.
        if (!hasNative(nat::kGetFinalRenderedCamCoord) || !hasNative(nat::kGetFinalRenderedCamRot) ||
            !hasNative(kNatGetFinalRenderedCamFov) || !hasNative(kNatGetFrameCount))
            return envelope("unsupported", kProvider, "camera", {}, {}, {}, "this build has no readback of the final rendered camera");
        while (g_traces.size() >= kMaxTraces) {
            auto done = std::find_if(g_traces.begin(), g_traces.end(), [](const auto& x) { return !x->running; });
            // Nobody waits for the trace of a script that is over so surely that it may keep another from starting.
            if (done == g_traces.end()) done = std::find_if(g_traces.begin(), g_traces.end(), [](const auto& x) { return g_over.has(x->script); });
            if (done == g_traces.end())
                return envelope("refused", kProvider, "camera", {}, {}, {}, "four traces of scripts that still run are going already: stop one");
            g_traces.erase(done);
        }
        t->id = "camera-trace-" + std::to_string(++g_serial);
        t->startMs = nowMs();
        t->forMs = seconds * 1000;
        t->script = req.str("script");
        t->slowMs = g_over.has(t->script) ? 0 : slow;
        t->slowConn = conn;
        t->slowGen = gen;
        t->rows.reserve(size_t(std::min(double(kMaxRows), seconds * 65)));
        const std::string id = t->id;
        g_traces.push_back(std::move(t));
        // Answered with the first row kept, so what the client does next is in the trace from its first frame.
        AsyncOp op;
        op.op = "camera.trace";
        op.provider = kProvider;
        op.target = id;
        op.step = [id](AsyncOp& self, double) -> bool {
            const Trace* now = find(id);
            if (!now) return finishOperation(self, envelope("failed", kProvider, id, {}, {}, {}, "the trace is gone"));
            if (now->rows.empty() && now->running) return false;
            const bool ok = !now->rows.empty() && now->rows.front().pose;
            return finishOperation(self, envelope(ok ? "verified" : "failed", kProvider, id, stateJson(*now), {}, {}, ok ? "" : "the rendered camera could not be read"));
        };
        return Json::object().set("_asyncOpId", operationStart(std::move(op)));
    }
    if (action == "fullspeed") {  // the script that slowed the game is over: its traces go on, the slowing does not
        const std::string script = req.str("script");
        if (script.empty()) { err = "camera.trace: fullspeed needs the script's mark"; return {}; }
        g_over.add(script);
        int n = 0;
        for (auto& t : g_traces) if (t->script == script && t->slowMs > 0) { t->slowMs = 0; ++n; }
        return envelope("verified", kProvider, "camera", Json::object().set("traces", n));
    }
    Trace* t = find(req.str("trace"));
    if (!t) { err = "camera.trace: no trace \"" + req.str("trace") + "\" (the last four are kept)"; return {}; }
    if (action == "stop") {
        if (t->running) { t->running = false; t->endedBy = "stop"; }
        return envelope("verified", kProvider, t->id, stateJson(*t));
    }
    if (action == "read") {
        const size_t from = size_t(std::max(0.0, req.num("from", 0)));
        const size_t limit = size_t(std::min(600.0, std::max(1.0, req.num("limit", 600))));
        Json rows = Json::array();
        for (size_t i = from; i < t->rows.size() && i < from + limit; ++i) rows.push(rowJson(*t, t->rows[i]));
        Json v = stateJson(*t);
        v.set("from", int(from)).set("table", std::move(rows));
        return envelope("verified", kProvider, t->id, std::move(v));
    }
    err = "camera.trace: choose start, read, stop or fullspeed";
    return {};
}

// ---- camera.clearance: how much room a camera has at each point of a path ------------------------------------
struct Clearance {
    std::vector<Vec3> points;
    std::vector<double> room;     // metres to the nearest thing, -1: nothing within radius
    std::vector<std::string> by;  // what that is
    Json crossed = Json::array();
    size_t next = 0;
    int rays = 0, frames = 0, unanswered = 0;
    float radius = 1.0f;
    int flags = kProbeAll;
    Ent ignore{};
};

std::string whatHit(const RayHit& h) {
    if (!h.entity.valid() || !entityExists(h.entity)) return "map";
    const std::string id = ledgerIdOf(h.entity);
    return entityKind(h.entity) + (id.empty() ? "" : " " + id);
}

Json opClearance(const Json& req, int conn, uint64_t gen, std::string& err) {
    auto c = std::make_shared<Clearance>();
    const Json* pts = req.get("points");
    if (!pts || !pts->isArr() || pts->a.empty() || pts->a.size() > 400) { err = "camera.clearance: give 1 to 400 points"; return {}; }
    for (const Json& p : pts->a) {
        if (!p.isArr() || p.a.size() != 3 || !p.a[0].isNum() || !p.a[1].isNum() || !p.a[2].isNum()) { err = "camera.clearance: each point is [x, y, z]"; return {}; }
        c->points.push_back({float(p.a[0].n), float(p.a[1].n), float(p.a[2].n)});
    }
    const double radius = req.num("radius", 1);
    if (!(radius >= 0.05 && radius <= 10)) { err = "camera.clearance: radius must be 0.05 to 10 m"; return {}; }
    c->radius = float(radius);
    if (req.has("ignore") && !parseReqEnt(req, "ignore", c->ignore, err)) return {};
    AsyncOp op;
    op.op = "camera.clearance";
    op.provider = kProvider;
    op.target = "path";
    op.connId = conn;
    op.connGen = gen;
    op.step = [c](AsyncOp& self, double deadline) -> bool {
        ++c->frames;
        for (int done = 0; c->next < c->points.size() && (done == 0 || nowMs() < deadline - 0.4); ++done) {
            const size_t k = c->next++;
            const Vec3 p = c->points[k];
            RayHit h;
            std::string why;
            if (k > 0 && dist3(c->points[k - 1], p) > 0.01f) {
                ++c->rays;
                if (!raycast(c->points[k - 1], p, c->flags, c->ignore, h, &why) && !h.answered)
                    return finishOperation(self, envelope("unsupported", kProvider, "path", {}, {}, {}, "the path could not be probed: " + why));
                if (h.hit && c->crossed.a.size() < 24)
                    c->crossed.push(Json::object().set("from", int(k - 1)).set("to", int(k)).set("by", whatHit(h)).set("pos", vecJson(h.pos)));
            }
            double room = -1;
            std::string by;
            // The six axes and the eight corners of a cube: 14 directions, each a ray as long as the radius.
            for (int x = -1; x <= 1; ++x) for (int y = -1; y <= 1; ++y) for (int z = -1; z <= 1; ++z) {
                const int n = std::abs(x) + std::abs(y) + std::abs(z);
                if (n != 1 && n != 3) continue;
                const float s = c->radius / std::sqrt(float(n));
                ++c->rays;
                if (!raycast(p, {p.x + x * s, p.y + y * s, p.z + z * s}, c->flags, c->ignore, h, nullptr) || !h.answered) { ++c->unanswered; continue; }
                if (!h.hit) continue;
                const double d = dist3(p, h.pos);
                if (room < 0 || d < room) { room = d; by = whatHit(h); }
            }
            c->room.push_back(room);
            c->by.push_back(by);
        }
        if (c->next < c->points.size()) return false;
        Json room = Json::array();
        double least = -1;
        size_t where = 0;
        for (size_t i = 0; i < c->room.size(); ++i) {
            room.push(c->room[i] < 0 ? Json() : Json(r4(c->room[i])));
            if (c->room[i] >= 0 && (least < 0 || c->room[i] < least)) { least = c->room[i]; where = i; }
        }
        Json v = Json::object().set("clear", c->crossed.a.empty()).set("crossed", c->crossed).set("radius", c->radius)
                     .set("leastM", least < 0 ? Json() : Json(r4(least))).set("leastAt", least < 0 ? Json() : Json(int(where)))
                     .set("leastBy", least < 0 ? Json() : Json(c->by[where])).set("room", std::move(room))
                     .set("points", int(c->points.size())).set("rays", c->rays).set("frames", c->frames).set("unanswered", c->unanswered);
        const std::string some = c->unanswered ? std::to_string(c->unanswered) + " rays gave no answer: the room may be less than it says" : "";
        return finishOperation(self, envelope(c->unanswered ? "partial" : "verified", kProvider, "path", std::move(v),
            Json::object().set("method", "a line probe between consecutive points and 14 line probes out from each point"), {}, some));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

void disconnect(int conn, uint64_t gen) {
    for (auto& t : g_traces) if (t->slowConn == conn && t->slowGen == gen) t->slowMs = 0;
}
void shutdown() { g_traces.clear(); }

}  // namespace

double cameraTraceSlowMs() {
    double most = 0;
    for (const auto& t : g_traces) if (t->running) most = std::max(most, t->slowMs);
    return most;
}

namespace {
const OpModule kCameraTrace{kProvider, nullptr, {
    {"camera.trace", opTrace, "action: start|read|stop|fullspeed; start: seconds (at most 120), watch?: ped, steps?: native calls to read in every frame, slowMs?: every frame waits that long, as on a slow computer, until this client leaves; read: trace, from?, limit?; stop: trace; fullspeed: script (the mark given to start: its traces go on, no longer slowed)",
     "one row per frame of the game: the final rendered camera, the game's own camera, and what the timeline asked for", true},
    {"camera.clearance", opClearance, "points: [[x,y,z]] (1-400); radius?: 1 m; ignore?: entity", "line probes along the points and in 14 directions from each, spread over frames", true},
}, {tick, disconnect, shutdown}};

}  // namespace
}  // namespace ks
