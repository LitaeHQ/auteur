// Auteur - The world in three dimensions: line probes, the walkable layers over a point, interiors, streamed
// collision and the radar's blips (build 1794606036).
//
// "The ground" is not one height per (x, y): a roof, a floor inside an interior and the street can all lie over the
// same point, and a probe from far above stops at the first. So the layers are found by probing down again from
// just under each hit, and each one is classified from what the game says about it (the interior at that height,
// whether water lies over it, how much room there is above it). The game's own scripts show the call shapes used
// here: START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE(from, to, 95, ignore, 4) followed by
// GET_SHAPE_TEST_RESULT(handle, &hit, &end, &normal, &entity, false) == 2 (gamemodes.story000), the material from
// GET_SHAPE_TEST_RESULT_INCLUDING_MATERIAL(handle, &hit, &end, &normal, &material, &entity), and the radar's blip
// lists from _GET_RADAR_BLIPS_BY_CATEGORY (shared.cs). Every result is a plain buffer (cells, packed vectors): no
// struct argument is needed.
#include "engine/perception.h"
#include "runtime/borrowed.h"
#include "engine/settings.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cmath>
#include <deque>
#include <memory>
#include <set>

namespace ks {
namespace {

namespace nat = b1794606036::nat;

constexpr uint64_t kNatProbeLosSync = 0x5CE1AA79C886F927ull;        // START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE
constexpr uint64_t kNatShapeTestResult = 0xAEF704E212175383ull;     // GET_SHAPE_TEST_RESULT
constexpr uint64_t kNatShapeTestMaterial = 0xCB8BC0376085ADD5ull;   // GET_SHAPE_TEST_RESULT_INCLUDING_MATERIAL
constexpr uint64_t kNatInteriorAtCoords = 0xA3B96F8F322C9361ull;    // GET_INTERIOR_AT_COORDS
constexpr uint64_t kNatIsValidInterior = 0xA6086093FE83E4CEull;      // IS_VALID_INTERIOR
constexpr uint64_t kNatIsInteriorReady = 0x2BA240376BEA9F2Dull;     // IS_INTERIOR_READY
constexpr uint64_t kNatPinInterior = 0x4097FE9742C2CC15ull;         // PIN_INTERIOR_IN_MEMORY
constexpr uint64_t kNatUnpinInterior = 0x7EB09FAAF802E5F4ull;       // UNPIN_INTERIOR
constexpr uint64_t kNatInteriorLocation = 0xC3D4FD797BAE1782ull;    // GET_INTERIOR_LOCATION_AND_NAMEHASH
constexpr uint64_t kNatCollisionAtPos = 0xEC63BA54940423B9ull;      // HAS_COLLISION_LOADED_AROUND_POSITION
constexpr uint64_t kNatCollisionAroundEntity = 0xAD4630A3414E9FF6ull;  // HAS_COLLISION_LOADED_AROUND_ENTITY
constexpr uint64_t kNatRequestCollision = 0x9D5FCC36F5C8DF0Eull;    // REQUEST_COLLISION_AT_COORD
constexpr uint64_t kNatWaterHeightNoWaves = 0x5D9D3FC0230C96F5ull;  // GET_WATER_HEIGHT_NO_WAVES
constexpr uint64_t kNatRadarBlips = 0x85C1827BF34DD7A0ull;          // _GET_RADAR_BLIPS_BY_CATEGORY
constexpr uint64_t kNatDoesBlipExist = 0xBF7F4C4E327D05E8ull;       // DOES_BLIP_EXIST
constexpr uint64_t kNatGetBlipCoords = 0x684259FCDFE3CE68ull;       // GET_BLIP_COORDS
constexpr uint64_t kNatBlipAttached = 0x7072A1E116098987ull;        // _IS_BLIP_ATTACHED_TO_ANY_ENTITY
constexpr uint64_t kNatFindBlipLocation = 0xF57F32D06A5B1F7Full;    // _FIND_BLIP_LOCATION

double r2(float v) { return std::round(double(v) * 100.0) / 100.0; }

bool fire(Vec3 from, Vec3 to, int flags, Ent ignore, int options, int64_t& handle) {
    uint64_t a[8] = {};
    packVec3(from, a[0], a[1]);
    packVec3(to, a[2], a[3]);
    a[4] = uint64_t(uint32_t(flags));
    a[5] = ignore.a;
    a[6] = ignore.b;
    a[7] = uint64_t(uint32_t(options));
    handle = 0;
    return callInt(kNatProbeLosSync, a, 8, &handle) && handle != 0;
}

}  // namespace

Json vec3Json(Vec3 p) { return Json::array().push(r2(p.x)).push(r2(p.y)).push(r2(p.z)); }

bool raycast(Vec3 from, Vec3 to, int flags, Ent ignore, RayHit& out, std::string* why, int options) {
    out = RayHit{};
    if (!hasNative(kNatProbeLosSync) || !hasNative(kNatShapeTestResult)) {
        if (why) *why = "this game build has no synchronous line probe (START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE / GET_SHAPE_TEST_RESULT)";
        return false;
    }
    int64_t handle = 0;
    if (!fire(from, to, flags, ignore, options, handle)) {
        if (why) *why = "the line probe gave no handle";
        return false;
    }
    alignas(16) uint64_t hit[2] = {}, end[4] = {}, normal[4] = {}, ent[4] = {};
    const uint64_t args[6] = {uint64_t(handle), reinterpret_cast<uint64_t>(hit), reinterpret_cast<uint64_t>(end),
                              reinterpret_cast<uint64_t>(normal), reinterpret_cast<uint64_t>(ent), 0};
    int64_t status = 0;
    if (!callInt(kNatShapeTestResult, args, 6, &status) || int32_t(status) != 2) {
        if (why) *why = "the line probe did not answer (status " + std::to_string(int32_t(status)) + ", 2 is done)";
        return false;
    }
    out.answered = true;
    out.via = "GET_SHAPE_TEST_RESULT";
    out.hit = int32_t(hit[0]) > 0;
    if (!out.hit) return true;
    float f[4] = {};
    std::memcpy(f, end, 12);
    out.pos = Vec3{f[0], f[1], f[2]};
    std::memcpy(f, normal, 12);
    out.normal = Vec3{f[0], f[1], f[2]};
    out.entity = Ent{ent[0], ent[1]};
    if (!std::isfinite(out.pos.x) || !std::isfinite(out.pos.z)) {
        out.hit = false;
        if (why) *why = "the probe reported a hit with no usable position";
        return true;
    }
    // The material comes from the second result native, on a probe of its own (one probe answers once).
    if (hasNative(kNatShapeTestMaterial) && fire(from, to, flags, ignore, options, handle)) {
        alignas(16) uint64_t h2[2] = {}, e2[4] = {}, n2[4] = {}, mat[2] = {}, ent2[4] = {};
        const uint64_t a2[6] = {uint64_t(handle), reinterpret_cast<uint64_t>(h2), reinterpret_cast<uint64_t>(e2),
                                reinterpret_cast<uint64_t>(n2), reinterpret_cast<uint64_t>(mat), reinterpret_cast<uint64_t>(ent2)};
        int64_t st2 = 0;
        if (callInt(kNatShapeTestMaterial, a2, 6, &st2) && int32_t(st2) == 2 && int32_t(h2[0]) > 0) {
            out.material = uint32_t(mat[0]);
            out.haveMaterial = true;
        }
    }
    return true;
}

InteriorInfo interiorById(int64_t id) {
    InteriorInfo i;
    i.id = id;
    if (!id) return i;
    const uint64_t a1[1] = {uint64_t(uint32_t(id))};
    bool b = false;
    i.valid = hasNative(kNatIsValidInterior) ? (callBool(kNatIsValidInterior, a1, 1, &b) && b) : true;
    b = false;
    i.ready = hasNative(kNatIsInteriorReady) && callBool(kNatIsInteriorReady, a1, 1, &b) && b;
    if (hasNative(kNatInteriorLocation)) {
        alignas(16) uint64_t pos[4] = {}, hash[2] = {};
        const uint64_t a3[3] = {uint64_t(uint32_t(id)), reinterpret_cast<uint64_t>(pos), reinterpret_cast<uint64_t>(hash)};
        if (callVoid(kNatInteriorLocation, a3, 3)) {
            float f[3] = {};
            std::memcpy(f, pos, 12);
            if (std::isfinite(f[0]) && std::isfinite(f[2]) && (f[0] != 0 || f[1] != 0 || f[2] != 0)) {
                i.anchor = Vec3{f[0], f[1], f[2]};
                i.haveAnchor = true;
            }
            i.nameHash = uint32_t(hash[0]);
        }
    }
    return i;
}

InteriorInfo interiorAt(Vec3 p) {
    if (!hasNative(kNatInteriorAtCoords)) return {};
    uint64_t a[2] = {};
    packVec3(p, a[0], a[1]);
    int64_t id = 0;
    if (!callInt(kNatInteriorAtCoords, a, 2, &id)) return {};
    return interiorById(int64_t(int32_t(id)));
}

// A pinned interior stays in memory until it is unpinned, and the game stops itself ("streaming" break) once some
// thirty are held. So only the last few asked for are kept: enough for the one the player is in and one being visited.
namespace {
std::deque<int64_t> g_pinnedInteriors;
constexpr size_t kMostPinned = 3;
void interiorUnpin(int64_t id) {
    if (!hasNative(kNatUnpinInterior)) return;
    const uint64_t a1[1] = {uint64_t(uint32_t(id))};
    callVoid(kNatUnpinInterior, a1, 1);
}
}  // namespace

void interiorPin(int64_t id) {
    if (!id || !hasNative(kNatPinInterior)) return;
    // Let go when whoever asked is done and the player is not in it any more (the game holds the room it draws by itself, but
    // a pin taken away on the way in would empty it).
    borrow("interior", hex(uint64_t(uint32_t(id))), [id](bool now) {
        Ent me{};
        Vec3 p{};
        const bool there = !now && callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) && me.valid();
        const uint64_t a3[3] = {me.a, me.b, 0};
        if (there && callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &p) && interiorAt(p).id == id) return false;
        const auto at = std::find(g_pinnedInteriors.begin(), g_pinnedInteriors.end(), id);
        if (at != g_pinnedInteriors.end()) g_pinnedInteriors.erase(at);
        interiorUnpin(id);
        return true;
    });
    const auto had = std::find(g_pinnedInteriors.begin(), g_pinnedInteriors.end(), id);
    if (had != g_pinnedInteriors.end()) {
        g_pinnedInteriors.erase(had);
        g_pinnedInteriors.push_back(id);
        return;
    }
    const uint64_t a1[1] = {uint64_t(uint32_t(id))};
    callVoid(kNatPinInterior, a1, 1);
    g_pinnedInteriors.push_back(id);
    while (g_pinnedInteriors.size() > kMostPinned) {
        interiorUnpin(g_pinnedInteriors.front());
        borrowReturned("interior", hex(uint64_t(uint32_t(g_pinnedInteriors.front()))));
        g_pinnedInteriors.pop_front();
    }
}

