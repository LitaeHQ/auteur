// Auteur - The dials of the world and of one person that natives set and no native says back: dials.read.
//
// How high the water stands, how rough the sea is, where the wind blows to, whether somebody's
// ammo runs out or a thing has weight. Each is read where the native writes it, found in the natives' own code on build
// 1794606036:
//
//   _SET_GLOBAL_WATER_HEIGHT_OFFSET              one number, metres
//   _OVERRIDE_OCEAN_BEAUFORT_SCALE               a switch (0: the weather decides) and the number 0 to 12
//   SET_WIND_SPEED                               a switch and one number, m/s: the wind is the stronger of that and the weather's
//   SET_WIND_DIRECTION                           one number, radians; below 0 the weather decides
//   SET_ENTITY_HAS_GRAVITY                       the entity's record at +0x38, there +0x18 bit 6 (set: no weight)
//   SET_PED_INFINITE_AMMO_CLIP                   record "combat" +0x15D4, bit 11
//   _SET_PED_INVENTORY_INFINITE_AMMO             the inventory +0x44C, bit 4 (clear: endless), turned and mixed with the byte
//                                                after it, as the game keeps numbers that people like to change
#include "engine/builds/b1794606036.h"
#include "engine/builds/build.h"
#include "runtime/runtime.h"

namespace ks {
namespace {

bool g_faulted = false;

bool available(std::string* why) {
    static int state = 0;
    static std::string reason;
    if (simAdapter()) { if (why) *why = "the simulator keeps none of these settings"; return false; }
    if (g_faulted) { if (why) *why = "reading a setting faulted earlier in this session"; return false; }
    if (!state) state = buildHas(GamePart::dials, &reason) ? 1 : -1;
    if (state < 0 && why) *why = reason;
    return state > 0;
}

template <class T> T at(uint64_t p) { return *reinterpret_cast<const T*>(p); }

struct Person { bool ok = false, weight = true, ped = false, combat = false, ammo = false, magazine = false; };

// The game writes the byte as rol8(value, n) ^ k with k = rol8(key, 1) and n = 3 - (k & 3).
uint8_t unmixed(uint8_t kept, uint8_t key) {
    const uint8_t k = uint8_t(key << 1 | key >> 7), v = kept ^ k;
    const int n = 3 - (k & 3);
    return uint8_t(v >> n | v << (8 - n));
}

bool sehLock(uint64_t base, bool take) {
    __try {
        reinterpret_cast<void(__fastcall*)(uint64_t)>(base + (take ? adr::lock_acquire : adr::lock_release))(base + adr::native_lock);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) { g_faulted = true; return false; }
}
void sehPerson(uint64_t a, uint64_t b, bool ped, Person& o) {
    alignas(16) uint64_t ref[2] = {a, b};
    const uint64_t base = gameBaseAddr();
    __try {
        const uint64_t ent = reinterpret_cast<uint64_t(__fastcall*)(const void*)>(base + adr::entity_resolve)(ref);
        if (!ent) return;
        o.ok = true;
        if (const uint64_t body = at<uint64_t>(ent + 0x38)) o.weight = !(at<uint8_t>(body + 0x18) >> 6 & 1);
        if (!ped) return;
        using RecordFn = uint64_t(__fastcall*)(uint32_t);
        const uint32_t n = at<uint32_t>(ent + fld::entity_number);
        if (const uint64_t c = reinterpret_cast<RecordFn>(base + adr::ped_combat)(n)) { o.combat = true; o.magazine = at<uint32_t>(c + 0x15D4) >> 11 & 1; }
        if (const uint64_t i = reinterpret_cast<RecordFn>(base + adr::ped_inventory)(n)) { o.ped = true; o.ammo = !(unmixed(at<uint8_t>(i + 0x44C), at<uint8_t>(i + 0x44D)) >> 4 & 1); }
    } __except (EXCEPTION_EXECUTE_HANDLER) { g_faulted = true; o.ok = false; }
}

// { entity? }: with one also what is set on it
Json opRead(const Json& req, int, uint64_t, std::string& err) {
    const uint64_t base = gameBaseAddr();
    float level = 0, waves = 0, wind = 0, least = 0;
    uint8_t held = 0;
    uint32_t forced = 0;
    if (!readMem(base + adr::water_level, &level, 4) || !readMem(base + adr::sea_forced, &forced, 4) || !readMem(base + adr::sea_waves, &waves, 4) || !readMem(base + adr::wind_direction, &wind, 4) || !readMem(base + adr::wind_held, &held, 1) || !readMem(base + adr::wind_least, &least, 4))
        return envelope("failed", "engine.dials", "game", {}, {}, {}, "the numbers cannot be read");
    Json v = Json::object().set("waterLevelM", double(level)).set("wavesForced", forced != 0).set("waves", double(waves)).set("windDirectionRad", double(wind)).set("windLeastMs", held ? double(least) : 0.0);
    std::string who = "game";
    if (req.has("entity")) {
        Ent e;
        if (!parseReqEnt(req, "entity", e, err)) return {};
        if (!entityExists(e)) { err = "that entity is gone"; return {}; }
        who = ledgerIdOf(e);
        Person p;
        if (sehLock(base, true)) { sehPerson(e.a, e.b, entityKind(e) == "ped", p); sehLock(base, false); }  // as every native does
        if (!p.ok) return envelope("failed", "engine.dials", who, {}, {}, {}, g_faulted ? "reading it faulted" : "it is not loaded");
        v.set("gravity", p.weight);
        if (p.ped) v.set("endlessAmmo", p.ammo);
        // Who has not fought yet has no such record, and nothing endless in it.
        if (p.ped) v.set("endlessMagazine", p.combat && p.magazine);
    }
    return envelope("verified", "engine.dials", who, std::move(v), Json::object().set("method", "read where the natives write them"));
}

const OpModule kDials{"engine.dials", available, {
    {"dials.read", opRead, "entity?: handle", "how high the water stands, waves, wind; of an entity: weight, endless ammo", false},
}};

}  // namespace
}  // namespace ks
