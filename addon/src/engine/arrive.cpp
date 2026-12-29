// Auteur - A good place to stand near a point, and whether one can walk away from it (arrive.h).
#include "engine/arrive.h"

#include "engine/builds/b1794606036.h"
#include "engine/drawn.h"
#include "runtime/runtime.h"

#include <chrono>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>

namespace ks {
namespace {

namespace nat = b1794606036::nat;
constexpr uint64_t kNatPointOnRoad = 0x03AC94F6EDA40B54ull;      // IS_POINT_ON_ROAD
constexpr uint64_t kNatClosestNode = 0x34DBCCABDC3002B3ull;      // GET_CLOSEST_VEHICLE_NODE_WITH_HEADING
constexpr uint64_t kNatFiresInRange = 0x0519E1F7069E8439ull;     // GET_NUMBER_OF_FIRES_IN_RANGE
constexpr uint64_t kNatRequestPath = 0x5DBFBFC6CB70DEE3ull;      // NAVMESH_REQUEST_PATH
constexpr uint64_t kNatPathStatus = 0x11DD6E37C5F07D09ull;       // _NAVMESH_REQUESTED_PATH_QUERY_STATUS
constexpr uint64_t kNatPathFound = 0xBEF1499677FF8891ull;        // _NAVMESH_REQUESTED_PATH_WAYPOINTS_FOUND
constexpr uint64_t kNatPathCount = 0xF8FC2DD02B8F8DA1ull;        // _NAVMESH_REQUESTED_PATH_NUM_WAYPOINTS
constexpr uint64_t kNatPathPoint = 0x51A93756BCF07CE6ull;        // _NAVMESH_REQUESTED_PATH_WAYPOINT_BY_INDEX
constexpr uint64_t kNatPathClear = 0x00888BD299E44E1Eull;        // _NAVMESH_CLEAR_REQUESTED_PATH

constexpr float kPi = 3.14159265f;
constexpr float kBody = 0.45f;     // free to every side of a person's middle
double r2(float v) { return std::round(double(v) * 100.0) / 100.0; }
float flat(Vec3 a, Vec3 b) { return std::hypot(a.x - b.x, a.y - b.y); }

// Everything a body bumps into, cars and people too: they are there near the player.
bool meets(Vec3 a, Vec3 b, Ent ignore, float* atM = nullptr) {
    RayHit h;
    if (!raycast(a, b, kProbeAll, ignore, h, nullptr, kProbeSolid) || !h.hit) return false;
    if (atM) *atM = std::hypot(h.pos.x - a.x, h.pos.y - a.y);
    return true;
}
// From both ends: a line that starts inside a solid does not meet it.
bool between(Vec3 a, Vec3 b, Ent ignore) { return meets(a, b, ignore) || meets(b, a, ignore); }

bool onRoad(Vec3 p) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(p, c0, c1);
    const uint64_t a[4] = {c0, c1, 0, 0};
    bool b = false;
    return hasNative(kNatPointOnRoad) && callBool(kNatPointOnRoad, a, 4, &b) && b;
}
bool burns(Vec3 p) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(p, c0, c1);
    const uint64_t a[3] = {c0, c1, fCell(4.0f)};
    int64_t n = 0;
    return hasNative(kNatFiresInRange) && callInt(kNatFiresInRange, a, 3, &n) && int32_t(n) > 0;
}

}  // namespace

// The model's key has 64 bits: callInt keeps 32 of them, and the game then knows no such model.
bool sizeOf(Ent e, Vec3& lo, Vec3& hi) {
    const uint64_t a[2] = {e.a, e.b};
    uint64_t r[16] = {};
    if (rawCall(nat::kGetEntityModel, a, 2, r) != 0 || !r[0]) return false;
    alignas(16) float bufLo[8] = {}, bufHi[8] = {};
    const uint64_t m[3] = {r[0], reinterpret_cast<uint64_t>(bufLo), reinterpret_cast<uint64_t>(bufHi)};
    if (!callVoid(nat::kGetModelDimensions, m, 3)) return false;
    lo = Vec3{bufLo[0], bufLo[1], bufLo[2]};
    hi = Vec3{bufHi[0], bufHi[1], bufHi[2]};
    return std::isfinite(hi.x - lo.x) && std::isfinite(hi.z - lo.z) && hi.y - lo.y > 0.5f;
}

SpotSearch::SpotSearch(SpotAsk ask) : ask_(std::move(ask)) {
    points_.push_back(Vec3{ask_.at.x, ask_.at.y, 0});
    const bool box = ask_.lengthM > 0;
    // Close rings near the point, wide ones far off; each turned against the one before.
    float r = box ? 1.5f : 0.6f;
    for (int ring = 1; r <= ask_.radius + 0.01f; ++ring) {
        const int n = std::max(6, std::min(20, int(2 * kPi * r / (box ? 2.5f : 1.3f))));
        for (int i = 0; i < n; ++i) {
            const float a = (float(i) + (ring % 2) * 0.5f) * 2 * kPi / float(n);
            points_.push_back(Vec3{ask_.at.x + std::cos(a) * r, ask_.at.y + std::sin(a) * r, r});
        }
        r *= r < 3 ? 1.5f : 1.28f;
    }
}

