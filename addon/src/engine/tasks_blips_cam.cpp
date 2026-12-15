// Auteur - Ped Tasks, Scenarios, Attachments, Map Blips, and Safe Camera Director.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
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
Json opPedHold(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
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
    return envelope("verified", "engine.tasks", ledgerIdOf(ped),
                    Json::object().set("held", true).set("frozen", freeze),
                    Json::object().set("method", "task-and-freeze"));
}

Json opPedRelease(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    uint64_t b0[3] = {ped.a, ped.b, 0};
    uint64_t b1[3] = {ped.a, ped.b, 1};
    callVoid(b1794606036::nat::kFreezeEntityPosition, b0, 3);
    callVoid(b1794606036::nat::kSetBlockingOfNonTempEvents, b0, 3);
    callVoid(b1794606036::nat::kSetPedKeepTask, b0, 3);
    callVoid(b1794606036::nat::kSetPedCanRagdoll, b1, 3);
    uint64_t clr[4] = {ped.a, ped.b, 0, 0};
    callVoid(b1794606036::nat::kClearPedTasks, clr, 4);
    return envelope("verified", "engine.tasks", ledgerIdOf(ped), Json::object().set("held", false));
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
    return envelope("verified", "engine.tasks", ledgerIdOf(ped), Json::object().set("stopped", true));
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
    uint64_t sa[3] = {veh.a, veh.b, uint64_t(int64_t(-1))};
    Ent drv{};
    callEnt(b1794606036::nat::kGetPedInVehicleSeat, sa, 3, &drv);
    return envelope(drv == ped ? "verified" : "dispatched", "engine.tasks", ledgerIdOf(ped),
                    Json::object().set("seated", drv == ped).set("speedKmh", speedMs * 3.6),
                    Json::object().set("method", "GET_PED_IN_VEHICLE_SEAT"));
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
    if (req.has("to")) parseReqVec3(req, "to", target, err);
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
    return envelope("dispatched", "engine.tasks", ledgerIdOf(ped),
                    Json::object().set("mode", req.str("mode", "circle")).set("altitude", altitude).set("speedKmh", speedMs * 3.6).set("lifted", liftIfGrounded && hag < 50.0f),
                    Json::object().set("method", "TASK_PLANE_MISSION"), std::move(warnings));
}

Json opPedBehavior(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.tasks", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    int applied = 0;
    if (req.has("ability")) {
        uint64_t a[3] = {ped.a, ped.b, uint64_t(int(req.num("ability", 2)))};
        callVoid(b1794606036::nat::kSetPedCombatAbility, a, 3);
        ++applied;
    }
    if (req.has("movement")) {
        uint64_t a[3] = {ped.a, ped.b, uint64_t(int(req.num("movement", 1)))};
        callVoid(b1794606036::nat::kSetPedCombatMovement, a, 3);
        ++applied;
    }
    if (req.has("range")) {
        uint64_t a[3] = {ped.a, ped.b, uint64_t(int(req.num("range", 2)))};
        callVoid(b1794606036::nat::kSetPedCombatRange, a, 3);
        ++applied;
    }
    if (req.has("targetLoss")) {
        uint64_t a[3] = {ped.a, ped.b, uint64_t(int(req.num("targetLoss", 1)))};
        callVoid(b1794606036::nat::kSetPedTargetLossResponse, a, 3);
        ++applied;
    }
    return envelope("verified", "engine.tasks", ledgerIdOf(ped), Json::object().set("applied", applied));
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

    bool fleeing = false;
    const bool readback = canReadFlee && callBool(b1794606036::nat::kIsPedFleeing, a2, 2, &fleeing);
    std::vector<std::string> warnings;
    if (applied < 3) warnings.push_back("only " + std::to_string(applied) + " of 3 calm natives are in this build or took the call");
    if (fleeing) warnings.push_back("the game still reports the ped fleeing in this frame; read ped.calm again, or pass clearTasks: true");
    const char* state = applied == 0 ? "failed" : (!readback ? "dispatched" : (fleeing || applied < 3 ? "partial" : "verified"));
    return envelope(state, "engine.tasks", target,
                    Json::object()
                        .set("calm", applied > 0)
                        .set("applied", applied)
                        .set("wasFleeing", wasFleeing)
                        .set("fleeing", fleeing)
                        .set("tasksCleared", clearTasks)
                        .set("frozen", freeze),
                    Json::object().set("method", readback ? "IS_PED_FLEEING" : "none"), std::move(warnings),
                    applied == 0 ? "no calm native is available in this build" : "");
}

