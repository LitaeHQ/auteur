// Auteur - Settings the game takes and has no native to say back: settings.read, vehicle.lamp.
//
// Each of these natives answers nothing, and no other native reads what it wrote, so whether a setting was taken could only
// be guessed. What they write is read here from the same place they write it to, found in the natives' own code on build
// 1794606036. Every entity carries a number (+0x9C); the game's own small functions turn that number into one of the
// entity's records, and the settings are fields of those:
//
//   SET_PED_KEEP_TASK                       record "flags" +0x24, bit 20
//   SET_PED_CAN_RAGDOLL_FROM_PLAYER_IMPACT  record "flags" +0x28, bit 2 (set: forbidden)
//   SET_PED_CAN_RAGDOLL                     record "ragdoll" +0x4AC, low four bits (0: forbidden)
//   SET_RAGDOLL_BLOCKING_FLAGS              21 bits, each at a place of its own that a table names
//   SET_PED_COMBAT_ABILITY / _RANGE         record "mind" +0x15E4 / +0x15E8
//   SET_PED_TARGET_LOSS_RESPONSE            record "mind" +0x15F0
//   SET_DRIVER_ABILITY / _AGGRESSIVENESS    record "ride" +0xB10 / +0xB14
//   SET_PED_CAN_BE_KNOCKED_OFF_VEHICLE      record "ride" +0xB08, low three bits
//   SET_POLICE_IGNORE_PLAYER                record "player" +0x10, bit 11
//   SET_VEHICLE_LIGHTS, _INDICATOR_LIGHTS, _INTERIORLIGHT   named switches of the vehicle: a bit for each that is on, and
//                                           one for each that a script holds, so that the game leaves it alone
//   SET_VEHICLE_ACT_AS_IF_HAS_SIREN_ON      a list of the vehicles traffic gives way to: room, count, their numbers
//   _SET_LIGHTS_COLOR_FOR_ENTITY            a colour in the record of each light of the entity (red in the low byte)
//   _SET_MATERIAL_VECTOR_FOR_ENTITY         a list of shader variables of the entity, the newest first
//   SET_*_DENSITY_MULTIPLIER_THIS_FRAME     one number each for the whole game, back at the usual every frame
//   SET_BLIP_SPRITE                         the blip +0x100
//
// Two of a vehicle's lamps cannot be set by any native: both indicators at once (the native for one side puts the other
// out), and giving the headlights back to the game (SET_VEHICLE_LIGHTS does nothing for 0). vehicle.lamp calls what the
// lamp natives themselves call, under the same lock.
#include "engine/settings.h"
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cstring>
#include <map>