bool SpotSearch::lookBox(Vec3 f, float deg) {
    const float t = deg * kPi / 180, fx = -std::sin(t), fy = std::cos(t), l = ask_.lengthM / 2 + 0.3f, w = ask_.widthM / 2 + 0.3f;
    auto at = [&](float along, float aside, float up) { return Vec3{f.x + fx * along + fy * aside, f.y + fy * along - fx * aside, f.z + up}; };
    // The wheels' ground: four corners and the middles of the long sides, no more tilted than a street.
    float z[6];
    const float off[6][2] = {{l, w}, {l, -w}, {-l, w}, {-l, -w}, {0, w}, {0, -w}};
    for (int i = 0; i < 6; ++i) {
        RayHit h;
        if (!raycast(at(off[i][0], off[i][1], 1.6f), at(off[i][0], off[i][1], -1.4f), kProbeSurfaces, ask_.ignore, h, nullptr) || !h.hit || h.normal.z < 0.8f) { ++uneven; return false; }
        z[i] = h.pos.z;
        float water = 0;
        if (waterOver(h.pos.x, h.pos.y, h.pos.z, water)) { ++wet; return false; }
    }
    // The two diagonals cross at one height where the ground is a plane.
    if (std::fabs((z[0] + z[3]) - (z[1] + z[2])) > 0.6f || std::fabs((z[0] + z[1]) - (z[2] + z[3])) > 0.36f * ask_.lengthM) { ++uneven; return false; }
    const float up[] = {0.6f, 1.2f};
    for (float h : up)
        if (between(at(l, w, h), at(-l, -w, h), ask_.ignore) || between(at(l, -w, h), at(-l, w, h), ask_.ignore) || between(at(l, w, h), at(-l, w, h), ask_.ignore) ||
            between(at(l, -w, h), at(-l, -w, h), ask_.ignore) || between(at(l, w, h), at(l, -w, h), ask_.ignore) || between(at(-l, w, h), at(-l, -w, h), ask_.ignore)) { ++noRoom; return false; }
    if (meets(at(0, 0, 0.6f), at(0, 0, ask_.heightM + 0.4f), ask_.ignore)) { ++noRoom; return false; }
    return true;
}

bool SpotSearch::look(Vec3 p, float off, Spot& out) {
    ++tried;
    for (const KeepOff& k : ask_.off) if (flat(k.at, p) < k.m && std::fabs(k.at.z - ask_.at.z) < 3) return false;
    // Open ground climbs and falls; a floor does not. Under a ceiling the look down must start below it.
    const bool loose = ask_.upM > 0 || ask_.downM > 0;
    const float slope = ask_.flat ? 0.05f : 0.4f, reach = loose ? ask_.downM : std::min(6.0f, 0.5f + slope * off);
    const float up = loose ? ask_.upM : ask_.covered ? 1.5f : 1.5f + reach;
    RayHit d;
    if (!raycast(Vec3{p.x, p.y, ask_.at.z + up}, Vec3{p.x, p.y, ask_.at.z - reach - 0.05f}, kProbeSurfaces, ask_.ignore, d, nullptr) || !d.hit || d.normal.z < 0.7f) { ++noFloor; return false; }
    const Vec3 f = d.pos;
    if (loose ? f.z < ask_.lowest : std::fabs(f.z - ask_.at.z) > reach + 0.05f) { ++noFloor; return false; }
    float water = 0;
    // The probe answers for water over 0.3 m deep: asked from lower, it also tells wet feet, and a floor the waves reach.
    if (waterOver(f.x, f.y, f.z - 0.3f, water)) { ++wet; return false; }
    const bool waves = waterOver(f.x, f.y, f.z - 0.55f, water);
    if (meets(Vec3{f.x, f.y, f.z + 0.3f}, Vec3{f.x, f.y, f.z + 2.0f}, ask_.ignore)) { ++noRoom; return false; }
    if (ask_.interior && interiorAt(Vec3{f.x, f.y, f.z + 1.0f}).id != ask_.interior) { ++otherRoom; return false; }
    float cost = off + (waves ? 20.0f : 0.0f) + (d.normal.z < 0.85f ? 3.0f : 0.0f) + (loose ? 0.5f * std::fabs(f.z - ask_.at.z) : 0.0f);
    out.headingDeg = ask_.headingDeg;
    out.unsure = d.normal.z < 0.94f;
    if (ask_.lengthM > 0) {
        // A car stands along the road it is beside, else as it stood.
        Vec3 node{};
        float deg = ask_.headingDeg;
        const bool road = roadNear(f, node, deg);
        if (!lookBox(f, deg)) {
            deg = ask_.headingDeg;
            if (!road || !lookBox(f, deg)) return false;
        }
        out.headingDeg = deg;
        // It has to get away: far from a road is worse.
        cost += road ? std::min(20.0f, 0.4f * flat(node, f)) : 20.0f;
    } else {
        int blocked = 0, open = 0, edge = 0;
        for (int i = 0; i < 8; ++i) {
            const float a = float(i) * kPi / 4, x = std::cos(a), y = std::sin(a);
            bool hit = false;
            for (float h : {0.5f, 1.15f}) {
                float m = 9;
                const Vec3 c{f.x, f.y, f.z + h}, away{f.x + x * 2.2f, f.y + y * 2.2f, f.z + h}, side{f.x + x * kBody, f.y + y * kBody, f.z + h};
                const bool h1 = meets(c, away, ask_.ignore, &m);
                if (!h1 && h > 1) ++open;
                hit = hit || (h1 && m < kBody) || meets(side, c, ask_.ignore);
            }
            blocked += hit;
            if (i % 2 == 0) {
                RayHit e;
                if (!raycast(Vec3{f.x + x * 0.7f, f.y + y * 0.7f, f.z + 0.6f}, Vec3{f.x + x * 0.7f, f.y + y * 0.7f, f.z - 0.7f}, kProbeSurfaces, ask_.ignore, e, nullptr) || !e.hit) ++edge;
            }
        }
        if (blocked > 2 || !open) { ++noRoom; return false; }
        if (edge > 2) { ++uneven; return false; }
        out.unsure = out.unsure || edge > 0;
        cost += 2.0f * blocked + 1.5f * edge + (open < 3 ? 2.0f : 0.0f);
    }
    if (burns(f)) { ++fire; return false; }
    if (ask_.under || ask_.openSky) {
        RayHit roof;
        const bool over = raycast(Vec3{f.x, f.y, f.z + 2.0f}, Vec3{f.x, f.y, f.z + 60.0f}, kProbeSurfaces, Ent{}, roof, nullptr) && roof.hit;
        if (ask_.under && !over) cost += 8.0f;
        if (ask_.openSky && over) { ++noRoom; return false; }
    }
    out.onRoad = onRoad(f);
    if (out.onRoad && !ask_.road) cost += 9.0f;
    if (off > 0.8f && !loose && between(Vec3{ask_.at.x, ask_.at.y, ask_.at.z + 1.2f}, Vec3{f.x, f.y, f.z + 1.2f}, ask_.ignore)) cost += 5.0f;
    out.floor = f;
    out.offM = off;
    out.cost = cost;
    return true;
}