void interiorUnpinAll() {
    for (int64_t id : g_pinnedInteriors) { interiorUnpin(id); borrowReturned("interior", hex(uint64_t(uint32_t(id)))); }
    g_pinnedInteriors.clear();
}

void requestCollisionAt(Vec3 p) {
    if (!hasNative(kNatRequestCollision)) return;
    uint64_t a[2] = {};
    packVec3(p, a[0], a[1]);
    callVoid(kNatRequestCollision, a, 2);
}

bool collisionLoadedAt(Vec3 p, bool* known) {
    if (known) *known = hasNative(kNatCollisionAtPos);
    if (!hasNative(kNatCollisionAtPos)) return false;
    uint64_t a[2] = {};
    packVec3(p, a[0], a[1]);
    bool b = false;
    return callBool(kNatCollisionAtPos, a, 2, &b) && b;
}

bool collisionLoadedAround(Ent e, bool* known) {
    if (known) *known = hasNative(kNatCollisionAroundEntity);
    if (!hasNative(kNatCollisionAroundEntity)) return false;
    const uint64_t a[2] = {e.a, e.b};
    bool b = false;
    return callBool(kNatCollisionAroundEntity, a, 2, &b) && b;
}

namespace {

bool waterAbove(float x, float y, float ground, float& out) {
    if (!hasNative(kNatWaterHeightNoWaves)) return false;
    const float refs[2] = {ground + 3.0f, std::max(ground, 0.0f) + 40.0f};
    for (float ref : refs) {
        alignas(16) float wh[4] = {};
        uint64_t c0 = 0, c1 = 0;
        packVec3(Vec3{x, y, ref}, c0, c1);
        const uint64_t a[3] = {c0, c1, reinterpret_cast<uint64_t>(wh)};
        bool ok = false;
        if (callBool(kNatWaterHeightNoWaves, a, 3, &ok) && ok && std::isfinite(wh[0]) && wh[0] > ground + 0.3f &&
            wh[0] < ground + 80.0f && wh[0] > -20.0f && wh[0] < 300.0f) {
            out = wh[0];
            return true;
        }
    }
    return false;
}

}  // namespace

