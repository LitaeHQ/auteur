// Auteur - How big the game believes one entity is (build 1794606036): the box it leaves things out of the picture by.
//
// Every entity's box in the world is its model's box turned and moved with it (0x04F2B110). The size factor of
// _SET_OBJECT_SCALE is not in it: that lies in the fourth column of the entity's matrix (+0x5C and +0x6C, kept as
// factor - 1), which only the drawing reads. So something drawn larger than its model, by its scale or because it holds
// a shape of our own (mcp/lang/modules/mesh.mjs), is left out as soon as the model's own small box is out of the picture.
//
// The game has a part for entities whose box is not their model's: a "box" component of one entity, which 0x04F2B280 asks
// for before it takes the model's. bounds.set gives an entity that component, made and destroyed by the game's own
// manager, with the box asked for. Other entities of the model keep theirs, and it goes when the entity goes.
#include "engine/builds/b1794606036.h"
#include "engine/perception.h"
#include "engine/pools.h"
#include "engine/scale.h"

#include <algorithm>
#include <cmath>
#include <type_traits>

namespace ks {
namespace {


constexpr AdrOf kEntityResolveRva = adr::entity_resolve;  // CEntity*(const Ref16*)
constexpr AdrOf kFindBoxRva = adr::box_find;        // BoxComponent*(uint32 entity handle), null when it has none
constexpr AdrOf kTypesRva = adr::ecs_types;          // per entity type 0x238 bytes; managers at +8, box column at +0x4A
constexpr uint32_t kTypeStride = 0x238, kTypeManagersOff = 0x08, kTypeColumnsOff = 0x14, kTypeBoxOff = 0x4A;

constexpr FldOf kEntHandleOff = fld::entity_number;
constexpr FldOf kEntScaleZOff = fld::entity_scale_z;
constexpr FldOf kEntScaleXyOff = fld::entity_scale_xy;
constexpr FldOf kEntDrawOff = fld::entity_draw_data;
constexpr FldOf kEntInfoOff = fld::entity_model_info;
constexpr uint32_t kEntPhysicsOff = 0x38, kPhysicsScaleOff = 0x6C;
constexpr FldOf kEntFlagsOff = fld::entity_flags;  // the physics record keeps factor - 1 in its own matrix
constexpr uint32_t kInfoMinOff = 0x30, kInfoMaxOff = 0x40;
constexpr uint32_t kBoxOwnerOff = 0x08, kBoxMinOff = 0x20, kBoxMaxOff = 0x30, kBoxSphereOff = 0x40;
constexpr FldOf kDrawRadiusOff = fld::draw_radius;
constexpr FldOf kVtWorldBox = fld::entity_world_box;
constexpr FldOf kVtUpdateWorld = fld::entity_update_world;  // of the entity
constexpr uint32_t kVtCreate = 0x08, kVtDestroy = 0x10;          // of the component's manager

constexpr uint64_t kNatSetLodDist = 0x58378840A04BF80Full;  // SET_ENTITY_LOD_DIST(entity, metres)
constexpr uint64_t kNatGetLodDist = 0xD56B797C20DBF2F3ull;  // GET_ENTITY_LOD_DIST(entity) -> int

bool available(std::string* why) {
    static int state = 0;
    static std::string reason;
    if (simAdapter()) {
        if (why) *why = "the simulator draws nothing";
        return false;
    }
    if (!state) {
        state = buildHas(GamePart::size, &reason) ? 1 : -1;
    }
    if (state < 0 && why) *why = reason;
    return state > 0;
}

// ---- Calls into the game, each inside its own guard ------------------------------------------
uint64_t sehResolve(uint64_t fn, uint64_t a, uint64_t b) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try { return reinterpret_cast<uint64_t(__fastcall*)(const void*)>(fn)(ref); } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
uint64_t sehFind(uint64_t fn, uint32_t handle) {
    __try { return reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(fn)(handle); } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
bool sehCreate(uint64_t fn, uint64_t manager, uint64_t ent, uint32_t handle) {
    __try { reinterpret_cast<uint64_t(__fastcall*)(uint64_t, uint64_t, uint32_t, uint64_t)>(fn)(manager, ent, handle, 0); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
bool sehDestroy(uint64_t fn, uint64_t manager, uint32_t handle, uint64_t box) {
    __try { reinterpret_cast<void(__fastcall*)(uint64_t, uint32_t, uint64_t)>(fn)(manager, handle, box); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
bool sehUpdate(uint64_t fn, uint64_t ent) {
    __try { reinterpret_cast<void(__fastcall*)(uint64_t)>(fn)(ent); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
bool sehWorldBox(uint64_t fn, uint64_t ent, float* out8) {
    __try { reinterpret_cast<void*(__fastcall*)(uint64_t, float*)>(fn)(ent, out8); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
bool sehStore(uint64_t at, const float* v, size_t n) {
    __try { std::memcpy(reinterpret_cast<void*>(at), v, n * 4); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}

// The lock every native works under (the scale's own setter too: 0x04C17500 takes it, and has let it go when it returns).
// Boxes are made and destroyed under it here, so no native on another thread finds an entity between two states; the same
// thread may take it again. The game's own threads that fit boxes to a moving body (0x03E6C140) do not ask for it: they
// skip a box that is gone, and the store gives memory back later, not in the destroy itself (0x00189080).
bool sehLock(bool take) {
    const uint64_t base = gameBaseAddr();
    __try {
        reinterpret_cast<void(__fastcall*)(uint64_t)>(base + (take ? adr::lock_acquire : adr::lock_release))(base + adr::native_lock);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
struct Held {
    const bool taken = sehLock(true);
    Held() = default;
    Held(const Held&) = delete;
    ~Held() { if (taken) sehLock(false); }
};

bool inImage(uint64_t p) { return p >= gameBaseAddr() && p < gameBaseAddr() + b1794606036::kImageSize; }

struct Body {
    uint64_t ptr = 0, vt = 0, info = 0, box = 0;  // box: its own component, 0 when it has none
    uint32_t handle = 0;
    float scaleXy = 1, scaleZ = 1;
    float modelMin[4] = {}, modelMax[4] = {};
};
bool bodyOf(Ent e, Body& b, std::string& why) {
    const uint64_t base = gameBaseAddr();
    b.ptr = sehResolve(base + kEntityResolveRva, e.a, e.b);
    uint8_t head[0xA0] = {};
    if (!b.ptr || !readMem(b.ptr, head, sizeof head)) { why = "the entity could not be read"; return false; }
    std::memcpy(&b.vt, head, 8);
    std::memcpy(&b.info, head + kEntInfoOff, 8);
    std::memcpy(&b.scaleXy, head + kEntScaleXyOff, 4);
    std::memcpy(&b.scaleZ, head + kEntScaleZOff, 4);
    std::memcpy(&b.handle, head + kEntHandleOff, 4);
    b.scaleXy += 1;
    b.scaleZ += 1;
    if (!inImage(b.vt) || !readMem(b.info + kInfoMinOff, b.modelMin, 16) || !readMem(b.info + kInfoMaxOff, b.modelMax, 16)) { why = "the entity's model record could not be read"; return false; }
    b.box = sehFind(base + kFindBoxRva, b.handle);
    return true;
}

// The manager of the box component for this kind of entity; 0 when the kind has none.
uint64_t managerOf(uint32_t handle) {
    const uint64_t type = gameBaseAddr() + kTypesRva + uint64_t((handle >> 17) & 31) * kTypeStride;
    uint32_t columns = 0;
    uint8_t slot = 0xFF;
    uint64_t managers = 0, manager = 0;
    if (!readMem(type + kTypeColumnsOff, &columns, 4) || !columns || !readMem(type + kTypeBoxOff, &slot, 1) || slot == 0xFF) return 0;
    if (!readMem(type + kTypeManagersOff, &managers, 8) || !readMem(managers + uint64_t(slot) * 8, &manager, 8)) return 0;
    return manager;
}
uint64_t methodOf(uint64_t object, uint32_t off) {
    uint64_t vt = 0, fn = 0;
    return readMem(object, &vt, 8) && inImage(vt) && readMem(vt + off, &fn, 8) && inImage(fn) ? fn : 0;
}

Json vec(const float* v) { return Json::array().push(double(v[0])).push(double(v[1])).push(double(v[2])); }

// The collision's factor, from the physics record's own matrix; 0 when it is not kept there.
float solidOf(const Body& b) {
    // Only a prop with this flag keeps the factor there (as the setter, 0x03AF97E0, asks through 0x04E258F0). For another
    // (a sofa, a toilet) the setter makes its collision anew at the new size and writes no factor: rays tell, not this.
    uint8_t flags = 0;
    if (!readMem(b.ptr + kEntFlagsOff, &flags, 1) || !(flags & 0x10)) return 0;
    uint64_t body = 0;
    float factor = 0;
    return readMem(b.ptr + kEntPhysicsOff, &body, 8) && body && readMem(body + kPhysicsScaleOff, &factor, 4) ? factor + 1 : 0;
}

Json describe(const Body& b) {
    Json out = Json::object();
    const float solid = solidOf(b);
    out.set("solidScale", solid ? Json(double(solid)) : Json());
    out.set("scale", Json::array().push(double(b.scaleXy)).push(double(b.scaleZ))).set("own", b.box != 0);
    out.set("model", Json::object().set("min", vec(b.modelMin)).set("max", vec(b.modelMax)));
    float v[4] = {}, w[4] = {};
    if (b.box && readMem(b.box + kBoxMinOff, v, 16) && readMem(b.box + kBoxMaxOff, w, 16)) out.set("box", Json::object().set("min", vec(v)).set("max", vec(w)));
    alignas(32) float world[8] = {};
    const uint64_t fn = methodOf(b.ptr, kVtWorldBox);
    if (fn && sehWorldBox(fn, b.ptr, world)) out.set("world", Json::object().set("min", vec(world)).set("max", vec(world + 4)));
    uint64_t draw = 0;
    float radius = 0;
    if (readMem(b.ptr + kEntDrawOff, &draw, 8) && draw && kDrawRadiusOff.known() && readMem(draw + kDrawRadiusOff, &radius, 4)) out.set("drawRadiusM", double(radius));
    return out;
}

// What was asked for each entity: its box as if unscaled, and the draw distance it had before Auteur changed it.
struct Asked {
    Ent ent{};         // none: the place is free
    bool own = false;  // a box from bounds.set (a shape of our own); else the model's
    float mn[3] = {}, mx[3] = {};
    int64_t distance = -1;
    // Props have a box from the game itself, made from their collision (all nineteen tried): it comes back at scale 1.
    bool seen = false, had = false;
    float hadMin[4] = {}, hadMax[4] = {}, hadBall[4] = {};
};
static_assert(std::is_trivially_copyable_v<Asked>, "it is kept as plain bytes");

// The originals have to outlast this module: after a reload of the plugins the prop still has its grown box and draw
// distance, and whoever took those for the originals could never put it back. So they lie in a named piece of memory of
// the game's process, whose handle stays open on purpose: the next module finds it by name, and it goes with the process.
constexpr uint32_t kMostAsked = 2048;
struct Kept {
    uint64_t shape;  // of the layout: a module with another one starts afresh instead of misreading it
    Asked at[kMostAsked];
};
constexpr uint64_t kKeptShape = (uint64_t(1) << 32) | sizeof(Asked);
Asked* kept() {
    static Asked* places = [] {
        const std::wstring name = L"Local\\AuteurScale-" + std::to_wstring(GetCurrentProcessId()) + L"-" + std::to_wstring(kKeptShape);
        const HANDLE map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(Kept), name.c_str());
        Kept* all = map ? static_cast<Kept*>(MapViewOfFile(map, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(Kept))) : nullptr;
        if (all && all->shape != kKeptShape) {
            for (Asked& a : all->at) a = Asked{};
            all->shape = kKeptShape;
        }
        return all ? all->at : nullptr;
    }();
    return places;
}
Asked* askedOf(Ent e) {
    Asked* all = kept();
    for (uint32_t i = 0; all && i < kMostAsked; ++i) if (all[i].ent == e) return all + i;
    return nullptr;
}
// The entity's place, a new one when it has none; null when every place belongs to something that still exists.
// Things that are gone lose theirs first, so that nothing new under an old handle inherits it.
Asked* placeFor(Ent e, std::string& why) {
    Asked* all = kept();
    for (uint32_t i = 0; all && i < kMostAsked; ++i) if (all[i].ent.valid() && !entityExists(all[i].ent)) all[i] = Asked{};
    if (Asked* a = askedOf(e)) return a;
    for (uint32_t i = 0; all && i < kMostAsked; ++i) {
        if (all[i].ent.valid()) continue;
        all[i].ent = e;
        return all + i;
    }
    why = all ? std::to_string(kMostAsked) + " things have a size or box of their own already: delete some, or put them back to scale 1" : "there is no memory to keep its own size in";
    return nullptr;
}

// Remembers, before the first change, the box the game itself gave the entity. Call before anything is written.
void remember(Asked& a, const Body& b) {
    if (a.seen) return;
    a.seen = true;
    a.had = b.box && readMem(b.box + kBoxMinOff, a.hadMin, 16) && readMem(b.box + kBoxMaxOff, a.hadMax, 16) && readMem(b.box + kBoxSphereOff, a.hadBall, 16);
}

// Makes the entity's box what is drawn: the unscaled box times its scale. At scale 1 without a box of its own the
// component goes, and the model's box holds again. false + why when it did not take.
bool fit(Ent e, Body& b, std::string& why, bool bare = false) {
    const Asked* asked = askedOf(e);
    const bool own = asked && asked->own;
    const bool plain = bare || !own && std::fabs(b.scaleXy - 1) < 1e-4f && std::fabs(b.scaleZ - 1) < 1e-4f;  // bare: whatever the scale
    const uint64_t update = methodOf(b.ptr, kVtUpdateWorld), manager = managerOf(b.handle);
    if (!manager || !update) { why = "the game keeps no box of its own for this kind of entity (type " + std::to_string((b.handle >> 17) & 31) + ")"; return false; }
    if (plain && !bare && asked && asked->had) {
        const uint64_t fn = methodOf(manager, kVtCreate);
        const Asked& was = *asked;
        if (!b.box && (!fn || !sehCreate(fn, manager, b.ptr, b.handle) || !(b.box = sehFind(gameBaseAddr() + kFindBoxRva, b.handle)))) { why = "the game made no box for this entity"; return false; }
        if (!sehStore(b.box + kBoxMinOff, was.hadMin, 4) || !sehStore(b.box + kBoxMaxOff, was.hadMax, 4) || !sehStore(b.box + kBoxSphereOff, was.hadBall, 4)) { why = "the box could not be written"; return false; }
        if (!sehUpdate(update, b.ptr)) { why = "the game did not take the new box into the world"; return false; }
        return bodyOf(e, b, why) && b.box;
    }
    if (plain) {
        const uint64_t fn = methodOf(manager, kVtDestroy);
        if (b.box && (!fn || !sehDestroy(fn, manager, b.handle, b.box))) { why = "the game would not take the box away"; return false; }
    } else {
        const uint64_t fn = methodOf(manager, kVtCreate);
        if (!b.box && (!fn || !sehCreate(fn, manager, b.ptr, b.handle) || !(b.box = sehFind(gameBaseAddr() + kFindBoxRva, b.handle)))) { why = "the game made no box for this entity"; return false; }
        uint64_t owner = 0;
        if (!readMem(b.box + kBoxOwnerOff, &owner, 8) || (owner & ~15ull) != b.ptr) { why = "the box found is another entity's"; return false; }
        const float *lo = own ? asked->mn : b.modelMin, *hi = own ? asked->mx : b.modelMax, by[3] = {b.scaleXy, b.scaleXy, b.scaleZ};
        float mn[4] = {}, mx[4] = {}, ball[4] = {}, sum = 0;
        for (int k = 0; k < 3; ++k) {
            mn[k] = lo[k] * by[k];
            mx[k] = hi[k] * by[k];
            ball[k] = (mn[k] + mx[k]) / 2;
            sum += (mx[k] - mn[k]) * (mx[k] - mn[k]);
        }
        ball[3] = std::sqrt(sum) / 2;
        if (!sehStore(b.box + kBoxMinOff, mn, 4) || !sehStore(b.box + kBoxMaxOff, mx, 4) || !sehStore(b.box + kBoxSphereOff, ball, 4)) { why = "the box could not be written"; return false; }
        float seen[4] = {}, seen2[4] = {};
        if (!readMem(b.box + kBoxMinOff, seen, 16) || !readMem(b.box + kBoxMaxOff, seen2, 16) || std::memcmp(seen, mn, 12) || std::memcmp(seen2, mx, 12)) { why = "the box read back is not the one written"; return false; }
    }
    if (!sehUpdate(update, b.ptr)) { why = "the game did not take the new box into the world"; return false; }
    return bodyOf(e, b, why) && (!plain || !b.box);
}

Json opBoundsGet(const Json& req, int, uint64_t, std::string& err) {
    Ent e;
    Body b;
    std::string why;
    if (!parseReqEnt(req, "entity", e, err)) return {};
    const Held held;
    if (!bodyOf(e, b, why)) return envelope("failed", "engine.bounds", entStr(e), {}, {}, {}, why);
    return envelope("verified", "engine.bounds", entStr(e), describe(b), Json::object().set("method", "the entity's own records, and the game's function for its box in the world"));
}

// { entity, min, max }: metres in the entity's own axes at scale 1, for one that draws something else than its model; or
// { entity, reset: true }: its model's box again; or { entity, bare: true }: the model's box without its scale, as the game
// has it by itself, to see what that does. Its scale is multiplied in, now and whenever it changes.
Json opBoundsSet(const Json& req, int, uint64_t, std::string& err) {
    Ent e;
    Body b;
    std::string why;
    if (!parseReqEnt(req, "entity", e, err)) return {};
    const bool bare = req.boolean("bare", false), reset = bare || req.boolean("reset", false);
    Vec3 lo{}, hi{};
    if (!reset && (!parseReqVec3(req, "min", lo, err) || !parseReqVec3(req, "max", hi, err))) return {};
    const float size[3] = {hi.x - lo.x, hi.y - lo.y, hi.z - lo.z};
    if (!reset) for (float s : size) if (!(s >= 0 && s < 4000)) { err = "bounds.set: min must lie under max, at most 4000 m apart"; return {}; }
    const Held held;
    if (!bodyOf(e, b, why)) return envelope("failed", "engine.bounds", entStr(e), {}, {}, {}, why);
    Json before = describe(b);
    Asked* place = placeFor(e, why);
    if (!place) return envelope("failed", "engine.bounds", entStr(e), {}, {}, {}, why);
    Asked& a = *place;
    remember(a, b);
    a.own = !reset;
    const float mn[3] = {lo.x, lo.y, lo.z}, mx[3] = {hi.x, hi.y, hi.z};
    std::memcpy(a.mn, mn, 12);
    std::memcpy(a.mx, mx, 12);
    const bool ok = fit(e, b, why, bare);
    return envelope(ok ? "verified" : "failed", "engine.bounds", entStr(e), Json::object().set("before", std::move(before)).set("now", describe(b)),
                    Json::object().set("method", "the box component read back, and the box in the world the game makes of it"), {}, why);
}

const OpModule kBounds{"engine.bounds", available, {
    {"bounds.get", opBoundsGet, "entity: handle", "read from the entity's records", false},
    {"bounds.set", opBoundsSet, "entity: handle; min, max: [x,y,z] metres in its own axes at scale 1; or reset: true; or bare: true", "the box read back", false},
}};

}  // namespace

// After the entity's scale was set: its box, and how far off it is drawn, grow with it. See scale.h.
bool scaleFollowed(Ent e, float scale, std::string* why) {
    std::string reason;
    Body b;
    if (!available(&reason)) { if (why) *why = reason; return false; }
    const Held held;
    if (!bodyOf(e, b, reason)) { if (why) *why = reason; return false; }
    // The game scales objects only: a person or a car keeps its size, so its draw distance and box stay as they are too.
    if (std::fabs(b.scaleXy - scale) > 1e-3f * scale) { if (why) *why = "the game did not take the scale"; return false; }
    Asked* place = placeFor(e, reason);
    if (!place) { if (why) *why = reason; return false; }
    Asked& a = *place;
    remember(a, b);
    uint64_t get[2] = {e.a, e.b};
    if (a.distance < 0) callInt(kNatGetLodDist, get, 2, &a.distance);
    if (a.distance > 0) {
        const uint64_t set[3] = {e.a, e.b, uint64_t(std::min<int64_t>(3000, int64_t(double(a.distance) * std::max(1.0f, scale))))};
        callVoid(kNatSetLodDist, set, 3);
    }
    const bool ok = fit(e, b, reason);
    if (ok && scale == 1 && !a.own) a = Asked{};  // all is as it was: nothing left to remember
    if (why) *why = reason;
    return ok;
}

bool scaleRead(Ent e, float& drawn, float& solid) {
    std::string why;
    Body b;
    if (!available(&why)) return false;
    const Held held;
    if (!bodyOf(e, b, why)) return false;
    drawn = b.scaleXy;
    solid = solidOf(b);
    return true;
}

}  // namespace ks
