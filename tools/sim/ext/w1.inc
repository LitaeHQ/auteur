// Simulator: the world in three dimensions (slot w1). Line probes against the stacked surfaces of sim.cpp's ground
// model (simLayersAt and its sites), interiors that load once pinned, collision that streams in after it is asked
// for, water heights, and the radar's blip lists. The natives are registered by id (not SIM_NATIVE) so that another
// extension implementing one of the same natives cannot collide with these function names; the later registration
// wins.
//
// Probes are exact for horizontal surfaces: a downward ray hits the top of a slab, an upward ray its underside
// 0.4 m lower. Walls are not modelled, so a horizontal ray hits only vehicles and peds (flags 2 and 4).

struct W1Test { bool hit = false; float x = 0, y = 0, z = 0, nz = 1; uint32_t material = 0; uint64_t ent = 0; int kind = 0; };
std::map<int64_t, W1Test> g_w1Tests;
int64_t g_w1NextTest = 1000;

void w1WriteVec(uint64_t ptr, float x, float y, float z) {
    if (!ptr) return;
    auto* c = reinterpret_cast<uint64_t*>(ptr);
    uint32_t ux = 0, uy = 0, uz = 0;
    std::memcpy(&ux, &x, 4);
    std::memcpy(&uy, &y, 4);
    std::memcpy(&uz, &z, 4);
    c[0] = uint64_t(ux) | (uint64_t(uy) << 32);
    c[1] = uint64_t(uz);
}

W1Test w1Probe(float x0, float y0, float z0, float x1, float y1, float z1, int flags, uint64_t ignore) {
    W1Test best;
    float bestT = 2.0f;
    const float dz = z1 - z0;
    auto consider = [&](float plane, float nz, float t, float px, float py, uint32_t material, uint64_t ent) {
        if (t < 0.0f || t > 1.0f || t >= bestT) return;
        bestT = t;
        best.hit = true;
        best.x = px;
        best.y = py;
        best.z = plane;
        best.nz = nz;
        best.material = material;
        best.ent = ent;
    };
    if (std::fabs(dz) > 1e-4f) {
        // Every plane a surface could lie in: the sites' surfaces (and slab undersides), and the default ground.
        auto tryPlane = [&](float plane, bool topFace, uint32_t material, const SimSite* site, const SimSurface* s) {
            if (topFace != (dz < 0)) return;  // one-sided: tops face up, undersides down
            const float t = (plane - z0) / dz;
            if (t < 0.0f || t > 1.0f) return;
            const float px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
            if (!site->covers(px, py)) return;
            if (!simZoneLoaded(site->zone) || (s->interior && !simInteriorReady(s->interior))) return;
            consider(plane, topFace ? 1.0f : -1.0f, t, px, py, material, 0);
        };
        for (const SimSite& site : g_sites)
            for (const SimSurface& s : site.surfaces) {
                tryPlane(s.z, true, s.material, &site, &s);
                if (s.kind == 1 || s.kind == 2 || s.kind == 4) tryPlane(s.z - 0.4f, false, s.material, &site, &s);
            }
    }
    // The land itself is not level: the ray is followed from square to square until it is under it, and that step is halved.
    {
        bool sea = false;
        auto over = [&](float t) {
            float z = 5;
            sea = !truth::landAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z);
            return z0 + dz * t - (sea ? -8.0f : z);
        };
        const int steps = std::max(1, std::min(400, int(std::hypot(x1 - x0, y1 - y0) / 8) + 1));
        float from = 0;
        for (int i = 1; over(0) >= 0 && i <= steps; ++i) {
            const float to = float(i) / float(steps);
            if (over(to) > 0) { from = to; continue; }
            float lo = from, hi = to;
            for (int k = 0; k < 24; ++k) { const float mid = (lo + hi) / 2; (over(mid) > 0 ? lo : hi) = mid; }
            const float px = x0 + (x1 - x0) * hi, py = y0 + (y1 - y0) * hi;
            if (sea && !simSeaLoaded(px, py)) break;
            bool own = false;
            for (const SimSite& other : g_sites) own = own || (other.ownGround && other.covers(px, py));
            const float down = over(hi);
            if (!own) consider(z0 + dz * hi - down, 1.0f, hi, px, py, sea ? kMatSand : kMatAsphalt, 0);
            else { from = to; continue; }
            break;
        }
    }
    // Vehicles (flag 2) as boxes 2.2 x 4.8 m with their roof 0.8 m over their position; peds (flag 4) as 0.7 m wide
    // columns with their head 0.9 m over theirs. Only their tops, from above, or their sides along a level ray.
    for (const auto& [id, en] : g_world) {
        if (id == ignore || en.inVeh) continue;
        const bool veh = en.kind == 2 && (flags & 2), ped = en.kind == 1 && (flags & 4);
        if (!veh && !ped) continue;
        const float hx = veh ? 1.1f : 0.35f, hy = veh ? 2.4f : 0.35f, top = en.z + (veh ? 0.8f : 0.9f), bottom = en.z - (veh ? 0.5f : 1.0f);
        if (std::fabs(dz) > 1e-4f && dz < 0) {
            const float t = (top - z0) / dz;
            const float px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
            if (std::fabs(px - en.x) <= hx && std::fabs(py - en.y) <= hy) consider(top, 1.0f, t, px, py, 0x2D3A9C1Fu, id);
        } else {
            // Level-ish ray: the nearest point of the segment to the entity's axis.
            const float vx = x1 - x0, vy = y1 - y0, len2 = vx * vx + vy * vy;
            if (len2 < 1e-6f) continue;
            const float t = std::max(0.0f, std::min(1.0f, ((en.x - x0) * vx + (en.y - y0) * vy) / len2));
            const float px = x0 + vx * t, py = y0 + vy * t, pz = z0 + dz * t;
            if (std::fabs(px - en.x) <= hx && std::fabs(py - en.y) <= hy && pz >= bottom && pz <= top) {
                consider(pz, 0.0f, t, px, py, 0x2D3A9C1Fu, id);
            }
        }
    }
    if (best.ent) best.kind = g_world.count(best.ent) ? g_world[best.ent].kind : 0;
    return best;
}