// ---- Entity Attachments ---------------------------------------------------------------------
Json opEntityAttach(const Json& req, std::string& err) {
    Ent child{}, parent{};
    if (!parseReqEnt(req, "entity", child, err) || !parseReqEnt(req, "to", parent, err)) return {};
    if (!entityExists(child) || !entityExists(parent)) return envelope("failed", "engine.tasks", ledgerIdOf(child), {}, {}, {}, "child or parent entity does not exist");
    Vec3 off{0, 0, 0}, rot{0, 0, 0};
    if (req.has("offset")) parseReqVec3(req, "offset", off, err);
    if (req.has("rot")) parseReqVec3(req, "rot", rot, err);
    const int bone = int(req.num("bone", 0));
    const bool collision = req.boolean("collision", false);
    uint64_t oc0 = 0, oc1 = 0, rc0 = 0, rc1 = 0;
    packVec3(off, oc0, oc1);
    packVec3(rot, rc0, rc1);
    uint64_t args[14] = {
        child.a, child.b, parent.a, parent.b, uint64_t(bone),
        oc0, oc1, rc0, rc1,
        0, 0, collision ? 1ull : 0ull, 0, 2
    };
    callVoid(b1794606036::nat::kAttachEntityToEntity, args, 14);
    bool attached = false;
    uint64_t a2[2] = {child.a, child.b};
    callBool(b1794606036::nat::kIsEntityAttached, a2, 2, &attached);
    if (attached) g_attachments[child] = parent;
    return envelope(attached ? "verified" : "dispatched", "engine.tasks", ledgerIdOf(child),
                    Json::object().set("attached", attached).set("parent", ledgerIdOf(parent)),
                    Json::object().set("method", "IS_ENTITY_ATTACHED"));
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

Json opBlipAdd(const Json& req, std::string& err) {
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
    if (req.has("scale") && hasNative(b1794606036::nat::kSetBlipScale)) {
        uint64_t sa[2] = {uint64_t(blipId), fCell(float(req.num("scale", 1.0)))};
        callVoid(b1794606036::nat::kSetBlipScale, sa, 2);
    }
    g_blips[int(blipId)] = attachEnt;
    bool ex = false;
    uint64_t ea[1] = {uint64_t(blipId)};
    callBool(b1794606036::nat::kDoesBlipExist, ea, 1, &ex);
    return envelope(ex ? "verified" : "dispatched", "engine.blips", "blip:" + std::to_string(blipId),
                    Json::object().set("blipId", int(blipId)).set("exists", ex).set("attached", hasEnt),
                    Json::object().set("method", "DOES_BLIP_EXIST"));
}

Json opBlipUpdate(const Json& req, std::string& err) {
    const int id = int(req.num("blipId", 0));
    if (!id) { err = "blip.update: \"blipId\" required"; return {}; }
    if (req.has("pos")) {
        Vec3 at{};
        if (!parseReqVec3(req, "pos", at, err)) return {};
        uint64_t c0 = 0, c1 = 0; packVec3(at, c0, c1);
        uint64_t a[3] = {uint64_t(id), c0, c1};
        callVoid(b1794606036::nat::kSetBlipCoords, a, 3);
    }
    if (req.has("scale")) {
        uint64_t a[2] = {uint64_t(id), fCell(float(req.num("scale", 1.0)))};
        callVoid(b1794606036::nat::kSetBlipScale, a, 2);
    }
    return envelope("verified", "engine.blips", "blip:" + std::to_string(id), Json::object().set("blipId", id));
}

Json opBlipRemove(const Json& req, std::string& err) {
    const int id = int(req.num("blipId", 0));
    if (!id) { err = "blip.remove: \"blipId\" required"; return {}; }
    alignas(16) uint64_t cell[2] = {uint64_t(uint32_t(id)), 0};
    uint64_t a[1] = {reinterpret_cast<uint64_t>(cell)};
    callVoid(b1794606036::nat::kRemoveBlip, a, 1);
    g_blips.erase(id);
    return envelope("verified", "engine.blips", "blip:" + std::to_string(id), Json::object().set("removed", true));
}

// ---- Safe Camera Director (NO player-noclip fallback!) --------------------------------------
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

void cameraForceReleaseAll() { destroyActiveCam(); }

void cameraReleaseForConn(int connId, uint64_t connGen) {
    if (g_cam.active && g_cam.connId == connId && g_cam.connGen == connGen) destroyActiveCam();
}

Json opCameraAcquire(const Json& req, int connId, uint64_t connGen, std::string& err) {
    std::string why;
    if (!cameraAvailable(&why)) return envelope("unsupported", "engine.camera", "camera", {}, {}, {}, why);
    std::string conflict;
    if (!leaseAcquire("camera:active", connId, connGen, req.str("owner", "camera"), conflict)) {
        return envelope("refused", "engine.camera", "camera", {}, {}, {}, conflict);
    }
    g_cam.connId = connId;
    g_cam.connGen = connGen;
    g_cam.active = true;
    return envelope("verified", "engine.camera", "camera", Json::object().set("acquired", true));
}

Json opCameraLookAt(const Json& req, int connId, uint64_t connGen, std::string& err) {
    std::string why;
    if (!cameraAvailable(&why)) {
        return envelope("unsupported", "engine.camera", "camera",
                        Json::object().set("focusVerified", false), {}, {}, why);
    }
    std::string conflict;
    if (!leaseAcquire("camera:active", connId, connGen, "camera.lookAt", conflict)) {
        return envelope("refused", "engine.camera", "camera",
                        Json::object().set("focusVerified", false), {}, {}, conflict);
    }

    Vec3 target{};
    float targetHeadingRad = 0;
    bool haveHeading = false;
    Ent targetEnt{};
    std::string tmpErr;
    if (parseReqEnt(req, "target", targetEnt, tmpErr) && entityExists(targetEnt)) {
        uint64_t a3[3] = {targetEnt.a, targetEnt.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &target);
        uint64_t a2[2] = {targetEnt.a, targetEnt.b};
        haveHeading = callFloat(b1794606036::nat::kGetEntityHeading, a2, 2, &targetHeadingRad);
        target.z += float(req.num("lookZOffset", 0.4));
    } else if (!parseReqVec3(req, "target", target, err)) {
        leaseRelease("camera:active", connId);
        return {};
    }

    Vec3 camPos{};
    if (req.has("pos")) {
        if (!parseReqVec3(req, "pos", camPos, err)) { leaseRelease("camera:active", connId); return {}; }
    } else {
        const float dist = float(std::max(0.5, std::min(100.0, req.num("distance", 3.5))));
        const float height = float(req.num("height", 0.6));
        const float angleDeg = float(req.num("angleDeg", 0.0));
        const float ang = (haveHeading ? targetHeadingRad : 0.0f) + angleDeg * kDegToRad;
        // Stand in front of target (forward = (-sin, cos))
        camPos.x = target.x - std::sin(ang) * dist;
        camPos.y = target.y + std::cos(ang) * dist;
        camPos.z = target.z + height;
    }
    const float fov = float(std::max(15.0, std::min(110.0, req.num("fov", 50.0))));

    // Tear down any previous cam handle owned by this client before creating a fresh one.
    if (g_cam.active && g_cam.camId >= 0) {
        if (const SimAdapterV1* sim = simAdapter(); sim && sim->cam_release) sim->cam_release(g_cam.camId);
        else if (hasNative(b1794606036::nat::kDestroyCam)) {
            uint64_t a[2] = {uint64_t(g_cam.camId), 0};
            callVoid(b1794606036::nat::kDestroyCam, a, 2);
        }
        g_cam.camId = -1;
    }

    int camId = -1;
    bool rendering = false;
    if (const SimAdapterV1* sim = simAdapter(); sim && sim->cam_set) {
        if (sim->cam_set(camPos.x, camPos.y, camPos.z, target.x, target.y, target.z, fov, &camId)) {
            int rend = 0;
            if (sim->cam_status) sim->cam_status(camId, &rend);
            rendering = (rend != 0);
        }
    } else {
        const uint32_t hashes[2] = {joaat("DEFAULT_SCRIPTED_CAMERA"), joaat("DEFAULT_SCRIPTED_FLY_CAMERA")};
        for (uint32_t h : hashes) {
            uint64_t ca[2] = {uint64_t(h), 0};
            int64_t id = -1;
            if (!callInt(b1794606036::nat::kCreateCamera, ca, 2, &id) || id < 0) continue;
            camId = int(id);
            uint64_t act[2] = {uint64_t(camId), 1};
            callVoid(b1794606036::nat::kSetCamActive, act, 2);
            uint64_t c0 = 0, c1 = 0; packVec3(camPos, c0, c1);
            uint64_t posA[4] = {uint64_t(camId), c0, c1, 0};
            callVoid(b1794606036::nat::kSetCamCoord, posA, 4);
            uint64_t fovA[2] = {uint64_t(camId), fCell(fov)};
            callVoid(b1794606036::nat::kSetCamFov, fovA, 2);
            uint64_t tc0 = 0, tc1 = 0; packVec3(target, tc0, tc1);
            uint64_t ptA[3] = {uint64_t(camId), tc0, tc1};
            if (hasNative(b1794606036::nat::kPointCamAtCoord)) callVoid(b1794606036::nat::kPointCamAtCoord, ptA, 3);
            uint64_t renA[6] = {1, 0, 0, 1, 0, 0};
            callVoid(b1794606036::nat::kRenderScriptCams, renA, 6);
            if (hasNative(b1794606036::nat::kIsCamRendering)) {
                uint64_t chk[1] = {uint64_t(camId)};
                callBool(b1794606036::nat::kIsCamRendering, chk, 1, &rendering);
            }
            if (rendering) break;
        }
    }

    g_cam.active = (camId >= 0);
    g_cam.camId = camId;
    g_cam.connId = connId;
    g_cam.connGen = connGen;
    g_cam.pos = camPos;
    g_cam.target = target;
    g_cam.fov = fov;
    g_cam.focusVerified = rendering;

    if (!g_cam.active) {
        leaseRelease("camera:active", connId);
        return envelope("failed", "engine.camera", "camera",
                        Json::object().set("focusVerified", false), {}, {},
                        "script camera creation returned invalid handle (never falling back to moving the player)");
    }
    return envelope(rendering ? "verified" : "partial", "engine.camera", "camera",
                    Json::object()
                        .set("camId", camId)
                        .set("focusVerified", rendering)
                        .set("pos", Json::array().push(camPos.x).push(camPos.y).push(camPos.z))
                        .set("target", Json::array().push(target.x).push(target.y).push(target.z))
                        .set("fov", fov),
                    Json::object().set("method", "IS_CAM_RENDERING"),
                    rendering ? std::vector<std::string>{} : std::vector<std::string>{"camera created but IS_CAM_RENDERING returned false"});
}

Json opCameraStatus(const Json& /*req*/, std::string& /*err*/) {
    bool rend = false;
    if (g_cam.active && g_cam.camId >= 0) {
        if (const SimAdapterV1* sim = simAdapter(); sim && sim->cam_status) {
            int r = 0; sim->cam_status(g_cam.camId, &r); rend = (r != 0);
        } else if (hasNative(b1794606036::nat::kIsCamRendering)) {
            uint64_t a[1] = {uint64_t(g_cam.camId)};
            callBool(b1794606036::nat::kIsCamRendering, a, 1, &rend);
        }
    }
    return envelope("verified", "engine.camera", "camera",
                    Json::object().set("active", g_cam.active).set("camId", g_cam.camId).set("rendering", rend).set("focusVerified", g_cam.focusVerified));
}

Json opCameraRelease(const Json& /*req*/, int /*connId*/, uint64_t /*connGen*/, std::string& /*err*/) {
    const bool wasActive = g_cam.active;
    destroyActiveCam();
    return envelope("verified", "engine.camera", "camera", Json::object().set("released", true).set("wasActive", wasActive));
}

}  // namespace ks
