// Weapons: given (they arrive a moment later, as the game's own give does), aimed, fired round by round, thrown.
namespace truth {
struct Gift { uint64_t ped; uint32_t weapon; double at; };
std::vector<Gift> g_gifts;
std::map<std::pair<uint64_t, uint32_t>, int> g_rounds;  // in the magazine
bool isGun(uint32_t w) { const W2Weapon* k = w2Weapon(w); return k && k->ammo && std::string(k->group) != "GROUP_THROWN"; }
bool longGun(uint32_t w) { const W2Weapon* k = w2Weapon(w); const std::string g = k ? k->group : ""; return isGun(w) && g != "GROUP_PISTOL"; }
int magazine(uint32_t w) { const W2Weapon* k = w2Weapon(w); return !k || !k->ammo ? 0 : k->mag > 0 ? k->mag : 12; }
int total(Ent& e, uint32_t w) { const W2Weapon* k = w2Weapon(w); if (!k || !k->ammo) return 0; const auto it = e.ext.find(w2AmmoKey(w2Joaat(k->ammo))); return it == e.ext.end() ? 0 : int(it->second); }
int rounds(Ent& e, uint32_t w) {
    const auto [it, fresh] = g_rounds.try_emplace({e.id, w}, std::min(total(e, w), magazine(w)));
    if (it->second > total(e, w)) it->second = total(e, w);
    if (fresh || it->second == 0) it->second = std::min(total(e, w), magazine(w));
    return it->second;
}
// One round leaves the gun; false when it is empty or none is in the hand.
bool fireOne(Ent& e) {
    const uint32_t w = gunInHand(&e);
    if (!w || total(e, w) <= 0) return false;
    rounds(e, w);
    --g_rounds[{e.id, w}];
    e.ext[w2AmmoKey(w2Joaat(w2Weapon(w)->ammo))] -= 1;
    return true;
}
void wound(Ent& o, uint64_t by, int damage) {
    mind(o).hurtBy.push_back(by);
    if (o.invincible || o.health <= 0) return;
    if (o.kind == 2) { car(o).bodyHealth -= float(damage); return; }
    o.health -= damage;
    if (o.health <= 0) kill(o);
}
// Who or what stands nearest to a line that ends at a point: within reach of it, and before it.
Ent* struck(float x0, float y0, float z0, float x1, float y1, float z1, uint64_t not_) {
    const float dx = x1 - x0, dy = y1 - y0, len = std::max(0.01f, std::hypot(dx, dy)), ux = dx / len, uy = dy / len;
    Ent* best = nullptr; float at = len + 1.5f;
    for (auto& [id, o] : g_world) {
        if (id == not_ || o.kind == 3 || o.inVeh) continue;
        const float along = (o.x - x0) * ux + (o.y - y0) * uy, off = std::fabs((o.x - x0) * uy - (o.y - y0) * ux), h = z0 + (z1 - z0) * along / len;
        if (along > 0 && along < at && off < (o.kind == 2 ? 1.2f : 0.45f) && std::fabs(h - o.z) < 1.3f) { at = along; best = &o; }
    }
    return best;
}
void shootAhead(Ent& e) {
    if (!fireOne(e)) return;
    Ent* o = struck(e.x, e.y, e.z + 0.4f, e.x - std::sin(e.heading) * 60, e.y + std::cos(e.heading) * 60, e.z + 0.4f, e.id);
    if (o && !(e.id == kPlayer && o->kind == 1 && feeling(e, *o) <= 2)) wound(*o, e.id, 26);
}
SIM_FRAME(pockets) {  // in the game that was measured, the player has all the rounds there is room for
    static bool done = false;
    Ent* me = byId(kPlayer);
    if (done || !mapOn() || !me || !me->ext.count("w2seeded")) return;
    done = true;
    for (const W2Weapon& w : kW2Weapons) if (w.ammo && w.max > 0) me->ext[w2AmmoKey(w2Joaat(w.ammo))] = w.max;
}
SIM_FRAME(gifts) {
    for (auto it = g_gifts.begin(); it != g_gifts.end();) {
        if (now() < it->at) { ++it; continue; }
        if (Ent* e = byId(it->ped)) {
            const W2Weapon* k = w2Weapon(it->weapon);
            // The player has room for two long guns on the body: a third takes the place of the first.
            if (e->id == kPlayer && longGun(it->weapon)) {
                std::vector<uint32_t> have;
                for (uint32_t w : e->weapons) if (longGun(w)) have.push_back(w);
                if (have.size() >= 2) e->weapons.erase(have[0] == w2Current(e) ? have[1] : have[0]);
            }
            e->weapons.insert(it->weapon);
            if (k && !k->ammo) e->ext["w2cur"] = it->weapon;  // a club is in the hand as soon as it is there
            // Somebody who was made has no rounds until a script gives them; the player's pockets are full (SIM_FRAME(pockets)).
            if (k && k->ammo && e->id == kPlayer) { double& n = e->ext[w2AmmoKey(w2Joaat(k->ammo))]; n = std::max(n, double(std::max(1, std::min(magazine(it->weapon) * 2, std::max(1, k->cap))))); }
            if (!e->ext.count("w2cur")) e->ext["w2cur"] = kW2Unarmed;
        }
        it = g_gifts.erase(it);
    }
}
SIM_NATIVE(VI_GIVE_ITEM_TO_PED_ASYNC) { if (e && e->kind == 1 && w2Weapon(uint32_t(a[4]))) g_gifts.push_back({e->id, uint32_t(a[4]), now() + 120}); }
SIM_NATIVE(IS_WEAPON_VALID) { r[0] = w2Weapon(uint32_t(a[0])) != nullptr; }
SIM_NATIVE(REMOVE_ALL_PED_WEAPONS) { if (e) { e->weapons.clear(); e->ext["w2cur"] = kW2Unarmed; } }
SIM_NATIVE(_IS_WEAPON_THROWABLE) { const W2Weapon* k = w2Weapon(uint32_t(a[0])); r[0] = k && std::string(k->group) == "GROUP_THROWN"; }

// TASK_SHOOT_WITH_WEAPON(ped, record): 0x00 0 aim / 1 fire, 0x04 an entity or 0x30 a place, 0x40 for how long.
struct Thrown { uint32_t weapon; float x, y, z; double to; float ax, ay, az; double lands; };
std::vector<Thrown> g_thrown;
SIM_NATIVE(TASK_SHOOT_WITH_WEAPON) {
    if (!e || !a[2]) return;
    const auto* p = reinterpret_cast<const uint8_t*>(a[2]);
    int32_t what, ms; uint64_t who[2]; float at[3];
    memcpy(&what, p, 4); memcpy(who, p + 4, 16); memcpy(at, p + 0x30, 12); memcpy(&ms, p + 0x40, 4);
    const uint32_t hand = w2Current(e);
    const W2Weapon* k = w2Weapon(hand);
    if (e->inVeh || !k) return;
    if (std::string(k->group) == "GROUP_THROWN") {
        if (what == 1) { const Ent* o = find(who); g_thrown.push_back({hand, e->x, e->y, e->z, now() + 4000, o ? o->x : at[0], o ? o->y : at[1], o ? o->z : at[2], now() + 1100}); double& n = e->ext[w2AmmoKey(w2Joaat(k->ammo))]; n = std::max(0.0, n - 1); }
        return;
    }
    if (!isGun(hand)) return;
    Task t; t.what = what == 1 ? Do::shoot : Do::aim; t.who = find(who) ? who[0] : 0; t.x = at[0]; t.y = at[1]; t.z = at[2]; t.forMs = ms;
    give(e, a[0], t);
}
// What was thrown comes down where it was thrown at: a bottle burns there, a grenade goes off.
SIM_FRAME(thrown) {
    for (Thrown& t : g_thrown) {
        if (!t.lands || now() < t.lands) continue;
        t.lands = 0; t.x = t.ax; t.y = t.ay; t.z = t.az;
        if (t.weapon == 0x517AB3F0u) burnsAt(t.x, t.y, t.z);         // the molotov
        else if (t.weapon == 0xC24E18BFu) goesOff(t.x, t.y, t.z);    // the frag grenade
    }
    g_thrown.erase(std::remove_if(g_thrown.begin(), g_thrown.end(), [](const Thrown& t) { return now() > t.to; }), g_thrown.end());
}
SIM_NATIVE(IS_PROJECTILE_TYPE_WITHIN_DISTANCE) {
    float x, y, z;
    getVec(a, x, y, z);
    for (const Thrown& t : g_thrown) if (now() < t.to && t.weapon == uint32_t(a[2]) && std::hypot(t.x - x, t.y - y) < asFloat(a[3])) r[0] = 1;
}
SIM_NATIVE(_IS_PED_AIMING) { r[0] = e && gunInHand(e) && now() < mind(*e).aimTo; }
SIM_NATIVE(TASK_VEHICLE_AIM_AT_COORD) { if (e && e->inVeh && gunInHand(e)) mind(*e).aimTo = now() + 4000; }
SIM_NATIVE(TASK_VEHICLE_AIM_AT_PED) { if (e && e->inVeh && gunInHand(e)) mind(*e).aimTo = now() + 4000; }
SIM_NATIVE(_SHOOT_TRIGGER_AT_COORDS) {
    if (!e || now() > mind(*e).aimTo || !fireOne(*e)) return;
    float x, y, z;
    getVec(a + 2, x, y, z);
    Ent* o = struck(e->x, e->y, e->z + 0.4f, x, y, z, e->id);
    if (o && !(e->id == kPlayer && o->kind == 1 && feeling(*e, *o) <= 2)) wound(*o, e->id, 26);  // the player's bullets pass through a friend
    r[0] = 1;
}
SIM_NATIVE(SHOOT_SINGLE_BULLET_BETWEEN_COORDS) {
    float x0, y0, z0, x1, y1, z1;
    getVec(a, x0, y0, z0); getVec(a + 2, x1, y1, z1);
    const Ent* by = find(a + 7);
    if (Ent* o = struck(x0, y0, z0, x1, y1, z1, by ? by->id : 0)) wound(*o, by ? by->id : 0, int(int32_t(a[4])));
}
SIM_NATIVE(CLEAR_ENTITY_LAST_DAMAGE_ENTITY) { if (e) mind(*e).hurtBy.clear(); }
SIM_NATIVE(HAS_ENTITY_BEEN_DAMAGED_BY_ENTITY) { if (e) for (uint64_t id : mind(*e).hurtBy) if (id == a[2]) r[0] = 1; }
}  // namespace truth
