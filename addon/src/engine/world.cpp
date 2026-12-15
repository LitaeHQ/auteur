// Auteur - Multi-Source World Discovery, Ground-Aware Streaming Teleport, and Scenario/Pool Queries.
//
// Adapts the upstream collision-streaming teleport landing strategy (teleport.cpp, MIT) into an independent
// engine operation with surface verification, fall-through detection, rollback, and ground-Z caching.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/pools.h"

#include <algorithm>
#include <cmath>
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

float groundLift(const std::string& kind) {
    if (kind == "ped") return 1.0f;
    if (kind == "vehicle") return 0.8f;  // dropped onto its wheels
    return 0.05f;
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

    const float radius = float(std::max(1.0, std::min(5000.0, req.num("radius", 150.0))));
    const int hops = int(std::max(0.0, std::min(3.0, req.num("hops", 1.0))));
    const size_t limit = size_t(std::max(1.0, std::min(512.0, req.num("max", 256.0))));
    const std::string kinds = req.str("kinds", "all");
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
    for (int hop = 0; hop <= hops && !frontier.empty(); ++hop) {
        std::vector<Ent> next;
        for (Ent p : frontier) {
            if (asked >= 48) break;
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

    // Layer 4: Real World Entity Pools (default on in real game; opt-in via pools: true in sim so hop tests stay isolated).
    bool poolsUsed = false;
    Json poolStats;
    const bool wantPools = req.boolean("pools", !simAdapter());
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
        if (d > radius) continue;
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
    Json pArr = Json::array(), vArr = Json::array(), oArr = Json::array();
    for (size_t i = 0; i < std::min(limit, peds.size()); ++i) pArr.push(std::move(peds[i].data));
    for (size_t i = 0; i < std::min(limit, vehicles.size()); ++i) vArr.push(std::move(vehicles[i].data));
    for (size_t i = 0; i < std::min(limit, objects.size()); ++i) oArr.push(std::move(objects[i].data));

    Json meInfo = inspectEntityData(me);
    Json coverage = Json::object()
                        .set("sources", std::move(sources))
                        .set("complete", poolsUsed && !truncated)
                        .set("truncated", truncated)
                        .set("unavailable", std::move(unavailable));
    if (poolsUsed && !poolStats.isNull()) coverage.set("poolStats", std::move(poolStats));
    return envelope("verified", "engine.world", "world",
                    Json::object()
                        .set("me", std::move(meInfo))
                        .set("peds", std::move(pArr))
                        .set("vehicles", std::move(vArr))
                        .set("objects", std::move(oArr))
                        .set("coverage", std::move(coverage)),
                    Json::object().set("method", "multi-source-discovery"));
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

// Ground-aware collision-streaming teleport (async resumable operation with automatic rollback on failure!).
Json opWorldTeleport(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Vec3 target{};
    if (!parseReqVec3(req, "pos", target, err)) return {};
    const bool hasZ = req.get("pos") && req.get("pos")->a.size() == 3;
    const bool exact = req.boolean("exact", false);
    const double timeoutMs = std::max(500.0, std::min(15000.0, req.num("timeoutMs", 8000.0)));

    Ent mover{};
    if (req.has("entity")) {
        if (!parseReqEnt(req, "entity", mover, err)) return {};
    } else {
        Ent me{};
        if (!callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) || !me.valid()) {
            err = "world.teleport: player ped unavailable";
            return {};
        }
        uint64_t a3[3] = {me.a, me.b, 0};
        Ent veh{};
        if (callEnt(b1794606036::nat::kGetVehiclePedIsUsing, a3, 3, &veh) && veh.valid()) mover = veh;
        else mover = me;
    }
    if (!entityExists(mover)) return envelope("failed", "engine.world", ledgerIdOf(mover), {}, {}, {}, "entity does not exist");

    // Save origin for rollback!
    Vec3 origin{};
    uint64_t a3[3] = {mover.a, mover.b, 0};
    callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &origin);

    auto placeMover = [](Ent e, Vec3 p) {
        uint64_t c0 = 0, c1 = 0;
        packVec3(p, c0, c1);
        uint64_t args[8] = {e.a, e.b, c0, c1, 0, 0, 0, fCell(-1.0f)};
        callVoid(b1794606036::nat::kSetEntityCoordsNoOffset, args, 8);
    };
    auto freezeMover = [](Ent e, bool on) {
        uint64_t f[3] = {e.a, e.b, on ? 1ull : 0ull};
        callVoid(b1794606036::nat::kFreezeEntityPosition, f, 3);
        if (!on) {
            uint64_t z0 = 0, z1 = 0;
            packVec3(Vec3{0, 0, 0}, z0, z1);
            uint64_t v[4] = {e.a, e.b, z0, z1};
            callVoid(b1794606036::nat::kSetEntityVelocity, v, 4);
        }
    };

    // Exact teleport: freeze, place, ask for collision, let it settle, release, read back. A mover that ends up far
    // from the target or under it (it fell through a floor that had not streamed in) goes back to where it was.
    if (exact && hasZ) {
        auto requestCollision = [](Vec3 at) {
            if (!hasNative(b1794606036::nat::kRequestCollisionAtCoord)) return;
            uint64_t c0 = 0, c1 = 0;
            packVec3(at, c0, c1);
            uint64_t ca[2] = {c0, c1};
            callVoid(b1794606036::nat::kRequestCollisionAtCoord, ca, 2);
        };
        auto readPos = [](Ent e) {
            Vec3 p{};
            uint64_t pa[3] = {e.a, e.b, 0};
            callVec3(b1794606036::nat::kGetEntityCoords, pa, 3, &p);
            return p;
        };
        // The verdict on where the mover is once released. Rolls it back when the game did not keep it there.
        auto settle = [placeMover, freezeMover](Ent e, Vec3 want, Vec3 from, Vec3 finalPos, double settledMs) -> Json {
            const float err3 = dist3(finalPos, want);
            const float drop = want.z - finalPos.z;
            Json verification = Json::object()
                                    .set("method", "exact-placement-readback")
                                    .set("errorM", err3)
                                    .set("dropM", drop)
                                    .set("settledMs", settledMs);
            if (err3 <= 25.0f && finalPos.z >= want.z - 2.5f) {
                return envelope("verified", "engine.world", ledgerIdOf(e),
                                Json::object().set("pos", Json::array().push(finalPos.x).push(finalPos.y).push(finalPos.z)).set("exact", true),
                                std::move(verification));
            }
            freezeMover(e, true);
            placeMover(e, from);
            freezeMover(e, false);
            const bool fell = finalPos.z < want.z - 2.5f;
            verification.set("method", "exact-teleport-rollback");
            return envelope("failed", "engine.world", ledgerIdOf(e),
                            Json::object()
                                .set("rolledBack", true)
                                .set("exact", true)
                                .set("origin", Json::array().push(from.x).push(from.y).push(from.z))
                                .set("observedPos", Json::array().push(finalPos.x).push(finalPos.y).push(finalPos.z)),
                            std::move(verification), {},
                            fell ? "exact teleport fell " + std::to_string(int(drop)) + " m under the target (no floor there, or its collision had not streamed in); rolled back"
                                 : "exact teleport rejected by game (landed " + std::to_string(int(err3)) + " m away); rolled back");
        };

        freezeMover(mover, true);
        placeMover(mover, target);
        requestCollision(target);

        // The simulator has no streaming to wait for: release and read back in the same call.
        if (simAdapter()) {
            freezeMover(mover, false);
            return settle(mover, target, origin, readPos(mover), 0.0);
        }

        struct ExactState {
            Ent mover;
            Vec3 origin;
            Vec3 target;
            double startMs = 0;
            double releasedAtMs = 0;
            bool released = false;
        };
        auto st = std::make_shared<ExactState>();
        st->mover = mover;
        st->origin = origin;
        st->target = target;
        st->startMs = nowMs();

        AsyncOp aop;
        aop.op = "world.teleport";
        aop.provider = "engine.world";
        aop.target = ledgerIdOf(mover);
        aop.connId = connId;
        aop.connGen = connGen;
        aop.cleanup = [st, placeMover, freezeMover](AsyncOp&) {
            if (!entityExists(st->mover)) return;
            freezeMover(st->mover, true);
            placeMover(st->mover, st->origin);
            freezeMover(st->mover, false);
        };
        aop.step = [st, placeMover, freezeMover, requestCollision, readPos, settle](AsyncOp& self, double) -> bool {
            constexpr double kFrozenHoldMs = 150.0;  // collision around the target streams in while the mover is held
            constexpr double kReleasedMs = 250.0;    // long enough for a mover with no floor under it to be seen falling
            const double now = nowMs();
            if (!entityExists(st->mover)) {
                self.state = "failed";
                self.error = "entity disappeared during teleport";
                self.result = envelope("failed", "engine.world", self.target, {}, {}, {}, self.error);
                return true;
            }
            requestCollision(st->target);
            if (!st->released) {
                if (now - st->startMs < kFrozenHoldMs) return false;
                placeMover(st->mover, st->target);
                freezeMover(st->mover, false);
                st->released = true;
                st->releasedAtMs = now;
                return false;
            }
            if (now - st->releasedAtMs < kReleasedMs) return false;
            return finishOperation(self, settle(st->mover, st->target, st->origin, readPos(st->mover), std::floor(now - st->startMs)));
        };
        const std::string opId = operationStart(std::move(aop));
        if (req.boolean("async", false)) {
            return envelope("dispatched", "engine.world", ledgerIdOf(mover),
                            Json::object().set("operationId", opId).set("exact", true));
        }
        return Json::object().set("_asyncOpId", opId);
    }

    // Ground-aware stepped streaming teleport (resumable async op across frames).
    struct TpState {
        Ent mover;
        Vec3 origin;
        Vec3 target;
        double startMs = 0;
        double timeoutMs = 8000;
        int phase = 0;  // 0 probing, 1 settling, 2 released-verify
        int stepIdx = 0;
        double stepStartMs = 0;
        float foundZ = 0;
        bool water = false;
        double stableSinceMs = 0;
        double releasedAtMs = 0;
        float lift = 1.0f;
    };
    auto st = std::make_shared<TpState>();
    st->mover = mover;
    st->origin = origin;
    st->target = target;
    st->startMs = nowMs();
    st->timeoutMs = timeoutMs;
    st->stepStartMs = st->startMs;
    st->lift = (entityKind(mover) == "ped") ? 1.0f : 1.3f;

    freezeMover(mover, true);
    static constexpr float kHoldHeights[] = {40.0f, 140.0f, 8.0f, 280.0f, 450.0f, 650.0f, 850.0f};
    static constexpr double kHoldMs[] = {350.0, 350.0, 350.0, 400.0, 400.0, 400.0, 400.0};
    placeMover(mover, Vec3{target.x, target.y, kHoldHeights[0]});

    AsyncOp aop;
    aop.op = "world.teleport";
    aop.provider = "engine.world";
    aop.target = ledgerIdOf(mover);
    aop.connId = connId;
    aop.connGen = connGen;
    aop.cleanup = [st, placeMover, freezeMover](AsyncOp&) {
        if (entityExists(st->mover)) {
            freezeMover(st->mover, false);
            placeMover(st->mover, st->origin);
        }
    };
    aop.step = [st, placeMover, freezeMover](AsyncOp& self, double) -> bool {
        const double now = nowMs();
        if (!entityExists(st->mover)) {
            self.state = "failed";
            self.error = "entity disappeared during teleport";
            self.result = envelope("failed", "engine.world", self.target, {}, {}, {}, self.error);
            return true;
        }
        if (hasNative(b1794606036::nat::kRequestCollisionAtCoord)) {
            uint64_t c0 = 0, c1 = 0;
            packVec3(Vec3{st->target.x, st->target.y, st->phase == 0 ? kHoldHeights[st->stepIdx % 7] : st->foundZ}, c0, c1);
            uint64_t ca[2] = {c0, c1};
            callVoid(b1794606036::nat::kRequestCollisionAtCoord, ca, 2);
        }

        if (st->phase == 0) {
            float gz = 0;
            bool water = false;
            if (probeGroundZ(st->target.x, st->target.y, &gz, &water)) {
                st->foundZ = gz;
                st->water = water;
                st->phase = 1;
                st->stableSinceMs = now;
                placeMover(st->mover, Vec3{st->target.x, st->target.y, gz + st->lift});
                return false;
            }
            if (now - st->startMs >= st->timeoutMs) {
                // Roll back — never leave player 580m in the air!
                freezeMover(st->mover, false);
                placeMover(st->mover, st->origin);
                self.state = "timed_out";
                self.result = envelope("timed_out", "engine.world", self.target,
                                       Json::object().set("rolledBack", true).set("pos", Json::array().push(st->origin.x).push(st->origin.y).push(st->origin.z)),
                                       Json::object().set("method", "stepped-ground-probe"), {},
                                       "ground collision never streamed in; rolled back to origin");
                return true;
            }
            if (now - st->stepStartMs >= kHoldMs[st->stepIdx % 7]) {
                st->stepIdx = (st->stepIdx + 1) % 7;
                st->stepStartMs = now;
                placeMover(st->mover, Vec3{st->target.x, st->target.y, kHoldHeights[st->stepIdx]});
            }
            return false;
        }
        if (st->phase == 1) {
            float gz = st->foundZ;
            bool water = st->water;
            if (probeGroundZ(st->target.x, st->target.y, &gz, &water)) {
                if (std::fabs(gz - st->foundZ) > 0.5f) {
                    st->foundZ = gz;
                    st->water = water;
                    st->stableSinceMs = now;
                    placeMover(st->mover, Vec3{st->target.x, st->target.y, gz + st->lift});
                }
            }
            const double settleNeeded = simAdapter() ? 25.0 : 200.0;
            if (now - st->stableSinceMs >= settleNeeded) {
                placeMover(st->mover, Vec3{st->target.x, st->target.y, st->foundZ + st->lift});
                freezeMover(st->mover, false);
                st->phase = 2;
                st->releasedAtMs = now;
            }
            return false;
        }
        // Phase 2: post-release stability verification (detect falling or sky-drop!).
        const double verifyWait = simAdapter() ? 25.0 : 250.0;
        if (now - st->releasedAtMs < verifyWait) return false;

        Vec3 finalPos{};
        uint64_t ma3[3] = {st->mover.a, st->mover.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, ma3, 3, &finalPos);
        bool inAir = false;
        uint64_t ma2[2] = {st->mover.a, st->mover.b};
        callBool(b1794606036::nat::kIsEntityInAir, ma2, 2, &inAir);
        const float hErr = dist2(finalPos, st->target);
        const float vErr = std::fabs(finalPos.z - (st->foundZ + st->lift));
        if (hErr > 40.0f || vErr > 35.0f || (inAir && finalPos.z - st->foundZ > 25.0f) || finalPos.z < st->foundZ - 5.0f) {
            // Roll back!
            placeMover(st->mover, st->origin);
            self.state = "failed";
            self.result = envelope("failed", "engine.world", self.target,
                                   Json::object().set("rolledBack", true).set("observedPos", Json::array().push(finalPos.x).push(finalPos.y).push(finalPos.z)).set("expectedZ", st->foundZ + st->lift),
                                   Json::object().set("method", "post-release-stability"), {},
                                   "post-release verification detected falling or implausible height; rolled back to origin");
            return true;
        }
        const auto cell = std::make_pair(int(std::floor(st->target.x / 8.0f)), int(std::floor(st->target.y / 8.0f)));
        g_groundCache[cell] = GroundCacheEntry{st->foundZ, st->water, gameBuild(), now};
        self.state = "verified";
        self.result = envelope("verified", "engine.world", self.target,
                               Json::object()
                                   .set("pos", Json::array().push(finalPos.x).push(finalPos.y).push(finalPos.z))
                                   .set("groundZ", st->foundZ)
                                   .set("water", st->water)
                                   .set("exact", false),
                               Json::object().set("method", "collision-streamed-landing").set("verticalDeltaM", vErr));
        return true;
    };

    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.world", ledgerIdOf(mover),
                        Json::object().set("operationId", opId));
    }
    return Json::object().set("_asyncOpId", opId);
}

Json opWorldScenarios(const Json& req, std::string& err) {
    return opScenarioFind(req, err);
}

Json opWorldPools(const Json& req, std::string& err) {
    return opPoolsWalk(req, err);
}

}  // namespace ks
