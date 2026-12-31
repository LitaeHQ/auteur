// Auteur - What the running ViceHook can do beyond natives: one vehicle's handling, posed bones, weapon and ammo
// numbers, the game's own HUD, its events, the story's state, the phone, sound files, the radio, the time cycle.
//
// Every function is looked up by name when it is first used, so the addon still loads under an older ViceHook, and
// getHookFeature is asked whether it works in this game build: an operation that cannot work says so instead of failing
// quietly. ViceHook undoes what a plugin changed when it is unloaded; what a client asked to hold (saves, pedals,
// prompts, sounds that follow someone) is also let go when that client leaves.
#include "engine/phone.h"
#include "engine/save_routes.h"
#include "engine/pause.h"
#include "engine/pose.h"
#include "ownoutput.h"
#include "engine/store_swap.h"
#include "engine/story_lock.h"
#include "engine/settings.h"
#include "engine/builds/b1794606036.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <cstdio>
#include <deque>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <map>
#include <memory>
#include <set>
#include <sstream>

extern HMODULE ksModule();

namespace ks {
namespace {

// ---- Looking functions up, calling them guarded ---------------------------------------------
FARPROC lookup(const char* name) {
    static std::map<std::string, FARPROC> known;
    const auto it = known.find(name);
    if (it != known.end()) return it->second;
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    FARPROC p = vh ? GetProcAddress(vh, name) : nullptr;
    known[name] = p;
    return p;
}
#define VH(fn) reinterpret_cast<decltype(&::fn)>(reinterpret_cast<void*>(lookup(#fn)))

unsigned guardRaw(void (*f)(void*), void* p) {
    __try {
        f(p);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return GetExceptionCode();
    }
}
template <class F>
bool guard(F&& f, std::string& err) {
    const unsigned code = guardRaw([](void* p) { (*static_cast<F*>(p))(); }, &f);
    if (code) err = "ViceHook faulted (" + hex32(code) + ")";
    return code == 0;
}

// Is this export there, and does it work in this game?
bool works(const char* name, std::string& why) {
    if (!lookup(name)) { why = simAdapter() ? std::string("the simulator does not act this out (") + name + "): only the game can show it" : std::string("this ViceHook has no ") + name + " (0.29.2 or newer has it)"; return false; }
    // Asking after sound opens Windows' output, once for as long as the game runs: not while there is none (opSoundPlay).
    if (!simAdapter() && std::string(name).rfind("audio", 0) == 0 && outputNow(false).from == "none") return true;
    if (auto feature = VH(getHookFeature)) {
        int v = 1;
        std::string ignore;
        guard([&] { v = feature(name); }, ignore);
        if (v == 0 && std::string(name).rfind("audio", 0) == 0) { why = "no sound can be played: Windows had no output device when the game started (ViceHook.log, \"sound:\"). Connect one and restart the game"; return false; }
        if (v == 0) { why = std::string(name) + " does not work in this game build (ViceHook.log says what it could not find)"; return false; }
    }
    return true;
}
#define NEED(fn, provider)                                                                     \
    {                                                                                          \
        std::string why_;                                                                      \
        if (!works(#fn, why_)) return envelope("unsupported", provider, "", {}, {}, {}, why_); \
    }

bool hostAvailable(std::string* why) {
    if (lookup("getHookFeature")) return true;
    if (why) *why = "ViceHook is older than 0.12.0";
    return false;
}

Entity vhEnt(Ent e) { Entity v; v.a = e.a; v.b = e.b; return v; }
Vector3 vhVec(Vec3 v) { Vector3 o; o.x = v.x; o.y = v.y; o.z = v.z; return o; }
double round3(double v) { return std::round(v * 1000.0) / 1000.0; }

// A 32-bit key: a number, "0x...", or a name (hashed as the game does).
bool keyOf(const Json* v, uint32_t& out) {
    if (!v) return false;
    if (v->isNum()) { out = uint32_t(int64_t(v->n)); return true; }
    if (!v->isStr() || v->s.empty()) return false;
    uint64_t cell = 0;
    if (v->s.size() > 2 && v->s[0] == '0' && (v->s[1] == 'x' || v->s[1] == 'X')) {
        if (!parseCell(v->s, cell) || cell > 0xFFFFFFFFull) return false;
        out = uint32_t(cell);
        return true;
    }
    out = joaat(v->s.c_str());
    return true;
}
bool needEntity(const Json& req, Ent& e, std::string& err, const char* kind = nullptr) {
    if (!parseReqEnt(req, "entity", e, err)) return false;
    if (!entityExists(e)) { err = "that entity is gone"; return false; }
    if (kind && entityKind(e) != kind) { err = std::string("that is not a ") + kind; return false; }
    return true;
}
bool finiteNum(const Json* v) { return v && v->isNum() && std::isfinite(v->n); }

// ---- A second fiber, for the ViceHook functions that wait for the game ----------------------
// Those call scriptWait: on the serving fiber that would stop every client for as long as they take.
struct WaitJob {
    std::function<void()> run;
    bool done = false, dropped = false;
    std::string err;
};
std::deque<std::shared_ptr<WaitJob>> g_waiting;
bool g_workerUp = false;
void waitWorker() {
    for (;;) {
        while (!g_waiting.empty()) {
            auto job = g_waiting.front();
            g_waiting.pop_front();
            if (!job->dropped) guard([&] { job->run(); }, job->err);
            job->done = true;
        }
        ::scriptWait(0);
    }
}
Json onWorker(const char* op, const char* provider, const std::string& target, int connId, uint64_t connGen, double timeoutMs,
              std::function<void()> run, std::function<Json()> answer) {
    auto add = VH(scriptRegisterAdditionalThread);
    if (!add) return envelope("unsupported", provider, target, {}, {}, {}, "this ViceHook runs one script per plugin (0.11.0 or newer runs more)");
    if (!g_workerUp) { add(ksModule(), waitWorker); g_workerUp = true; }
    auto job = std::make_shared<WaitJob>();
    job->run = std::move(run);
    g_waiting.push_back(job);
    AsyncOp a;
    a.op = op;
    a.provider = provider;
    a.target = target;
    a.connId = connId;
    a.connGen = connGen;
    const double until = nowMs() + timeoutMs;
    const std::string prov = provider;
    a.step = [job, answer = std::move(answer), until, prov, target](AsyncOp& self, double) {
        if (job->done)
            return finishOperation(self, job->err.empty() ? answer() : envelope("failed", prov, target, {}, {}, {}, job->err));
        if (nowMs() < until) return false;
        job->dropped = true;
        return finishOperation(self, envelope("timed_out", prov, target, {}, {}, {}, "the game did not finish it in time; it may still take effect"));
    };
    a.cleanup = [job](AsyncOp&) { job->dropped = true; };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}

// ---- The game's own frame ------------------------------------------------------------------
// Taken by ViceHook from the swap chain as the game presents it, so it is there when the window's picture is not: a
// disconnected or locked session, a monitor that is off, a minimised window. The file is this side's to name (in the
// temporary folder) and the caller's to delete.
Json opFrame(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(captureScreen, "engine.frame")
    static int count = 0;
    std::error_code ec;
    const std::filesystem::path file = std::filesystem::temp_directory_path(ec) / ("auteur-frame-" + std::to_string(GetCurrentProcessId()) + "-" + std::to_string(++count % 64) + ".png");
    if (ec) return envelope("failed", "engine.frame", "", {}, {}, {}, "no temporary folder: " + ec.message());
    const std::string path = file.u8string();
    int id = 0;
    auto f = VH(captureScreen);
    if (!guard([&] { id = f(path.c_str(), req.boolean("overlay", false) ? TRUE : FALSE); }, err)) return {};
    if (id <= 0) return envelope("failed", "engine.frame", "", {}, {}, {}, "ViceHook refused the frame (ViceHook.log says why: no swap chain it hooks, or eight requests waiting)");
    AsyncOp a;
    a.op = "frame.save"; a.provider = "engine.frame"; a.connId = connId; a.connGen = connGen;
    const double start = nowMs();
    a.step = [id, path, start](AsyncOp& self, double) {
        int state = -1;
        std::string e;
        auto g = VH(captureScreenState);
        if (g) guard([&] { state = g(id); }, e);
        if (state == 0 && nowMs() - start < 11000) return false;
        const Json value = Json::object().set("path", path).set("ms", std::round(nowMs() - start));
        return finishOperation(self, state == 1 ? envelope("verified", "engine.frame", "", value, Json::object().set("method", "the file is complete"))
                                                : envelope("failed", "engine.frame", "", {}, {}, {}, state == 0 ? "no frame was presented in 10 s: is the game drawing?" : "the frame could not be written (ViceHook.log says why)"));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}

// ---- What works here ------------------------------------------------------------------------
Json opFeatures(const Json& req, int, uint64_t, std::string&) {
    static const char* const kAll[] = {
        "vehicleHandlingSet", "vehicleWheels", "vehiclePedal", "vehicleSirenTraffic", "vehiclePlateGet", "vehiclePlateSet",
        "pedBoneRotationSet", "pedBoneTransformSet", "cameraViewMode", "weaponStatGet", "pedAmmo", "gameFieldGet",
        "hudObjective", "hudHint", "hudSubtitle", "hudNotice", "hudPrompt", "textLabelSet", "timecycleSet", "timecycleVarGet",
        "moneyGet", "moneyAdd", "getFlowState", "setFlowRunning", "getFlowActiveNodes", "flowRun", "holdGameSaves",
        "autosaveRunning", "eventSubscribe", "phoneThreads", "phoneContacts", "phoneSims", "phoneFocusedApp",
        "audioPlay", "radioStationTune", "radioStationNow", "outfitSave", "outfitApply", "pedWorn",
        "pedWornRemove", "pedWornEquip", "wardrobeItems", "itemCount", "giveItem", "itemAwardGrant", "catalogGet",
        "poolCapacity", "scriptSpawnCounts", "scriptList", "scriptNativeAs", "scriptFunctionCall", "mapMarkerInfo", "gameFn",
        "captureScreen", "textureSwapAdd"};
    Json on = Json::array(), off = Json::object();
    for (const char* n : kAll) {
        std::string why;
        if (works(n, why)) on.push(n);
        else off.set(n, why);
    }
    char build[128] = "";
    std::string ignore;
    if (auto f = VH(getHookBuild)) guard([&] { f(build, sizeof build); }, ignore);
    (void)req;
    return envelope("verified", "engine.host", "vicehook",
                    Json::object().set("vicehook", build).set("works", std::move(on)).set("missing", std::move(off)),
                    Json::object().set("method", "getHookFeature for each"));
}

// ---- One vehicle's handling -----------------------------------------------------------------
struct HandlingField { const char* name; uint32_t key; const char* unit; bool settable; };
const HandlingField kHandling[] = {
    {"mass", VH_HANDLING_MASS, "kg", true},
    {"speedCap", VH_HANDLING_SPEED_CAP, "m/s", true},
    {"turnCap", VH_HANDLING_TURN_CAP, "rad/s", true},
    {"grip", VH_HANDLING_GRIP, "x", true},
    {"upshift", VH_HANDLING_UPSHIFT, "rev fraction", true},
    {"brakeForce", VH_HANDLING_BRAKE_FORCE, "x", true},
    {"handbrakeForce", VH_HANDLING_HANDBRAKE_FORCE, "x", true},
    {"brakeBias", VH_HANDLING_BRAKE_BIAS, "0..1 front share", true},  // ViceHook 0.30.0 and newer
    {"tractionBias", VH_HANDLING_TRACTION_BIAS, "0..1 front share", true},
    {"lowSpeedTractionLoss", VH_HANDLING_LOW_SPEED_TRACTION_LOSS, "x", true},
    {"steeringLock", VH_HANDLING_STEERING_LOCK, "rad", true},
    {"wheelMass", VH_HANDLING_WHEEL_MASS, "kg", true},
    {"estimatedTopSpeed", VH_HANDLING_TOP_SPEED, "m/s (AI and estimates only)", true},
    {"gearCount", VH_HANDLING_GEAR_COUNT, "gears, reverse included", false},
};
bool handlingGet(Entity v, uint32_t key, float& out) {
    BOOL ok = FALSE;
    std::string ignore;
    auto f = VH(vehicleHandlingGet);
    return f && guard([&] { ok = f(v, key, &out); }, ignore) && ok;
}
bool handlingSet(Entity v, uint32_t key, float value) {
    BOOL ok = FALSE;
    std::string ignore;
    auto f = VH(vehicleHandlingSet);
    return f && guard([&] { ok = f(v, key, value); }, ignore) && ok;
}
Json handlingAll(Entity v) {
    Json out = Json::object();
    float x = 0;
    for (const auto& f : kHandling)
        if (handlingGet(v, f.key, x)) out.set(f.name, double(x));
    Json gears = Json::array();
    float count = 0;
    if (handlingGet(v, VH_HANDLING_GEAR_COUNT, count))
        for (int i = 0; i < int(count) && i < 16; ++i)
            gears.push(handlingGet(v, VH_HANDLING_GEAR_RATIO(i), x) ? Json(double(x)) : Json());
    return out.set("gearRatios", std::move(gears));
}
Json opHandlingGet(const Json& req, int, uint64_t, std::string& err) {
    NEED(vehicleHandlingGet, "engine.dynamics")
    Ent e;
    if (!needEntity(req, e, err, "vehicle")) return {};
    Json units = Json::object();
    for (const auto& f : kHandling) units.set(f.name, f.unit);
    Json all = handlingAll(vhEnt(e));
    if (all.o.size() <= 1) return envelope("unsupported", "engine.dynamics", ledgerIdOf(e), {}, {}, {}, "this vehicle has no handling ViceHook can read (boats and aircraft may not)");
    return envelope("verified", "engine.dynamics", ledgerIdOf(e), Json::object().set("handling", std::move(all)).set("units", std::move(units)),
                    Json::object().set("method", "vehicleHandlingGet"));
}
Json opHandlingSet(const Json& req, int, uint64_t, std::string& err) {
    NEED(vehicleHandlingSet, "engine.dynamics")
    Ent e;
    if (!needEntity(req, e, err, "vehicle")) return {};
    const Json* values = req.get("values");
    if (!values || !values->isObj() || values->o.empty()) { err = "handling.set: values is { field: number }"; return {}; }
    struct Todo { std::string name; uint32_t key; float value; };
    std::vector<Todo> todo;
    for (const auto& kv : values->o) {
        if (kv.first == "gearRatios") {
            if (!kv.second.isArr() || kv.second.a.size() > 16) { err = "handling.set: gearRatios is a list, reverse first; null leaves a gear"; return {}; }
            for (size_t i = 0; i < kv.second.a.size(); ++i) {
                if (kv.second.a[i].isNull()) continue;
                if (!finiteNum(&kv.second.a[i])) { err = "handling.set: gearRatios holds numbers"; return {}; }
                todo.push_back({"gearRatios[" + std::to_string(i) + "]", VH_HANDLING_GEAR_RATIO(i), float(kv.second.a[i].n)});
            }
            continue;
        }
        const HandlingField* f = nullptr;
        for (const auto& k : kHandling)
            if (kv.first == k.name) f = &k;
        if (!f || !f->settable) {
            err = "handling.set: no settable field \"" + kv.first + "\". Fields:";
            for (const auto& k : kHandling) if (k.settable) err += std::string(" ") + k.name;
            err += " gearRatios";
            return {};
        }
        if (!finiteNum(&kv.second)) { err = "handling.set: " + kv.first + " is a number"; return {}; }
        todo.push_back({kv.first, f->key, float(kv.second.n)});
    }
    const Entity v = vhEnt(e);
    Json before = Json::object(), after = Json::object(), refused = Json::array();
    size_t held = 0;
    for (const auto& t : todo) {
        float was = 0, now = 0;
        if (handlingGet(v, t.key, was)) before.set(t.name.c_str(), double(was));
        const bool took = handlingSet(v, t.key, t.value);
        const bool read = handlingGet(v, t.key, now);
        if (read) after.set(t.name.c_str(), double(now));
        if (took && read && std::fabs(now - t.value) <= 1e-3f * std::max(1.0f, std::fabs(t.value))) ++held;
        else refused.push(t.name);
    }
    Json value = Json::object().set("before", std::move(before)).set("after", std::move(after)).set("refused", std::move(refused));
    const std::string state = held == todo.size() ? "verified" : held ? "partial" : "failed";
    return envelope(state, "engine.dynamics", ledgerIdOf(e), std::move(value), Json::object().set("method", "each value read back"), {},
                    held == todo.size() ? "" : "out of range for the field, or not one this vehicle has (refused names them)");
}
Json opHandlingReset(const Json& req, int, uint64_t, std::string& err) {
    NEED(vehicleHandlingReset, "engine.dynamics")
    Ent e;
    if (!req.boolean("all", false) && !needEntity(req, e, err, "vehicle")) return {};
    auto f = VH(vehicleHandlingReset);
    if (!guard([&] { f(vhEnt(e)); }, err)) return {};
    return envelope("verified", "engine.dynamics", e.valid() ? ledgerIdOf(e) : "every vehicle",
                    Json::object().set("handling", e.valid() ? handlingAll(vhEnt(e)) : Json()), Json::object().set("method", "read again after the reset"));
}
Json opWheels(const Json& req, int, uint64_t, std::string& err) {
    NEED(vehicleWheels, "engine.dynamics")
    Ent e;
    if (!needEntity(req, e, err, "vehicle")) return {};
    VhWheel w[24]{};
    int n = -1;
    auto f = VH(vehicleWheels);
    if (!guard([&] { n = f(vhEnt(e), w, 24); }, err)) return {};
    if (n < 0) { err = "the wheels could not be read"; return {}; }
    Json list = Json::array();
    for (int i = 0; i < std::min(n, 24); ++i)
        list.push(Json::object().set("radiusM", round3(w[i].radius)).set("spinRadS", round3(w[i].rotationSpeed))
                      .set("groundSpeedMs", round3(double(w[i].rotationSpeed) * w[i].radius)).set("loadN", round3(w[i].load))
                      .set("driveShare", round3(w[i].driveShare)).set("driven", w[i].driven != 0));
    return envelope("verified", "engine.dynamics", ledgerIdOf(e), Json::object().set("wheels", std::move(list)), Json::object().set("method", "vehicleWheels"));
}
float speedOf(Ent e) {
    uint64_t a[2] = {e.a, e.b};
    float s = 0;
    callFloat(b1794606036::nat::kGetEntitySpeed, a, 2, &s);
    return s;
}
// { entity, gas?, brake?, ms }: holds the pedals through the game's own driver input, sent again every frame.
Json opPedal(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(vehiclePedal, "engine.dynamics")
    Ent e;
    if (!needEntity(req, e, err, "vehicle")) return {};
    const Json* g = req.get("gas");
    const Json* b = req.get("brake");
    if (!finiteNum(g) && !finiteNum(b)) { err = "vehicle.pedal: give gas or brake, 0 to 1"; return {}; }
    const float gas = finiteNum(g) ? float(std::clamp(g->n, 0.0, 1.0)) : -1, brake = finiteNum(b) ? float(std::clamp(b->n, 0.0, 1.0)) : -1;
    const double ms = std::clamp(req.num("ms", 1000), 1.0, 60000.0);
    struct St { double until; int frames = 0, taken = 0; float before = 0, top = 0; };
    auto st = std::make_shared<St>();
    st->until = nowMs() + ms;
    st->before = speedOf(e);
    AsyncOp a;
    a.op = "vehicle.pedal";
    a.provider = "engine.dynamics";
    a.target = ledgerIdOf(e);
    a.connId = connId;
    a.connGen = connGen;
    a.step = [st, e, gas, brake](AsyncOp& self, double) {
        const std::string id = ledgerIdOf(e);
        if (!entityExists(e)) return finishOperation(self, envelope("failed", "engine.dynamics", id, {}, {}, {}, "the vehicle is gone"));
        st->top = std::max(st->top, speedOf(e));
        const double left = st->until - nowMs();
        if (left <= 0) {
            Json v = Json::object().set("speedBefore", round3(st->before)).set("speedAfter", round3(speedOf(e))).set("speedTop", round3(st->top))
                         .set("frames", st->frames).set("framesTaken", st->taken);
            const bool still = gas > 0 && brake <= 0 && st->top < 0.3f;
            return finishOperation(self, envelope(!st->taken ? "failed" : st->taken == st->frames && !still ? "verified" : "partial", "engine.dynamics", id, std::move(v),
                                                  Json::object().set("method", "the game took the input on each frame; speed read before and after"), {},
                                                  !st->taken ? "the game took none of it (no driver input on this vehicle)"
                                                  : still    ? "the game took the gas, but the vehicle did not move: engine off, held, stuck or blocked"
                                                             : ""));
        }
        auto f = VH(vehiclePedal);
        const int slice = int(std::clamp(left, 1.0, 100.0));
        BOOL ok = TRUE;
        std::string ignore;
        guard([&] {
            if (gas >= 0) ok = f(vhEnt(e), VH_PEDAL_GAS, gas, slice) && ok;
            if (brake >= 0) ok = f(vhEnt(e), VH_PEDAL_BRAKE, brake, slice) && ok;
        }, ignore);
        ++st->frames;
        if (ok) ++st->taken;
        return false;
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}
Json opSiren(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(vehicleSirenTraffic, "engine.dynamics")
    Ent e;
    if (!needEntity(req, e, err, "vehicle")) return {};
    BOOL ok = FALSE;
    auto f = VH(vehicleSirenTraffic);
    const bool on = req.boolean("on", true);
    if (!guard([&] { ok = f(vhEnt(e), on); }, err)) return {};
    const std::string who = ledgerIdOf(e);
    if (!ok) return envelope("failed", "engine.dynamics", who, Json::object().set("on", on), {}, {}, "the game did not take it");
    // The game writes its list of such vehicles a little later.
    return settleLater("vehicle.sirenTraffic", "engine.dynamics", who, connId, connGen, 4, [e, who, on]() -> Json {
        bool now = false;
        if (!readSirenForTraffic(e, now)) return envelope("dispatched", "engine.dynamics", who, Json::object().set("on", on), {}, {"it could not be read back here: watch the traffic ahead"});
        return envelope(now == on ? "verified" : "failed", "engine.dynamics", who, Json::object().set("on", now), Json::object().set("method", "the game's list of vehicles traffic gives way to"), {}, now == on ? "" : "the game did not take it");
    });
}
Json opPlate(const Json& req, int, uint64_t, std::string& err) {
    NEED(vehiclePlateGet, "engine.dynamics")
    Ent e;
    if (!needEntity(req, e, err, "vehicle")) return {};
    auto get = VH(vehiclePlateGet);
    auto set = VH(vehiclePlateSet);
    auto read = [&]() -> Json {
        char t[16] = "";
        BOOL ok = FALSE;
        std::string ignore;
        guard([&] { ok = get(vhEnt(e), t, sizeof t); }, ignore);
        return ok ? Json(std::string(t)) : Json();
    };
    if (!req.has("text")) {
        Json t = read();
        const bool has = !t.isNull();
        return envelope(has ? "verified" : "failed", "engine.dynamics", ledgerIdOf(e), Json::object().set("plate", std::move(t)), {}, {}, has ? "" : "no plate object on it (yet)");
    }
    const std::string text = req.str("text");
    BOOL ok = FALSE;
    if (!guard([&] { ok = set(vhEnt(e), text.c_str()); }, err)) return {};
    return envelope(ok ? "verified" : "failed", "engine.dynamics", ledgerIdOf(e), Json::object().set("plate", read()), Json::object().set("method", "the plate's text read back"), {},
                    ok ? "" : "the game takes a plate only in the first second after the vehicle is made, 1 to 8 of A-Z, 0-9 and space");
}

// ---- Named engine fields --------------------------------------------------------------------
Json opField(const Json& req, int, uint64_t, std::string& err) {
    NEED(gameFieldInfo, "engine.fields")
    const std::string name = req.str("name");
    char info[512] = "";
    int known = -1;
    auto fi = VH(gameFieldInfo);
    if (!guard([&] { known = fi(name.c_str(), info, sizeof info); }, err)) return {};
    if (known != 1) return envelope("unsupported", "engine.fields", name, {}, {}, {}, known < 0 ? "ViceHook has no field of that name" : std::string(info));
    Ent e;
    if (req.has("entity") && !needEntity(req, e, err)) return {};
    auto get = VH(gameFieldGet);
    auto set = VH(gameFieldSet);
    double before = 0, after = 0;
    BOOL had = FALSE;
    if (!guard([&] { had = get(vhEnt(e), name.c_str(), &before); }, err)) return {};
    Json v = Json::object().set("name", name).set("about", std::string(info));
    if (!had) return envelope("failed", "engine.fields", name, std::move(v), {}, {}, "the field could not be read: it wants another kind of entity, or its object is not made yet");
    if (!req.has("value")) return envelope("verified", "engine.fields", name, v.set("value", before), Json::object().set("method", "read from the engine"));
    if (!finiteNum(req.get("value"))) { err = "field: value is a number"; return {}; }
    const double want = req.num("value", 0);
    BOOL ok = FALSE;
    if (!guard([&] { ok = set(vhEnt(e), name.c_str(), want) && get(vhEnt(e), name.c_str(), &after); }, err)) return {};
    v.set("before", before).set("value", after);
    const bool same = ok && std::fabs(after - want) <= 1e-3 * std::max(1.0, std::fabs(want));
    return envelope(same ? "verified" : "failed", "engine.fields", name, std::move(v), Json::object().set("method", "read back in the same frame; the game may set it again"), {},
                    same ? "" : "it does not read back as set");
}

// ---- Bones posed over the animation ----------------------------------------------------------
// The game's tag for a bone: (ElfHash of its upper-case name % 0xFE8F) + 0x170.
int boneTag(std::string name) {
    uint32_t h = 0;
    for (char c : name) {
        if (c >= 'a' && c <= 'z') c = char(c - 'a' + 'A');
        h = (h << 4) + uint8_t(c);
        if (const uint32_t g = h & 0xF0000000u) { h ^= g >> 24; h &= ~g; }
    }
    return int(h % 0xFE8F) + 0x170;
}
int tagOf(const Json* v) {
    if (!v) return 0;
    if (v->isNum()) return int(v->n);
    uint64_t cell = 0;
    if (v->isStr() && v->s.size() > 2 && v->s[0] == '0' && (v->s[1] == 'x' || v->s[1] == 'X') && parseCell(v->s, cell)) return int(cell);
    return v->isStr() && !v->s.empty() ? boneTag(v->s) : 0;
}
// { entity, bones: [{ bone, rot?: [x,y,z] deg, move?: [x,y,z] m, scale?: n | [x,y,z] }], early?: true }
// ViceHook puts a bone on; pose.cpp takes it over where it can, so that beard, hair and shadow follow. early: false leaves it.
Json opBonesSet(const Json& req, int, uint64_t, std::string& err) {
    NEED(pedBoneRotationSet, "engine.pose")
    Ent e;
    if (!needEntity(req, e, err, "ped")) return {};
    const Json* bones = req.get("bones");
    if (!bones || !bones->isArr() || bones->a.empty() || bones->a.size() > 64) { err = "pose.bones: 1 to 64 bones"; return {}; }
    auto rot = VH(pedBoneRotationSet);
    auto xf = VH(pedBoneTransformSet);
    Json refused = Json::array();
    int took = 0;
    const bool late = !req.boolean("early", true);
    for (const Json& b : bones->a) {
        const int tag = tagOf(b.get("bone"));
        if (!tag) { err = "pose.bones: each entry names a bone (\"SKEL_HEAD\") or gives its tag"; return {}; }
        BOOL ok = TRUE;
        Vec3 r{}, m{}, s{1, 1, 1};
        const bool hasRot = b.has("rot"), hasMove = b.has("move"), hasScale = b.has("scale");
        if (!hasRot && !hasMove && !hasScale) { err = "pose.bones: give rot, move or scale"; return {}; }
        if (hasRot && !parseReqVec3(b, "rot", r, err)) return {};
        if (hasMove && !parseReqVec3(b, "move", m, err)) return {};
        if (hasScale) {
            const Json* sc = b.get("scale");
            if (finiteNum(sc)) s = Vec3{float(sc->n), float(sc->n), float(sc->n)};
            else if (!parseReqVec3(b, "scale", s, err)) return {};
        }
        std::string fault;
        const int parts = (hasRot ? pose::kRot : 0) | (hasMove || hasScale ? pose::kXform : 0), ours = parts & pose::early(e, tag);
        ok = !ours || pose::good(ours, &r.x, &m.x, &s.x);
        guard([&] {
            if (ok && (parts & ~ours & pose::kRot)) ok = rot(vhEnt(e), tag, r.x, r.y, r.z);
            if (ok && (parts & ~ours & pose::kXform)) ok = xf && xf(vhEnt(e), tag, m.x, m.y, m.z, s.x, s.y, s.z);
        }, fault);
        if (ok && fault.empty()) { ++took; pose::hold(e, tag, parts, &r.x, &m.x, &s.x, late); }
        else refused.push(b.get("bone")->isStr() ? *b.get("bone") : Json(tag));
    }
    pose::held(e);
    const bool all = took == int(bones->a.size());
    return envelope(all ? "dispatched" : took ? "partial" : "failed", "engine.pose", ledgerIdOf(e), Json::object().set("set", took).set("refused", std::move(refused)), {}, {},
                    all ? "" : "no such bone on this ped, a move over 1 m, a scale outside 0.1 to 4, or 512 bones posed already");
}
// ViceHook takes tag 0 for "all of that ped's bones", so a bone that is given and is none must not become 0.
bool judgeBonesClear(const Json& req, std::string& err) {
    const Json* b = req.get("bone");
    if (!b || tagOf(b)) return true;
    err = "pose.clear: bone is a bone's name (\"SKEL_HEAD\", \"SKEL_R_UPPERARM\") or its tag, not " + b->dump().substr(0, 80) + "; leave it out for every bone of that ped";
    return false;
}
Json opBonesClear(const Json& req, int, uint64_t, std::string& err) {
    NEED(pedBoneRotationClear, "engine.pose")
    Ent e;
    if (!needEntity(req, e, err, "ped")) return {};
    const int tag = req.has("bone") ? tagOf(req.get("bone")) : 0;
    constexpr uint64_t kNatPedBoneIndex = 0x41A551CEC0BD72F7ull;  // GET_PED_BONE_INDEX(ped, tag): -1 for a bone it has not
    if (tag && hasNative(kNatPedBoneIndex)) {
        uint64_t a[3] = {e.a, e.b, uint64_t(tag)};
        int64_t at = 0;
        if (callInt(kNatPedBoneIndex, a, 3, &at) && int32_t(at) < 0) { err = "pose.clear: this ped has no bone " + req.get("bone")->dump().substr(0, 80) + " (SKEL_HEAD, SKEL_NECK1, SKEL_SPINE3, SKEL_R_UPPERARM, SKEL_L_CALF...)"; return {}; }
    }
    auto r = VH(pedBoneRotationClear);
    auto x = VH(pedBoneTransformClear);
    pose::drop(e, tag);
    if (!guard([&] { r(vhEnt(e), tag); if (x) x(vhEnt(e), tag); }, err)) return {};
    return envelope("dispatched", "engine.pose", ledgerIdOf(e), Json::object().set("bone", tag ? Json(tag) : Json("all")));
}

// ---- Weapon and ammo numbers -----------------------------------------------------------------
const char* const kStats[] = {"accuracy_spread", "recoil_accuracy_max", "recoil_error_time", "recoil_recovery_rate"};
Json statsOf(uint32_t weapon) {
    Json out = Json::object();
    auto f = VH(weaponStatGet);
    for (const char* s : kStats) {
        float v = 0;
        BOOL ok = FALSE;
        std::string ignore;
        guard([&] { ok = f(weapon, s, &v); }, ignore);
        if (ok) out.set(s, double(v));
    }
    return out;
}
// ViceHook takes weapon 0 for "every weapon": only all: true may ask for that.
bool judgeWeaponStats(const Json& req, std::string& err) {
    const Json* given = req.get("weapon");
    uint32_t w = 0;
    if (!given && req.boolean("all", false) && req.boolean("reset", false)) return true;
    if (keyOf(given, w) && w) return true;
    err = "weapon.stats: weapon is a weapon's hash or name (\"WEAPON_...\")" + (given ? ", not " + given->dump().substr(0, 80) : std::string()) + "; every weapon goes back only with reset and all: true";
    return false;
}
Json opWeaponStats(const Json& req, int, uint64_t, std::string& err) {
    NEED(weaponStatGet, "engine.gunplay")
    uint32_t w = 0;  // 0: every weapon, let through only for a reset with all: true
    keyOf(req.get("weapon"), w);
    if (req.boolean("reset", false)) {
        if (w && statsOf(w).o.empty()) return envelope("failed", "engine.gunplay", hex32(w), {}, {}, {}, "the game has no weapon of that hash: nothing was reset");
        BOOL any = FALSE;
        auto f = VH(weaponStatClear);
        if (!guard([&] { any = f(w, nullptr); }, err)) return {};
        return envelope("verified", "engine.gunplay", hex32(w), Json::object().set("stats", w ? statsOf(w) : Json()).set("changed", any != FALSE), Json::object().set("method", "read after the reset"));
    }
    Json before = statsOf(w);
    if (before.o.empty()) return envelope("failed", "engine.gunplay", hex32(w), {}, {}, {}, "the game has no weapon of that hash");
    const Json* values = req.get("values");
    if (!values) return envelope("verified", "engine.gunplay", hex32(w), Json::object().set("stats", std::move(before)), Json::object().set("method", "weaponStatGet"));
    auto set = VH(weaponStatSet);
    Json refused = Json::array();
    for (const auto& kv : values->o) {
        BOOL ok = FALSE;
        std::string ignore;
        if (finiteNum(&kv.second)) guard([&] { ok = set(w, kv.first.c_str(), float(kv.second.n)); }, ignore);
        if (!ok) refused.push(kv.first);
    }
    const bool all = refused.a.empty();
    const bool none = refused.a.size() == values->o.size();
    return envelope(all ? "verified" : none ? "failed" : "partial", "engine.gunplay", hex32(w),
                    Json::object().set("before", std::move(before)).set("stats", statsOf(w)).set("refused", std::move(refused)), Json::object().set("method", "each value read back"),
                    {"this belongs to the weapon type: everyone who holds one has it until it is reset"},
                    all ? "" : "the stats are accuracy_spread, recoil_accuracy_max, recoil_error_time, recoil_recovery_rate, each 0 to 100");
}
// ---- Weapon objects ---
// This build makes a ped's weapon objects of two classes. ViceHook 0.29.2's pedAmmo knows one of them, so a gun of the
// other (the player's own, most of the time) is missing from its list although it is in the hand. Read and written here in
// the same records and the same careful way as ViceHook's src/ammo.cpp (MIT), for both classes.
struct Gun { uint32_t hash = 0; int32_t size = 0, rounds = 0, total = 0; uint64_t record = 0, object = 0; };
uint64_t pedObject(const Entity& e) {
    const uint64_t base = gameBaseAddr();
    __try { return reinterpret_cast<uint64_t (*)(const Entity*)>(base + b1794606036::metaped::kResolveRva)(&e); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
// The same for any entity. The lookup above answers 0 for everything that is not a ped, a weapon object too.
uint64_t entityObject(const Entity& e) {
    const uint64_t base = gameBaseAddr();
    __try { return reinterpret_cast<uint64_t (*)(const Entity*)>(base + adr::entity_resolve)(&e); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
bool swap32(uint64_t at, int32_t was, int32_t now) {
    __try { return InterlockedCompareExchange(reinterpret_cast<volatile LONG*>(at), now, was) == was; }
    __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
// The object in the world the game says is in this ped's hand; 0 when it names none. The pool holds the weapon's own
// record beside it, which points at that object (kWorldOff, read in the game 2026-12-24 for four people).
constexpr uint64_t kWorldOff = 0x11C0;
uint64_t handObject(Ent e) {
    constexpr uint64_t kGetCurrentPedWeaponObject = 0x650F4A03C4C6F56Cull;
    Ent held{};
    uint64_t a[3] = {e.a, e.b, 0};
    if (!hasNative(kGetCurrentPedWeaponObject) || !callEnt(kGetCurrentPedWeaponObject, a, 3, &held) || !held.valid()) return 0;
    return entityObject(vhEnt(held));
}
uint32_t handGun(Ent e);
std::vector<Gun> gunsOf(Ent e) {
    namespace wo = b1794606036::weapon_objects;
    std::vector<Gun> guns;
    if (simAdapter() || !buildHas(GamePart::weapon_objects)) return guns;
    const uint64_t base = gameBaseAddr();
    const uint64_t ped = pedObject(vhEnt(e));
    uint64_t pool = 0, storage = 0;
    uint32_t size = 0, cap = 0;
    if (!ped || !readMem(base + wo::kPoolRva, &pool, 8) || !readMem(pool, &storage, 8) || !readMem(pool + 8, &size, 4) || !readMem(pool + 12, &cap, 4) ||
        size != wo::kSlotSize || cap == 0 || cap > 4096) return guns;
    auto add = [&](uint64_t o) {
        uint64_t rec = 0;
        if (!readMem(o + wo::kRecordOff, &rec, 8) || !rec) return;
        Gun g;
        g.object = o;
        g.record = rec + 0x10;
        if (!readMem(o + wo::kHashOff, &g.hash, 4) || !g.hash || !readMem(g.record - 12, &g.size, 4) || !readMem(g.record - 4, &g.rounds, 4) || !readMem(g.record, &g.total, 4)) return;
        if (g.size < 0 || g.size > 100000 || g.rounds < 0 || g.total < g.rounds || g.total > 100000) return;  // not an ammo record
        guns.push_back(g);
    };
    // Whose a gun is stands in its record, but now and then not as this ped. The one whose object the game itself says is
    // in the hand counts whatever stands there, when it is of the kind in the hand.
    const uint64_t inHand = handObject(e);
    const uint32_t handKind = inHand ? handGun(e) : 0;
    for (uint32_t i = 0; i < cap; ++i) {
        const uint64_t o = storage + uint64_t(i) * size + wo::kClassOff;
        uint64_t cls = 0, owner = 0, entity = 0, world = 0;
        uint32_t kind = 0;
        const bool held = handKind && readMem(o + kWorldOff, &world, 8) && world == inHand && readMem(o + wo::kHashOff, &kind, 4) && kind == handKind;
        if (!held) {
            if (!readMem(o, &cls, 8) || (cls != base + wo::kClassA && cls != base + wo::kClassB)) continue;
            if (!readMem(o + wo::kOwnerOff, &owner, 8) || !owner || !readMem(owner - wo::kEntityBack, &entity, 8) || entity != ped) continue;
        }
        add(o);
    }
    return guns;
}
// Why a gun is missing from the list: every weapon object of that kind, and the first thing about it that does not fit.
// Someone can have a gun in the hand while its object reads otherwise, and "not out" would then be wrong.
std::string gunMisses(Ent e, uint32_t hash) {
    namespace wo = b1794606036::weapon_objects;
    if (simAdapter() || !buildHas(GamePart::weapon_objects)) return "";
    const uint64_t base = gameBaseAddr(), ped = pedObject(vhEnt(e));
    uint64_t pool = 0, storage = 0;
    uint32_t size = 0, cap = 0;
    if (!ped) return "the ped's object is not found";
    if (!readMem(base + wo::kPoolRva, &pool, 8) || !readMem(pool, &storage, 8) || !readMem(pool + 8, &size, 4) || !readMem(pool + 12, &cap, 4)) return "the pool of weapon objects cannot be read";
    if (size != wo::kSlotSize || cap == 0 || cap > 4096) return "the pool of weapon objects has " + std::to_string(cap) + " places of " + std::to_string(size) + " bytes";
    auto hex = [](uint64_t v) { char t[24]; std::snprintf(t, sizeof t, "0x%llX", static_cast<unsigned long long>(v)); return std::string(t); };
    const uint64_t object = handObject(e);
    std::string out = object ? "in the hand: an object at " + hex(object) + " without a record in the pool" : "in the hand: none";
    for (uint32_t i = 0; object && i < cap; ++i) {
        const uint64_t o = storage + uint64_t(i) * size + wo::kClassOff;
        uint64_t world = 0;
        uint32_t kind = 0;
        if (readMem(o + kWorldOff, &world, 8) && world == object && readMem(o + wo::kHashOff, &kind, 4)) { out = "in the hand: place " + std::to_string(i) + ", kind " + hex32(kind); break; }
    }
    out += "; the ped at " + hex(ped);
    int seen = 0;
    for (uint32_t i = 0; i < cap && seen < 6; ++i) {
        const uint64_t o = storage + uint64_t(i) * size + wo::kClassOff;
        uint64_t cls = 0, owner = 0, entity = 0, rec = 0;
        uint32_t kind = 0;
        int32_t n[3] = {-1, -1, -1};
        if (!readMem(o + wo::kHashOff, &kind, 4) || kind != hash) continue;
        ++seen;
        readMem(o, &cls, 8);
        const bool owned = readMem(o + wo::kOwnerOff, &owner, 8) && owner && readMem(owner - wo::kEntityBack, &entity, 8);
        if (readMem(o + wo::kRecordOff, &rec, 8) && rec) { readMem(rec + 4, &n[0], 4); readMem(rec + 12, &n[1], 4); readMem(rec + 16, &n[2], 4); }
        std::string why = cls != base + wo::kClassA && cls != base + wo::kClassB ? "class " + hex(cls) : !owned ? "no owner" : entity != ped ? "owner " + hex(entity) : !rec ? "no ammo record" : "";
        out += ("; place " + std::to_string(i) + ": " + (why.empty() ? "" : why + ", ") + "size " + std::to_string(n[0]) + ", rounds " + std::to_string(n[1]) + ", total " + std::to_string(n[2]));
    }
    return seen ? out : out + "; none of the " + std::to_string(cap) + " places holds a gun of that kind";
}
bool setGun(const Gun& g, int32_t rounds, int32_t total) {
    if (rounds < 0 || total < rounds || total > 100000 || (rounds > g.size && rounds > g.rounds)) return false;
    // The rounds never pass the total on the way: a rising total goes first, a falling one last.
    const bool up = total >= g.total;
    const uint64_t mag = g.record - 4;
    if (up ? !(swap32(g.record, g.total, total) && swap32(mag, g.rounds, rounds)) : !(swap32(mag, g.rounds, rounds) && swap32(g.record, g.total, total))) return false;
    uint32_t copy = 0;  // a 16-bit copy of the total, where there is one
    const uint64_t at = g.object + b1794606036::weapon_objects::kCountOff;
    if (readMem(at, &copy, 4) && (copy >> 16) == (uint32_t(g.total) & 0xFFFF)) swap32(at, int32_t(copy), int32_t((copy & 0xFFFF) | (uint32_t(total) << 16)));
    int32_t r = -1, t = -1;
    return readMem(mag, &r, 4) && readMem(g.record, &t, 4) && r == rounds && t == total;
}
Json gunJson(uint32_t hash, int size, int rounds, int total, uint32_t hand) {
    return Json::object().set("weapon", hex32(hash)).set("magazineSize", size).set("rounds", rounds).set("total", total).set("inHand", hash == hand);
}
// The gun in the hand, 0 when there is none or it cannot be read.
uint32_t handGun(Ent e) {
    constexpr uint64_t kGetCurrentPedWeapon = 0x465FE2ABC5781BB4ull;
    if (!hasNative(kGetCurrentPedWeapon)) return 0;
    alignas(16) uint64_t buf[2] = {};
    uint64_t a[5] = {e.a, e.b, reinterpret_cast<uint64_t>(buf), 0, 0}, r[16] = {};
    return rawCall(kGetCurrentPedWeapon, a, 5, r) == 0 ? uint32_t(buf[0]) : 0;
}
Json ammoOf(Ent e, std::string& err) {
    VhAmmo a[16]{};
    const uint32_t hand = handGun(e);
    int n = -1;
    auto f = VH(pedAmmo);
    guard([&] { n = f(vhEnt(e), a, 16); }, err);
    Json out = Json::array();
    std::set<uint32_t> listed;
    for (int i = 0; i < std::min(n, 16); ++i) {
        listed.insert(a[i].weapon);
        out.push(gunJson(a[i].weapon, int(a[i].magazineSize), int(a[i].rounds), int(a[i].total), hand));
    }
    for (const Gun& g : gunsOf(e))
        if (listed.insert(g.hash).second) out.push(gunJson(g.hash, g.size, g.rounds, g.total, hand));
    if (n < 0 && out.a.empty()) return {};
    return out;
}
Json opAmmo(const Json& req, int, uint64_t, std::string& err) {
    NEED(pedAmmo, "engine.gunplay")
    Ent e;
    if (!needEntity(req, e, err, "ped")) return {};
    if (!req.has("weapon")) {
        Json list = ammoOf(e, err);
        if (!list.isArr()) { if (err.empty()) err = "that ped's ammo could not be read"; return {}; }
        return envelope("verified", "engine.gunplay", ledgerIdOf(e), Json::object().set("weapons", std::move(list)), Json::object().set("method", "the game's ammo records"));
    }
    uint32_t w = 0;
    if (!keyOf(req.get("weapon"), w)) { err = "ammo: weapon is a hash or name"; return {}; }
    const int rounds = int(req.num("rounds", 0)), total = int(req.num("total", rounds));
    BOOL ok = FALSE;
    auto f = VH(pedAmmoSet);
    if (!guard([&] { ok = f(vhEnt(e), w, rounds, total); }, err)) return {};
    if (!ok) for (const Gun& g : gunsOf(e)) if (g.hash == w && setGun(g, rounds, total)) { ok = TRUE; break; }
    return envelope(ok ? "verified" : "failed", "engine.gunplay", ledgerIdOf(e), Json::object().set("weapons", ammoOf(e, err)), Json::object().set("method", "both numbers read back"), {},
                    ok ? "" : "the ped has not got that weapon out, or the numbers do not fit (0 <= rounds <= total, rounds no more than the magazine holds). Weapon objects of that kind: " + gunMisses(e, w));
}

// ---- The game's own HUD ----------------------------------------------------------------------
Json opHudShow(const Json& req, int, uint64_t, std::string& err) {
    const std::string kind = req.str("kind"), text = req.str("text"), title = req.str("title");
    const double sec = std::clamp(req.num("seconds", 5), 0.1, 60.0);
    if (text.empty()) { err = "hud.show: text is empty"; return {}; }
    int64_t id = 0;
    std::string readback;
    if (kind == "objective") {
        NEED(hudObjective, "engine.hud")
        BOOL ok = FALSE;
        auto f = VH(hudObjective);
        auto g = VH(hudObjectiveGet);
        char now[512] = "";
        if (!guard([&] { ok = f(text.c_str(), int(sec * 1000)); g(now, sizeof now); }, err)) return {};
        id = ok ? 1 : 0;
        readback = now;
    } else if (kind == "hint") {
        NEED(hudHint, "engine.hud")
        auto f = VH(hudHint);
        if (!guard([&] { id = f(title.empty() ? nullptr : title.c_str(), text.c_str(), float(sec)); }, err)) return {};
    } else if (kind == "subtitle") {
        NEED(hudSubtitle, "engine.hud")
        auto f = VH(hudSubtitle);
        if (!guard([&] { id = f(text.c_str(), int(std::min(sec, 30.0) * 1000)); }, err)) return {};
    } else if (kind == "tip" || kind == "toast") {
        NEED(hudNotice, "engine.hud")
        auto f = VH(hudNotice);
        if (!guard([&] { id = f(kind == "tip" ? VH_NOTICE_TIP : VH_NOTICE_TOAST, text.c_str(), float(sec)); }, err)) return {};
    } else { err = "hud.show: kind is objective, hint, subtitle, tip or toast"; return {}; }
    Json v = Json::object().set("kind", kind).set("id", double(id)).set("seconds", sec);
    const bool same = readback == text;
    if (!readback.empty()) v.set("reads", readback);
    return envelope(!id ? "failed" : same ? "verified" : "dispatched", "engine.hud", kind, std::move(v), {}, {}, id ? "" : "the game took none (it may be showing one of its own; ViceHook.log says)");
}
Json opHudClear(const Json& req, int, uint64_t, std::string& err) {
    const std::string kind = req.str("kind");
    const int id = int(req.num("shown", 0));  // not "id": that is the request's own
    BOOL ok = TRUE;
    std::string why;
    if (!works("hudObjective", why)) return envelope("unsupported", "engine.hud", kind, {}, {}, {}, why);
    if (!guard([&] {
            if (kind == "objective") ok = VH(hudObjectiveClear)();
            else if (kind == "hint") VH(hudHintClear)(id);
            else if (kind == "subtitle") ok = VH(hudSubtitleClear)(uint32_t(id));
            else if (kind == "tip" || kind == "toast") VH(hudNoticeClear)(kind == "tip" ? VH_NOTICE_TIP : VH_NOTICE_TOAST, id);
            else ok = FALSE;
        }, err)) return {};
    return envelope(ok ? "dispatched" : "failed", "engine.hud", kind, Json::object().set("cleared", ok != FALSE));
}
constexpr uint64_t kControlJustPressed = 0xE224B6D0A7FBE8EFull;  // IS_CONTROL_JUST_PRESSED (0, action's hash)
// { choices: ["Get in", "Walk away"], ms }: the game's own button prompts; answers with the one the player pressed.
// Beside a car the game keeps Y for getting in, and the prompt on it never reports (seen on 2026-12-24: 2 of 8 with a car
// within 14 m, 0 of 18 without). So the button is listened to as well: when it goes down and no prompt has reported after a
// few frames, it is the answer.
Json opHudAsk(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(hudPromptFor, "engine.hud")
    // Not B: on foot the game takes a prompt on INPUT_CONTEXT_B, but neither draws it nor hears it (seen on 2026-12-24).
    static const char* const kActions[] = {"INPUT_CONTEXT_A", "INPUT_CONTEXT_X", "INPUT_CONTEXT_Y", "INPUT_CONTEXT_LT"};
    static const char* const kButtons[] = {"A", "X", "Y", "LT"};
    const Json* named = req.get("actions");  // other control names in their place, one for each choice
    const Json* c = req.get("choices");
    if (!c || !c->isArr() || c->a.empty() || c->a.size() > 4) { err = "hud.ask: 1 to 4 choices"; return {}; }
    struct St { std::vector<int> handles; std::vector<std::string> text, button; std::vector<uint32_t> action; double until; int down = -1, frames = 0; };
    auto st = std::make_shared<St>();
    auto add = VH(hudPromptFor);
    auto drop = [st] {
        std::string ignore;
        guard([&] { for (int h : st->handles) if (h) VH(hudPromptDelete)(h); }, ignore);
        st->handles.clear();
    };
    for (size_t i = 0; i < c->a.size(); ++i) {
        int h = 0;
        if (!c->a[i].isStr()) { drop(); err = "hud.ask: choices are texts"; return {}; }
        const bool own = named && named->isArr() && i < named->a.size() && named->a[i].isStr();
        if (!guard([&] { h = add(c->a[i].s.c_str(), joaat(own ? named->a[i].s.c_str() : kActions[i])); }, err) || !h) { drop(); if (err.empty()) err = "the game gave no prompt"; return {}; }
        st->handles.push_back(h);
        st->text.push_back(c->a[i].s);
        st->button.push_back(own ? named->a[i].s : kButtons[i]);
        st->action.push_back(joaat(own ? named->a[i].s.c_str() : kActions[i]));
    }
    st->until = nowMs() + std::clamp(req.num("ms", 15000), 100.0, 600000.0);
    AsyncOp a;
    a.op = "hud.ask";
    a.provider = "engine.hud";
    a.target = "prompt";
    a.connId = connId;
    a.connGen = connGen;
    a.step = [st, drop](AsyncOp& self, double) {
        int hit = -1;
        std::string fault;
        guard([&] { for (size_t i = 0; i < st->handles.size(); ++i) if (VH(hudPromptPressed)(st->handles[i])) hit = int(i); }, fault);
        bool byButton = false;
        if (hit < 0 && st->down >= 0 && ++st->frames >= 6) { hit = st->down; byButton = true; }
        for (size_t i = 0; hit < 0 && st->down < 0 && i < st->action.size(); ++i) {
            const uint64_t cells[2] = {0, st->action[i]};
            uint64_t ret[16] = {};
            if (rawCall(kControlJustPressed, cells, 2, ret) == 0 && (ret[0] & 0xFF)) st->down = int(i);
        }
        if (hit < 0 && fault.empty() && (st->down >= 0 || nowMs() < st->until)) return false;
        Json v = Json::object().set("choice", hit >= 0 ? Json(st->text[size_t(hit)]) : Json()).set("index", hit).set("button", hit >= 0 ? Json(st->button[size_t(hit)]) : Json());
        drop();
        return finishOperation(self, hit >= 0 ? envelope("verified", "engine.hud", "prompt", std::move(v), Json::object().set("method", byButton ? "the button went down; the game kept the press from its prompt" : "the game's prompt reported the press"))
                                              : envelope("timed_out", "engine.hud", "prompt", std::move(v), {}, {}, fault.empty() ? "nobody pressed" : fault));
    };
    a.cleanup = [drop](AsyncOp&) { drop(); };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}
Json opLabel(const Json& req, int, uint64_t, std::string& err) {
    NEED(textLabelGet, "engine.hud")
    uint32_t key = 0;
    if (!keyOf(req.get("label"), key)) { err = "label: a label name or hash"; return {}; }
    auto get = VH(textLabelGet);
    auto read = [&]() -> Json {
        std::string b(1024, '\0');
        int n = 0;
        std::string ignore;
        guard([&] { n = get(key, b.data(), int(b.size())); }, ignore);
        if (n <= 0) return {};
        b.resize(std::min<size_t>(std::strlen(b.c_str()), b.size()));
        return b;
    };
    Json v = Json::object().set("label", hex32(key));
    if (req.boolean("reset", false)) {
        if (!guard([&] { VH(textLabelClear)(key); }, err)) return {};
        return envelope("verified", "engine.hud", hex32(key), v.set("text", read()), Json::object().set("method", "read again"));
    }
    if (!req.has("text")) {
        Json t = read();
        const bool has = !t.isNull();
        return envelope(has ? "verified" : "failed", "engine.hud", hex32(key), v.set("text", std::move(t)), {}, {}, has ? "" : "the game has no text for that label");
    }
    BOOL ok = FALSE;
    const std::string text = req.str("text");
    Json before = read();
    if (!guard([&] { ok = VH(textLabelSet)(key, text.c_str()); }, err)) return {};
    Json now = read();
    const bool same = ok && now.isStr() && now.s == text;
    return envelope(same ? "verified" : ok ? "dispatched" : "failed", "engine.hud", hex32(key), v.set("before", std::move(before)).set("text", std::move(now)), {}, {},
                    ok ? "" : "too long (511 bytes), or 256 labels are changed already");
}

// ---- Look: the time cycle, the view ----------------------------------------------------------
Json opTimecycle(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(timecycleSet, "engine.look")
    if (req.boolean("clear", false)) {
        if (!guard([&] { VH(timecycleClear)(); if (auto f = VH(timecycleVarClear)) f(0); }, err)) return {};
        return envelope("dispatched", "engine.look", "timecycle", Json::object().set("cleared", true));
    }
    uint32_t key = 0;
    if (const Json* var = req.get("var")) {
        NEED(timecycleVarGet, "engine.look")
        if (!keyOf(var, key)) { err = "timecycle: var is a name or hash"; return {}; }
        float now = 0;
        BOOL ok = FALSE;
        if (!guard([&] { ok = VH(timecycleVarGet)(key, &now); }, err)) return {};
        if (!ok) return envelope("failed", "engine.look", hex32(key), {}, {}, {}, "the time cycle has no variable of that name (names as in GTA V's timecycle files: postfx_exposure, light_dir_mult)");
        Json v = Json::object().set("var", hex32(key));
        if (req.boolean("reset", false)) { if (!guard([&] { VH(timecycleVarClear)(key); }, err)) return {}; return envelope("dispatched", "engine.look", hex32(key), v.set("was", double(now))); }
        if (!finiteNum(req.get("value"))) return envelope("verified", "engine.look", hex32(key), v.set("value", double(now)), Json::object().set("method", "this frame's value"));
        const float want = float(req.num("value", 0));
        if (!guard([&] { ok = VH(timecycleVarSet)(key, want); }, err)) return {};
        if (!ok) return envelope("failed", "engine.look", hex32(key), std::move(v), {}, {}, "the time cycle did not take it");
        const float was = now;
        return settleLater("look.timecycle", "engine.look", hex32(key), connId, connGen, 3, [key, want, was]() {
            float n = 0;
            BOOL got = FALSE;
            std::string ignore;
            guard([&] { got = VH(timecycleVarGet)(key, &n); }, ignore);
            const bool same = got && std::fabs(n - want) <= 1e-3f * std::max(1.0f, std::fabs(want));
            return envelope(same ? "verified" : "partial", "engine.look", hex32(key), Json::object().set("var", hex32(key)).set("before", double(was)).set("value", double(n)),
                            Json::object().set("method", "read three frames later"), {}, same ? "" : "it reads differently three frames later");
        });
    }
    if (!keyOf(req.get("modifier"), key)) { err = "timecycle: give modifier or var"; return {}; }
    const float strength = float(req.num("strength", 1));
    auto ok = std::make_shared<BOOL>(FALSE);
    return onWorker("look.timecycle", "engine.look", hex32(key), connId, connGen, 5000, [key, strength, ok] { *ok = VH(timecycleSet)(key, strength); },
                    [key, strength, ok] { return envelope(*ok ? "verified" : "failed", "engine.look", hex32(key), Json::object().set("modifier", hex32(key)).set("strength", double(strength)),
                                                          Json::object().set("method", "the game took the modifier on"), {}, *ok ? "" : "the game has no modifier of that name"); });
}
Json opView(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(cameraViewMode, "engine.look")
    auto mode = VH(cameraViewMode);
    auto name = [](int m) { return m == 2 ? Json("first") : m == 0 ? Json("third") : Json(); };
    const std::string want = req.str("view");
    const int target = want == "first" ? 2 : want == "third" ? 0 : want == "game" ? -1 : -9;
    if (!want.empty() && target == -9) { err = "view: first, third or game (give it back)"; return {}; }
    int m = -1;
    BOOL ok = TRUE;
    if (!guard([&] { m = mode(); if (!want.empty()) ok = VH(cameraViewModeSet)(target); }, err)) return {};
    if (!ok) return envelope("failed", "engine.look", "view", {}, {}, {}, "ViceHook cannot switch the view here (another mod may hold the game's camera call)");
    const int before = m;
    return settleLater("look.view", "engine.look", "view", connId, connGen, 40, [=]() {
        int now = -1;
        std::string ignore;
        guard([&] { now = mode(); }, ignore);
        const bool good = want.empty() || want == "game" ? now >= 0 : now == target;
        return envelope(good ? "verified" : "partial", "engine.look", "view", Json::object().set("view", name(now)).set("before", name(before)),
                        Json::object().set("method", "the on-foot camera's mode, read 40 frames later"), {}, good ? "" : "the on-foot camera has not shown the view yet (it does not run in a vehicle or a cutscene)");
    });
}

// ---- The story, money, saves -----------------------------------------------------------------
// A hold belongs to the time it was asked for, not to the connection that asked: an agent's job is often many short
// connections, and a hold that went with the first let the game save in the middle of it. The time (an hour at most) is what
// ends it when no agent comes back. Whoever gave the game a name keeps its hold as its own over connections.
struct SaveHold { std::string by; int conn; uint64_t gen; double until; };
std::vector<SaveHold> g_holds;
double g_holdUntil = 0;  // the longest of them, 0: none
struct { double at = 0; std::string why; } g_holdEnded;  // how the last one ended, until there is another
bool holdOf(const SaveHold& h, int conn, uint64_t gen) {
    const std::string name = runtimeConnClient(conn, gen);
    return name.empty() ? h.conn == conn && h.gen == gen : h.by == name;
}
void holdsLeft() {
    g_holdUntil = 0;
    for (const SaveHold& h : g_holds) if (h.until > nowMs()) g_holdUntil = std::max(g_holdUntil, h.until);
    g_holds.erase(std::remove_if(g_holds.begin(), g_holds.end(), [](const SaveHold& h) { return h.until <= nowMs(); }), g_holds.end());
}
Json holdsJson() {
    Json list = Json::array();
    for (const SaveHold& h : g_holds) list.push(Json::object().set("by", h.by.empty() ? Json() : Json(h.by)).set("leftS", std::ceil((h.until - nowMs()) / 1000)));
    return list;
}
uint32_t g_held = 0;
// How the saves stand, the same in every answer about them.
Json savesInto(Json v) {
    std::string by;
    double changedMs = 0;
    const bool timed = g_holdUntil > nowMs(), changed = storyUnsaved(&by, &changedMs);
    std::string phone;
    const bool onPhone = phoneUnsaved(&phone);
    return v.set("savesHeld", timed || changed || onPhone)
        .set("heldForPhone", onPhone ? Json(phone) : Json())
        .set("savesHeldForS", timed ? std::ceil((g_holdUntil - nowMs()) / 1000.0) : 0.0)
        .set("savesHoldEnded", timed || !g_holdEnded.at ? Json() : Json::object().set("agoS", std::floor((nowMs() - g_holdEnded.at) / 1000)).set("why", g_holdEnded.why))
        .set("storyChanged", changed ? Json::object().set("by", by).set("agoS", std::floor(changedMs / 1000)) : Json());
}
constexpr DWORD kSaveHoldMs = 60000;  // what is said to ViceHook each time: see renewSaveHold
Json moneyAll() {
    Json m = Json::object();
    auto f = VH(moneyGet);
    static const char* const kNames[] = {"wallet", "stash", "checking", "savings"};
    for (int i = 0; f && i < 4; ++i) {
        int64_t v = -1;
        std::string ignore;
        guard([&] { v = f(i); }, ignore);
        m.set(kNames[i], v < 0 ? Json() : Json(double(v)));
    }
    return m;
}
Json opStory(const Json& req, int, uint64_t, std::string& err) {
    NEED(getFlowState, "engine.story")
    if (req.has("running")) {
        const bool run = req.boolean("running", true);
        BOOL ok = FALSE;
        if (!guard([&] { ok = VH(setFlowRunning)(run); }, err)) return {};
        if (!ok) return envelope("failed", "engine.story", "flow", {}, {}, {}, "the story flow did not change: it is busy, a mission holds it, or it was not stopped by this call");
    }
    VhFlow flow{};
    BOOL read = FALSE;
    if (!guard([&] { read = VH(getFlowState)(&flow); }, err)) return {};
    Json nodes = Json::array();
    std::vector<uint32_t> ids(4096);
    int n = 0;
    std::string ignore;
    guard([&] { n = VH(getFlowActiveNodes)(ids.data(), int(ids.size())); }, ignore);
    const int limit = int(std::clamp(req.num("nodes", 0), 0.0, 4096.0));
    for (int i = 0; i < std::min(n, limit); ++i) nodes.push(hex32(ids[size_t(i)]));
    int saving = -1;
    if (auto f = VH(autosaveRunning)) guard([&] { saving = f(); }, ignore);
    // The runner stands still both while a mission is in progress and while the flow is stopped.
    Json v = Json::object()
                 .set("flow", read ? Json::object().set("running", flow.running != 0).set("ticking", flow.ticking != 0).set("busy", flow.busy != 0).set("activeNodes", flow.activeNodes) : Json())
                 .set("missionInProgress", read ? Json(flow.running && !flow.ticking && !flow.busy) : Json())
                 .set("activeNodes", n)
                 .set("nodes", std::move(nodes))
                 .set("money", moneyAll())
                 .set("autosaving", saving < 0 ? Json() : Json(saving == 1));
    return envelope(read ? "verified" : "partial", "engine.story", "flow", savesInto(std::move(v)), Json::object().set("method", "the story flow's own controller"), {},
                    read ? "" : "the flow could not be read on this frame: ask again");
}
Json opFlow(const Json& req, int, uint64_t, std::string& err) {
    NEED(flowRun, "engine.story")
    std::string out(65536, '\0');
    int ok = 0;
    const std::string line = req.str("line");
    // A jump to 323 nodes at once ended the game twice (December 24): some seconds later the game's allocator finds a free
    // block of its heap overwritten (int3 at +0x55AA5EB). 1 and 40 nodes arrived in 6 s. No way in may send more than that.
    {
        std::vector<std::string> words;
        std::string word;
        for (const char c : line + " ")
            if (!std::isspace(static_cast<unsigned char>(c))) word += char(std::tolower(static_cast<unsigned char>(c)));
            else if (!word.empty()) words.push_back(std::move(word)), word.clear();
        const auto nodes = std::count_if(words.begin(), words.end(), [](const std::string& w) { return w.find('=') == std::string::npos; }) - 1;
        if (!words.empty() && words[0] == "jump" && nodes > 40)
            return envelope("refused", "engine.story", "flow jump", Json::object().set("nodes", double(nodes)).set("most", 40), {}, {},
                            "a story jump takes at most 40 nodes, this one has " + std::to_string(nodes) + ": 1 and 40 were measured to arrive, 323 ends the game. Name the one beat to go to");
    }
    // What only reads. Any other line may move the story: from here on the game's saves wait (story_lock.h).
    static const std::set<std::string> kReads{"", "active", "finished", "guid", "ctl", "help", "find", "node", "list", "show"};
    std::string verb;
    for (const char c : line) {
        if (!std::isspace(static_cast<unsigned char>(c))) verb += char(std::tolower(static_cast<unsigned char>(c)));
        else if (!verb.empty()) break;
    }
    // An armed node is passed whenever its turn comes: that nothing came of it can't be said after a minute.
    const int change = kReads.count(verb) ? 0 : storyWillChange("flow " + line, verb == "arm" ? 1e12 : 0);
    if (!kReads.count(verb) && !change)
        return envelope("refused", "engine.story", "flow " + verb, {}, {}, {}, "the game's saves can't be made to wait in this session, so the changed story would go into the save: nothing was done");
    if (!guard([&] { ok = VH(flowRun)(line.c_str(), out.data(), int(out.size())); }, err)) return {};
    out.resize(std::strlen(out.c_str()));
    // Refused, or nothing to do: then the saves must not wait for it, or the player's own progress would not be saved.
    if (!flowBegan(out)) storyUnchanged(change);
    return envelope(ok ? "dispatched" : "failed", "engine.story", "flow " + line, Json::object().set("output", out), {}, {}, ok ? "" : out.substr(0, 400));
}
Json opMoneyAdd(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(moneyAdd, "engine.story")
    const std::string to = req.str("to", "wallet");
    const int which = to == "wallet" ? 0 : to == "stash" ? 1 : to == "checking" ? 2 : -1;
    const double amount = req.num("amount", 0);
    if (which < 0 || !amount || std::fabs(amount) > 999999999 || amount != std::floor(amount)) { err = "money.add: a whole amount (negative takes from the wallet), to wallet, stash or checking"; return {}; }
    auto get = VH(moneyGet);
    auto ok = std::make_shared<BOOL>(FALSE);
    auto before = std::make_shared<int64_t>(0);
    return onWorker("money.add", "engine.story", to, connId, connGen, 8000, [=] { *before = get(which); *ok = VH(moneyAdd)(which, int64_t(amount)); ::scriptWait(100); },
                    [=] {
                        const int64_t now = get(which);
                        const bool same = *ok && now - *before == int64_t(amount);
                        return envelope(same ? "verified" : *ok ? "partial" : "failed", "engine.story", to, Json::object().set("before", double(*before)).set("after", double(now)).set("amount", amount),
                                        Json::object().set("method", "the total read before and after"), {}, same ? "" : *ok ? "the total changed by another amount" : "the game did not take it (ViceHook.log says why)");
                    });
}
Json opSavesHold(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(holdGameSaves, "engine.story")
    if (!req.has("ms")) return envelope("verified", "engine.story", "saves", savesInto(Json::object().set("waiting", g_holdUntil > nowMs() || storyUnsaved() || phoneUnsaved() ? g_held != 0 : false).set("holds", holdsJson())));
    const double ms = std::clamp(req.num("ms", 0), 0.0, 3600000.0);
    if (!ms && req.boolean("keepStory", false)) storyKept();
    const bool all = !ms && req.boolean("everyone", false);
    const size_t had = g_holds.size();
    if (!ms) g_holds.erase(std::remove_if(g_holds.begin(), g_holds.end(), [&](const SaveHold& h) { return all || holdOf(h, connId, connGen); }), g_holds.end());
    const bool ended = g_holds.size() < had;
    holdsLeft();  // held only once the game's own saving is hooked
    uint32_t bits = 0;
    if (!guard([&] { bits = VH(holdGameSaves)(phoneUnsaved() ? kHoldForGood : ms || g_holdUntil || storyUnsaved() ? kSaveHoldMs : 0); }, err)) return {};
    autoSaveHold(phoneUnsaved() || ms || g_holdUntil || storyUnsaved());
    if (bits != 0xFFFFFFFFu && autoSaveWaits()) bits |= 8;
    if (bits == 0xFFFFFFFFu) return envelope("unsupported", "engine.story", "saves", {}, {}, {}, "the save natives could not be hooked");
    if (ms) {
        const SaveHold mine{runtimeConnClient(connId, connGen), connId, connGen, nowMs() + ms};
        const auto old = std::find_if(g_holds.begin(), g_holds.end(), [&](const SaveHold& h) { return holdOf(h, connId, connGen); });
        if (old != g_holds.end()) *old = mine; else g_holds.push_back(mine);
        holdsLeft();
    } else if (ended && !g_holdUntil) g_holdEnded = {nowMs(), all ? "ended by a call for every hold (everyone: true)" : "ended by the client that asked for it"};
    Json v = Json::object().set("held", g_holdUntil > 0 || storyUnsaved() || phoneUnsaved()).set("storyChanged", storyUnsaved()).set("ms", ms).set("waiting", bits != 0).set("clients", double(g_holds.size()));
    if (!ms && g_holdUntil) v.set("goesOn", holdsJson()).set("note", "holds of other connections go on until their time is up; everyone: true ends them too");
    if (phoneUnsaved()) v.set("phone", "the saves wait for what a script has on the phone; phone.clear() and the end of its call end that");
    return envelope("verified", "engine.story", "saves", std::move(v));
}

// ---- Events ----------------------------------------------------------------------------------
struct HostEvent { uint64_t seq; double at; std::string name, json; };
std::deque<HostEvent> g_events;
uint64_t g_eventSeq = 0;
int g_eventSub = 0;
bool g_eventTried = false;
void onEvent(const char* name, const char* json, void*) {
    g_events.push_back({++g_eventSeq, nowMs(), name ? name : "", json ? json : "null"});
    if (g_events.size() > 1024) g_events.pop_front();
}
Json eventJson(const HostEvent& e) {
    Json data;
    std::string perr;
    if (!Json::parse(e.json, data, perr)) data = e.json;
    return Json::object().set("seq", double(e.seq)).set("agoMs", std::floor(nowMs() - e.at)).set("event", e.name).set("data", std::move(data));
}
bool wanted(const std::vector<std::string>& names, const std::string& n) { return names.empty() || std::find(names.begin(), names.end(), n) != names.end(); }
bool eventNames(const Json& req, std::vector<std::string>& out, std::string& err) {
    const Json* n = req.get("names");
    if (!n || n->isNull()) return true;
    if (n->isStr()) { out.push_back(n->s); return true; }
    if (!n->isArr()) { err = "events: names is an event name or a list"; return false; }
    for (const Json& x : n->a) if (x.isStr()) out.push_back(x.s);
    return true;
}
Json opEventsRead(const Json& req, int, uint64_t, std::string& err) {
    if (!g_eventSub) return envelope("unsupported", "engine.events", "", {}, {}, {}, "ViceHook's event bus is not here (0.12.0 or newer has it)");
    std::vector<std::string> names;
    if (!eventNames(req, names, err)) return {};
    const uint64_t since = uint64_t(std::max(0.0, req.num("since", 0)));
    const size_t limit = size_t(std::clamp(req.num("limit", 100), 1.0, 1024.0));
    std::vector<const HostEvent*> hits;
    for (const auto& e : g_events) if (e.seq > since && wanted(names, e.name)) hits.push_back(&e);
    Json list = Json::array();
    for (size_t i = hits.size() > limit ? hits.size() - limit : 0; i < hits.size(); ++i) list.push(eventJson(*hits[i]));
    return envelope("verified", "engine.events", "", Json::object().set("events", std::move(list)).set("headSeq", double(g_eventSeq)).set("omitted", double(hits.size() > limit ? hits.size() - limit : 0)));
}
Json opEventsWait(const Json& req, int connId, uint64_t connGen, std::string& err) {
    if (!g_eventSub) return envelope("unsupported", "engine.events", "", {}, {}, {}, "ViceHook's event bus is not here (0.12.0 or newer has it)");
    std::vector<std::string> names;
    if (!eventNames(req, names, err)) return {};
    const uint64_t since = req.has("since") ? uint64_t(std::max(0.0, req.num("since", 0))) : g_eventSeq;
    const double until = nowMs() + std::clamp(req.num("ms", 30000), 1.0, 3600000.0);
    AsyncOp a;
    a.op = "events.wait";
    a.provider = "engine.events";
    a.target = names.empty() ? "any" : names[0];
    a.connId = connId;
    a.connGen = connGen;
    a.step = [names, since, until](AsyncOp& self, double) {
        for (const auto& e : g_events)
            if (e.seq > since && wanted(names, e.name)) return finishOperation(self, envelope("verified", "engine.events", e.name, eventJson(e)));
        if (nowMs() < until) return false;
        return finishOperation(self, envelope("timed_out", "engine.events", "", Json::object().set("event", Json()).set("headSeq", double(g_eventSeq)), {}, {}, "no such event in that time"));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}

// ---- The phone -------------------------------------------------------------------------------
std::string labelText(uint32_t key) {
    char b[1024] = "";
    std::string ignore;
    if (auto f = VH(textLabelGet)) guard([&] { f(key, b, sizeof b); }, ignore);
    return b;
}
Json opPhone(const Json& req, int, uint64_t, std::string& err) {
    NEED(phoneThreads, "engine.phone")
    uint32_t thread = 0;
    if (keyOf(req.get("thread"), thread)) {
        std::vector<uint32_t> keys(2048);
        int n = -1;
        if (!guard([&] { n = VH(phoneMessages)(thread, keys.data(), int(keys.size())); }, err)) return {};
        if (n < 0) return envelope("failed", "engine.phone", hex32(thread), {}, {}, {}, "no such thread on the phone");
        Json list = Json::array();
        const int limit = int(std::clamp(req.num("limit", 40), 1.0, 2048.0));
        for (int i = std::max(0, std::min(n, 2048) - limit); i < std::min(n, 2048); ++i) {
            int st = -1;
            std::string ignore;
            guard([&] { st = VH(phoneMessageState)(keys[size_t(i)]); }, ignore);
            list.push(Json::object().set("key", hex32(keys[size_t(i)])).set("text", labelText(keys[size_t(i)])).set("read", st < 0 ? Json() : Json((st & 0xFF000) == 0x2000))
                          .set("reply", st < 0 ? Json() : Json((st & 0xFF0) == 0x20 ? "waiting" : (st & 0xFF0) == 0x40 ? "replied" : "none")));
        }
        return envelope("verified", "engine.phone", hex32(thread), Json::object().set("messages", std::move(list)).set("count", n));
    }
    VhPhoneThread th[128]{};
    VhPhoneContact co[128]{};
    int nt = -1, nc = -1;
    uint32_t app = 0;
    BOOL open = FALSE;
    std::string ignore;
    if (!guard([&] { nt = VH(phoneThreads)(th, 128); }, err)) return {};
    if (auto f = VH(phoneContacts)) guard([&] { nc = f(co, 128); }, ignore);
    if (auto f = VH(phoneFocusedApp)) guard([&] { app = f(); }, ignore);
    if (auto f = VH(phoneScreenOpen)) guard([&] { open = f(); }, ignore);
    if (nt < 0) return envelope("failed", "engine.phone", "phone", {}, {}, {}, "the phone's messages are not loaded yet");
    Json threads = Json::array(), contacts = Json::array();
    for (int i = 0; i < std::min(nt, 128); ++i)
        threads.push(Json::object().set("thread", hex32(th[i].thread)).set("messages", th[i].messages).set("unread", th[i].unread < 0 ? Json() : Json(th[i].unread)).set("newest", labelText(th[i].newest)));
    for (int i = 0; i < std::min(nc, 128); ++i) contacts.push(hex32(co[i].contact));
    return envelope("verified", "engine.phone", "phone",
                    Json::object().set("open", open != FALSE).set("app", app ? Json(hex32(app)) : Json()).set("threads", std::move(threads)).set("contacts", std::move(contacts)));
}

// ---- Sound files and the radio --------------------------------------------------------------
// A sound at a place or on a thing. How loud it is at the camera is worked out here, every frame, from the camera that is on
// the screen: ViceHook's own audioPlayAt does not follow a camera of a script, so in a film it hears from somewhere else.
struct Placed { int id; Ent who; Vec3 offset, pos; float range, volume; };
std::vector<Placed> g_placed;
std::map<int, std::pair<int, uint64_t>> g_sounds;  // sound -> the connection that asked for it, unless it was asked to stay
std::wstring wide(const std::string& s) {
    const int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0);
    std::wstring w(size_t(std::max(0, n)), L'\0');
    if (n > 0) MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), w.data(), n);
    return w;
}
bool entityPos(Ent e, Vec3& p) {
    uint64_t a[3] = {e.a, e.b, 0};
    return callVec3(b1794606036::nat::kGetEntityCoords, a, 3, &p);
}
// Full at the sound, in a straight line to nothing at its range. False when the camera cannot be read: it stays as it was.
bool loudnessHere(const Placed& s, float& out) {
    Vec3 eye{};
    if (!callVec3(b1794606036::nat::kGetFinalRenderedCamCoord, nullptr, 0, &eye)) return false;
    const float x = s.pos.x - eye.x, y = s.pos.y - eye.y, z = s.pos.z - eye.z;
    out = s.volume * std::max(0.0f, 1.0f - std::sqrt(x * x + y * y + z * z) / s.range);
    return std::isfinite(out);
}
void placedFrame(const Placed& s) {
    std::string ignore;
    float now = 0;
    if (loudnessHere(s, now)) guard([&] { VH(audioVolume)(s.id, now); }, ignore);
}
Placed* placedSound(int id) {
    for (Placed& s : g_placed) if (s.id == id) return &s;
    return nullptr;
}
void soundStop(int id) {
    std::string ignore;
    guard([&] { VH(audioStop)(id); }, ignore);
    g_sounds.erase(id);
    g_placed.erase(std::remove_if(g_placed.begin(), g_placed.end(), [&](const Placed& s) { return s.id == id; }), g_placed.end());
}
Json opSoundPlay(const Json& req, int connId, uint64_t connGen, std::string& err) {
    // ViceHook opens the sound output once, at the first question about it: without one in Windows it needs the game's own by
    // then, or no file can be played until the game is started again. Only where Windows was asked and has none is that sure:
    // when it could not be found out, ViceHook simply tries, and the answer says what is not known.
    static SoundOutput output;
    if (!simAdapter() && output.from != "windows" && output.from != "auteur") output = outputNow(true);
    if (output.from == "none") return envelope("unsupported", "engine.sound", "", {}, {}, {}, "no sound can be played: " + output.why);
    NEED(audioPlay, "engine.sound")
    const std::wstring path = wide(req.str("path"));
    if (path.empty() || GetFileAttributesW(path.c_str()) == INVALID_FILE_ATTRIBUTES) { err = "sound.play: no file at that path"; return {}; }
    const float volume = float(std::clamp(req.num("volume", 1), 0.0, 1.0)), range = float(std::clamp(req.num("range", 25), 0.5, 2000.0));
    const bool loop = req.boolean("loop", false);
    Ent who;
    Vec3 at{}, off{};
    const bool follow = req.has("entity"), placed = follow || req.has("at");
    if (follow && (!needEntity(req, who, err) || !entityPos(who, at))) return {};
    if (req.has("offset") && !parseReqVec3(req, "offset", off, err)) return {};
    if (!follow && placed && !parseReqVec3(req, "at", at, err)) return {};
    at.x += off.x; at.y += off.y; at.z += off.z;
    Placed spot{0, who, off, at, range, volume};
    float first = volume;
    if (placed && !loudnessHere(spot, first)) { err = "sound.play: the place of the camera could not be read, so how loud it is there is not known"; return {}; }
    int id = 0;
    char why[256] = "";
    if (!guard([&] {
            id = VH(audioPlay)(path.c_str(), first, loop);
            if (!id) VH(audioError)(why, sizeof why);
        }, err)) return {};
    if (!id) return envelope("failed", "engine.sound", "", {}, {}, {}, why[0] ? why : "the sound did not start");
    if (placed) { spot.id = id; g_placed.push_back(spot); }
    if (!req.boolean("stay", false)) g_sounds[id] = {connId, connGen};
    const double began = nowMs();
    AsyncOp a;
    a.op = "sound.play";
    a.provider = "engine.sound";
    a.target = "sound:" + std::to_string(id);
    a.connId = connId;
    a.connGen = connGen;
    a.step = [id, began, recorded = output.from == "auteur", unknown = output.from == "unknown" ? output.why : std::string()](AsyncOp& self, double) {
        uint64_t samples = 0;
        float vol = 0;
        int playing = 0;
        std::string ignore;
        guard([&] { VH(audioState)(id, &samples, &vol); playing = VH(audioPlaying)(id); }, ignore);
        Json v = Json::object().set("sound", id).set("volumeHere", round3(vol)).set("startedAfterMs", std::floor(nowMs() - began));
        if (recorded) v.set("output", "none on this PC: only a recording hears it");
        if (!unknown.empty()) v.set("output", "not known: " + unknown);
        if (samples > 0) return finishOperation(self, envelope("verified", "engine.sound", "sound:" + std::to_string(id), std::move(v), Json::object().set("method", "samples have been played")));
        if (playing == 1 && nowMs() - began < 4000) return false;
        return finishOperation(self, envelope("failed", "engine.sound", "sound:" + std::to_string(id), std::move(v), {}, {}, playing == 1 ? "it was started but no sound came out in 4 s: the sound device changed or was unplugged after the game started, and ViceHook keeps the old one until the game is restarted"
                                                                                                                                                  : "nothing was played: Windows could not decode the file, or it holds no sound"));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}
Json opSoundSet(const Json& req, int, uint64_t, std::string& err) {
    NEED(audioPlay, "engine.sound")
    const int id = int(req.num("sound", 0));
    int playing = -1;
    if (!guard([&] { playing = VH(audioPlaying)(id); }, err)) return {};
    if (playing < 0) return envelope("failed", "engine.sound", "", {}, {}, {}, "no such sound (stopped, or never started)");
    if (req.boolean("stop", false)) { soundStop(id); return envelope("verified", "engine.sound", "sound:" + std::to_string(id), Json::object().set("sound", id).set("playing", false)); }
    Placed* spot = placedSound(id);
    Vec3 at{};
    if (req.has("at")) {
        if (!parseReqVec3(req, "at", at, err)) return {};
        if (!spot) { err = "sound.set: at moves a sound that was started at a place or on a thing; this one plays everywhere"; return {}; }
        spot->pos = at;
    }
    if (finiteNum(req.get("volume"))) {
        const float volume = float(std::clamp(req.num("volume", 1), 0.0, 1.0));
        if (spot) spot->volume = volume;
        else if (!guard([&] { VH(audioVolume)(id, volume); }, err)) return {};
    }
    if (spot) placedFrame(*spot);
    uint64_t samples = 0;
    float vol = 0;
    if (!guard([&] { VH(audioState)(id, &samples, &vol); }, err)) return {};
    return envelope("verified", "engine.sound", "sound:" + std::to_string(id), Json::object().set("sound", id).set("playing", playing == 1).set("samples", double(samples)).set("volumeHere", round3(vol)));
}
Json opRadio(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(radioStationNow, "engine.sound")
    uint32_t now = 0, key = 0;
    if (!guard([&] { now = VH(radioStationNow)(); }, err)) return {};
    if (!req.has("station")) return envelope("verified", "engine.sound", "radio", Json::object().set("station", now ? Json(hex32(now)) : Json()));
    if (req.get("station")->isNull()) key = 0;
    else if (!keyOf(req.get("station"), key)) { err = "radio: station is a name or hash, null gives the car its own choice"; return {}; }
    BOOL ok = FALSE;
    if (!guard([&] { ok = VH(radioStationTune)(key); }, err)) return {};
    if (!ok) return envelope("failed", "engine.sound", "radio", Json::object().set("station", now ? Json(hex32(now)) : Json()), {}, {}, "the radio did not take it (the player must be in a vehicle with one)");
    const uint32_t before = now;
    return settleLater("radio.tune", "engine.sound", "radio", connId, connGen, 15, [key, before]() {
        uint32_t n = 0;
        std::string ignore;
        guard([&] { n = VH(radioStationNow)(); }, ignore);
        const bool same = !key || n == key;
        return envelope(same ? "verified" : "partial", "engine.sound", "radio", Json::object().set("station", n ? Json(hex32(n)) : Json()).set("before", before ? Json(hex32(before)) : Json()),
                        Json::object().set("method", "the selected station, 15 frames later"), {}, same ? "" : "another station is selected 15 frames later");
    });
}

// ---- Whole looks ----------------------------------------------------------------------------
Json opOutfit(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(outfitSave, "engine.outfit")
    const std::string what = req.str("do");
    uint32_t id = 0;
    if (what == "release") {
        if (!keyOf(req.get("outfit"), id)) { err = "outfit: which one"; return {}; }
        if (!guard([&] { VH(outfitRelease)(id); }, err)) return {};
        return envelope("dispatched", "engine.outfit", hex32(id), Json::object().set("released", hex32(id)));
    }
    Ent e;
    if (!needEntity(req, e, err, "ped")) return {};
    if (what == "save") {
        if (!guard([&] { id = VH(outfitSave)(vhEnt(e)); }, err)) return {};
        return envelope(id ? "verified" : "failed", "engine.outfit", ledgerIdOf(e), Json::object().set("outfit", id ? Json(hex32(id)) : Json()), {}, {}, id ? "" : "the game gave no outfit for this ped");
    }
    auto worn = [e]() {
        std::vector<uint32_t> items;
        VhWornPiece p[96]{};
        int n = -1;
        std::string ignore;
        if (auto f = VH(pedWorn)) guard([&] { n = f(vhEnt(e), p, 96); }, ignore);
        for (int i = 0; i < std::min(n, 96); ++i) items.push_back(p[i].item);
        std::sort(items.begin(), items.end());
        return items;
    };
    if (what == "worn") {
        NEED(pedWorn, "engine.outfit")
        VhWornPiece p[96]{};
        int n = -1;
        if (!guard([&] { n = VH(pedWorn)(vhEnt(e), p, 96); }, err)) return {};
        if (n < 0) return envelope("failed", "engine.outfit", ledgerIdOf(e), {}, {}, {}, "this ped has no look that can be read");
        Json list = Json::array();
        for (int i = 0; i < std::min(n, 96); ++i) list.push(Json::object().set("item", hex32(p[i].item)).set("category", hex32(p[i].category)));
        return envelope("verified", "engine.outfit", ledgerIdOf(e), Json::object().set("pieces", std::move(list)));
    }
    if (what == "apply") {
        NEED(outfitApply, "engine.outfit")
        if (!keyOf(req.get("outfit"), id)) { err = "outfit: which one"; return {}; }
        const auto before = std::make_shared<std::vector<uint32_t>>(worn());
        auto ok = std::make_shared<BOOL>(FALSE);
        return onWorker("outfit.apply", "engine.outfit", ledgerIdOf(e), connId, connGen, 12000, [e, id, ok] { *ok = VH(outfitApply)(vhEnt(e), id); ::scriptWait(200); },
                        [e, id, ok, before, worn] {
                            const auto now = worn();
                            return envelope(*ok ? "verified" : "failed", "engine.outfit", ledgerIdOf(e), Json::object().set("outfit", hex32(id)).set("pieces", double(now.size())).set("changed", now != *before),
                                            Json::object().set("method", "the game loaded it onto the ped; pieces listed after"), {}, *ok ? "" : "the game did not put it on (a body it does not fit, or an outfit already released)");
                        });
    }
    if (what == "remove") {
        NEED(pedWornRemove, "engine.outfit")
        uint32_t item = 0;
        if (!keyOf(req.get("item"), item)) { err = "outfit: item to take off"; return {}; }
        auto ok = std::make_shared<BOOL>(FALSE);
        return onWorker("outfit.remove", "engine.outfit", ledgerIdOf(e), connId, connGen, 5000, [e, item, ok] { *ok = VH(pedWornRemove)(vhEnt(e), item); },
                        [e, item, ok] { return envelope(*ok ? "verified" : "failed", "engine.outfit", ledgerIdOf(e), Json::object().set("item", hex32(item)), Json::object().set("method", "gone from the worn list"), {},
                                                        *ok ? "" : "the ped does not wear it, or the game kept it on"); });
    }
    err = "outfit: do is save, apply, worn, remove or release";
    return {};
}

// ---- Items ----------------------------------------------------------------------------------
Json opItem(const Json& req, int connId, uint64_t connGen, std::string& err) {
    NEED(itemCount, "engine.items")
    Ent e;
    uint32_t key = 0;
    if (!needEntity(req, e, err, "ped") || !keyOf(req.get("item"), key)) { if (err.empty()) err = "item: a name or hash"; return {}; }
    auto count = [e, key]() { int n = -1; std::string ignore; guard([&] { n = VH(itemCount)(vhEnt(e), key); }, ignore); return n; };
    const int before = count();
    if (!req.has("give")) return envelope(before < 0 ? "failed" : "verified", "engine.items", ledgerIdOf(e), Json::object().set("item", hex32(key)).set("count", before), {}, {}, before < 0 ? "the inventory could not be read" : "");
    NEED(giveItem, "engine.items")
    const int n = int(std::clamp(req.num("give", 1), 1.0, 65535.0));
    auto ok = std::make_shared<BOOL>(FALSE);
    return onWorker("item.give", "engine.items", ledgerIdOf(e), connId, connGen, 10000, [e, key, n, ok] { *ok = VH(giveItem)(vhEnt(e), key, n); },
                    [e, key, before, ok, count] { return envelope(*ok ? "verified" : "failed", "engine.items", ledgerIdOf(e), Json::object().set("item", hex32(key)).set("before", before).set("count", count()),
                                                                  Json::object().set("method", "the ped's own count"), {}, *ok ? "" : "the game turned it down (no such item, or the pockets are full)"); });
}

// ---- Limits a scene runs into ----------------------------------------------------------------
Json opLimits(const Json&, int, uint64_t, std::string& err) {
    NEED(poolCapacity, "engine.limits")
    static const char* const kKinds[] = {"peds", "vehicles", "objects"};
    Json v = Json::object();
    for (int k = 0; k < 3; ++k) {
        int used = 0, most = 0, mine = 0, limit = 0;
        BOOL pool = FALSE, own = FALSE;
        if (!guard([&] { pool = VH(poolCapacity)(k, &used, &most); if (auto f = VH(scriptSpawnCount)) own = f(k, &mine, &limit); }, err)) return {};
        v.set(kKinds[k], Json::object().set("inWorld", pool ? Json(used) : Json()).set("capacity", pool ? Json(most) : Json())
                             .set("ours", own ? Json(mine) : Json()).set("oursLimit", own && limit ? Json(limit) : Json()));
    }
    return envelope("verified", "engine.limits", "world", std::move(v), Json::object().set("method", "the pools' own counts and the script's mission entities"));
}

// ---- Pictures of one's own on the game's textures ---------------------------------------------
// The game reads a store texture in pieces, from the store file, when something that shows it streams in. ViceHook hands
// it these bytes for those reads instead: the pieces of one texture, as vicerpf's "texture encode" wrote them. They stay
// until they are taken away or the addon unloads, since the game may stream the texture in again at any time.
// Tequila's native engine has no such storage to hook: there the addon does the same itself (engine/store_swap.h).
struct TextureSwap { bool own = false; std::string store, key; std::vector<int> ids; double at = 0; };
std::vector<TextureSwap> g_textures;

int textureReads(const TextureSwap& t) {
    int n = 0;
    std::string ignore;
    for (int id : t.ids) if (t.own) n += storeSwapReads(id); else guard([&] { n += std::max(0, VH(textureSwapReads)(id)); }, ignore);
    return n;
}
void textureDrop(TextureSwap& t) {
    std::string ignore;
    for (int id : t.ids) if (t.own) storeSwapRemove(id); else guard([&] { VH(textureSwapRemove)(id); }, ignore);
    t.ids.clear();
}
Json textureJson(const TextureSwap& t) {
    return Json::object().set("store", t.store).set("key", t.key).set("pieces", int(t.ids.size())).set("reads", textureReads(t)).set("ageS", std::round((nowMs() - t.at) / 100) / 10);
}
Json opTextureSwap(const Json& req, int, uint64_t, std::string& err) {
    NEED(textureSwapAdd, "engine.textures")
    TextureSwap t;
    t.store = req.str("store");
    t.key = req.str("key");
    const std::string dir = req.str("dir");
    const Json* pieces = req.get("pieces");
    if (t.store.empty() || t.key.empty() || dir.empty() || !pieces || !pieces->isArr() || pieces->a.empty() || pieces->a.size() > 32) {
        err = "texture.swap: store, key, dir and pieces ([{ offset, stored, size }], 32 at most) as vicerpf's texture encode wrote them";
        return {};
    }
    if (g_textures.size() >= 256) { err = "texture.swap: 256 textures are swapped already; take some away (texture.unswap)"; return {}; }
    std::vector<std::vector<char>> bytes;
    for (const Json& p : pieces->a) {
        const uint64_t offset = uint64_t(p.num("offset", -1)), size = uint64_t(p.num("size", 0));
        if (size < 16 || size > (64u << 20) || p.num("stored", 0) < 1) { err = "texture.swap: a piece has no size"; return {}; }
        std::ifstream in(std::filesystem::u8path(dir) / (std::to_string(offset) + ".bin"), std::ios::binary);
        std::vector<char> b((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
        if (b.size() != size) { err = "texture.swap: " + std::to_string(offset) + ".bin in dir holds " + std::to_string(b.size()) + " bytes, not " + std::to_string(size); return {}; }
        bytes.push_back(std::move(b));
    }
    // The same texture again: the new picture takes the old one's place.
    for (size_t i = g_textures.size(); i-- > 0;) if (g_textures[i].store == t.store && g_textures[i].key == t.key) { textureDrop(g_textures[i]); g_textures.erase(g_textures.begin() + ptrdiff_t(i)); }
    t.own = imageHasMore() && !simAdapter();
    if (std::string why; t.own && !storeSwapReady(&why)) return envelope("failed", "engine.textures", t.key, {}, {}, {}, why);
    for (size_t i = 0; i < bytes.size(); ++i) {
        const Json& p = pieces->a[i];
        int id = 0;
        if (t.own) id = storeSwapAdd(uint64_t(p.num("offset", 0)), uint32_t(p.num("stored", 0)), std::move(bytes[i]));
        else if (!guard([&] { id = VH(textureSwapAdd)(t.store.c_str(), uint64_t(p.num("offset", 0)), uint32_t(p.num("stored", 0)), uint32_t(bytes[i].size()), bytes[i].data()); }, err)) { textureDrop(t); return {}; }
        if (!id) { textureDrop(t); return envelope("failed", "engine.textures", t.key, {}, {}, {}, t.own ? "a piece is empty or too large" : "ViceHook could not hook the game's storage (ViceHook.log says why; [textures] storage_hook=0 in ViceHook.ini turns it off)"); }
        t.ids.push_back(id);
    }
    t.at = nowMs();
    g_textures.push_back(t);
    return envelope("dispatched", "engine.textures", t.key, textureJson(t), {}, {"the picture shows from the next time the game streams this texture in"});
}
Json opTextureUnswap(const Json& req, int, uint64_t, std::string& err) {
    NEED(textureSwapRemove, "engine.textures")
    const std::string key = req.str("key");
    const bool all = req.boolean("all", false);
    if (key.empty() && !all) { err = "texture.unswap: key, or all: true"; return {}; }
    int n = 0;
    for (size_t i = g_textures.size(); i-- > 0;) if (all || g_textures[i].key == key) { textureDrop(g_textures[i]); g_textures.erase(g_textures.begin() + ptrdiff_t(i)); ++n; }
    return envelope("verified", "engine.textures", all ? "all" : key, Json::object().set("removed", n).set("left", int(g_textures.size())));
}
Json opTextureList(const Json&, int, uint64_t, std::string&) {
    NEED(textureSwapReads, "engine.textures")
    Json l = Json::array();
    for (const TextureSwap& t : g_textures) l.push(textureJson(t));
    return envelope("verified", "engine.textures", "all", Json::object().set("textures", std::move(l)), Json::object().set("method", "how often the game has read each"));
}

// ---- Script calls ---------------------------------------------------------------------------
Json opScriptAs(const Json& req, int, uint64_t, std::string& err) {
    NEED(scriptNativeAs, "engine.script")
    uint64_t native = 0;
    if (!parseCell(req.str("native"), native) || isNativeRefused(native)) { err = "script.as: native is an id (\"0x...\") that is not refused"; return {}; }
    const uint32_t thread = uint32_t(req.num("thread", 0));
    std::vector<uint64_t> cells;
    if (const Json* a = req.get("cells")) for (const Json& c : a->a) { uint64_t x = 0; if (!c.isStr() || !parseCell(c.s, x)) { err = "script.as: cells are \"0x...\" strings"; return {}; } cells.push_back(x); }
    if (cells.size() > 32) { err = "script.as: at most 32 cells"; return {}; }
    uint64_t ret[4]{};
    BOOL ok = FALSE;
    if (!guard([&] { ok = VH(scriptNativeAs)(thread, native, cells.data(), int(cells.size()), ret, 4); }, err)) return {};
    Json r = Json::array();
    for (uint64_t x : ret) r.push(hex(x));
    return envelope(ok ? "dispatched" : "failed", "engine.script", std::to_string(thread), Json::object().set("cells", std::move(r)), {}, {}, ok ? "" : "the thread is not running, the build has no such native, or it faulted");
}

}  // namespace

uint32_t outfitKeep(Ent ped) {
    uint32_t id = 0;
    std::string ignore;
    if (VH(outfitSave)) guard([&] { id = VH(outfitSave)(vhEnt(ped)); }, ignore);
    return id;
}
void outfitDrop(uint32_t outfit) {
    std::string ignore;
    if (outfit && VH(outfitRelease)) guard([&] { VH(outfitRelease)(outfit); }, ignore);
}
// Loading the plugins again ends every connection and this addon, not the time that was asked for: what is left of it waits in
// the environment of this process, as a changed story does (story.cpp). Meanwhile ViceHook holds for kSaveHoldMs by itself.
constexpr const char* kHoldsVar = "AUTEUR_SAVES_HELD";
static void holdsKeep() {
    std::string s = std::to_string(GetCurrentProcessId());
    for (const SaveHold& h : g_holds) s += " " + std::to_string(int64_t(h.until - nowMs())) + "/" + h.by;
    SetEnvironmentVariableA(kHoldsVar, s.c_str());
}
static void holdsBack() {
    static bool read = false;
    if (read) return;
    read = true;
    std::string s(8192, '\0');
    const DWORD n = GetEnvironmentVariableA(kHoldsVar, s.data(), DWORD(s.size()));
    SetEnvironmentVariableA(kHoldsVar, nullptr);
    if (!n || n >= s.size()) return;
    std::istringstream in(s.substr(0, n));
    unsigned long pid = 0;
    // A game started from a game inherits the variable: the number of the process says whose it is.
    if (!(in >> pid) || pid != GetCurrentProcessId()) return;
    for (std::string one; in >> one;) {
        const size_t cut = one.find('/');
        const double left = std::clamp(std::atof(one.c_str()), 0.0, 3600000.0);
        if (cut != std::string::npos && left > 0) g_holds.push_back({one.substr(cut + 1), -1, 0, nowMs() + left});
    }
    holdsLeft();
}
// ViceHook lets the saves go a while after the last word from here, in a pause too: so this is said in every frame.
static bool g_heldForStory = false;  // or for the phone: ViceHook was told to hold, and has to hear when that is over
bool savesHoldSay() {
    const bool phone = phoneUnsaved(), held = phone || storyUnsaved() || g_holdUntil > 0;
    std::string ignore;
    uint32_t bits = ~0u;
    if (!VH(holdGameSaves) || !guard([&] { bits = VH(holdGameSaves)(phone ? kHoldForGood : held ? kSaveHoldMs : 0); }, ignore) || bits == ~0u) return false;
    // The save ViceHook does not know of. Something on the phone needs all of them held; a hold asked for by time holds what it can.
    const bool all = autoSaveHold(held);
    if (autoSaveWaits()) bits |= 8;
    g_held = bits, g_heldForStory = phone || storyUnsaved();
    return all || !phone;
}
void renewSaveHold() {
    // Longer than any frame takes: with half a second, a teleport's long frame was enough for ViceHook to make the waiting
    // save before the next word from here (December 24). An ending is said outright, so nothing waits for this to run out.
    holdsBack();
    const bool changed = storyUnsaved(), timed = g_holdUntil > 0, phone = phoneUnsaved();
    holdsLeft();
    if (timed && !g_holdUntil) {
        g_holdEnded = {nowMs(), "the time that was asked for is up"};
        lateNotice(std::string("the hold on the game's saves has ended, the time that was asked for is up: ") +
                   (changed ? "they still wait, for the changed story" : phone ? "they still wait, for what is on the phone" : g_held ? "the game makes the save that waited now" : "the game saves as usual") + ". story.holdSaves(seconds) holds them again");
    }
    if (g_holdUntil || changed || phone || g_heldForStory || timed || autoSaveWaits()) savesHoldSay();
}
namespace {

// ---- Every frame, a client leaving, unloading ------------------------------------------------
double g_storyTellAt = 1e18;  // when the player is told that a changed story keeps the game from saving; not before a client left
void tick(double) {
    std::string ignore;
    if (!g_eventTried) {
        g_eventTried = true;
        if (auto f = VH(eventSubscribe)) guard([&] { g_eventSub = f(ksModule(), "*", onEvent, nullptr); }, ignore);
    }
    storyLockFrame();
    renewSaveHold();
    // With no agent left nobody else can say why the game writes no save.
    static double alone = 0;
    if (!g_holdUntil || clientsNow()) alone = nowMs();
    else if (nowMs() - alone >= 300000) {
        alone = 1e18;
        const std::string text = "The game does not autosave for another " + std::to_string(int(std::ceil((g_holdUntil - nowMs()) / 60000))) + " minutes: an agent asked for it. You can save in the pause menu.";
        guard([&] { VH(showNotification)(text.c_str()); }, ignore);
    }
    if (storyUnsaved() && nowMs() >= g_storyTellAt) {
        g_storyTellAt = nowMs() + 600000;
        guard([&] { VH(showNotification)("Auteur changed the story. The game does not autosave until you start it again. To keep the change, save in the pause menu."); }, ignore);
    }
    for (size_t i = g_placed.size(); i-- > 0;) {
        Placed& s = g_placed[i];
        Vec3 p{};
        int playing = 0;
        guard([&] { playing = VH(audioPlaying)(s.id); }, ignore);
        if (playing != 1) { g_placed.erase(g_placed.begin() + ptrdiff_t(i)); continue; }
        if (s.who.valid()) {
            if (entityPos(s.who, p)) s.pos = {p.x + s.offset.x, p.y + s.offset.y, p.z + s.offset.z};
            else s.who = {};  // the thing is gone: the rest of the sound stays where it was
        }
        placedFrame(s);
    }
}
void left(int connId, uint64_t connGen) {
    std::string ignore;
    if (storyUnsaved()) g_storyTellAt = 0;  // whoever changed the story may be gone: the player is told
    std::vector<int> stop;
    for (const auto& s : g_sounds) if (s.second.first == connId && s.second.second == connGen) stop.push_back(s.first);
    for (int id : stop) soundStop(id);
}
void unload() {
    std::string ignore;
    phonePutBack();
    // A changed story outlives the addon: what waits is forgotten, and ViceHook goes on holding for the rest of the session.
    // What is still on the phone does too, but the next addon can take it off: what waits is kept for that.
    if (storyUnsaved()) guard([&] { VH(dropHeldSaves)(0xFFFFFFFFu); VH(holdGameSaves)(0x7FFFFFFF); }, ignore), savesShut(false);
    else savesHoldSay();
    if (g_holdUntil) holdsKeep();
    if (g_eventSub) guard([&] { VH(eventUnsubscribe)(g_eventSub); }, ignore);
    std::vector<int> stop;
    for (const auto& s : g_sounds) stop.push_back(s.first);
    for (int id : stop) soundStop(id);
    for (TextureSwap& t : g_textures) textureDrop(t);
    g_textures.clear();
    g_holdUntil = 0;
    g_eventSub = 0;
    g_waiting.clear();
}

const OpModule kHost{"engine.host", hostAvailable, {
    {"host.features", opFeatures, "", "getHookFeature for each"},
    {"handling.get", opHandlingGet, "entity: vehicle", "read from the vehicle"},
    {"handling.set", opHandlingSet, "entity: vehicle; values: { mass, speedCap, turnCap, grip, upshift, brakeForce, handbrakeForce, brakeBias, tractionBias, lowSpeedTractionLoss, steeringLock, wheelMass, estimatedTopSpeed, gearRatios }", "each value read back"},
    {"handling.reset", opHandlingReset, "entity: vehicle, or all: true", "read again"},
    {"vehicle.wheels", opWheels, "entity: vehicle", "read from the wheels"},
    {"vehicle.pedal", opPedal, "entity: vehicle; gas: 0..1; brake: 0..1; ms", "the game took the input each frame; speed before and after", true},
    {"vehicle.sirenTraffic", opSiren, "entity: vehicle; on: bool", "none: dispatch only"},
    {"vehicle.plate", opPlate, "entity: vehicle; text?: 1-8 characters", "text read back"},
    {"field", opField, "name; entity?; value?", "read back in the same frame"},
    {"pose.bones", opBonesSet, "entity: ped; bones: [{ bone, rot: deg, move: m, scale }]", "none: measure the bone"},
    {"pose.clear", opBonesClear, "entity: ped; bone?: name or tag (without it every bone)", "none", false, judgeBonesClear},
    {"weapon.stats", opWeaponStats, "weapon; values?; reset?: true (with all: true and no weapon: every weapon)", "each value read back", false, judgeWeaponStats},
    {"frame.save", opFrame, "overlay?: bool", "the file is complete: value.path (the caller deletes it)", true},
    {"ammo", opAmmo, "entity: ped; weapon?; rounds?; total?", "both numbers read back"},
    {"hud.show", opHudShow, "kind: objective | hint | subtitle | tip | toast; text; title?; seconds", "objective read back; others: the game's id"},
    {"hud.clear", opHudClear, "kind; shown?: what hud.show gave as id", "none"},
    {"hud.ask", opHudAsk, "choices: 1-4 texts; ms; actions?: control names", "the game's prompt reports the press", true},
    {"hud.label", opLabel, "label; text?; reset?", "read back"},
    {"look.timecycle", opTimecycle, "modifier + strength, or var + value | reset, or clear", "the game took it on / read three frames later", true},
    {"look.view", opView, "view?: first | third | game", "the camera's mode 40 frames later", true},
    {"story.status", opStory, "running?: bool; nodes?: how many ids to list", "the story flow's controller"},
    {"story.flow", opFlow, "line: ViceHook's flow command", "its output"},
    {"money.add", opMoneyAdd, "amount; to: wallet | stash | checking", "total read before and after", true},
    {"saves.hold", opSavesHold, "ms?: how long (0 ends this client's own, none only reads); everyone?: with 0, every client's; keepStory?: with 0, a changed story may be saved", "the hold answered"},
    {"events.read", opEventsRead, "since?; names?; limit?", "the event bus"},
    {"events.wait", opEventsWait, "names?; ms; since?", "the event itself", true},
    {"phone.read", opPhone, "thread?; limit?", "the phone's own store"},
    {"sound.play", opSoundPlay, "path; volume; loop; at? | entity? + offset?; range: m; stay?", "samples have been played", true},
    {"sound.set", opSoundSet, "sound; volume?; at?; stop?", "state read"},
    {"radio", opRadio, "station?: name, hash or null", "selected station 15 frames later", true},
    {"outfit", opOutfit, "do: save | apply | worn | remove | release; entity; outfit?; item?", "the worn list", true},
    {"item", opItem, "entity: ped; item; give?: count", "the ped's own count", true},
    {"limits", opLimits, "", "the pools' own counts"},
    {"texture.swap", opTextureSwap, "store; key; dir; pieces: [{ offset, stored, size }]", "how often the game read it: texture.list"},
    {"texture.unswap", opTextureUnswap, "key, or all: true", "the list"},
    {"texture.list", opTextureList, "", "how often the game has read each"},
    {"script.as", opScriptAs, "thread; native; cells", "result cells"},
}, {tick, left, unload}};

}  // namespace
}  // namespace ks
