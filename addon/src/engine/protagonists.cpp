// Auteur - Protagonist switch: player control between Jason and Lucia, where you stand.
//
// Adapted from game::switchLead (game.cpp, MIT), which found the way in game on build 1794606036 and
// credits VISE's protagonist switcher for the arguments. Control moves through the switch core the game's own swap
// ends in, _CHANGE_PLAYER_TO_PED (player, ped, false, false, false). It is a body swap, not the game's switch scene:
// no character wheel, no sky camera, no fade.
//   1. Which lead you are: the ped of Jason's and of Lucia's persistent character, compared with the player's ped.
//      Only between the two leads, never into or out of a model.
//   2. The other lead's ped. One the game has parked is brought into the world from its persistent character.
//   3. That ped is unfrozen, shown, taken out of whatever it was doing and put beside you.
//   4. Never in the same frame as the move (VISE: that crashed the game a frame later): 0.3 s later, and once the
//      game's ready check says yes or 2 s have passed, the switch native is called with GET_PLAYER_INDEX's player.
//   5. When PLAYER_PED_ID is the other lead, the two trade places: you get the exact spot and heading you had, and
//      the one you left steps aside.
//   6. The game settles the new player; then the result is read back: the player's ped, which lead it is, how far
//      it stands from the spot and how far it is turned from the heading.
// Every wait is a step of an AsyncOp, so the game keeps
// running. Placement uses SET_ENTITY_COORDS_NO_OFFSET.
//
// The simulator has one player ped and no persistent characters, so there the switch is a stand-in: which lead you
// are is tracked here, and the answer says so ("simulated").
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <cmath>
#include <memory>

namespace ks {
namespace {

namespace nat = b1794606036::nat;
namespace pro = b1794606036::protagonist;

constexpr const char* kProvider = "engine.protagonist";
constexpr float kRadToDeg = 57.29577951308232f;
constexpr double kPollMs = 50.0;           // every wait below is polled this often
constexpr double kSpawnWaitMs = 3000.0;    // a parked lead coming into the world
constexpr double kRenderWaitMs = 2000.0;   // ...and being ready to render
constexpr double kBeforeSwitchMs = 300.0;  // between moving the ped and the switch
constexpr double kReadyWaitMs = 2000.0;    // the game's ready check; switched anyway after it
constexpr double kMovedWaitMs = 2000.0;    // PLAYER_PED_ID becoming the other lead
constexpr double kBeforeTradeMs = 150.0;   // a few frames after the switch, then the two trade places
constexpr double kSettleWaitMs = 3000.0;   // a player switch or a fade the game is still in
constexpr double kAfterSettleMs = 300.0;   // the game settles the new player (camera, inventory, partner)
constexpr float kBesideM = 1.5f;           // where the other lead is put before the switch: to your right
constexpr float kAsideM = -3.0f;           // where the one you left steps to: your other side
constexpr float kMaxPlaceErrM = 1.0f, kMaxHeightErrM = 1.5f, kMaxHeadingErrDeg = 15.0f;

bool g_switching = false;  // one switch at a time
int g_simLead = 0;         // simulator only: 1 Jason, 0 Lucia (its player starts as Lucia)

void note(const std::string& text) { logLine(("[Auteur] " + text).c_str()); }
const char* leadName(int lead) { return lead == 1 ? "Jason" : lead == 0 ? "Lucia" : "neither"; }
const char* leadKey(int lead) { return lead == 1 ? "jason" : lead == 0 ? "lucia" : "none"; }

// Ends an AsyncOp with an envelope. An operation knows fewer states than an envelope does.
bool finishOp(AsyncOp& self, Json env) {
    const std::string s = env.str("state");
    self.state = (s == "verified" || s == "partial" || s == "timed_out") ? s : (s == "dispatched" ? "partial" : "failed");
    if (self.state == "failed") self.error = env.str("reason", "failed");
    self.result = std::move(env);
    return true;
}

// ---- natives --------------------------------------------------------------------------------
Ent playerPed() {
    Ent e{};
    callEnt(nat::kPlayerPedId, nullptr, 0, &e);
    return e;
}
// The local player's index for _CHANGE_PLAYER_TO_PED: GET_PLAYER_INDEX, and 0 (what VISE's switcher passes) without it.
int playerIndex() {
    int64_t index = 0;
    return hasNative(nat::kGetPlayerIndex) && callInt(nat::kGetPlayerIndex, nullptr, 0, &index) ? int(index) : 0;
}
bool entFlag(uint64_t id, Ent e) {
    const uint64_t a[2] = {e.a, e.b};
    bool v = false;
    return callBool(id, a, 2, &v) && v;
}
bool globalFlag(uint64_t id) {
    bool v = false;
    return hasNative(id) && callBool(id, nullptr, 0, &v) && v;
}
bool inVehicle(Ent e) {
    const uint64_t a[5] = {e.a, e.b, 0, 0, 0};
    bool v = false;
    return callBool(nat::kIsPedInAnyVehicle, a, 5, &v) && v;
}
Vec3 coordsOf(Ent e) {
    const uint64_t a[3] = {e.a, e.b, 1};
    Vec3 p{};
    callVec3(nat::kGetEntityCoords, a, 3, &p);
    return p;
}
float headingOf(Ent e) {  // radians, as the game gives and takes it
    const uint64_t a[2] = {e.a, e.b};
    float h = 0;
    callFloat(nat::kGetEntityHeading, a, 2, &h);
    return h;
}
void setHeading(Ent e, float heading) {
    const uint64_t a[3] = {e.a, e.b, fCell(heading)};
    callVoid(nat::kSetEntityHeading, a, 3);
}
void place(Ent e, Vec3 p) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(p, c0, c1);
    const uint64_t a[8] = {e.a, e.b, c0, c1, 0, 0, 0, fCell(-1.0f)};
    callVoid(nat::kSetEntityCoordsNoOffset, a, 8);
}
// A point `right` metres to the entity's right, at its own height.
bool besideOf(Ent e, float right, Vec3& out) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(Vec3{right, 0.0f, 0.0f}, c0, c1);
    const uint64_t a[4] = {e.a, e.b, c0, c1};
    return callVec3(nat::kGetOffsetFromEntityInWorldCoords, a, 4, &out);
}

