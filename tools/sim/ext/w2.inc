// w2: an inventory for the simulator, as far as natives reach it, and the getters the ped-task readbacks use.
//
// The weapon grant itself is in truth/d_weapons.inc. Here is everything after a weapon is on the body: ammo types, counts and maxima, the current weapon with an equip
// that takes a few frames (the equip animation), and the weapon object in hand. The player starts with four weapons:
//   Klose K17 (gun, 40 of 100 rounds), Sticky Bomb (throwable, 2 of 5), Combat Knife (melee, no ammo),
//   Flash Grenade (throwable whose maximum the game "does not report", and that keeps at most 10), AdB FRA (long gun,
//   30 of 300). A ped seated in a vehicle draws nothing here: every equip request is ignored (in game a seated player
//   drew no long gun), so the grant's "not drawn" answers can be checked.

static uint32_t w2Joaat(const char* s) {
    uint32_t h = 0;
    for (; *s; ++s) {
        char c = *s;
        if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
        h += uint8_t(c);
        h += h << 10;
        h ^= h >> 6;
    }
    h += h << 3;
    h ^= h >> 11;
    h += h << 15;
    return h;
}

struct W2Weapon {
    uint32_t hash;
    const char* group;
    const char* ammo;  // nullptr: no ammo type
    int max;           // 0: the game reports no maximum
    int cap;           // what SET_PED_AMMO_BY_TYPE keeps at most
    int start;
    int mag = 0;       // rounds in a magazine (0: 12)
};
static const W2Weapon kW2Weapons[] = {
    {0x5875B5DCu, "GROUP_PISTOL", "AMMO_PISTOL", 100, 100, 40},
    {0x25EAE03Cu, "GROUP_THROWN", "AMMO_STICKYBOMB", 5, 5, 2},
    {0x4969611Cu, "GROUP_MELEE", nullptr, 0, 0, 0},
    {0x82ACE2D4u, "GROUP_THROWN", "AMMO_FLASHGRENADE", 0, 10, 1},
    {0xD20C3144u, "GROUP_RIFLE", "AMMO_RIFLE", 300, 300, 30},
};
// The other weapons of the game, from this computer's facts (gen.mjs writes the list; without the facts it is empty).
static const W2Weapon kW2More[] = {
#include "sim_weapons.h"
    {0u, "", nullptr, 0, 0, 0},
};
constexpr uint32_t kW2Unarmed = 0x5595784Fu;
constexpr double kW2EquipSeconds = 0.35;

static const W2Weapon* w2Weapon(uint32_t h) {
    for (const W2Weapon& w : kW2Weapons)
        if (w.hash == h) return &w;
    for (const W2Weapon& w : kW2More)
        if (h && w.hash == h) return &w;
    return nullptr;
}
static const W2Weapon* w2ByAmmo(uint32_t type) {
    for (const W2Weapon& w : kW2Weapons)
        if (w.ammo && w2Joaat(w.ammo) == type) return &w;
    for (const W2Weapon& w : kW2More)
        if (w.ammo && w2Joaat(w.ammo) == type) return &w;
    return nullptr;
}
static std::string w2AmmoKey(uint32_t type) { return "w2ammo:" + std::to_string(type); }
static uint32_t w2Current(Ent* e) { return e->ext.count("w2cur") ? uint32_t(e->ext["w2cur"]) : kW2Unarmed; }

SIM_FRAME(w2inventory) {
    auto it = g_world.find(kPlayer);
    if (it != g_world.end() && !it->second.ext.count("w2seeded")) {
        Ent& p = it->second;
        p.ext["w2seeded"] = 1;
        p.ext["w2cur"] = kW2Unarmed;
        for (const W2Weapon& w : kW2Weapons) {
            p.weapons.insert(w.hash);
            if (w.ammo) p.ext[w2AmmoKey(w2Joaat(w.ammo))] = w.start;
        }
    }
    // A switch of weapon lands after the equip animation, like the game's.
    for (auto& [id, e] : g_world) {
        if (!e.ext.count("w2pend")) continue;
        e.ext["w2pendT"] -= dt;
        if (e.ext["w2pendT"] <= 0) {
            e.ext["w2cur"] = e.ext["w2pend"];
            e.ext.erase("w2pend");
            e.ext.erase("w2pendT");
        }
    }
}

