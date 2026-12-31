// Auteur - Ped Tasks, Scenarios, Attachments, Map Blips, and Safe Camera Director.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/settings.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <map>
#include <memory>

namespace ks {
namespace {

constexpr float kDegToRad = 0.017453292519943295f;
constexpr float kRadToDeg = 57.29577951308232f;

// What the game says about a ped and its scenario right now.
struct ScenarioRead {
    bool active = false;   // IS_PED_ACTIVE_IN_SCENARIO
    bool hasTask = false;  // PED_HAS_USE_SCENARIO_TASK
    int64_t type = 0;      // GET_SCENARIO_POINT_TYPE_PED_IS_USING
    bool readable = false; // at least one of the two state natives answered
    bool started() const { return active || hasTask; }
};

ScenarioRead readScenario(Ent ped) {
    ScenarioRead r;
    uint64_t a2[2] = {ped.a, ped.b};
    uint64_t a3[3] = {ped.a, ped.b, 0};
    const bool gotActive = callBool(b1794606036::nat::kIsPedActiveInScenario, a3, 3, &r.active);
    const bool gotTask = callBool(b1794606036::nat::kPedHasUseScenarioTask, a2, 2, &r.hasTask);
    callInt(b1794606036::nat::kGetScenarioPointTypePedIsUsing, a2, 2, &r.type);
    r.readable = gotActive || gotTask;
    return r;
}

// Tracked blips created by Auteur
std::map<int, Ent> g_blips;
std::map<int, std::string> g_blipClient;  // who made it, for blip.remove { client }
// Tracked attachments (child -> parent)
std::map<Ent, Ent> g_attachments;

// Camera Director state (exclusive ownership via lease "camera:active")
struct CamState {
    bool active = false;
    int camId = -1;
    int connId = -1;
    uint64_t connGen = 0;
    Vec3 pos{};
    Vec3 target{};
    float fov = 50.0f;
    bool focusVerified = false;
};
CamState g_cam;

uint32_t parseHash(const Json& v) {
    if (v.isNum()) return uint32_t(v.n);
    if (v.isStr()) {
        if (v.s.size() > 2 && v.s[0] == '0' && (v.s[1] == 'x' || v.s[1] == 'X')) {
            uint64_t x = 0;
            if (parseCell(v.s, x)) return uint32_t(x);
        }
        return joaat(v.s.c_str());
    }
    return 0;
}

void destroyActiveCam() {
    if (!g_cam.active) return;
    if (const SimAdapterV1* sim = simAdapter(); sim && sim->cam_release) {
        sim->cam_release(g_cam.camId);
    } else if (g_cam.camId >= 0) {
        if (hasNative(b1794606036::nat::kSetCamActive)) {
            uint64_t a[2] = {uint64_t(g_cam.camId), 0};
            callVoid(b1794606036::nat::kSetCamActive, a, 2);
        }
        if (hasNative(b1794606036::nat::kDestroyCam)) {
            uint64_t a[2] = {uint64_t(g_cam.camId), 0};
            callVoid(b1794606036::nat::kDestroyCam, a, 2);
        }
        if (hasNative(b1794606036::nat::kRenderScriptCams)) {
            uint64_t a[6] = {0, 0, 0, 1, 0, 0};
            callVoid(b1794606036::nat::kRenderScriptCams, a, 6);
        }
    }
    leaseRelease("camera:active");
    g_cam = CamState{};
}

}  // namespace

// ---- Ped Tasks & Scenarios ------------------------------------------------------------------
// The task operations below send natives and then, with readback: true (the language always asks), read back what they
// promised one frame or more later: verified only when every promise was read back, partial when some were, dispatched
// when none could be. A promise this build has no getter for is named as unreadable, never assumed. Without readback
// the answer is dispatched with what was sent (group.apply calls them that way, member by member, in one frame).
namespace {
constexpr uint64_t kNatIsEntityFrozen = 0xA848BFF0F7C2B682ull;              // _IS_ENTITY_FROZEN
constexpr uint64_t kNatGetBlockingOfNonTempEvents = 0x0FCD5772D974C514ull;  // _GET_BLOCKING_OF_NON_TEMPORARY_EVENTS
constexpr uint64_t kNatIsPedStill = 0x1070FE7F53D6DAC1ull;                  // IS_PED_STILL
constexpr uint64_t kNatGetEntitySpeed = 0x5ACC207E04945AEFull;              // GET_ENTITY_SPEED
constexpr uint64_t kNatGetPedCombatMovement = 0x03514C0A2156DBEDull;        // GET_PED_COMBAT_MOVEMENT
constexpr uint64_t kNatGetPedCombatRange = 0x2471D05F0626080Dull;           // GET_PED_COMBAT_RANGE
constexpr uint64_t kNatGetPedCombatAttribute = 0x91D61B1C33D4DFA6ull;       // _GET_PED_COMBAT_ATTRIBUTE
constexpr uint64_t kNatGetBlipFromEntity = 0x4292902F92D3BE57ull;           // GET_BLIP_FROM_ENTITY

// One promise of an operation and how to read it: 1 confirmed, 0 not (yet), -1 can't be read in this build.
struct Promise {
    std::string what;
    std::function<int()> read;
    std::string unreadable;  // why it can't be read, when read() answers -1
    int last = 0;
};

bool readPedBool(uint64_t id, Ent e, bool* out) {
    if (!hasNative(id)) return false;
    uint64_t a[2] = {e.a, e.b};
    return callBool(id, a, 2, out);
}

Promise promiseBool(const std::string& what, uint64_t id, const char* name, Ent e, bool want) {
    Promise p;
    p.what = what;
    p.unreadable = std::string(name) + " is not in this build or faulted";
    p.read = [id, e, want]() -> int {
        bool v = false;
        if (!readPedBool(id, e, &v)) return -1;
        return v == want ? 1 : 0;
    };
    return p;
}

// A setting no native says back, read from the ped's own records (engine/settings.cpp).
Promise promiseSetting(const std::string& what, const char* native, Ent ped, std::function<int(const PedSettings&)> read) {
    Promise p;
    p.what = what;
    p.unreadable = std::string("what ") + native + " writes could not be read here (settings.read says why)";
    p.read = [ped, read]() -> int { PedSettings s; return readPedSettings(ped, s) ? read(s) : -1; };
    return p;
}
Promise promiseKeepTask(const std::string& what, Ent ped, bool want) {
    return promiseSetting(what, "SET_PED_KEEP_TASK", ped, [want](const PedSettings& s) { return !s.flags ? -1 : s.keepTask == want ? 1 : 0; });
}
// Falls: from a script, from the player running into them, and for the reasons ped.hold blocks (flags 1 and 16).
Promise promiseRagdoll(const std::string& what, Ent ped, bool may) {
    return promiseSetting(what, "SET_PED_CAN_RAGDOLL", ped, [may](const PedSettings& s) {
        if (!s.flags || !s.ragdoll) return -1;
        return s.canRagdoll == may && s.ragdollFromPlayer == may && (s.blocking & 17u) == (may ? 0u : 17u) ? 1 : 0;
    });
}

float pedSpeedMs(Ent e) {
    float v = 0;
    uint64_t a[2] = {e.a, e.b};
    if (!hasNative(kNatGetEntitySpeed) || !callFloat(kNatGetEntitySpeed, a, 2, &v)) return -1;
    return v;
}

Json sentList(std::initializer_list<const char*> names) {
    Json arr = Json::array();
    for (const char* n : names) arr.push(n);
    return arr;
}

// The answer from the promises as last read.
Json readbackEnvelope(const std::string& target, Json value, const std::vector<Promise>& ps, double waitedMs, int frames,
                      std::vector<std::string> warnings) {
    Json confirmed = Json::array(), unconfirmed = Json::array(), observed = Json::object();
    int ok = 0;
    for (const Promise& p : ps) {
        if (p.last == 1) {
            ++ok;
            confirmed.push(p.what);
        } else {
            const std::string why = p.last < 0 ? p.unreadable : "not observed within " + std::to_string(int(waitedMs)) + " ms";
            unconfirmed.push(Json::object().set("what", p.what).set("why", why));
            warnings.push_back(p.what + " unconfirmed: " + why);
        }
        if (p.last >= 0) observed.set(p.what.c_str(), p.last == 1);
    }
    const char* state = ok == int(ps.size()) ? "verified" : ok > 0 ? "partial" : "dispatched";
    value.set("observed", std::move(observed));
    return envelope(state, "engine.tasks", target, std::move(value),
                    Json::object()
                        .set("method", "readback")
                        .set("confirmed", std::move(confirmed))
                        .set("unconfirmed", std::move(unconfirmed))
                        .set("frames", frames)
                        .set("waitedMs", std::floor(waitedMs)),
                    std::move(warnings));
}

// Reads the promises from the next frame on, until every readable one holds or waitMs has passed.
Json startReadback(const char* op, Ent ped, const std::string& target, std::vector<Promise> promises, Json value,
                   double waitMs, std::vector<std::string> warnings, bool async) {
    struct Watch {
        Ent ped;
        std::string target;
        std::vector<Promise> ps;
        Json value;
        std::vector<std::string> warnings;
        double startMs = 0, waitMs = 0;
        int frames = 0;
    };
    auto w = std::make_shared<Watch>();
    w->ped = ped;
    w->target = target;
    w->ps = std::move(promises);
    w->value = std::move(value);
    w->warnings = std::move(warnings);
    w->startMs = nowMs();
    w->waitMs = waitMs;
    AsyncOp aop;
    aop.op = op;
    aop.provider = "engine.tasks";
    aop.target = target;
    aop.step = [w](AsyncOp& self, double) -> bool {
        // The first step may fall in the frame that sent the natives: nothing is read before the next one.
        if (++w->frames < 2) return false;
        if (!entityExists(w->ped)) return finishOperation(self, envelope("failed", "engine.tasks", w->target, {}, {}, {}, "the ped disappeared before its readback"));
        bool pending = false;
        for (Promise& p : w->ps) {
            if (p.last == 1) continue;
            p.last = p.read();
            if (p.last == 0) pending = true;
        }
        const double waited = nowMs() - w->startMs;
        if (pending && waited < w->waitMs) return false;
        return finishOperation(self, readbackEnvelope(w->target, w->value, w->ps, waited, w->frames - 1, w->warnings));
    };
    const std::string opId = operationStart(std::move(aop));
    if (async) return envelope("dispatched", "engine.tasks", target, Json::object().set("operationId", opId));
    return Json::object().set("_asyncOpId", opId);
}

Json sentOnly(const std::string& target, Json value, Json sent, std::vector<std::string> warnings = {}) {
    value.set("sent", std::move(sent));
    return envelope("dispatched", "engine.tasks", target, std::move(value),
                    Json::object().set("method", "none: sent only (readback: true reads it back one frame or more later)"), std::move(warnings));
}

// It ends as soon as everything reads as asked. On a busy computer a frame can take 100 ms, and somebody who walks needs some to stop.
double readbackWait(const Json& req, double def, double cap) { return std::max(0.0, std::min(cap, req.num("waitMs", def))); }

}  // namespace

Json opPedHold(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = ledgerIdOf(ped);
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", target, {}, {}, {}, "ped does not exist");
    const bool freeze = req.boolean("freeze", true);
    const bool resist = req.boolean("resistKnockdown", true);
    uint64_t b1[3] = {ped.a, ped.b, 1};
    callVoid(b1794606036::nat::kSetBlockingOfNonTempEvents, b1, 3);
    callVoid(b1794606036::nat::kSetPedKeepTask, b1, 3);
    if (resist) {
        uint64_t b0[3] = {ped.a, ped.b, 0};
        callVoid(b1794606036::nat::kSetPedCanRagdoll, b0, 3);
        callVoid(b1794606036::nat::kSetPedCanRagdollFromPlayerImpact, b0, 3);
        uint64_t rf[3] = {ped.a, ped.b, 1 | 16};
        callVoid(b1794606036::nat::kSetRagdollBlockingFlags, rf, 3);
    }
    uint64_t st[3] = {ped.a, ped.b, uint64_t(int64_t(-1))};
    callVoid(b1794606036::nat::kTaskStandStill, st, 3);
    if (freeze) callVoid(b1794606036::nat::kFreezeEntityPosition, b1, 3);
    Json value = Json::object().set("asked", Json::object().set("freeze", freeze).set("resistKnockdown", resist));
    if (!req.boolean("readback", false))
        return sentOnly(target, std::move(value), sentList({"SET_BLOCKING_OF_NON_TEMPORARY_EVENTS", "SET_PED_KEEP_TASK", "TASK_STAND_STILL"}));
    std::vector<Promise> ps;
    ps.push_back(promiseBool("eventsBlocked", kNatGetBlockingOfNonTempEvents, "_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS", ped, true));
    if (freeze) ps.push_back(promiseBool("frozen", kNatIsEntityFrozen, "_IS_ENTITY_FROZEN", ped, true));
    ps.push_back(promiseBool("still", kNatIsPedStill, "IS_PED_STILL", ped, true));
    ps.push_back(promiseKeepTask("keepTask", ped, true));
    if (resist) ps.push_back(promiseRagdoll("resistKnockdown", ped, false));
    return startReadback("ped.hold", ped, target, std::move(ps), std::move(value), readbackWait(req, 1500, 3000), {}, req.boolean("async", false));
}

Json opPedRelease(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = ledgerIdOf(ped);
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", target, {}, {}, {}, "ped does not exist");
    uint64_t b0[3] = {ped.a, ped.b, 0};
    uint64_t b1[3] = {ped.a, ped.b, 1};
    callVoid(b1794606036::nat::kFreezeEntityPosition, b0, 3);
    callVoid(b1794606036::nat::kSetBlockingOfNonTempEvents, b0, 3);
    callVoid(b1794606036::nat::kSetPedKeepTask, b0, 3);
    // Everything ped.hold's resistKnockdown forbade: without the last two they never fell from a push or a car again.
    callVoid(b1794606036::nat::kSetPedCanRagdoll, b1, 3);
    callVoid(b1794606036::nat::kSetPedCanRagdollFromPlayerImpact, b1, 3);
    uint64_t rf[3] = {ped.a, ped.b, 1 | 16};
    callVoid(b1794606036::nat::kClearRagdollBlockingFlags, rf, 3);
    uint64_t clr[4] = {ped.a, ped.b, 0, 0};
    callVoid(b1794606036::nat::kClearPedTasks, clr, 4);
    Json value = Json::object().set("held", false);
    if (!req.boolean("readback", false))
        return sentOnly(target, std::move(value), sentList({"FREEZE_ENTITY_POSITION", "SET_BLOCKING_OF_NON_TEMPORARY_EVENTS", "SET_PED_KEEP_TASK", "SET_PED_CAN_RAGDOLL", "SET_PED_CAN_RAGDOLL_FROM_PLAYER_IMPACT", "CLEAR_RAGDOLL_BLOCKING_FLAGS", "CLEAR_PED_TASKS"}));
    std::vector<Promise> ps;
    ps.push_back(promiseBool("unfrozen", kNatIsEntityFrozen, "_IS_ENTITY_FROZEN", ped, false));
    ps.push_back(promiseBool("eventsUnblocked", kNatGetBlockingOfNonTempEvents, "_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS", ped, false));
    ps.push_back(promiseKeepTask("keepTaskOff", ped, false));
    ps.push_back(promiseRagdoll("canRagdoll", ped, true));
    return startReadback("ped.release", ped, target, std::move(ps), std::move(value), readbackWait(req, 1500, 3000), {}, req.boolean("async", false));
}

Json opPedFace(const Json& req, std::string& err) {
    return opEntityFace(req, err);
}

// ped.scenario { ped, scenario, pos?, heading?, enter?, freeze?, waitMs? }: starts a scenario and watches it start.
// A scenario takes a frame or more to become the ped's task, and a frozen ped never starts one, so the ped is released
// first and frozen again (freeze: true) only once the scenario runs. In the game, a scenario that isn't running in the
// same call is watched for up to waitMs (default 600, at most 3000; 0: don't watch).
Json opPedScenario(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    const Json* sv = req.get("scenario");
    if (!sv) sv = req.get("hash");
    if (!sv) { err = "ped.scenario: \"scenario\" (hash or name) required"; return {}; }
    const uint32_t hash = parseHash(*sv);
    if (!hash) { err = "ped.scenario: invalid scenario hash"; return {}; }

    const bool atPosition = req.boolean("atPosition", req.has("heading") || req.has("pos"));
    const bool playEnter = req.boolean("enter", false);
    const bool keepFrozen = req.boolean("freeze", false);
    const double waitMs = std::max(0.0, std::min(3000.0, req.num("waitMs", 600.0)));
    Vec3 askedPos{};
    if (req.has("pos") && !parseReqVec3(req, "pos", askedPos, err)) return {};

    // Unfreeze & clear existing tasks so the scenario actually starts cleanly.
    uint64_t unfr[3] = {ped.a, ped.b, 0};
    callVoid(b1794606036::nat::kFreezeEntityPosition, unfr, 3);
    uint64_t clr[4] = {ped.a, ped.b, 1, 0};
    callVoid(b1794606036::nat::kClearPedTasks, clr, 4);

    Vec3 pos{};
    uint64_t a3[3] = {ped.a, ped.b, 0};
    callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &pos);
    if (req.has("pos")) pos = askedPos;

