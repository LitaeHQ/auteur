// Auteur - Multi-Source World Discovery, Ground-Aware Streaming Teleport, and Scenario/Pool Queries.
//
// Adapts the upstream collision-streaming teleport landing strategy (teleport.cpp, MIT) into an independent
// engine operation with surface verification, fall-through detection, rollback, and ground-Z caching.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/arrive.h"
#include "engine/drawn.h"
#include "engine/perception.h"
#include "engine/pools.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <map>
#include <memory>
#include <set>

namespace ks {
namespace {

constexpr float kRadToDeg = 57.29577951308232f;

struct GroundCacheEntry {
    float z = 0;
    bool water = false;
    uint32_t build = 0;
    double atMs = 0;
};
std::map<std::pair<int, int>, GroundCacheEntry> g_groundCache;

bool readNearbyNative(bool peds, Ent who, std::vector<Ent>& out) {
    const uint64_t natId = peds ? b1794606036::nat::kGetPedNearbyPeds : b1794606036::nat::kGetPedNearbyVehicles;
    if (!hasNative(natId)) return false;
    alignas(16) uint64_t buf[8] = {};
    const uint64_t args[4] = {who.a, who.b, reinterpret_cast<uint64_t>(buf), uint64_t(int64_t(-1))};
    uint64_t r[16] = {};
    if (rawCall(natId, args, peds ? 4 : 3, r) != 0) return false;
    uint64_t head[5] = {};
    const uint64_t arr = buf[0];
    if (!arr || !readMem(arr, head, sizeof head)) return false;
    const uint64_t count = head[2];
    if (count > 512) return false;
    if (!count) return true;
    std::vector<uint64_t> cells(size_t(count) * 2);
    if (!readMem(arr + 0x28, cells.data(), cells.size() * 8)) return false;
    for (uint64_t i = 0; i < count; ++i)
        if (cells[i * 2] || cells[i * 2 + 1]) out.push_back(Ent{cells[i * 2], cells[i * 2 + 1]});
    return true;
}

bool probeGroundZ(float x, float y, float* zOut, bool* waterOut) {
    if (const SimAdapterV1* sim = simAdapter(); sim && sim->ground_z) {
        float gz = 0;
        int w = 0;
        if (sim->ground_z(x, y, &gz, &w)) {
            if (zOut) *zOut = gz;
            if (waterOut) *waterOut = (w != 0);
            return true;
        }
        return false;
    }
    if (!hasNative(b1794606036::nat::kGetGroundZAndNormalFor3dCoord)) return false;
    alignas(16) float found[4] = {};
    alignas(16) float normal[4] = {};
    uint64_t c0 = 0, c1 = 0;
    packVec3(Vec3{x, y, 1000.0f}, c0, c1);
    uint64_t args[4] = {c0, c1, reinterpret_cast<uint64_t>(found), reinterpret_cast<uint64_t>(normal)};
    bool ok = false;
    if (!callBool(b1794606036::nat::kGetGroundZAndNormalFor3dCoord, args, 4, &ok) || !ok || !std::isfinite(found[0]))
        return false;
    float gz = found[0];
    bool isWater = false;
    if (hasNative(b1794606036::nat::kGetWaterHeightNoWaves)) {
        const float refs[2] = {gz + 3.0f, std::max(gz, 0.0f) + 40.0f};
        for (float ref : refs) {
            alignas(16) float wh[4] = {};
            uint64_t wc0 = 0, wc1 = 0;
            packVec3(Vec3{x, y, ref}, wc0, wc1);
            uint64_t wArgs[3] = {wc0, wc1, reinterpret_cast<uint64_t>(wh)};
            bool wok = false;
            if (callBool(b1794606036::nat::kGetWaterHeightNoWaves, wArgs, 3, &wok) && wok &&
                std::isfinite(wh[0]) && wh[0] > gz + 0.3f && wh[0] < gz + 80.0f && wh[0] > -20.0f && wh[0] < 300.0f) {
                gz = wh[0];
                isWater = true;
                break;
            }
        }
    }
    if (zOut) *zOut = gz;
    if (waterOut) *waterOut = isWater;
    return true;
}

}  // namespace

// Ground height under (x, y) for placing things: asks for collision there, probes, and remembers what it found.
bool sampleGroundZ(float x, float y, float* zOut, bool* waterOut) {
    if (!simAdapter() && hasNative(b1794606036::nat::kRequestCollisionAtCoord)) {
        uint64_t c0 = 0, c1 = 0;
        packVec3(Vec3{x, y, 0.0f}, c0, c1);
        uint64_t args[2] = {c0, c1};
        callVoid(b1794606036::nat::kRequestCollisionAtCoord, args, 2);
    }
    float gz = 0;
    bool water = false;
    if (!probeGroundZ(x, y, &gz, &water)) return false;
    const auto cell = std::make_pair(int(std::floor(x / 8.0f)), int(std::floor(y / 8.0f)));
    g_groundCache[cell] = GroundCacheEntry{gz, water, gameBuild(), nowMs()};
    if (zOut) *zOut = gz;
    if (waterOut) *waterOut = water;
    return true;
}

// The standable layer nearest to a spot's height, from 2 m over it to 8 m under it. Where nothing can be probed that
// way, the ground itself.
bool floorNear(Vec3 at, float& z) {
    SurfaceStack st;
    bool have = false;
    if (surfaceProbesAvailable()) {
        surfaceStack(at.x, at.y, at.z + 2.0f, at.z - 8.0f, at.z, st);
        for (const SurfaceLayer& l : st.layers)
            if (l.standable && (!have || std::fabs(l.z - at.z) < std::fabs(z - at.z))) { z = l.z; have = true; }
    }
    return have || (!st.probed && sampleGroundZ(at.x, at.y, &z, nullptr));
}

// The game makes a ped with its feet at the height it is given and adds the rest itself (1 m for a person, 0.42 m for
// a dog). People hand over me.pos(), the middle of a body, so a height that is the floor or a standing body's middle
// means the floor under it. false: the spot is in the air, or the floor can't be read.
bool feetOnFloor(Vec3& at, float* aboveOut) {
    float z = 0;
    if (!floorNear(at, z)) return false;
    const float above = at.z - z;
    if (aboveOut) *aboveOut = above;
    if (above < -0.7f || above > 1.4f) return false;
    at.z = z;
    return true;
}

float groundLift(const std::string& kind) {
    if (kind == "ped") return 1.0f;
    if (kind == "vehicle") return 0.8f;  // dropped onto its wheels
    return 0.05f;
}
float standHeight(Ent e) {
    const std::string kind = entityKind(e);
    float h = 0;
    const uint64_t a[3] = {e.a, e.b, 0};
    // Read while it stands: anything outside a body's range means it is in the air, lying down or in a seat.
    if (kind == "ped" && callFloat(b1794606036::nat::kGetEntityHeightAboveGround, a, 3, &h) && h > 0.03f && h < 1.1f) return h;
    return groundLift(kind);
}

// Layered world discovery: merges Session Ledger + multi-hop Nearby AI lists + Player vehicle/seats/attachments.
Json opWorldDiscover(const Json& req, std::string& err) {
    Ent me{};
    if (!callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) || !me.valid()) {
        err = "world.discover: player ped unavailable";
        return {};
    }
    Vec3 origin{};
    if (req.has("center")) {
        if (!parseReqVec3(req, "center", origin, err)) return {};
    } else {
        uint64_t a3[3] = {me.a, me.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &origin);
    }

    // Every limit is reported as asked and as applied; a default or a clamp is never silent, and an answer that was
    // clamped is never "complete". radius 0 (or less) means no limit.
    const std::string kinds = req.str("kinds", "all");
    if (kinds != "all" && kinds != "peds" && kinds != "vehicles" && kinds != "objects") {
        err = "world.discover: \"kinds\" must be \"all\", \"peds\", \"vehicles\" or \"objects\" (got \"" + kinds + "\")";
        return {};
    }
    const double radiusAsked = req.num("radius", 150.0), hopsAsked = req.num("hops", 1.0), maxAsked = req.num("max", 256.0);
    const float radius = radiusAsked <= 0 ? 0.0f : float(std::min(100000.0, radiusAsked));
    const int hops = int(std::max(0.0, std::min(3.0, hopsAsked)));
    const size_t limit = size_t(std::max(1.0, std::min(2048.0, maxAsked)));
    Json clamped = Json::array(), defaults = Json::array();
    if (!req.has("radius")) defaults.push("radius 150");
    if (!req.has("hops")) defaults.push("hops 1");
    if (!req.has("max")) defaults.push("max 256");
    if (radiusAsked > 0 && double(radius) != radiusAsked) clamped.push("radius " + std::to_string(int(radiusAsked)) + " -> " + std::to_string(int(radius)));
    if (double(hops) != hopsAsked) clamped.push("hops " + std::to_string(int(hopsAsked)) + " -> " + std::to_string(hops));
    if (double(limit) != maxAsked) clamped.push("max " + std::to_string(int(maxAsked)) + " -> " + std::to_string(limit));
    const bool wantPeds = (kinds == "all" || kinds == "peds");
    const bool wantVehs = (kinds == "all" || kinds == "vehicles");
    const bool wantObjs = (kinds == "all" || kinds == "objects");