bool SpotSearch::step(int points) {
    for (int i = 0; i < points; ++i) {
        if (next_ >= points_.size()) return true;
        const Vec3 p = points_[next_];
        // A point's cost is at least its distance: farther ones cannot beat what is there.
        if (int(best().size()) >= ask_.want && best().back().cost <= p.z) return true;
        ++next_;
        Spot s;
        const int bare = noFloor, was[] = {noFloor, noRoom, wet, fire, otherRoom, uneven};
        const bool ok = look(p, p.z, s);
        if (next_ == 1) {
            const int is[] = {noFloor, noRoom, wet, fire, otherRoom, uneven};
            const char* text[] = {"there is no floor at this height", "there is no room for a body", "it is under water", "it is on fire", "it is outside the interior", "it is uneven, or at an edge"};
            for (int k = 0; k < 6 && !ok; ++k) if (is[k] != was[k]) atPoint = text[k];
            if (ok && s.onRoad && !ask_.road) atPoint = "it is on a road";
            else if (ok && s.cost > 2) atPoint = "it is close to a wall or an edge";
        }
        if (ok) good_.push_back(s);
        // A point without a floor cost one line, a good one some forty.
        else if (noFloor != bare && ++cheap_ % 4) --i;
    }
    return next_ >= points_.size();
}

std::vector<Spot> SpotSearch::best() const {
    std::vector<Spot> all = good_, out;
    std::stable_sort(all.begin(), all.end(), [](const Spot& a, const Spot& b) { return a.cost < b.cost; });
    for (const Spot& s : all) {
        if (int(out.size()) >= ask_.want) break;
        bool clear = true;
        for (const Spot& o : out) clear = clear && flat(o.floor, s.floor) >= ask_.apartM;
        if (clear) out.push_back(s);
    }
    return out;
}

std::string SpotSearch::why() const {
    struct Part { int n; const char* text; } parts[] = {{noFloor, "no floor at this height"}, {noRoom, "no room for a body"}, {wet, "under water"}, {fire, "fire"}, {otherRoom, "outside the interior"}, {uneven, "uneven or at an edge"}};
    std::stable_sort(std::begin(parts), std::end(parts), [](const Part& a, const Part& b) { return a.n > b.n; });
    std::string s;
    for (const Part& p : parts) if (p.n) s += (s.empty() ? "" : ", ") + std::to_string(p.n) + " x " + p.text;
    return "of " + std::to_string(tried) + " points within " + std::to_string(int(ask_.radius)) + " m none is good" + (s.empty() ? "" : ": " + s);
}

bool roadNear(Vec3 at, Vec3& node, float& headingDeg) {
    if (!hasNative(kNatClosestNode)) return false;
    float best = 1e9f;
    for (int i = 0; i < 9; ++i) {
        if (i == 1 && best < 1e8f) break;  // the point itself had an answer
        const float a = float(i) * kPi / 4, r = i ? 25.0f : 0.0f;
        uint64_t c0 = 0, c1 = 0;
        packVec3(Vec3{at.x + std::cos(a) * r, at.y + std::sin(a) * r, at.z}, c0, c1);
        alignas(16) float pos[8] = {}, deg[4] = {};
        const uint64_t args[7] = {c0, c1, reinterpret_cast<uint64_t>(pos), reinterpret_cast<uint64_t>(deg), 1, fCell(3.0f), 0};
        bool ok = false;
        if (!callBool(kNatClosestNode, args, 7, &ok) || !ok || !std::isfinite(pos[0])) continue;
        const Vec3 n{pos[0], pos[1], pos[2]};
        const float d = flat(n, at) + 2 * std::fabs(n.z - at.z);
        if (d < best) { best = d; node = n; headingDeg = std::fmod(deg[0] * 180 / kPi + 360, 360.0f); }
    }
    return best < 1e8f;
}

void WayOut::start(Ent who, Vec3 floor) {
    who_ = who;
    from_ = floor;
    room_ = interiorAt(Vec3{floor.x, floor.y, floor.z + 1.0f}).id;
    sinceMs_ = 0;
    goals_.clear();
    goal_ = 0;
    found = asked = refused = false;
    running_ = hasNative(kNatRequestPath) && hasNative(kNatPathStatus);
    Vec3 node{};
    float deg = 0;
    if (roadNear(floor, node, deg)) goals_.push_back({node, "road", 8});
    for (int i = 0; i < 4; ++i) goals_.push_back({Vec3{floor.x + std::cos(i * kPi / 2) * 15, floor.y + std::sin(i * kPi / 2) * 15, floor.z}, "open ground", 0});
}