    float hRad = 0;
    uint64_t a2[2] = {ped.a, ped.b};
    callFloat(b1794606036::nat::kGetEntityHeading, a2, 2, &hRad);
    if (req.has("heading")) hRad = float(req.num("heading", 0)) * kDegToRad;

    bool sent = false;
    const char* via = "";
    if (atPosition && hasNative(b1794606036::nat::kTaskStartScenarioAtPosition)) {
        uint64_t c0 = 0, c1 = 0;
        packVec3(pos, c0, c1);
        uint64_t args[12] = {
            ped.a, ped.b, uint64_t(hash), c0, c1, fCell(hRad),
            uint64_t(int64_t(-1)), 0, 1, 0, fCell(-1.0f), 0
        };
        sent = callVoid(b1794606036::nat::kTaskStartScenarioAtPosition, args, 12);
        via = "TASK_START_SCENARIO_AT_POSITION";
    } else if (hasNative(b1794606036::nat::kTaskStartScenarioInPlaceHash)) {
        uint64_t args[8] = {
            ped.a, ped.b, uint64_t(hash), uint64_t(int64_t(-1)),
            playEnter ? 1ull : 0ull, 0, fCell(-1.0f), 0
        };
        sent = callVoid(b1794606036::nat::kTaskStartScenarioInPlaceHash, args, 8);
        via = "TASK_START_SCENARIO_IN_PLACE_HASH";
    } else {
        return envelope("unsupported", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "scenario task natives absent in this build");
    }

    const std::string target = ledgerIdOf(ped);
    const float headingDeg = std::fmod(hRad * kRadToDeg + 360.0f, 360.0f);
    // One answer for every way this ends: what was asked, what the game says now, and how long it was watched.
    auto answer = [target, hash, headingDeg, via](const char* state, const ScenarioRead& r, double waited, bool frozen,
                                                             std::vector<std::string> warnings, const std::string& reason) {
        return envelope(state, "engine.tasks", target,
                        Json::object()
                            .set("scenario", hex32(hash))
                            .set("active", r.active)
                            .set("hasTask", r.hasTask)
                            .set("activeType", hex32(uint32_t(r.type)))
                            .set("headingDeg", headingDeg)
                            .set("frozen", frozen)
                            .set("waitedMs", std::floor(waited)),
                        Json::object().set("method", "IS_PED_ACTIVE_IN_SCENARIO+PED_HAS_USE_SCENARIO_TASK").set("task", via).set("observed", r.started()),
                        std::move(warnings), reason);
    };
    auto freezeNow = [](Ent e) {
        uint64_t fr[3] = {e.a, e.b, 1};
        callVoid(b1794606036::nat::kFreezeEntityPosition, fr, 3);
    };

    if (!sent) return answer("failed", readScenario(ped), 0, false, {}, std::string(via) + " faulted inside the game");

    // Readback in the same call (honest: active/task flags).
    const ScenarioRead first = readScenario(ped);
    if (first.started()) {
        if (keepFrozen) freezeNow(ped);
        return answer("verified", first, 0, keepFrozen, {}, "");
    }
    // The simulator starts a scenario in the call that asks for it, so there is nothing to wait for there.
    if (simAdapter() || waitMs <= 0) {
        std::vector<std::string> warnings{"scenario task sent; the game does not report it running yet (ped.scenarioState reads it again)"};
        if (keepFrozen) warnings.push_back("not frozen: a frozen ped never starts its scenario; freeze it once ped.scenarioState reports it active");
        return answer("dispatched", first, 0, false, std::move(warnings), "");
    }

    struct Watch {
        Ent ped;
        double startMs = 0;
        double waitMs = 0;
    };
    auto st = std::make_shared<Watch>();
    st->ped = ped;
    st->startMs = nowMs();
    st->waitMs = waitMs;

    AsyncOp aop;
    aop.op = "ped.scenario";
    aop.provider = "engine.tasks";
    aop.target = target;
    aop.step = [st, answer, freezeNow, keepFrozen](AsyncOp& self, double) -> bool {
        const double waited = nowMs() - st->startMs;
        auto done = [&self](Json env) { return finishOperation(self, std::move(env)); };
        if (!entityExists(st->ped)) return done(answer("failed", ScenarioRead{}, waited, false, {}, "ped disappeared before its scenario started"));
        const ScenarioRead r = readScenario(st->ped);
        if (r.started()) {
            if (keepFrozen) freezeNow(st->ped);
            return done(answer("verified", r, waited, keepFrozen, {}, ""));
        }
        if (waited < st->waitMs) return false;
        if (!r.readable) return done(answer("failed", r, waited, false, {}, "the scenario state natives faulted, so the scenario can't be confirmed"));
        std::vector<std::string> warnings{"scenario task sent, but the game did not report it running within " + std::to_string(int(st->waitMs)) +
                                          " ms (unknown scenario for this build, or one this ped can't use here)"};
        if (keepFrozen) warnings.push_back("not frozen: the scenario never started");
        return done(answer("dispatched", r, waited, false, std::move(warnings), ""));
    };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.tasks", target, Json::object().set("operationId", opId).set("scenario", hex32(hash)));
    }
    return Json::object().set("_asyncOpId", opId);
}

Json opPedScenarioState(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    const ScenarioRead r = readScenario(ped);
    return envelope("verified", "engine.tasks", ledgerIdOf(ped),
                    Json::object().set("active", r.active).set("hasTask", r.hasTask).set("type", hex32(uint32_t(r.type))),
                    Json::object().set("method", "scenario-state-readback"));
}

Json opPedStop(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    const bool immediate = req.boolean("immediate", true);
    uint64_t clr[4] = {ped.a, ped.b, 1, 1};
    callVoid(immediate ? b1794606036::nat::kClearPedTasksImmediately : b1794606036::nat::kClearPedTasks, clr, 4);
    const std::string target = ledgerIdOf(ped);
    Json value = Json::object().set("immediate", immediate);
    if (!req.boolean("readback", false))
        return sentOnly(target, std::move(value), sentList({immediate ? "CLEAR_PED_TASKS_IMMEDIATELY" : "CLEAR_PED_TASKS"}));
    // Stopped: the game says the ped is still, or it moves slower than 0.3 m/s. Clearing tasks does not end a fall or
    // a vehicle's coasting, so this is watched for a while.
    Promise still;
    still.what = "still";
    still.unreadable = "neither IS_PED_STILL nor GET_ENTITY_SPEED answered";
    still.read = [ped]() -> int {
        bool v = false;
        const bool got = readPedBool(kNatIsPedStill, ped, &v);
        const float sp = pedSpeedMs(ped);
        if (got && v && sp <= 1.0f) return 1;  // of a driver the game says it too while the car rolls on
        if (sp >= 0) return sp < 0.3f ? 1 : 0;
        return got ? 0 : -1;
    };
    std::vector<Promise> ps{still};
    return startReadback("ped.stop", ped, target, std::move(ps), std::move(value), readbackWait(req, 1000, 5000), {}, req.boolean("async", false));
}

