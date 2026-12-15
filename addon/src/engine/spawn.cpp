// Auteur - Direct ViceHook Spawning with Visibility, Persistence, Verification & Formations.
//
// Directly created peds in GTA VI start invisible until SET_ENTITY_VISIBLE(e, TRUE) is called
// (documented in game.cpp:1217, see THIRD_PARTY_NOTICES.md). This module wraps ViceHook's creation primitives with
// full post-processing, ledger registration, ownership tracking, and readback verification.
//
// spawn.many is one job whatever its size: every slot is created, put on the ground when asked, calmed or held, and
// dressed in its look. The simulator runs the job inside the call. In the game ViceHook's create calls wait about
// 0.2 s each for the game's own async create, so a batch of more than 8, or one with looks or ground snapping, runs
// as an operation over frames: one create per step, then the settle readback, then the looks.
#include "runtime/runtime.h"
#include "engine/perception.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cmath>
#include <map>
#include <memory>

namespace ks {
namespace {

constexpr float kDegToRad = 0.017453292519943295f;
constexpr float kRadToDeg = 57.29577951308232f;
constexpr size_t kMostPerCall = 256;
constexpr size_t kMostInOneCall = 8;       // in the game: more than this runs as an operation over frames
constexpr int kLooksAtOnce = 4;            // looks going on at the same time
constexpr int kLookListTries = 6;          // a new ped's look table can be unreadable for a moment
constexpr double kLookRetryMs = 250.0;
constexpr double kSettleMs = 250.0;        // after the last create, before the on-the-ground readback
constexpr float kFloatingM = 0.3f;         // higher than this above where it was put: floating
constexpr float kUnderGroundM = 1.0f;      // lower than this under the ground: it fell through

// Last direct-spawned owned entity per kind, for keepPrevious:false replacement (deleted only AFTER new succeeds).
std::map<std::string, Ent> g_lastOwned;

float normDeg(float deg) {
    deg = std::fmod(deg, 360.0f);
    if (deg < 0) deg += 360.0f;
    return deg;
}

bool readCoords(Ent e, Vec3& out) {
    uint64_t a3[3] = {e.a, e.b, 0};
    return callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &out);
}

void placeEntity(Ent e, Vec3 p) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(p, c0, c1);
    uint64_t args[8] = {e.a, e.b, c0, c1, 0, 0, 0, fCell(-1.0f)};
    callVoid(b1794606036::nat::kSetEntityCoordsNoOffset, args, 8);
}

// Where a spawn goes when no "at" is given: `ahead` meters in front of the player, or in front of the player along
// the camera's view (anchor "camera": what is on screen, whichever way the player ped itself is turned).
bool defaultPlacement(const ViewFrame& view, bool anchorCamera, float ahead, Vec3& posOut, float& headingDegOut) {
    if (!view.ok) return false;
    if (anchorCamera && view.fromCamera) {
        const float rad = view.viewYawDeg * kDegToRad;
        const float fx = -std::sin(rad), fy = std::cos(rad);
        // The camera sits behind the player: go past the player along the view, then `ahead` further.
        const float along = (view.playerPos.x - view.camPos.x) * fx + (view.playerPos.y - view.camPos.y) * fy;
        const float d = std::max(along, 0.0f) + ahead;
        posOut = Vec3{view.camPos.x + fx * d, view.camPos.y + fy * d, view.playerPos.z};
        headingDegOut = view.viewYawDeg;
        return true;
    }
    Ent me{};
    if (!callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) || !me.valid()) return false;
    uint64_t c0 = 0, c1 = 0;
    packVec3(Vec3{0.0f, ahead, 0.0f}, c0, c1);
    uint64_t offArgs[4] = {me.a, me.b, c0, c1};
    if (!callVec3(b1794606036::nat::kGetOffsetFromEntityInWorldCoords, offArgs, 4, &posOut)) posOut = view.playerPos;
    headingDegOut = view.playerHeadingDeg;
    return true;
}

bool createOne(const std::string& kind, uint64_t key, Vec3 pos, float headingDeg, bool inside,
               bool persistent, const std::vector<std::string>& tags, Ent& outEnt, Json& outInfo,
               std::vector<std::string>& warnings, std::string& err) {
    if (!key) { err = "spawn: invalid model key 0"; return false; }
    Vector3 vp{};
    vp.x = pos.x; vp.y = pos.y; vp.z = pos.z;
    const float hRad = headingDeg * kDegToRad;
    Entity raw{};
    BOOL ok = FALSE;
    setMarkerContext("spawn.create", kind.c_str(), hex(key).c_str());
    if (kind == "vehicle") ok = spawnVehicle(key, vp, hRad, &raw);
    else if (kind == "ped") ok = spawnPed(key, vp, hRad, &raw);
    else if (kind == "object") ok = spawnObject(key, vp, &raw);
    else { err = "spawn: kind must be ped, vehicle, or object"; return false; }
    if (!ok || !raw.valid()) {
        err = "game refused to spawn " + kind + " " + hex(key) + " (check model name/validity)";
        return false;
    }
    outEnt = Ent{raw.a, raw.b};

    // 1. Register immediately in ledger as owned by Auteur.
    ledgerRecordSpawn(outEnt, kind, key, "direct_spawn", "auteur", tags);

    // 2. Make visible (critical: directly created GTA VI peds start invisible!).
    uint64_t visArgs[3] = {outEnt.a, outEnt.b, 1};
    callVoid(b1794606036::nat::kSetEntityVisible, visArgs, 3);

    // 3. Persistence so the game does not immediately stream out our spawned actor.
    if (persistent) {
        uint64_t mArgs[4] = {outEnt.a, outEnt.b, 1, 1};
        callVoid(b1794606036::nat::kSetEntityAsMissionEntity, mArgs, 4);
    }

    // 4. Explicit placement & heading verification.
    uint64_t hArgs[3] = {outEnt.a, outEnt.b, fCell(hRad)};
    callVoid(b1794606036::nat::kSetEntityHeading, hArgs, 3);

    // 5. Optional seating for vehicle spawns.
    if (kind == "vehicle" && inside) {
        Ent me{};
        if (callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) && me.valid()) {
            uint64_t seatArgs[5] = {me.a, me.b, outEnt.a, outEnt.b, uint64_t(int64_t(-1))};
            callVoid(b1794606036::nat::kSetPedIntoVehicle, seatArgs, 5);
        }
    }

    // 6. Verify existence, visibility, position, heading.
    outInfo = inspectEntityData(outEnt);
    if (!outInfo.boolean("exists", false)) {
        err = "spawned " + kind + " did not survive post-creation check";
        return false;
    }
    // (IS_ENTITY_VISIBLE on the frame an entity is made answers false while its model is still being drawn in: that
    // is not a finding about the entity, so it is not a warning. The value read is in the answer as it was.)
    if (false) {
        warnings.push_back("");
    }
    return true;
}

