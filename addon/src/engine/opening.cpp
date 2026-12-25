// Auteur - What an opening in a wall is: a doorway one can walk through, a door that is shut, a window, a drop, a wall.
//
// The map's files say where an interior opens to the outside and how large the opening is, but a shop window from the
// floor up has the size of a doorway. The world itself tells them apart: rays through the opening at the heights of a
// step, a knee, a chest and a head, side by side over its width, and the floor on both sides of it. All in one frame.
#include "engine/builds/b1794606036.h"
#include "engine/perception.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <cmath>
#include <map>

namespace ks {
namespace {

namespace nat = b1794606036::nat;
double r2(float v) { return std::round(double(v) * 100.0) / 100.0; }
double r3(double v) { return std::round(v * 1000.0) / 1000.0; }

constexpr float kStepM = 0.45f;      // what a person steps over or up
constexpr float kHeadM = 1.75f;      // what a person needs clear above the floor
constexpr float kBodyM = 0.55f;      // and across
constexpr float kDropM = 0.75f;      // more difference between the floors than this is no way through

// The floor at p, looked for from upM above it down to downM under it.
bool floorAt(Vec3 p, float upM, float downM, float& z, uint32_t* material = nullptr) {
    RayHit h;
    if (!raycast(Vec3{p.x, p.y, p.z + upM}, Vec3{p.x, p.y, p.z - downM}, kProbeSurfaces, Ent{}, h, nullptr) || !h.hit || h.normal.z < 0.55f) return false;
    z = h.pos.z;
    if (material) *material = h.haveMaterial ? h.material : 0;
    return true;
}

struct Column { float off = 0, clearFrom = -1; };  // clearFrom: everything between this height and a head's is clear; -1: not

struct Pass {
    std::vector<Column> columns;
    float width = 0;                   // the widest part a body fits through
    float at = 0;                      // its middle, as an offset across the opening
    int rays = 0, clear = 0, mapHits = 0;
    int lowHits = 0, highHits = 0;     // under a step's height, and above it
    std::map<std::pair<uint64_t, uint64_t>, int> things;
    std::map<uint32_t, int> materials;
};

// Whether anything stands between a and b. A pane or a wall can be solid from one side only: asked from both.
// A glass door stops a body too, so the lines must not pass through glass.
bool meets(Vec3 a, Vec3 b, int flags, RayHit& hit, bool& answered) {
    answered = raycast(a, b, flags, Ent{}, hit, nullptr, kProbeSolid);
    if (!answered || hit.hit) return answered;
    RayHit back;
    if (raycast(b, a, flags, Ent{}, back, nullptr, kProbeSolid) && back.hit) hit = back;
    return hit.hit;
}

// Rays through the opening, `depth` metres to both sides along n, over a floor at height `base`.
Pass probe(Vec3 at, float nx, float ny, float width, float base, float top, float depth, int flags) {
    Pass p;
    const float half = std::max(0.0f, width / 2 - 0.12f);
    const int n = half < 0.1f ? 1 : std::min(13, int(std::ceil(2 * half / 0.25f)) + 1);
    static const float kHeights[] = {0.12f, 0.28f, 0.43f, 0.65f, 0.9f, 1.15f, 1.4f, 1.6f, 1.75f};
    for (int i = 0; i < n; ++i) {
        Column c;
        c.off = n == 1 ? 0 : -half + 2 * half * i / (n - 1);
        const float x = at.x - ny * c.off, y = at.y + nx * c.off;
        float from = -1;
        for (float h : kHeights) {
            const float z = base + h;
            if (z > top - 0.03f) { if (h < kHeadM - 0.2f) from = -1; break; }
            RayHit hit;
            bool answered = false;
            ++p.rays;
            meets(Vec3{x - nx * depth, y - ny * depth, z}, Vec3{x + nx * depth, y + ny * depth, z}, flags, hit, answered);
            if (!answered) continue;
            if (!hit.hit) {
                ++p.clear;
                if (from < 0) from = h;
                continue;
            }
            from = -1;
            ++(h <= kStepM ? p.lowHits : p.highHits);
            if (hit.entity.valid()) ++p.things[{hit.entity.a, hit.entity.b}];
            else ++p.mapHits;
            if (hit.haveMaterial) ++p.materials[hit.material];
        }
        c.clearFrom = from;
        p.columns.push_back(c);
    }
    // The widest run of columns one can walk through side by side.
    const float step = n > 1 ? 2 * half / (n - 1) : 0;
    for (int i = 0; i < n;) {
        if (!(p.columns[i].clearFrom >= 0 && p.columns[i].clearFrom <= kStepM)) { ++i; continue; }
        int j = i;
        while (j + 1 < n && p.columns[j + 1].clearFrom >= 0 && p.columns[j + 1].clearFrom <= kStepM) ++j;
        // A clear ray at the edge has 0.12 m more beside it, up to the frame.
        const float w = (j - i) * step + (i == 0 ? 0.12f : step / 2) + (j == n - 1 ? 0.12f : step / 2);
        if (w > p.width) p.width = w, p.at = (p.columns[i].off + p.columns[j].off) / 2;
        i = j + 1;
    }
    return p;
}

// The highest single step on the way in and on the way out, following the floor through the opening every 0.15 m. The two
// ends alone do not tell a flight of steps, which one walks up, from a ledge as high, which stops one.
bool stepsThrough(Vec3 at, float nx, float ny, float off, float outZ, float& up, float& down) {
    float z = outZ;
    up = down = 0;
    for (int i = 0; i <= 16; ++i) {
        const float d = 1.2f - 0.15f * i;
        float here = 0;
        if (!floorAt(Vec3{at.x + nx * d - ny * off, at.y + ny * d + nx * off, z}, 0.95f, 1.5f, here)) return false;
        if (i) up = std::max(up, here - z), down = std::max(down, z - here);
        z = here;
    }
    return true;
}

// { at: [x, y, z] the middle of the opening's lower edge; out: [x, y] the way out; widthM; heightM }
Json opOpening(const Json& req, int, uint64_t, std::string& err) {
    Vec3 at{};
    if (!parseReqVec3(req, "at", at, err)) return {};
    const Json* o = req.get("out");
    float nx = 0, ny = 0;
    if (o && o->isArr() && o->a.size() >= 2 && o->a[0].isNum() && o->a[1].isNum()) nx = float(o->a[0].n), ny = float(o->a[1].n);
    const float l = std::sqrt(nx * nx + ny * ny);
    if (!(l > 0.01f)) { err = "world.opening: out is [x, y], the way from inside to outside"; return {}; }
    nx /= l;
    ny /= l;
    const float width = float(req.num("widthM", 1.0)), height = float(req.num("heightM", 2.2)), depth = float(req.num("depthM", 0.8));
    if (!(width >= 0.2f && width <= 60 && height >= 0.2f && height <= 60 && depth >= 0.2f && depth <= 3)) { err = "world.opening: widthM and heightM are 0.2 to 60, depthM 0.2 to 3"; return {}; }

    // The floor on both sides, near the opening and a step further.
    float in = 0, out = 0;
    bool haveIn = false, haveOut = false;
    uint32_t matOut = 0;
    for (float d : {0.6f, 1.0f, 1.5f}) {
        if (!haveIn) haveIn = floorAt(Vec3{at.x - nx * d, at.y - ny * d, at.z}, std::min(1.2f, height * 0.6f), 4.0f, in);
        if (!haveOut) haveOut = floorAt(Vec3{at.x + nx * d, at.y + ny * d, at.z}, std::min(1.2f, height * 0.6f), 4.0f, out, &matOut);
    }
    // Heights count from the floor one walks on: the higher of the two sides when they are near the opening's edge.
    float base = at.z;
    if (haveIn && std::fabs(in - at.z) < 1.0f) base = in;
    if (haveOut && std::fabs(out - at.z) < 1.0f && (base == at.z || out > base)) base = std::max(base, out);
    if (base < at.z - 1.0f || base > at.z + 1.0f) base = at.z;
    const float top = at.z + height;

    const Pass all = probe(at, nx, ny, width, base, top, depth, kProbeMap | kProbeObjects | kProbeGlass);
    const bool fits = all.width >= std::min(kBodyM, width - 0.02f);
    // Shut by a thing: what is left when only the map counts.
    Pass bare;
    const bool byThing = !fits && !all.things.empty();
    if (byThing) bare = probe(at, nx, ny, width, base, top, depth, kProbeMap);
    const bool fitsBare = byThing && bare.width >= std::min(kBodyM, width - 0.02f);
    const float step = haveIn && haveOut ? out - in : NAN;

    float up = 0, down = 0;
    const bool followed = haveIn && haveOut && (fits || fitsBare) && stepsThrough(at, nx, ny, fits ? all.at : bare.at, out, up, down);
    const bool ledge = followed && std::max(up, down) > kStepM;

    // The floor on both sides lies well under the opening's edge: a window high in a wall, however large it is.
    const bool high = haveIn && haveOut && at.z - std::max(in, out) >= 1.0f;

    std::string kind;
    if (high) {
        kind = "window";
    } else if (fits || fitsBare) {
        kind = !haveOut || !haveIn ? "opening without a floor on both sides" : std::fabs(step) > kDropM && (!followed || ledge) ? "drop" : ledge ? "step" : fits ? "doorway" : "closed";
    } else {
        // Clear above and shut below: a window (or a counter). Shut all over: a pane or a wall.
        const Pass& p = byThing ? bare : all;
        int above = 0;
        for (const Column& c : p.columns) above += c.clearFrom > kStepM && c.clearFrom < 1.5f;
        kind = above * 2 >= int(p.columns.size()) ? "window" : p.clear * 3 >= p.rays * 2 ? "narrow" : "shut";
    }

    // Room to stand a metre outside: nothing within a body's reach at chest height, all round.
    const Vec3 mid{at.x - ny * all.at, at.y + nx * all.at, 0};
    const Vec3 stand{mid.x + nx * 1.0f, mid.y + ny * 1.0f, haveOut ? out : at.z};
    int free = 0;
    for (int i = 0; i < 8 && haveOut; ++i) {
        const float a = float(i) * 0.785398f;
        RayHit h;
        bool open = true;
        for (float z : {0.5f, 1.2f})
            open = open && raycast(Vec3{stand.x, stand.y, stand.z + z}, Vec3{stand.x + std::cos(a) * 0.4f, stand.y + std::sin(a) * 0.4f, stand.z + z}, kProbeSurfaces, Ent{}, h, nullptr) && !h.hit;
        free += open;
    }
    bool known = false;
    const bool loaded = collisionLoadedAt(Vec3{at.x, at.y, at.z + 1}, &known);
    const InteriorInfo room = interiorAt(Vec3{at.x - nx * 0.8f, at.y - ny * 0.8f, base + 1.0f});

    Json things = Json::array();
    for (const auto& t : all.things) {
        const Ent e{t.first.first, t.first.second};
        if (!entityExists(e)) continue;
        uint64_t a[2] = {e.a, e.b};
        uint64_t got[16] = {};  // all 64 bits of the name: callInt gives the lower half
        const uint64_t model = rawCall(nat::kGetEntityModel, a, 2, got) == 0 ? got[0] : 0;
        things.push(Json::object().set("entity", entStr(e)).set("model", hex(model)).set("rays", t.second));
    }
    Json mats = Json::array();
    for (const auto& m : all.materials) mats.push(Json::object().set("material", hex32(m.first)).set("rays", m.second));
    Json columns = Json::array();
    for (const Column& c : all.columns) columns.push(c.clearFrom < 0 ? Json() : Json(r2(c.clearFrom)));
    Json v = Json::object().set("kind", kind).set("walkable", kind == "doorway").set("widthM", r2(all.width)).set("clearFromM", std::move(columns))
                 .set("floorInZ", haveIn ? Json(r2(in)) : Json()).set("floorOutZ", haveOut ? Json(r2(out)) : Json()).set("stepM", std::isfinite(step) ? Json(r2(step)) : Json())
                 .set("stepInM", followed ? Json(r2(up)) : Json()).set("stepOutM", followed ? Json(r2(down)) : Json())
                 .set("things", std::move(things)).set("materials", std::move(mats)).set("mapRays", all.mapHits).set("rays", all.rays + bare.rays)
                 .set("clearShare", r3(all.rays ? double(all.clear) / all.rays : 0)).set("standAt", vec3Json(stand)).set("standRoom", free)
                 .set("groundMaterial", matOut ? Json(hex32(matOut)) : Json()).set("interiorReady", room.id ? Json(room.ready) : Json()).set("collisionLoaded", known ? Json(loaded) : Json());
    std::vector<std::string> warnings;
    if (known && !loaded) warnings.push_back("collision is not loaded here yet: walls may be missing (go nearer, or wait)");
    if (room.id && !room.ready) warnings.push_back("the interior behind it is still loading");
    return envelope(warnings.empty() ? "verified" : "partial", "engine.opening", "", std::move(v), Json::object().set("method", "rays through the opening and the floor on both sides, in one frame"), warnings);
}

bool available(std::string* why) {
    if (hasNative(0x5CE1AA79C886F927ull)) return true;
    if (why) *why = "this game build has no synchronous line probe";
    return false;
}

const OpModule kOpening{"engine.opening", available, {
    {"world.opening", opOpening, "at: [x,y,z] (the middle of its lower edge); out: [x,y]; widthM; heightM; depthM?: 0.8", "rays through the opening at nine heights over its width, floor probes on both sides", false},
}, OpHooks{nullptr, nullptr, interiorUnpinAll}};

}  // namespace
}  // namespace ks