SIM_NATIVE(IS_PED_CARRYING_WEAPON) { r[0] = e && e->weapons.count(uint32_t(a[2])) ? 1 : 0; }
SIM_NATIVE(GET_WEAPONTYPE_GROUP) {
    const W2Weapon* w = w2Weapon(uint32_t(a[0]));
    r[0] = w ? w2Joaat(w->group) : 0;
}
SIM_NATIVE(GET_PED_AMMO_TYPE_FROM_WEAPON) {
    const W2Weapon* w = w2Weapon(uint32_t(a[2]));
    r[0] = e && w && w->ammo ? w2Joaat(w->ammo) : 0;
}
// GET_MAX_AMMO(ped, int* out, weapon) -> BOOL
SIM_NATIVE(GET_MAX_AMMO) {
    const W2Weapon* w = w2Weapon(uint32_t(a[3]));
    if (!e || !w || !w->max || !a[2]) return;
    *reinterpret_cast<int32_t*>(a[2]) = w->max;
    r[0] = 1;
}
SIM_NATIVE(GET_PED_AMMO_BY_TYPE) {
    if (!e) return;
    const std::string k = w2AmmoKey(uint32_t(a[2]));
    r[0] = uint64_t(uint32_t(int32_t(e->ext.count(k) ? e->ext[k] : 0)));
}
SIM_NATIVE(SET_PED_AMMO_BY_TYPE) {
    if (!e) return;
    const W2Weapon* w = w2ByAmmo(uint32_t(a[2]));
    int n = int32_t(uint32_t(a[3]));
    if (w && w->cap > 0) n = std::min(n, w->cap);
    e->ext[w2AmmoKey(uint32_t(a[2]))] = std::max(0, n);
}
// GET_CURRENT_PED_WEAPON(ped, Hash* out, int, BOOL) -> BOOL
SIM_NATIVE(GET_CURRENT_PED_WEAPON) {
    if (!e || !a[2]) return;
    *reinterpret_cast<uint32_t*>(a[2]) = w2Current(e);
    r[0] = 1;
}
SIM_NATIVE(SET_CURRENT_PED_WEAPON) {
    if (!e || !e->weapons.count(uint32_t(a[2])) || w2Current(e) == uint32_t(a[2])) return;
    if (e->inVeh) return;  // seated: nothing is drawn
    // Asking again for the weapon already being drawn doesn't restart the draw (the game's equip carries on).
    if (e->ext.count("w2pend") && uint32_t(e->ext["w2pend"]) == uint32_t(a[2])) return;
    e->ext["w2pend"] = double(uint32_t(a[2]));
    e->ext["w2pendT"] = kW2EquipSeconds;
}
SIM_NATIVE(IS_PED_IN_ANY_VEHICLE) { r[0] = e && e->inVeh ? 1 : 0; }
// The weapon object in hand: guns and melee weapons have one once the equip has landed; throwables don't.
SIM_NATIVE(GET_CURRENT_PED_WEAPON_ENTITY_INDEX) {
    if (!e) return;
    const W2Weapon* w = w2Weapon(w2Current(e));
    if (!w || std::string(w->group) == "GROUP_THROWN") return;
    r[0] = 0x7A000000ull + e->id;
    r[1] = 0x2000000000003ull;
}

// ---- getters the ped-task readbacks use ----
SIM_NATIVE(_IS_ENTITY_FROZEN) { r[0] = e && e->frozen ? 1 : 0; }
SIM_NATIVE(_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS) { r[0] = e && e->blockingEvents ? 1 : 0; }
SIM_NATIVE(IS_PED_STILL) {
    if (e && e->inVeh) { r[0] = 1; return; }  // who sits in a car is still, however fast it goes (live)
    if (!e) return;
    const Ent* v = e->inVeh && g_world.count(e->inVeh) ? &g_world[e->inVeh] : e;
    r[0] = std::fabs(v->speed) < 0.05f ? 1 : 0;
}
SIM_NATIVE(SET_PED_COMBAT_MOVEMENT) { if (e) e->ext["w2combatMovement"] = double(int32_t(uint32_t(a[2]))); }
SIM_NATIVE(GET_PED_COMBAT_MOVEMENT) { if (e) r[0] = uint64_t(uint32_t(int32_t(e->ext.count("w2combatMovement") ? e->ext["w2combatMovement"] : 1))); }
SIM_NATIVE(SET_PED_COMBAT_RANGE) { if (e) e->ext["w2combatRange"] = double(int32_t(uint32_t(a[2]))); }
SIM_NATIVE(GET_PED_COMBAT_RANGE) { if (e) r[0] = uint64_t(uint32_t(int32_t(e->ext.count("w2combatRange") ? e->ext["w2combatRange"] : 1))); }