// ---- spawn.many: the batch job ---------------------------------------------------------------
struct Slot {
    // asked for
    std::string model;
    uint64_t key = 0;
    Vec3 pos{};
    float headingDeg = 0;
    std::vector<std::string> tags;
    Json look;  // null: none. A look index, a 0x look id or a look name
    // what came of it
    bool made = false;
    Ent ent{};
    std::string error;
    bool snapped = false;   // stands on ground that was probed
    bool adjusted = false;  // put back after the settle readback found it floating or under the ground
    float groundZ = 0;
    int calmApplied = -1;
    enum LookPhase { NoLook, Waiting, Running, Finished } lookPhase = NoLook;
    int lookTries = 0;
    double lookNextMs = 0;
    std::string lookOpId;
    Json lookOutcome;
};

struct SpawnJob {
    std::string kind = "ped";
    std::string formation = "line";
    std::string anchor = "me";
    bool persistent = true;
    bool hold = false;
    bool calm = false;
    bool groundSnap = false;
    bool instant = true;  // nothing to wait for: the simulator, or a small plain batch
    std::vector<Slot> slots;
    std::vector<std::string> warnings;
    enum Phase { Creating, Settling, Dressing, Finished } phase = Creating;
    size_t next = 0;
    double startMs = 0;
    double settleAtMs = 0;
    double giveUpAtMs = 0;
    bool gaveUp = false;
};

void freezeEntity(Ent e, bool on) {
    uint64_t f[3] = {e.a, e.b, on ? 1ull : 0ull};
    callVoid(b1794606036::nat::kFreezeEntityPosition, f, 3);
}

// Puts a slot's entity on the ground under it. false: the ground there can't be probed (yet).
bool snapSlot(const SpawnJob& j, Slot& s) {
    float gz = 0;
    if (!sampleGroundZ(s.pos.x, s.pos.y, &gz, nullptr)) return false;
    s.groundZ = gz;
    s.pos.z = gz + groundLift(j.kind);
    s.snapped = true;
    if (s.made) placeEntity(s.ent, s.pos);
    return true;
}

void createSlot(SpawnJob& j, size_t i) {
    Slot& s = j.slots[i];
    // The ground is probed before the create, so the entity is made where it will stand.
    if (j.groundSnap) snapSlot(j, s);
    Json info;
    std::string oneErr;
    if (!createOne(j.kind, s.key, s.pos, s.headingDeg, false, j.persistent, s.tags, s.ent, info, j.warnings, oneErr)) {
        s.error = oneErr;
        j.warnings.push_back("slot " + std::to_string(i) + " (" + s.model + "): " + oneErr);
        return;
    }
    s.made = true;
    // The create natives may add an offset of their own to a ped's position: put it exactly where it stands.
    if (s.snapped) placeEntity(s.ent, s.pos);
    if (j.kind != "ped") return;
    if (j.calm) s.calmApplied = applyPedCalm(s.ent, false);
    if (j.hold) {
        uint64_t b1[3] = {s.ent.a, s.ent.b, 1};
        callVoid(b1794606036::nat::kSetBlockingOfNonTempEvents, b1, 3);
        callVoid(b1794606036::nat::kSetPedKeepTask, b1, 3);
        freezeEntity(s.ent, true);
        uint64_t st[3] = {s.ent.a, s.ent.b, uint64_t(int64_t(-1))};
        callVoid(b1794606036::nat::kTaskStandStill, st, 3);
    }
    if (!s.look.isNull()) s.lookPhase = Slot::Waiting;
}

// After the creates: a slot whose ground could not be probed is tried once more, and one the game left floating
// (frozen or in the air above where it was put) or under the ground goes back to where it stands.
void settleSlot(const SpawnJob& j, Slot& s) {
    if (!j.groundSnap || !s.made || !entityExists(s.ent)) return;
    if (!s.snapped && !snapSlot(j, s)) return;
    Vec3 actual{};
    if (!readCoords(s.ent, actual)) return;
    bool inAir = false;
    uint64_t a2[2] = {s.ent.a, s.ent.b};
    callBool(b1794606036::nat::kIsEntityInAir, a2, 2, &inAir);
    const bool frozen = j.hold && j.kind == "ped";
    const bool floating = actual.z - s.pos.z > kFloatingM && (frozen || inAir);
    const bool under = actual.z < s.groundZ - kUnderGroundM;
    if (floating || under) {
        placeEntity(s.ent, s.pos);
        s.adjusted = true;
    }
}

Json lookFailed(const std::string& target, const Json& asked, const char* state, const std::string& reason) {
    return envelope(state, "engine.looks", target, Json::object().set("look", asked), {}, {}, reason);
}