bool waterOver(float x, float y, float ground, float& out) { return waterAbove(x, y, ground, out); }

bool surfaceProbesAvailable() {
    return (hasNative(kNatProbeLosSync) && hasNative(kNatShapeTestResult)) || hasNative(nat::kGetGroundZAndNormalFor3dCoord);
}

void surfaceStack(float x, float y, float fromZ, float toZ, float hint, SurfaceStack& out) {
    out = SurfaceStack{};
    out.fromZ = fromZ;
    out.toZ = toZ;
    constexpr int kMaxProbes = 48;
    float z = fromZ;
    std::string why;
    int missRetries = 0;
    while (z > toZ) {
        if (out.probes >= kMaxProbes) {
            out.capped = true;
            out.warnings.push_back("stopped after " + std::to_string(kMaxProbes) + " probes at z " + std::to_string(int(z)) + ": there may be more layers below");
            break;
        }
        RayHit h;
        ++out.probes;
        if (!raycast(Vec3{x, y, z}, Vec3{x, y, toZ}, kProbeSurfaces, Ent{}, h, &why)) {
            if (!out.probed) {
                out.why = why;
                break;
            }
            out.warnings.push_back("a probe at z " + std::to_string(int(z)) + " did not answer: " + why);
            break;
        }
        out.probed = true;
        if (!h.hit) {
            // A probe that starts inside a building's collision can miss the floors under it: start again a little
            // lower before calling it the bottom.
            if (out.layers.empty() || missRetries >= 2) break;
            z -= missRetries++ == 0 ? 1.5f : 3.0f;
            continue;
        }
        missRetries = 0;
        if (h.pos.z >= z - 0.01f) {  // started inside something: step through it
            z -= 0.3f;
            continue;
        }
        if (h.normal.z < -0.3f) {  // the underside of a slab, met from inside it
            ++out.skippedUndersides;
            z = h.pos.z - 0.05f;
            continue;
        }
        if (h.normal.z < 0.55f) {  // a wall or a slope too steep to stand on
            ++out.skippedSteep;
            z = h.pos.z - 0.05f;
            continue;
        }
        SurfaceLayer l;
        l.z = h.pos.z;
        l.normal = h.normal;
        l.material = h.material;
        l.haveMaterial = h.haveMaterial;
        if (h.entity.valid() && entityExists(h.entity)) {
            l.entity = h.entity;
            l.entityKind = entityKind(h.entity);
        }
        // Room above it: an upward probe, so a slab's own top and bottom are not two places to stand.
        RayHit up;
        ++out.probes;
        if (raycast(Vec3{x, y, l.z + 0.15f}, Vec3{x, y, l.z + 4.15f}, kProbeSurfaces, Ent{}, up, nullptr) && up.answered)
            l.headroomM = up.hit ? std::max(0.0f, up.pos.z - l.z) : 4.0f;
        l.standable = l.headroomM < 0 || l.headroomM >= 1.7f;
        out.layers.push_back(std::move(l));
        z = h.pos.z - 0.3f;
    }

    // The line probes found nothing (no such natives, or flags that mean something else on this build): the
    // ground probe also searches down from a given height, so asking it again under each answer gives the layers,
    // without normals of slab undersides or materials.
    if (out.layers.empty() && hasNative(nat::kGetGroundZAndNormalFor3dCoord)) {
        float gzFrom = fromZ;
        int asked = 0;
        while (gzFrom > toZ && asked < 32) {
            ++asked;
            alignas(16) float found[4] = {};
            alignas(16) float normal[4] = {};
            uint64_t a[4] = {};
            packVec3(Vec3{x, y, gzFrom}, a[0], a[1]);
            a[2] = reinterpret_cast<uint64_t>(found);
            a[3] = reinterpret_cast<uint64_t>(normal);
            bool ok = false;
            if (!callBool(nat::kGetGroundZAndNormalFor3dCoord, a, 4, &ok) || !ok || !std::isfinite(found[0]) || found[0] < toZ) break;
            if (found[0] >= gzFrom - 0.01f) { gzFrom -= 0.3f; continue; }
            SurfaceLayer l;
            l.z = found[0];
            if (std::isfinite(normal[2]) && normal[2] != 0) l.normal = Vec3{normal[0], normal[1], normal[2]};
            out.layers.push_back(std::move(l));
            gzFrom = found[0] - 0.3f;
        }
        out.probes += asked;
        if (!out.layers.empty()) {
            if (!out.probed) out.why.clear();
            out.probed = true;
            out.method = "ground-z";
            out.warnings.push_back("the line probes found no surface here, so the layers come from GET_GROUND_Z_AND_NORMAL_FOR_3D_COORD asked down from each one (no headroom or material)");
        }
    }
    if (!out.probed) return;

    // Water over the lowest layer (a river, a canal, the sea) is a layer of its own; what lies under it is not
    // somewhere to stand.
    float water = 0;
    const float lowest = out.layers.empty() ? -30.0f : out.layers.back().z;
    if (out.probed && waterAbove(x, y, lowest, water)) {
        out.haveWater = true;
        out.waterZ = water;
        SurfaceLayer w;
        w.z = water;
        w.kind = "water";
        for (SurfaceLayer& l : out.layers)
            if (l.z < water) l.standable = false;
        auto at = std::find_if(out.layers.begin(), out.layers.end(), [&](const SurfaceLayer& l) { return l.z < water; });
        out.layers.insert(at, std::move(w));
    }

    // Interiors at each layer's height (and at the hint), and the kind of each layer.
    std::set<int64_t> seen;
    auto meet = [&](const InteriorInfo& ii) {
        if (ii.id && seen.insert(ii.id).second) out.interiors.push_back(ii);
    };
    for (SurfaceLayer& l : out.layers) {
        if (l.kind == "water") continue;
        const InteriorInfo ii = interiorAt(Vec3{x, y, l.z + 1.0f});
        l.interior = ii.id;
        l.interiorReady = ii.ready;
        meet(ii);
    }
    if (std::isfinite(hint)) meet(interiorAt(Vec3{x, y, hint + 1.0f}));
    // An interior that has not loaded has no floor to be met at: between a roof and the street it would go unnoticed, and
    // nothing would ask for it. So the gaps between the layers are asked too, every 3 m.
    for (size_t i = 0, asked = 0; i + 1 < out.layers.size(); ++i)
        for (float at = out.layers[i].z - 2.0f; at > out.layers[i + 1].z + 2.0f && asked < 24; at -= 3.0f, ++asked) meet(interiorAt(Vec3{x, y, at}));
    // Only the top of the column is open to the sky (a probe from far above met it first). GET_INTERIOR_AT_COORDS
    // answers for an interior's whole bounding box, roofs and the street beside it included (seen in the game), so
    // an interior id alone does not make a layer indoors: the top layer is the ground when nothing one can stand on
    // lies under it, else a roof; a covered layer is an interior's floor when an interior is there, else a level.
    auto mapLayer = [&](const SurfaceLayer& l) { return l.kind != "water" && (l.entityKind.empty() || l.entityKind == "object"); };
    int topSolid = -1;
    bool standableBelowTop = false;
    for (int i = 0; i < int(out.layers.size()); ++i) {
        const SurfaceLayer& l = out.layers[size_t(i)];
        if (!mapLayer(l)) continue;
        if (topSolid < 0) topSolid = i;
        else if (l.standable) standableBelowTop = true;
    }
    for (int i = 0; i < int(out.layers.size()); ++i) {
        SurfaceLayer& l = out.layers[size_t(i)];
        if (l.kind == "water") continue;
        if (l.entityKind == "vehicle" || l.entityKind == "ped") l.kind = l.entityKind;
        else if (i == topSolid) l.kind = standableBelowTop ? "roof" : "ground";
        else if (l.interior) l.kind = "interior";
        else l.kind = "level";
    }
    for (const InteriorInfo& ii : out.interiors)
        if (!ii.ready)
            out.warnings.push_back("interior " + std::to_string(ii.id) + " is not loaded: its floors may be missing from this list (the options object { load: true } pins it and waits: world.surfaces(pos, { load: true }), world.ground(pos, { load: true }))");

    const Vec3 at{x, y, std::isfinite(hint) ? hint : out.layers.empty() ? 0.0f : out.layers.front().z};
    out.collisionLoaded = collisionLoadedAt(at, &out.collisionKnown);
    if (out.collisionKnown && !out.collisionLoaded)
        out.warnings.push_back("collision is not loaded here yet: layers may be missing. The world loads only around the player: world.surfaces(pos, { visit: true }) (or world.ground) takes the player there held, reads the layers and brings them back; { load: true } asks and waits, which works only near the player");
}