    std::set<Ent> seen;
    std::vector<Ent> candidates;
    Json sources = Json::array();
    Json unavailable = Json::array();

    auto addCand = [&](Ent e) {
        if (!e.valid() || e == me) return;
        if (seen.insert(e).second) candidates.push_back(e);
    };

    // Layer 1: Session Entity Ledger (authoritative for everything Auteur created or tracked)
    sources.push("ledger");
    for (Ent e : ledgerActive("all")) addCand(e);

    // Layer 2: Player vehicle, its occupants, and attachments
    sources.push("seats");
    uint64_t me3[3] = {me.a, me.b, 0};
    Ent myVeh{};
    callEnt(b1794606036::nat::kGetVehiclePedIsUsing, me3, 3, &myVeh);
    if (myVeh.valid()) {
        addCand(myVeh);
        for (int seat = -1; seat <= 8; ++seat) {
            uint64_t sa[3] = {myVeh.a, myVeh.b, uint64_t(int64_t(seat))};
            Ent occ{};
            if (callEnt(b1794606036::nat::kGetPedInVehicleSeat, sa, 3, &occ) && occ.valid()) addCand(occ);
        }
    }
    uint64_t me2[2] = {me.a, me.b};
    Ent att{};
    if (callEnt(b1794606036::nat::kGetEntityAttachedTo, me2, 2, &att) && att.valid()) addCand(att);

    // Layer 3: Multi-hop nearby AI lists
    bool nearbyOk = false;
    std::set<Ent> frontierSeen{me};
    std::vector<Ent> frontier{me};
    size_t asked = 0;
    bool listsCapped = false;  // at most 48 nearby lists are read per call
    for (int hop = 0; hop <= hops && !frontier.empty(); ++hop) {
        std::vector<Ent> next;
        for (Ent p : frontier) {
            if (asked >= 48) { listsCapped = true; break; }
            ++asked;
            std::vector<Ent> found;
            if (wantPeds || hop < hops) {
                if (readNearbyNative(true, p, found)) {
                    nearbyOk = true;
                    for (Ent e : found) {
                        addCand(e);
                        if (frontierSeen.insert(e).second) next.push_back(e);
                    }
                }
            }
            if (wantVehs) {
                found.clear();
                if (readNearbyNative(false, p, found)) {
                    nearbyOk = true;
                    for (Ent e : found) addCand(e);
                }
            }
        }
        frontier.swap(next);
    }
    if (nearbyOk) sources.push("nearby");
    else unavailable.push("nearby");

    // Layer 4: Real World Entity Pools (in the simulator too, but for hops: 0, by which a test sees one list alone).
    bool poolsUsed = false;
    Json poolStats;
    const bool wantPools = req.boolean("pools", !simAdapter() || hops > 0);
    if (wantPools) {
        std::vector<Ent> poolRefs;
        if (collectPoolEntities(wantPeds, wantVehs, wantObjs, origin, radius, limit, poolRefs, poolStats)) {
            poolsUsed = true;
            for (Ent e : poolRefs) addCand(e);
            if (wantPeds) sources.push("pedPool");
            if (wantVehs) sources.push("vehiclePool");
            if (wantObjs) sources.push("objectPool");
        }
    }
    if (!poolsUsed) {
        unavailable.push("vehiclePool");
        unavailable.push("pedPool");
    }

    // Revalidate, measure distance, classify, and sort nearest first.
    struct Item { float dist; std::string kind; Json data; };
    std::vector<Item> peds, vehicles, objects;
    for (Ent e : candidates) {
        if (!entityExists(e)) { ledgerMarkGone(e, "missing_in_world"); continue; }
        const std::string k = entityKind(e);
        if (k == "ped" && !wantPeds) continue;
        if (k == "vehicle" && !wantVehs) continue;
        if (k == "object" && !wantObjs) continue;
        Json info = inspectEntityData(e);
        const Json* p = info.get("pos");
        if (!p || !p->isArr() || p->a.size() < 3) continue;
        const Vec3 ep{float(p->a[0].n), float(p->a[1].n), float(p->a[2].n)};
        const float d = dist3(origin, ep);
        if (radius > 0 && d > radius) continue;
        info.set("distanceM", std::round(double(d) * 10.0) / 10.0);
        if (k == "ped") peds.push_back({d, k, std::move(info)});
        else if (k == "vehicle") vehicles.push_back({d, k, std::move(info)});
        else objects.push_back({d, k, std::move(info)});
    }
    auto byDist = [](const Item& a, const Item& b) { return a.dist < b.dist; };
    std::sort(peds.begin(), peds.end(), byDist);
    std::sort(vehicles.begin(), vehicles.end(), byDist);
    std::sort(objects.begin(), objects.end(), byDist);

    const bool truncated = peds.size() > limit || vehicles.size() > limit || objects.size() > limit;
    Json found = Json::object().set("peds", double(peds.size())).set("vehicles", double(vehicles.size())).set("objects", double(objects.size()));
    Json returned = Json::object()
                        .set("peds", double(std::min(limit, peds.size())))
                        .set("vehicles", double(std::min(limit, vehicles.size())))
                        .set("objects", double(std::min(limit, objects.size())));
    Json pArr = Json::array(), vArr = Json::array(), oArr = Json::array();
    for (size_t i = 0; i < std::min(limit, peds.size()); ++i) pArr.push(std::move(peds[i].data));
    for (size_t i = 0; i < std::min(limit, vehicles.size()); ++i) vArr.push(std::move(vehicles[i].data));
    for (size_t i = 0; i < std::min(limit, objects.size()); ++i) oArr.push(std::move(objects[i].data));

    Json meInfo = inspectEntityData(me);
    // Complete only when the pools were walked whole within the radius, nothing was cut and no limit was clamped.
    const bool poolsWhole = poolsUsed && poolStats.boolean("complete", simAdapter() != nullptr);
    std::vector<std::string> warnings;
    if (!clamped.a.empty()) warnings.push_back("limits were clamped: see query.clamped");
    if (truncated) warnings.push_back("more entities matched than max: the nearest are returned (see counts)");
    if (!poolsUsed) warnings.push_back("the engine pools were not walked: only the ledger, seats and the AI's nearby lists were read, which reach a short way");
    if (listsCapped) warnings.push_back("the nearby-list walk stopped at 48 lists");
    Json coverage = Json::object()
                        .set("sources", std::move(sources))
                        .set("complete", poolsWhole && !truncated && clamped.a.empty() && !listsCapped)
                        .set("truncated", truncated)
                        .set("nearbyListsCapped", listsCapped)
                        .set("unavailable", std::move(unavailable));
    if (poolsUsed && !poolStats.isNull()) coverage.set("poolStats", std::move(poolStats));
    Json query = Json::object()
                     .set("kinds", kinds)
                     .set("center", Json::array().push(origin.x).push(origin.y).push(origin.z))
                     .set("radius", Json::object().set("asked", req.has("radius") ? Json(radiusAsked) : Json()).set("applied", radius > 0 ? Json(double(radius)) : Json()).set("unit", "m, 3D; applied null = no limit"))
                     .set("hops", Json::object().set("asked", req.has("hops") ? Json(hopsAsked) : Json()).set("applied", hops))
                     .set("max", Json::object().set("asked", req.has("max") ? Json(maxAsked) : Json()).set("applied", double(limit)).set("per", "kind"))
                     .set("pools", Json::object().set("asked", req.has("pools") ? Json(req.boolean("pools", false)) : Json()).set("applied", wantPools))
                     .set("defaults", std::move(defaults))
                     .set("clamped", std::move(clamped));
    return envelope("verified", "engine.world", "world",
                    Json::object()
                        .set("me", std::move(meInfo))
                        .set("peds", std::move(pArr))
                        .set("vehicles", std::move(vArr))
                        .set("objects", std::move(oArr))
                        .set("coverage", std::move(coverage))
                        .set("counts", Json::object().set("found", std::move(found)).set("returned", std::move(returned)))
                        .set("query", std::move(query)),
                    Json::object().set("method", "multi-source-discovery"), std::move(warnings));
}

Json opWorldGround(const Json& req, std::string& err) {
    Vec3 at{};
    if (!parseReqVec3(req, "pos", at, err)) return {};
    // Request collision around probe point first.
    if (hasNative(b1794606036::nat::kRequestCollisionAtCoord)) {
        uint64_t c0 = 0, c1 = 0;
        packVec3(at, c0, c1);
        uint64_t args[2] = {c0, c1};
        callVoid(b1794606036::nat::kRequestCollisionAtCoord, args, 2);
    }
    float gz = 0;
    bool water = false;
    if (probeGroundZ(at.x, at.y, &gz, &water)) {
        const auto cell = std::make_pair(int(std::floor(at.x / 8.0f)), int(std::floor(at.y / 8.0f)));
        g_groundCache[cell] = GroundCacheEntry{gz, water, gameBuild(), nowMs()};
        return envelope("verified", "engine.world", "ground",
                        Json::object().set("x", at.x).set("y", at.y).set("z", gz).set("water", water).set("cached", false),
                        Json::object().set("method", "GET_GROUND_Z_AND_NORMAL"));
    }
    const auto cell = std::make_pair(int(std::floor(at.x / 8.0f)), int(std::floor(at.y / 8.0f)));
    auto it = g_groundCache.find(cell);
    if (it != g_groundCache.end() && it->second.build == gameBuild()) {
        return envelope("partial", "engine.world", "ground",
                        Json::object().set("x", at.x).set("y", at.y).set("z", it->second.z).set("water", it->second.water).set("cached", true),
                        Json::object().set("method", "ground-cache"),
                        {"ground collision not currently streamed; returning cached observation"});
    }
    return envelope("unavailable", "engine.world", "ground",
                    Json::object().set("x", at.x).set("y", at.y), {}, {},
                    "ground collision not loaded at coordinates (move closer or use world.teleport for stepped streaming)");
}

