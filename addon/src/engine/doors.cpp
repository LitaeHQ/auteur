// Auteur - The doors of buildings: which there are near a point, and their state (build 1794606036).
//
// The game keeps a record for every door that is loaded: its 64-bit id (what the door natives take), the object that
// swings, whether it is locked, broken or stuck, how far it stands open and how far it is on its way to. The natives
// answer for one door whose id is known; no native gives the doors near a place. The records do. They live in a pool of
// the shape the entity pools have, so they are read the same way: guarded copies, each checked, nothing written.
//
// Opening, closing and locking go through the natives (mcp/lang/modules/doors.mjs). _GET_DOOR_FROM_HASH is not for
// looking around: it makes a record for a door that has none, and the pool's end stops the game.
#include "engine/builds/b1794606036.h"
#include "engine/perception.h"
#include "engine/pools.h"

#include <algorithm>
#include <cmath>
#include <unordered_map>

namespace ks {
namespace {


constexpr AdrOf kDoorPoolRva = adr::door_pool;     // Pool* of door records
constexpr uint32_t kDoorStride = 304;
constexpr AdrOf kHashBucketsRva = adr::door_buckets;  // Node** by hash % count; Node { u32 hash, u64 id at +8, Node* next at +0x10 }
constexpr AdrOf kHashCountRva = adr::door_bucket_count;    // u16 count

// The record.
constexpr uint32_t kDoorIdOff = 0x10;
constexpr FldOf kDoorTargetOff = fld::door_target;
constexpr FldOf kDoorSwingOff = fld::door_swing;
constexpr FldOf kDoorRatioOff = fld::door_ratio;
constexpr FldOf kDoorAutoOff = fld::door_auto;
constexpr FldOf kDoorRequestsOff = fld::door_requests;
constexpr FldOf kDoorRulesOff = fld::door_rules;
constexpr FldOf kDoorFlagsOff = fld::door_flags;
constexpr FldOf kDoorObjectOff = fld::door_object;
constexpr int kDoorLevels = 5;  // the flags as asked for: level 4 wins over 3, and so on; each { mask, values }

// Bits of kDoorFlagsOff, as the natives that ask for them test them.
constexpr uint32_t kLocked = 0x1, kBreachable = 0x40, kBarred = 0x400, kBroken = 0x80000, kInUse = 0x100000, kStuck = 0x200000,
                   kUnlockOverride = 0x800000, kPhysics = 0x1000000;

bool available(std::string* why) {
    static int state = 0;
    static std::string reason;
    if (simAdapter()) {
        if (why) *why = "the simulator has no buildings with doors";
        return false;
    }
    if (!state) {
        state = poolsAvailable(&reason) && buildHas(GamePart::doors, &reason) ? 1 : -1;
    }
    if (state < 0 && why) *why = reason;
    return state > 0;
}

float half(uint16_t h) {
    const int e = (h >> 10) & 31, m = h & 1023;
    const float v = e == 0 ? std::ldexp(float(m), -24) : e == 31 ? NAN : std::ldexp(float(m + 1024), e - 25);
    return h & 0x8000 ? -v : v;
}

double r3(double v) { return std::round(v * 1000.0) / 1000.0; }

struct Door {
    uint8_t raw[kDoorStride];
    template <class T> T at(uint32_t off) const {
        T v{};
        std::memcpy(&v, raw + off, sizeof v);
        return v;
    }
    uint64_t id() const { return at<uint64_t>(kDoorIdOff); }
    uint32_t object() const { return at<uint32_t>(kDoorObjectOff); }
    uint32_t flags() const { return at<uint32_t>(kDoorFlagsOff); }
    double ratio(uint32_t off) const { return r3(half(at<uint16_t>(off))); }
};

bool loadDoors(std::vector<Door>& out, uint32_t& capacity, std::string& err) {
    std::vector<uint64_t> at;
    const char* why = "";
    if (!poolElements(kDoorPoolRva, kDoorStride, at, &capacity, &why)) {
        err = std::string("the doors can't be read: ") + why;
        return false;
    }
    out.clear();
    out.reserve(at.size());
    for (uint64_t p : at) {
        Door d;
        if (readMem(p, d.raw, sizeof d.raw) && d.id()) out.push_back(d);
    }
    return true;
}

// The hash a door is known by in the game's scripts, for the doors that have one. The table is the map's: read once.
const std::unordered_map<uint64_t, uint32_t>& doorHashes() {
    static std::unordered_map<uint64_t, uint32_t> names;
    if (!names.empty()) return names;
    uint64_t buckets = 0;
    uint16_t count = 0;
    if (!readMem(gameBaseAddr() + kHashBucketsRva, &buckets, 8) || !readMem(gameBaseAddr() + kHashCountRva, &count, 2) || !buckets || !count) return names;
    std::vector<uint64_t> head(count);
    if (!readMem(buckets, head.data(), size_t(count) * 8)) return names;
    for (uint64_t node : head) {
        for (int guard = 0; node && guard < 64; ++guard) {
            uint8_t raw[0x18];
            if (!readMem(node, raw, sizeof raw)) break;
            uint32_t hash = 0;
            uint64_t id = 0;
            std::memcpy(&hash, raw, 4);
            std::memcpy(&id, raw + 8, 8);
            std::memcpy(&node, raw + 0x10, 8);
            if (id) names[id] = hash;
        }
    }
    return names;
}

// The middle of the leaf as it stands (a hinged door's own position is its hinge), and its size: width, thickness, height.
bool leafOf(Ent e, uint64_t model, Vec3& middle, Vec3& size) {
    alignas(16) float lo[4] = {}, hi[4] = {};
    const uint64_t a[3] = {model, reinterpret_cast<uint64_t>(lo), reinterpret_cast<uint64_t>(hi)};
    if (!model || !e.valid() || !callVoid(b1794606036::nat::kGetModelDimensions, a, 3)) return false;
    size = Vec3{hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]};
    if (!(size.x > 0.05f && size.x < 60 && size.z > 0.05f && size.z < 60)) return false;
    uint64_t c0 = 0, c1 = 0;
    packVec3(Vec3{(hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2, (hi[2] + lo[2]) / 2}, c0, c1);
    const uint64_t b[4] = {e.a, e.b, c0, c1};
    return callVec3(b1794606036::nat::kGetOffsetFromEntityInWorldCoords, b, 4, &middle);
}

Json doorJson(const Door& d, const PoolObject* o, const Vec3* from) {
    const uint32_t f = d.flags();
    Json j = Json::object().set("id", hex(d.id()));
    const auto& names = doorHashes();
    const auto name = names.find(d.id());
    j.set("hash", name == names.end() ? Json() : Json(hex32(name->second)));
    if (o) {
        j.set("entity", o->ref.valid() ? Json(entStr(o->ref)) : Json()).set("model", hex(o->model)).set("pos", vec3Json(o->pos));
        Vec3 middle{}, size{};
        if (leafOf(o->ref, o->model, middle, size)) j.set("middle", vec3Json(middle)).set("sizeM", Json::array().push(r3(size.x)).push(r3(size.y)).push(r3(size.z)));
        if (from) j.set("distanceM", r3(std::sqrt((o->pos.x - from->x) * (o->pos.x - from->x) + (o->pos.y - from->y) * (o->pos.y - from->y) + (o->pos.z - from->z) * (o->pos.z - from->z))));
    }
    j.set("loaded", o != nullptr);
    j.set("ratio", d.ratio(kDoorRatioOff)).set("swing", d.ratio(kDoorSwingOff)).set("target", d.ratio(kDoorTargetOff)).set("automaticM", d.ratio(kDoorAutoOff));
    // The same tests as _IS_LOCKED_DOOR, _IS_BROKEN_DOOR, _IS_STUCK_DOOR, _IS_BREACHABLE_DOOR, _IS_BARRED_DOOR and _IS_PED_USING_DOOR.
    const bool broken = (f & (kBroken | kStuck)) == kBroken;
    j.set("locked", (f & kLocked) != 0 && !broken).set("broken", broken).set("stuck", (f & kStuck) != 0).set("breachable", (f & (kStuck | kBreachable)) == kBreachable)
        .set("barred", (f & (kStuck | kBarred)) == kBarred).set("inUse", (f & kInUse) != 0);
    j.set("flags", hex32(f)).set("rules", kDoorRulesOff.known() ? Json(hex32(d.at<uint32_t>(kDoorRulesOff))) : Json());
    Json levels = Json::array();
    for (int i = 0; i < kDoorLevels; ++i) {
        const uint32_t mask = d.at<uint32_t>(kDoorRequestsOff + i * 8), values = d.at<uint32_t>(kDoorRequestsOff + i * 8 + 4);
        if (mask) levels.push(Json::object().set("level", i).set("mask", hex32(mask)).set("values", hex32(values & mask)));
    }
    if (!levels.a.empty()) j.set("requests", std::move(levels));
    return j;
}

// { center: [x, y, z], radius?: 30, max?: 64 } the loaded doors near a point, or { ids: ["0x..."] } these doors.
Json opDoorList(const Json& req, int, uint64_t, std::string& err) {
    const double t0 = nowMs();
    std::vector<Door> doors;
    uint32_t capacity = 0;
    if (!loadDoors(doors, capacity, err)) return {};
    Json out = Json::array();
    const Json* ids = req.get("ids");
    if (ids && ids->isArr()) {
        for (const Json& want : ids->a) {
            const uint64_t id = want.isStr() ? std::strtoull(want.s.c_str(), nullptr, 16) : 0;
            const auto it = std::find_if(doors.begin(), doors.end(), [&](const Door& d) { return id && d.id() == id; });
            if (it == doors.end()) { out.push(Json()); continue; }
            PoolObject o;
            const bool have = objectOfPoolHandle(it->object(), true, o);
            out.push(doorJson(*it, have ? &o : nullptr, nullptr));
        }
        return envelope("verified", "engine.doors", "", Json::object().set("doors", std::move(out)).set("ms", r3(nowMs() - t0)), Json::object().set("method", "the game's door records"));
    }
    Vec3 center{};
    if (!parseReqVec3(req, "center", center, err)) return {};
    const float radius = float(std::clamp(req.num("radius", 30.0), 0.5, 2000.0));
    const size_t max = size_t(std::clamp(req.num("max", 64.0), 1.0, 512.0));
    struct Near { const Door* door; PoolObject object; float dist; };
    std::vector<Near> hits;
    int loaded = 0;
    for (const Door& d : doors) {
        PoolObject o;
        if (!objectOfPoolHandle(d.object(), false, o)) continue;
        ++loaded;
        const float dist = std::sqrt((o.pos.x - center.x) * (o.pos.x - center.x) + (o.pos.y - center.y) * (o.pos.y - center.y) + (o.pos.z - center.z) * (o.pos.z - center.z));
        if (dist <= radius) hits.push_back({&d, o, dist});
    }
    std::sort(hits.begin(), hits.end(), [](const Near& a, const Near& b) { return a.dist < b.dist; });
    const size_t found = hits.size();
    if (hits.size() > max) hits.resize(max);
    for (Near& n : hits) {
        if (!n.object.ref.valid()) objectOfPoolHandle(n.door->object(), true, n.object);
        out.push(doorJson(*n.door, &n.object, &center));
    }
    return envelope("verified", "engine.doors", "",
                    Json::object().set("doors", std::move(out)).set("found", double(found)).set("loadedObjects", loaded).set("records", double(doors.size()))
                        .set("capacity", capacity).set("ms", r3(nowMs() - t0)),
                    Json::object().set("method", "the game's door records and the objects they hold"));
}

// ---- Changing one ---------------------------------------------------------------------------
constexpr uint64_t kNatRequestFlags = 0x395269F19E3F424Eull;  // _REQUEST_SET_DOOR_FLAGS(door, scripted, mask, values, drop)
constexpr uint64_t kNatClearRequest = 0xADC134C21B0AB75Dull;  // _CLEAR_DOOR_FLAGS_REQUEST(door, scripted)
constexpr uint64_t kNatOpenRatio = 0xD86113579EC79365ull;     // _SET_DOOR_OPEN_RATIO(door, ratio, instant, 2)
constexpr uint64_t kNatRatioAway = 0x3A20BEF482A4EB87ull;     // _SET_DOOR_RATIO_AWAY_FROM_POSITION(door, ratio, instant, pos, 2)
constexpr uint64_t kNatRatioToward = 0x5FADB2F0AE3EEE7Dull;   // _SET_DOOR_RATIO_TOWARDS_POSITION(door, ratio, instant, pos, 2)
constexpr uint64_t kNatAutoDistance = 0xDD9AF6E8DA22B212ull;  // _SET_DOOR_AUTOMATIC_DISTANCE(door, metres)

// The doors Auteur changed: given back to the game when the addon unloads, or on door.release.
std::unordered_map<uint64_t, bool> g_changed;

uint64_t cellF(float f) {
    uint32_t u = 0;
    std::memcpy(&u, &f, 4);
    return u;
}

bool giveBack(uint64_t id, bool shut) {
    const uint64_t clear[2] = {id, 1};
    bool ok = callVoid(kNatClearRequest, clear, 2);
    if (shut) {
        const uint64_t close[4] = {id, cellF(0), 0, 2};
        ok = callVoid(kNatOpenRatio, close, 4) && ok;
    }
    return ok;
}

const Door* findDoor(const std::vector<Door>& doors, uint64_t id) {
    const auto it = std::find_if(doors.begin(), doors.end(), [&](const Door& d) { return id && d.id() == id; });
    return it == doors.end() ? nullptr : &*it;
}

// { door: id, open?: -1..1 (0 shuts it), awayFrom? | toward?: [x, y, z], instant?, hold?: true, lock?: bool, automaticM? }
Json opDoorSet(const Json& req, int, uint64_t, std::string& err) {
    const Json* idJson = req.get("door");
    const uint64_t id = idJson && idJson->isStr() ? std::strtoull(idJson->s.c_str(), nullptr, 16) : 0;
    std::vector<Door> doors;
    uint32_t capacity = 0;
    if (!loadDoors(doors, capacity, err)) return {};
    const Door* d = findDoor(doors, id);
    if (!d) { err = "door.set: no door with that id is loaded (doors are there only around the player)"; return {}; }
    const Json* open = req.get("open");
    const Json* lock = req.get("lock");
    const Json* autoM = req.get("automaticM");
    if (open && !(open->isNum() && std::fabs(open->n) <= 1)) { err = "door.set: open is -1 to 1 (0 shuts it)"; return {}; }
    if (autoM && !(autoM->isNum() && autoM->n >= 0 && autoM->n <= 100)) { err = "door.set: automaticM is 0 to 100"; return {}; }
    const bool wide = open && std::fabs(open->n) > 0.001, wasLocked = (d->flags() & kLocked) != 0, hold = req.boolean("hold", true), instant = req.boolean("instant", false);
    // A door the engine moves by itself swings shut two seconds after it was opened: what is held open is taken off that.
    // A shut one is given to it again. A locked door does not move: opening one unlocks it, unless lock says otherwise.
    uint32_t mask = 0, values = 0, drop = 0;
    const bool wantLock = req.boolean("lock", false);
    if (lock) mask |= kLocked, values |= wantLock ? kLocked : 0;
    else if (wide && wasLocked) mask |= kLocked;
    if (wide && hold) mask |= kPhysics;
    else if (open) drop |= kPhysics;
    bool ok = true;
    if (mask || drop) {
        const uint64_t a[5] = {id, 1, mask, values, drop};
        ok = callVoid(kNatRequestFlags, a, 5);
        g_changed[id] = true;
    }
    if (ok && open) {
        Vec3 from{};
        const bool away = req.get("awayFrom") != nullptr, toward = req.get("toward") != nullptr;
        if (wide && (away || toward)) {
            if (!parseReqVec3(req, away ? "awayFrom" : "toward", from, err)) return {};
            // A script vector is one cell of 16 bytes here: the native reads it as two.
            uint64_t v[2] = {0, 0};
            const float f[4] = {from.x, from.y, from.z, 0};
            std::memcpy(v, f, 16);
            const uint64_t a[6] = {id, cellF(float(std::fabs(open->n))), uint64_t(instant), v[0], v[1], 2};
            ok = callVoid(away ? kNatRatioAway : kNatRatioToward, a, 6);
        } else {
            const uint64_t a[4] = {id, cellF(float(open->n)), uint64_t(instant), 2};
            ok = callVoid(kNatOpenRatio, a, 4);
        }
        g_changed[id] = true;
    }
    if (ok && autoM) {
        const uint64_t a[2] = {id, cellF(float(autoM->n))};
        ok = callVoid(kNatAutoDistance, a, 2);
        g_changed[id] = true;
    }
    if (!ok) { err = "door.set: the game refused the call"; return {}; }
    if (!loadDoors(doors, capacity, err)) return {};
    d = findDoor(doors, id);
    if (!d) { err = "door.set: the door went away"; return {}; }
    PoolObject o;
    const bool have = objectOfPoolHandle(d->object(), true, o);
    // What takes effect at once is read back here; the swing takes seconds and is followed with door.list.
    const bool lockOk = !lock || ((d->flags() & kLocked) != 0) == wantLock;
    const bool done = lockOk && (!open || instant);
    return envelope(!lockOk ? "failed" : done ? "verified" : "dispatched", "engine.doors", hex(id), Json::object().set("door", doorJson(*d, have ? &o : nullptr, nullptr)).set("wasLocked", wasLocked),
                    Json::object().set("method", "the door's own record after the call"));
}

// { door: id } or { all: true }: what Auteur asked of the door is taken back and it shuts; the game's own rules hold again.
Json opDoorRelease(const Json& req, int, uint64_t, std::string& err) {
    std::vector<uint64_t> ids;
    if (req.boolean("all", false)) for (const auto& c : g_changed) ids.push_back(c.first);
    else if (const Json* j = req.get("door"); j && j->isStr()) ids.push_back(std::strtoull(j->s.c_str(), nullptr, 16));
    if (ids.empty() && !req.boolean("all", false)) { err = "door.release: door is its id; or all: true"; return {}; }
    std::vector<Door> doors;
    uint32_t capacity = 0;
    if (!loadDoors(doors, capacity, err)) return {};
    int released = 0, gone = 0;
    for (uint64_t id : ids) {
        g_changed.erase(id);
        if (!findDoor(doors, id)) { ++gone; continue; }
        released += giveBack(id, req.boolean("shut", true));
    }
    return envelope("verified", "engine.doors", "", Json::object().set("released", released).set("notLoaded", gone), Json::object().set("method", "request cleared"));
}

void shutdown() {
    std::vector<Door> doors;
    uint32_t capacity = 0;
    std::string err;
    if (g_changed.empty() || !loadDoors(doors, capacity, err)) return;
    for (const auto& c : g_changed) if (findDoor(doors, c.first)) giveBack(c.first, true);
    g_changed.clear();
}

const OpModule kDoors{"engine.doors", available, {
    {"door.list", opDoorList, "center: [x,y,z]; radius?: 30; max?: 64; or ids: ['0x...']", "read from the game's door records", false},
    {"door.set", opDoorSet, "door: '0x...'; open?: -1..1; awayFrom? | toward?: [x,y,z]; instant?: false; hold?: true; lock?: bool; automaticM?: 0..100", "the door's record after the call; follow the swing with door.list", false},
    {"door.release", opDoorRelease, "door: '0x...', or all: true; shut?: true", "the request on the door is cleared", false},
}, {nullptr, nullptr, shutdown}};

}  // namespace
}  // namespace ks