namespace ks {
namespace {


constexpr AdrOf kEntityRva = adr::entity_resolve;       // CEntity*(const Ref16*)
constexpr AdrOf kPedFlagsRva = adr::ped_flags;     // each of these: record*(uint32 entity number), null when it has none
constexpr AdrOf kPedRagdollRva = adr::ped_ragdoll;
constexpr AdrOf kPedBlockRva = adr::ped_blocks;
constexpr AdrOf kPedMindRva = adr::ped_combat;
constexpr AdrOf kPedRideRva = adr::ped_ride;
constexpr AdrOf kPedPlayerRva = adr::ped_player;
constexpr AdrOf kVehicleLampsRva = adr::vehicle_lamps;
constexpr AdrOf kSirenListRva = adr::siren_list;
constexpr AdrOf kEntityLightsRva = adr::entity_lights;
constexpr AdrOf kEntityShaderRva = adr::entity_shader;
constexpr AdrOf kSwitchIndexRva = adr::switch_index;  // uint32(uint32 name): 0..63, 64 when there is none by that name
constexpr AdrOf kSwitchSetRva = adr::switch_set;    // what every lamp native ends in
constexpr AdrOf kLockRva = adr::lock_acquire, kUnlockRva = adr::lock_release, kLockObjRva = adr::native_lock;  // the lock every native takes
constexpr AdrOf kBlockTableRva = adr::ragdoll_flag_places;   // 21 uint32: where each ragdoll blocking flag stands
constexpr AdrOf kShaderSideRva = adr::material_side;   // uint8: which of the record's lists is in use
constexpr AdrOf kBlipPoolRva = adr::blip_pool;     // the pool's address
constexpr FldOf kNumberOff = fld::entity_number;
constexpr int kBlockFlags = 21, kMostLights = 32, kMostVectors = 256;

bool g_faulted = false;

bool available(std::string* why) {
    static int state = 0;
    static std::string reason;
    if (simAdapter()) { if (why) *why = "the simulator keeps none of these settings"; return false; }
    if (g_faulted) { if (why) *why = "reading a setting faulted earlier in this session"; return false; }
    if (!state) {
        state = buildHas(GamePart::settings, &reason) ? 1 : -1;
    }
    if (state < 0 && why) *why = reason;
    return state > 0;
}

// ---- Reading ----------------------------------------------------------------------------------
using RecordFn = uint64_t(__fastcall*)(uint32_t);
uint64_t record(uint64_t rva, uint32_t number) { return reinterpret_cast<RecordFn>(gameBaseAddr() + rva)(number); }
template <class T> T at(uint64_t p) { return *reinterpret_cast<const T*>(p); }

struct Lamp { const char* name; uint32_t hash; };
// The switches the lamp natives write (their names are only known to the game as these numbers).
constexpr Lamp kLamps[] = {{"headlights", 0xC6A2C4F2u}, {"headlightsOther", 0x3EDD8F5Cu}, {"left", 0xE91D4563u}, {"right", 0xF9C8D7FCu}, {"hazard", 0x45497C0Du}, {"cabin", 0xBD3F844Bu}};
constexpr int kLampCount = int(sizeof kLamps / sizeof *kLamps);

struct Vector { int slot; uint32_t variable; float v[4]; };
struct Settings {
    bool ok = false, flags = false, ragdoll = false, mind = false, ride = false, player = false, lamps = false, siren = false, lights = false, shader = false;
    bool keepTask = false, playerImpact = false, canRagdoll = false, policeIgnore = false, sirenForTraffic = false;
    uint32_t blocking = 0, knock = 0;
    int32_t ability = 0, range = 0, targetLoss = 0;
    float driverAbility = 0, driverAggression = 0;
    int8_t lampOn[kLampCount] = {}, lampHeld[kLampCount] = {};  // -1: this vehicle has none by that name
    int lightCount = 0;
    uint32_t light[kMostLights] = {};
    bool lightOwn[kMostLights] = {};
    int vectorCount = 0;
    Vector vector[kMostVectors] = {};
};

// Each record is read by itself: one that does not look as expected costs its own fields and none of the others.
enum Part { kPartFlags, kPartRagdoll, kPartMind, kPartRide, kPartPlayer, kPartLamps, kPartSiren, kPartLights, kPartShader, kParts };
constexpr const char* kPartNames[kParts] = {"flags", "ragdoll", "mind", "ride", "player", "lamps", "siren", "lights", "shader variables"};
constexpr int kMostFaults = 3;  // after that many a part is left alone until the addon is loaded again
struct Fault { int count = 0; uint64_t at = 0, wanted = 0; } g_fault[kParts];
int noteFault(int part, const EXCEPTION_POINTERS* x) {
    Fault& f = g_fault[part];
    ++f.count;
    f.at = reinterpret_cast<uint64_t>(x->ExceptionRecord->ExceptionAddress);
    f.wanted = x->ExceptionRecord->NumberParameters > 1 ? x->ExceptionRecord->ExceptionInformation[1] : 0;
    return EXCEPTION_EXECUTE_HANDLER;
}

// A copy that says no instead of faulting. Not readMem: these lists can lie in memory shared with the graphics card, which
// that one leaves alone.
bool peek(uint64_t from, void* to, size_t n) {
    __try { std::memcpy(to, reinterpret_cast<const void*>(from), n); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
void readPart(Part part, uint32_t n, uint64_t base, Settings& s) {
    switch (part) {
        case kPartFlags: {
            const uint64_t flags = record(kPedFlagsRva, n), block = record(kPedBlockRva, n);
            if (flags) {
                s.flags = true;
                s.keepTask = (at<uint32_t>(flags + 0x24) >> 20) & 1;
                s.playerImpact = !((at<uint32_t>(flags + 0x28) >> 2) & 1);
                for (int i = 0; block && i < kBlockFlags; ++i) {
                    const uint32_t where = at<uint32_t>(base + kBlockTableRva + i * 4), bit = where & 0xFFFF;
                    if (bit >= 1024) continue;
                    const uint64_t word = (where & 0x10000 ? block + fld::block_bits : flags + 0x10) + (bit >> 5) * 4;
                    s.blocking |= ((at<uint32_t>(word) >> (bit & 31)) & 1) << i;
                }
            }
            break;
        }
        case kPartRagdoll: {
            if (const uint64_t r = record(kPedRagdollRva, n)) { s.ragdoll = true; s.canRagdoll = (at<uint32_t>(r + fld::ragdoll_can) & 0xF) != 0; }
            break;
        }
        case kPartMind: {
            if (const uint64_t m = record(kPedMindRva, n)) { s.mind = true; s.ability = at<int32_t>(m + fld::combat_ability); s.range = at<int32_t>(m + fld::combat_range); s.targetLoss = at<int32_t>(m + fld::combat_target_loss); }
            break;
        }
        case kPartRide: {
            if (const uint64_t r = record(kPedRideRva, n)) { s.ride = true; s.knock = at<uint32_t>(r + fld::ride_knock) & 7; s.driverAbility = at<float>(r + fld::ride_ability); s.driverAggression = at<float>(r + fld::ride_aggression); }
            break;
        }
        case kPartPlayer: {
            if (const uint64_t p = record(kPedPlayerRva, n)) { s.player = true; s.policeIgnore = (at<uint32_t>(p + 0x10) >> 11) & 1; }
            break;
        }
        case kPartLamps: {
            if (const uint64_t store = record(kVehicleLampsRva, n)) {
                s.lamps = true;
                for (int i = 0; i < kLampCount; ++i) {
                    const uint32_t bit = reinterpret_cast<uint32_t(__fastcall*)(uint32_t)>(base + kSwitchIndexRva)(kLamps[i].hash);
                    s.lampOn[i] = bit > 63 ? -1 : int8_t((at<uint64_t>(store + 0x20) >> bit) & 1);
                    s.lampHeld[i] = bit > 63 ? -1 : int8_t((at<uint64_t>(store + 0x28) >> bit) & 1);
                }
            }
            break;
        }
        case kPartSiren: {
            uint32_t head[2] = {}, numbers[256];
            if (!readMem(base + kSirenListRva, head, 8) || head[1] > head[0] || head[1] > 256 || (head[1] && !readMem(base + kSirenListRva + 8, numbers, head[1] * 4ull))) break;
            s.siren = true;
            for (uint32_t i = 0; i < head[1]; ++i) s.sirenForTraffic = s.sirenForTraffic || numbers[i] == n;
            break;
        }
        case kPartLights: {
            if (const uint64_t l = record(kEntityLightsRva, n)) {
                s.lights = true;
                const uint64_t list = at<uint64_t>(l + fld::lights_list);
                const uint32_t count = at<uint32_t>(l + fld::lights_count);
                for (uint32_t i = 0; list && i < count && s.lightCount < kMostLights; ++i) {
                    const uint64_t one = at<uint64_t>(list + i * 8), data = one ? at<uint64_t>(one + fld::light_data) : 0;
                    if (!data) continue;
                    s.lightOwn[s.lightCount] = (at<uint32_t>(one + fld::light_flags) & 0x40) != 0;
                    s.light[s.lightCount++] = at<uint32_t>(data + 0x3C);
                }
            }
            break;
        }
        case kPartShader: {
            const uint64_t holder = record(kEntityShaderRva, n), sets = holder ? at<uint64_t>(holder + 0x30) : 0;
            if (sets) {
                s.shader = true;
                const uint32_t side = at<uint8_t>(base + kShaderSideRva);
                for (int slot = 0; slot < 6; ++slot) {
                    const uint32_t which = at<uint8_t>(sets + slot + side * 6 + 0x19);
                    if (which >= 0x1E) continue;
                    // A slot can name a list that is no longer there, so everything from here on is read as if it were not.
                    uint64_t one = 0, group = 0, data = 0;
                    uint32_t now = 0;
                    uint16_t used = 0, room = 0;
                    if (!peek(sets + which * 8 + 0xA0, &one, 8) || !one || !peek(one + 0x18, &group, 8) || !group || !peek(group + 0x10, &now, 4) || now > 8) continue;  // which of its lists is in use
                    const uint64_t list = group + now * 48 + 0x18;
                    static uint8_t buf[0x10000];
                    if (!peek(list + 8, &data, 8) || !peek(list + 0x26, &used, 2) || !peek(list + 0x28, &room, 2) || !data || used > room || used > sizeof buf || !peek(data + room - used, buf, used)) continue;
                    for (uint32_t p = 0; p + 0x20 <= used && s.vectorCount < kMostVectors;) {
                        const uint32_t size = buf[p + 0xE], kind = buf[p + 0xF];
                        if (size < 0x10) break;
                        if (kind == 0xB && size >= 0x20) {
                            Vector& v = s.vector[s.vectorCount++];
                            v.slot = slot;
                            std::memcpy(&v.variable, buf + p + 8, 4);
                            std::memcpy(v.v, buf + p + 0x10, 16);
                        }
                        p += size;
                    }
                }
            }
            break;
        }
        default: break;
    }
}
void sehPart(Part part, uint32_t n, uint64_t base, Settings& s) {
    if (g_fault[part].count >= kMostFaults) return;
    __try {
        readPart(part, n, base, s);
    } __except (noteFault(part, GetExceptionInformation())) {
        // what it had begun to read is not to be trusted
        if (part == kPartFlags) s.flags = false;
        if (part == kPartLamps) s.lamps = false;
        if (part == kPartLights) { s.lights = false; s.lightCount = 0; }
        if (part == kPartShader) { s.shader = false; s.vectorCount = 0; }
        if (part == kPartMind) s.mind = false;
        if (part == kPartRide) s.ride = false;
        if (part == kPartRagdoll) s.ragdoll = false;
        if (part == kPartPlayer) s.player = false;
        if (part == kPartSiren) s.siren = false;
    }
}
bool sehNumber(uint64_t a, uint64_t b, uint64_t base, uint32_t& n) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try {
        const uint64_t ent = reinterpret_cast<uint64_t(__fastcall*)(const void*)>(base + kEntityRva)(ref);
        if (ent) n = at<uint32_t>(ent + kNumberOff);
        return ent != 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return false;
    }
}
bool sehLock(uint64_t base, bool take) {
    __try {
        reinterpret_cast<void(__fastcall*)(uint64_t)>(base + (take ? kLockRva : kUnlockRva))(base + kLockObjRva);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_faulted = true;
        return false;
    }
}
void sehRead(uint64_t a, uint64_t b, bool ped, bool vehicle, Settings& s) {
    const uint64_t base = gameBaseAddr();
    uint32_t n = 0;
    if (!sehLock(base, true)) return;  // as every native does: other threads of the game change these records
    if (sehNumber(a, b, base, n)) {
        s.ok = true;
        for (int p = 0; p < kParts; ++p)
            if (p >= kPartLights || (p <= kPartPlayer ? ped : vehicle)) sehPart(Part(p), n, base, s);
    }
    sehLock(base, false);
}

struct Blip { bool ok = false; uint32_t sprite = 0; uint64_t address = 0, place = 0; };
Blip readBlip(uint32_t id) {
    Blip b;
    uint64_t pool = 0, items = 0, tags = 0;
    uint32_t size = 0, room = 0, tag = 0, mask = 0;
    const uint32_t i = id >> 8;
    if (!int32_t(id) || int32_t(id) < 0 || !readMem(gameBaseAddr() + kBlipPoolRva, &pool, 8) || !pool || !readMem(pool, &items, 8) || !readMem(pool + 8, &size, 4) || !readMem(pool + 0xC, &room, 4) ||
        !readMem(pool + 0x28, &tags, 8) || !readMem(pool + 0x30, &mask, 4) || i >= room || !items || !readMem(tags + i * 4ull, &tag, 4) || (tag >> 24) != (id & 0x7F) || (~tag & mask)) return b;
    b.address = items + uint64_t(i) * size;
    uint8_t gone = 1;
    if (!readMem(b.address + 0x14A, &gone, 1) || gone) return b;
    b.ok = true;
    readMem(b.address + 0xB0, &b.place, 8);
    readMem(b.address + 0x100, &b.sprite, 4);
    return b;
}

// The map draws a blip at the size at +0xE8, with a second one beside it; the game writes the icon's own there with every icon, so a
// value that is not ours is a new icon's own. Where it stands and how it is kept: ViceHook 0.32.0's markerSize (src/spawn.cpp, MIT).
constexpr uint64_t kBlipSizeOff = 0xE8;
struct BlipSize { float scale = 1, own[2] = {}, put[2] = {}; };
std::map<int, BlipSize> g_blipSizes;  // script thread

bool sehPutSize(uint64_t at, const float (&v)[2]) {
    __try { std::memcpy(reinterpret_cast<void*>(at), v, sizeof v); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
// 1: it stands as asked. 0: not now (no size there yet). -1: the blip is gone.
int keepBlipSize(int id, BlipSize& s) {
    const Blip b = readBlip(uint32_t(id));
    if (!b.ok) return -1;
    float now[2], own[2], want[2];
    if (!readMem(b.address + kBlipSizeOff, now, sizeof now)) return 0;
    for (int i = 0; i < 2; ++i) {
        own[i] = now[i] == s.put[i] ? s.own[i] : now[i];
        if (!(own[i] > 0) || own[i] > 100) return 0;
        want[i] = own[i] * s.scale;
    }
    if (std::memcmp(now, want, sizeof now) && !sehPutSize(b.address + kBlipSizeOff, want)) return 0;
    std::memcpy(s.own, own, sizeof own);
    std::memcpy(s.put, want, sizeof want);
    return 1;
}
void tickBlipSizes(double) {
    for (auto it = g_blipSizes.begin(); it != g_blipSizes.end();) it = keepBlipSize(it->first, it->second) < 0 ? g_blipSizes.erase(it) : std::next(it);
}
void dropBlipSizes() { g_blipSizes.clear(); }

Json lampsJson(const Settings& s) {
    Json on = Json::object(), held = Json::object();
    for (int i = 0; i < kLampCount; ++i) {
        on.set(kLamps[i].name, s.lampOn[i] < 0 ? Json() : Json(s.lampOn[i] == 1));
        held.set(kLamps[i].name, s.lampHeld[i] < 0 ? Json() : Json(s.lampHeld[i] == 1));
    }
    return Json::object().set("on", std::move(on)).set("held", std::move(held));
}

// What the density natives of the game's streets hold: the functions that write them are in needs.h.
struct Density { const char* name; AdrOf rva; };
constexpr Density kDensities[] = {{"people", adr::density_people}, {"ambientPeople", adr::density_ambient}, {"scenarioPeople", adr::density_scenario}, {"traffic", adr::density_traffic}, {"parked", adr::density_parked}, {"mostPeople", adr::density_most}};

// { entity }, { blip } or { density: true }
Json opRead(const Json& req, int, uint64_t, std::string& err) {
    if (req.has("blip")) {
        const uint32_t id = uint32_t(int64_t(req.num("blip", 0)));
        const Blip b = readBlip(id);
        const std::string who = "blip:" + std::to_string(id);
        if (!b.ok) return envelope("failed", "engine.settings", who, {}, {}, {}, "there is no such blip");
        return envelope("verified", "engine.settings", who, Json::object().set("sprite", b.sprite ? Json(hex32(b.sprite)) : Json()).set("address", hex(b.address)).set("place", hex(b.place)), Json::object().set("method", "the blip's own record"));
    }
    if (req.boolean("density", false)) {
        Json v = Json::object();
        for (const Density& d : kDensities) { float f = 0; v.set(d.name, readMem(gameBaseAddr() + d.rva, &f, 4) ? Json(double(f)) : Json()); }
        return envelope("verified", "engine.settings", "game", std::move(v), Json::object().set("method", "the numbers the density natives write"));
    }
    Ent e;
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) { err = "that entity is gone"; return {}; }
    const std::string kind = entityKind(e);
    Settings s;
    sehRead(e.a, e.b, kind == "ped", kind == "vehicle", s);
    if (!s.ok) return envelope("failed", "engine.settings", ledgerIdOf(e), {}, {}, {}, g_faulted ? "reading it faulted" : "it is not loaded");
    Json v = Json::object().set("kind", kind);
    if (s.flags) v.set("keepTask", s.keepTask).set("ragdollFromPlayerImpact", s.playerImpact).set("ragdollBlocking", double(s.blocking));
    if (s.ragdoll) v.set("canRagdoll", s.canRagdoll);
    if (s.mind) v.set("combatAbility", s.ability).set("combatRange", s.range).set("targetLoss", s.targetLoss);
    if (s.ride) v.set("knockedOffVehicle", double(s.knock)).set("driverAbility", double(s.driverAbility)).set("driverAggressiveness", double(s.driverAggression));
    if (s.player) v.set("policeIgnore", s.policeIgnore);
    if (s.lamps) v.set("lamps", lampsJson(s));
    if (s.siren) v.set("sirenForTraffic", s.sirenForTraffic);
    if (s.lights) {
        Json list = Json::array();
        for (int i = 0; i < s.lightCount; ++i) list.push(Json::object().set("rgb", Json::array().push(int(s.light[i] & 0xFF)).push(int(s.light[i] >> 8 & 0xFF)).push(int(s.light[i] >> 16 & 0xFF))).set("own", s.lightOwn[i]));
        v.set("lights", std::move(list));
    }
    if (s.shader) {
        Json list = Json::array();
        for (int i = 0; i < s.vectorCount; ++i) list.push(Json::object().set("slot", s.vector[i].slot).set("variable", hex32(s.vector[i].variable)).set("value", Json::array().push(double(s.vector[i].v[0])).push(double(s.vector[i].v[1])).push(double(s.vector[i].v[2]))));
        v.set("shaderVectors", std::move(list));
    }
    std::vector<std::string> warnings;
    for (int i = 0; i < kParts; ++i)
        if (const Fault& f = g_fault[i]; f.count)
            warnings.push_back(std::string("reading the ") + kPartNames[i] + " faulted " + std::to_string(f.count) + " time(s), last at base+" + hex(f.at - gameBaseAddr()) + " for " + hex(f.wanted) + (f.count >= kMostFaults ? ": it is left out until the addon is loaded again" : ""));
    return envelope("verified", "engine.settings", ledgerIdOf(e), std::move(v), Json::object().set("method", "the fields the natives write, read from the entity's own records"), std::move(warnings));
}

// ---- A lamp no native can set --------------------------------------------------------------------
bool sehLamp(uint64_t a, uint64_t b, uint32_t name, bool on, bool hold) {
    alignas(16) uint64_t ref[2] = {a, b};
    alignas(16) uint8_t none[0x70] = {};  // the "when it is done" the natives leave empty
    const uint64_t base = gameBaseAddr();
    const auto lock = reinterpret_cast<void(__fastcall*)(uint64_t)>(base + kLockRva), unlock = reinterpret_cast<void(__fastcall*)(uint64_t)>(base + kUnlockRva);
    bool done = false, locked = false;
    __try {
        lock(base + kLockObjRva);
        locked = true;
        const uint64_t ent = reinterpret_cast<uint64_t(__fastcall*)(const void*)>(base + kEntityRva)(ref);
        if (const uint64_t store = ent ? record(kVehicleLampsRva, at<uint32_t>(ent + kNumberOff)) : 0) {
            // record, name, who asks (4: a script), on, even when held, hold it from now on, two delays, when done, again
            reinterpret_cast<void(__fastcall*)(uint64_t, const uint32_t*, uint8_t, uint8_t, uint8_t, uint8_t, int32_t, int32_t, void*, uint8_t)>(base + kSwitchSetRva)(store, &name, 4, on, 1, hold, 0, 0, none, 0);
            done = true;
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_faulted = true;
    }
    if (locked) __try { unlock(base + kLockObjRva); } __except (EXCEPTION_EXECUTE_HANDLER) { g_faulted = true; }
    return done;
}

// { vehicle, lamp: headlights | headlightsOther | left | right | hazard | cabin, on: bool, hold: bool }
Json opLamp(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent e;
    if (!parseReqEnt(req, "vehicle", e, err)) return {};
    if (!entityExists(e) || entityKind(e) != "vehicle") { err = "vehicle.lamp: that is no vehicle"; return {}; }
    const std::string name = req.str("lamp", "");
    int which = -1;
    for (int i = 0; i < kLampCount; ++i) if (name == kLamps[i].name) which = i;
    if (which < 0) { err = "vehicle.lamp: lamp is headlights, headlightsOther, left, right, hazard or cabin"; return {}; }
    const bool on = req.boolean("on", true), hold = req.boolean("hold", false);
    const std::string who = ledgerIdOf(e);
    if (!sehLamp(e.a, e.b, kLamps[which].hash, on, hold)) return envelope("failed", "engine.settings", who, {}, {}, {}, g_faulted ? "setting it faulted" : "this vehicle has no lamps");
    return settleLater("vehicle.lamp", "engine.settings", who, connId, connGen, 3, [e, who, which, on, hold]() -> Json {
        Settings s;
        sehRead(e.a, e.b, false, true, s);
        const bool ok = s.lamps && s.lampHeld[which] == int8_t(hold) && (!hold || s.lampOn[which] == int8_t(on));
        return envelope(!s.lamps ? "failed" : ok ? "verified" : "partial", "engine.settings", who, Json::object().set("lamps", s.lamps ? lampsJson(s) : Json()), Json::object().set("method", "the vehicle's switches, three frames later"), {}, ok ? "" : "the switch stands otherwise");
    });
}

const OpModule kSettings{"engine.settings", available, {
    {"settings.read", opRead, "entity: handle, or blip: its number, or density: true (the streets)", "read from where the natives write it", false},
    {"vehicle.lamp", opLamp, "vehicle; lamp: headlights | headlightsOther | left | right | hazard | cabin; on?: true; hold?: false (true: the game leaves it alone)", "the vehicle's switches three frames later", true},
}, {tickBlipSizes, nullptr, dropBlipSizes}};

Settings settingsOf(Ent e) {
    Settings s;
    if (available(nullptr) && entityExists(e)) { const std::string kind = entityKind(e); sehRead(e.a, e.b, kind == "ped", kind == "vehicle", s); }
    return s;
}

}  // namespace

bool readPedSettings(Ent ped, PedSettings& o) {
    if (simAdapter()) {
        Json r;
        std::string err;
        char id[48];
        snprintf(id, sizeof id, "0x%llX:0x%llX", static_cast<unsigned long long>(ped.a), static_cast<unsigned long long>(ped.b));
        if (!simAnswers("settings.read", Json::object().set("entity", id), r, err) || !err.empty()) return false;
        const Json* v = r.get("value");
        if (!v || v->str("kind") != "ped") return false;
        o.flags = o.ragdoll = o.mind = true;
        o.keepTask = v->boolean("keepTask", false); o.ragdollFromPlayer = v->boolean("ragdollFromPlayerImpact", true); o.canRagdoll = v->boolean("canRagdoll", true);
        o.blocking = uint32_t(v->num("ragdollBlocking", 0)); o.combatAbility = int(v->num("combatAbility", 0)); o.targetLoss = int(v->num("targetLoss", 0));
        return true;
    }
    const Settings s = settingsOf(ped);
    if (!s.ok) return false;
    o.flags = s.flags; o.ragdoll = s.ragdoll; o.mind = s.mind;
    o.keepTask = s.keepTask; o.ragdollFromPlayer = s.playerImpact; o.canRagdoll = s.canRagdoll;
    o.blocking = s.blocking; o.combatAbility = s.ability; o.targetLoss = s.targetLoss;
    return true;
}
bool readSirenForTraffic(Ent vehicle, bool& on) {
    const Settings s = settingsOf(vehicle);
    on = s.sirenForTraffic;
    return s.siren;
}
bool readLightColours(Ent e, std::vector<uint32_t>& out) {
    const Settings s = settingsOf(e);
    out.assign(s.light, s.light + s.lightCount);
    return s.ok;
}
bool readShaderVector(Ent e, int slot, uint32_t variable, Vec3& out) {
    const Settings s = settingsOf(e);
    for (int i = 0; i < s.vectorCount; ++i) if (s.vector[i].slot == slot && s.vector[i].variable == variable) { out = Vec3{s.vector[i].v[0], s.vector[i].v[1], s.vector[i].v[2]}; return true; }
    return false;
}
bool sizeBlip(int blip, float scale) {
    if (!available(nullptr) || !(scale > 0) || scale > 10) return false;
    BlipSize s;
    if (auto it = g_blipSizes.find(blip); it != g_blipSizes.end()) s = it->second;
    s.scale = scale;
    if (keepBlipSize(blip, s) < 0) return false;
    g_blipSizes[blip] = s;  // not there yet: the next frames put it on
    return true;
}
bool readBlipScale(int blip, float& scale) {
    const auto it = g_blipSizes.find(blip);
    const Blip b = readBlip(uint32_t(blip));
    float now = 0;
    if (it == g_blipSizes.end() || !b.ok || !(it->second.own[0] > 0) || !readMem(b.address + kBlipSizeOff, &now, sizeof now)) return false;
    scale = now / it->second.own[0];
    return true;
}
bool readBlipSprite(int blip, uint32_t& sprite) {
    if (!available(nullptr)) return false;
    const Blip b = readBlip(uint32_t(blip));
    sprite = b.sprite;
    return b.ok;
}

}  // namespace ks