void estimateStreet(float x, float y, SurfaceStack& s) {
    // Open ground: a top with nothing to stand on under it. An elevated road or a roof has something under it; the
    // tops alone are the fallback when too few samples are open ground.
    std::vector<float> tops, open;
    const float refZ = s.layers.empty() ? 0.0f : s.layers.back().z;  // the height the collision is asked about
    float radius = 0;
    static const float kRings[] = {15.0f, 35.0f, 70.0f, 120.0f};
    for (float r : kRings) {
        for (int k = 0; k < 8; ++k) {
            const float a = float(k) * 0.785398f;
            const float sx = x + std::cos(a) * r, sy = y + std::sin(a) * r;
            // Where the world has not streamed in, only the tall things are there: such a point says nothing.
            bool known = false;
            if (!collisionLoadedAt(Vec3{sx, sy, refZ}, &known) && known) { ++s.streetUnloaded; continue; }
            RayHit h;
            ++s.probes;
            if (!raycast(Vec3{sx, sy, 800.0f}, Vec3{sx, sy, -200.0f}, kProbeSurfaces, Ent{}, h, nullptr) || !h.hit || h.normal.z < 0.55f) continue;
            float w = 0;
            if (waterAbove(sx, sy, h.pos.z, w)) continue;  // the sea or a canal is not the street
            tops.push_back(h.pos.z);
            RayHit b;
            ++s.probes;
            if (raycast(Vec3{sx, sy, h.pos.z - 0.3f}, Vec3{sx, sy, -200.0f}, kProbeSurfaces, Ent{}, b, nullptr) && b.answered &&
                (!b.hit || b.normal.z < 0.55f))
                open.push_back(h.pos.z);
        }
        radius = r;  // every ring: a building wider than the inner rings would otherwise read as the street
    }
    const bool useOpen = open.size() >= 5;
    std::vector<float>& v = useOpen ? open : tops;
    if (v.size() < (useOpen ? 5u : 12u)) return;  // too little loaded around it to say where the street is
    std::sort(v.begin(), v.end());
    s.haveStreet = true;
    s.streetOpen = useOpen;
    s.streetZ = useOpen ? v[v.size() / 2] : v[v.size() / 4];
    s.streetSamples = int(v.size());
    // A top layer well above the street around it is a roof even when nothing under it answered a probe (the floors
    // of a tower are often not in its collision).
    for (SurfaceLayer& l : s.layers)
        if (l.kind == "ground" && l.z > s.streetZ + 4.0f) l.kind = "roof";
    s.streetRadiusM = radius;
}

int standBeside(float x, float y, SurfaceStack& s, int maxLayers) {
    int freed = 0, searched = 0;
    for (SurfaceLayer& l : s.layers) {
        if (l.standable || l.kind == "water" || l.kind == "vehicle" || l.kind == "ped" || l.headroomM < 0) continue;
        if (searched++ >= maxLayers) break;
        static const float kRadii[] = {1.0f, 2.0f, 3.5f, 5.0f};
        bool found = false;
        for (float r : kRadii) {
            for (int k = 0; k < 8 && !found; ++k) {
                const float a = float(k) * 0.785398f;
                const float sx = x + std::cos(a) * r, sy = y + std::sin(a) * r;
                RayHit d;
                ++s.probes;
                if (!raycast(Vec3{sx, sy, l.z + 1.9f}, Vec3{sx, sy, l.z - 0.6f}, kProbeSurfaces, Ent{}, d, nullptr) || !d.hit) continue;
                if (std::fabs(d.pos.z - l.z) > 0.25f || d.normal.z < 0.55f) continue;
                RayHit u;
                ++s.probes;
                if (!raycast(Vec3{sx, sy, d.pos.z + 0.15f}, Vec3{sx, sy, d.pos.z + 1.9f}, kProbeSurfaces, Ent{}, u, nullptr) || !u.answered || u.hit) continue;
                l.beside = true;
                l.standX = sx;
                l.standY = sy;
                l.besideM = r;
                l.standable = true;
                found = true;
                ++freed;
            }
            if (found) break;
        }
    }
    return freed;
}