// world.teleport: lands on the surface the caller means and says which, and does not call a landing good until
// the game has shown it holds.
//
// Layered (the default): the mover is held frozen over the spot while collision streams in, the walkable layers
// over (x, y) are probed (surfaceStack), an interior that matters is pinned and waited for, and a layer is picked:
// the one nearest a height hint (pos[2] or near), or the one asked for (layer: ground / street / inside / roof /
// water / nearest). Exact: the mover goes to [x, y, z] itself. Either way it is then held there until the game
// says the collision around it has loaded (HAS_COLLISION_LOADED_AROUND_ENTITY) or a probe finds the floor under
// it, at most holdMs, released, and watched for watchMs: a mover that ends up more than 3 m under where it was put
// "fell", and goes back to where it started (held there until that is loaded too) unless rollback: false.
namespace {

constexpr uint64_t kNatResetGameplayCam = 0x95941094E5DD8264ull;  // _RESET_GAMEPLAY_CAM_HEADING_AND_PITCH
constexpr uint64_t kNatCamRelHeading = 0xFB7667553B540AC9ull;     // GET_GAMEPLAY_CAM_RELATIVE_HEADING
constexpr uint64_t kNatCamRelPitch = 0x57FC07D866552144ull;       // GET_GAMEPLAY_CAM_RELATIVE_PITCH
constexpr uint64_t kNatCamSetRelative = 0x9DE5429C2D9AB686ull;    // _CAM_SET_GAMEPLAY_RELATIVE_HEADING_AND_PITCH

struct TpState {
    Ent mover;
    bool ped = true;
    float lift = 1.0f;
    Vec3 origin{}, target{};
    bool exact = false, haveHint = false, rollback = true;
    bool air = false;  // placed in the air on purpose: exact, no fall watch, no rollback
    // peek (world.surfaces / world.ground visit): held frozen at the point until the world there loads, its layers read,
    // then taken back, with the gameplay camera's own angle restored.
    bool peek = false, camSaved = false;
    float camHeading = 0, camPitch = 0;
    bool player = false;  // the mover is the player or the player's vehicle: the gameplay camera is put behind it
    std::string camera;   // what was done with the gameplay camera
    float hint = 0;
    std::string layer = "auto";
    double startMs = 0, timeoutMs = 8000, holdMaxMs = 3000, watchMs = 2000, interiorMaxMs = 6000;
    enum Phase { Find, Interior, Hold, Watch, Rollback } phase = Find;
    // Find
    int stepIdx = 0;
    double stepStartMs = 0, lastStackMs = -1e9, stableSinceMs = -1;
    int lastCount = -1;
    SurfaceStack stack;
    // Interior
    int64_t interior = 0;
    double interiorStartMs = 0;
    bool interiorWaited = false, interiorReady = false;
    // Hold
    int chosen = -1;
    std::string chosenBy;
    Vec3 landing{};
    double holdStartMs = 0, probeSinceMs = -1;
    int streetAsk = 0;
    double streetWaitMs = -1, streetMs = 0;  // since when, and how long, the world around was waited for to find the street
    bool collisionSaid = false, probeSaid = false, collisionKnown = false;
    // Watch
    double releasedMs = 0, settledSinceMs = -1;
    float minZ = 0, lastZ = 0;
    Vec3 settledAt{};     // where it began to stand still: a slide begins that anew
    Vec3 lowPos{};        // where it was at its lowest during the watch (a fall's end, before any rollback)
    bool risky = false;   // an interior, or a wait for collision: held for the interior, watched longer
    bool interiorReadyAtStart = true;
    // Close by, outdoors, with the world there loaded in the first frame: a few steady frames do, and the fall watch goes on
    // after the answer (lateFall).
    bool quick = false, looked = false;
    // Where the time went
    double findMs = 0, interiorMs = 0, holdMs = 0;
    // Rollback
    double rollbackStartMs = 0;
    // The store for what the game draws (drawn.h), and how few free places are too few.
    DrawnWatch room;
    int roomUnder = kDrawnRoomLow;
    bool roomGuards = false;  // only once there was enough: leaving a place that fills it must stay possible
    // A good place near the point instead of the point itself, and the way out from there (arrive.h).
    float spotM = 0;
    std::vector<KeepOff> keepOff;
    std::shared_ptr<SpotSearch> search;
    SpotAsk ask;
    bool loosened = false, openSky = false;
    int again = 0;          // landings begun anew, because the floor chosen was not there to stay
    double beforeMs = 0;    // what they took
    bool haveSpot = false, wantWay = false, wayDone = false;
    Spot spot;
    WayOut way;
    Stroll stroll;          // the same, felt out with probes: for where the navigation knows nothing
    double waySinceMs = -1;
    std::string finalState, finalReason;
    Json finalValue, finalVerification;
    std::vector<std::string> warnings;
};

constexpr float kHoldHeights[] = {40.0f, 140.0f, 8.0f, 280.0f, 450.0f, 650.0f, 850.0f};
constexpr double kStepMs = 400.0;
constexpr double kRoomMs = 5000.0;   // for the game to name an interior where a room was asked for
constexpr float kFellM = 3.0f;
constexpr float kNearbyM = 150.0f;  // within this the world is loaded already, as a rule

void tpPlace(Ent e, Vec3 p) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(p, c0, c1);
    uint64_t args[8] = {e.a, e.b, c0, c1, 0, 0, 0, fCell(-1.0f)};
    callVoid(b1794606036::nat::kSetEntityCoordsNoOffset, args, 8);
}
void tpFreeze(Ent e, bool on) {
    uint64_t f[3] = {e.a, e.b, on ? 1ull : 0ull};
    callVoid(b1794606036::nat::kFreezeEntityPosition, f, 3);
    if (!on) {
        uint64_t z0 = 0, z1 = 0;
        packVec3(Vec3{0, 0, 0}, z0, z1);
        uint64_t v[4] = {e.a, e.b, z0, z1};
        callVoid(b1794606036::nat::kSetEntityVelocity, v, 4);
    }
}
Vec3 tpPos(Ent e) {
    Vec3 p{};
    uint64_t a[3] = {e.a, e.b, 0};
    callVec3(b1794606036::nat::kGetEntityCoords, a, 3, &p);
    return p;
}
Json v3(Vec3 p) { return vec3Json(p); }

// The gameplay camera keeps its old angle relative to the player across a teleport, often straight down: put it
// behind the player, level (the game's scripts call this with no arguments after placing the player).
std::string tpResetCamera() {
    if (!hasNative(kNatResetGameplayCam)) return "left as it was: this build has no _RESET_GAMEPLAY_CAM_HEADING_AND_PITCH";
    return callVoid(kNatResetGameplayCam, nullptr, 0) ? "put behind the player, level (_RESET_GAMEPLAY_CAM_HEADING_AND_PITCH)"
                                                       : "left as it was: _RESET_GAMEPLAY_CAM_HEADING_AND_PITCH faulted";
}

// A downward probe finds a floor within this much under p (the mover stands on something).
bool floorUnder(Vec3 p, float lift, float* floorZ) {
    RayHit h;
    if (!raycast(Vec3{p.x, p.y, p.z + 0.5f}, Vec3{p.x, p.y, p.z - lift - 2.0f}, kProbeSurfaces, Ent{}, h, nullptr) || !h.hit) return false;
    if (floorZ) *floorZ = h.pos.z;
    return h.normal.z >= 0.55f;
}

Json layersSummary(const SurfaceStack& s) {
    Json arr = Json::array();
    for (const SurfaceLayer& l : s.layers) arr.push(Json::object().set("z", std::round(double(l.z) * 100.0) / 100.0).set("kind", l.kind));
    return Json::object().set("count", double(s.layers.size())).set("layers", std::move(arr));
}

}  // namespace