// ---- persistent characters ------------------------------------------------------------------
uint32_t leadHash(int lead) { return lead == 1 ? pro::kJason : pro::kLucia; }
// The ped the game has for a persistent-character record now (none while it's parked).
Ent perscharPed(Ent record) {
    Ent ped{};
    if (!record.valid()) return ped;
    const uint64_t a[2] = {record.a, record.b};
    callEnt(nat::kGetPerscharPedIndex, a, 2, &ped);
    return ped;
}
Ent leadPed(int lead) {
    const uint64_t a[1] = {leadHash(lead)};
    Ent record{};
    callEnt(nat::kGetPersistentCharacter, a, 1, &record);
    return perscharPed(record);
}
// 1 Jason, 0 Lucia, -1 neither: by the ped the game has for each.
int leadOf(Ent ped) {
    if (!entityExists(ped)) return -1;
    if (leadPed(1) == ped) return 1;
    if (leadPed(0) == ped) return 0;
    return -1;
}
// The record of a lead for bringing it into the world: created if the game has none, and valid.
Ent spawnableRecord(int lead) {
    Ent record{};
    if (!hasNative(nat::kCreatePersistentCharacter) || !hasNative(nat::kIsPersistentCharacterValid)) return record;
    const uint64_t a[1] = {leadHash(lead)};
    callEnt(nat::kCreatePersistentCharacter, a, 1, &record);
    return record.valid() && entFlag(nat::kIsPersistentCharacterValid, record) ? record : Ent{};
}

// Why control can't move now (nullptr: it can). Only natives whose meaning is known for this build.
const char* switchBlocked(Ent me) {
    if (!entityExists(me) || entFlag(nat::kIsEntityDead, me)) return "no player character to switch from";
    if (globalFlag(nat::kIsPlayerSwitchInProgress)) return "wait for the character switch to finish";
    if (globalFlag(nat::kIsScreenFadedOut)) return "wait for the loading screen to finish";
    if (inVehicle(me)) return "get out of the vehicle first";
    return nullptr;
}

// ---- the switch, across frames --------------------------------------------------------------
struct SwitchOp {
    enum Phase { Spawn, Render, Place, Ready, Moved, Trade, Settle, Verify };
    int fromLead = -1, toLead = -1;
    Ent from, target, record;
    bool brought = false;      // the other lead was parked and brought into the world for this
    bool readySaidYes = true;  // the game's ready check, when it was asked
    Vec3 spot{};
    float heading = 0;
    Phase phase = Place;
    double startMs = 0, phaseMs = 0, nextMs = 0;
};

Json switchValue(const SwitchOp& s, bool switched) {
    return Json::object()
        .set("from", leadKey(s.fromLead))
        .set("to", leadKey(s.toLead))
        .set("switched", switched)
        .set("broughtIntoWorld", s.brought)
        .set("elapsedMs", std::floor(nowMs() - s.startMs));
}