int pickLayer(const SurfaceStack& s, const std::string& layer, bool haveHint, float hint, std::string& chosenBy, std::string& why) {
    const auto& L = s.layers;
    auto standable = [&](int i) { return L[size_t(i)].standable && L[size_t(i)].kind != "vehicle" && L[size_t(i)].kind != "ped"; };
    auto nearest = [&](auto accept) {
        int best = -1;
        float bestD = 1e9f;
        for (int i = 0; i < int(L.size()); ++i) {
            if (!standable(i) || !accept(i)) continue;
            // Ties go to the layer at or under the hint: a height given for a floor is rarely above its ceiling.
            const float d = std::fabs(L[size_t(i)].z - hint) + (L[size_t(i)].z > hint + 1.5f ? 0.5f : 0.0f);
            if (d < bestD) { bestD = d; best = i; }
        }
        return best;
    };
    char buf[240];
    if (L.empty()) {
        why = "no surface was found over this point (nothing there, or its collision has not loaded)";
        return -1;
    }
    if (layer == "roof" || layer == "top") {
        for (int i = 0; i < int(L.size()); ++i)
            if (standable(i) && L[size_t(i)].kind != "water") { chosenBy = "the highest layer"; return i; }
    } else if (layer == "inside") {
        auto inside = [&](int i) { return L[size_t(i)].interior != 0; };
        int pick = -1;
        if (haveHint) pick = nearest(inside);
        else for (int i = int(L.size()) - 1; i >= 0 && pick < 0; --i) if (standable(i) && inside(i)) pick = i;
        if (pick >= 0) {
            chosenBy = haveHint ? "the floor inside an interior nearest the height hint" : "the lowest floor inside an interior";
            return pick;
        }
        why = s.interiors.empty() ? "there is no interior over this point" : "no floor inside an interior was found here (an interior that has not loaded has no floors yet)";
        return -1;
    } else if (layer == "under") {
        // The lowest floor with something over it: the ground under a bridge, a pier, a flyover.
        for (int i = int(L.size()) - 1; i > 0; --i)
            if (standable(i) && L[size_t(i)].kind != "water") { chosenBy = "the lowest layer with another one over it"; return i; }
        why = L.size() > 1 ? "nothing to stand on under the top layer here" : "there is only one layer here: nothing lies over it";
        return -1;
    } else if (layer == "water") {
        for (int i = 0; i < int(L.size()); ++i) if (L[size_t(i)].kind == "water") { chosenBy = "the water surface"; return i; }
        why = "there is no water here";
        return -1;
    } else if (layer == "nearest" || (layer == "auto" && haveHint)) {
        if (!haveHint) {
            why = "layer \"nearest\" needs a height: pass [x, y, z] or near";
            return -1;
        }
        const int i = nearest([](int) { return true; });
        if (i >= 0) {
            snprintf(buf, sizeof buf, "nearest to the height hint %.1f (%.1f m off)", hint, std::fabs(L[size_t(i)].z - hint));
            chosenBy = buf;
            return i;
        }
    } else {  // ground, street, or auto with no height
        for (int i = int(L.size()) - 1; i >= 0; --i)
            if (L[size_t(i)].kind == "ground" && standable(i)) {
                chosenBy = layer == "auto" ? "no height given: the ground (open to the sky, nothing to stand on under it)" : "the ground (open to the sky, nothing to stand on under it)";
                return i;
            }
        if (s.haveStreet) {  // covered here: the floor at the height of the street around it
            int best = -1;
            float bestD = 1e9f;
            for (int i = 0; i < int(L.size()); ++i) {
                if (!standable(i) || L[size_t(i)].kind == "water") continue;
                const float dz = L[size_t(i)].z - s.streetZ;
                const float d = std::fabs(dz) + (dz < -3.0f ? 1.0f : 0.0f);  // a basement (3 m or more under it) is not the street
                if (d < bestD) { bestD = d; best = i; }
            }
            if (best >= 0 && bestD <= 3.5f) {
                snprintf(buf, sizeof buf, "no open ground over this point: the layer at street height (the street around it lies at %.1f, from %d %s within %d m)",
                         s.streetZ, s.streetSamples, s.streetOpen ? "open-ground point(s)" : "surface top(s), too few open-ground points", int(s.streetRadiusM));
                chosenBy = buf;
                return best;
            }
        }
        for (int i = int(L.size()) - 1; i >= 0; --i)
            if (standable(i)) {
                chosenBy = "no open ground here: the lowest layer one can stand on (" + L[size_t(i)].kind + ")";
                if (!s.haveStreet && s.streetUnloaded > 0)
                    chosenBy += "; the street around it could not be measured (" + std::to_string(s.streetUnloaded) + " of 32 points around it had not loaded)";
                else if (s.haveStreet)
                    chosenBy += "; no layer here is within 3.5 m of the street around it (" + std::to_string(int(std::round(s.streetZ))) + ")";
                return i;
            }
    }
    why = "no layer here has room to stand on";
    return -1;
}

Json interiorJson(const InteriorInfo& i) {
    Json j = Json::object().set("id", double(i.id)).set("valid", i.valid).set("ready", i.ready);
    j.set("anchor", i.haveAnchor ? vec3Json(i.anchor) : Json());
    j.set("nameHash", i.nameHash ? Json(hex32(i.nameHash)) : Json());
    return j;
}

Json layerJson(const SurfaceLayer& l) {
    Json j = Json::object()
                 .set("z", r2(l.z))
                 .set("kind", l.kind)
                 .set("standable", l.standable)
                 .set("headroomM", l.headroomM < 0 ? Json() : Json(r2(l.headroomM)))
                 .set("material", l.haveMaterial ? Json(hex32(l.material)) : Json())
                 .set("interior", l.interior ? Json(double(l.interior)) : Json());
    if (l.interior) j.set("interiorReady", l.interiorReady);
    if (l.kind != "water") j.set("normal", vec3Json(l.normal));
    if (l.entity.valid()) j.set("entity", entStr(l.entity)).set("entityKind", l.entityKind);
    if (l.beside) j.set("standAt", Json::array().push(r2(l.standX)).push(r2(l.standY))).set("besideM", r2(l.besideM));
    return j;
}

Json stackJson(const SurfaceStack& s) {
    Json layers = Json::array();
    for (const SurfaceLayer& l : s.layers) layers.push(layerJson(l));
    Json interiors = Json::array();
    for (const InteriorInfo& i : s.interiors) interiors.push(interiorJson(i));
    Json j = Json::object()
                 .set("layers", std::move(layers))
                 .set("count", double(s.layers.size()))
                 .set("interiors", std::move(interiors))
                 .set("collisionLoaded", s.collisionKnown ? Json(s.collisionLoaded) : Json())
                 .set("probe", Json::object()
                                   .set("method", s.method)
                                   .set("fromZ", r2(s.fromZ))
                                   .set("toZ", r2(s.toZ))
                                   .set("probes", s.probes)
                                   .set("capped", s.capped)
                                   .set("skippedUndersides", s.skippedUndersides)
                                   .set("skippedSteep", s.skippedSteep));
    if (s.haveWater) j.set("waterZ", r2(s.waterZ));
    if (s.haveStreet) j.set("street", Json::object().set("z", r2(s.streetZ)).set("samples", s.streetSamples).set("openGround", s.streetOpen).set("withinM", r2(s.streetRadiusM)).set("unloadedPoints", s.streetUnloaded));
    return j;
}

