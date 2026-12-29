// Particle effects, settings that no native reads back, how busy the streets are, police who are sent, doors of buildings.
namespace truth {
// ---- effects: nothing is drawn, but one that was started is there until it is stopped or its thing is gone ----
struct Puff { uint64_t on; float x, y, z; };
std::map<int, Puff> g_puffs;
int g_nextPuff = 1;
int puff(uint64_t on, float x, float y, float z) { g_puffs[g_nextPuff] = {on, x, y, z}; return g_nextPuff++; }
// One that is over by itself cannot be started to last: the game gives no handle for it.
bool burst(uint64_t effect) {
    static const Table t = tableOf(L"bursts.bin");
    const auto* b = reinterpret_cast<const uint32_t*>(t.at);
    return b && std::binary_search(b, b + t.bytes / 4, uint32_t(effect));
}
SIM_NATIVE(REQUEST_NAMED_PTFX_ASSET) { (void)a; }
SIM_NATIVE(HAS_NAMED_PTFX_ASSET_LOADED) { r[0] = uint32_t(a[0]) != 0; }
SIM_NATIVE(REMOVE_NAMED_PTFX_ASSET) { (void)a; }
SIM_NATIVE(USE_PARTICLE_FX_ASSET) { (void)a; r[0] = 1; }
SIM_NATIVE(_START_PTFX_LOOPED_AT_COORD) { if (burst(a[0])) return; float x, y, z; getVec(a + 1, x, y, z); r[0] = uint64_t(puff(0, x, y, z)); }
SIM_NATIVE(_START_PTFX_LOOPED_ON_ENTITY) { if (burst(a[0])) return; if (const Ent* o = find(a + 1)) r[0] = uint64_t(puff(o->id, o->x, o->y, o->z)); }
SIM_NATIVE(_START_PTFX_LOOPED_ON_ENTITY_BONE) { if (burst(a[0])) return; if (const Ent* o = find(a + 1)) r[0] = uint64_t(puff(o->id, o->x, o->y, o->z)); }
SIM_NATIVE(DOES_PARTICLE_FX_LOOPED_EXIST) { auto it = g_puffs.find(int(a[0])); r[0] = it != g_puffs.end() && (!it->second.on || byId(it->second.on)); }
SIM_NATIVE(STOP_PARTICLE_FX_LOOPED) { g_puffs.erase(int(a[0])); }
SIM_NATIVE(REMOVE_PARTICLE_FX) { g_puffs.erase(int(a[0])); }
SIM_NATIVE(REMOVE_PARTICLE_FX_IN_RANGE) { float x, y, z; getVec(a, x, y, z); for (auto it = g_puffs.begin(); it != g_puffs.end();) it = !it->second.on && std::hypot(it->second.x - x, it->second.y - y) <= asFloat(a[2]) ? g_puffs.erase(it) : std::next(it); }

// ---- settings: the game keeps them in the ped's own records, and settings.read finds them there ----
std::unordered_map<uint64_t, std::map<std::string, double>> g_kept;
void keep(const Ent* e, const char* name, double v) { if (e) g_kept[e->id][name] = v; }
SIM_NATIVE(SET_PED_KEEP_TASK) { keep(e, "keepTask", a[2] != 0); }
SIM_NATIVE(SET_PED_CAN_RAGDOLL) { if (e) e->ragdoll = a[2] != 0; }
SIM_NATIVE(SET_PED_CAN_RAGDOLL_FROM_PLAYER_IMPACT) { keep(e, "ragdollFromPlayerImpact", a[2] != 0); }
SIM_NATIVE(SET_RAGDOLL_BLOCKING_FLAGS) { if (e) g_kept[e->id]["ragdollBlocking"] = double(uint32_t(g_kept[e->id]["ragdollBlocking"]) | uint32_t(a[2])); }
SIM_NATIVE(CLEAR_RAGDOLL_BLOCKING_FLAGS) { if (e) g_kept[e->id]["ragdollBlocking"] = double(uint32_t(g_kept[e->id]["ragdollBlocking"]) & ~uint32_t(a[2])); }
SIM_NATIVE(SET_PED_COMBAT_ABILITY) { keep(e, "combatAbility", double(int32_t(a[2]))); }
SIM_NATIVE(SET_PED_COMBAT_RANGE) { keep(e, "combatRange", double(int32_t(a[2]))); if (e) e->ext["w2combatRange"] = double(int32_t(a[2])); }
SIM_NATIVE(SET_PED_TARGET_LOSS_RESPONSE) { keep(e, "targetLoss", double(int32_t(a[2]))); }
SIM_NATIVE(SET_PED_CAN_BE_KNOCKED_OFF_VEHICLE) { keep(e, "knockedOffVehicle", double(int32_t(a[2]))); }
SIM_NATIVE(SET_PED_MAX_HEALTH) { if (e) e->maxHealth = int32_t(a[2]); }
// The look somebody was made in or was given since. The game says 0 for the player.
SIM_NATIVE(_GET_EQUIPPED_OUTFIT_FOR_PED) { if (e && e != &g_world[kPlayer]) r[0] = e->activeLook; }
SIM_NATIVE(SET_DRIVER_ABILITY) { keep(e, "driverAbility", asFloat(a[2])); }
SIM_NATIVE(SET_DRIVER_AGGRESSIVENESS) { keep(e, "driverAggressiveness", asFloat(a[2])); }

// ---- how many people and cars there are: a number asked for holds for its own frame, then the usual stands again ----
struct Density { const char* name; float value; uint64_t frame; };
Density g_density[] = {{"people", 1, 0}, {"ambientPeople", 1, 0}, {"scenarioPeople", 1, 0}, {"traffic", 1, 0}, {"parked", 1, 0}, {"mostPeople", 1, 0}};
void density(int i, uint64_t cell) { g_density[i].value = i == 2 ? std::min(1.0f, asFloat(cell)) : asFloat(cell); g_density[i].frame = g_frame; }
float densityNow(int i) { const Density& d = g_density[i]; return i == 5 || (d.frame && g_frame - d.frame <= 3) ? d.value : 1.0f; }
SIM_NATIVE(SET_PED_DENSITY_MULTIPLIER_THIS_FRAME) { density(0, a[0]); }
SIM_NATIVE(_SET_AMBIENT_PED_DENSITY_MULTIPLIER_THIS_FRAME) { density(1, a[0]); }
SIM_NATIVE(SET_SCENARIO_PED_DENSITY_MULTIPLIER_THIS_FRAME) { density(2, a[0]); }
SIM_NATIVE(SET_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME) { density(3, a[0]); }
SIM_NATIVE(SET_RANDOM_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME) { (void)a; }
SIM_NATIVE(SET_PARKED_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME) { density(4, a[0]); }
SIM_NATIVE(_SET_MAX_AMBIENT_PED_DENSITY_MULTIPLIER) { density(5, a[0]); }

int wantedNow();
// ---- police who are sent: a car with two officers comes by road ----
int g_incident = -1, g_nextIncident = 1;
uint64_t g_unit = 0, g_unitDriver = 0;
SIM_NATIVE(_CREATE_LAW_DISPATCH_RESPONSE_FOR_COORDS) {
    if (!e) return;
    float x, y, z, g = 5;
    getVec(a + 2, x, y, z);
    if (g_incident >= 0) {  // the units of the one that is running answer
        if (Ent* v = byId(g_unit); v && inSeat(g_unit, -1) && inSeat(g_unit, -1)->id == g_unitDriver && std::hypot(v->x - x, v->y - y) < 300) { Car& c = car(*v); c.way = Way::there; c.x = x; c.y = y; c.z = z; v->hasDest = true; return; }
        g_incident = -1;
    }
    const RoadSpot road = roadBy(x, y - 110);
    const float x0 = road.x, y0 = mapOn() ? road.y : y - 110;
    simSupportBelow(x0, y0, z + 50, g);
    Ent& v = make(2, modelKey("stanierg2"), x0, y0, g + kRide, 0);
    v.seats = 4;
    const uint64_t id = v.id;
    for (int seat = -1; seat < 1; ++seat) { Ent& cop = make(1, modelKey("s_m_x_vb_policeambient_00"), x0, y0, g + 1); cop.inVeh = id; cop.seat = seat; if (seat == -1) g_unitDriver = cop.id; }
    Car& c = car(*byId(id));
    c.way = Way::there; c.cruise = 20; c.x = x; c.y = y; c.z = z; c.stop = 9; c.engine = c.siren = true;
    byId(id)->hasDest = true;
    g_unit = id;
    if (mapOn()) cannot("crowd");  // how many officers are near already
    r[0] = uint64_t(g_incident = g_nextIncident++);
}
SIM_NATIVE(IS_LAW_INCIDENT_ACTIVE) { (void)a; uint64_t none[8] = {}, stars[2] = {}; if (wantedNow() > 0) simNative_GET_PLAYER_WANTED_LEVEL(none, stars, 0, nullptr); r[0] = g_incident >= 0 || stars[0] > 0; }
SIM_NATIVE(_GET_WANTED_INCIDENT_FOR_PED) { (void)a; r[0] = uint64_t(int64_t(g_incident)); }
SIM_NATIVE(DELETE_INCIDENT) { if (int(int32_t(a[0])) == g_incident) g_incident = -1; }

// ---- the doors of buildings: one every 20 m, each in a wall that runs from west to east ----
struct Leaf { float ratio = 0, target = 0, automatic = 1.5f; bool locked = false, held = false, wasLocked = false, touched = false; };
std::map<uint64_t, Leaf> g_leaves;
constexpr float kDoorsEvery = 20, kLeafWide = 0.96f, kLeafHigh = 2.1f;
// With the real map they are the ones of the map: hung at one side, turned as the wall is.
struct LeafShape { float hinge[3], mid[3], wide, high, heading; uint64_t model; };
constexpr uint64_t kRealLeaf = 0xE000000000000000ull;
bool leafAt(uint64_t id, float& x, float& y, float& z);
bool leafShape(uint64_t id, LeafShape& s) {
    if ((id >> 48) == 0xE000) {
        const uint64_t i = id & 0xFFFFFFFFull;
        if (!mapOn() || i >= uint64_t(leavesMap().count)) return false;
        const ThingRow& t = leavesMap().items[i];
        const float c = std::cos(t.heading), n = std::sin(t.heading), u = (t.lo[0] + t.hi[0]) / 2, v = (t.lo[1] + t.hi[1]) / 2;
        s = {{t.x, t.y, t.z}, {t.x + c * u - n * v, t.y + n * u + c * v, t.z + (t.lo[2] + t.hi[2]) / 2}, t.hi[0] - t.lo[0], t.hi[2] - t.lo[2], t.heading, t.model};
        return true;
    }
    float x, y, z;
    if (!leafAt(id, x, y, z)) return false;
    s = {{x - kLeafWide / 2, y, z}, {x, y, z + kLeafHigh / 2}, kLeafWide, kLeafHigh, 0, 0x4E69F2A2D640B0C0ull};
    return true;
}
uint64_t leafId(int cx, int cy) { return 0xD000000000000000ull | (uint64_t(uint32_t(cx) & 0xFFFFFFu) << 24) | (uint32_t(cy) & 0xFFFFFFu); }
bool leafAt(uint64_t id, float& x, float& y, float& z) {
    if ((id >> 48) == 0xE000) { LeafShape s; if (!leafShape(id, s)) return false; x = s.mid[0]; y = s.mid[1]; z = s.hinge[2]; return true; }
    if ((id >> 48) != 0xD000) return false;
    const auto wide = [](uint64_t v) { return int(int32_t(uint32_t(v & 0xFFFFFFu) << 8) >> 8); };
    x = float(wide(id >> 24)) * kDoorsEvery + 7; y = float(wide(id)) * kDoorsEvery + 3; z = 5;
    if (wet(x, y)) return false;
    simSupportBelow(x, y, 500, z);
    return true;
}
Leaf& leaf(uint64_t id) {
    auto [it, fresh] = g_leaves.try_emplace(id);
    LeafShape s;
    if (fresh && (id >> 48) == 0xE000 && leafShape(id, s) && s.high < 1.6f && s.wide < 2) it->second.locked = it->second.wasLocked = false;  // garden gates are shut without a lock (live)
    else if (fresh) it->second.locked = it->second.wasLocked = (id * 2654435761u >> 7) % 3 == 0;  // a third of them are kept locked
    return it->second;
}
std::vector<uint64_t> leavesNear(float x, float y, float radius) {
    std::vector<std::pair<float, uint64_t>> l;
    const float reach = std::min(radius, 300.0f);  // doors are loaded only around the player
    if (mapOn()) leavesMap().around(x, y, reach, [&](const ThingRow&, uint32_t i) { float dx, dy, dz; if (leafAt(kRealLeaf | i, dx, dy, dz) && std::hypot(dx - x, dy - y) <= radius) l.push_back({std::hypot(dx - x, dy - y), kRealLeaf | i}); });
    else for (int cx = int(std::floor((x - reach) / kDoorsEvery)); cx <= int(std::ceil((x + reach) / kDoorsEvery)); ++cx)
        for (int cy = int(std::floor((y - reach) / kDoorsEvery)); cy <= int(std::ceil((y + reach) / kDoorsEvery)); ++cy) {
            float dx, dy, dz;
            const uint64_t id = leafId(cx, cy);
            if (leafAt(id, dx, dy, dz) && std::hypot(dx - x, dy - y) <= radius) l.push_back({std::hypot(dx - x, dy - y), id});
        }
    std::sort(l.begin(), l.end());
    std::vector<uint64_t> out;
    for (const auto& [d, id] : l) out.push_back(id);
    return out;
}
SIM_FRAME(leaves) {
    for (auto& [id, l] : g_leaves) l.ratio += std::max(-1.6f * float(dt), std::min(1.6f * float(dt), l.target - l.ratio));
    // Whoever walks into a door: a shut and locked one stops them, another swings away before them.
    if (mapOn()) {
        static std::map<uint64_t, std::pair<float, float>> from;
        for (auto& [id, p] : g_world) {
            if (p.kind != 1 || p.inVeh || p.speed < 0.2f) { from.erase(id); continue; }
            const auto before = from.find(id);
            const float px = p.x, py = p.y, pz = p.z, bx = before == from.end() ? px : before->second.first, by = before == from.end() ? py : before->second.second;
            float to[2] = {px, py};
            leavesMap().around(px, py, 2, [&](const ThingRow&, uint32_t i) {
                LeafShape s; float u, v, u0, v0;
                if (!leafShape(kRealLeaf | i, s) || std::fabs(pz - s.mid[2]) > 2) return;
                flat(s.mid[0], s.mid[1], s.heading, px, py, u, v); flat(s.mid[0], s.mid[1], s.heading, bx, by, u0, v0);
                if (std::fabs(u) > s.wide / 2 + 0.1f || std::fabs(v) > 0.45f) return;
                Leaf& l = leaf(kRealLeaf | i);
                if (l.locked && l.ratio < 0.5f) { const float w = std::copysign(0.45f, v0) - v; to[0] -= std::sin(s.heading) * w; to[1] += std::cos(s.heading) * w; }
                else if (l.ratio < 0.5f) l.target = v0 > 0 ? -1.0f : 1.0f;
            });
            p.x = to[0]; p.y = to[1];
            from[id] = {p.x, p.y};
        }
        return;
    }
    static std::map<uint64_t, float> was;
    for (auto& [id, p] : g_world) {
        if (p.kind != 1 || p.inVeh || p.speed < 0.2f) { was.erase(id); continue; }
        const auto before = was.find(id);
        const float y0 = before == was.end() ? p.y : before->second;
        float x, y, z;
        const uint64_t d = leafId(int(std::lround((p.x - 7) / kDoorsEvery)), int(std::lround((p.y - 3) / kDoorsEvery)));
        if (leafAt(d, x, y, z) && std::fabs(p.x - x) < 0.6f && std::fabs(p.y - y) < 0.45f && std::fabs(p.z - z) < 3) {
            Leaf& l = leaf(d);
            if (l.locked && l.ratio < 0.5f) p.y = y + std::copysign(0.45f, y0 - y);
            else if (l.ratio < 0.5f) l.target = y0 > y ? -1.0f : 1.0f;
        }
        was[id] = p.y;
    }
}
}  // namespace truth