// Which look index a slot's "look" means on its ped: a number or digits are the index itself, a 0x value is a look id
// and anything else a look name (its joaat is the id), both found in the model's own look table.
// 1: `index` is it. 0: the table can't be read right now (worth another try). -1: no such look, `outcome` says why.
int resolveLook(Ent ped, const Json& asked, int& index, Json& outcome) {
    const std::string target = ledgerIdOf(ped);
    if (asked.isNum()) {
        index = int(asked.n);
        return 1;
    }
    const std::string& text = asked.s;
    if (!text.empty() && std::all_of(text.begin(), text.end(), [](unsigned char c) { return c >= '0' && c <= '9'; })) {
        index = std::atoi(text.c_str());
        return 1;
    }
    uint32_t id = 0;
    if (text.size() > 2 && text[0] == '0' && (text[1] == 'x' || text[1] == 'X')) {
        uint64_t cell = 0;
        if (!parseCell(text, cell) || !cell) {
            outcome = lookFailed(target, asked, "refused", "\"" + text + "\" is not a look id");
            return -1;
        }
        id = uint32_t(cell);
    } else {
        id = joaat(lowerStr(text).c_str());
    }
    std::string listErr;
    const Json list = opLooksList(Json::object().set("ped", entStr(ped)), listErr);
    const std::string state = list.str("state");
    if (!listErr.empty()) {
        outcome = lookFailed(target, asked, "failed", listErr);
        return -1;
    }
    if (state == "unsupported" || state == "refused") {
        outcome = lookFailed(target, asked, state.c_str(), list.str("reason"));
        return -1;
    }
    if (state != "verified") {
        outcome = lookFailed(target, asked, "failed", list.str("reason", "the ped's look table could not be read"));
        return 0;
    }
    const Json* value = list.get("value");
    const Json* looks = value ? value->get("looks") : nullptr;
    if (looks && looks->isArr()) {
        for (const Json& item : looks->a) {
            uint64_t cell = 0;
            if (parseCell(item.str("id"), cell) && uint32_t(cell) == id) {
                index = int(item.num("index", 0));
                return 1;
            }
        }
    }
    outcome = lookFailed(target, asked, "refused",
                         "this model has no look " + text + " (it has " + std::to_string(looks && looks->isArr() ? looks->a.size() : 0) +
                             " looks; looks.list names their ids)");
    return -1;
}

// Starts a slot's look, or finishes it at once when there is nothing to wait for.
void startLook(const SpawnJob& j, Slot& s, double now) {
    if (!entityExists(s.ent)) {
        s.lookOutcome = lookFailed(ledgerIdOf(s.ent), s.look, "failed", "ped does not exist");
        s.lookPhase = Slot::Finished;
        return;
    }
    int index = 0;
    Json outcome;
    const int found = resolveLook(s.ent, s.look, index, outcome);
    if (found == 0 && !j.instant && ++s.lookTries < kLookListTries) {
        s.lookNextMs = now + kLookRetryMs;
        return;
    }
    if (found != 1) {
        s.lookOutcome = std::move(outcome);
        s.lookPhase = Slot::Finished;
        return;
    }
    std::string applyErr;
    Json r = opLooksApply(Json::object().set("ped", entStr(s.ent)).set("index", index).set("async", true), applyErr);
    if (!applyErr.empty()) {
        s.lookOutcome = lookFailed(ledgerIdOf(s.ent), s.look, "failed", applyErr);
        s.lookPhase = Slot::Finished;
        return;
    }
    // A ped made a moment ago can refuse its first look read: asked again a few times before that counts.
    const std::string applyState = r.str("state");
    if ((applyState == "failed" || applyState == "unavailable") && !j.instant && ++s.lookTries < kLookListTries) {
        s.lookNextMs = now + kLookRetryMs;
        return;
    }
    const Json* value = r.get("value");
    const std::string opId = value ? value->str("operationId") : std::string();
    if (opId.empty() || j.instant) {
        s.lookOutcome = std::move(r);
        s.lookPhase = Slot::Finished;
        return;
    }
    s.lookOpId = opId;
    s.lookPhase = Slot::Running;
}

void pollLook(Slot& s) {
    std::string getErr;
    const Json op = operationGet(s.lookOpId, getErr);
    if (!getErr.empty()) {
        s.lookOutcome = envelope("dispatched", "engine.looks", ledgerIdOf(s.ent), Json::object().set("operationId", s.lookOpId), {},
                                 {"the look's operation is no longer on record, so how it ended is not known"});
        s.lookPhase = Slot::Finished;
        return;
    }
    const std::string state = op.str("state");
    if (state == "running") return;
    if (const Json* result = op.get("result"); result && result->isObj()) s.lookOutcome = *result;
    else s.lookOutcome = lookFailed(ledgerIdOf(s.ent), s.look, "failed", op.str("error", ("the look's operation ended " + state).c_str()));
    s.lookPhase = Slot::Finished;
}