void WayOut::stop() {
    if (id_ != -1) {
        const uint64_t a[1] = {uint64_t(uint32_t(id_))};
        callVoid(kNatPathClear, a, 1);
    }
    id_ = -1;
    running_ = false;
}

bool WayOut::step(double now) {
    if (!running_ || goal_ >= goals_.size()) { stop(); return true; }
    const Goal& g = goals_[goal_];
    if (id_ == -1) {
        if (!sinceMs_) sinceMs_ = now;
        uint64_t f0 = 0, f1 = 0, t0 = 0, t1 = 0;
        packVec3(from_, f0, f1);
        packVec3(g.at, t0, t1);
        const uint64_t a[7] = {who_.a, who_.b, f0, f1, t0, t1, 0};
        int64_t id = -1;
        // Busy for a moment after each answer: asked again next frame. -1 is no request; 0 is one like any other.
        if (callInt(kNatRequestPath, a, 7, &id) && int32_t(id) != -1) { id_ = int32_t(id); asked = true; sinceMs_ = now; }
        else if (now - sinceMs_ > 700) { refused = true; ++goal_; sinceMs_ = 0; }
        return false;
    }
    const uint64_t a[1] = {uint64_t(uint32_t(id_))};
    int64_t status = 2;
    callInt(kNatPathStatus, a, 1, &status);
    if (int32_t(status) == 2 && now - sinceMs_ < 1500) return false;
    bool some = false;
    int64_t n = 0;
    if (int32_t(status) == 1 && callBool(kNatPathFound, a, 1, &some) && some && callInt(kNatPathCount, a, 1, &n) && int32_t(n) > 0) {
        Vec3 last = from_;
        float len = 0;
        for (int i = 0; i < std::min(128, int(int32_t(n))); ++i) {
            const uint64_t b[2] = {a[0], uint64_t(i)};
            Vec3 p{};
            if (!callVec3(kNatPathPoint, b, 2, &p)) break;
            if (i) len += std::hypot(flat(p, last), p.z - last.z);
            last = p;
        }
        const float left = std::hypot(flat(last, g.at), last.z - g.at.z);
        // About the floor of a room, or into the next one, is no way out: from a room the ground has to end outdoors.
        // Between the rooms of a building the game names no interior either: there the sky has to be over it as well.
        RayHit over;
        const bool out = g.withinM > 0 ? left < g.withinM : len >= 12 && (!room_ || (!interiorAt(Vec3{last.x, last.y, last.z + 1.0f}).id &&
                         !(raycast(Vec3{last.x, last.y, last.z + 1.8f}, Vec3{last.x, last.y, last.z + 60.0f}, kProbeSurfaces, who_, over, nullptr) && over.hit)));
        if (out) { found = true; to = g.to; lengthM = len; end = last; }
    } else if (int32_t(status) != 1) refused = true;
    callVoid(kNatPathClear, a, 1);
    id_ = -1;
    sinceMs_ = 0;
    if (found) { running_ = false; return true; }
    ++goal_;
    return false;
}

// ---- feeling out the ground ----------------------------------------------------------------
Stroll::Cell Stroll::cellOf(Vec3 p) { return {int(std::floor(p.x / 0.6f)), int(std::floor(p.y / 0.6f)), int(std::lround(p.z / 1.5f))}; }

void Stroll::start(Vec3 floor, Ent ignore, float jumpM, const Vec3* to) {
    *this = Stroll{};
    aimed_ = to != nullptr;
    if (to) to_ = *to;
    begun = true;
    from_ = floor;
    ignore_ = ignore;
    jumpMost_ = jumpM;
    room_ = interiorAt(Vec3{floor.x, floor.y, floor.z + 1.0f}).id;
    nodes_.push_back({floor, -1, 0});
    seen.insert(cellOf(floor));
    open_.insert({0, 0.0f, 0});
}