Json opPedDrive(const Json& req, std::string& err) {
    Ent ped{}, veh{};
    if (!parseReqEnt(req, "ped", ped, err) || !parseReqEnt(req, "vehicle", veh, err)) return {};
    if (!entityExists(ped) || !entityExists(veh)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped or vehicle does not exist");
    const float speedMs = float(std::max(1.0, req.num("speedKmh", 90.0)) / 3.6);
    const uint32_t style = uint32_t(req.num("styleFlags", 786603.0));
    uint64_t seatArgs[5] = {ped.a, ped.b, veh.a, veh.b, uint64_t(int64_t(-1))};
    callVoid(b1794606036::nat::kSetPedIntoVehicle, seatArgs, 5);
    if (req.has("to")) {
        Vec3 to{};
        if (!parseReqVec3(req, "to", to, err)) return {};
        uint64_t c0 = 0, c1 = 0; packVec3(to, c0, c1);
        uint64_t args[12] = {ped.a, ped.b, veh.a, veh.b, c0, c1, fCell(speedMs), 0, 0, uint64_t(style), fCell(15.0f), fCell(-1.0f)};
        callVoid(b1794606036::nat::kTaskVehicleDriveToCoord, args, 12);
    } else {
        uint64_t args[7] = {ped.a, ped.b, veh.a, veh.b, fCell(speedMs), uint64_t(style), 0};
        callVoid(b1794606036::nat::kTaskVehicleDriveWander, args, 7);
    }
    const std::string target = ledgerIdOf(ped);
    Json value = Json::object().set("speedKmh", speedMs * 3.6).set("to", req.has("to") ? "coord" : "wander");
    if (!req.boolean("readback", false))
        return sentOnly(target, std::move(value), sentList({"SET_PED_INTO_VEHICLE", req.has("to") ? "TASK_VEHICLE_DRIVE_TO_COORD" : "TASK_VEHICLE_DRIVE_WANDER"}));
    // The drive task has no status this file can read by name, so it is read from its effect: the vehicle moves.
    std::vector<Promise> ps;
    ps.push_back(Promise{"seated", [ped, veh]() -> int {
                             uint64_t sa[3] = {veh.a, veh.b, uint64_t(int64_t(-1))};
                             Ent drv{};
                             if (!callEnt(b1794606036::nat::kGetPedInVehicleSeat, sa, 3, &drv)) return -1;
                             return drv == ped ? 1 : 0;
                         }, "GET_PED_IN_VEHICLE_SEAT faulted"});
    ps.push_back(Promise{"moving", [veh]() -> int {
                             const float sp = pedSpeedMs(veh);
                             return sp < 0 ? -1 : (sp > 1.0f ? 1 : 0);
                         }, "GET_ENTITY_SPEED faulted"});
    return startReadback("ped.drive", ped, target, std::move(ps), std::move(value), readbackWait(req, 2500, 8000),
                         {"the drive task itself is inferred from the vehicle moving: this build has no readable drive-task status"}, req.boolean("async", false));
}

Json opPedFly(const Json& req, std::string& err) {
    Ent ped{}, plane{};
    if (!parseReqEnt(req, "ped", ped, err) || !parseReqEnt(req, "vehicle", plane, err)) return {};
    if (!entityExists(ped) || !entityExists(plane)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped or plane does not exist");
    if (!hasNative(b1794606036::nat::kTaskPlaneMission)) {
        return envelope("unsupported", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "TASK_PLANE_MISSION absent in this build");
    }
    const float altitude = float(std::max(100.0, req.num("altitude", 800.0)));
    const float speedMs = float(std::max(30.0, req.num("speedKmh", 260.0)) / 3.6);
    const bool liftIfGrounded = req.boolean("liftIfGrounded", false);  // explicit opt-in per M3!
    const int missionType = req.str("mode", "circle") == "goto" ? 4 : 9;
    Vec3 askedTo{};
    if (req.has("to") && !parseReqVec3(req, "to", askedTo, err)) return {};

    Vec3 pPos{};
    uint64_t pa3[3] = {plane.a, plane.b, 0};
    callVec3(b1794606036::nat::kGetEntityCoords, pa3, 3, &pPos);
    float hag = 0;
    callFloat(b1794606036::nat::kGetEntityHeightAboveGround, pa3, 3, &hag);
    std::vector<std::string> warnings;
    if (hag < 50.0f) {
        if (liftIfGrounded) {
            uint64_t c0 = 0, c1 = 0;
            packVec3(Vec3{pPos.x, pPos.y, pPos.z + altitude}, c0, c1);
            uint64_t tp[8] = {plane.a, plane.b, c0, c1, 0, 0, 0, fCell(-1.0f)};
            callVoid(b1794606036::nat::kSetEntityCoordsNoOffset, tp, 8);
            pPos.z += altitude;
        } else {
            warnings.push_back("plane is on or near ground (" + std::to_string(int(hag)) + " m); pass liftIfGrounded: true to reposition airborne before handoff");
        }
    }

    uint64_t seatArgs[5] = {ped.a, ped.b, plane.a, plane.b, uint64_t(int64_t(-1))};
    callVoid(b1794606036::nat::kSetPedIntoVehicle, seatArgs, 5);

    Vec3 target = pPos;
    target.z = std::max(target.z, altitude);
    if (req.has("to")) target = askedTo;
    uint64_t tc0 = 0, tc1 = 0, z0 = 0, z1 = 0;
    packVec3(target, tc0, tc1);
    packVec3(Vec3{0, 0, 0}, z0, z1);
    uint64_t args[19] = {
        ped.a, ped.b, plane.a, plane.b,
        0, 0, 0, 0,
        tc0, tc1,
        uint64_t(missionType), fCell(speedMs), fCell(150.0f), fCell(-1.0f),
        uint64_t(int(altitude)), z0, z1, z0, z1
    };
    callVoid(b1794606036::nat::kTaskPlaneMission, args, 19);
    const std::string who = ledgerIdOf(ped);
    Json value = Json::object().set("mode", req.str("mode", "circle")).set("altitude", altitude).set("speedKmh", speedMs * 3.6).set("lifted", liftIfGrounded && hag < 50.0f);
    if (!req.boolean("readback", false))
        return sentOnly(who, std::move(value), sentList({"SET_PED_INTO_VEHICLE", "TASK_PLANE_MISSION"}), std::move(warnings));
    // Like the drive: the plane mission's status isn't readable here, so its effect is: the pilot sits in the seat,
    // and the plane is in the air (above 30 m) at flying speed (above 20 m/s).
    std::vector<Promise> ps;
    ps.push_back(Promise{"seated", [ped, plane]() -> int {
                             uint64_t sa[3] = {plane.a, plane.b, uint64_t(int64_t(-1))};
                             Ent drv{};
                             if (!callEnt(b1794606036::nat::kGetPedInVehicleSeat, sa, 3, &drv)) return -1;
                             return drv == ped ? 1 : 0;
                         }, "GET_PED_IN_VEHICLE_SEAT faulted"});
    ps.push_back(Promise{"airborne", [plane]() -> int {
                             float h = 0;
                             uint64_t a3[3] = {plane.a, plane.b, 0};
                             if (!callFloat(b1794606036::nat::kGetEntityHeightAboveGround, a3, 3, &h)) return -1;
                             return h > 30.0f ? 1 : 0;
                         }, "GET_ENTITY_HEIGHT_ABOVE_GROUND faulted"});
    ps.push_back(Promise{"flyingSpeed", [plane]() -> int {
                             const float sp = pedSpeedMs(plane);
                             return sp < 0 ? -1 : (sp > 20.0f ? 1 : 0);
                         }, "GET_ENTITY_SPEED faulted"});
    warnings.push_back("the plane mission itself is inferred from the plane flying: this build has no readable plane-mission status");
    return startReadback("ped.fly", ped, who, std::move(ps), std::move(value), readbackWait(req, 3000, 8000), std::move(warnings), req.boolean("async", false));
}

// The game's own names for the four combat settings, in the order of their numbers (builds/b1794606036.h, namespace combat:
// CombatAbility, CombatMovement, AttackRanges and TargetLossResponse in the game's exe). Its scripts use every one of them.
struct CombatWords { const char* field; int count; const char* words[4]; };
constexpr CombatWords kCombatWords[4] = {
    {"ability", 3, {"poor", "average", "professional"}},
    {"movement", 4, {"stationary", "defensive", "will advance", "will retreat"}},
    {"range", 4, {"near", "medium", "far", "very far"}},
    {"targetLoss", 3, {"exit task", "never lose target", "search for target"}},
};
// A whole number the game has, or its word in any case, with or without spaces ("VeryFar"). -1: neither.
int combatNumber(const CombatWords& c, const Json& v) {
    if (v.isNum()) return v.n == std::floor(v.n) && v.n >= 0 && v.n < c.count ? int(v.n) : -1;
    if (!v.isStr()) return -1;
    auto plain = [](const std::string& t) { std::string o; for (unsigned char ch : t) if (std::isalnum(ch)) o += char(std::tolower(ch)); return o; };
    const std::string word = plain(v.s);
    for (int k = 0; k < c.count; ++k) if (word == plain(c.words[k])) return k;
    return -1;
}

Json opPedBehavior(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    // The natives write whatever number they are given, and a later read says it back: what the game has no meaning for is
    // refused here, before anything is set. The numbers and the words are the game's own (see kCombatWords).
    int want[4] = {-1, -1, -1, -1};
    Json asked = Json::object();
    for (int i = 0; i < 4; ++i) {
        const CombatWords& c = kCombatWords[i];
        const Json* v = req.get(c.field);
        if (!v) continue;
        want[i] = combatNumber(c, *v);
        if (want[i] < 0) {
            std::string known;
            for (int k = 0; k < c.count; ++k) known += (k ? ", " : "") + std::to_string(k) + " \"" + c.words[k] + "\"";
            return envelope("refused", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, std::string("ped.behavior: ") + c.field + " is one of " + known);
        }
        asked.set(c.field, Json::object().set("number", want[i]).set("word", c.words[want[i]]));
    }
    int applied = 0;
    std::vector<Promise> ps;
    Json sent = Json::array();
    // A setting whose getter this build has is read back as the number written; the others are named unreadable.
    auto readInt = [ped](uint64_t id, int want) -> std::function<int()> {
        return [ped, id, want]() -> int {
            int64_t v = 0;
            uint64_t a[2] = {ped.a, ped.b};
            if (!hasNative(id) || !callInt(id, a, 2, &v)) return -1;
            return int(v) == want ? 1 : 0;
        };
    };
    if (req.has("ability")) {
        uint64_t a[3] = {ped.a, ped.b, uint64_t(want[0])};
        if (callVoid(b1794606036::nat::kSetPedCombatAbility, a, 3)) ++applied;
        sent.push("SET_PED_COMBAT_ABILITY");
        ps.push_back(promiseSetting("ability", "SET_PED_COMBAT_ABILITY", ped, [want = want[0]](const PedSettings& s) { return !s.mind ? -1 : s.combatAbility == want ? 1 : 0; }));
    }
    if (req.has("movement")) {
        uint64_t a[3] = {ped.a, ped.b, uint64_t(want[1])};
        if (callVoid(b1794606036::nat::kSetPedCombatMovement, a, 3)) ++applied;
        sent.push("SET_PED_COMBAT_MOVEMENT");
        ps.push_back(Promise{"movement", readInt(kNatGetPedCombatMovement, want[1]), "GET_PED_COMBAT_MOVEMENT is not in this build or faulted"});
    }
    if (req.has("range")) {
        uint64_t a[3] = {ped.a, ped.b, uint64_t(want[2])};
        if (callVoid(b1794606036::nat::kSetPedCombatRange, a, 3)) ++applied;
        sent.push("SET_PED_COMBAT_RANGE");
        ps.push_back(Promise{"range", readInt(kNatGetPedCombatRange, want[2]), "GET_PED_COMBAT_RANGE is not in this build or faulted"});
    }
    if (req.has("targetLoss")) {
        uint64_t a[3] = {ped.a, ped.b, uint64_t(want[3])};
        if (callVoid(b1794606036::nat::kSetPedTargetLossResponse, a, 3)) ++applied;
        sent.push("SET_PED_TARGET_LOSS_RESPONSE");
        ps.push_back(promiseSetting("targetLoss", "SET_PED_TARGET_LOSS_RESPONSE", ped, [want = want[3]](const PedSettings& s) { return !s.mind ? -1 : s.targetLoss == want ? 1 : 0; }));
    }
    const std::string target = ledgerIdOf(ped);
    if (ps.empty()) return envelope("refused", "engine.tasks", target, {}, {}, {}, "ped.behavior: give at least one of ability, movement, range, targetLoss");
    Json value = Json::object().set("applied", applied).set("asked", std::move(asked));
    if (!req.boolean("readback", false)) return sentOnly(target, std::move(value), std::move(sent));
    return startReadback("ped.behavior", ped, target, std::move(ps), std::move(value), readbackWait(req, 1000, 2000), {}, req.boolean("async", false));
}

// Keeps a ped from fleeing or panicking. Three things, each only when this build has the native:
//   SET_BLOCKING_OF_NON_TEMPORARY_EVENTS  it stops reacting to gunfire, threats and other ambient events
//   SET_PED_KEEP_TASK                     the game doesn't replace the task it was given with an ambient one
//   SET_PED_COMBAT_ATTRIBUTES             AlwaysFlee off, DisableFleeFromCombat on (this build's BehaviourFlags ids)
// SET_PED_FLEE_ATTRIBUTES is left alone: what its bits mean in this build is not known. Returns how many of the
// three it took.
int applyPedCalm(Ent ped, bool freeze) {
    int applied = 0;
    uint64_t on[3] = {ped.a, ped.b, 1};
    if (hasNative(b1794606036::nat::kSetBlockingOfNonTempEvents) && callVoid(b1794606036::nat::kSetBlockingOfNonTempEvents, on, 3)) ++applied;
    if (hasNative(b1794606036::nat::kSetPedKeepTask) && callVoid(b1794606036::nat::kSetPedKeepTask, on, 3)) ++applied;
    if (hasNative(b1794606036::nat::kSetPedCombatAttributes)) {
        uint64_t noFlee[4] = {ped.a, ped.b, uint64_t(b1794606036::combat::kFlagAlwaysFlee), 0};
        uint64_t stay[4] = {ped.a, ped.b, uint64_t(b1794606036::combat::kFlagDisableFleeFromCombat), 1};
        const bool a = callVoid(b1794606036::nat::kSetPedCombatAttributes, noFlee, 4);
        const bool b = callVoid(b1794606036::nat::kSetPedCombatAttributes, stay, 4);
        if (a && b) ++applied;
    }
    if (freeze && hasNative(b1794606036::nat::kFreezeEntityPosition)) callVoid(b1794606036::nat::kFreezeEntityPosition, on, 3);
    return applied;
}

// ped.calm { ped, freeze?, clearTasks? }: the ped neither flees nor panics. A ped that is already running away has its
// tasks cleared (clearTasks: false leaves them; true clears them whatever it is doing).
Json opPedCalm(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = ledgerIdOf(ped);
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", target, {}, {}, {}, "ped does not exist");
    if (entityKind(ped) != "ped") return envelope("refused", "engine.tasks", target, {}, {}, {}, "ped.calm: the entity is not a ped");
    uint64_t a2[2] = {ped.a, ped.b};
    bool isPlayer = false;
    callBool(b1794606036::nat::kIsPedAPlayer, a2, 2, &isPlayer);
    if (isPlayer) return envelope("refused", "engine.tasks", target, {}, {}, {}, "ped.calm: the player ped is not an AI ped to calm");

    const bool freeze = req.boolean("freeze", false);
    const bool canReadFlee = hasNative(b1794606036::nat::kIsPedFleeing);
    bool wasFleeing = false;
    if (canReadFlee) callBool(b1794606036::nat::kIsPedFleeing, a2, 2, &wasFleeing);

    const int applied = applyPedCalm(ped, false);
    const bool clearTasks = req.boolean("clearTasks", wasFleeing);
    if (clearTasks) {
        uint64_t clr[4] = {ped.a, ped.b, 1, 1};
        callVoid(b1794606036::nat::kClearPedTasksImmediately, clr, 4);
    }
    if (freeze) {
        uint64_t on[3] = {ped.a, ped.b, 1};
        callVoid(b1794606036::nat::kFreezeEntityPosition, on, 3);
    }

    std::vector<std::string> warnings;
    if (applied < 3) warnings.push_back("only " + std::to_string(applied) + " of 3 calm natives are in this build or took the call");
    Json value = Json::object()
                     .set("applied", applied)
                     .set("wasFleeing", wasFleeing)
                     .set("tasksCleared", clearTasks)
                     .set("asked", Json::object().set("freeze", freeze));
    if (applied == 0) return envelope("failed", "engine.tasks", target, std::move(value), {}, std::move(warnings), "no calm native is available in this build");
    if (!req.boolean("readback", false))
        return sentOnly(target, std::move(value), sentList({"SET_BLOCKING_OF_NON_TEMPORARY_EVENTS", "SET_PED_KEEP_TASK", "SET_PED_COMBAT_ATTRIBUTES"}), std::move(warnings));
    std::vector<Promise> ps;
    ps.push_back(promiseBool("eventsBlocked", kNatGetBlockingOfNonTempEvents, "_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS", ped, true));
    ps.push_back(promiseBool("notFleeing", b1794606036::nat::kIsPedFleeing, "IS_PED_FLEEING", ped, false));
    if (freeze) ps.push_back(promiseBool("frozen", kNatIsEntityFrozen, "_IS_ENTITY_FROZEN", ped, true));
    ps.push_back(promiseKeepTask("keepTask", ped, true));
    ps.push_back(Promise{"fleeAttributes", [ped]() -> int {
                             bool flees = true, stays = false;
                             uint64_t a[3] = {ped.a, ped.b, uint64_t(b1794606036::combat::kFlagAlwaysFlee)}, b[3] = {ped.a, ped.b, uint64_t(b1794606036::combat::kFlagDisableFleeFromCombat)};
                             if (!hasNative(kNatGetPedCombatAttribute) || !callBool(kNatGetPedCombatAttribute, a, 3, &flees) || !callBool(kNatGetPedCombatAttribute, b, 3, &stays)) return -1;
                             return !flees && stays ? 1 : 0;
                         }, "_GET_PED_COMBAT_ATTRIBUTE is not in this build or faulted"});
    return startReadback("ped.calm", ped, target, std::move(ps), std::move(value), readbackWait(req, 1500, 3000), std::move(warnings), req.boolean("async", false));
}

// ---- Entity Attachments ---------------------------------------------------------------------
// The attach core shared with assemblies (engine/prefab.cpp) lives here, beside the requests that use it. Its header
// is included at this point, not at the top, so this region stays the only part of the file it touches.
}  // namespace ks
#include "engine/attach.h"
namespace ks {

namespace attachnat {
constexpr uint64_t kGetEntityBoneIndexByName = 0x3893EDB145357016ull;   // GET_ENTITY_BONE_INDEX_BY_NAME
constexpr uint64_t kIsEntityAttachedToEntity = 0x6B68FAC1EAB5C3ADull;   // IS_ENTITY_ATTACHED_TO_ENTITY
constexpr uint64_t kGetEntityRotation = 0x3CD34B701F635079ull;          // GET_ENTITY_ROTATION
}  // namespace attachnat

namespace {
constexpr float kAttachPosToleranceM = 0.25f;

bool readVec3Field(const Json& req, const char* field, const std::string& where, Vec3& out, std::string& err) {
    const Json* v = req.get(field);
    if (!v) return true;
    if (!v->isArr() || v->a.size() != 3 || !v->a[0].isNum() || !v->a[1].isNum() || !v->a[2].isNum()) {
        err = where + ": \"" + field + "\" must be three numbers [x, y, z]";
        return false;
    }
    out = Vec3{float(v->a[0].n), float(v->a[1].n), float(v->a[2].n)};
    return true;
}
}  // namespace

bool parseAttachPlacement(const Json& req, const std::string& where, AttachSpec& out, std::vector<std::string>& warnings, std::string& err) {
    if (!readVec3Field(req, "offset", where, out.offset, err)) return false;
    // Exactly one rotation field. rotDeg is the language's; rotRad says radians outright; "rot" is what entity.attach
    // took before units were named on the wire, and it always went to the native unconverted, so it stays radians.
    const int rotFields = int(req.has("rotDeg")) + int(req.has("rotRad")) + int(req.has("rot"));
    if (rotFields > 1) { err = where + ": give one of rotDeg (degrees), rotRad (radians) or rot (legacy, radians), not several"; return false; }
    if (req.has("rotDeg")) {
        if (!readVec3Field(req, "rotDeg", where, out.rotDeg, err)) return false;
    } else if (req.has("rotRad") || req.has("rot")) {
        const char* f = req.has("rotRad") ? "rotRad" : "rot";
        Vec3 r{};
        if (!readVec3Field(req, f, where, r, err)) return false;
        constexpr float kToDeg = 57.29577951308232f;
        out.rotDeg = Vec3{r.x * kToDeg, r.y * kToDeg, r.z * kToDeg};
        if (std::strcmp(f, "rot") == 0) {
            warnings.push_back("\"rot\" was read as radians, as entity.attach always has; send \"rotDeg\" (degrees) or \"rotRad\" to say the unit");
            if (std::fabs(r.x) > 6.2832f || std::fabs(r.y) > 6.2832f || std::fabs(r.z) > 6.2832f)
                warnings.push_back("\"rot\" has a value above 2*pi: it looks like degrees. It was sent as radians; use \"rotDeg\" for degrees");
        }
    }
    out.rotOrder = int(req.num("rotOrder", 2));
    if (out.rotOrder < 0 || out.rotOrder > 5) { err = where + ": rotOrder is 0..5 (2 is the game's usual order)"; return false; }
    if (const Json* b = req.get("bone")) {
        if (b->isNum()) out.bone = int(b->n);
        else if (b->isStr() && !b->s.empty()) out.boneName = b->s;
        else { err = where + ": \"bone\" is a bone index (number) or a bone name (string, such as \"chassis\")"; return false; }
    }
    if (req.has("boneName")) out.boneName = req.str("boneName");
    if (out.boneName.empty() && out.bone < -1) { err = where + ": a bone index is -1 or more"; return false; }
    out.flags.softPinning = req.boolean("softPinning", false);
    out.flags.collision = req.boolean("collision", false);
    out.flags.fixedRot = req.boolean("fixedRot", false);
    if (const Json* f = req.get("flags")) {
        if (!f->isArr() || f->a.size() != 4) { err = where + ": \"flags\" is the native's four booleans by position, [b0, b1, b2, b3]"; return false; }
        auto on = [](const Json& j) { return j.t == Json::Bool ? j.b : (j.isNum() && j.n != 0); };
        out.flags = AttachFlags{on(f->a[0]), on(f->a[1]), on(f->a[2]), on(f->a[3])};
        warnings.push_back("\"flags\" set the native's four booleans by position and replaced softPinning / collision / fixedRot");
    }
    return true;
}

bool parseAttachRequest(const Json& req, AttachSpec& out, std::vector<std::string>& warnings, std::string& err) {
    if (!req.has("to")) { err = "entity.attach: \"to\" (the parent entity) is required"; return false; }
    if (!parseReqEnt(req, "entity", out.child, err) || !parseReqEnt(req, "to", out.parent, err)) return false;
    if (out.child == out.parent) { err = "entity.attach: an entity can't be attached to itself"; return false; }
    return parseAttachPlacement(req, "entity.attach", out, warnings, err);
}

int boneIndexByName(Ent e, const std::string& name) {
    if (!hasNative(attachnat::kGetEntityBoneIndexByName)) return -1;
    // The game's scripts pass the bone name as a joaat hash: GET_ENTITY_BONE_INDEX_BY_NAME(veh, Hash("chassis")).
    uint64_t args[3] = {e.a, e.b, uint64_t(joaat(name.c_str()))};
    int64_t idx = -1;
    if (!callInt(attachnat::kGetEntityBoneIndexByName, args, 3, &idx)) return -1;
    return int(int32_t(idx));
}

bool resolveAttachBone(AttachSpec& s, std::string& err) {
    if (s.boneName.empty()) return true;
    const int idx = boneIndexByName(s.parent, s.boneName);
    if (idx < 0) {
        err = "the parent has no bone named \"" + s.boneName + "\" (GET_ENTITY_BONE_INDEX_BY_NAME answered -1); entity.bones lists the names it has";
        return false;
    }
    s.bone = idx;
    return true;
}

void attachApply(const AttachSpec& s) {
    constexpr float kDegToRadAttach = 0.017453292519943295f;
    // The one conversion: the language speaks degrees, the native takes radians.
    const Vec3 rotRad{s.rotDeg.x * kDegToRadAttach, s.rotDeg.y * kDegToRadAttach, s.rotDeg.z * kDegToRadAttach};
    uint64_t oc0 = 0, oc1 = 0, rc0 = 0, rc1 = 0;
    packVec3(s.offset, oc0, oc1);
    packVec3(rotRad, rc0, rc1);
    uint64_t args[14] = {
        s.child.a, s.child.b, s.parent.a, s.parent.b, uint64_t(int64_t(s.bone)),
        oc0, oc1, rc0, rc1,
        s.flags.softPinning ? 1ull : 0ull, s.flags.second ? 1ull : 0ull, s.flags.collision ? 1ull : 0ull, s.flags.fixedRot ? 1ull : 0ull,
        uint64_t(int64_t(s.rotOrder))
    };
    callVoid(b1794606036::nat::kAttachEntityToEntity, args, 14);
    g_attachments[s.child] = s.parent;
}

AttachRead attachRead(const AttachSpec& s) {
    AttachRead r;
    uint64_t a2[2] = {s.child.a, s.child.b};
    callBool(b1794606036::nat::kIsEntityAttached, a2, 2, &r.attached);
    if (hasNative(attachnat::kIsEntityAttachedToEntity)) {
        uint64_t a4[4] = {s.child.a, s.child.b, s.parent.a, s.parent.b};
        callBool(attachnat::kIsEntityAttachedToEntity, a4, 4, &r.toParent);
    }
    if (!r.toParent && r.attached) {
        Ent p{};
        if (callEnt(b1794606036::nat::kGetEntityAttachedTo, a2, 2, &p)) r.toParent = (p == s.parent);
    }
    // Where it is against where it should be: only for the root, as a bone's own placement is not read here.
    if (r.attached && (s.bone == 0 || s.bone == -1)) {
        uint64_t c0 = 0, c1 = 0;
        packVec3(s.offset, c0, c1);
        uint64_t oa[4] = {s.parent.a, s.parent.b, c0, c1};
        uint64_t ca[3] = {s.child.a, s.child.b, 0};
        if (callVec3(b1794606036::nat::kGetOffsetFromEntityInWorldCoords, oa, 4, &r.expected) &&
            callVec3(b1794606036::nat::kGetEntityCoords, ca, 3, &r.pos)) {
            r.posChecked = true;
            r.posErrorM = dist3(r.pos, r.expected);
        }
    }
    if (hasNative(attachnat::kGetEntityRotation)) {
        uint64_t ra[3] = {s.child.a, s.child.b, 2};
        r.rotRead = callVec3(attachnat::kGetEntityRotation, ra, 3, &r.rotWorldDeg);
    }
    return r;
}

Json attachReadJson(const AttachSpec& s, const AttachRead& r) {
    auto v3 = [](Vec3 v) {
        auto rd = [](float f) { return std::round(double(f) * 1000.0) / 1000.0; };
        return Json::array().push(rd(v.x)).push(rd(v.y)).push(rd(v.z));
    };
    Json out = Json::object()
                   .set("attached", r.attached)
                   .set("toParent", r.toParent)
                   .set("parent", ledgerIdOf(s.parent))
                   .set("bone", s.bone)
                   .set("offset", v3(s.offset))
                   .set("rotDeg", v3(s.rotDeg))
                   .set("rotOrder", s.rotOrder)
                   .set("frame", "offset and rotDeg are in the parent's frame (the bone's when one is given): +X right, +Y forward, +Z up; rotDeg is [pitch X, roll Y, yaw Z] in degrees")
                   .set("flags", Json::array().push(s.flags.softPinning).push(s.flags.second).push(s.flags.collision).push(s.flags.fixedRot));
    if (!s.boneName.empty()) out.set("boneName", s.boneName);
    if (r.posChecked) out.set("posErrorM", std::round(double(r.posErrorM) * 1000.0) / 1000.0).set("posOk", r.posErrorM <= kAttachPosToleranceM);
    if (r.rotRead) out.set("worldRotDeg", v3(r.rotWorldDeg));
    return out;
}

void attachForget(Ent child) { g_attachments.erase(child); }

// entity.attach: attaches, then reads the attachment back on a later frame (an operation the pipe waits for).
Json opEntityAttach(const Json& req, std::string& err) {
    auto spec = std::make_shared<AttachSpec>();
    std::vector<std::string> warnings;
    if (!parseAttachRequest(req, *spec, warnings, err)) return {};
    if (!entityExists(spec->child) || !entityExists(spec->parent))
        return envelope("failed", "engine.tasks", ledgerIdOf(spec->child), {}, {}, {}, "child or parent entity does not exist");
    if (!resolveAttachBone(*spec, err)) return {};
    attachApply(*spec);

    auto frames = std::make_shared<int>(0);
    AsyncOp aop;
    aop.op = "entity.attach";
    aop.provider = "engine.tasks";
    aop.target = ledgerIdOf(spec->child);
    aop.step = [spec, frames, warnings](AsyncOp& self, double) -> bool {
        // The first step can run in the frame the request came in: read from the second one on.
        if (++*frames < 2) return false;
        if (!entityExists(spec->child) || !entityExists(spec->parent))
            return finishOperation(self, envelope("failed", "engine.tasks", self.target, {}, {}, warnings, "the child or the parent stopped existing before the attachment could be read back"));
        const AttachRead r = attachRead(*spec);
        const bool ok = r.attached && r.toParent && (!r.posChecked || r.posErrorM <= kAttachPosToleranceM);
        if (!ok && *frames < 10) return false;  // give the game a few frames
        if (!r.attached) attachForget(spec->child);
        std::string reason;
        if (!r.attached) reason = "the game did not attach it (IS_ENTITY_ATTACHED stayed false for 10 frames)";
        else if (!r.toParent) reason = "it is attached, but not to the requested parent";
        else if (!ok) reason = "attached, but its position is off the requested offset";
        return finishOperation(self, envelope(ok ? "verified" : (r.attached ? "partial" : "failed"), "engine.tasks", self.target,
                                              attachReadJson(*spec, r),
                                              Json::object().set("method", "IS_ENTITY_ATTACHED_TO_ENTITY and the child's position against GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS, read a frame or more after the attach"),
                                              warnings, reason));
    };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) return envelope("dispatched", "engine.tasks", ledgerIdOf(spec->child), Json::object().set("operationId", opId));
    return Json::object().set("_asyncOpId", opId);
}

Json opEntityDetach(const Json& req, std::string& err) {
    Ent child{};
    if (!parseReqEnt(req, "entity", child, err)) return {};
    if (!entityExists(child)) return envelope("failed", "engine.tasks", ledgerIdOf(child), {}, {}, {}, "entity does not exist");
    uint64_t args[4] = {child.a, child.b, 1, 1};
    callVoid(b1794606036::nat::kDetachEntity, args, 4);
    g_attachments.erase(child);
    bool attached = false;
    uint64_t a2[2] = {child.a, child.b};
    callBool(b1794606036::nat::kIsEntityAttached, a2, 2, &attached);
    return envelope(!attached ? "verified" : "partial", "engine.tasks", ledgerIdOf(child),
                    Json::object().set("attached", attached));
}

Json opEntityAttachments(const Json& req, std::string& err) {
    Ent target{};
    if (!parseReqEnt(req, "entity", target, err)) return {};
    uint64_t a2[2] = {target.a, target.b};
    bool attached = false;
    Ent parent{};
    callBool(b1794606036::nat::kIsEntityAttached, a2, 2, &attached);
    callEnt(b1794606036::nat::kGetEntityAttachedTo, a2, 2, &parent);
    Json children = Json::array();
    for (const auto& kv : g_attachments)
        if (kv.second == target && entityExists(kv.first)) children.push(ledgerIdOf(kv.first));
    return envelope("verified", "engine.tasks", ledgerIdOf(target),
                    Json::object().set("attached", attached).set("parent", parent.valid() ? ledgerIdOf(parent) : std::string("")).set("children", std::move(children)));
}

// ---- Map Blips ------------------------------------------------------------------------------
bool blipsAvailable(std::string* why) {
    const bool ok = hasNative(b1794606036::nat::kBlipAddForCoords) &&
                    hasNative(b1794606036::nat::kRemoveBlip) &&
                    hasNative(b1794606036::nat::kDoesBlipExist);
    if (!ok && why) *why = "blip natives absent in this build";
    return ok;
}

// What the map says about a blip that was asked for: its icon and whom it follows. Each only when it was asked.
Json readBlipSettings(int id, uint32_t icon, Ent follows, float scale, bool& wrong, bool& unread) {
    Json v = Json::object();
    if (scale > 0) {
        float now = 0;
        const bool got = readBlipScale(id, now);
        v.set("scale", got ? Json(std::round(double(now) * 1000) / 1000) : Json());
        got ? (wrong |= std::fabs(now - scale) > 0.01f) : (unread = true);
    }
    if (icon) {
        uint32_t now = 0;
        const bool got = readBlipSprite(id, now);
        v.set("icon", got ? Json(hex32(now)) : Json());
        got ? (wrong |= now != icon) : (unread = true);
    }
    if (follows.valid()) {
        uint64_t a[3] = {follows.a, follows.b, uint64_t(b1794606036::nat::kBlipAttachHash)};
        int64_t on = 0;
        const bool got = hasNative(kNatGetBlipFromEntity) && callInt(kNatGetBlipFromEntity, a, 3, &on);
        v.set("follows", got ? Json(int(int32_t(on)) == id) : Json());
        got ? (wrong |= int(int32_t(on)) != id) : (unread = true);
    }
    return v;
}

Json opBlipAdd(const Json& req, int connId, uint64_t connGen, std::string& err) {
    std::string why;
    if (!blipsAvailable(&why)) return envelope("unsupported", "engine.blips", "blip", {}, {}, {}, why);
    const uint32_t style = req.has("style") ? parseHash(*req.get("style")) : joaat("blip_style_enemy");
    Vec3 at{};
    Ent attachEnt{};
    bool hasEnt = false;
    if (req.has("entity")) {
        if (!parseReqEnt(req, "entity", attachEnt, err)) return {};
        if (!entityExists(attachEnt)) return envelope("failed", "engine.blips", ledgerIdOf(attachEnt), {}, {}, {}, "entity does not exist");
        uint64_t a3[3] = {attachEnt.a, attachEnt.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &at);
        hasEnt = true;
    } else if (!parseReqVec3(req, "pos", at, err)) {
        return {};
    }
    uint64_t c0 = 0, c1 = 0;
    packVec3(at, c0, c1);
    uint64_t args[3] = {uint64_t(style), c0, c1};
    int64_t blipId = 0;
    callInt(b1794606036::nat::kBlipAddForCoords, args, 3, &blipId);
    if (!blipId) return envelope("failed", "engine.blips", "blip", {}, {}, {}, "BLIP_ADD_FOR_COORDS returned 0");

    if (hasEnt && hasNative(b1794606036::nat::kBlipSetAttachedEntity)) {
        uint64_t aa[6] = {uint64_t(blipId), attachEnt.a, attachEnt.b, uint64_t(b1794606036::nat::kBlipAttachHash), 0, 1};
        int64_t newId = 0;
        if (callInt(b1794606036::nat::kBlipSetAttachedEntity, aa, 6, &newId) && newId != 0 && newId != -1)
            blipId = newId;
    }
    if (req.has("icon") && hasNative(b1794606036::nat::kSetBlipSprite)) {
        uint64_t ia[3] = {uint64_t(blipId), uint64_t(parseHash(*req.get("icon"))), 0};
        callVoid(b1794606036::nat::kSetBlipSprite, ia, 3);
    }
    const float scale = req.has("scale") ? float(req.num("scale", 1.0)) : 0.0f;
    if (scale > 0) sizeBlip(int(blipId), scale);
    g_blips[int(blipId)] = attachEnt;
    g_blipClient[int(blipId)] = runtimeRequestClient();
    const uint32_t icon = req.has("icon") ? parseHash(*req.get("icon")) : 0;
    return settleLater("blip.add", "engine.blips", "blip:" + std::to_string(blipId), connId, connGen, 3, [blipId, hasEnt, attachEnt, icon, scale]() -> Json {
        bool ex = false, wrong = false, unread = false;
        uint64_t ea[1] = {uint64_t(blipId)};
        callBool(b1794606036::nat::kDoesBlipExist, ea, 1, &ex);
        Json now = readBlipSettings(int(blipId), icon, hasEnt ? attachEnt : Ent{}, scale, wrong, unread);
        return envelope(!ex ? "dispatched" : wrong || unread ? "partial" : "verified", "engine.blips", "blip:" + std::to_string(blipId),
                        Json::object().set("blipId", int(blipId)).set("exists", ex).set("attached", hasEnt).set("read", std::move(now)),
                        Json::object().set("method", "DOES_BLIP_EXIST, the blip's own icon and size and GET_BLIP_FROM_ENTITY, three frames later"), {},
                        wrong ? "the map shows another icon or size, or it follows something else" : unread ? "its icon, its size or what it follows could not be read" : "");
    });
}

bool blipThere(int id) {
    bool there = false;
    uint64_t a[1] = {uint64_t(uint32_t(id))};
    return callBool(b1794606036::nat::kDoesBlipExist, a, 1, &there) && there;
}

Json opBlipUpdate(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const int id = int(req.num("blipId", 0));
    if (!id) { err = "blip.update: \"blipId\" required"; return {}; }
    if (!blipThere(id)) return envelope("failed", "engine.blips", "blip:" + std::to_string(id), {}, {}, {}, "there is no such blip");
    Vec3 at{};
    const bool moved = req.has("pos"), scaled = req.has("scale");
    if (moved) {
        if (!parseReqVec3(req, "pos", at, err)) return {};
        uint64_t c0 = 0, c1 = 0; packVec3(at, c0, c1);
        uint64_t a[3] = {uint64_t(id), c0, c1};
        callVoid(b1794606036::nat::kSetBlipCoords, a, 3);
    }
    const float scale = float(req.num("scale", 1.0));
    if (scaled && !(scale > 0 && scale <= 10)) { err = "blip.update: \"scale\" is above 0 and at most 10"; return {}; }
    if (scaled) sizeBlip(id, scale);
    return settleLater("blip.update", "engine.blips", "blip:" + std::to_string(id), connId, connGen, 2, [id, at, moved, scaled, scale]() -> Json {
        Vec3 now{};
        uint64_t a[1] = {uint64_t(uint32_t(id))};
        const bool there = blipThere(id), got = moved && callVec3(b1794606036::nat::kGetBlipCoords, a, 1, &now), ok = there && (!moved || (got && dist2(now, at) < 1.0f));
        Json v = Json::object().set("blipId", id).set("exists", there);
        if (got) v.set("pos", Json::array().push(double(now.x)).push(double(now.y)).push(double(now.z)));
        float size = 0;
        const bool sized = !scaled || (readBlipScale(id, size) && std::fabs(size - scale) <= 0.01f);
        if (scaled && size > 0) v.set("scale", double(size));
        return envelope(!there ? "failed" : !ok || !sized ? "partial" : "verified", "engine.blips", "blip:" + std::to_string(id), std::move(v), Json::object().set("method", "GET_BLIP_COORDS and the blip's own size two frames later"), {},
                        !there ? "the blip is gone" : !ok ? "it stands elsewhere" : !sized ? "its size could not be set" : "");
    });
}

Json opBlipRemove(const Json& req, int connId, uint64_t connGen, std::string& err) {
    // All marks a named client left: what stays in the game is taken back whole, also what its script forgot.
    if (const std::string client = req.str("client"); !client.empty()) {
        int gone = 0;
        for (auto it = g_blipClient.begin(); it != g_blipClient.end();) {
            if (it->second != client) { ++it; continue; }
            if (blipThere(it->first)) {
                alignas(16) uint64_t cell[2] = {uint64_t(uint32_t(it->first)), 0};
                uint64_t a[1] = {reinterpret_cast<uint64_t>(cell)};
                callVoid(b1794606036::nat::kRemoveBlip, a, 1);
                ++gone;
            }
            g_blips.erase(it->first);
            it = g_blipClient.erase(it);
        }
        return envelope("dispatched", "engine.blips", "client:" + client, Json::object().set("removed", gone));
    }
    const int id = int(req.num("blipId", 0));
    if (!id) { err = "blip.remove: \"blipId\" or \"client\" required"; return {}; }
    if (!blipThere(id)) return envelope("failed", "engine.blips", "blip:" + std::to_string(id), Json::object().set("removed", false), {}, {}, "there is no such blip");
    alignas(16) uint64_t cell[2] = {uint64_t(uint32_t(id)), 0};
    uint64_t a[1] = {reinterpret_cast<uint64_t>(cell)};
    callVoid(b1794606036::nat::kRemoveBlip, a, 1);
    g_blips.erase(id);
    g_blipClient.erase(id);
    return settleLater("blip.remove", "engine.blips", "blip:" + std::to_string(id), connId, connGen, 2, [id]() -> Json {
        const bool gone = !blipThere(id);
        return envelope(gone ? "verified" : "failed", "engine.blips", "blip:" + std::to_string(id), Json::object().set("removed", gone), Json::object().set("method", "DOES_BLIP_EXIST two frames later"), {}, gone ? "" : "the map still has it");
    });
}

// ---- Safe Camera Director (NO player-noclip fallback!) --------------------------------------
int resolvePedBoneId(const Json& spec, int fallback = 21030);
bool readEntityBoneWorldPos(Ent ent, int boneId, Vec3 offset, Vec3& out);
Vec3 lookAtRotDeg(Vec3 from, Vec3 to, float rollDeg = 0.0f);
Json camDirectorReadFresh();

namespace {

constexpr uint64_t kNatDoesCamExist = 0x89B028FBEAC52BA8ull;               // DOES_CAM_EXIST
constexpr uint64_t kNatIsCamActive = 0xE7EF47199C103381ull;                // IS_CAM_ACTIVE
constexpr uint64_t kNatGetCamCoord = 0xD560FCBB94ED0EE3ull;                // GET_CAM_COORD
constexpr uint64_t kNatGetCamRot = 0xDAB18776640694A8ull;                  // GET_CAM_ROT
constexpr uint64_t kNatGetCamFov = 0xF594F09F7EFE2CD5ull;                  // GET_CAM_FOV
constexpr uint64_t kNatGetFinalRenderedCamFov = 0xE1AF7095FB508868ull;     // GET_FINAL_RENDERED_CAM_FOV
constexpr uint64_t kNatPointCamAtPedBone = 0x631C84D85C0A271Full;          // POINT_CAM_AT_PED_BONE
constexpr uint64_t kNatStopCamPointing = 0xCA838E0E35E4CF5Cull;            // STOP_CAM_POINTING
constexpr uint64_t kNatGetPedBoneCoords = 0xBF1794B1E83F8039ull;           // GET_PED_BONE_COORDS
constexpr uint64_t kNatGetWorldPositionOfEntityBone = 0xCB97E35A7D305AF1ull;  // GET_WORLD_POSITION_OF_ENTITY_BONE
constexpr uint64_t kNatGetPedBoneIndex = 0x41A551CEC0BD72F7ull;            // GET_PED_BONE_INDEX
constexpr uint64_t kNatGetEntityBoneIndexByName = 0x3893EDB145357016ull;   // GET_ENTITY_BONE_INDEX_BY_NAME

constexpr float kCamMinFov = 10.0f;
constexpr float kCamMaxFov = 130.0f;
constexpr float kCamMinDist = 0.3f;
constexpr float kCamMaxDist = 200.0f;
constexpr double kCamCandidateWaitMs = 450.0;

struct CamDirectorState {
    bool leaseHeld = false;
    int connId = -1;
    uint64_t connGen = 0;
    std::string leaseOwner;
    int camId = -1;
    uint32_t camHash = 0;
    std::vector<int> ownedCams;  // every handle ever created and not yet destroyed (zero leaks)
    Vec3 lastPos{};
    Vec3 lastRotDeg{};
    Vec3 lastTarget{};
    Ent lastTargetEnt{};
    int lastTargetBone = -1;
    Vec3 lastTargetOffset{};
    bool pointing = false;
    bool fovApplied = false;
    float lastFov = 50.0f;
    float lastRoll = 0.0f;
};
CamDirectorState g_camDir;
uint64_t cameraRevision = 0;

Json vec3Json(Vec3 v) {
    return Json::array().push(v.x).push(v.y).push(v.z);
}

float clampCamF(float v, float lo, float hi, bool* clamped = nullptr) {
    if (v < lo) { if (clamped) *clamped = true; return lo; }
    if (v > hi) { if (clamped) *clamped = true; return hi; }
    return v;
}

float wrapDeg180(float d) {
    return std::remainder(d, 360.0f);
}

struct CamCaps {
    bool init = false;
    bool doesCamExist = false;
    bool isCamActive = false;
    bool isCamRendering = false;
    bool setCamRot = false;
    bool stopCamPointing = false;
    bool pointCamAtCoord = false;
    bool pointCamAtEntity = false;
    bool pointCamAtPedBone = false;
    bool getCamCoord = false;
    bool getCamRot = false;
    bool getCamFov = false;
};
const CamCaps& camCaps() {
    static CamCaps c;
    if (!c.init) {
        c.doesCamExist = hasNative(kNatDoesCamExist);
        c.isCamActive = hasNative(kNatIsCamActive);
        c.isCamRendering = hasNative(b1794606036::nat::kIsCamRendering);
        c.setCamRot = hasNative(b1794606036::nat::kSetCamRot);
        c.stopCamPointing = hasNative(kNatStopCamPointing);
        c.pointCamAtCoord = hasNative(b1794606036::nat::kPointCamAtCoord);
        c.pointCamAtEntity = hasNative(b1794606036::nat::kPointCamAtEntity);
        c.pointCamAtPedBone = hasNative(kNatPointCamAtPedBone);
        c.getCamCoord = hasNative(kNatGetCamCoord);
        c.getCamRot = hasNative(kNatGetCamRot);
        c.getCamFov = hasNative(kNatGetCamFov);
        c.init = true;
    }
    return c;
}

bool camExistsNative(int camId) {
    if (camId < 0) return false;
    if (camCaps().doesCamExist) {
        bool ex = false;
        uint64_t a[1] = {uint64_t(camId)};
        if (callBool(kNatDoesCamExist, a, 1, &ex)) return ex;
    }
    return true;
}

bool camRenderingNative(int camId) {
    if (camId < 0) return false;
    bool rend = false;
    if (camCaps().isCamRendering) {
        uint64_t a[1] = {uint64_t(camId)};
        callBool(b1794606036::nat::kIsCamRendering, a, 1, &rend);
    }
    return rend;
}

void destroySingleCam(int camId) {
    if (camId < 0) return;
    if (hasNative(b1794606036::nat::kSetCamActive)) {
        uint64_t a[2] = {uint64_t(camId), 0};
        callVoid(b1794606036::nat::kSetCamActive, a, 2);
    }
    if (hasNative(b1794606036::nat::kDestroyCam)) {
        uint64_t a[2] = {uint64_t(camId), 0};
        callVoid(b1794606036::nat::kDestroyCam, a, 2);
    }
    auto& v = g_camDir.ownedCams;
    v.erase(std::remove(v.begin(), v.end(), camId), v.end());
    if (g_camDir.camId == camId) g_camDir.camId = -1;
}

void syncLegacyCamMirror() {
    g_cam.active = g_camDir.leaseHeld || g_camDir.camId >= 0;
    g_cam.camId = g_camDir.camId;
    g_cam.connId = g_camDir.connId;
    g_cam.connGen = g_camDir.connGen;
    g_cam.pos = g_camDir.lastPos;
    g_cam.target = g_camDir.lastTarget;
    g_cam.fov = g_camDir.lastFov;
    g_cam.focusVerified = false;
}

void destroyAllDirectorCams() {
    ++cameraRevision;
    (void)&destroyActiveCam;  // suppress unused warning for legacy helper above our section
    const bool hadAny = g_camDir.leaseHeld || g_camDir.camId >= 0 || !g_camDir.ownedCams.empty();
    std::vector<int> toDestroy = g_camDir.ownedCams;
    if (g_camDir.camId >= 0 && std::find(toDestroy.begin(), toDestroy.end(), g_camDir.camId) == toDestroy.end()) {
        toDestroy.push_back(g_camDir.camId);
    }
    for (int id : toDestroy) {
        if (hasNative(b1794606036::nat::kSetCamActive)) {
            uint64_t a[2] = {uint64_t(id), 0};
            callVoid(b1794606036::nat::kSetCamActive, a, 2);
        }
        if (hasNative(b1794606036::nat::kDestroyCam)) {
            uint64_t a[2] = {uint64_t(id), 0};
            callVoid(b1794606036::nat::kDestroyCam, a, 2);
        }
    }
    if (hadAny && hasNative(b1794606036::nat::kRenderScriptCams)) {
        uint64_t a[6] = {0, 0, 0, 1, 0, 0};
        callVoid(b1794606036::nat::kRenderScriptCams, a, 6);
    }
    leaseRelease("camera:active");
    g_camDir = CamDirectorState{};
    g_cam = CamState{};
}

// Who has the camera and how to go on, for a call that was refused it: "leased" alone reads like a fault of the caller.
std::string cameraHeldBy(int connId, uint64_t connGen) {
    const bool own = g_camDir.connId == connId && g_camDir.connGen == connGen;
    return "the camera is held by " + (own ? std::string("this client") : runtimeWho(g_camDir.connId, g_camDir.connGen)) +
           " as \"" + g_camDir.leaseOwner + "\", so this call did nothing. " +
           (own ? "cam.release() frees it, and ends the shot that has it."
                : "It is free when that client calls cam.release(), its shot ends or it disconnects; nobody else can take it. "
                  "Wait with until(async () => !(await cam.status()).value.leaseHeld), or go on without the camera.");
}

bool acquireCamLease(int connId, uint64_t connGen, const std::string& requestedOwner, std::string& conflict) {
    std::string effective = requestedOwner;
    if (effective.empty()) {
        if (g_camDir.leaseHeld && g_camDir.connId == connId && g_camDir.connGen == connGen) {
            effective = g_camDir.leaseOwner;
        } else {
            effective = "camera";
        }
    }
    if (!leaseAcquire("camera:active", connId, connGen, effective, conflict)) {
        if (g_camDir.leaseHeld) conflict = cameraHeldBy(connId, connGen);
        return false;
    }
    g_camDir.leaseHeld = true;
    g_camDir.connId = connId;
    g_camDir.connGen = connGen;
    if (g_camDir.leaseOwner.empty() || !requestedOwner.empty()) g_camDir.leaseOwner = effective;
    syncLegacyCamMirror();
    return true;
}

int createCandidateCam(uint32_t hash) {
    uint64_t ca[2] = {uint64_t(hash), 0};
    int64_t id = -1;
    if (!callInt(b1794606036::nat::kCreateCamera, ca, 2, &id) || id < 0) return -1;
    const int cid = int(id);
    if (std::find(g_camDir.ownedCams.begin(), g_camDir.ownedCams.end(), cid) == g_camDir.ownedCams.end()) {
        g_camDir.ownedCams.push_back(cid);
    }
    g_camDir.camId = cid;
    g_camDir.camHash = hash;
    g_camDir.fovApplied = false;
    uint64_t act[2] = {uint64_t(cid), 1};
    callVoid(b1794606036::nat::kSetCamActive, act, 2);
    syncLegacyCamMirror();
    return cid;
}

void enableScriptCamRendering() {
    uint64_t renA[6] = {1, 0, 0, 1, 0, 0};
    callVoid(b1794606036::nat::kRenderScriptCams, renA, 6);
}

// Reads the currently rendered camera's world pose (falls back to active script cam if needed).
// Cached components are useful for projection, but must never count as readback.
struct PoseRead {
    bool pos = false, rot = false, fov = false;
    bool complete() const { return pos && rot && fov; }
};
PoseRead readRenderedCamPose(Vec3& posOut, Vec3& rotDegOut, float& fovOut) {
    PoseRead read;
    posOut = g_camDir.lastPos;
    rotDegOut = g_camDir.lastRotDeg;
    fovOut = g_camDir.lastFov;
    if (g_camDir.camId >= 0 && camExistsNative(g_camDir.camId)) {
        if (hasNative(kNatGetCamCoord)) {
            uint64_t a[1] = {uint64_t(g_camDir.camId)};
            read.pos = callVec3(kNatGetCamCoord, a, 1, &posOut);
        }
        if (hasNative(kNatGetCamRot)) {
            uint64_t a[2] = {uint64_t(g_camDir.camId), 2};
            Vec3 rRad{};
            if (callVec3(kNatGetCamRot, a, 2, &rRad)) {
                read.rot = true;
                rotDegOut = Vec3{rRad.x * kRadToDeg, rRad.y * kRadToDeg, rRad.z * kRadToDeg};
            }
        }
        if (hasNative(kNatGetCamFov)) {
            uint64_t a[1] = {uint64_t(g_camDir.camId)};
            float f = 0;
            read.fov = callFloat(kNatGetCamFov, a, 1, &f) && f > 1.0f && f < 175.0f;
            if (read.fov) fovOut = f;
        }
        return read;
    }
    if (hasNative(b1794606036::nat::kGetFinalRenderedCamCoord)) {
        read.pos = callVec3(b1794606036::nat::kGetFinalRenderedCamCoord, nullptr, 0, &posOut);
    }
    if (hasNative(b1794606036::nat::kGetFinalRenderedCamRot)) {
        uint64_t a[1] = {2};
        Vec3 rRad{};
        if (callVec3(b1794606036::nat::kGetFinalRenderedCamRot, a, 1, &rRad)) {
            read.rot = true;
            rotDegOut = Vec3{rRad.x * kRadToDeg, rRad.y * kRadToDeg, rRad.z * kRadToDeg};
        }
    }
    if (hasNative(kNatGetFinalRenderedCamFov)) {
        float f = 0;
        read.fov = callFloat(kNatGetFinalRenderedCamFov, nullptr, 0, &f) && f > 1.0f && f < 175.0f;
        if (read.fov) fovOut = f;
    }
    return read;
}

bool projectWorldPointMath(Vec3 w, Vec3 camPos, Vec3 camRotDeg, float fovDeg, float& sx, float& sy, bool& inFront) {
    const float pitch = camRotDeg.x * kDegToRad;
    const float roll = camRotDeg.y * kDegToRad;
    const float yaw = camRotDeg.z * kDegToRad;
    const Vec3 fwd{-std::sin(yaw) * std::cos(pitch), std::cos(yaw) * std::cos(pitch), std::sin(pitch)};
    const Vec3 right0{std::cos(yaw), std::sin(yaw), 0.0f};
    const Vec3 up0{right0.y * fwd.z - right0.z * fwd.y, right0.z * fwd.x - right0.x * fwd.z, right0.x * fwd.y - right0.y * fwd.x};
    const float cr = std::cos(roll), sr = std::sin(roll);
    const Vec3 right{right0.x * cr - up0.x * sr, right0.y * cr - up0.y * sr, right0.z * cr - up0.z * sr};
    const Vec3 up{right0.x * sr + up0.x * cr, right0.y * sr + up0.y * cr, right0.z * sr + up0.z * cr};
    const Vec3 d{w.x - camPos.x, w.y - camPos.y, w.z - camPos.z};
    const float zf = d.x * fwd.x + d.y * fwd.y + d.z * fwd.z;
    inFront = zf > 0.1f;
    if (!inFront) return false;
    const float fov = (fovDeg > 1.0f && fovDeg < 175.0f) ? fovDeg : 50.0f;
    const float th = std::tan(fov * 0.5f * kDegToRad);
    const float aspect = 16.0f / 9.0f;
    const float nx = (d.x * right.x + d.y * right.y + d.z * right.z) / (zf * th * aspect);
    const float ny = (d.x * up.x + d.y * up.y + d.z * up.z) / (zf * th);
    sx = 0.5f + nx * 0.5f;
    sy = 0.5f - ny * 0.5f;
    return sx >= 0.0f && sx <= 1.0f && sy >= 0.0f && sy <= 1.0f;
}

bool projectWorldPoint(Vec3 w, Vec3 camPos, Vec3 camRotDeg, float fovDeg, float& sx, float& sy, bool& inFront, bool& usedNative) {
    // Always compute front-of-camera test from camera orientation so we can distinguish behind-camera vs off-edge.
    float mx = 0, my = 0;
    const bool mathOn = projectWorldPointMath(w, camPos, camRotDeg, fovDeg, mx, my, inFront);
    if (!simAdapter() && hasNative(b1794606036::nat::kGetScreenCoordFromWorldCoord)) {
        alignas(16) float outX[4] = {};
        alignas(16) float outY[4] = {};
        uint64_t c0 = 0, c1 = 0;
        packVec3(w, c0, c1);
        uint64_t a[4] = {c0, c1, reinterpret_cast<uint64_t>(outX), reinterpret_cast<uint64_t>(outY)};
        bool on = false;
        if (callBool(b1794606036::nat::kGetScreenCoordFromWorldCoord, a, 4, &on)) {
            if (on && std::isfinite(outX[0]) && std::isfinite(outY[0]) &&
                outX[0] >= 0.0f && outX[0] <= 1.0f && outY[0] >= 0.0f && outY[0] <= 1.0f) {
                sx = outX[0];
                sy = outY[0];
                inFront = true;
                usedNative = true;
                return true;
            }
            // Native ran cleanly and said off-screen; keep unclamped math coordinates for direction labeling. It has said so
            // of corners in full view (4 of 8 of the player, in two games; why is not known), so what the reckoning puts well
            // inside the picture is on screen.
            sx = mx;
            sy = my;
            usedNative = true;
            return mathOn && mx > 0.05f && mx < 0.95f && my > 0.05f && my < 0.95f;
        }
    }
    sx = mx;
    sy = my;
    usedNative = false;
    return mathOn;
}

std::string classifyScreenPos(bool inFront, float sx, float sy) {
    if (!inFront) return "behind-camera";
    if (sx < 0.0f) return "off-screen-left";
    if (sx > 1.0f) return "off-screen-right";
    if (sy < 0.0f) return "off-screen-above";
    if (sy > 1.0f) return "off-screen-below";
    const char* v = (sy < 0.35f) ? "upper" : (sy > 0.65f ? "lower" : "middle");
    const char* h = (sx < 0.35f) ? "left" : (sx > 0.65f ? "right" : "center");
    if (std::strcmp(v, "middle") == 0 && std::strcmp(h, "center") == 0) return "center";
    return std::string(v) + "-" + h;
}

struct TargetSpec {
    enum Kind { None, Point, EntityTarget, BoneTarget } kind = None;
    Vec3 point{};
    Ent ent{};
    int boneId = -1;
    Vec3 offset{};
    bool hasOffset = false;
};

bool parseTargetSpec(const Json& req, const char* field, TargetSpec& out, std::string& err) {
    const Json* v = req.get(field);
    if (!v || v->isNull()) { out.kind = TargetSpec::None; return true; }
    if (v->isObj()) {
        Ent e{};
        if (!parseReqEnt(*v, "entity", e, err)) return false;
        if (!entityExists(e)) { err = "target entity does not exist"; return false; }
        out.ent = e;
        if (v->has("offset")) {
            if (!parseReqVec3(*v, "offset", out.offset, err)) return false;
            out.hasOffset = true;
        }
        if (v->has("bone")) {
            out.kind = TargetSpec::BoneTarget;
            out.boneId = resolvePedBoneId(*v->get("bone"), 21030);
        } else {
            out.kind = TargetSpec::EntityTarget;
        }
        return true;
    }
    Ent e{};
    std::string tmpErr;
    if (parseReqEnt(req, field, e, tmpErr)) {
        if (!entityExists(e)) { err = "target entity does not exist"; return false; }
        out.ent = e;
        if (req.has("bone")) {
            out.kind = TargetSpec::BoneTarget;
            out.boneId = resolvePedBoneId(*req.get("bone"), 21030);
        } else {
            out.kind = TargetSpec::EntityTarget;
        }
        if (req.has("offset")) {
            if (!parseReqVec3(req, "offset", out.offset, err)) return false;
            out.hasOffset = true;
        } else if (req.has("lookZOffset")) {
            out.offset = Vec3{0.0f, 0.0f, float(req.num("lookZOffset", 0.0))};
            out.hasOffset = true;
        }
        return true;
    }
    if (parseReqVec3(req, field, out.point, err)) {
        out.kind = TargetSpec::Point;
        return true;
    }
    return false;
}

bool resolveTargetWorldPos(const TargetSpec& t, Vec3& posOut, float* headingRadOut = nullptr, bool* haveHeadingOut = nullptr) {
    if (haveHeadingOut) *haveHeadingOut = false;
    if (t.kind == TargetSpec::Point) {
        posOut = t.point;
        return true;
    }
    if (t.kind == TargetSpec::EntityTarget || t.kind == TargetSpec::BoneTarget) {
        if (!entityExists(t.ent)) return false;
        if (headingRadOut && haveHeadingOut) {
            uint64_t a2[2] = {t.ent.a, t.ent.b};
            *haveHeadingOut = callFloat(b1794606036::nat::kGetEntityHeading, a2, 2, headingRadOut);
        }
        if (t.kind == TargetSpec::BoneTarget) {
            return readEntityBoneWorldPos(t.ent, t.boneId, t.offset, posOut);
        }
        uint64_t a3[3] = {t.ent.a, t.ent.b, 0};
        if (!callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &posOut)) return false;
        posOut.x += t.offset.x;
        posOut.y += t.offset.y;
        posOut.z += t.offset.z;
        return true;
    }
    return false;
}

struct FramingBase {
    Vec3 camPos{};
    Vec3 targetCenter{};
    Ent targetEnt{};
    float targetRadius = 0.5f;
    Json report;
};

bool computeFramingProjection(const TargetSpec& spec, FramingBase& out, std::string& err) {
    Vec3 camPos{}, camRotDeg{};
    float fovDeg = 50.0f;
    readRenderedCamPose(camPos, camRotDeg, fovDeg);
    out.camPos = camPos;

    Vec3 center{};
    float entHeadingRad = 0.0f;
    bool haveHeading = false;
    if (!resolveTargetWorldPos(spec, center, &entHeadingRad, &haveHeading)) {
        err = "camera.frame: target could not be resolved";
        return false;
    }
    out.targetCenter = center;
    out.targetEnt = spec.ent;

    std::vector<Vec3> corners;
    std::string boundsSource = "point";
    if (spec.kind == TargetSpec::EntityTarget && entityExists(spec.ent)) {
        Vec3 ePos{};
        uint64_t a3[3] = {spec.ent.a, spec.ent.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &ePos);
        Vec3 lo{}, hi{};
        bool gotDims = false;
        if (hasNative(b1794606036::nat::kGetModelDimensions) && hasNative(b1794606036::nat::kGetEntityModel)) {
            uint64_t mA[2] = {spec.ent.a, spec.ent.b};
            uint64_t mOut[16] = {};
            if (rawCall(b1794606036::nat::kGetEntityModel, mA, 2, mOut) == 0 && mOut[0] != 0) {
                alignas(16) float loBuf[4] = {};
                alignas(16) float hiBuf[4] = {};
                uint64_t dA[3] = {mOut[0], reinterpret_cast<uint64_t>(loBuf), reinterpret_cast<uint64_t>(hiBuf)};
                if (callVoid(b1794606036::nat::kGetModelDimensions, dA, 3)) {
                    const float dx = hiBuf[0] - loBuf[0];
                    const float dy = hiBuf[1] - loBuf[1];
                    const float dz = hiBuf[2] - loBuf[2];
                    if (std::isfinite(dx) && std::isfinite(dy) && std::isfinite(dz) &&
                        dx > 0.05f && dx < 100.0f && dy > 0.05f && dy < 100.0f && dz > 0.05f && dz < 100.0f) {
                        lo = Vec3{loBuf[0], loBuf[1], loBuf[2]};
                        hi = Vec3{hiBuf[0], hiBuf[1], hiBuf[2]};
                        gotDims = true;
                        boundsSource = "model_dimensions";
                    }
                }
            }
        }
        if (!gotDims) {
            const std::string kind = entityKind(spec.ent);
            boundsSource = "estimated";
            if (kind == "ped") {
                lo = Vec3{-0.35f, -0.35f, -1.0f};
                hi = Vec3{0.35f, 0.35f, 0.85f};
            } else if (kind == "vehicle") {
                lo = Vec3{-1.0f, -2.3f, -0.6f};
                hi = Vec3{1.0f, 2.3f, 1.0f};
            } else {
                lo = Vec3{-0.5f, -0.5f, -0.5f};
                hi = Vec3{0.5f, 0.5f, 0.5f};
            }
        }
        const float c = std::cos(entHeadingRad), s = std::sin(entHeadingRad);
        const float xs[2] = {lo.x, hi.x}, ys[2] = {lo.y, hi.y}, zs[2] = {lo.z, hi.z};
        for (int ix = 0; ix < 2; ++ix)
            for (int iy = 0; iy < 2; ++iy)
                for (int iz = 0; iz < 2; ++iz) {
                    const float lx = xs[ix], ly = ys[iy], lz = zs[iz];
                    corners.push_back(Vec3{ePos.x + lx * c - ly * s, ePos.y + lx * s + ly * c, ePos.z + lz});
                }
        out.targetRadius = 0.5f * std::sqrt((hi.x - lo.x) * (hi.x - lo.x) + (hi.y - lo.y) * (hi.y - lo.y) + (hi.z - lo.z) * (hi.z - lo.z));
    } else if (spec.kind == TargetSpec::BoneTarget) {
        boundsSource = "bone";
        const float r = 0.14f;
        for (int ix = -1; ix <= 1; ix += 2)
            for (int iy = -1; iy <= 1; iy += 2)
                for (int iz = -1; iz <= 1; iz += 2)
                    corners.push_back(Vec3{center.x + ix * r, center.y + iy * r, center.z + iz * r});
        out.targetRadius = r;
    } else {
        boundsSource = "point";
        out.targetRadius = 0.1f;
    }

    float csx = 0, csy = 0;
    bool centerInFront = false, usedNative = false;
    const bool centerOn = projectWorldPoint(center, camPos, camRotDeg, fovDeg, csx, csy, centerInFront, usedNative);

    float minX = 1e9f, minY = 1e9f, maxX = -1e9f, maxY = -1e9f;
    int cornersInFront = 0, cornersOn = 0;
    for (const Vec3& pt : corners) {
        float px = 0, py = 0;
        bool ptInFront = false, ptNative = false;
        const bool on = projectWorldPoint(pt, camPos, camRotDeg, fovDeg, px, py, ptInFront, ptNative);
        if (ptNative) usedNative = true;
        if (ptInFront) {
            ++cornersInFront;
            minX = std::min(minX, px);
            minY = std::min(minY, py);
            maxX = std::max(maxX, px);
            maxY = std::max(maxY, py);
        }
        if (on) ++cornersOn;
    }

    float visMinX = 0, visMinY = 0, visMaxX = 0, visMaxY = 0;
    float widthFrac = 0, heightFrac = 0, areaFrac = 0;
    bool bboxOverlaps = false;
    if (cornersInFront > 0) {
        visMinX = std::max(0.0f, std::min(1.0f, minX));
        visMinY = std::max(0.0f, std::min(1.0f, minY));
        visMaxX = std::max(0.0f, std::min(1.0f, maxX));
        visMaxY = std::max(0.0f, std::min(1.0f, maxY));
        widthFrac = std::max(0.0f, visMaxX - visMinX);
        heightFrac = std::max(0.0f, visMaxY - visMinY);
        areaFrac = widthFrac * heightFrac;
        bboxOverlaps = widthFrac > 0.0f && heightFrac > 0.0f;
    }

    const bool onScreen = centerOn || cornersOn > 0 || bboxOverlaps;
    const bool fullyInFrame = !corners.empty() ? (cornersOn == int(corners.size())) : centerOn;
    const float distM = dist3(camPos, center);

    Json rep = Json::object()
                   .set("onScreen", onScreen)
                   .set("centerOnScreen", centerOn)
                   .set("fullyInFrame", fullyInFrame)
                   .set("inFrontOfCamera", centerInFront || cornersInFront > 0)
                   .set("positionLabel", classifyScreenPos(centerInFront, csx, csy))
                   .set("distanceM", std::round(distM * 100.0) / 100.0)
                   .set("boundsSource", boundsSource)
                   .set("projectionMethod", usedNative ? "GET_SCREEN_COORD_FROM_WORLD_COORD" : "camera_math_fallback");
    if (centerInFront) {
        rep.set("center", Json::array().push(std::round(csx * 10000.0) / 10000.0).push(std::round(csy * 10000.0) / 10000.0));
    }
    if (!corners.empty()) {
        rep.set("cornersOnScreen", cornersOn)
            .set("cornersTotal", int(corners.size()))
            .set("widthFraction", std::round(widthFrac * 10000.0) / 10000.0)
            .set("heightFraction", std::round(heightFrac * 10000.0) / 10000.0)
            .set("frameCoverage", std::round(areaFrac * 10000.0) / 10000.0);
        if (cornersInFront > 0) {
            rep.set("bounds", Json::object()
                                  .set("minX", std::round(visMinX * 10000.0) / 10000.0)
                                  .set("minY", std::round(visMinY * 10000.0) / 10000.0)
                                  .set("maxX", std::round(visMaxX * 10000.0) / 10000.0)
                                  .set("maxY", std::round(visMaxY * 10000.0) / 10000.0));
        }
    } else {
        rep.set("frameCoverage", 0.0);
    }
    out.report = std::move(rep);
    return true;
}

void applyOcclusionResult(Json& report, std::vector<std::string>& warnings, const Json& rcRes, const std::string& rcErr,
                          const FramingBase& base) {
    if (!rcErr.empty() || !rcRes.isObj() || !rcRes.boolean("ok", false)) {
        const std::string why = !rcErr.empty() ? rcErr : rcRes.str("reason", "world.raycast returned an error");
        report.set("occlusionChecked", false).set("occluded", Json()).set("occlusionNote", "occlusion not checked: " + why);
        warnings.push_back("occlusion not checked: " + why);
        return;
    }
    const Json* v = rcRes.get("value");
    if (!v || !v->isObj()) v = &rcRes;
    const bool hit = v->boolean("hit", v->boolean("didHit", false));
    if (!hit && !v->boolean("collisionLoaded", true)) {
        report.set("occlusionChecked", false).set("occluded", Json()).set("occlusionNote", "occlusion not checked: collision unloaded");
        return;
    }
    if (!hit) {
        report.set("occlusionChecked", true).set("occluded", false);
        return;
    }
    Ent hitEnt{};
    std::string ig;
    const bool hasHitEnt = parseReqEnt(*v, "entity", hitEnt, ig) || parseReqEnt(*v, "hitEntity", hitEnt, ig);
    if (hasHitEnt && base.targetEnt.valid() && hitEnt == base.targetEnt) {
        report.set("occlusionChecked", true).set("occluded", false).set("occlusionNote", "ray hit target entity directly");
        return;
    }
    Vec3 hitPos{};
    const bool hasHitPos = parseReqVec3(*v, "pos", hitPos, ig) || parseReqVec3(*v, "endCoords", hitPos, ig) ||
                           parseReqVec3(*v, "hitPos", hitPos, ig);
    if (hasHitPos && dist3(hitPos, base.targetCenter) <= 0.05f) {
        report.set("occlusionChecked", true).set("occluded", false).set("occlusionNote", "ray reached target bounding region");
        return;
    }
    report.set("occlusionChecked", true).set("occluded", true);
    if (hasHitEnt) report.set("occluder", ledgerIdOf(hitEnt));
    if (hasHitPos) report.set("occlusionHitPos", vec3Json(hitPos));
}

struct CamApplySpec {
    Vec3 pos{};
    bool hasPos = false;
    TargetSpec target{};
    Vec3 rotDeg{};
    bool hasRot = false;
    float fov = 50.0f;
    bool hasFov = false;
    float roll = 0.0f;
    bool hasRoll = false;
    std::vector<std::string> warnings;
    Json clamped = Json::object();
    bool hasClamped = false;
};

void applyPoseToLiveCam(CamApplySpec spec) {
    if (!spec.hasRot && spec.target.kind == TargetSpec::None && (spec.hasRoll || spec.hasPos)) {
        if (g_camDir.pointing) {
            spec.target.point = g_camDir.lastTarget;
            spec.target.ent = g_camDir.lastTargetEnt;
            spec.target.offset = g_camDir.lastTargetOffset;
            spec.target.boneId = g_camDir.lastTargetBone;
            spec.target.kind = !spec.target.ent.valid() ? TargetSpec::Point :
                spec.target.boneId >= 0 ? TargetSpec::BoneTarget : TargetSpec::EntityTarget;
        } else if (spec.hasRoll) {
            spec.rotDeg = g_camDir.lastRotDeg;
            spec.hasRot = true;
        }
    }
    const int cid = g_camDir.camId;
    if (cid < 0) return;

    Vec3 pos = spec.hasPos ? spec.pos : g_camDir.lastPos;
    float fov = spec.hasFov ? spec.fov : g_camDir.lastFov;
    float roll = spec.hasRoll ? spec.roll : g_camDir.lastRoll;

    if (spec.hasPos) {
        uint64_t c0 = 0, c1 = 0;
        packVec3(pos, c0, c1);
        uint64_t posA[4] = {uint64_t(cid), c0, c1, 0};
        callVoid(b1794606036::nat::kSetCamCoord, posA, 4);
        g_camDir.lastPos = pos;
    }
    if (spec.hasFov) {
        uint64_t fovA[2] = {uint64_t(cid), fCell(fov)};
        callVoid(b1794606036::nat::kSetCamFov, fovA, 2);
        g_camDir.lastFov = fov;
        g_camDir.fovApplied = true;
    }
    g_camDir.lastRoll = roll;

    if (spec.hasRot) {
        if (hasNative(kNatStopCamPointing)) {
            uint64_t a[1] = {uint64_t(cid)};
            callVoid(kNatStopCamPointing, a, 1);
        }
        Vec3 rotDeg = spec.rotDeg;
        if (spec.hasRoll) rotDeg.y = roll;
        Vec3 rotRad{rotDeg.x * kDegToRad, rotDeg.y * kDegToRad, rotDeg.z * kDegToRad};
        uint64_t rc0 = 0, rc1 = 0;
        packVec3(rotRad, rc0, rc1);
        uint64_t rotA[5] = {uint64_t(cid), rc0, rc1, 2, 1};
        if (hasNative(b1794606036::nat::kSetCamRot)) callVoid(b1794606036::nat::kSetCamRot, rotA, 5);
        g_camDir.lastRotDeg = rotDeg;
        g_camDir.lastRoll = rotDeg.y;
        g_camDir.pointing = false;
        g_camDir.lastTargetEnt = Ent{};
        g_camDir.lastTargetBone = -1;
    } else if (spec.target.kind != TargetSpec::None) {
        Vec3 tgtWorld{};
        if (!resolveTargetWorldPos(spec.target, tgtWorld)) return;
        g_camDir.lastTarget = tgtWorld;
        g_camDir.lastTargetEnt = spec.target.ent;
        g_camDir.lastTargetBone = spec.target.kind == TargetSpec::BoneTarget ? spec.target.boneId : -1;
        g_camDir.lastTargetOffset = spec.target.offset;
        g_camDir.lastRotDeg = lookAtRotDeg(pos, tgtWorld, roll);

        // When non-zero roll is requested, compute look-at orientation with roll via SET_CAM_ROT (POINT_CAM_AT_* zeros roll).
        if (std::fabs(roll) > 0.01f && hasNative(b1794606036::nat::kSetCamRot)) {
            if (hasNative(kNatStopCamPointing)) {
                uint64_t a[1] = {uint64_t(cid)};
                callVoid(kNatStopCamPointing, a, 1);
            }
            Vec3 rotRad{g_camDir.lastRotDeg.x * kDegToRad, g_camDir.lastRotDeg.y * kDegToRad, g_camDir.lastRotDeg.z * kDegToRad};
            uint64_t rc0 = 0, rc1 = 0;
            packVec3(rotRad, rc0, rc1);
            uint64_t rotA[5] = {uint64_t(cid), rc0, rc1, 2, 1};
            callVoid(b1794606036::nat::kSetCamRot, rotA, 5);
            g_camDir.pointing = true;
        } else if (spec.target.kind == TargetSpec::BoneTarget && entityExists(spec.target.ent) &&
                   entityKind(spec.target.ent) == "ped" && hasNative(kNatPointCamAtPedBone)) {
            uint64_t oc0 = 0, oc1 = 0;
            packVec3(spec.target.offset, oc0, oc1);
            uint64_t ptA[7] = {uint64_t(cid), spec.target.ent.a, spec.target.ent.b, uint64_t(spec.target.boneId), oc0, oc1, 1};
            callVoid(kNatPointCamAtPedBone, ptA, 7);
            g_camDir.pointing = true;
        } else if (spec.target.kind == TargetSpec::EntityTarget && entityExists(spec.target.ent) &&
                   hasNative(b1794606036::nat::kPointCamAtEntity)) {
            uint64_t oc0 = 0, oc1 = 0;
            packVec3(spec.target.offset, oc0, oc1);
            uint64_t ptA[6] = {uint64_t(cid), spec.target.ent.a, spec.target.ent.b, oc0, oc1, 1};
            callVoid(b1794606036::nat::kPointCamAtEntity, ptA, 6);
            g_camDir.pointing = true;
        } else if (hasNative(b1794606036::nat::kPointCamAtCoord)) {
            uint64_t tc0 = 0, tc1 = 0;
            packVec3(tgtWorld, tc0, tc1);
            uint64_t ptA[3] = {uint64_t(cid), tc0, tc1};
            callVoid(b1794606036::nat::kPointCamAtCoord, ptA, 3);
            g_camDir.pointing = true;
        }
    }
    syncLegacyCamMirror();
}

struct CamAsyncState {
    std::string opName;
    int connId = -1;
    uint64_t connGen = 0;
    CamApplySpec spec;
    bool createdFresh = false;
    int candidateIdx = 0;
    double candidateStartMs = 0;
    double totalStartMs = 0;
    int frames = 0;
    bool checkFraming = false;
};

Json startCameraApplyAsync(const std::string& opName, const Json& req, int connId, uint64_t connGen,
                           CamApplySpec spec, bool checkFraming) {
    auto st = std::make_shared<CamAsyncState>();
    st->opName = opName;
    st->connId = connId;
    st->connGen = connGen;
    st->spec = std::move(spec);
    st->checkFraming = checkFraming;
    st->totalStartMs = nowMs();

    const bool alreadyLive = g_camDir.camId >= 0 && camExistsNative(g_camDir.camId);
    if (!alreadyLive) {
        if (g_camDir.camId >= 0) destroySingleCam(g_camDir.camId);
        const uint32_t h0 = joaat("DEFAULT_SCRIPTED_CAMERA");
        if (createCandidateCam(h0) < 0) {
            const uint32_t h1 = joaat("DEFAULT_SCRIPTED_FLY_CAMERA");
            st->candidateIdx = 1;
            if (createCandidateCam(h1) < 0) {
                destroyAllDirectorCams();
                return envelope("failed", "engine.camera", "camera",
                                Json::object().set("rendering", false).set("ownedCamCount", 0), {}, {},
                                "script camera creation returned invalid handle (never falling back to moving the player)");
            }
        }
        st->createdFresh = true;
        applyPoseToLiveCam(st->spec);
        enableScriptCamRendering();
        st->candidateStartMs = nowMs();
    } else {
        // Modify the existing camera in place (same camId, zero recreation).
        applyPoseToLiveCam(st->spec);
        enableScriptCamRendering();
        st->candidateStartMs = nowMs();
    }

    AsyncOp aop;
    aop.op = opName;
    aop.provider = "engine.camera";
    aop.target = "camera";
    aop.connId = connId;
    aop.connGen = connGen;
    aop.step = [st, revision = ++cameraRevision](AsyncOp& self, double) -> bool {
        if (revision != cameraRevision)
            return finishOperation(self, envelope("failed", "engine.camera", "camera", {}, {}, {}, "camera released or superseded"));
        ++st->frames;
        // Always settle across at least one game frame before reading back state.
        if (st->frames < 2) return false;

        const bool rend = camRenderingNative(g_camDir.camId);
        const double elapsedCand = nowMs() - st->candidateStartMs;

        if (!rend && st->createdFresh) {
            if (elapsedCand < kCamCandidateWaitMs) return false;
            if (st->candidateIdx == 0) {
                // Candidate 0 did not render: destroy it cleanly (zero leak!) before trying candidate 1.
                destroySingleCam(g_camDir.camId);
                st->candidateIdx = 1;
                const uint32_t h1 = joaat("DEFAULT_SCRIPTED_FLY_CAMERA");
                if (createCandidateCam(h1) >= 0) {
                    applyPoseToLiveCam(st->spec);
                    enableScriptCamRendering();
                    st->candidateStartMs = nowMs();
                    return false;
                }
            }
        } else if (!rend && !st->createdFresh && elapsedCand < 250.0) {
            return false;
        }

        Json fresh = camDirectorReadFresh();
        fresh.set("reused", !st->createdFresh)
            .set("waitedFrames", st->frames)
            .set("waitedMs", std::floor(nowMs() - st->totalStartMs));
        if (st->spec.hasClamped) fresh.set("clamped", st->spec.clamped);

        std::vector<std::string> warnings = st->spec.warnings;
        if (!rend) {
            warnings.push_back("camera created and activated, but IS_CAM_RENDERING remained false after waiting " +
                               std::to_string(st->frames) + " frame(s)");
        }
        if (st->checkFraming && st->spec.target.kind != TargetSpec::None) {
            FramingBase fb;
            std::string fErr;
            if (computeFramingProjection(st->spec.target, fb, fErr)) {
                if (!isRuntimeOp("world.raycast")) {
                    fb.report.set("occlusionChecked", false)
                        .set("occluded", Json())
                        .set("occlusionNote", "occlusion not checked: world.raycast is not present in this build");
                    warnings.push_back("occlusion not checked (world.raycast not available)");
                } else {
                    Json probe = Json::object().set("from", vec3Json(fb.camPos)).set("to", vec3Json(fb.targetCenter));
                    if (fb.targetEnt.valid()) probe.set("ignore", entStr(fb.targetEnt));
                    Json ray = dispatchRuntimeOp("world.raycast", probe, st->connId, st->connGen, fErr);
                    applyOcclusionResult(fb.report, warnings, ray, fErr, fb);
                }
                fresh.set("framing", std::move(fb.report));
            }
        }
        std::string whyRead;
        Vec3 actual{}, angles{};
        const auto& s = st->spec;
        bool matched = rend && fresh.boolean("poseRead", false) && parseReqVec3(fresh, "pos", actual, whyRead) &&
            parseReqVec3(fresh, "rot", angles, whyRead) &&
            (!s.hasPos || dist3(s.pos, actual) < 0.05f) &&
            (!s.hasFov || std::fabs(fresh.num("fov", 0) - s.fov) < 0.1) &&
            (!s.hasRoll || std::fabs(wrapDeg180(angles.y - s.roll)) < 0.5f) &&
            (!s.hasRot || (std::fabs(wrapDeg180(angles.x - s.rotDeg.x)) < 0.5f &&
                           std::fabs(wrapDeg180(angles.z - s.rotDeg.z)) < 0.5f));
        if (s.target.kind != TargetSpec::None) {
            Vec3 target{};
            matched = matched && resolveTargetWorldPos(s.target, target);
            Vec3 want = lookAtRotDeg(actual, target);
            matched = matched && std::fabs(angles.x - want.x) < 2 && std::fabs(wrapDeg180(angles.z - want.z)) < 2;
        }
        if (!matched) warnings.push_back("requested pose or rendering not confirmed by readback");
        if (st->candidateIdx) warnings.push_back("used DEFAULT_SCRIPTED_FLY_CAMERA fallback");
        return finishOperation(self, envelope(matched ? "verified" : "partial", "engine.camera", "camera",
                                              std::move(fresh),
                                              Json::object()
                                                  .set("method", "IS_CAM_RENDERING + native readback across frames")
                                                  .set("framesWaited", st->frames),
                                              std::move(warnings)));
    };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.camera", "camera", Json::object().set("operationId", opId));
    }
    return Json::object().set("_asyncOpId", opId);
}

}  // namespace