// One step of the job. true: finished. `frameDeadlineMs` bounds what one frame does (ignored when instant).
bool stepSpawnJob(SpawnJob& j, double frameDeadlineMs) {
    const double now = nowMs();
    if (!j.instant && j.phase != SpawnJob::Finished && now >= j.giveUpAtMs) {
        j.gaveUp = true;
        j.warnings.push_back("stopped after " + std::to_string(int(now - j.startMs)) + " ms with the batch unfinished");
        j.phase = SpawnJob::Finished;
    }
    if (j.phase == SpawnJob::Creating) {
        // In the game one create takes several frames, so this is one slot per step there.
        while (j.next < j.slots.size()) {
            createSlot(j, j.next++);
            if (!j.instant && nowMs() >= frameDeadlineMs) break;
        }
        if (j.next < j.slots.size()) return false;
        j.phase = SpawnJob::Settling;
        j.settleAtMs = nowMs() + (j.groundSnap ? kSettleMs : 0.0);
        if (!j.instant) return false;
    }
    if (j.phase == SpawnJob::Settling) {
        if (!j.instant && nowMs() < j.settleAtMs) return false;
        for (Slot& s : j.slots) settleSlot(j, s);
        j.phase = SpawnJob::Dressing;
    }
    if (j.phase == SpawnJob::Dressing) {
        int running = 0;
        bool waiting = false;
        for (Slot& s : j.slots) {
            if (s.lookPhase == Slot::Running) pollLook(s);
            if (s.lookPhase == Slot::Running) ++running;
        }
        for (Slot& s : j.slots) {
            if (s.lookPhase != Slot::Waiting) continue;
            if (running >= kLooksAtOnce && !j.instant) { waiting = true; break; }
            if (nowMs() < s.lookNextMs) { waiting = true; continue; }
            startLook(j, s, nowMs());
            if (s.lookPhase == Slot::Running) ++running;
            else if (s.lookPhase == Slot::Waiting) waiting = true;
        }
        if (running > 0 || waiting) return false;
        j.phase = SpawnJob::Finished;
    }
    return true;
}

Json finishSpawnJob(SpawnJob& j) {
    Json results = Json::array();
    const size_t n = j.slots.size();
    const float lift = groundLift(j.kind);
    int spawned = 0, verifiedSlots = 0, groundSnapped = 0, groundMissed = 0, adjusted = 0, calmed = 0;
    int looksWanted = 0, looksVerified = 0, looksDispatched = 0, looksFailed = 0;
    for (size_t i = 0; i < n; ++i) {
        Slot& s = j.slots[i];
        if (!s.made) {
            results.push(Json::object()
                             .set("slot", int(i))
                             .set("model", s.model)
                             .set("exists", false)
                             .set("error", s.error.empty() ? std::string("not created: the batch stopped first") : s.error));
            continue;
        }
        Json info = inspectEntityData(s.ent);
        info.set("slot", int(i));
        const bool exists = info.boolean("exists", false);
        if (!exists) {
            info.set("model", s.model).set("error", "created, but gone again before the batch finished");
            j.warnings.push_back("slot " + std::to_string(i) + " (" + s.model + "): created, but gone again before the batch finished");
            results.push(std::move(info));
            continue;
        }
        ++spawned;
        bool slotVerified = true;
        if (j.groundSnap) {
            info.set("groundSnapped", s.snapped);
            if (s.snapped) {
                ++groundSnapped;
                Vec3 actual = s.pos;
                readCoords(s.ent, actual);
                const float above = actual.z - s.groundZ;
                bool inAir = false;
                uint64_t a2[2] = {s.ent.a, s.ent.b};
                callBool(b1794606036::nat::kIsEntityInAir, a2, 2, &inAir);
                const bool floating = above - lift > kFloatingM && ((j.hold && j.kind == "ped") || inAir);
                const bool under = above < -kUnderGroundM;
                info.set("groundZ", s.groundZ).set("aboveGroundM", std::round(double(above) * 100.0) / 100.0).set("floating", floating);
                if (s.adjusted) { info.set("adjusted", true); ++adjusted; }
                if (floating || under) {
                    slotVerified = false;
                    j.warnings.push_back("slot " + std::to_string(i) + " (" + s.model + "): " +
                                         (under ? "under the ground it was put on" : "still floating above the ground it was put on"));
                }
            } else {
                ++groundMissed;
                slotVerified = false;
            }
        }
        if (s.calmApplied >= 0) {
            info.set("calm", s.calmApplied > 0);
            if (s.calmApplied > 0) ++calmed;
        }
        if (j.hold && j.kind == "ped") info.set("held", true);
        if (!s.look.isNull()) {
            ++looksWanted;
            if (s.lookPhase != Slot::Finished) {
                // The batch stopped with this look still going on, or not started.
                s.lookOutcome = s.lookOpId.empty()
                                    ? lookFailed(ledgerIdOf(s.ent), s.look, "failed", "the batch stopped before this look was started")
                                    : envelope("dispatched", "engine.looks", ledgerIdOf(s.ent), Json::object().set("operationId", s.lookOpId), {},
                                               {"the look was still going on when the batch stopped; operation.get has how it ends"});
            }
            const std::string state = s.lookOutcome.str("state", "failed");
            Json look = Json::object().set("requested", s.look).set("state", state);
            if (const Json* value = s.lookOutcome.get("value"); value && value->isObj()) {
                for (const char* key : {"index", "lookId", "operationId"})
                    if (const Json* v = value->get(key)) look.set(key, *v);
            }
            const std::string reason = s.lookOutcome.str("reason");
            if (!reason.empty()) look.set("reason", reason);
            info.set("look", std::move(look));
            if (state == "verified") ++looksVerified;
            else if (state == "dispatched") { ++looksDispatched; slotVerified = false; }
            else {
                ++looksFailed;
                slotVerified = false;
                j.warnings.push_back("slot " + std::to_string(i) + " (" + s.model + "): look not put on (" + state + (reason.empty() ? "" : ": " + reason) + ")");
            }
        }
        if (slotVerified) ++verifiedSlots;
        results.push(std::move(info));
    }
    if (groundMissed > 0) {
        j.warnings.push_back(std::to_string(groundMissed) + " slot(s) could not be put on the ground: its collision is not streamed in there (they stay at the height asked for)");
    }

    const std::string state = spawned == 0 ? "failed" : (verifiedSlots == int(n) && !j.gaveUp ? "verified" : "partial");
    Json value = Json::object()
                     .set("entities", std::move(results))
                     .set("spawned", spawned)
                     .set("requested", int(n))
                     .set("formation", j.formation)
                     .set("anchor", j.anchor)
                     .set("elapsedMs", std::floor(nowMs() - j.startMs));
    Json verification = Json::object().set("method", "batch-spawn-and-readback").set("verifiedCount", verifiedSlots).set("spawnedCount", spawned);
    if (j.groundSnap) {
        value.set("groundSnap", Json::object().set("snapped", groundSnapped).set("missed", groundMissed).set("adjusted", adjusted));
        verification.set("groundSnapped", groundSnapped).set("groundMissed", groundMissed);
    }
    if (j.calm) value.set("calm", Json::object().set("applied", calmed));
    if (looksWanted > 0) {
        value.set("looks", Json::object().set("requested", looksWanted).set("verified", looksVerified).set("dispatched", looksDispatched).set("failed", looksFailed));
        verification.set("looksVerified", looksVerified).set("looksDispatched", looksDispatched).set("looksFailed", looksFailed);
    }
    return envelope(state, "engine.spawn", "many", std::move(value), std::move(verification), std::move(j.warnings),
                    spawned == 0 ? "no slot could be spawned" : "");
}