bool Stroll::step(int rays) {
    constexpr int kFlags = kProbeMap | kProbeObjects | kProbeGlass | kProbeVehicles;
    const int most = room_ ? 1100 : 600;
    auto hits = [&](Vec3 a, Vec3 b) { RayHit h; --rays; return raycast(a, b, kFlags, ignore_, h, nullptr, kProbeSolid) && h.hit; };
    while (rays > 0) {
        if (found || open_.empty()) return true;
        if (int(nodes_.size()) > most) { capped = true; return true; }
        const int n = std::get<2>(*open_.begin());
        const int jumps = std::get<0>(*open_.begin());
        open_.erase(open_.begin());
        ++cells;
        const Vec3 f = nodes_[size_t(n)].at;
        for (int i = 0; i < 8; ++i) {
            const float a = float(i) * kPi / 4, x = std::cos(a), y = std::sin(a), stepM = i % 2 ? 0.8485f : 0.6f;
            const Vec3 to{f.x + x * stepM, f.y + y * stepM, f.z};
            if (seen.count(cellOf(to))) continue;
            RayHit d;
            --rays;
            if (!raycast(Vec3{to.x, to.y, f.z + 0.9f}, Vec3{to.x, to.y, f.z - 0.8f - jumpMost_}, kFlags, ignore_, d, nullptr, kProbeSolid) || !d.hit || d.normal.z < 0.65f) continue;
            const float up = d.pos.z - f.z;
            if (up > 0.5f || seen.count(cellOf(d.pos))) continue;
            // Knee, hip, chest and head, and both shoulders, over the higher of the two floors.
            const float z = std::max(f.z, d.pos.z);
            bool shut = false;
            for (float h : {0.35f, 0.75f, 1.1f, 1.6f}) shut = shut || hits(Vec3{f.x, f.y, z + h}, Vec3{to.x, to.y, z + h});
            for (float s : {-0.25f, 0.25f}) shut = shut || hits(Vec3{f.x - y * s, f.y + x * s, z + 0.9f}, Vec3{to.x - y * s, to.y + x * s, z + 0.9f});
            float water = 0;
            if (shut || waterOver(d.pos.x, d.pos.y, d.pos.z, water)) continue;
            const float jump = up < -0.8f ? -up : 0;
            seen.insert(cellOf(d.pos));
            nodes_.push_back({d.pos, n, jump});
            const int me = int(nodes_.size()) - 1;
            const float off = flat(d.pos, from_);
            const float left = flat(d.pos, to_);
            open_.insert({jumps + (jump > 0 ? 1 : 0), aimed_ ? left : -off, me});
            // Outdoors as far as the navigation is asked for; out of a room, outdoors at all.
            if (aimed_ ? left < 1.3f && std::fabs(d.pos.z - to_.z) < 1.6f : room_ ? off > 2 && !interiorAt(Vec3{d.pos.x, d.pos.y, d.pos.z + 1.0f}).id : off >= 13) {
                found = true;
                for (int k = me; k >= 0; k = nodes_[size_t(k)].from) { path.push_back(nodes_[size_t(k)].at); jumpM = std::max(jumpM, nodes_[size_t(k)].jump); }
                std::reverse(path.begin(), path.end());
                for (size_t k = 1; k < path.size(); ++k) lengthM += std::hypot(flat(path[k], path[k - 1]), path[k].z - path[k - 1].z);
                return true;
            }
        }
    }
    return false;
}

Json Stroll::json() const {
    if (!found) return Json();
    Json v = Json::object().set("to", aimed_ ? "the point" : room_ ? "outdoors" : "open ground").set("lengthM", r2(lengthM)).set("pos", vec3Json(path.back())).set("by", "probes");
    if (jumpM > 0) v.set("jumpDownM", r2(jumpM));
    return v;
}

Json spotJson(const Spot& s) {
    return Json::object().set("pos", vec3Json(s.floor)).set("offM", r2(s.offM)).set("onRoad", s.onRoad).set("headingDeg", r2(s.headingDeg));
}

// Probes for up to 3 ms of this frame: a large room takes thousands of them, and a fixed number a frame took seconds.
bool strollOn(Stroll& s) {
    const auto began = std::chrono::steady_clock::now();
    while (!s.step(60))
        if (std::chrono::steady_clock::now() - began > std::chrono::milliseconds(3)) return false;
    return true;
}