int resolvePedBoneId(const Json& spec, int fallback) {
    if (spec.isNum()) return int(spec.n);
    if (spec.isStr()) {
        const std::string s = lowerStr(spec.s);
        if (s == "head" || s == "skel_head") return 21030;
        if (s == "neck" || s == "skel_neck_1") return 39317;
        if (s == "chest" || s == "spine3" || s == "skel_spine3") return 24818;
        if (s == "spine" || s == "spine2" || s == "skel_spine2") return 24817;
        if (s == "pelvis" || s == "root" || s == "skel_pelvis") return 11816;
        if (s == "lefthand" || s == "lhand" || s == "skel_l_hand") return 18905;
        if (s == "righthand" || s == "rhand" || s == "skel_r_hand") return 57005;
        uint64_t num = 0;
        if (parseCell(spec.s, num)) return int(num);
        return int(joaat(spec.s.c_str()));
    }
    return fallback;
}

bool readEntityBoneWorldPos(Ent ent, int boneId, Vec3 offset, Vec3& out) {
    if (!entityExists(ent)) return false;
    if (entityKind(ent) == "ped" && hasNative(kNatGetPedBoneCoords)) {
        uint64_t oc0 = 0, oc1 = 0;
        packVec3(offset, oc0, oc1);
        uint64_t a[5] = {ent.a, ent.b, uint64_t(boneId), oc0, oc1};
        if (callVec3(kNatGetPedBoneCoords, a, 5, &out)) return true;
    }
    if (hasNative(kNatGetWorldPositionOfEntityBone)) {
        int boneIdx = boneId;
        if (entityKind(ent) == "ped" && hasNative(kNatGetPedBoneIndex)) {
            int64_t idx = -1;
            uint64_t a[3] = {ent.a, ent.b, uint64_t(boneId)};
            if (callInt(kNatGetPedBoneIndex, a, 3, &idx) && idx >= 0) boneIdx = int(idx);
        } else if (hasNative(kNatGetEntityBoneIndexByName) && boneId > 4096) {
            int64_t idx = -1;
            uint64_t a[3] = {ent.a, ent.b, uint64_t(uint32_t(boneId))};
            if (callInt(kNatGetEntityBoneIndexByName, a, 3, &idx) && idx >= 0) boneIdx = int(idx);
        }
        uint64_t a[3] = {ent.a, ent.b, uint64_t(boneIdx)};
        if (callVec3(kNatGetWorldPositionOfEntityBone, a, 3, &out)) {
            out.x += offset.x;
            out.y += offset.y;
            out.z += offset.z;
            return true;
        }
    }
    return false;
}