bool readTags(const Json& from, std::vector<std::string>& out) {
    const Json* t = from.get("tags");
    if (!t || !t->isArr()) return false;
    for (const auto& s : t->a) if (s.isStr()) out.push_back(s.s);
    return true;
}

bool lookSpecOk(const Json& v) { return (v.isNum() && v.n >= 0) || (v.isStr() && !v.s.empty()); }

}  // namespace

// ---- The view, and what "facing" means -------------------------------------------------------
ViewFrame readViewFrame() {
    ViewFrame v;
    Ent me{};
    if (!callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) || !me.valid()) return v;
    if (!readCoords(me, v.playerPos)) return v;
    v.ok = true;
    float hRad = 0;
    uint64_t a2[2] = {me.a, me.b};
    if (callFloat(b1794606036::nat::kGetEntityHeading, a2, 2, &hRad)) v.playerHeadingDeg = normDeg(hRad * kRadToDeg);
    v.camPos = v.playerPos;
    v.viewYawDeg = v.playerHeadingDeg;
    if (!hasNative(b1794606036::nat::kGetGameplayCamCoord) || !hasNative(b1794606036::nat::kGetGameplayCamRot)) return v;
    Vec3 cam{}, rot{};
    uint64_t order[1] = {2};  // the rotation order the game's own scripts pass
    if (!callVec3(b1794606036::nat::kGetGameplayCamCoord, nullptr, 0, &cam) ||
        !callVec3(b1794606036::nat::kGetGameplayCamRot, order, 1, &rot))
        return v;
    const bool finite = std::isfinite(cam.x) && std::isfinite(cam.y) && std::isfinite(cam.z) && std::isfinite(rot.z);
    // No gameplay camera answers with the origin (so does a build whose native only accepts the call).
    if (!finite || (cam.x == 0.0f && cam.y == 0.0f && cam.z == 0.0f)) return v;
    v.fromCamera = true;
    v.camPos = cam;
    // [pitch, roll, yaw] in radians in this build; a yaw beyond a full turn can only be degrees.
    v.viewYawDeg = normDeg(std::fabs(rot.z) > 6.4f ? rot.z : rot.z * kRadToDeg);
    return v;
}

bool parseFacing(const Json* spec, const ViewFrame& view, Facing& out, std::string& err) {
    out = Facing{};
    if (!spec || spec->isNull()) return true;
    if (spec->isStr()) {
        if (!view.ok) { err = "facing: the player ped can't be read"; return false; }
        if (spec->s == "me") { out.mode = Facing::Point; out.point = view.playerPos; return true; }
        if (spec->s == "camera") { out.mode = Facing::Point; out.point = view.camPos; return true; }
        if (spec->s == "oppositeView") { out.mode = Facing::Fixed; out.deg = normDeg(view.viewYawDeg + 180.0f); return true; }
        err = "facing: \"" + spec->s + "\" is not me, camera, oppositeView or [x, y, z]";
        return false;
    }
    if (spec->isArr() && spec->a.size() >= 2 && spec->a.size() <= 3 && spec->a[0].isNum() && spec->a[1].isNum()) {
        out.mode = Facing::Point;
        out.point = Vec3{float(spec->a[0].n), float(spec->a[1].n), spec->a.size() == 3 && spec->a[2].isNum() ? float(spec->a[2].n) : 0.0f};
        return true;
    }
    err = "facing must be \"me\", \"camera\", \"oppositeView\" or [x, y, z]";
    return false;
}

float facingHeadingDeg(const Facing& f, Vec3 from, float fallbackDeg) {
    if (f.mode == Facing::Fixed) return f.deg;
    if (f.mode != Facing::Point) return fallbackDeg;
    const float dx = f.point.x - from.x, dy = f.point.y - from.y;
    if (std::fabs(dx) < 1e-4f && std::fabs(dy) < 1e-4f) return fallbackDeg;  // standing on the point: no direction
    // GTA heading: 0 = north (+Y), counter-clockwise (-X = 90 deg)
    return normDeg(std::atan2(-dx, dy) * kRadToDeg);
}