namespace {

bool spotsAvailable(std::string* why) {
    if (surfaceProbesAvailable()) return true;
    if (why) *why = "this game build has no line probe";
    return false;
}

// { pos: [x, y, z] on the floor; radius; want; apartM; lengthM, widthM, heightM, headingDeg: a vehicle's box; road; interior;
//   covered; openSky; flat; ignore; off: [[x, y, z, m], ...]; upM, downM, lowest: other heights will do as well;
//   walker: a person near by. The spots are then tried in turn, best first, until one has a way out on foot for them:
//   way: the number of that spot in the list, or null }
Json opSpots(const Json& req, int connId, uint64_t connGen, std::string& err) {
    SpotAsk a;
    if (!parseReqVec3(req, "pos", a.at, err)) return {};
    a.radius = float(std::max(0.0, std::min(200.0, req.num("radius", 8))));
    a.want = int(std::max(1.0, std::min(32.0, req.num("want", 1))));
    a.apartM = float(std::max(0.5, std::min(20.0, req.num("apartM", 1.2))));
    a.lengthM = float(std::max(0.0, std::min(40.0, req.num("lengthM", 0))));
    a.widthM = float(std::max(0.0, std::min(15.0, req.num("widthM", 0))));
    a.heightM = float(std::max(0.5, std::min(15.0, req.num("heightM", 2))));
    a.headingDeg = float(req.num("headingDeg", 0));
    a.road = req.boolean("road", false);
    a.covered = req.boolean("covered", false);
    a.openSky = req.boolean("openSky", false);
    a.flat = req.boolean("flat", false);
    a.interior = int64_t(req.num("interior", 0));
    a.upM = float(std::max(0.0, std::min(80.0, req.num("upM", 0))));
    a.downM = float(std::max(0.0, std::min(80.0, req.num("downM", 0))));
    a.lowest = float(req.num("lowest", -1e6));
    Ent walker{};
    if (req.has("walker") && !parseReqEnt(req, "walker", walker, err)) return {};
    if (req.has("ignore") && !parseReqEnt(req, "ignore", a.ignore, err)) return {};
    if (const Json* off = req.get("off"); off && off->isArr())
        for (const Json& o : off->a)
            if (o.isArr() && o.a.size() >= 4) a.off.push_back({Vec3{float(o.a[0].n), float(o.a[1].n), float(o.a[2].n)}, float(o.a[3].n)});
    auto search = std::make_shared<SpotSearch>(a);
    struct Walk { Ent who{}; Stroll stroll; std::set<Stroll::Cell> shut; std::vector<Spot> spots; size_t at = 0; int walked = 0; float jumpM = 0; bool searched = false; double untilMs = 0, mostMs = 3000; };
    auto walk = std::make_shared<Walk>();
    walk->who = walker;
    walk->mostMs = std::max(200.0, std::min(3000.0, req.num("maxMs", 3000)));
    walk->jumpM = float(std::max(0.0, std::min(6.0, req.num("jumpM", 0))));
    AsyncOp op;
    op.op = "world.spots";
    op.provider = "engine.arrive";
    op.connId = connId;
    op.connGen = connGen;
    op.step = [search, walk](AsyncOp& self, double) -> bool {
        Walk& w = *walk;
        const double now = nowMs();
        if (!w.searched) {
            if (!search->step(8)) return false;
            w.searched = true;
            w.spots = search->best();
            w.untilMs = now + w.mostMs;
        }
        if (w.who.valid() && w.at < w.spots.size() && !w.stroll.found && now < w.untilMs) {
            // A spot in a part that was felt out already is as shut in as the one before.
            if (!w.stroll.begun && w.shut.count(Stroll::cellOf(w.spots[w.at].floor))) { ++w.at; return false; }
            if (!w.stroll.begun) { w.stroll.start(w.spots[w.at].floor, w.who, w.jumpM); ++w.walked; }
            if (!strollOn(w.stroll)) return false;
            if (!w.stroll.found) { w.shut.insert(w.stroll.seen.begin(), w.stroll.seen.end()); w.stroll = Stroll{}; ++w.at; return false; }
        }
        Json list = Json::array();
        for (const Spot& s : w.spots) list.push(spotJson(s));
        const bool any = !list.a.empty();
        return finishOperation(self, envelope("verified", "engine.arrive", "spots",
                                              Json::object().set("spots", std::move(list)).set("tried", double(search->tried)).set("why", any ? Json() : Json(search->why()))
                                                  .set("way", w.stroll.found ? w.stroll.json().set("spot", double(w.at)) : Json())
                                                  .set("ruledOut", double(w.at)).set("strolls", double(w.walked)),
                                              Json::object().set("method", "floor, room, water, fire and road at each point")));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

// { pos: on the floor; ignore; jumpM; to; maxMs }: the ground felt out from there, and the way out (or to the point) if there is one.
Json opStroll(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Vec3 at{};
    Ent ignore{};
    if (!parseReqVec3(req, "pos", at, err) || (req.has("ignore") && !parseReqEnt(req, "ignore", ignore, err))) return {};
    auto s = std::make_shared<Stroll>();
    Vec3 to{};
    if (req.has("to") && !parseReqVec3(req, "to", to, err)) return {};
    s->start(at, ignore, float(std::max(0.0, std::min(6.0, req.num("jumpM", 0)))), req.has("to") ? &to : nullptr);
    AsyncOp op;
    op.op = "world.stroll";
    op.provider = "engine.arrive";
    op.connId = connId;
    op.connGen = connGen;
    const double until = nowMs() + std::max(200.0, std::min(10000.0, req.num("maxMs", 10000)));
    op.step = [s, until](AsyncOp& self, double) -> bool {
        if (!strollOn(*s)) {
            if (nowMs() < until) return false;
            s->capped = true;
        }
        Json path = Json::array();
        for (const Vec3& p : s->path) path.push(vec3Json(p));
        return finishOperation(self, envelope("verified", "engine.arrive", "stroll", Json::object().set("way", s->json()).set("path", std::move(path)).set("cells", double(s->cells)).set("capped", s->capped),
                                              Json::object().set("method", "a floor, a free body and no deep water at each step of 0.6 m")));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

Json opDrawnRoom(const Json&, int, uint64_t, std::string&) {
    // Read often in one frame: a reading caught half-way is no reading.
    DrawnState best;
    for (int i = 0; i < 12; ++i) { const DrawnState s = drawnState(); if (s.room > best.room) best = s; }
    if (best.room < 0) return envelope("unsupported", "engine.arrive", "store", {}, {}, {}, "the store could not be read: another game build, or it was changing");
    return envelope("verified", "engine.arrive", "store", Json::object().set("left", best.room).set("largest", best.largest).set("ranges", best.ranges).set("of", 25000));
}

// ---- standing on something that moves -------------------------------------------------------
// A boat, a train, a ship: the place is found and kept in its own frame, not the world's.
Vec3 fromEntity(Ent e, Vec3 p) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(p, c0, c1);
    const uint64_t a[4] = {e.a, e.b, c0, c1};
    Vec3 out{};
    callVec3(nat::kGetOffsetFromEntityInWorldCoords, a, 4, &out);
    return out;
}
Vec3 minus(Vec3 a, Vec3 b) { return Vec3{a.x - b.x, a.y - b.y, a.z - b.z}; }
float dot(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
Vec3 toEntity(Ent e, Vec3 w) {
    const Vec3 o = fromEntity(e, {}), d = minus(w, o);
    return Vec3{dot(d, minus(fromEntity(e, {1, 0, 0}), o)), dot(d, minus(fromEntity(e, {0, 1, 0}), o)), dot(d, minus(fromEntity(e, {0, 0, 1}), o))};
}
Vec3 coordsOf(Ent e) {
    const uint64_t a[3] = {e.a, e.b, 0};
    Vec3 p{};
    callVec3(nat::kGetEntityCoords, a, 3, &p);
    return p;
}
void putAt(Ent e, Vec3 p) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(p, c0, c1);
    const uint64_t a[8] = {e.a, e.b, c0, c1, 0, 0, 0, fCell(-1.0f)};
    callVoid(nat::kSetEntityCoordsNoOffset, a, 8);
}
void setVelocity(Ent e, Vec3 v) {
    uint64_t c0 = 0, c1 = 0;
    packVec3(v, c0, c1);
    const uint64_t a[4] = {e.a, e.b, c0, c1};
    callVoid(nat::kSetEntityVelocity, a, 4);
}
void freeze(Ent e, bool on) {
    const uint64_t a[3] = {e.a, e.b, on ? 1ull : 0ull};
    callVoid(nat::kFreezeEntityPosition, a, 3);
}

struct Aboard {
    Ent who{}, on{};
    Vec3 home{}, lo{}, hi{}, place{}, was{}, speed{};
    double startMs = 0, wasMs = 0, letGoMs = 0;
    std::vector<Vec3> grid;
    struct Deck { Vec3 at; float cost; bool covered; };
    std::vector<Deck> decks;
    size_t next = 0;
    int tries = 0;
    int hits = 0, steep = 0, low = 0, narrow = 0;  // why a point was no deck
    bool placed = false, inside = false, solid = false;
};

Json opBoard(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto st = std::make_shared<Aboard>();
    if (!parseReqEnt(req, "entity", st->who, err) || !parseReqEnt(req, "on", st->on, err)) return {};
    if (!entityExists(st->who) || !entityExists(st->on)) return envelope("failed", "engine.arrive", ledgerIdOf(st->on), {}, {}, {}, "that entity does not exist");
    st->inside = req.boolean("inside", false);
    Vec3 lo{}, hi{};
    if (!sizeOf(st->on, lo, hi)) return envelope("failed", "engine.arrive", ledgerIdOf(st->on), {}, {}, {}, "its size could not be read");
    st->lo = lo;
    st->hi = hi;
    const float step = std::max(0.6f, std::max(hi.x - lo.x, hi.y - lo.y) / 24);
    for (float y = lo.y + 0.5f; y < hi.y - 0.4f; y += step)
        for (float x = lo.x + 0.4f; x < hi.x - 0.3f; x += std::min(step, 0.8f)) st->grid.push_back(Vec3{x, y, 0});
    std::stable_sort(st->grid.begin(), st->grid.end(), [](Vec3 a, Vec3 b) { return std::hypot(a.x, a.y) < std::hypot(b.x, b.y); });
    if (st->grid.size() > 900) st->grid.resize(900);
    st->home = coordsOf(st->who);
    st->startMs = st->wasMs = nowMs();
    st->was = coordsOf(st->on);
    freeze(st->who, true);
    AsyncOp op;
    op.op = "world.board";
    op.provider = "engine.arrive";
    op.target = ledgerIdOf(st->on);
    op.connId = connId;
    op.connGen = connGen;
    auto back = [](Aboard& s) { putAt(s.who, s.home); setVelocity(s.who, {}); freeze(s.who, false); };
    op.cleanup = [st, back](AsyncOp&) { if (entityExists(st->who) && !st->letGoMs) back(*st); };
    op.step = [st, back](AsyncOp& self, double) -> bool {
        Aboard& s = *st;
        const double now = nowMs();
        auto undo = [&](const char* state, const std::string& why) {
            back(s);
            return finishOperation(self, envelope(state, "engine.arrive", self.target, Json::object().set("aboard", false).set("rolledBack", true).set("pos", vec3Json(s.home)), {}, {}, why));
        };
        if (!entityExists(s.on)) return undo("failed", "it went out of the world meanwhile");
        const Vec3 at = coordsOf(s.on);
        if (now > s.wasMs + 1) {
            const float dt = float((now - s.wasMs) / 1000);
            const Vec3 d = minus(at, s.was);
            if (std::hypot(d.x, d.y) < 60 * dt + 1) s.speed = Vec3{d.x / dt, d.y / dt, d.z / dt};
            s.was = at;
            s.wasMs = now;
        }
        if (!s.placed) {
            // Beside its roof, going along: cars, trains and boats answer a line only near the player.
            putAt(s.who, fromEntity(s.on, Vec3{0, 0, s.hi.z + 2.5f}));
            requestCollisionAt(at);
            if (now - s.startMs < 500) return false;
            // One that was far away is not solid at once: lines go through it until the game has it whole.
            if (!s.solid) {
                RayHit h;
                for (float y : {0.0f, 0.25f, -0.25f}) s.solid = s.solid || (raycast(fromEntity(s.on, Vec3{0.1f, y * (s.hi.y - s.lo.y), s.hi.z + 1}), fromEntity(s.on, Vec3{0.1f, y * (s.hi.y - s.lo.y), s.lo.z - 0.2f}), kProbeAll, s.who, h, nullptr, kProbeSolid) && h.hit && h.entity == s.on);
                if (!s.solid && now - s.startMs < 4000) return false;
                s.solid = true;
            }
            for (int n = 0; n < 14 && s.next < s.grid.size(); ++n, ++s.next) {
                Vec3 g = s.grid[s.next];
                float from = s.hi.z + 0.6f;
                for (int k = 0; k < 4; ++k) {
                    RayHit h, up;
                    if (!raycast(fromEntity(s.on, Vec3{g.x, g.y, from}), fromEntity(s.on, Vec3{g.x, g.y, s.lo.z - 0.2f}), kProbeAll, s.who, h, nullptr, kProbeSolid) || !h.hit) break;
                    const Vec3 l = toEntity(s.on, h.pos);
                    from = l.z - 0.15f;
                    if (!(h.entity == s.on)) continue;
                    ++s.hits;
                    if (h.normal.z < 0.85f) { ++s.steep; continue; }
                    if (meets(fromEntity(s.on, Vec3{l.x, l.y, l.z + 0.25f}), fromEntity(s.on, Vec3{l.x, l.y, l.z + 1.95f}), s.who)) { ++s.low; continue; }
                    int tight = 0;
                    for (int i = 0; i < 8; ++i) {
                        const float a = float(i) * kPi / 4;
                        tight += between(fromEntity(s.on, Vec3{l.x, l.y, l.z + 1.0f}), fromEntity(s.on, Vec3{l.x + std::cos(a) * kBody, l.y + std::sin(a) * kBody, l.z + 1.0f}), s.who);
                        RayHit e;
                        if (!raycast(fromEntity(s.on, Vec3{l.x + std::cos(a) * 0.6f, l.y + std::sin(a) * 0.6f, l.z + 0.4f}), fromEntity(s.on, Vec3{l.x + std::cos(a) * 0.6f, l.y + std::sin(a) * 0.6f, l.z - 0.5f}), kProbeAll, s.who, e, nullptr, kProbeSolid) || !e.hit) tight += 2;
                    }
                    if (tight > 5) { ++s.narrow; continue; }
                    const bool covered = raycast(fromEntity(s.on, Vec3{l.x, l.y, l.z + 1.9f}), fromEntity(s.on, Vec3{l.x, l.y, s.hi.z + 1}), kProbeAll, s.who, up, nullptr, kProbeSolid) && up.hit;
                    // Low in it is on its deck, high is on its roof; a roof over one's head is a cabin or a carriage.
                    s.decks.push_back({l, std::hypot(l.x, l.y) * 0.3f + float(tight) + 2.0f * (l.z - s.lo.z) + (covered ? -4.0f : 0.0f) + (s.inside && !covered ? 50.0f : 0.0f), covered});
                }
            }
            if (s.next < s.grid.size()) return false;
            const Vec3 up = minus(fromEntity(s.on, Vec3{0, 0, 1}), at);
            if (s.decks.empty() && up.z < 0.8f) return undo("failed", up.z < -0.3f ? "it lies upside down" : "it lies on its side or leans too far to stand on (wait until it lies level, then try again)");
            if (s.decks.empty()) return undo("failed", "there is no floor on it with room for a person to stand (" + std::to_string(s.hits) + " surfaces met: " + std::to_string(s.steep) + " steep, " + std::to_string(s.low) + " too low overhead, " + std::to_string(s.narrow) + " too narrow)");
            std::stable_sort(s.decks.begin(), s.decks.end(), [](const Aboard::Deck& a, const Aboard::Deck& b) { return a.cost < b.cost; });
            if (s.inside && !s.decks.front().covered) return undo("failed", "nothing in it is under a roof with room for a person to stand");
            s.placed = true;
            s.place = s.decks.front().at;
        }
        const Vec3 stand = fromEntity(s.on, Vec3{s.place.x, s.place.y, s.place.z + 1.0f});
        if (!s.letGoMs) {
            putAt(s.who, stand);
            freeze(s.who, false);
            setVelocity(s.who, s.speed);
            s.letGoMs = now;
            return false;
        }
        const Vec3 mine = toEntity(s.on, coordsOf(s.who));
        const float slid = std::hypot(mine.x - s.place.x, mine.y - s.place.y), fell = s.place.z + 1.0f - mine.z;
        // The first moments it catches the feet or it does not: helped along for 0.3 s, then it has to hold by itself.
        if (now - s.letGoMs < 300) { setVelocity(s.who, s.speed); if (slid > 0.5f) putAt(s.who, stand); return false; }
        if (slid > 1.5f || fell > 1.0f || fell < -1.5f) {
            // Another place on it, five at most.
            size_t k = 0;
            while (k < s.decks.size() && std::hypot(s.decks[k].at.x - s.place.x, s.decks[k].at.y - s.place.y) < 1.5f) ++k;
            s.decks.erase(s.decks.begin(), s.decks.begin() + std::ptrdiff_t(std::min(k + (k ? 0 : 1), s.decks.size())));
            s.letGoMs = 0;
            if (++s.tries >= 5 || s.decks.empty()) return undo("failed", "it does not carry a standing person: they slid or fell off at " + std::to_string(s.tries) + " places of it");
            s.place = s.decks.front().at;
            freeze(s.who, true);
            return false;
        }
        if (now - s.letGoMs < 1500) return false;
        const float kmh = std::sqrt(dot(s.speed, s.speed)) * 3.6f;
        return finishOperation(self, envelope("verified", "engine.arrive", self.target,
                                              Json::object().set("aboard", true).set("pos", vec3Json(coordsOf(s.who))).set("offset", vec3Json(s.place)).set("slidM", r2(slid)).set("speedKmh", r2(kmh)).set("tries", s.tries + 1),
                                              Json::object().set("method", "stood on it for 1.2 s, measured in its own frame").set("watchedMs", 1500)));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

const OpModule kArrive{"engine.arrive", spotsAvailable, {
    {"world.spots", opSpots, "pos: [x,y,z] on the floor; radius: m; want; apartM; lengthM, widthM, heightM, headingDeg: a vehicle's box; road; covered; openSky; flat; interior; ignore; off: [[x,y,z,m]]; upM, downM, lowest; walker: tries the spots until one has a way out; jumpM", "line probes at each point", true},
    {"world.stroll", opStroll, "pos: [x,y,z] on the floor; ignore; jumpM: how deep a jump down may be; to: [x,y,z], a way to there", "feels out the ground step by step", true},
    {"world.board", opBoard, "entity: who; on: a vehicle, a train, a boat; inside: under a roof only", "stood on it for 1.2 s, measured in its own frame", true},
    {"world.drawnRoom", opDrawnRoom, "", "reads the game's store: the free places, the longest run of them, how many runs", false},
}};

}  // namespace
}  // namespace ks