Vec3 lookAtRotDeg(Vec3 from, Vec3 to, float rollDeg) {
    const float dx = to.x - from.x;
    const float dy = to.y - from.y;
    const float dz = to.z - from.z;
    const float len = std::sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-5f) return Vec3{0.0f, rollDeg, 0.0f};
    const float pitchDeg = std::asin(std::max(-1.0f, std::min(1.0f, dz / len))) * kRadToDeg;
    const float yawDeg = std::atan2(-dx, dy) * kRadToDeg;
    return Vec3{pitchDeg, rollDeg, wrapDeg180(yawDeg)};
}

bool cameraAvailable(std::string* why) {
    if (const SimAdapterV1* sim = simAdapter()) {
        const bool ok = sim->cam_supported && sim->cam_supported() != 0;
        if (!ok && why) *why = "simulated camera disabled";
        return ok;
    }
    const bool ok = hasNative(b1794606036::nat::kCreateCamera) &&
                    hasNative(b1794606036::nat::kSetCamCoord) &&
                    hasNative(b1794606036::nat::kRenderScriptCams) &&
                    hasNative(b1794606036::nat::kDestroyCam);
    if (!ok && why) *why = "script camera natives absent in this build";
    return ok;
}

void cameraForceReleaseAll() { destroyAllDirectorCams(); }
bool cameraDirected() { return g_camDir.leaseHeld || g_camDir.camId >= 0; }