bool switchFail(SwitchOp& s, AsyncOp& self, const char* state, const std::string& reason) {
    g_switching = false;
    note(std::string("protagonist.switch to ") + leadName(s.toLead) + ": " + reason);
    return finishOp(self, envelope(state, kProvider, self.target, switchValue(s, false), {}, {}, reason));
}

// One frame of a switch. true: finished.
bool stepSwitch(SwitchOp& s, AsyncOp& self) {
    const double now = nowMs();
    if (now < s.nextMs) return false;
    s.nextMs = now + kPollMs;
    const std::string name = leadName(s.toLead);

    switch (s.phase) {
    case SwitchOp::Spawn: {  // the game parked them: wait for the ped of their persistent character
        const Ent ped = perscharPed(s.record);
        if (entityExists(ped)) {
            s.target = ped;
            s.phase = SwitchOp::Render;
            s.phaseMs = now;
            return false;
        }
        if (now - s.phaseMs >= kSpawnWaitMs) return switchFail(s, self, "failed", "the game wouldn't bring " + name + " into the world right now");
        return false;
    }
    case SwitchOp::Render: {
        const bool ready = !hasNative(nat::kIsPedReadyToRender) || entFlag(nat::kIsPedReadyToRender, s.target);
        if (!ready && now - s.phaseMs < kRenderWaitMs) return false;
        s.phase = SwitchOp::Place;
        return false;
    }
    case SwitchOp::Place: {
        if (!entityExists(s.target)) return switchFail(s, self, "failed", "the game wouldn't bring " + name + " into the world right now");
        if (entFlag(nat::kIsEntityDead, s.target)) return switchFail(s, self, "refused", name + " is down right now");
        if (playerPed() != s.from) return switchFail(s, self, "failed", "the player's ped changed before the switch");
        if (const char* blocked = switchBlocked(s.from)) return switchFail(s, self, "refused", blocked);
        s.spot = coordsOf(s.from);
        s.heading = headingOf(s.from);
        const uint64_t unfreeze[3] = {s.target.a, s.target.b, 0};
        callVoid(nat::kFreezeEntityPosition, unfreeze, 3);
        const uint64_t collide[5] = {s.target.a, s.target.b, 1, 1, 0};
        callVoid(nat::kSetEntityCollision, collide, 5);
        if (!entFlag(nat::kIsEntityVisible, s.target)) {
            const uint64_t show[3] = {s.target.a, s.target.b, 1};
            callVoid(nat::kSetEntityVisible, show, 3);
        }
        const uint64_t clear[4] = {s.target.a, s.target.b, 0, 0};  // out of whatever the game had them doing (a car too)
        callVoid(nat::kClearPedTasksImmediately, clear, 4);
        Vec3 beside{};
        if (!besideOf(s.from, kBesideM, beside)) beside = Vec3{s.spot.x + kBesideM, s.spot.y, s.spot.z};
        place(s.target, beside);
        setHeading(s.target, s.heading);
        s.phase = SwitchOp::Ready;
        s.phaseMs = now + kBeforeSwitchMs;  // never the same frame as the switch
        s.nextMs = s.phaseMs;
        return false;
    }
    case SwitchOp::Ready: {
        const bool ready = !hasNative(nat::kIsProtagonistPedReadyForSwitch) || entFlag(nat::kIsProtagonistPedReadyForSwitch, s.target);
        if (!ready && now - s.phaseMs < kReadyWaitMs) return false;
        s.readySaidYes = ready;  // still no after 2 s: switched anyway
        if (!entityExists(s.target)) return switchFail(s, self, "failed", name + " left the world before the switch");
        if (playerPed() != s.from) return switchFail(s, self, "failed", "the player's ped changed before the switch");
        const uint64_t a[6] = {uint64_t(uint32_t(playerIndex())), s.target.a, s.target.b, 0, 0, 0};
        unsigned fault = 0;
        callBool(nat::kChangePlayerToPed, a, 6, nullptr, &fault);  // its return isn't relied on: PLAYER_PED_ID is
        if (fault) return switchFail(s, self, "failed", "the game's switch faulted (" + hex(fault) + "); it was caught");
        s.phase = SwitchOp::Moved;
        s.phaseMs = now;
        return false;
    }
    case SwitchOp::Moved:
        if (playerPed() == s.target) {
            s.phase = SwitchOp::Trade;
            s.nextMs = now + kBeforeTradeMs;
            return false;
        }
        if (now - s.phaseMs >= kMovedWaitMs) return switchFail(s, self, "failed", "the game didn't switch to " + name);
        return false;
    case SwitchOp::Trade: {
        const bool fromThere = entityExists(s.from);
        Vec3 aside{};
        if (fromThere && besideOf(s.from, kAsideM, aside)) place(s.from, aside);  // the one you left: a step to your other side
        place(s.target, s.spot);
        setHeading(s.target, s.heading);
        if (fromThere) setHeading(s.from, s.heading);
        s.phase = SwitchOp::Settle;
        s.phaseMs = now;
        return false;
    }
    case SwitchOp::Settle:
        if ((globalFlag(nat::kIsPlayerSwitchInProgress) || globalFlag(nat::kIsScreenFadedOut)) && now - s.phaseMs < kSettleWaitMs) return false;
        s.phase = SwitchOp::Verify;
        s.nextMs = now + kAfterSettleMs;
        return false;
    case SwitchOp::Verify:
        break;
    }

    // Read back: who the player is, and where and which way they stand.
    const Ent me = playerPed();
    if (me != s.target) return switchFail(s, self, "failed", "control didn't stay with " + name);
    const int lead = leadOf(me);
    const Vec3 at = coordsOf(me);
    const float placeErr = dist2(at, s.spot), heightErr = std::fabs(at.z - s.spot.z);
    float headingErr = std::fmod(std::fabs(headingOf(me) - s.heading) * kRadToDeg, 360.0f);
    if (headingErr > 180.0f) headingErr = 360.0f - headingErr;

    std::vector<std::string> warnings;
    if (lead != s.toLead) warnings.push_back(std::string("the player's ped isn't the one the game has for ") + name + " now");
    if (placeErr > kMaxPlaceErrM || heightErr > kMaxHeightErrM) warnings.push_back("you aren't standing on the spot you had");
    if (headingErr > kMaxHeadingErrDeg) warnings.push_back("you aren't facing the way you were");
    const bool allGood = warnings.empty();
    if (!s.readySaidYes) warnings.push_back("the game's ready check still said no after 2 s; switched anyway");
    if (s.brought) {
        warnings.push_back(name + " wasn't out in the world and was brought in for the swap: if this part of the story is the other "
                                  "one's, swap back before starting a mission or saving");
    }
    Json value = switchValue(s, true)
                     .set("ped", entStr(s.target))
                     .set("previousPed", entStr(s.from))
                     .set("pos", Json::array().push(at.x).push(at.y).push(at.z))
                     .set("headingDeg", std::fmod(headingOf(me) * kRadToDeg + 360.0f, 360.0f));
    if (hasNative(nat::kGetPlayerCharacterHash)) {
        const uint64_t a[1] = {uint64_t(uint32_t(playerIndex()))};
        int64_t character = 0;
        if (callInt(nat::kGetPlayerCharacterHash, a, 1, &character)) value.set("characterHash", hex32(uint32_t(character)));
    }
    g_switching = false;
    note(std::string("protagonist.switch: now ") + name + (s.brought ? ", brought into the world for it" : ""));
    return finishOp(self, envelope(allGood ? "verified" : "partial", kProvider, self.target, std::move(value),
                                   Json::object()
                                       .set("method", "PLAYER_PED_ID+persistent-character-ped")
                                       .set("positionErrorM", placeErr)
                                       .set("heightErrorM", heightErr)
                                       .set("headingErrorDeg", headingErr),
                                   std::move(warnings)));
}