Json opWorldTeleport(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Vec3 target{};
    if (!parseReqVec3(req, "pos", target, err)) return {};
    auto st = std::make_shared<TpState>();
    const bool hasZ = req.get("pos")->a.size() == 3;
    st->exact = req.boolean("exact", false);
    st->air = req.boolean("air", false);
    if (st->air && !hasZ) { err = "world.teleport: air puts the mover at [x, y, z] itself and lets it fall: pos needs z"; return {}; }
    if (st->air && req.has("layer")) { err = "world.teleport: air puts the mover at [x, y, z] itself, so it takes no layer"; return {}; }
    st->peek = req.boolean("peek", false);
    if (st->peek && (st->air || req.has("layer"))) { err = "world.teleport: peek reads the layers at a point and comes back: it takes no air or layer"; return {}; }
    if (st->peek) {
        st->air = true;  // held at the point like air, but never let go there
        if (!hasZ) target.z = 200.0f;
    }
    if (st->air) st->exact = true;
    if (st->exact && !hasZ && !st->peek) { err = "world.teleport: exact needs pos [x, y, z]"; return {}; }
    st->layer = lowerStr(req.str("layer", "auto"));
    static const std::set<std::string> kLayers = {"auto", "nearest", "ground", "street", "inside", "roof", "top", "water", "under"};
    if (!kLayers.count(st->layer)) { err = "world.teleport: layer must be one of auto, nearest, ground, street, inside, roof, top, water, under"; return {}; }
    if (st->exact && st->layer != "auto") { err = "world.teleport: exact puts the mover at pos itself; leave out layer, or leave out exact to pick a layer"; return {}; }
    st->haveHint = hasZ || req.has("near");
    st->hint = req.has("near") ? float(req.num("near", 0)) : target.z;
    st->timeoutMs = std::max(500.0, std::min(15000.0, req.num("timeoutMs", 8000.0)));
    st->holdMaxMs = std::max(200.0, std::min(8000.0, req.num("holdMs", 3000.0)));
    st->watchMs = std::max(500.0, std::min(5000.0, req.num("watchMs", 2000.0)));
    st->rollback = req.boolean("rollback", true);
    st->roomUnder = int(std::max(0.0, std::min(25000.0, req.num("minRoom", double(kDrawnRoomLow)))));
    st->spotM = float(std::max(0.0, std::min(200.0, req.num("spotM", 0))));
    st->wantWay = req.boolean("way", false);
    st->openSky = req.boolean("openSky", false);
    if (const Json* off = req.get("off"); off && off->isArr())
        for (const Json& o : off->a)
            if (o.isArr() && o.a.size() >= 4) st->keepOff.push_back({Vec3{float(o.a[0].n), float(o.a[1].n), float(o.a[2].n)}, float(o.a[3].n)});
    if (st->spotM > 0 && (st->exact || st->layer == "water")) { err = "world.teleport: spotM looks for a good place near the point: leave out exact, air, peek and layer water"; return {}; }
    if (st->peek) {
        st->rollback = true;  // a visit always comes back
        st->holdMaxMs = std::max(200.0, std::min(10000.0, req.num("holdMs", 6000.0)));
    }
    std::vector<std::string> applied;
    auto clampNote = [&](const char* name, double asked, double used) {
        if (req.has(name) && asked != used) applied.push_back(std::string(name) + " " + std::to_string(int(asked)) + " was clamped to " + std::to_string(int(used)));
    };
    clampNote("timeoutMs", req.num("timeoutMs", 0), st->timeoutMs);
    clampNote("holdMs", req.num("holdMs", 0), st->holdMaxMs);
    clampNote("watchMs", req.num("watchMs", 0), st->watchMs);
    st->warnings = applied;

    Ent mover{};
    if (req.has("entity")) {
        if (!parseReqEnt(req, "entity", mover, err)) return {};
    } else {
        Ent me{};
        if (!callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) || !me.valid()) { err = "world.teleport: player ped unavailable"; return {}; }
        uint64_t a3[3] = {me.a, me.b, 0};
        Ent veh{};
        mover = callEnt(b1794606036::nat::kGetVehiclePedIsUsing, a3, 3, &veh) && veh.valid() ? veh : me;
        st->player = true;
        float h = 0, p = 0;
        if (hasNative(kNatCamRelHeading) && hasNative(kNatCamRelPitch) && hasNative(kNatCamSetRelative) &&
            callFloat(kNatCamRelHeading, nullptr, 0, &h) && callFloat(kNatCamRelPitch, nullptr, 0, &p)) {
            st->camSaved = true;
            st->camHeading = h;
            st->camPitch = p;
        }
    }
    if (!entityExists(mover)) return envelope("failed", "engine.world", ledgerIdOf(mover), {}, {}, {}, "entity does not exist");
    st->mover = mover;
    lateFall(mover, {}, 0);
    st->ped = entityKind(mover) == "ped";
    st->lift = st->ped ? 1.0f : 1.3f;
    st->origin = tpPos(mover);
    st->target = target;
    st->startMs = st->stepStartMs = nowMs();
    tpFreeze(mover, true);
    if (st->exact) {
        st->landing = target;
        st->phase = TpState::Hold;
        st->holdStartMs = nowMs();
        const InteriorInfo ii = interiorAt(target);
        if (ii.id) {
            st->interior = ii.id;
            interiorPin(ii.id);
        }
        tpPlace(mover, target);
    } else {
        tpPlace(mover, Vec3{target.x, target.y, st->haveHint ? st->hint + 1.5f : kHoldHeights[0]});
    }

    // Ends the operation, or first takes the mover home when the landing failed and rollback is on.
    auto conclude = [](TpState& s, AsyncOp& self, std::string state, Json value, Json verification, std::string reason, bool goHome) -> bool {
        if (goHome && s.rollback) {
            s.finalState = std::move(state);
            s.finalValue = std::move(value);
            s.finalVerification = std::move(verification);
            s.finalReason = std::move(reason);
            s.phase = TpState::Rollback;
            s.rollbackStartMs = nowMs();
            s.probeSinceMs = -1;
            tpFreeze(s.mover, true);
            tpPlace(s.mover, s.origin);
            return false;
        }
        if (goHome) value.set("rolledBack", false);
        tpFreeze(s.mover, false);
        return finishOperation(self, envelope(state, "engine.world", self.target, std::move(value), std::move(verification), s.warnings, reason));
    };

    AsyncOp aop;
    aop.op = "world.teleport";
    aop.provider = "engine.world";
    aop.target = ledgerIdOf(mover);
    aop.connId = connId;
    aop.connGen = connGen;
    aop.cleanup = [st](AsyncOp&) {
        st->way.stop();
        if (!entityExists(st->mover)) return;
        tpFreeze(st->mover, true);
        tpPlace(st->mover, st->origin);
        tpFreeze(st->mover, false);
    };
    aop.step = [st, conclude](AsyncOp& self, double) -> bool {
        TpState& s = *st;
        const double now = nowMs();
        if (!entityExists(s.mover)) {
            self.state = "failed";
            self.error = "entity disappeared during teleport";
            self.result = envelope("failed", "engine.world", self.target, {}, {}, {}, self.error);
            return true;
        }

        // Every frame until the landing is over: is the store for what the game draws running full here? Then away at once.
        if (s.player && s.phase != TpState::Rollback) {
            s.room.add(drawnRoom());
            if (s.room.now >= 0) {
                s.roomGuards = s.roomGuards || s.room.now >= s.roomUnder;
                if (s.roomGuards && s.room.now < s.roomUnder) {
                    interiorUnpinAll();
                    s.rollback = true;  // to stay is no choice here
                    Json v = Json::object().set("rolledBack", true).set("pos", v3(s.origin)).set("outcome", "no-room")
                                 .set("drawnRoom", Json::object().set("start", s.room.start).set("left", s.room.now).set("lowest", s.room.low));
                    return conclude(s, self, "failed", std::move(v), Json::object().set("method", "store read every frame"),
                                    "arriving there fills the game's store for what it draws (" + std::to_string(s.room.now) + " of 25000 places left, " + std::to_string(s.room.start) +
                                        " at the start), and the game ends itself when that is full: taken back to where it started", true);
                }
            }
        }

        if (s.phase == TpState::Find) {
            const float holdZ = s.haveHint && (s.layer == "inside" || now - s.startMs < 1500.0) ? s.hint + 1.5f : kHoldHeights[s.stepIdx % 7];
            tpPlace(s.mover, Vec3{s.target.x, s.target.y, holdZ});
            requestCollisionAt(Vec3{s.target.x, s.target.y, holdZ});
            if (s.haveHint) requestCollisionAt(Vec3{s.target.x, s.target.y, s.hint});
            if (now - s.lastStackMs >= (s.quick ? 0.0 : 150.0)) {
                s.lastStackMs = now;
                SurfaceStack fresh;
                surfaceStack(s.target.x, s.target.y, std::max(800.0f, s.haveHint ? s.hint + 100.0f : 0.0f), -200.0f, s.haveHint ? s.hint : NAN, fresh);
                if (!fresh.probed && !surfaceProbesAvailable()) {
                    tpFreeze(s.mover, false);
                    tpPlace(s.mover, s.origin);
                    return finishOperation(self, envelope("unsupported", "engine.world", self.target, {}, {}, s.warnings, "no line probe on this build: " + fresh.why));
                }
                const int count = int(fresh.layers.size());
                if (count != s.lastCount) { s.lastCount = count; s.stableSinceMs = now; }
                s.stack = std::move(fresh);
            }
            bool known = false;
            const bool loaded = collisionLoadedAt(Vec3{s.target.x, s.target.y, s.haveHint ? s.hint : holdZ}, &known);
            if (!s.looked) {
                s.looked = true;
                s.quick = known && loaded && s.lastCount > 0 && s.stack.interiors.empty() && !s.again && dist2(s.origin, s.target) < kNearbyM;
            }
            // Not steady within 0.3 s: what is there still changes, and it gets the longer looks of any other landing.
            s.quick = s.quick && loaded && s.stack.interiors.empty() && now - s.startMs < 300.0;
            const bool steady = s.lastCount > 0 && now - s.stableSinceMs >= 600.0;
            // A room that was asked for: the ground there is loaded long before the game knows of an interior at the point.
            const bool noRoomYet = s.layer == "inside" && s.stack.interiors.empty() && now - s.startMs < kRoomMs;
            if (!noRoomYet && s.lastCount > 0 && ((known && loaded && now - s.stableSinceMs >= (s.quick ? 60.0 : 150.0)) || steady)) {
                s.collisionSaid = known && loaded;
                // An interior that matters: the one asked for, the one at the hint, or none.
                // GET_INTERIOR_AT_COORDS answers for an interior's whole box, so an interior at the hint is only
                // waited for when no floor one can stand on lies near the hint yet (its floors may still be loading).
                bool floorNearHint = false;
                if (s.haveHint)
                    for (const SurfaceLayer& l : s.stack.layers) floorNearHint = floorNearHint || (l.standable && std::fabs(l.z - s.hint) <= 2.0f);
                const int64_t hintInterior = s.haveHint && !floorNearHint ? interiorAt(Vec3{s.target.x, s.target.y, s.hint + 1.0f}).id : 0;
                for (const InteriorInfo& ii : s.stack.interiors) {
                    const bool atHint = hintInterior && hintInterior == ii.id;
                    if (!ii.ready && (s.layer == "inside" || atHint)) { s.interior = ii.id; break; }
                    if (s.layer == "inside" && !s.interior) s.interior = ii.id;
                }
                s.findMs = now - s.startMs;
                for (const InteriorInfo& ii : s.stack.interiors) s.interiorReadyAtStart = s.interiorReadyAtStart && ii.ready;
                if (s.interior && !s.interiorWaited) {
                    interiorPin(s.interior);
                    s.phase = TpState::Interior;
                    s.interiorStartMs = now;
                    return false;
                }
                s.phase = TpState::Hold;  // picked below, once
                s.holdStartMs = -1;
                return false;
            }
            if (now - s.startMs >= s.timeoutMs) {
                Json v = Json::object().set("rolledBack", true).set("pos", v3(s.origin)).set("outcome", "no-ground").set("surfaces", layersSummary(s.stack));
                return conclude(s, self, "timed_out", std::move(v), Json::object().set("method", "layered-landing"),
                                "no surface streamed in over [" + std::to_string(int(s.target.x)) + ", " + std::to_string(int(s.target.y)) + "] within " +
                                    std::to_string(int(s.timeoutMs)) + " ms (off the map, or the world there did not load); back where it started",
                                true);
            }
            if (now - s.stepStartMs >= kStepMs && !(s.haveHint && now - s.startMs < 1500.0)) {
                s.stepIdx = (s.stepIdx + 1) % 7;
                s.stepStartMs = now;
            }
            return false;
        }

        if (s.phase == TpState::Interior) {
            requestCollisionAt(Vec3{s.target.x, s.target.y, s.haveHint ? s.hint : s.target.z});
            s.interiorReady = interiorById(s.interior).ready;
            if (!s.interiorReady && now - s.interiorStartMs < s.interiorMaxMs) return false;
            s.interiorWaited = true;
            s.interiorMs += now - s.interiorStartMs;
            if (!s.interiorReady) s.warnings.push_back("interior " + std::to_string(s.interior) + " did not finish loading in " + std::to_string(int(s.interiorMaxMs)) + " ms; landing on what had loaded");
            if (s.exact) {
                s.phase = TpState::Hold;
                s.holdStartMs = now;
                return false;
            }
            SurfaceStack fresh;
            surfaceStack(s.target.x, s.target.y, std::max(800.0f, s.haveHint ? s.hint + 100.0f : 0.0f), -200.0f, s.haveHint ? s.hint : NAN, fresh);
            if (fresh.probed) s.stack = std::move(fresh);
            s.phase = TpState::Hold;
            s.holdStartMs = -1;
            return false;
        }

        if (s.phase == TpState::Hold) {
            if (s.holdStartMs < 0) {  // layered: pick the layer now
                std::string why;
                const bool wantStreet = s.layer == "street" || s.layer == "ground" || (s.layer == "auto" && !s.haveHint);
                if (s.streetWaitMs >= 0) {
                    // Held low, at the lowest floor: 40 m up the world around stayed away for 7.7 s (seen). The points round it that
                    // tell the height of the street are asked for by turns, one a frame.
                    const float low = s.stack.layers.empty() ? 0.0f : s.stack.layers.back().z;
                    tpPlace(s.mover, Vec3{s.target.x, s.target.y, low + s.lift});
                    static const float kAround[] = {15.0f, 35.0f, 70.0f, 120.0f};
                    const float a = float(s.streetAsk % 8) * 0.785398f, r = kAround[(s.streetAsk / 8) % 4];
                    ++s.streetAsk;
                    requestCollisionAt(Vec3{s.target.x + std::cos(a) * r, s.target.y + std::sin(a) * r, low});
                    if (now - s.lastStackMs < 250.0) return false;
                    s.lastStackMs = now;
                    SurfaceStack fresh;
                    surfaceStack(s.target.x, s.target.y, 800.0f, -200.0f, NAN, fresh);
                    if (fresh.probed && !fresh.layers.empty()) s.stack = std::move(fresh);
                }
                standBeside(s.target.x, s.target.y, s.stack);
                if (wantStreet) {
                    estimateStreet(s.target.x, s.target.y, s.stack);
                    // Covered here, and the world around has not loaded: the street's height is unknown and lower floors may
                    // still be missing, so "the lowest layer" can be a floor 27 m above the street (seen in the terminal).
                    bool open = false;
                    for (const SurfaceLayer& l : s.stack.layers) open = open || (l.kind == "ground" && l.standable);
                    // A height read from the few points that had loaded can be wrong too (17 m for a street at 4: seen), and so can
                    // floors be missing: the street counts as known when most points round it are in and a floor lies near it.
                    bool level = false;
                    for (const SurfaceLayer& l : s.stack.layers) level = level || (l.standable && s.stack.haveStreet && std::fabs(l.z - s.stack.streetZ) <= 3.5f);
                    const bool some = s.stack.streetUnloaded > 8, unknown = !open && (some || !level) && (s.stack.streetUnloaded > 0 || s.stack.haveStreet);
                    // All loaded and still no floor at that height: there may be none, so not longer than 3 s for that.
                    const bool wait = unknown && now - s.startMs < s.timeoutMs && !(s.stack.streetUnloaded == 0 && s.streetWaitMs >= 0 && now - s.streetWaitMs >= 3000.0);
                    if (wait) {
                        if (s.streetWaitMs < 0) { s.streetWaitMs = now; s.lastStackMs = now; }
                        requestCollisionAt(Vec3{s.target.x, s.target.y, s.stack.layers.empty() ? 0.0f : s.stack.layers.back().z});
                        return false;
                    }
                    if (s.streetWaitMs >= 0) s.streetMs = now - s.streetWaitMs;
                    if (unknown) s.warnings.push_back(some || !s.stack.haveStreet ? "the world around had not loaded, so the height of the street is not sure: this layer may not be the street" : "no floor here lies at the height of the street around it: this layer is not the street");
                }
                s.chosen = pickLayer(s.stack, s.layer, s.haveHint, s.hint, s.chosenBy, why);
                const bool dry = s.chosen >= 0 && s.stack.layers[size_t(s.chosen)].kind != "water";
                if (s.spotM > 0) {
                    SpotAsk& ask = s.ask;
                    ask = SpotAsk{};
                    ask.radius = s.spotM;
                    ask.off = s.keepOff;
                    ask.ignore = s.mover;
                    ask.under = s.layer == "under";
                    ask.openSky = s.openSky;
                    ask.at = Vec3{s.target.x, s.target.y, 0};
                    if (dry) {
                        const SurfaceLayer& C = s.stack.layers[size_t(s.chosen)];
                        ask.at.z = C.z;
                        ask.covered = C.kind == "interior" || C.kind == "level";
                        ask.flat = C.kind == "interior" || C.kind == "roof";
                        if (s.openSky) ask.covered = ask.flat = false;
                        else if (C.kind == "interior" || s.layer == "inside") ask.interior = C.interior;
                    } else {
                        // Water, or something solid, over the point: the land near it, at the height that was meant.
                        const bool water = s.stack.haveWater && !(s.haveHint && std::fabs(s.hint - s.stack.waterZ) > 6);
                        ask.at.z = water ? s.stack.waterZ + 0.8f : s.haveHint ? s.hint : s.stack.haveStreet ? s.stack.streetZ : s.stack.layers.empty() ? 0.0f : s.stack.layers.back().z;
                    }
                    if (!s.ped) {
                        const uint64_t e2[2] = {s.mover.a, s.mover.b};
                        callFloat(b1794606036::nat::kGetEntityHeading, e2, 2, &ask.headingDeg);
                        ask.lengthM = 5; ask.widthM = 2.2f; ask.heightM = 1.8f;
                        Vec3 lo{}, hi{};
                        if (sizeOf(s.mover, lo, hi) && hi.y - lo.y < 60) { ask.lengthM = hi.y - lo.y; ask.widthM = hi.x - lo.x; ask.heightM = hi.z - lo.z; }
                    }
                    s.search = std::make_shared<SpotSearch>(ask);
                    s.landing = Vec3{ask.at.x, ask.at.y, ask.at.z + s.lift};
                }
                if (s.chosen < 0 && !s.search) {
                    Json v = Json::object().set("outcome", "no-layer").set("layer", s.layer).set("surfaces", layersSummary(s.stack)).set("rolledBack", true).set("pos", v3(s.origin));
                    return conclude(s, self, "failed", std::move(v), Json::object().set("method", "layered-landing"),
                                    "layer \"" + s.layer + "\": " + why + " (" + std::to_string(s.stack.layers.size()) + " layer(s) found; see surfaces)", true);
                }
                if (!dry && s.search) { if (s.chosenBy.empty() || s.chosen >= 0) s.chosenBy = "nothing to stand on over the point itself"; s.chosen = -1; s.holdStartMs = now; return false; }
                const SurfaceLayer& L = s.stack.layers[size_t(s.chosen)];
                const float up = L.kind == "water" && s.ped ? 0.5f : s.lift;
                s.landing = L.beside ? Vec3{L.standX, L.standY, L.z + up} : Vec3{s.target.x, s.target.y, L.z + up};
                if (L.beside) {
                    char nb[120];
                    snprintf(nb, sizeof nb, "; blocked right over the point, so %.1f m to the side on the same floor", L.besideM);
                    s.chosenBy += nb;
                }
                s.holdStartMs = now;
                if (L.interior && !s.interiorWaited && !L.interiorReady) {
                    s.interior = L.interior;
                    interiorPin(L.interior);
                    s.phase = TpState::Interior;
                    s.interiorStartMs = now;
                    return false;
                }
            }
            if (s.exact && s.interior && !s.interiorWaited) {
                tpPlace(s.mover, s.landing);
                s.phase = TpState::Interior;
                s.interiorStartMs = now;
                return false;
            }
            tpPlace(s.mover, s.landing);  // the game can nudge a frozen ped; it stays exactly here
            requestCollisionAt(s.landing);
            if (s.search && !s.haveSpot) {
                if (!s.search->step(s.ped ? 6 : 4)) return false;
                const std::vector<Spot> found = s.search->best();
                if (found.empty() && !s.loosened && s.layer != "inside" && s.layer != "under" && !s.ask.interior) {
                    // Nothing at that height (a chimney's top, a cliff's edge): the open sky's floors near it, whatever their height.
                    s.loosened = true;
                    s.ask.upM = s.layer == "roof" || s.layer == "top" ? 25.0f : 80.0f;
                    s.ask.downM = 60;
                    s.ask.covered = s.ask.flat = false;
                    if (s.layer == "roof" || s.layer == "top") {
                        if (!s.stack.haveStreet) estimateStreet(s.target.x, s.target.y, s.stack);
                        if (s.stack.haveStreet) s.ask.lowest = s.stack.streetZ + 2.5f;
                    }
                    s.search = std::make_shared<SpotSearch>(s.ask);
                    return false;
                }
                if (found.empty()) {
                    Json v = Json::object().set("outcome", "no-spot").set("layer", s.layer).set("surfaces", layersSummary(s.stack)).set("rolledBack", true).set("pos", v3(s.origin));
                    return conclude(s, self, "failed", std::move(v), Json::object().set("method", "layered-landing"), s.search->why(), true);
                }
                s.haveSpot = true;
                s.spot = found.front();
                s.landing = Vec3{s.spot.floor.x, s.spot.floor.y, s.spot.floor.z + s.lift};
                if (!s.ped) {
                    const uint64_t h[3] = {s.mover.a, s.mover.b, fCell(s.spot.headingDeg)};
                    callVoid(b1794606036::nat::kSetEntityHeading, h, 3);
                }
                tpPlace(s.mover, s.landing);
                s.holdStartMs = now;
                s.probeSinceMs = -1;
            }
            const bool loaded = collisionLoadedAround(s.mover, &s.collisionKnown);
            s.collisionSaid = s.collisionSaid || loaded;
            if (s.peek) {
                // A visit: the game's "loaded around the entity" is true high above a point before anything under it
                // has streamed in (seen in the game), so the layers under the point are read every 150 ms until they
                // have stayed the same, and not empty, for 600 ms with collision loaded at their top.
                requestCollisionAt(Vec3{s.landing.x, s.landing.y, s.lastCount > 0 ? s.stack.layers.front().z : 0.0f});
                if (now - s.lastStackMs >= 150.0) {
                    s.lastStackMs = now;
                    SurfaceStack fresh;
                    surfaceStack(s.landing.x, s.landing.y, std::max(800.0f, s.landing.z + 100.0f), -200.0f, s.haveHint ? s.hint : NAN, fresh);
                    const int count = int(fresh.layers.size());
                    if (count != s.lastCount) { s.lastCount = count; s.stableSinceMs = now; }
                    s.stack = std::move(fresh);
                }
                bool topKnown = false;
                const bool topLoaded = s.lastCount > 0 && collisionLoadedAt(Vec3{s.landing.x, s.landing.y, s.stack.layers.front().z}, &topKnown);
                const bool steady = s.lastCount > 0 && now - s.stableSinceMs >= 600.0 && (topLoaded || !topKnown);
                if (!steady && now - s.holdStartMs < s.holdMaxMs) return false;
            }
            if (s.air) {
                // In the air on purpose: held only until the world around has loaded, then let go. No floor is
                // looked for, no fall is watched for and nothing is rolled back.
                if (!s.peek && !(now - s.holdStartMs >= 150.0 && loaded) && now - s.holdStartMs < s.holdMaxMs) return false;
                if (s.peek) {
                    // Read the layers while still held there, then go home (the rollback holds it at home until that
                    // has loaded, and puts the camera back).
                    SurfaceStack here = s.stack;
                    standBeside(s.landing.x, s.landing.y, here);
                    estimateStreet(s.landing.x, s.landing.y, here);
                    Json v = stackJson(here);
                    v.set("visited", Json::object().set("at", v3(s.landing)).set("heldMs", std::floor(now - s.holdStartMs)).set("collisionLoaded", loaded).set("settled", s.lastCount > 0 && now - s.stableSinceMs >= 600.0).set("from", v3(s.origin)));
                    {
                        std::string chosenBy, why;
                        const int i = pickLayer(here, "street", false, 0, chosenBy, why);
                        v.set("streetLayer", i >= 0 ? Json(double(i)) : Json()).set("streetChosenBy", i >= 0 ? Json(chosenBy) : Json(why));
                    }
                    const bool settledStack = s.lastCount > 0 && now - s.stableSinceMs >= 600.0;
                    if (!settledStack) s.warnings.push_back("the layers there had not settled within " + std::to_string(int(s.holdMaxMs)) + " ms of the visit (holdMs): some may be missing");
                    for (const std::string& w : here.warnings) s.warnings.push_back(w);
                    const bool complete = settledStack && !here.capped;
                    return conclude(s, self, complete ? "verified" : "partial", std::move(v),
                                    Json::object().set("method", "visit: held at the point until loaded, stacked line probes, back home"),
                                    "", true);
                }
                const Vec3 p = tpPos(s.mover);
                tpFreeze(s.mover, false);
                if (s.player) s.camera = tpResetCamera();
                RayHit below;
                const bool haveBelow = raycast(Vec3{s.landing.x, s.landing.y, s.landing.z - 0.2f}, Vec3{s.landing.x, s.landing.y, s.landing.z - 3000.0f}, kProbeSurfaces, Ent{}, below, nullptr) && below.hit;
                float water = 0;
                const float lowestZ = haveBelow ? below.pos.z : s.landing.z - 3000.0f;
                const bool overWater = (haveBelow || s.landing.z < 400.0f) && waterOver(s.landing.x, s.landing.y, lowestZ, water) && water < s.landing.z;
                const float surfaceZ = overWater ? water : lowestZ;
                const float above = (haveBelow || overWater) ? s.landing.z - s.lift - surfaceZ : -1.0f;
                const bool inAir = above < 0 || above > 1.5f;
                const float off = dist3(p, s.landing);
                Json v = Json::object().set("pos", v3(p)).set("exact", true).set("air", true).set("placedAt", v3(s.landing))
                             .set("outcome", inAir ? "placed in the air" : "placed")
                             .set("aboveSurfaceM", above < 0 ? Json() : Json(std::round(double(above) * 10.0) / 10.0))
                             .set("surfaceBelow", (haveBelow || overWater) ? Json::object().set("z", std::round(double(surfaceZ) * 100.0) / 100.0).set("water", overWater) : Json())
                             .set("collision", loaded ? "loaded" : "unconfirmed")
                             .set("watch", Json())
                             .set("rolledBack", false);
                if (s.player) v.set("camera", s.camera);
                if (s.interior) v.set("interior", interiorJson(interiorById(s.interior)));
                v.set("timings", Json::object().set("tookMs", std::floor(now - s.startMs)).set("holdMs", std::floor(now - s.holdStartMs)));
                if (!loaded) s.warnings.push_back("the world around was not confirmed loaded within " + std::to_string(int(s.holdMaxMs)) + " ms; released anyway");
                if (above < 0) s.warnings.push_back("no surface was found under the point (none within 3000 m, or its collision has not loaded)");
                char note[200];
                if (inAir && above >= 0) snprintf(note, sizeof note, "placed in the air on purpose, %.1f m above the %s under it; it falls from here (not watched, not rolled back)", above, overWater ? "water" : "surface");
                else if (inAir) snprintf(note, sizeof note, "placed in the air on purpose; no surface found under it; it falls from here (not watched, not rolled back)");
                else snprintf(note, sizeof note, "placed at the point; it stands %.1f m above the surface under it", above);
                s.warnings.push_back(note);
                const bool readBack = off < 0.5f;
                return finishOperation(self, envelope(readBack ? "verified" : "partial", "engine.world", self.target, std::move(v),
                                                      Json::object().set("method", "exact-air-hold-release").set("readbackOffM", std::round(double(off) * 100.0) / 100.0),
                                                      s.warnings, readBack ? "" : "the position read back was not the point asked for"));
            }
            if (s.exact || s.chosen < 0 || s.stack.layers[size_t(s.chosen)].kind != "water") {
                float fz = 0;
                if (floorUnder(s.landing, s.lift, &fz)) { if (s.probeSinceMs < 0) s.probeSinceMs = now; }
                else s.probeSinceMs = -1;
            } else if (s.probeSinceMs < 0) {
                s.probeSinceMs = now;  // water has no floor to probe for
            }
            s.probeSaid = s.probeSaid || (s.probeSinceMs >= 0 && now - s.probeSinceMs >= 300.0);
            if (!loaded || s.interior) s.quick = false;
            const bool held = now - s.holdStartMs >= (s.quick ? 30.0 : 150.0);
            // In or over an interior, or after a wait for the world: both the game's word and a probe of the floor.
            const bool riskyHold = s.interior != 0 || s.findMs > 500.0 || s.interiorMs > 0.0 || !s.interiorReadyAtStart ||
                                   (s.chosen >= 0 && s.stack.layers[size_t(s.chosen)].kind == "interior");
            const bool ready = riskyHold ? (s.probeSaid && (loaded || !s.collisionKnown)) : (loaded || s.probeSaid);
            if (!(held && ready) && now - s.holdStartMs < s.holdMaxMs) return false;
            if (!loaded && !s.probeSaid)
                s.warnings.push_back("neither the game (HAS_COLLISION_LOADED_AROUND_ENTITY) nor a probe confirmed a floor within " + std::to_string(int(s.holdMaxMs)) + " ms; released anyway and watched");
            tpPlace(s.mover, s.landing);
            tpFreeze(s.mover, false);
            if (s.player) s.camera = tpResetCamera();
            s.phase = TpState::Watch;
            s.releasedMs = now;
            s.stroll = Stroll{};
            s.waySinceMs = -1;
            if (s.wantWay && s.ped) s.way.start(s.mover, Vec3{s.landing.x, s.landing.y, s.landing.z - s.lift});
            else s.wayDone = true;
            s.holdMs = now - (s.holdStartMs >= 0 ? s.holdStartMs : now);
            s.minZ = s.lastZ = s.landing.z;
            s.lowPos = s.landing;
            {
                const bool inInterior = s.interior != 0 || (s.chosen >= 0 && s.stack.layers[size_t(s.chosen)].kind == "interior");
                s.risky = inInterior || s.findMs > 500.0 || s.interiorMs > 0.0 || !s.interiorReadyAtStart;
            }
            return false;
        }

        if (s.phase == TpState::Watch) {
            const Vec3 p = tpPos(s.mover);
            if (p.z < s.minZ && dist2(p, s.landing) < 30.0f) { s.minZ = p.z; s.lowPos = p; }
            const bool sunk = p.z < s.landing.z - 60.0f;  // through the world: no need to watch it any longer
            // Standing: barely moving up or down, with a floor just under it. Standing for 250 ms (and 300 ms since
            // the release) ends the watch early; a fall is watched until it ends or the watch runs out.
            const bool stillZ = std::fabs(p.z - s.lastZ) < 0.03f;
            s.lastZ = p.z;
            float fz = 0;
            const bool onFloor = stillZ && floorUnder(p, s.lift, &fz) && p.z - fz < s.lift + 0.6f;
            if (onFloor) { if (s.settledSinceMs < 0 || dist2(p, s.settledAt) > 0.05f) { s.settledSinceMs = now; s.settledAt = p; } }
            else s.settledSinceMs = -1;
            // A landing in an interior, or one that waited for the world, stands for 1 s (1.5 s after the release): a
            // floor that is not there to stay shows in that time. Elsewhere 250 ms (300 ms).
            // Outdoors, where the game itself says its collision is there, half of that will do.
            const bool indoors = s.interior != 0 || (s.chosen >= 0 && s.stack.layers[size_t(s.chosen)].kind == "interior");
            const bool half = s.risky && !indoors && s.collisionSaid;
            const bool quick = s.quick && !s.risky;
            // Where it may slide (steep, at an edge) a second more.
            const double more = s.ped && s.haveSpot && s.spot.unsure ? 1000.0 : 0.0;
            const double needStand = more + (half ? 500.0 : s.risky ? 1000.0 : quick ? 100.0 : 250.0), needSince = half ? 750.0 : s.risky ? 1500.0 : quick ? 130.0 : 300.0;
            const bool settled = s.settledSinceMs >= 0 && now - s.settledSinceMs >= needStand && now - s.releasedMs >= needSince;
            const bool fellSoFar = s.landing.z - s.minZ > kFellM;
            const bool settledAfterFall = fellSoFar && s.settledSinceMs >= 0 && now - s.settledSinceMs >= 300.0;
            s.wayDone = s.wayDone || s.way.step(now);
            if (now - s.releasedMs < s.watchMs + more && !sunk && !(settled && !fellSoFar) && !settledAfterFall) return false;
            // The way out is looked for while the fall is watched for; only what is left of it is waited for.
            if (s.wantWay && s.ped && !fellSoFar) {
                // The navigation has a moment more; meanwhile the ground is felt out, and that will do where it knows none.
                if (s.waySinceMs < 0) { s.waySinceMs = now; if (!s.way.found) s.stroll.start(Vec3{p.x, p.y, p.z - s.lift}, s.mover, 0); }
                const bool felt = !s.stroll.begun || strollOn(s.stroll);
                if (!s.way.found && (!felt || (!s.wayDone && now - s.waySinceMs < (s.stroll.found ? 400.0 : 2000.0)))) return false;
            }
            s.way.stop();
            const float drop = s.landing.z - s.minZ;
            const float off = dist2(p, s.landing);
            const bool fell = drop > kFellM;
            const bool moved = off > (s.exact ? 5.0f : 8.0f);
            // Verified means standing on the surface now: its feet at that height and a probe from them meeting it. A
            // ped put inside a slab sinks into it (seen in the game: 0.7 m into a terminal floor, then a storey down).
            bool standing = true;
            float underZ = NAN;
            std::string standWhy;
            if (s.ped && !fell && !moved) {
                float fz2 = 0;
                const bool hasFloor = floorUnder(p, s.lift, &fz2);
                if (hasFloor) underZ = fz2;
                const float expect = s.haveSpot ? s.spot.floor.z : (!s.exact && s.chosen >= 0) ? s.stack.layers[size_t(s.chosen)].z : (hasFloor ? fz2 : p.z - s.lift);
                const bool water = !s.exact && s.chosen >= 0 && s.stack.layers[size_t(s.chosen)].kind == "water";
                if (!water) {
                    char sb[200];
                    if (!hasFloor) {
                        standing = false;
                        snprintf(sb, sizeof sb, "no floor answers a probe under its feet at [%.1f, %.1f, %.1f]", p.x, p.y, p.z);
                        standWhy = sb;
                    } else if (!s.exact && p.z - s.lift < expect - 0.35f) {  // exact: the point is the caller's
                        standing = false;
                        snprintf(sb, sizeof sb, "it sank %.1f m into the surface at %.1f (its feet at %.1f): it is inside the floor, not on it", expect - (p.z - s.lift), expect, p.z - s.lift);
                        standWhy = sb;
                    } else if (!s.exact && fz2 - expect > 0.35f && fz2 - expect <= 1.0f) {
                        // A step, a kerb or a low plinth on the surface chosen: it stands where it was asked.
                        snprintf(sb, sizeof sb, "it stands %.1f m above the surface chosen, on something low there", fz2 - expect);
                        s.warnings.push_back(sb);
                    } else if (!s.exact && std::fabs(fz2 - expect) > 0.35f) {
                        standing = false;
                        snprintf(sb, sizeof sb, "it stands on something at %.1f, not on the surface chosen at %.1f", fz2, expect);
                        standWhy = sb;
                    }
                }
            }
            const bool slid = standing && s.ped && s.haveSpot && !fell && !moved && (off > 0.6f || (off > 0.25f && !settled));  // an escalator, a slope
            if (slid) {
                standing = false;
                char sb[80];
                snprintf(sb, sizeof sb, "it slid %.1f m from where it was put", off);
                standWhy = sb;
                s.keepOff.push_back({s.spot.floor, 4.0f});
            }
            float depth = 0;
            if (standing && s.ped && s.haveSpot && s.again < 2 && !fell && !moved && waterOver(p.x, p.y, p.z - s.lift - 0.3f, depth)) {
                // The water of a place can come later than its floor.
                standing = false;
                standWhy = "it stands in water";
            }
            if ((fell || moved || !standing) && s.spotM > 0 && s.again < 2) {
                // The floor that was chosen went away under it, or another came in over it, as the rest of the place loaded.
                // It has loaded now: held there, and begun anew.
                ++s.again;
                s.beforeMs += now - s.startMs;
                if (s.again == 2) s.keepOff.push_back({s.spot.floor, 1.0f});
                tpFreeze(s.mover, true);
                tpPlace(s.mover, Vec3{s.target.x, s.target.y, s.landing.z + 1.5f});
                s.startMs = s.stepStartMs = now;
                s.phase = TpState::Find;
                s.lastStackMs = s.stableSinceMs = -1e9;
                s.lastCount = s.chosen = -1;
                s.holdStartMs = s.probeSinceMs = s.settledSinceMs = s.streetWaitMs = -1;
                s.quick = false;
                s.haveSpot = s.loosened = s.wayDone = s.collisionSaid = s.probeSaid = s.interiorWaited = false;
                s.search.reset();
                return false;
            }
            Json v = Json::object().set("pos", v3(p)).set("exact", s.exact).set("placedAt", v3(s.landing));
            if (!s.exact && s.chosen >= 0) {
                const SurfaceLayer& L = s.stack.layers[size_t(s.chosen)];
                v.set("surface", layerJson(L)).set("chosenBy", s.chosenBy).set("layer", s.layer).set("groundZ", std::round(double(L.z) * 100.0) / 100.0);
                if (L.kind == "water") v.set("water", true);
            }
            if (s.haveSpot) {
                v.set("spot", spotJson(s.spot).set("insteadBecause", s.spot.offM > 0.3f && !s.search->atPoint.empty() ? Json(s.search->atPoint) : Json()));
                if (s.chosen < 0) v.set("chosenBy", s.chosenBy).set("layer", s.layer);
            }
            if (s.wantWay && s.ped) v.set("way", s.way.found ? Json::object().set("to", s.way.to).set("lengthM", std::round(double(s.way.lengthM) * 10.0) / 10.0).set("pos", v3(s.way.end)) : s.stroll.json()).set("wayAsked", s.stroll.begun || (s.way.asked && !s.way.refused));
            if (s.haveHint) v.set("hint", std::round(double(s.hint) * 100.0) / 100.0);
            if (s.exact) {
                SurfaceStack here;
                surfaceStack(s.landing.x, s.landing.y, std::max(800.0f, s.landing.z + 100.0f), -200.0f, s.landing.z, here);
                if (here.probed) s.stack = std::move(here);
            }
            v.set("surfaces", layersSummary(s.stack));
            if (s.interior) v.set("interior", interiorJson(interiorById(s.interior)));
            v.set("watch", Json::object().set("ms", std::floor(now - s.releasedMs)).set("droppedM", std::round(double(drop) * 100.0) / 100.0).set("offM", std::round(double(off) * 100.0) / 100.0));
            const std::string collision = s.collisionSaid ? "loaded" : s.probeSaid ? "probe" : "unconfirmed";
            v.set("collision", collision);
            if (s.player && !s.camera.empty()) v.set("camera", s.camera);
            Json ver = Json::object()
                           .set("method", s.exact ? "exact-hold-release-watch" : "layered-landing")
                           .set("collision", collision)
                           .set("watchedMs", std::floor(now - s.releasedMs))
                           .set("tookMs", std::floor(now - s.startMs));
            v.set("timings", Json::object()
                                 .set("tookMs", std::floor(now - s.startMs + s.beforeMs)).set("begunAnew", s.again)
                                 .set("findMs", std::floor(s.findMs))
                                 .set("interiorMs", std::floor(s.interiorMs))
                                 .set("streetMs", std::floor(s.streetMs))
                                 .set("holdMs", std::floor(s.holdMs))
                                 .set("watchMs", std::floor(now - s.releasedMs)));
            if (s.stack.haveStreet) v.set("streetZ", std::round(double(s.stack.streetZ) * 100.0) / 100.0);
            if (std::isfinite(underZ)) v.set("floorUnderFeetZ", std::round(double(underZ) * 100.0) / 100.0);
            v.set("watchedLonger", s.risky);
            if (!fell && !moved && !standing) {
                v.set("outcome", "not standing").set("landedPos", v3(p)).set("rolledBack", s.rollback).set("origin", v3(s.origin));
                return conclude(s, self, "failed", std::move(v), std::move(ver), standWhy + (s.rollback ? "; taken back to where it started" : ""), true);
            }
            if (fell || moved) {
                v.set("outcome", fell ? "fell" : "moved").set("landedPos", v3(p)).set("fellTo", v3(s.lowPos)).set("rolledBack", s.rollback).set("origin", v3(s.origin));
                char buf[360];
                if (fell && dist2(p, s.lowPos) > 20.0f)
                    snprintf(buf, sizeof buf, "fell %.1f m under where it was put within %d ms (no floor there, or its collision had not loaded): lowest seen at [%.1f, %.1f, %.1f], then the game itself put it at [%.1f, %.1f, %.1f]",
                             drop, int(now - s.releasedMs), s.lowPos.x, s.lowPos.y, s.lowPos.z, p.x, p.y, p.z);
                else if (fell)
                    snprintf(buf, sizeof buf, "fell %.1f m under where it was put within %d ms (no floor there, or its collision had not loaded) and ended at [%.1f, %.1f, %.1f]",
                             drop, int(now - s.releasedMs), s.lowPos.x, s.lowPos.y, s.lowPos.z);
                else
                    snprintf(buf, sizeof buf, "the game moved it %.1f m away from where it was put (ended at [%.1f, %.1f, %.1f])", off, p.x, p.y, p.z);
                return conclude(s, self, "failed", std::move(v), std::move(ver),
                                std::string(buf) + (s.rollback ? "; taken back to where it started" : "") +
                                    (fell && s.exact ? ". If the air was intended (a drop, a skydive, a fixed test point), pass air: true: placed exactly, not watched, not rolled back" : ""),
                                true);
            }
            v.set("outcome", "landed");
            if (s.room.now >= 0) {
                v.set("drawnRoom", Json::object().set("start", s.room.start).set("left", s.room.now).set("lowest", s.room.low));
                if (s.room.now < 2 * kDrawnRoomLow)
                    s.warnings.push_back("only " + std::to_string(s.room.now) + " of 25000 places are left in the game's store for what it draws, and the game ends itself when that is full: do not stay here, and make nothing new");
            }
            const bool confirmed = s.collisionSaid || s.probeSaid;
            if (s.quick) {
                lateFall(s.mover, p, 1500.0);
                v.set("watchedOnMs", 1500);
            }
            return conclude(s, self, confirmed ? "verified" : "partial", std::move(v), std::move(ver),
                            confirmed ? "" : "it stood for the whole watch, but the collision there was never confirmed", false);
        }

        // Rollback: held at the origin until the world there is loaded too, then let go.
        tpPlace(s.mover, s.origin);
        requestCollisionAt(s.origin);
        const bool loaded = collisionLoadedAround(s.mover, nullptr);
        if (floorUnder(s.origin, s.lift, nullptr)) { if (s.probeSinceMs < 0) s.probeSinceMs = now; }
        else s.probeSinceMs = -1;
        const bool probe = s.probeSinceMs >= 0 && now - s.probeSinceMs >= 300.0;
        const bool held = now - s.rollbackStartMs >= 150.0;
        if (!(held && (loaded || probe)) && now - s.rollbackStartMs < 3000.0) return false;
        tpFreeze(s.mover, false);
        if (s.peek && s.camSaved) {
            uint64_t c[3] = {0, 0, 0};
            std::memcpy(&c[0], &s.camHeading, 4);
            std::memcpy(&c[1], &s.camPitch, 4);
            s.finalValue.set("camera", callVoid(kNatCamSetRelative, c, 3) ? "restored to its angle before the visit" : "could not be restored (_CAM_SET_GAMEPLAY_RELATIVE_HEADING_AND_PITCH faulted)");
        } else if (s.player) s.finalValue.set("camera", tpResetCamera());
        s.finalValue.set("rolledBack", true).set("rollback", Json::object().set("pos", v3(s.origin)).set("confirmed", loaded || probe).set("ms", std::floor(now - s.rollbackStartMs)));
        if (!(loaded || probe)) s.warnings.push_back("the world at the starting point was not confirmed loaded within 3000 ms of the rollback");
        {
            const Vec3 now3 = tpPos(s.mover);
            char nb[120];
            if (s.peek) {
                s.finalValue.set("back", Json::object().set("pos", v3(now3)).set("offM", std::round(double(dist3(now3, s.origin)) * 100.0) / 100.0));
            } else {
                snprintf(nb, sizeof nb, "; it is now at [%.1f, %.1f, %.1f]", now3.x, now3.y, now3.z);
                s.finalValue.set("pos", v3(now3));
                s.finalReason += nb;
            }
        }
        return finishOperation(self, envelope(s.finalState, "engine.world", self.target, std::move(s.finalValue), std::move(s.finalVerification), s.warnings, s.finalReason));
    };

    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) return envelope("dispatched", "engine.world", ledgerIdOf(mover), Json::object().set("operationId", opId).set("exact", st->exact));
    return Json::object().set("_asyncOpId", opId);
}

Json opWorldScenarios(const Json& req, std::string& err) {
    return opScenarioFind(req, err);
}

Json opWorldPools(const Json& req, std::string& err) {
    return opPoolsWalk(req, err);
}

}  // namespace ks