void cameraReleaseForConn(int connId, uint64_t connGen) {
    if ((g_camDir.leaseHeld || g_camDir.camId >= 0) && g_camDir.connId == connId && g_camDir.connGen == connGen) {
        destroyAllDirectorCams();
    }
}

bool camDirectorEnsure(int connId, uint64_t connGen, const std::string& owner, std::string& err) {
    std::string why;
    if (!cameraAvailable(&why)) { err = why; return false; }
    std::string conflict;
    if (!acquireCamLease(connId, connGen, owner, conflict)) { err = conflict; return false; }
    if (g_camDir.camId < 0 || !camExistsNative(g_camDir.camId)) {
        if (g_camDir.camId >= 0) destroySingleCam(g_camDir.camId);
        if (createCandidateCam(joaat("DEFAULT_SCRIPTED_CAMERA")) < 0 &&
            createCandidateCam(joaat("DEFAULT_SCRIPTED_FLY_CAMERA")) < 0) {
            destroyAllDirectorCams();
            err = "script camera creation failed";
            return false;
        }
        enableScriptCamRendering();
    }
    return true;
}

bool camDirectorTryFallback() {
    if (g_camDir.camId < 0) return false;
    const uint32_t flyHash = joaat("DEFAULT_SCRIPTED_FLY_CAMERA");
    if (g_camDir.camHash == flyHash) return false;
    destroySingleCam(g_camDir.camId);
    if (createCandidateCam(flyHash) < 0) return false;
    enableScriptCamRendering();
    return true;
}

