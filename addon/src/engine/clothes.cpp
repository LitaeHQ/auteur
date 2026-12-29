// Auteur - What a person's clothes are made of, and how the body in them stands: clothes.read, clothes.bones.
//
// A piece of clothing comes in versions, its states: a shirt tucked or loose, a hood up or down, hair made flat for a hat.
// The game's scripts ask which states a piece has and pick one that goes with the rest. clothes.read tells for all that is
// worn which piece it is, in which state, and which file its shape is in. clothes.bones gives the place and the turn of the
// bones asked for, all in the same frame, so that the shapes in the game's files can be stood the way the person stands now.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/attach.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <string>
#include <vector>

namespace ks {
namespace {

namespace mp = b1794606036::metaped;

constexpr const char* kProvider = "engine.clothes";
constexpr uint64_t kNatState = 0x8822848B713C385Eull;      // _GET_ITEMSLOT_KIT_FOR_PED(ped, item): the state it is worn in
constexpr uint64_t kNatBoneIndex = 0x3893EDB145357016ull;  // GET_ENTITY_BONE_INDEX_BY_NAME(entity, name)
constexpr uint64_t kNatBoneCoords = 0xBF1794B1E83F8039ull; // GET_PED_BONE_COORDS(ped, hash of its name, offset)
constexpr uint64_t kNatDrawnPos = 0x7F9A6E15A1DEBEEDull;   // _GET_LAST_DRAWN_POSITION_OF_ENTITY_BONE(entity, index)
constexpr uint64_t kNatDrawnRot = 0xE3EDB5DDBDE4CB12ull;   // _GET_LAST_DRAWN_ROTATION_OF_ENTITY_BONE(entity, index, bool, order)
constexpr size_t kMostBones = 2048;
bool g_faulted = false;

using ResolveFn = uint64_t(__fastcall*)(const void*);
using MetaFn = uint64_t(__fastcall*)(uint32_t);
uint64_t sehMeta(uint64_t base, uint64_t a, uint64_t b) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try {
        const uint64_t ped = reinterpret_cast<ResolveFn>(base + mp::kResolveRva)(ref);
        uint32_t ecs = ped ? *reinterpret_cast<const uint32_t*>(ped + mp::kEcsOff) : 0;
        return ecs ? reinterpret_cast<MetaFn>(base + mp::kMetaRva)(ecs) : 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) { g_faulted = true; return 0; }
}

std::string hex64(uint64_t v) { char b[24]; snprintf(b, sizeof b, "0x%llX", static_cast<unsigned long long>(v)); return b; }

bool available(std::string* why) {
    static int state = 0;
    static std::string reason;
    if (simAdapter()) { if (why) *why = "a simulated person has no shapes"; return false; }
    if (g_faulted) { if (why) *why = "reading the clothes faulted earlier in this session"; return false; }
    if (!state) state = buildHas(GamePart::clothes, &reason) ? 1 : -1;
    if (state < 0 && why) *why = reason;
    return state > 0;
}

Json opRead(const Json& req, int, uint64_t, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "ped", e, err)) return {};
    if (!entityExists(e)) { err = "that person is gone"; return {}; }
    const uint64_t meta = sehMeta(gameBaseAddr(), e.a, e.b);
    uint32_t count = 0;
    if (!meta || !readMem(meta + mp::kCountOff, &count, 4) || count > mp::kMaxComponents) return envelope("failed", kProvider, ledgerIdOf(e), {}, {}, {}, "their clothes could not be read");
    Json list = Json::array();
    for (uint32_t i = 0; i < count; ++i) {
        uint64_t block = 0, def = 0;
        if (!readMem(meta + mp::kBlocksOff + (i / 3) * 8, &block, 8) || !block) continue;
        const uint64_t entry = block + (i % 3) * mp::kEntrySize;
        uint32_t item = 0, cat = 0;
        uint64_t shape = 0;
        if (!readMem(entry, &def, 8) || !def || !readMem(def + mp::kItemOff, &item, 4) || !readMem(def + mp::kCatOff, &cat, 4)) continue;
        readMem(def + mp::kShapeOff, &shape, 8);
        uint64_t a[3] = {e.a, e.b, item}, r[16] = {};
        rawCall(kNatState, a, 3, r);
        list.push(Json::object().set("item", hex32(item)).set("category", hex32(cat)).set("state", hex32(uint32_t(r[0]))).set("shape", hex64(shape)));
    }
    return envelope("verified", kProvider, ledgerIdOf(e), Json::object().set("pieces", std::move(list)), Json::object().set("method", "the person's own list of clothes"));
}