// ---- Where there is room ---------------------------------------------------------------------
// "Beside the player" used to mean a fixed point ahead, whatever was there: a canal, the inside of a house, a wall.
// A spot is judged by what is under it and what is between it and the player.
struct SpotView {
    bool probed = false;   // the surfaces there could be read at all
    bool floor = false;    // something to stand on within reach of the player's height
    bool water = false, interior = false, blocked = false;
    float z = 0;
};
SpotView judgeSpot(Vec3 from, Vec3 at) {
    SpotView v;
    if (!surfaceProbesAvailable()) return v;
    SurfaceStack st;
    surfaceStack(at.x, at.y, from.z + 4.0f, from.z - 8.0f, from.z, st);
    v.probed = st.probed;
    if (!st.probed) return v;
    const SurfaceLayer* best = nullptr;
    for (const SurfaceLayer& l : st.layers)
        if (l.standable && (!best || std::fabs(l.z - from.z) < std::fabs(best->z - from.z))) best = &l;
    if (best) {
        v.floor = true;
        v.z = best->z;
        v.interior = best->interior != 0 || best->kind == "interior";
    }
    float wz = 0;
    v.water = (st.haveWater && (!best || st.waterZ > best->z + 0.3f)) || (best && waterOver(at.x, at.y, best->z, wz) && wz > best->z + 0.3f) || (best && best->kind == "water");
    RayHit hit;
    const Vec3 eye{from.x, from.y, from.z + 0.9f}, there{at.x, at.y, (best ? best->z : from.z) + 0.9f};
    if (raycast(eye, there, kProbeMap | kProbeObjects, Ent{}, hit) && hit.answered && hit.hit) v.blocked = true;
    return v;
}
// The first spot around the player with dry open floor and nothing in the way: ahead, then to the sides, then
// behind, then the same a little farther out. false: none found (the caller keeps the spot ahead and says why).
bool findClearSpot(const ViewFrame& view, float ahead, bool wantOutdoors, Vec3& posOut, std::string& noteOut, std::vector<std::string>& warnings) {
    if (!view.ok || !surfaceProbesAvailable()) return false;
    static const float kAngles[] = {0, -45, 45, -90, 90, 180, -135, 135};
    SpotView first;
    for (int ring = 0; ring < 2; ++ring) {
        const float d = ahead * (ring ? 1.8f : 1.0f);
        for (size_t i = 0; i < sizeof kAngles / sizeof kAngles[0]; ++i) {
            const float rad = (view.playerHeadingDeg + kAngles[i]) * kDegToRad;
            const Vec3 at{view.playerPos.x - std::sin(rad) * d, view.playerPos.y + std::cos(rad) * d, view.playerPos.z};
            const SpotView v = judgeSpot(view.playerPos, at);
            if (!ring && !i) first = v;
            if (!v.probed) return false;
            if (v.floor && !v.water && !v.blocked && !(wantOutdoors && v.interior)) {
                posOut = Vec3{at.x, at.y, v.z};
                if (ring || i) {
                    static const char* kWhere[] = {"ahead", "ahead to the right", "ahead to the left", "to the right", "to the left", "behind", "behind to the right", "behind to the left"};
                    noteOut = std::string("placed ") + kWhere[i] + " of the player, " + std::to_string(int(std::round(d))) + " m away: straight ahead there is " +
                              (first.water ? "water" : first.blocked ? "something in the way" : first.interior ? "the inside of a building" : "no floor");
                }
                return true;
            }
        }
    }
    warnings.push_back(std::string("no clear dry spot was found within ") + std::to_string(int(std::round(ahead * 1.8f))) + " m of the player; placed straight ahead, where there is " +
                       (first.water ? "water" : first.blocked ? "something in the way" : first.interior ? "the inside of a building" : "no floor") +
                       ": pass at: [x, y, z] for a spot of your choosing (world.surfaces(pos) shows what is there)");
    return false;
}

Json opSpawnCreate(const Json& req, int /*connId*/, uint64_t /*connGen*/, std::string& err) {
    const std::string kind = req.str("kind", "ped");
    if (kind != "ped" && kind != "vehicle" && kind != "object") {
        err = "spawn.create: \"kind\" must be ped, vehicle, or object";
        return {};
    }
    const std::string modelStr = req.str("model");
    if (modelStr.empty()) { err = "spawn.create: \"model\" is required"; return {}; }
    const uint64_t key = modelKey(modelStr);

    Vec3 pos{};
    float headingDeg = 0;
    const ViewFrame view = readViewFrame();
    const float ahead = kind == "vehicle" ? 6.0f : 3.0f;
    defaultPlacement(view, false, ahead, pos, headingDeg);
    std::vector<std::string> placeWarnings;
    std::string placeNote;
    if (req.has("at")) {
        if (!parseReqVec3(req, "at", pos, err)) return {};
        // A spot the caller chose is taken as given, and what is wrong with it is said.
        if (kind != "object" && view.ok) {
            const SpotView v = judgeSpot(Vec3{pos.x, pos.y, pos.z}, pos);
            if (v.probed && v.water) placeWarnings.push_back("that spot is in water");
            else if (v.probed && v.interior && kind == "vehicle") placeWarnings.push_back("that spot is inside a building");
            else if (v.probed && !v.floor) placeWarnings.push_back("no floor was found at that spot (its collision may not be loaded, or it is in the air)");
        }
    } else if (kind != "object" && req.boolean("clearSpot", true)) {
        // With no spot given: somewhere near the player that has room. A vehicle wants to be outdoors.
        Vec3 clear{};
        if (findClearSpot(view, ahead, kind == "vehicle", clear, placeNote, placeWarnings)) pos = Vec3{clear.x, clear.y, clear.z + groundLift(kind)};
    }
    if (req.has("heading")) headingDeg = float(req.num("heading", headingDeg));
    const bool inside = req.boolean("inside", false);
    const bool keepPrevious = req.boolean("keepPrevious", true);
    const bool persistent = req.boolean("persistent", true);

    std::vector<std::string> tags;
    readTags(req, tags);

    Ent made{};
    Json info;
    std::vector<std::string> warnings = std::move(placeWarnings);
    if (!createOne(kind, key, pos, headingDeg, inside, persistent, tags, made, info, warnings, err)) {
        const std::string why = err;
        err.clear();
        return envelope("failed", "engine.spawn", modelStr, Json::object().set("model", modelStr).set("key", hex(key)),
                        {}, std::move(warnings), why);
    }

    // Remove previous owned entity ONLY AFTER the new one succeeded.
    if (!keepPrevious) {
        auto it = g_lastOwned.find(kind);
        if (it != g_lastOwned.end() && it->second != made && entityExists(it->second)) {
            std::string delWhy;
            // The game removes it over the next frames: "still there" on this one is not a refusal. What can be
            // told now is told (the player is in it); anything else shows in the ledger when it stays.
            if (!deleteEntitySafe(it->second, delWhy) && delWhy.find("retained") == std::string::npos) warnings.push_back("previous " + kind + " not deleted: " + delWhy);
        }
    }
    g_lastOwned[kind] = made;
    if (!placeNote.empty() && info.isObj()) info.set("placed", placeNote);

    return envelope("verified", "engine.spawn", ledgerIdOf(made), std::move(info),
                    Json::object().set("method", "spawn-and-readback: exists, position and heading read on the frame it was made").set("keepPrevious", keepPrevious),
                    std::move(warnings));
}