bool camDirectorApplyPose(Vec3 pos, bool useTarget, Vec3 targetPos, Vec3 rotDeg, float fovDeg, float rollDeg,
                          bool* clampedFov) {
    const int cid = g_camDir.camId;
    if (cid < 0 || !camExistsNative(cid)) return false;

    const float fov = clampCamF(fovDeg, kCamMinFov, kCamMaxFov, clampedFov);

    uint64_t c0 = 0, c1 = 0;
    packVec3(pos, c0, c1);
    uint64_t posA[4] = {uint64_t(cid), c0, c1, 0};
    callVoid(b1794606036::nat::kSetCamCoord, posA, 4);
    g_camDir.lastPos = pos;

    if (!g_camDir.fovApplied || std::fabs(fov - g_camDir.lastFov) > 1e-3f) {
        uint64_t fovA[2] = {uint64_t(cid), fCell(fov)};
        callVoid(b1794606036::nat::kSetCamFov, fovA, 2);
        g_camDir.lastFov = fov;
        g_camDir.fovApplied = true;
    }
    g_camDir.lastRoll = rollDeg;

    const CamCaps& caps = camCaps();
    if (!useTarget) {
        if (g_camDir.pointing && caps.stopCamPointing) {
            uint64_t a[1] = {uint64_t(cid)};
            callVoid(kNatStopCamPointing, a, 1);
        }
        rotDeg.y = rollDeg;
        const Vec3 rotRad{rotDeg.x * kDegToRad, rotDeg.y * kDegToRad, rotDeg.z * kDegToRad};
        uint64_t rc0 = 0, rc1 = 0;
        packVec3(rotRad, rc0, rc1);
        uint64_t rotA[5] = {uint64_t(cid), rc0, rc1, 2, 1};
        if (caps.setCamRot) callVoid(b1794606036::nat::kSetCamRot, rotA, 5);
        g_camDir.lastRotDeg = rotDeg;
        g_camDir.pointing = false;
        g_camDir.lastTargetEnt = Ent{};
        g_camDir.lastTargetBone = -1;
    } else {
        g_camDir.lastTarget = targetPos;
        g_camDir.lastTargetEnt = Ent{};
        g_camDir.lastTargetBone = -1;
        g_camDir.lastTargetOffset = Vec3{};
        g_camDir.lastRotDeg = lookAtRotDeg(pos, targetPos, rollDeg);
        if (std::fabs(rollDeg) > 0.01f && caps.setCamRot) {
            if (g_camDir.pointing && caps.stopCamPointing) {
                uint64_t a[1] = {uint64_t(cid)};
                callVoid(kNatStopCamPointing, a, 1);
            }
            const Vec3 rotRad{g_camDir.lastRotDeg.x * kDegToRad, g_camDir.lastRotDeg.y * kDegToRad, g_camDir.lastRotDeg.z * kDegToRad};
            uint64_t rc0 = 0, rc1 = 0;
            packVec3(rotRad, rc0, rc1);
            uint64_t rotA[5] = {uint64_t(cid), rc0, rc1, 2, 1};
            callVoid(b1794606036::nat::kSetCamRot, rotA, 5);
            g_camDir.pointing = true;
        } else if (caps.pointCamAtCoord) {
            uint64_t tc0 = 0, tc1 = 0;
            packVec3(targetPos, tc0, tc1);
            uint64_t ptA[3] = {uint64_t(cid), tc0, tc1};
            callVoid(b1794606036::nat::kPointCamAtCoord, ptA, 3);
            g_camDir.pointing = true;
        }
    }
    syncLegacyCamMirror();
    return true;
}