// The simulator's stand-in: its one player ped stays where it is, and which lead it is changes here.
Json simSwitch(int want) {
    const Ent me = playerPed();
    if (!entityExists(me)) return envelope("failed", kProvider, "player", {}, {}, {}, "no player character to switch from");
    const int from = g_simLead, to = want < 0 ? 1 - from : want;
    const Vec3 spot = coordsOf(me);
    const float heading = headingOf(me);
    g_simLead = to;
    const Vec3 at = coordsOf(me);
    return envelope("verified", kProvider, "player",
                    Json::object()
                        .set("from", leadKey(from))
                        .set("to", leadKey(to))
                        .set("switched", from != to)
                        .set("simulated", true)
                        .set("ped", entStr(me))
                        .set("pos", Json::array().push(at.x).push(at.y).push(at.z))
                        .set("headingDeg", std::fmod(headingOf(me) * kRadToDeg + 360.0f, 360.0f)),
                    Json::object()
                        .set("method", "simulator-lead-state")
                        .set("positionErrorM", dist3(at, spot))
                        .set("headingErrorDeg", std::fabs(headingOf(me) - heading) * kRadToDeg),
                    {"simulator: it has one player ped and no persistent characters, so only which lead you are is tracked"});
}

}  // namespace

bool protagonistAvailable(std::string* why) {
    if (simAdapter()) return true;
    static int state = 0;  // 0 unchecked, 1 ready, -1 not this game
    static std::string stateWhy;
    if (!state) {
        state = -1;
        static const struct { uint64_t id; const char* name; } kNeeded[] = {
            {nat::kPlayerPedId, "PLAYER_PED_ID"},
            {nat::kChangePlayerToPed, "_CHANGE_PLAYER_TO_PED"},
            {nat::kGetPersistentCharacter, "VI_GET_PERSISTENT_CHARACTER"},
            {nat::kGetPerscharPedIndex, "_GET_PERSCHAR_PED_INDEX"},
            {nat::kGetEntityCoords, "GET_ENTITY_COORDS"},
            {nat::kSetEntityCoordsNoOffset, "SET_ENTITY_COORDS_NO_OFFSET"},
            {nat::kGetEntityHeading, "GET_ENTITY_HEADING"},
            {nat::kSetEntityHeading, "SET_ENTITY_HEADING"},
        };
        if (checkBuild1794606036(&stateWhy)) {
            state = 1;
            for (const auto& n : kNeeded) {
                if (hasNative(n.id)) continue;
                state = -1;
                stateWhy = std::string("the game has no ") + n.name + " native";
                break;
            }
        }
    }
    if (state < 0 && why) *why = stateWhy;
    return state > 0;
}