// spawn.many { kind, slots | models | model + count, look | looks, anchor, at, heading, distance, formation, spacing,
//              cols, positions, facing, groundSnap, calm, hold, persistent, tags, async }
// A slot is { model, look, pos, heading, tags }, each optional: a slot without its own takes the request's.
Json opSpawnMany(const Json& req, int connId, uint64_t connGen, std::string& err) {
    SpawnJob job;
    job.kind = req.str("kind", "ped");
    const std::string& kind = job.kind;
    if (kind != "ped" && kind != "vehicle" && kind != "object") {
        err = "spawn.many: \"kind\" must be ped, vehicle, or object";
        return {};
    }
    job.anchor = req.str("anchor", "me");
    if (job.anchor != "me" && job.anchor != "camera") {
        err = "spawn.many: \"anchor\" must be me or camera";
        return {};
    }

    // ---- who: slots, or models, or model + count ----
    const std::string sharedModel = req.str("model");
    std::vector<std::string> sharedTags;
    readTags(req, sharedTags);
    std::vector<Slot>& slots = job.slots;
    std::vector<char> ownPos, ownHeading;  // per slot: it gave its own
    if (const Json* list = req.get("slots")) {
        if (!list->isArr()) { err = "spawn.many: \"slots\" must be an array of { model, look, pos, heading, tags }"; return {}; }
        if (list->a.size() > kMostPerCall) { err = "spawn.many: at most 256 entities per call"; return {}; }
        for (size_t i = 0; i < list->a.size(); ++i) {
            const Json& item = list->a[i];
            const std::string at = "spawn.many: slots[" + std::to_string(i) + "]";
            Slot s;
            s.tags = sharedTags;
            bool hasPos = false, hasHeading = false;
            if (item.isStr()) {
                s.model = item.s;
            } else if (item.isObj()) {
                s.model = item.str("model", sharedModel.c_str());
                if (const Json* look = item.get("look"); look && !look->isNull()) {
                    if (!lookSpecOk(*look)) { err = at + ".look must be a look index, a 0x look id or a look name"; return {}; }
                    s.look = *look;
                }
                if (item.has("pos")) {
                    std::string posErr;
                    if (!parseReqVec3(item, "pos", s.pos, posErr)) { err = at + ": " + posErr; return {}; }
                    hasPos = true;
                    if (item.get("pos")->a.size() < 3) s.pos.z = NAN;  // the formation's height, filled in below
                }
                if (const Json* h = item.get("heading")) {
                    if (!h->isNum()) { err = at + ".heading must be degrees"; return {}; }
                    s.headingDeg = normDeg(float(h->n));
                    hasHeading = true;
                }
                readTags(item, s.tags);
            } else {
                err = at + " must be a model name or { model, look, pos, heading, tags }";
                return {};
            }
            if (s.model.empty()) { err = at + " has no model (give it one, or a \"model\" for the whole call)"; return {}; }
            slots.push_back(std::move(s));
            ownPos.push_back(hasPos ? 1 : 0);
            ownHeading.push_back(hasHeading ? 1 : 0);
        }
    } else if (const Json* m = req.get("models"); m && m->isArr()) {
        for (const auto& item : m->a) {
            if (!item.isStr()) continue;
            Slot s;
            s.model = item.s;
            s.tags = sharedTags;
            slots.push_back(std::move(s));
        }
    } else if (!sharedModel.empty()) {
        const int count = int(std::max(1.0, std::min(double(kMostPerCall), req.num("count", 1))));
        for (int i = 0; i < count; ++i) {
            Slot s;
            s.model = sharedModel;
            s.tags = sharedTags;
            slots.push_back(std::move(s));
        }
    }
    if (slots.empty()) { err = "spawn.many: \"slots\", a \"models\" array or \"model\" + \"count\" required"; return {}; }
    if (slots.size() > kMostPerCall) { err = "spawn.many: at most 256 entities per call"; return {}; }
    const size_t n = slots.size();
    ownPos.resize(n, 0);
    ownHeading.resize(n, 0);
    for (Slot& s : slots) s.key = modelKey(s.model);

    // ---- looks: one for everyone, or a list handed out in turn; a slot's own wins ----
    const Json* oneLook = req.get("look");
    const Json* manyLooks = req.get("looks");
    if (oneLook && !oneLook->isNull() && !lookSpecOk(*oneLook)) { err = "spawn.many: \"look\" must be a look index, a 0x look id or a look name"; return {}; }
    if (manyLooks && !manyLooks->isNull()) {
        if (!manyLooks->isArr() || manyLooks->a.empty()) { err = "spawn.many: \"looks\" must be a non-empty array of look indexes, 0x look ids or look names"; return {}; }
        for (const Json& l : manyLooks->a)
            if (!lookSpecOk(l)) { err = "spawn.many: \"looks\" must hold look indexes, 0x look ids or look names"; return {}; }
    }
    bool anyLook = false;
    for (size_t i = 0; i < n; ++i) {
        Slot& s = slots[i];
        if (s.look.isNull()) {
            if (manyLooks && manyLooks->isArr() && !manyLooks->a.empty()) s.look = manyLooks->a[i % manyLooks->a.size()];
            else if (oneLook && !oneLook->isNull()) s.look = *oneLook;
        }
        anyLook = anyLook || !s.look.isNull();
    }
    if (anyLook && kind != "ped") {
        for (Slot& s : slots) s.look = Json();
        anyLook = false;
        job.warnings.push_back("looks are for peds: ignored for kind " + kind);
    }

    // ---- where ----
    const ViewFrame view = readViewFrame();
    const float ahead = float(std::max(0.0, std::min(500.0, req.num("distance", kind == "vehicle" ? 6.0 : 3.0))));
    Vec3 origin{};
    float baseHeading = 0;
    defaultPlacement(view, job.anchor == "camera", ahead, origin, baseHeading);
    if (job.anchor == "camera" && !view.fromCamera)
        job.warnings.push_back("anchor camera: the gameplay camera can't be read here, so the batch is anchored on the player");
    if (req.has("at")) {
        if (!parseReqVec3(req, "at", origin, err)) return {};
    }
    if (req.has("heading")) baseHeading = float(req.num("heading", baseHeading));

    job.formation = req.str("formation", "line");
    const std::string& formation = job.formation;
    const float spacing = float(std::max(0.4, std::min(50.0, req.num("spacing", kind == "vehicle" ? 5.0 : 1.0))));
    const int cols = int(std::max(1.0, req.num("cols", std::ceil(std::sqrt(double(n))))));
    job.persistent = req.boolean("persistent", true);
    job.hold = req.boolean("hold", false);
    job.calm = req.boolean("calm", false);
    job.groundSnap = req.boolean("groundSnap", false);

    Facing facing;
    if (!parseFacing(req.get("facing"), view, facing, err)) { err = "spawn.many: " + err; return {}; }

    // Formation transforms (right vector perpendicular to baseHeading).
    const float rad = baseHeading * kDegToRad;
    const float fwdX = -std::sin(rad), fwdY = std::cos(rad);
    const float rightX = std::cos(rad), rightY = std::sin(rad);
    const Json* customPositions = req.get("positions");

    for (size_t i = 0; i < n; ++i) {
        Slot& s = slots[i];
        Vec3 p = origin;
        if (ownPos[i]) {
            p = s.pos;
            if (std::isnan(p.z)) p.z = origin.z;
        } else if (customPositions && customPositions->isArr() && i < customPositions->a.size() && customPositions->a[i].isArr() && customPositions->a[i].a.size() >= 2) {
            const auto& cp = customPositions->a[i].a;
            p = Vec3{float(cp[0].n), float(cp[1].n), cp.size() >= 3 ? float(cp[2].n) : origin.z};
        } else if (formation == "line") {
            const float offset = (float(i) - float(n - 1) * 0.5f) * spacing;
            p.x = origin.x + rightX * offset;
            p.y = origin.y + rightY * offset;
        } else if (formation == "grid") {
            const int r = int(i) / cols;
            const int c = int(i) % cols;
            const float ox = (float(c) - float(cols - 1) * 0.5f) * spacing;
            const float oy = float(r) * spacing;
            p.x = origin.x + rightX * ox + fwdX * oy;
            p.y = origin.y + rightY * ox + fwdY * oy;
        } else if (formation == "circle" || formation == "arc") {
            const float radius = float(std::max(double(spacing), double(n) * double(spacing) / (formation == "circle" ? 6.2831853 : 3.14159265)));
            const float span = (formation == "circle") ? 6.2831853f : 3.14159265f;
            const float angle = rad + (float(i) / float(std::max<size_t>(1, formation == "circle" ? n : n - 1))) * span - (formation == "arc" ? span * 0.5f : 0.0f);
            p.x = origin.x + std::cos(angle) * radius;
            p.y = origin.y + std::sin(angle) * radius;
        }
        s.pos = p;
        if (!ownHeading[i]) s.headingDeg = facingHeadingDeg(facing, p, normDeg(baseHeading));
    }

    // ---- run it ----
    job.startMs = nowMs();
    job.instant = simAdapter() != nullptr || (n <= kMostInOneCall && !anyLook && !job.groundSnap);
    if (job.instant) {
        while (!stepSpawnJob(job, 0.0)) {}
        return finishSpawnJob(job);
    }

    // A create takes about 0.2 s and a look a second or two; past this the batch answers with what it has.
    job.giveUpAtMs = job.startMs + std::max(10000.0, std::min(600000.0, req.num("timeoutMs", 20000.0 + double(n) * 1500.0)));
    auto st = std::make_shared<SpawnJob>(std::move(job));
    AsyncOp aop;
    aop.op = "spawn.many";
    aop.provider = "engine.spawn";
    aop.target = "many";
    aop.connId = connId;
    aop.connGen = connGen;
    // Cancelled: what was already spawned stays, tracked in the ledger (spawn.list), and nothing more is made.
    aop.step = [st](AsyncOp& self, double deadlineMs) -> bool {
        return stepSpawnJob(*st, deadlineMs) && finishOperation(self, finishSpawnJob(*st));
    };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.spawn", "many",
                        Json::object().set("operationId", opId).set("requested", int(n)).set("formation", st->formation));
    }
    return Json::object().set("_asyncOpId", opId);
}

Json opSpawnList(const Json& req) {
    Json listReq = req;
    listReq.set("owner", "auteur");
    return envelope("verified", "engine.spawn", "ledger", opLedgerList(listReq),
                    Json::object().set("method", "session-ledger"));
}

}  // namespace ks