void w1StartProbe(const uint64_t* a, uint64_t* r) {
    float x0, y0, z0, x1, y1, z1;
    getVec(a, x0, y0, z0);
    getVec(a + 2, x1, y1, z1);
    const int64_t h = g_w1NextTest++;
    g_w1Tests[h] = w1Probe(x0, y0, z0, x1, y1, z1, int(int32_t(a[4])), a[5]);
    r[0] = uint64_t(h);
}
void w1Result(const uint64_t* a, uint64_t* r, bool material) {
    auto it = g_w1Tests.find(int64_t(int32_t(a[0])));
    if (it == g_w1Tests.end()) { r[0] = 0; return; }  // no such test: failed
    const W1Test t = it->second;
    g_w1Tests.erase(it);
    if (a[1]) *reinterpret_cast<uint64_t*>(a[1]) = t.hit ? 1 : 0;
    w1WriteVec(a[2], t.x, t.y, t.z);
    w1WriteVec(a[3], 0.0f, 0.0f, t.hit ? t.nz : 0.0f);
    const uint64_t entPtr = material ? a[5] : a[4];
    if (material && a[4]) *reinterpret_cast<uint64_t*>(a[4]) = t.material;
    if (entPtr) {
        auto* c = reinterpret_cast<uint64_t*>(entPtr);
        c[0] = t.ent;
        c[1] = t.ent ? tagOf(t.kind) : 0;
    }
    r[0] = 2;
}

void w1LosSync(const uint64_t* a, uint64_t* r, int, Ent*) { w1StartProbe(a, r); }
void w1ShapeResult(const uint64_t* a, uint64_t* r, int, Ent*) { w1Result(a, r, false); }
void w1ShapeResultMaterial(const uint64_t* a, uint64_t* r, int, Ent*) { w1Result(a, r, true); }

void w1InteriorAt(const uint64_t* a, uint64_t* r, int, Ent*) {
    float x, y, z;
    getVec(a, x, y, z);
    r[0] = uint64_t(simInteriorAt(x, y, z));
}
void w1InteriorValid(const uint64_t* a, uint64_t* r, int, Ent*) { r[0] = simInteriorById(int(int32_t(a[0]))) ? 1 : 0; }
void w1InteriorReady(const uint64_t* a, uint64_t* r, int, Ent*) { r[0] = simInteriorReady(int(int32_t(a[0]))) ? 1 : 0; }
void w1InteriorPin(const uint64_t* a, uint64_t*, int, Ent*) {
    if (SimInterior* i = simInteriorById(int(int32_t(a[0])))) if (i->pinnedMs < 0) i->pinnedMs = simNowMs();
}
void w1InteriorLocation(const uint64_t* a, uint64_t*, int, Ent*) {
    const SimInterior* i = simInteriorById(int(int32_t(a[0])));
    if (!i) return;
    w1WriteVec(a[1], i->ax, i->ay, i->az);
    if (a[2]) *reinterpret_cast<uint64_t*>(a[2]) = i->nameHash;
}