namespace {

// ---- world.raycast --------------------------------------------------------------------------
int parseFlags(const Json& req, std::string& err) {
    const Json* f = req.get("flags");
    if (!f) return kProbeAll;
    if (f->isNum()) return int(f->n);
    std::vector<std::string> names;
    if (f->isStr()) {
        std::string cur;
        for (char c : f->s + ",") {
            if (c == ',' || c == '|' || c == ' ') { if (!cur.empty()) names.push_back(cur); cur.clear(); }
            else cur += char(std::tolower(uint8_t(c)));
        }
    } else if (f->isArr()) {
        for (const Json& n : f->a) if (n.isStr()) names.push_back(lowerStr(n.s));
    }
    int flags = 0;
    for (const std::string& n : names) {
        if (n == "map" || n == "world") flags |= kProbeMap;
        else if (n == "vehicles" || n == "vehicle") flags |= kProbeVehicles;
        else if (n == "peds" || n == "ped") flags |= kProbePeds | kProbeRagdolls;
        else if (n == "objects" || n == "object") flags |= kProbeObjects;
        else if (n == "glass") flags |= kProbeGlass;
        else if (n == "all") flags |= kProbeAll;
        else { err = "world.raycast: unknown flag \"" + n + "\": use map, vehicles, peds, objects, glass or all (or a number)"; return -1; }
    }
    if (!flags) { err = "world.raycast: \"flags\" names nothing to hit"; return -1; }
    return flags;
}

Json opWorldRaycast(const Json& req, int, uint64_t, std::string& err) {
    Vec3 from{}, to{};
    if (!parseReqVec3(req, "from", from, err) || !parseReqVec3(req, "to", to, err)) return {};
    if (req.get("from")->a.size() != 3 || req.get("to")->a.size() != 3) { err = "world.raycast: \"from\" and \"to\" must be [x, y, z]"; return {}; }
    const int flags = parseFlags(req, err);
    if (flags < 0) return {};
    Ent ignore{};
    if (req.has("ignore") && !parseReqEnt(req, "ignore", ignore, err)) return {};
    const float len = dist3(from, to);
    if (len > 3000.0f) { err = "world.raycast: the segment is " + std::to_string(int(len)) + " m long; at most 3000 m (collision only exists where the world has loaded)"; return {}; }
    RayHit h;
    std::string why;
    if (!raycast(from, to, flags, ignore, h, &why, req.boolean("solid", false) ? kProbeSolid : kProbeSeeing))
        return envelope(h.answered ? "failed" : "unsupported", "engine.perception", "raycast", {}, {}, {}, why);
    Json v = Json::object().set("hit", h.hit).set("flags", flags).set("lengthM", r2(len));
    std::vector<std::string> warnings;
    if (h.hit) {
        v.set("pos", vec3Json(h.pos)).set("normal", vec3Json(h.normal)).set("distanceM", r2(dist3(from, h.pos)));
        v.set("material", h.haveMaterial ? Json(hex32(h.material)) : Json());
        if (!h.haveMaterial) warnings.push_back("the material could not be read (GET_SHAPE_TEST_RESULT_INCLUDING_MATERIAL gave none)");
        if (h.entity.valid() && entityExists(h.entity)) v.set("entity", entStr(h.entity)).set("entityKind", entityKind(h.entity)).set("id", ledgerIdOf(h.entity));
        else v.set("entity", Json());
    }
    bool known = false;
    const bool loaded = collisionLoadedAt(h.hit ? h.pos : to, &known);
    v.set("collisionLoaded", known ? Json(loaded) : Json());
    if (known && !loaded) warnings.push_back("collision is not loaded around the probe's end: a miss there may only mean the world has not streamed in (world.raycast(from, to, { load: true }) asks for it and waits first)");
    return envelope("verified", "engine.perception", "raycast", std::move(v),
                    Json::object().set("method", "START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE").set("result", h.via), std::move(warnings));
}

// ---- world.surfaces / world.interior: answered at once, or after loading (load: true) ----------
struct LoadState {
    float x = 0, y = 0, hint = NAN, top = 0, bottom = 0;
    double startMs = 0, waitMs = 3000, lastStackMs = -1e9;
    double inSinceMs = -1;  // since when the collision over the point is in
    std::set<int64_t> pinned, met;
};

Json surfacesAnswer(const LoadState& st, bool loadAsked, bool timedOut) {
    SurfaceStack s;
    surfaceStack(st.x, st.y, st.top, st.bottom, st.hint, s);
    if (!s.probed) return envelope("unsupported", "engine.perception", "surfaces", {}, {}, {}, s.why);
    standBeside(st.x, st.y, s);
    estimateStreet(st.x, st.y, s);
    Json v = stackJson(s);
    v.set("pos", Json::array().push(r2(st.x)).push(r2(st.y)));
    if (std::isfinite(st.hint)) {
        v.set("hint", r2(st.hint));
        std::string chosenBy, why;
        const int i = pickLayer(s, "nearest", true, st.hint, chosenBy, why);
        v.set("nearestToHint", i >= 0 ? Json(double(i)) : Json());
    }
    {
        std::string chosenBy, why;
        const int i = pickLayer(s, "street", false, 0, chosenBy, why);
        v.set("streetLayer", i >= 0 ? Json(double(i)) : Json()).set("streetChosenBy", i >= 0 ? Json(chosenBy) : Json(why));
    }
    if (loadAsked) v.set("loaded", Json::object().set("asked", true).set("waitedMs", std::floor(nowMs() - st.startMs)).set("timedOut", timedOut).set("pinned", double(st.pinned.size())));
    bool unready = false;
    for (const InteriorInfo& i : s.interiors) unready = unready || !i.ready;
    const bool incomplete = s.capped || unready || (s.collisionKnown && !s.collisionLoaded);
    std::vector<std::string> warnings = s.warnings;
    if (timedOut) warnings.push_back("loading did not finish within " + std::to_string(int(st.waitMs)) + " ms");
    return envelope(incomplete ? "partial" : "verified", "engine.perception", "surfaces", std::move(v),
                    Json::object().set("method", "stacked-line-probes").set("probes", s.probes), std::move(warnings),
                    incomplete ? "some layers may be missing: see warnings" : "");
}

bool parseLoadState(const Json& req, LoadState& st, std::string& err, const char* op) {
    Vec3 p{};
    if (!parseReqVec3(req, "pos", p, err)) return false;
    st.x = p.x;
    st.y = p.y;
    if (req.get("pos")->a.size() == 3) st.hint = p.z;
    if (req.has("near")) st.hint = float(req.num("near", 0));
    st.top = float(req.num("top", std::isfinite(st.hint) ? std::max(800.0, double(st.hint) + 100.0) : 800.0));
    st.bottom = float(req.num("bottom", -200.0));
    if (!(st.top > st.bottom)) { err = std::string(op) + ": \"top\" must be above \"bottom\""; return false; }
    const double asked = req.num("waitMs", 3000.0);
    st.waitMs = std::max(100.0, std::min(10000.0, asked));
    st.startMs = nowMs();
    return true;
}

// Asks for collision and pins every interior met, until both are in or the wait is over.
bool loadStep(LoadState& st) {
    const float focus = std::isfinite(st.hint) ? st.hint : 20.0f;
    requestCollisionAt(Vec3{st.x, st.y, focus});
    // The whole stack is probed again only every 250 ms: the probes are synchronous and not free.
    bool probed = true;
    if (nowMs() - st.lastStackMs >= 250.0) {
        st.lastStackMs = nowMs();
        if (std::isfinite(st.hint))
            if (const InteriorInfo i = interiorAt(Vec3{st.x, st.y, st.hint + 1.0f}); i.id) st.met.insert(i.id);
        SurfaceStack s;
        surfaceStack(st.x, st.y, st.top, st.bottom, st.hint, s);
        probed = s.probed;
        for (const InteriorInfo& i : s.interiors) st.met.insert(i.id);
    }
    bool ready = true;
    for (int64_t id : st.met) {
        if (st.pinned.insert(id).second) interiorPin(id);
        ready = ready && interiorById(id).ready;
    }
    bool known = false;
    const bool loaded = collisionLoadedAt(Vec3{st.x, st.y, focus}, &known);
    // The interiors over the point are met by probes that hit something: a stack read before the collision was in may have met
    // none, so one read after that has to have asked for them.
    const bool in = !known || loaded;
    if (!in) st.inSinceMs = -1;
    else if (st.inSinceMs < 0) st.inSinceMs = nowMs();
    return ready && in && probed && st.lastStackMs > st.startMs && st.lastStackMs > st.inSinceMs;
}

Json startLoad(const char* opName, const char* target, const Json& req, int connId, uint64_t connGen, std::shared_ptr<LoadState> st,
               Json (*answer)(const LoadState&, bool, bool)) {
    AsyncOp aop;
    aop.op = opName;
    aop.provider = "engine.perception";
    aop.target = target;
    aop.connId = connId;
    aop.connGen = connGen;
    aop.step = [st, answer](AsyncOp& self, double) -> bool {
        const bool done = loadStep(*st);
        const bool late = nowMs() - st->startMs >= st->waitMs;
        if (!done && !late) return false;
        return finishOperation(self, answer(*st, true, !done));
    };
    const std::string id = operationStart(std::move(aop));
    if (req.boolean("async", false)) return envelope("dispatched", "engine.perception", target, Json::object().set("operationId", id));
    return Json::object().set("_asyncOpId", id);
}

Json opWorldSurfaces(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto st = std::make_shared<LoadState>();
    if (!parseLoadState(req, *st, err, "world.surfaces")) return {};
    if (!req.boolean("load", false)) return surfacesAnswer(*st, false, false);
    return startLoad("world.surfaces", "surfaces", req, connId, connGen, st, surfacesAnswer);
}

Json interiorAnswer(const LoadState& st, bool loadAsked, bool timedOut) {
    const Vec3 p{st.x, st.y, std::isfinite(st.hint) ? st.hint : 0.0f};
    InteriorInfo i = interiorAt(Vec3{p.x, p.y, p.z + 1.0f});
    if (!i.id) i = interiorAt(p);
    Json v = Json::object().set("pos", vec3Json(p));
    v.set("interior", i.id ? interiorJson(i) : Json());
    v.set("inside", i.id != 0);
    if (loadAsked) v.set("loaded", Json::object().set("asked", true).set("waitedMs", std::floor(nowMs() - st.startMs)).set("timedOut", timedOut).set("pinned", st.pinned.count(i.id) > 0));
    std::vector<std::string> warnings;
    if (i.id && !i.ready) warnings.push_back(loadAsked ? "the interior did not finish loading in time" : "the interior is not loaded (its floors have no collision yet): world.interior(pos, { load: true }) pins it and waits");
    return envelope(i.id && !i.ready ? "partial" : "verified", "engine.perception", "interior", std::move(v),
                    Json::object().set("method", "GET_INTERIOR_AT_COORDS"), std::move(warnings));
}

Json opWorldInterior(const Json& req, int connId, uint64_t connGen, std::string& err) {
    if (!hasNative(kNatInteriorAtCoords)) return envelope("unsupported", "engine.perception", "interior", {}, {}, {}, "this build has no GET_INTERIOR_AT_COORDS");
    auto st = std::make_shared<LoadState>();
    if (!parseLoadState(req, *st, err, "world.interior")) return {};
    if (!std::isfinite(st->hint)) { err = "world.interior: \"pos\" must be [x, y, z]: interiors are found by height too"; return {}; }
    if (!req.boolean("load", false)) return interiorAnswer(*st, false, false);
    return startLoad("world.interior", "interior", req, connId, connGen, st, interiorAnswer);
}

// ---- blip.list ------------------------------------------------------------------------------
// _GET_RADAR_BLIPS_BY_CATEGORY fills eight script arrays; shared.cs reads the first as the player's blip and the
// third as the destination. An array cell points at a managed array: its count at +0x10 and its elements from
// +0x28 (the layout GET_PED_NEARBY_PEDS fills); seen in the game: 4-byte blip handles (the player's blip 0x5201 first,
// unused slots 0). DOES_BLIP_EXIST answers only for blips the calling script made (false for the radar's own player
// blip, true for blip.add's), so a handle is live when DOES_BLIP_EXIST says so or GET_BLIP_COORDS gives a place
// (it gives 0,0,0 for a handle that is not a blip).
const char* const kBlipLists[8] = {"player", "list1", "destination", "list3", "list4", "list5", "list6", "list7"};

bool blipExists(int64_t id) {
    const uint64_t a[1] = {uint64_t(uint32_t(id))};
    bool b = false;
    if (callBool(kNatDoesBlipExist, a, 1, &b) && b) return true;
    Vec3 p{};
    return callVec3(kNatGetBlipCoords, a, 1, &p) && std::isfinite(p.x) && (p.x != 0 || p.y != 0 || p.z != 0);
}

int readBlipArray(uint64_t arr, std::vector<int64_t>& out, std::string& layout, uint64_t& countOut) {
    uint64_t head[5] = {};
    countOut = 0;
    if (!arr || !readMem(arr, head, sizeof head)) { layout = "unreadable"; return 0; }
    const uint64_t count = head[2];
    countOut = count;
    if (count == 0) { layout = "empty"; return 0; }
    if (count > 1024) { layout = "implausible count"; return 0; }
    int best = 0;
    for (int stride : {4, 8}) {
        std::vector<uint8_t> raw(size_t(count) * size_t(stride));
        if (!readMem(arr + 0x28, raw.data(), raw.size())) continue;
        std::vector<int64_t> ids;
        int live = 0;
        for (uint64_t i = 0; i < count; ++i) {
            int32_t v = 0;
            std::memcpy(&v, raw.data() + i * size_t(stride), 4);
            ids.push_back(v);
            if (v && blipExists(v)) ++live;
        }
        if (live > best) {
            best = live;
            out = ids;
            layout = stride == 8 ? "8-byte elements at +0x28" : "4-byte elements at +0x28";
        }
        if (live > 0) break;  // 4-byte elements, as seen in the game; 8 only if none of those is a blip
    }
    if (!best) layout = "no element is a live blip";
    return best;
}

Json opBlipList(const Json& req, int, uint64_t, std::string&) {
    (void)req;
    if (!hasNative(kNatRadarBlips))
        return envelope("unsupported", "engine.perception", "blips", {}, {}, {}, "this build has no _GET_RADAR_BLIPS_BY_CATEGORY (0x85C1827BF34DD7A0), the only native found that lists blips");
    alignas(16) uint64_t cells[8] = {};
    uint64_t args[8];
    for (int i = 0; i < 8; ++i) args[i] = reinterpret_cast<uint64_t>(&cells[i]);
    if (!callVoid(kNatRadarBlips, args, 8))
        return envelope("failed", "engine.perception", "blips", {}, {}, {}, "_GET_RADAR_BLIPS_BY_CATEGORY faulted");
    Json blips = Json::array(), lists = Json::object();
    std::set<int64_t> seen;
    int total = 0, live = 0;
    for (int c = 0; c < 8; ++c) {
        std::vector<int64_t> ids;
        std::string layout;
        uint64_t count = 0;
        const int ok = readBlipArray(cells[c], ids, layout, count);
        lists.set(kBlipLists[c], Json::object().set("count", double(count)).set("live", ok).set("layout", layout));
        total += int(count);
        for (int64_t id : ids) {
            if (!id || !seen.insert(id).second || !blipExists(id)) continue;
            ++live;
            const uint64_t a[1] = {uint64_t(uint32_t(id))};
            Vec3 p{};
            const bool havePos = callVec3(kNatGetBlipCoords, a, 1, &p);
            bool attached = false;
            const bool haveAtt = hasNative(kNatBlipAttached) && callBool(kNatBlipAttached, a, 1, &attached);
            uint32_t sprite = 0;
            const bool haveSprite = readBlipSprite(int(id), sprite) && sprite;
            int64_t loc = 0;
            const bool haveLoc = hasNative(kNatFindBlipLocation) && callInt(kNatFindBlipLocation, a, 1, &loc);
            blips.push(Json::object()
                           .set("blip", double(id))
                           .set("list", kBlipLists[c])
                           .set("pos", havePos ? vec3Json(p) : Json())
                           .set("attachedToEntity", haveAtt ? Json(attached) : Json())
                           .set("entity", Json())
                           .set("sprite", haveSprite ? Json(hex32(sprite)) : Json())
                           .set("location", haveLoc && loc ? Json(hex32(uint32_t(loc))) : Json()));
        }
    }
    std::vector<std::string> warnings = {
        "sprite is the hash of the blip's icon, read from the blip itself (null: it has none of its own); entity is null: no native names the entity a blip follows (GET_BLIP_FROM_ENTITY goes the other way), attachedToEntity says whether it follows one",
        "only the blips the radar sorts into its eight category lists are here (the player, the destination and six more; most are empty most of the time); every other blip on the map, missions' and Auteur's own blip.add ones included, is not listed by any native of this build"};
    return envelope(live ? "verified" : "partial", "engine.perception", "blips",
                    Json::object().set("blips", std::move(blips)).set("count", live).set("listed", total).set("lists", std::move(lists)),
                    Json::object().set("method", "_GET_RADAR_BLIPS_BY_CATEGORY + DOES_BLIP_EXIST"), std::move(warnings),
                    live ? "" : "no live blip was read from the radar's lists");
}

bool perceptionAvailable(std::string* why) {
    if (!hasNative(kNatProbeLosSync) && !hasNative(kNatInteriorAtCoords) && !hasNative(kNatRadarBlips)) {
        if (why) *why = "this build has none of the probe, interior or blip-list natives";
        return false;
    }
    return true;
}

const OpModule kPerception{"engine.perception", perceptionAvailable, {
    {"world.raycast", opWorldRaycast, "from: [x,y,z]; to: [x,y,z] (at most 3000 m apart); flags?: number or \"map,vehicles,peds,objects,glass,all\" (default all); ignore?: entity",
     "one synchronous line probe read back with GET_SHAPE_TEST_RESULT (status 2); material from GET_SHAPE_TEST_RESULT_INCLUDING_MATERIAL", false},
    {"world.surfaces", opWorldSurfaces, "pos: [x,y] or [x,y,z] (z: a height hint); near?: height hint; top?: 800; bottom?: -200; load?: bool (ask for collision, pin interiors, wait); waitMs?: 3000 (100..10000); async?: bool",
     "every walkable layer, top first, from repeated downward probes, each with an upward headroom probe, the interior at its height and water over it; partial when collision or an interior is not loaded", true},
    {"world.interior", opWorldInterior, "pos: [x,y,z]; load?: bool (pin it and wait until ready); waitMs?: 3000",
     "GET_INTERIOR_AT_COORDS, IS_VALID_INTERIOR, IS_INTERIOR_READY, GET_INTERIOR_LOCATION_AND_NAMEHASH", true},
    {"blip.list", opBlipList, "(none)",
     "_GET_RADAR_BLIPS_BY_CATEGORY, each id checked with DOES_BLIP_EXIST, GET_BLIP_COORDS", false},
}};

}  // namespace
}  // namespace ks