// protagonist.switch { to?: "jason" | "lucia" | "other", async? }: player control to the other lead (or the named
// one), on the spot and heading you have.
Json opProtagonistSwitch(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const std::string to = lowerStr(req.str("to", "other"));
    int want = -1;  // 1 Jason, 0 Lucia, -1 the other one
    if (to == "jason" || to == "player_jason") want = 1;
    else if (to == "lucia" || to == "player_lucia") want = 0;
    else if (to != "other" && to != "toggle") { err = "protagonist.switch: \"to\" is \"jason\", \"lucia\" or \"other\""; return {}; }

    std::string why;
    if (!protagonistAvailable(&why)) return envelope("unsupported", kProvider, "player", {}, {}, {}, why);
    if (simAdapter()) return simSwitch(want);
    if (g_switching) return envelope("refused", kProvider, "player", {}, {}, {}, "a protagonist switch is already running");

    const Ent me = playerPed();
    const int now = leadOf(me);
    if (now < 0) return envelope("refused", kProvider, "player", {}, {}, {}, "you aren't Jason or Lucia right now");
    auto st = std::make_shared<SwitchOp>();
    st->fromLead = now;
    st->toLead = want < 0 ? 1 - now : want;
    st->from = me;
    st->startMs = nowMs();
    if (st->toLead == now) {
        return envelope("verified", kProvider, "player", switchValue(*st, false).set("ped", entStr(me)),
                        Json::object().set("method", "persistent-character-ped"));
    }
    if (const char* blocked = switchBlocked(me)) return envelope("refused", kProvider, "player", switchValue(*st, false), {}, {}, blocked);

    // The other lead: out in the world, or parked and brought in from their persistent character.
    const std::string name = leadName(st->toLead);
    st->target = leadPed(st->toLead);
    if (!entityExists(st->target) || entFlag(nat::kIsEntityDead, st->target)) {
        st->record = spawnableRecord(st->toLead);
        st->target = perscharPed(st->record);
        if (!st->record.valid() || (!entityExists(st->target) && !hasNative(nat::kForceSpawnPerschar))) {
            return envelope("failed", kProvider, "player", switchValue(*st, false), {}, {}, "the game wouldn't bring " + name + " into the world right now");
        }
        if (!entityExists(st->target)) {
            const uint64_t a[2] = {st->record.a, st->record.b};
            callVoid(nat::kForceSpawnPerschar, a, 2);
            st->brought = true;
            st->phase = SwitchOp::Spawn;
            st->phaseMs = st->startMs;
        }
    }

    g_switching = true;
    AsyncOp aop;
    aop.op = "protagonist.switch";
    aop.provider = kProvider;
    aop.target = "player";
    aop.connId = connId;
    aop.connGen = connGen;
    aop.cleanup = [](AsyncOp&) { g_switching = false; };
    aop.step = [st](AsyncOp& self, double) -> bool { return stepSwitch(*st, self); };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", kProvider, "player", switchValue(*st, false).set("operationId", opId));
    }
    return Json::object().set("_asyncOpId", opId);
}

}  // namespace ks