// Collision "around" a point: its streaming zone has loaded and there is something there to collide with.
bool w1CollisionAround(float x, float y) {
    if (!simCollisionLoadedAt(x, y)) return false;
    for (const SimLayer& l : simLayersAt(x, y)) if (l.loaded) return true;
    return false;
}
void w1CollisionAtPos(const uint64_t* a, uint64_t* r, int, Ent*) {
    float x, y, z;
    getVec(a, x, y, z);
    r[0] = w1CollisionAround(x, y) ? 1 : 0;
}
void w1CollisionAroundEntity(const uint64_t*, uint64_t* r, int, Ent* e) { r[0] = e && w1CollisionAround(e->x, e->y) ? 1 : 0; }
void w1RequestCollision(const uint64_t* a, uint64_t*, int, Ent*) {
    float x, y, z;
    getVec(a, x, y, z);
    simRequestCollision(x, y);
}
// Probes down from the height given (as the game does), not from the top of the world.
void w1GroundZ(const uint64_t* a, uint64_t* r, int, Ent*) {
    float x, y, z;
    getVec(a, x, y, z);
    float gz = 0;
    if (!simSupportBelow(x, y, z, gz)) { r[0] = 0; return; }
    if (a[2]) *reinterpret_cast<float*>(a[2]) = gz;
    if (a[3]) w1WriteVec(a[3], 0.0f, 0.0f, 1.0f);
    r[0] = 1;
}
void w1HeightAboveGround(const uint64_t*, uint64_t* r, int, Ent* e) {
    if (!e) return;
    float gz = 0;
    putFloat(r, simSupportBelow(e->x, e->y, e->z, gz) ? std::max(0.0f, e->z - gz) : 999.0f);
}
void w1WaterHeight(const uint64_t* a, uint64_t* r, int, Ent*) {
    float x, y, z;
    getVec(a, x, y, z);
    float water = NAN;
    simLayersAt(x, y, &water);
    if (std::isnan(water)) { r[0] = 0; return; }
    if (a[2]) *reinterpret_cast<float*>(a[2]) = water;
    r[0] = 1;
}

// _GET_RADAR_BLIPS_BY_CATEGORY: eight managed arrays (count at +0x10, 4-byte blip handles from +0x28, as
// read in the game); every blip the simulator holds goes in the second list, the others are empty.
struct W1Array { uint64_t head[5]; uint32_t elems[256]; };
W1Array g_w1Arrays[8];
void w1RadarBlips(const uint64_t* a, uint64_t*, int, Ent*) {
    ::truth::cannot("marks");  // only what scripts made is here
    for (int c = 0; c < 8; ++c) {
        W1Array& arr = g_w1Arrays[c];
        std::memset(&arr, 0, sizeof arr);
        arr.head[0] = 0x1111;
        arr.head[4] = 0x2222;
        if (c == 1)
            for (const auto& [id, b] : g_blips)
                if (arr.head[2] < 256) arr.elems[arr.head[2]++] = uint32_t(id);
        if (a[c]) *reinterpret_cast<uint64_t*>(a[c]) = reinterpret_cast<uint64_t>(&arr);
    }
}
void w1BlipAttached(const uint64_t* a, uint64_t* r, int, Ent*) {
    auto it = g_blips.find(a[0]);
    r[0] = it != g_blips.end() && it->second.entity ? 1 : 0;
}
void w1IsMissionEntity(const uint64_t*, uint64_t* r, int, Ent* e) { r[0] = e && e->mission ? 1 : 0; }

const SimNativeReg w1Natives[] = {
    {0x5CE1AA79C886F927ull, w1LosSync},               // START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE
    {0xC22B06F181160A27ull, w1LosSync},               // START_SHAPE_TEST_LOS_PROBE (answered on the first read)
    {0xAEF704E212175383ull, w1ShapeResult},           // GET_SHAPE_TEST_RESULT
    {0xCB8BC0376085ADD5ull, w1ShapeResultMaterial},   // GET_SHAPE_TEST_RESULT_INCLUDING_MATERIAL
    {0xA3B96F8F322C9361ull, w1InteriorAt},            // GET_INTERIOR_AT_COORDS
    {0xA6086093FE83E4CEull, w1InteriorValid},         // IS_VALID_INTERIOR
    {0x2BA240376BEA9F2Dull, w1InteriorReady},         // IS_INTERIOR_READY
    {0x4097FE9742C2CC15ull, w1InteriorPin},           // PIN_INTERIOR_IN_MEMORY
    {0xC3D4FD797BAE1782ull, w1InteriorLocation},      // GET_INTERIOR_LOCATION_AND_NAMEHASH
    {0xEC63BA54940423B9ull, w1CollisionAtPos},        // HAS_COLLISION_LOADED_AROUND_POSITION
    {0xAD4630A3414E9FF6ull, w1CollisionAroundEntity}, // HAS_COLLISION_LOADED_AROUND_ENTITY
    {0x9D5FCC36F5C8DF0Eull, w1RequestCollision},      // REQUEST_COLLISION_AT_COORD
    {0x9CE61954D5D63565ull, w1GroundZ},               // GET_GROUND_Z_AND_NORMAL_FOR_3D_COORD
    {0x5F709C16F2C4A451ull, w1HeightAboveGround},     // GET_ENTITY_HEIGHT_ABOVE_GROUND
    {0x5D9D3FC0230C96F5ull, w1WaterHeight},           // GET_WATER_HEIGHT_NO_WAVES
    {0x85C1827BF34DD7A0ull, w1RadarBlips},            // _GET_RADAR_BLIPS_BY_CATEGORY
    {0x7072A1E116098987ull, w1BlipAttached},          // _IS_BLIP_ATTACHED_TO_ANY_ENTITY
    {0xB24B442EEC7E6F09ull, w1IsMissionEntity},       // IS_ENTITY_A_MISSION_ENTITY
};