// The files keep most bones by the hash of their name ("0x286B2A31"), which is what the native wants.
int boneIndex(Ent e, const std::string& name) {
    uint64_t h = 0;
    if (name.size() < 3 || name[0] != '0' || !parseCell(name, h)) return boneIndexByName(e, name);
    uint64_t a[3] = {e.a, e.b, uint64_t(uint32_t(h))};
    int64_t idx = -1;
    return callInt(kNatBoneIndex, a, 3, &idx) ? int(int32_t(idx)) : -1;
}

// A body's build is in its bones: a broad man's belly is a bone drawn larger. How large along each of its axes is how far
// a metre on the bone goes in the world; the natives for the drawn bones tell only the place and the turn.
bool boneSize(Ent e, uint32_t hash, float out[3]) {
    Vec3 o{};
    for (int i = -1; i < 3; ++i) {
        uint64_t a[5] = {e.a, e.b, uint64_t(int64_t(int32_t(hash)))};
        packVec3({i == 0 ? 1.0f : 0.0f, i == 1 ? 1.0f : 0.0f, i == 2 ? 1.0f : 0.0f}, a[3], a[4]);
        Vec3 p{};
        if (!callVec3(kNatBoneCoords, a, 5, &p)) return false;
        if (i < 0) { o = p; continue; }
        out[i] = sqrtf((p.x - o.x) * (p.x - o.x) + (p.y - o.y) * (p.y - o.y) + (p.z - o.z) * (p.z - o.z));
        if (!(out[i] > 0.3f && out[i] < 3.0f)) return false;
    }
    return true;
}

// { ped, bones: [names] }: [index, x, y, z, pitch, roll, yaw, and its size along its axes if known] each, null for a bone they have not.
Json opBones(const Json& req, int, uint64_t, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "ped", e, err)) return {};
    if (!entityExists(e)) { err = "that person is gone"; return {}; }
    const Json* names = req.get("bones");
    if (!names || !names->isArr() || names->a.size() > kMostBones) { err = "clothes.bones: bones is a list of at most 2048 bone names"; return {}; }
    Json out = Json::array();
    int have = 0;
    for (const Json& n : names->a) {
        const int idx = n.isStr() ? boneIndex(e, n.s) : -1;
        if (idx < 0) { out.push(Json()); continue; }
        uint64_t a[5] = {e.a, e.b, uint64_t(int64_t(idx)), 0, 2};
        Vec3 p{}, r{};
        if (!callVec3(kNatDrawnPos, a, 3, &p) || !callVec3(kNatDrawnRot, a, 5, &r)) { out.push(Json()); continue; }
        ++have;
        Json bone = Json::array().push(idx).push(double(p.x)).push(double(p.y)).push(double(p.z)).push(double(r.x)).push(double(r.y)).push(double(r.z));
        uint64_t hash = 0;
        float size[3] = {};
        if (n.s.size() > 2 && n.s[0] == '0' && parseCell(n.s, hash) && boneSize(e, uint32_t(hash), size)) for (float s : size) bone.push(double(s));
        out.push(std::move(bone));
    }
    return envelope("verified", kProvider, ledgerIdOf(e), Json::object().set("bones", std::move(out)).set("have", have), Json::object().set("method", "the bones as last drawn"));
}

const OpModule kClothes{kProvider, available, {
    {"clothes.read", opRead, "ped", "what a ped wears, piece by piece, with the state of each"},
    {"clothes.bones", opBones, "ped; bones: [bone names]", "where the bones of a ped are and how they are turned, all in one frame"},
}};

}  // namespace
}  // namespace ks