bool camDirectorApplyPointAtEntity(Vec3 pos, Ent targetEnt, Vec3 offset, int boneId, float fovDeg, float rollDeg,
                                   bool* clampedFov) {
    if (g_camDir.camId < 0 || !camExistsNative(g_camDir.camId)) return false;
    Vec3 targetPos{};
    if (boneId >= 0) {
        if (!readEntityBoneWorldPos(targetEnt, boneId, offset, targetPos)) return false;
    } else {
        if (!entityExists(targetEnt)) return false;
        uint64_t a3[3] = {targetEnt.a, targetEnt.b, 0};
        if (!callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &targetPos)) return false;
        targetPos.x += offset.x;
        targetPos.y += offset.y;
        targetPos.z += offset.z;
    }
    if (!camDirectorApplyPose(pos, true, targetPos, Vec3{}, fovDeg, rollDeg, clampedFov)) return false;
    g_camDir.lastTargetEnt = targetEnt;
    g_camDir.lastTargetBone = boneId;
    g_camDir.lastTargetOffset = offset;
    return true;
}

void camDirectorReleaseIfOwner(const std::string& owner) {
    if (g_camDir.leaseHeld && g_camDir.leaseOwner == owner) destroyAllDirectorCams();
}

int camDirectorHandle() { return g_camDir.camId; }
bool camDirectorIsRendering() { return camRenderingNative(g_camDir.camId); }

Json camDirectorReadFresh() {
    const int cid = g_camDir.camId;
    const bool exists = cid >= 0 && camExistsNative(cid);
    const bool rend = exists && camRenderingNative(cid);
    bool activeNative = false;
    if (exists && hasNative(kNatIsCamActive)) {
        uint64_t a[1] = {uint64_t(cid)};
        callBool(kNatIsCamActive, a, 1, &activeNative);
    }
    Vec3 pos{}, rotDeg{};
    float fov = g_camDir.lastFov;
    const PoseRead read = readRenderedCamPose(pos, rotDeg, fov);

    Json out = Json::object()
                   .set("active", exists && (activeNative || rend))
                   .set("exists", exists)
                   .set("camId", exists ? cid : -1)
                   .set("rendering", rend)
                   .set("leaseHeld", g_camDir.leaseHeld)
                   .set("leaseOwner", g_camDir.leaseOwner)
                   .set("heldBy", g_camDir.leaseHeld ? Json(runtimeWho(g_camDir.connId, g_camDir.connGen)) : Json())
                   .set("ownedCamCount", int(g_camDir.ownedCams.size()))
                   .set("poseRead", read.complete())
                   .set("pos", read.pos ? vec3Json(pos) : Json())
                   .set("rot", read.rot ? vec3Json(rotDeg) : Json())
                   .set("fov", read.fov ? Json(std::round(fov * 100.0) / 100.0) : Json())
                   .set("roll", read.rot ? Json(std::round(rotDeg.y * 100.0) / 100.0) : Json());
    if (g_camDir.pointing) {
        TargetSpec target;
        target.ent = g_camDir.lastTargetEnt;
        target.offset = g_camDir.lastTargetOffset;
        target.boneId = g_camDir.lastTargetBone;
        target.kind = target.boneId >= 0 ? TargetSpec::BoneTarget : TargetSpec::EntityTarget;
        Vec3 point = g_camDir.lastTarget;
        const bool resolved = !target.ent.valid() || resolveTargetWorldPos(target, point);
        out.set("mode", "lookAt").set("target", resolved ? vec3Json(point) : Json());
        if (g_camDir.lastTargetEnt.valid()) out.set("targetEntity", ledgerIdOf(g_camDir.lastTargetEnt));
        if (g_camDir.lastTargetBone >= 0) out.set("targetBone", g_camDir.lastTargetBone);
    } else if (exists) {
        out.set("mode", "rotation");
    }
    return out;
}

Json opCameraAcquire(const Json& req, int connId, uint64_t connGen, std::string& /*err*/) {
    std::string why;
    if (!cameraAvailable(&why)) return envelope("unsupported", "engine.camera", "camera", {}, {}, {}, why);
    std::string conflict;
    const std::string owner = req.str("owner", "camera");
    if (!acquireCamLease(connId, connGen, owner, conflict)) {
        return envelope("refused", "engine.camera", "camera", {}, {}, {}, conflict);
    }
    return envelope("verified", "engine.camera", "camera",
                    Json::object()
                        .set("acquired", true)
                        .set("leaseOwner", g_camDir.leaseOwner)
                        .set("camId", g_camDir.camId)
                        .set("rendering", camRenderingNative(g_camDir.camId)));
}

Json opCameraSet(const Json& req, int connId, uint64_t connGen, std::string& err) {
    std::string why;
    if (!cameraAvailable(&why)) {
        return envelope("unsupported", "engine.camera", "camera", Json::object().set("rendering", false), {}, {}, why);
    }
    CamApplySpec spec;
    if (req.has("pos")) {
        if (!parseReqVec3(req, "pos", spec.pos, err)) return {};
        spec.hasPos = true;
    } else if (g_camDir.camId < 0) {
        // Default initial position to current rendered/gameplay camera if none exists yet.
        Vec3 curPos{}, curRot{};
        float curFov = 50.0f;
        readRenderedCamPose(curPos, curRot, curFov);
        spec.pos = curPos;
        spec.hasPos = true;
    }
    if (req.has("fov")) {
        bool clamped = false;
        const float rawFov = float(req.num("fov", 50.0));
        spec.fov = clampCamF(rawFov, kCamMinFov, kCamMaxFov, &clamped);
        spec.hasFov = true;
        if (clamped) {
            spec.hasClamped = true;
            spec.clamped.set("fov", Json::object().set("requested", rawFov).set("used", spec.fov));
            spec.warnings.push_back("fov clamped to [" + std::to_string(int(kCamMinFov)) + ", " + std::to_string(int(kCamMaxFov)) + "] degrees");
        }
    }
    if (req.has("roll")) {
        spec.roll = float(req.num("roll", 0.0));
        spec.hasRoll = true;
    }
    if (req.has("rot") && req.has("target")) {
        err = "camera.set: give \"target\" or \"rot\", not both";
        return {};
    }
    if (req.has("rot")) {
        if (!parseReqVec3(req, "rot", spec.rotDeg, err)) return {};
        spec.hasRot = true;
        if (!spec.hasRoll) {
            spec.roll = spec.rotDeg.y;
            spec.hasRoll = true;
        }
    } else if (req.has("target")) {
        if (!parseTargetSpec(req, "target", spec.target, err)) return {};
    } else if (g_camDir.camId < 0) {
        Vec3 curPos{}, curRot{};
        float curFov = 50.0f;
        readRenderedCamPose(curPos, curRot, curFov);
        spec.rotDeg = curRot;
        if (spec.hasRoll) spec.rotDeg.y = spec.roll;
        spec.hasRot = true;
    }
    const bool wantFraming = req.boolean("frame", spec.target.kind != TargetSpec::None);
    std::string conflict;
    if (!acquireCamLease(connId, connGen, req.str("owner", ""), conflict)) {
        return envelope("refused", "engine.camera", "camera", Json::object().set("rendering", false), {}, {}, conflict);
    }
    return startCameraApplyAsync("camera.set", req, connId, connGen, std::move(spec), wantFraming);
}

Json opCameraLookAt(const Json& req, int connId, uint64_t connGen, std::string& err) {
    std::string why;
    if (!cameraAvailable(&why)) {
        return envelope("unsupported", "engine.camera", "camera",
                        Json::object().set("rendering", false), {}, {}, why);
    }
    TargetSpec target;
    if (!parseTargetSpec(req, "target", target, err) || target.kind == TargetSpec::None) {
        if (err.empty()) err = "camera.lookAt: \"target\" required (entity, { entity, bone }, or [x, y, z])";
        return {};
    }
    if (target.kind == TargetSpec::EntityTarget && !target.hasOffset) {
        target.offset = Vec3{0.0f, 0.0f, float(req.num("lookZOffset", 0.4))};
        target.hasOffset = true;
    }

    Vec3 targetWorld{};
    float targetHeadingRad = 0.0f;
    bool haveHeading = false;
    if (!resolveTargetWorldPos(target, targetWorld, &targetHeadingRad, &haveHeading)) {
        err = "camera.lookAt: target could not be resolved";
        return {};
    }

    CamApplySpec spec;
    spec.target = target;
    spec.hasPos = true;
    if (req.has("pos")) {
        if (!parseReqVec3(req, "pos", spec.pos, err)) return {};
    } else {
        bool distClamped = false;
        const float rawDist = float(req.num("distance", 3.5));
        const float dist = clampCamF(rawDist, kCamMinDist, kCamMaxDist, &distClamped);
        if (distClamped) {
            spec.hasClamped = true;
            spec.clamped.set("distance", Json::object().set("requested", rawDist).set("used", dist));
            spec.warnings.push_back("distance clamped to [" + std::to_string(kCamMinDist) + ", " + std::to_string(kCamMaxDist) + "] m");
        }
        const float height = float(req.num("height", 0.6));
        const float angleDeg = float(req.num("angleDeg", 0.0));
        // angleDeg is measured counter-clockwise from the target's own heading (0 = in front of target looking back at it).
        const float ang = (haveHeading ? targetHeadingRad : 0.0f) + angleDeg * kDegToRad;
        spec.pos.x = targetWorld.x - std::sin(ang) * dist;
        spec.pos.y = targetWorld.y + std::cos(ang) * dist;
        spec.pos.z = targetWorld.z + height;
    }

    bool fovClamped = false;
    const float rawFov = float(req.num("fov", 50.0));
    spec.fov = clampCamF(rawFov, kCamMinFov, kCamMaxFov, &fovClamped);
    spec.hasFov = true;
    if (fovClamped) {
        spec.hasClamped = true;
        spec.clamped.set("fov", Json::object().set("requested", rawFov).set("used", spec.fov));
        spec.warnings.push_back("fov clamped to [" + std::to_string(int(kCamMinFov)) + ", " + std::to_string(int(kCamMaxFov)) + "] degrees");
    }
    if (req.has("roll")) {
        spec.roll = float(req.num("roll", 0.0));
        spec.hasRoll = true;
    }

    std::string conflict;
    if (!acquireCamLease(connId, connGen, req.str("owner", ""), conflict)) {
        return envelope("refused", "engine.camera", "camera",
                        Json::object().set("rendering", false), {}, {}, conflict);
    }
    return startCameraApplyAsync("camera.lookAt", req, connId, connGen, std::move(spec), req.boolean("frame", true));
}

Json opCameraFrame(const Json& req, int connId, uint64_t connGen, std::string& err) {
    TargetSpec spec;
    if (!parseTargetSpec(req, "target", spec, err) || spec.kind == TargetSpec::None) {
        if (err.empty()) err = "camera.frame: \"target\" required (entity, { entity, bone }, or [x, y, z])";
        return {};
    }
    auto base = std::make_shared<FramingBase>();
    if (!computeFramingProjection(spec, *base, err)) return {};

    std::vector<std::string> warnings;
    if (!isRuntimeOp("world.raycast")) {
        base->report.set("occlusionChecked", false)
            .set("occluded", Json())
            .set("occlusionNote", "occlusion not checked: world.raycast is not present in this build");
        warnings.push_back("occlusion not checked (world.raycast not available)");
        return envelope("verified", "engine.camera", "camera", std::move(base->report),
                        Json::object().set("method", base->report.str("projectionMethod")), std::move(warnings));
    }

    Json rcReq = Json::object()
                     .set("from", vec3Json(base->camPos))
                     .set("to", vec3Json(base->targetCenter));
    std::string rcErr;
    if (base->targetEnt.valid()) rcReq.set("ignore", entStr(base->targetEnt));
    Json rcRes = dispatchRuntimeOp("world.raycast", rcReq, connId, connGen, rcErr);
    if (rcErr.empty() && rcRes.isObj() && !rcRes.str("_asyncOpId").empty()) {
        const std::string rcOpId = rcRes.str("_asyncOpId");
        AsyncOp aop;
        aop.op = "camera.frame";
        aop.provider = "engine.camera";
        aop.target = "camera";
        aop.connId = connId;
        aop.connGen = connGen;
        aop.step = [base, rcOpId](AsyncOp& self, double) -> bool {
            Json doneRes;
            std::string doneErr;
            if (!pollRuntimeOp(rcOpId, doneRes, doneErr)) return false;
            std::vector<std::string> warns;
            applyOcclusionResult(base->report, warns, doneRes, doneErr, *base);
            return finishOperation(self, envelope("verified", "engine.camera", "camera", std::move(base->report),
                                                  Json::object().set("method", base->report.str("projectionMethod") + " + world.raycast"),
                                                  std::move(warns)));
        };
        const std::string opId = operationStart(std::move(aop));
        if (req.boolean("async", false)) {
            return envelope("dispatched", "engine.camera", "camera", Json::object().set("operationId", opId));
        }
        return Json::object().set("_asyncOpId", opId);
    }

    applyOcclusionResult(base->report, warnings, rcRes, rcErr, *base);
    return envelope("verified", "engine.camera", "camera", std::move(base->report),
                    Json::object().set("method", base->report.str("projectionMethod") + " + world.raycast"),
                    std::move(warnings));
}

Json opCameraStatus(const Json& /*req*/, std::string& /*err*/) {
    Json fresh = camDirectorReadFresh();
    if (!fresh.boolean("poseRead", false))
        return envelope("partial", "engine.camera", "camera", std::move(fresh), {},
                        {"camera pose readback incomplete; unavailable components are null"});
    return envelope("verified", "engine.camera", "camera", std::move(fresh),
                    Json::object().set("method", "fresh native readback"));
}

Json opCameraRelease(const Json&, int connId, uint64_t connGen, std::string&) {
    if (g_camDir.leaseHeld && (g_camDir.connId != connId || g_camDir.connGen != connGen))
        return envelope("refused", "engine.camera", "camera", {}, {}, {}, cameraHeldBy(connId, connGen));
    const bool wasActive = g_camDir.leaseHeld || g_camDir.camId >= 0 || !g_camDir.ownedCams.empty();
    const int destroyedCount = int(g_camDir.ownedCams.size());
    destroyAllDirectorCams();
    return envelope("verified", "engine.camera", "camera",
                    Json::object()
                        .set("released", true)
                        .set("wasActive", wasActive)
                        .set("destroyedCount", destroyedCount)
                        .set("ownedCamCount", 0)
                        .set("rendering", false));
}

// POINT_CAM_AT_* follows the subject on its own. A rolled shot uses SET_CAM_ROT
// instead, and non-ped bones use a point, so refresh those aims as the subject moves.
static void tickDirectorAim(double deadline) {
    if (!g_camDir.pointing || !g_camDir.lastTargetEnt.valid() || nowMs() >= deadline) return;
    if (std::fabs(g_camDir.lastRoll) <= 0.01f) {
        if (g_camDir.lastTargetBone < 0 && hasNative(b1794606036::nat::kPointCamAtEntity)) return;
        if (g_camDir.lastTargetBone >= 0 && hasNative(kNatPointCamAtPedBone) &&
            entityKind(g_camDir.lastTargetEnt) == "ped") return;
    }
    CamApplySpec spec;
    spec.hasRoll = true;
    spec.roll = g_camDir.lastRoll;
    applyPoseToLiveCam(std::move(spec));
}

static const OpModule kCameraDirectorExtras{"engine.camera", cameraAvailable, {
    {"camera.set", opCameraSet, "pos: [x,y,z] m; target: entity|{entity,bone,offset}|[x,y,z]; rot: [pitch,roll,yaw] deg; fov: deg; roll: deg; frame: bool", "waits across frames until IS_CAM_RENDERING and reads back pose", true},
    {"camera.frame", opCameraFrame, "target: entity|{entity,bone,offset}|[x,y,z]", "projects center and 8 bounding corners via GET_SCREEN_COORD_FROM_WORLD_COORD and checks world.raycast when present", true},
}, {tickDirectorAim}};

}  // namespace ks
