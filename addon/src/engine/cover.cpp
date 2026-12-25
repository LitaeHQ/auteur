// Auteur - Where someone can hide: the places near them with something solid between them and a threat.
//
// The game's order to take cover wants a place. Left to look for one itself it finds none for a person who is not in a
// fight. So the world is asked: around the person, on ground one can walk on, is there something at the height of a
// crouching chest and head, wide enough for a body, on the side the threat is on? All in one frame.
#include "engine/builds/b1794606036.h"
#include "engine/perception.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <chrono>
#include <cmath>

namespace ks {
namespace {

namespace nat = b1794606036::nat;
double r2(float v) { return std::round(double(v) * 100.0) / 100.0; }

constexpr float kChestM = 0.55f;   // of someone who crouches
constexpr float kHeadM = 0.85f;
constexpr float kStandingM = 1.5f;  // what hides this much hides someone who stands
constexpr float kReachM = 1.25f;    // no further from it than this
constexpr float kStandOffM = 0.45f; // from the thing to the middle of a body
constexpr float kSideM = 0.28f;     // half a body's width
constexpr int kThings = kProbeMap | kProbeVehicles | kProbeObjects;
constexpr int kMostSpots = 16;

struct Spot {
    Vec3 at{}, face{};
    float walk = 0, score = 0;
    bool high = false, straight = false;
    Ent thing{};
};

struct Probe {
    int rays = 0;
    Ent ignore{};
    bool hits(Vec3 from, Vec3 to, RayHit& h, int flags = kThings) { ++rays; return raycast(from, to, flags, ignore, h, nullptr) && h.hit; }
    // The ground under p, within what one steps up or down from where the person stands.
    bool ground(Vec3 p, float upM, float downM, float& z) {
        RayHit h;
        if (!hits(Vec3{p.x, p.y, p.z + upM}, Vec3{p.x, p.y, p.z - downM}, h) || h.normal.z < 0.6f || h.entity.valid()) return false;
        z = h.pos.z;
        return true;
    }
};

bool standsStill(Ent e) {
    if (!e.valid()) return true;
    const uint64_t a[2] = {e.a, e.b};
    float v = 0;
    return !callFloat(nat::kGetEntitySpeed, a, 2, &v) || v < 0.5f;
}

// { at: where the person is; threat: [x, y, z]; radius?: 15; max?: 6; ignore?: the person }
Json opCover(const Json& req, int, uint64_t, std::string& err) {
    Vec3 at{}, threat{};
    if (!parseReqVec3(req, "at", at, err) || !parseReqVec3(req, "threat", threat, err)) return {};
    const float radius = float(req.num("radius", 15.0));
    const int most = int(req.num("max", 6));
    if (!(radius >= 1.5f && radius <= 30) || most < 1 || most > kMostSpots) { err = "world.cover: radius is 1.5 to 30 metres, max 1 to 16"; return {}; }
    Probe p;
    if (req.has("ignore") && !parseReqEnt(req, "ignore", p.ignore, err)) return {};
    const auto t0 = std::chrono::steady_clock::now();

    float base = 0;
    if (!p.ground(at, 0.5f, 2.5f, base)) base = at.z - 1.0f;
    const Vec3 chest{at.x, at.y, base + 1.0f};
    std::vector<Spot> found;
    const float step = std::max(0.9f, radius / 13.0f);
    int tried = 0;
    for (float r = 0; r <= radius + 0.01f; r += step) {
        const int n = r < 0.1f ? 1 : int(std::ceil(6.2831853f * r / step));
        for (int i = 0; i < n; ++i) {
            const float a = 6.2831853f * (float(i) + 0.5f * float(int(r / step) & 1)) / float(n);
            Vec3 q{at.x + std::cos(a) * r, at.y + std::sin(a) * r, base};
            float dx = threat.x - q.x, dy = threat.y - q.y;
            const float away = std::sqrt(dx * dx + dy * dy);
            if (away < 2.5f) continue;  // beside the threat nothing hides
            dx /= away, dy /= away;
            ++tried;
            if (!p.ground(Vec3{q.x, q.y, base}, 1.2f, 1.6f, q.z)) continue;
            RayHit low, h;
            if (!p.hits(Vec3{q.x, q.y, q.z + kChestM}, Vec3{q.x + dx * kReachM, q.y + dy * kReachM, q.z + kChestM}, low)) continue;
            const float gap = std::hypot(low.pos.x - q.x, low.pos.y - q.y);
            // A face one can lean against, not one seen along its length.
            if (gap < 0.1f || -(low.normal.x * dx + low.normal.y * dy) < 0.4f || std::fabs(low.normal.z) > 0.7f) continue;
            const Vec3 s{low.pos.x - dx * kStandOffM, low.pos.y - dy * kStandOffM, q.z};
            const auto blocked = [&](float side, float up) {
                const Vec3 f{s.x - dy * side, s.y + dx * side, s.z + up};
                return p.hits(f, Vec3{f.x + dx * kReachM, f.y + dy * kReachM, f.z}, h);
            };
            if (!blocked(0, kHeadM) || !blocked(kSideM, kChestM) || !blocked(-kSideM, kChestM)) continue;
            // Room for a body: nothing above, behind or beside.
            if (p.hits(Vec3{s.x, s.y, s.z + 0.3f}, Vec3{s.x, s.y, s.z + 1.2f}, h)) continue;
            bool room = true;
            for (int k = 0; k < 3 && room; ++k) {
                const float x = k == 0 ? -dx : k == 1 ? -dy : dy, y = k == 0 ? -dy : k == 1 ? dx : -dx;
                room = !p.hits(Vec3{s.x, s.y, s.z + 0.6f}, Vec3{s.x + x * 0.35f, s.y + y * 0.35f, s.z + 0.6f}, h);
            }
            if (!room || !standsStill(low.entity)) continue;
            Spot o;
            o.at = s;
            o.face = Vec3{dx, dy, 0};
            o.thing = low.entity;
            o.walk = std::hypot(s.x - at.x, s.y - at.y);
            o.straight = !p.hits(chest, Vec3{s.x, s.y, s.z + 1.0f}, h);
            o.score = o.walk + (o.straight ? 0 : 4) + std::max(0.0f, 6.0f - away) * 2;
            found.push_back(o);
        }
    }
    std::sort(found.begin(), found.end(), [](const Spot& a, const Spot& b) { return a.score < b.score; });
    Json spots = Json::array();
    std::vector<Vec3> had;
    for (Spot& o : found) {
        if (int(had.size()) >= most) break;
        if (std::any_of(had.begin(), had.end(), [&](const Vec3& v) { return std::hypot(v.x - o.at.x, v.y - o.at.y) < 1.2f; })) continue;
        had.push_back(o.at);
        RayHit h;
        o.high = p.hits(Vec3{o.at.x, o.at.y, o.at.z + kStandingM}, Vec3{o.at.x + o.face.x * kReachM, o.at.y + o.face.y * kReachM, o.at.z + kStandingM}, h);
        Json s = Json::object().set("at", vec3Json(o.at)).set("distanceM", r2(o.walk)).set("high", o.high).set("straight", o.straight);
        if (o.thing.valid() && entityExists(o.thing)) s.set("entity", entStr(o.thing)).set("entityKind", entityKind(o.thing));
        spots.push(std::move(s));
    }
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    bool known = false;
    const bool loaded = collisionLoadedAt(at, &known);
    std::vector<std::string> warnings;
    if (known && !loaded) warnings.push_back("collision is not loaded here yet: walls may be missing (go nearer, or wait)");
    return envelope(warnings.empty() ? "verified" : "partial", "engine.cover", "", Json::object().set("spots", std::move(spots)).set("tried", tried).set("rays", p.rays).set("ms", std::round(ms * 10) / 10),
                    Json::object().set("method", "rays from places around towards the threat, at the height of someone crouching, in one frame"), warnings);
}

bool available(std::string* why) {
    if (hasNative(0x5CE1AA79C886F927ull)) return true;
    if (why) *why = "this game build has no synchronous line probe";
    return false;
}

const OpModule kCover{"engine.cover", available, {
    {"world.cover", opCover, "at: [x,y,z] where the person is; threat: [x,y,z]; radius?: 15; max?: 6; ignore?: entity (the person)", "rays towards the threat at the height of someone crouching, ground and room to be there", false},
}};

}  // namespace
}  // namespace ks
