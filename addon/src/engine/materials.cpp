// Auteur - Runtime Material Inspector and Editor (GTA VI Xbox Series build 1794606036).
//
// Walks the live RAGE rendering chain for any entity (object, building piece, glass prop, vehicle, ped):
//   CEntity* (resolved via 0x00350170)
//     +0x28 -> fwDrawData* (drawHandler)
//       +0x08  -> rmcDrawable* (shared model drawable)
//         +0x10 -> shared grmShaderGroup* (verified against vtable RVA 0x065F6D88)
//       +0x11C -> uint16_t cloneGate (0xFFFF allows per-instance shaderGroup cloning)
//       +0x127 -> uint8_t  cloneFlags (bit 0x10 set when entity has a per-instance cloned grmShaderGroup,
//                 looked up via GetClonedSg @ 0x05094FA0). Our own copies carry the number 0xFFFE at +0x11C instead of the
//                 bit, so the game never removes them: they are put in and taken out here (clone_table.h)
//       grmShaderGroup:
//         +0x10 -> grmShader** array, +0x18 -> uint16_t count
//           grmShader (0x40 bytes):
//             +0x00 -> grcEffect* (+0x00 layout, +0xC88 VarMetaBlock, +0xD10 shaderNameHash, +0xD14 effectIndex)
//             +0x08 -> void** cbufPtrs (CPU shadow constant buffers)
//             +0x10 -> uint64_t* texPtrs (bit 63 clear: embedded grcTexture*; bit 63 set: external ref -> 0x09C3E108)
//             +0x30 -> GpuCbuf* (GPU constant buffers + bindless texture descriptor array at [cbufCount])
//
// Mutations:
//   - Constant parameters: grmShader::SetVar (0x04F96890) updates CPU + GPU constant buffers coherently.
//   - Texture bindings:    grmShader::SetTexture (0x04F66840) AddRefs the new external ref, DecRefs the old one,
//                          and tail-calls UpdateGpuTextureSlot (0x04F669B0) to update the GPU bindless table.
//   - Scope:               "instance" (default in "auto" when cloneGate == 0xFFFF) clones the entity's own
//                          grmShaderGroup, as CloneForDh (0x00953A00) does, before editing, leaving every other
//                          instance of the model untouched. "shared" edits the shared drawable's grmShaderGroup.
//   - Cleanup:             Every cloned instance and every shared override is tracked and restored on request,
//                          on client disconnect, and on addon shutdown (OpHooks), after verifying liveness.
//
// Full reverse-engineering notes and live memory evidence: addon/src/engine/materials-notes.md.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/materials.h"
#include "engine/made_textures.h"
#include "engine/clone_table.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <map>
#include <memory>
#include <set>
#include <vector>

namespace ks {
namespace {

constexpr const char* kProv = "engine.materials";
constexpr uint32_t kMaxShaders = 256u;
constexpr uint32_t kMaxParams = 255u;

// ---- Where things are (engine/builds) and offsets ------------------------------------------
constexpr AdrOf kEntityResolveRva     = adr::entity_resolve;  // CEntity*(const Ref16*)
constexpr AdrOf kShaderSetVarRva      = adr::shader_set_var;  // void(grmShader*, uint8_t handle1Based, const void* src, size_t bytes)
constexpr AdrOf kCloneForDhRva        = adr::shader_group_clone;  // grmShaderGroup*(fwDrawData*)
constexpr AdrOf kGetClonedSgRva       = adr::shader_group_cloned;  // grmShaderGroup*(fwDrawData*)
constexpr AdrOf kSetTextureRva        = adr::shader_set_texture;  // void(grmShader*, uint16_t slot, uint8_t kind, grcTexture*, void* extRef)
constexpr AdrOf kUpdateGpuTexRva      = adr::shader_update_texture;  // void(grmShader*, uint64_t slot) [detoured by vodka at +0..+5]
constexpr AdrOf kShaderGroupVtableRva = adr::shader_group_class;  // grmShaderGroup vtable (verified on ped, prop, glass, vehicle)
constexpr AdrOf kGlobalTexTableRva    = adr::texture_table;  // global texture entry table (stride 16)
constexpr AdrOf kMatCompTypeRva       = adr::material_side;  // u8 ECS component type for _SET_MATERIAL_*_FOR_ENTITY
constexpr AdrOf kEcsEntityFromIdRva      = adr::ecs_entity;

// Script native IDs
constexpr uint64_t kNatSetObjectTintIndex      = 0xACDB2FCC68E25FFAull;  // SET_OBJECT_TINT_INDEX(entity, int)
constexpr uint64_t kNatGetObjectTintIndex      = 0x04745BDC452B1AF1ull;  // GET_OBJECT_TINT_INDEX(entity) -> int
constexpr uint64_t kNatSetMaterialVecForEntity = 0x81DAE8386FD92B07ull;  // _SET_MATERIAL_VECTOR_FOR_ENTITY(entity, slot, hash, vec3)
constexpr uint64_t kNatSetMaterialFillForEnt   = 0x4D610E569969AA00ull;  // _SET_MATERIAL_FILL_LEVEL_FOR_ENTITY(entity, slot, hash, float)

// Core hashes needed by the addon's own logic (emissive/glass/surface role detection, diffuse texture
// slot default, and colour/glow intent shortcuts). The full 860-shader / 76-parameter name table is NOT
// compiled into git; it is extracted per machine into git-ignored mcp/knowledge/data/material-names.json
// by `node tools/data/extract-material-names.mjs` and applied by mcp/lang/modules/materials.mjs.
constexpr uint32_t kHashDiffuseTex      = 0xC8E8C282u;  // joaat("DiffuseTex")
constexpr uint32_t kHashEmissiveColor   = 0x7AB0FD74u;  // float3 RGB emissive colour on standard_emissive* (live visual proof)
constexpr uint32_t kHashTintOverride    = 0xF08653A5u;  // joaat("tintOverride"), float4 [r, g, b, strength]
constexpr uint32_t kHashAlbedoTint      = 0xB1B16AAFu;  // default [1,1,1] float3 colour tint on standard shaders
constexpr uint32_t kHashMatDiffuseColor = 0x628A309Du;  // joaat("matDiffuseColor")
constexpr uint32_t kHashSpecularColor   = 0xA98E2243u;  // joaat("SpecularColor")

struct CoreHashName { uint32_t hash; const char* name; };
constexpr CoreHashName kCoreShaders[] = {
    {0xBCF03FC1u, "standard"},
    {0x77D8AB27u, "standard_2lyr"},
    {0x6A817597u, "standard_glass_breakable"},
    {0x5C884B59u, "standard_glass"},
    {0xD1537EFBu, "standard_glass_inst"},
    {0x653582A4u, "standard_glass_breakable_sticker"},
    {0x298C4C0Fu, "standard_glass_breakable_dirt"},
    {0xFA9CC069u, "standard_vehicle_glass"},
    {0xF119F925u, "standard_emissive_layer"},
    {0xDB8B21BDu, "standard_emissive_layer_alpha"},
    {0xB755D549u, "standard_emissive_layer_inst"},
    {0x00B1ECACu, "standard_emissive"},
    {0x0CAA248Eu, "standard_emissive_animated_inst"},
};
constexpr CoreHashName kCoreParams[] = {
    {0xC8E8C282u, "DiffuseTex"},
    {0x1E77BF4Cu, "BumpTex"},
    {0x2C8D7182u, "TintPaletteTex"},
    {0xF08653A5u, "tintOverride"},
    {0x5EEBED48u, "emissiveMultiplier"},
    {0xA98E2243u, "SpecularColor"},
    {0xF6712B81u, "Bumpiness"},
    {0xB5FE3ACBu, "fresnel"},
    {0x628A309Du, "matDiffuseColor"},
};

const char* coreShaderName(uint32_t h) {
    for (const auto& e : kCoreShaders) if (e.hash == h) return e.name;
    return nullptr;
}
const char* coreParamName(uint32_t h) {
    for (const auto& e : kCoreParams) if (e.hash == h) return e.name;
    return nullptr;
}

// Struct offsets
constexpr FldOf kEntModelInfoOff = fld::entity_model_info;
constexpr FldOf kEntDrawHdrOff = fld::entity_draw_data;
constexpr FldOf kEntEcsIdOff = fld::entity_number;
constexpr uint32_t kModelKeyOff     = 0x60u;
constexpr uint32_t kModelJoaatOff   = 0x68u;
constexpr uint32_t kDhDrawableOff   = 0x08u;
constexpr uint32_t kDhFxCountOff    = 0x1Cu;
constexpr uint32_t kDhFxArrayOff    = 0x20u;
constexpr uint32_t kDhFxMaskOff     = 0x28u;
constexpr FldOf kDhCloneGateOff = fld::shader_clone_index;
constexpr FldOf kDhCloneFlagOff = fld::shader_clone_flags;
constexpr uint8_t  kDhCloneFlagBit  = 0x10u;
constexpr uint32_t kDhVarFlagOff    = 0x129u;
constexpr uint8_t  kDhVarGateBit    = 0x04u;
constexpr uint16_t kDhPinnedGate    = 0xFFFEu;
// A ped is dressed in pieces (head, hands, each garment). Its draw data keeps them, each piece with up to three levels of
// detail, and for each of those a shader group made for this one ped (read live on the player: 19 pieces, their groups
// 0x80 apart and none of them the drawable's own). So a piece can be written without cloning anything.
constexpr uint32_t kDhPedLookOff    = 0x150u;  // fwDrawData of a ped -> the look
constexpr uint32_t kLookCountOff    = 0x28u;   // u32
constexpr uint32_t kLookPiecesOff   = 0x30u;   // -> pieces, 0x50 bytes each: three of { drawable, shader group, u64 flags }
constexpr uint32_t kPieceSize = 0x50u, kPieceLodSize = 0x18u, kPieceLods = 3u, kMaxPieces = 64u;
constexpr uint32_t kDrShaderGrpOff  = 0x10u;
constexpr uint32_t kDhClothGroupOff = 0x380u;  // draw data of a cloth prop -> the shader group it is drawn with: the model's
constexpr uint32_t kDhClothMineOff  = 0x388u;  // 1: that group is this one thing's own, and the game ends it with the draw data
constexpr uint32_t kDhClothReadyOff = 0x934u;  // bit 0: it has been made ready to be drawn, and only then is the group there
constexpr uint32_t kShaderSize = 0x40u, kShPassesOff = 0x3Cu;  // passes: which parts of the picture the shader is drawn in
constexpr uint32_t kSgShadersArrOff = 0x10u;
constexpr uint32_t kSgShaderCntOff  = 0x18u;
constexpr uint32_t kShEffectOff     = 0x00u;
constexpr uint32_t kShCbufPtrsOff   = 0x08u;
constexpr uint32_t kShTexPtrsOff    = 0x10u;
constexpr uint32_t kShGpuCbufsOff   = 0x30u;
constexpr uint32_t kFxLayoutOff     = 0x00u;
constexpr uint32_t kFxVarMetaOff    = 0xC88u;
constexpr uint32_t kFxNameHashOff   = 0xD10u;
constexpr uint32_t kFxIndexOff      = 0xD14u;
constexpr uint32_t kLayParamsArrOff = 0x50u;

// Note: vodka/larp places a 5-byte E9 detour at +0 of grmShader::SetVar and UpdateGpuTextureSlot to sync host D3D12
// buffers/descriptors; bytes from +6 onward remain intact, and only those are compared (needs.h: skip 6).
constexpr uint8_t kSetVarOrigHead[6] = {0x41, 0x57, 0x41, 0x56, 0x41, 0x55};

constexpr uint8_t kUpdateGpuTexOrigHead[6] = {0x41, 0x57, 0x41, 0x56, 0x41, 0x54};

// varType byte size table (exact match to RVA 0x061EDA10 in build 1794606036)
constexpr uint32_t kVarTypeBytes[15] = {4, 4, 8, 12, 16, 4, 8, 12, 16, 4, 8, 12, 16, 64, 64};

const char* varTypeName(uint8_t t) {
    switch (t) {
    case 0: return "bool";
    case 1: return "int";
    case 2: return "int2";
    case 3: return "int3";
    case 4: return "int4";
    case 5: return "uint";
    case 6: return "uint2";
    case 7: return "uint3";
    case 8: return "uint4";
    case 9: return "float";
    case 10: return "float2";
    case 11: return "float3";
    case 12: return "float4";
    case 13: return "mat4x4";
    case 14: return "mat4x4";
    default: return "unknown";
    }
}

bool isFloatType(uint8_t t) { return t >= 9 && t <= 12; }
bool isIntType(uint8_t t)   { return t >= 1 && t <= 4; }
bool isUintType(uint8_t t)  { return t >= 5 && t <= 8; }
int varTypeElements(uint8_t t) {
    if (t == 0) return 1;
    if (t >= 1 && t <= 4) return int(t);
    if (t >= 5 && t <= 8) return int(t - 4);
    if (t >= 9 && t <= 12) return int(t - 8);
    if (t == 13 || t == 14) return 16;
    return 0;
}

std::string classifyShaderRole(const std::string& name) {
    const std::string s = lowerStr(name);
    if (s.empty()) return "unknown";
    if (s.find("glass") != std::string::npos || s.find("window") != std::string::npos) return "glass";
    if (s.find("emissive") != std::string::npos) return "emissive";
    if (s.find("decal") != std::string::npos) return "decal";
    if (s.find("vehicle") != std::string::npos) return "vehicle";
    if (s.find("ped") != std::string::npos || s.find("cloth") != std::string::npos || s.find("hair") != std::string::npos) return "ped";
    if (s.find("water") != std::string::npos) return "water";
    if (s.find("foliage") != std::string::npos || s.find("tree") != std::string::npos || s.find("grass") != std::string::npos) return "foliage";
    return "surface";
}

// ---- Simulator bridge lookup ----------------------------------------------------------------
const SimMaterialsV2* simMaterials() {
    static bool checked = false;
    static const SimMaterialsV2* p = nullptr;
    if (!checked) {
        checked = true;
        if (HMODULE vh = GetModuleHandleW(L"ViceHook.dll")) {
            using GetFn = const SimMaterialsV2* (*)();
            if (auto fn = reinterpret_cast<GetFn>(reinterpret_cast<void*>(GetProcAddress(vh, "auteurSimMaterials")))) {
                const SimMaterialsV2* x = fn();
                if (x && x->version == 2) p = x;
            }
        }
    }
    return p;
}
bool simMode() { return simAdapter() != nullptr; }

// ---- Build & signature gating ---------------------------------------------------------------
int g_readState = 0;    // 0 unchecked, 1 ok, -1 refused
std::string g_readWhy;
int g_setVarState = 0;  // 0 unchecked, 1 ok, -1 refused / faulted
std::string g_setVarWhy;
int g_cloneState = 0;   // 0 unchecked, 1 ok, -1 refused / faulted
std::string g_cloneWhy;
int g_setTexState = 0;  // 0 unchecked, 1 ok, -1 refused / faulted
std::string g_setTexWhy;
int g_ecsState = 0;

bool materialsReadAvailable(std::string* why = nullptr) {
    if (simMode()) {
        const SimMaterialsV2* sm = simMaterials();
        const bool ok = sm && (!sm->supported || sm->supported(gameBuild()) != 0);
        if (!ok && why) *why = sm ? "materials disabled for build " + std::to_string(gameBuild())
                                  : "the simulator was built without tools/sim/ext/mat.inc (v2)";
        return ok;
    }
    if (g_readState == 0) {
        g_readState = buildHas(GamePart::materials, &g_readWhy) ? 1 : -1;
    }
    if (g_readState < 0 && why) *why = g_readWhy;
    return g_readState > 0;
}

bool materialsWriteAvailable(std::string* why = nullptr) {
    if (!materialsReadAvailable(why)) return false;
    if (simMode()) return true;
    if (g_setVarState == 0) {
        uint8_t head[6] = {};
        const bool tailOk = buildHas(GamePart::materials_set, &g_setVarWhy);
        const bool headOk = readMem(gameBaseAddr() + kShaderSetVarRva, head, sizeof(head)) &&
                            (std::memcmp(head, kSetVarOrigHead, 6) == 0 || head[0] == 0xE9 ||
                             (head[0] == 0xFF && head[1] == 0x25));
        if (tailOk && headOk) {
            g_setVarState = 1;
        } else {
            g_setVarState = -1;
            if (tailOk) g_setVarWhy = "grmShader::SetVar signature mismatch at RVA " + hex(kShaderSetVarRva);
        }
    }
    if (g_setVarState < 0 && why) *why = g_setVarWhy;
    return g_setVarState > 0;
}

struct CloneCalls {
    uint64_t alloc = 0, copy = 0, lock = 0, unlock = 0, grow = 0, mutex = 0;
    clonetable::Head* head = nullptr;
};

// Reads out of the code of CloneForDh which functions it calls and where its table lies. Every part has to fit the others:
// a build where one is missing gets no colours for one entity, and says so.
bool findCloneCalls(uint64_t base, uint64_t fn, CloneCalls& c, std::string& why) {
    std::vector<uint8_t> b(0x2A0);
    if (!readMem(fn, b.data(), b.size())) { why = "the code that copies a shader group cannot be read"; return false; }
    auto rel = [&](size_t at) { int32_t d = 0; std::memcpy(&d, &b[at], 4); return fn + at + 4 + int64_t(d); };
    auto is = [&](size_t at, std::initializer_list<uint8_t> x) { return at + x.size() <= b.size() && std::equal(x.begin(), x.end(), b.begin() + ptrdiff_t(at)); };
    uint64_t groups = 0, count = 0, list = 0;
    size_t made = 0;
    for (size_t i = 0; i + 12 <= b.size(); ++i) {
        if (is(i, {0x48, 0x8D, 0x0D}) && b[i + 7] == 0xE8) {  // lea rcx, [the lock]; call: the first takes it, the last gives it back
            if (!c.mutex) { c.mutex = rel(i + 3); c.lock = rel(i + 8); }
            else if (rel(i + 3) == c.mutex) c.unlock = rel(i + 8);
        }
        if (!c.alloc && is(i, {0xB9, 0x38, 0, 0, 0, 0xE8})) { c.alloc = rel(i + 6); made = i; }           // mov ecx, 0x38; call
        if (c.alloc && !c.copy && i > made && is(i, {0x48, 0x89, 0xDA, 0xE8})) c.copy = rel(i + 4);       // mov rdx, rbx; call
        if (!c.grow && is(i, {0x01, 0xC9, 0xE8})) c.grow = rel(i + 3);                                     // add ecx, ecx; call
        if (!groups && is(i, {0x8B, 0x05})) groups = rel(i + 2);                                          // mov eax, [groups]
        if (!list && is(i, {0x48, 0x8B, 0x15})) list = rel(i + 3);                                        // mov rdx, [list]
        if (!count && is(i, {0x8B, 0x0D}) && (i == 0 || b[i - 1] != 0x48)) count = rel(i + 2);            // mov ecx, [count]
    }
    uint32_t pe = 0, image = 0;
    if (!readMem(base + 0x3C, &pe, 4) || !readMem(base + pe + 0x18 + 0x38, &image, 4)) image = 0;
    for (uint64_t at : {c.alloc, c.copy, c.lock, c.unlock, c.grow, c.mutex}) if (at < base || at >= base + image) { why = "a function the game copies a shader group with was not found on this build"; return false; }
    if (c.lock == c.unlock || count != groups + 4 || list != groups + 8 || c.mutex != groups + 0x10) { why = "the table of copied shader groups is laid out in another way on this build"; return false; }
    c.head = reinterpret_cast<clonetable::Head*>(groups);
    return true;
}
CloneCalls g_cloneCalls;

bool materialsCloneAvailable(std::string* why = nullptr) {
    if (!materialsReadAvailable(why)) return false;
    if (simMode()) {
        const SimMaterialsV2* sm = simMaterials();
        const bool ok = sm && sm->clone_entity && sm->remove_clone;
        if (!ok && why) *why = "simulator bridge does not implement clone_entity/remove_clone";
        return ok;
    }
    if (g_cloneState == 0) {
        g_cloneState = buildHas(GamePart::materials_own, &g_cloneWhy) && findCloneCalls(gameBaseAddr(), gameBaseAddr() + kCloneForDhRva, g_cloneCalls, g_cloneWhy) ? 1 : -1;
    }
    if (g_cloneState < 0 && why) *why = g_cloneWhy;
    return g_cloneState > 0;
}

bool materialsTextureWriteAvailable(std::string* why = nullptr) {
    if (!materialsReadAvailable(why)) return false;
    if (simMode()) {
        const SimMaterialsV2* sm = simMaterials();
        const bool ok = sm && sm->set_texture;
        if (!ok && why) *why = "simulator bridge does not implement set_texture";
        return ok;
    }
    if (g_setTexState == 0) {
        uint8_t head[6] = {};
        const bool entryOk = fits(kSetTextureRva);
        const bool tailOk = buildHas(GamePart::materials_texture);
        const bool headOk = readMem(gameBaseAddr() + kUpdateGpuTexRva, head, sizeof(head)) &&
                            (std::memcmp(head, kUpdateGpuTexOrigHead, 6) == 0 || head[0] == 0xE9 ||
                             (head[0] == 0xFF && head[1] == 0x25));
        if (entryOk && tailOk && headOk) {
            g_setTexState = 1;
        } else {
            g_setTexState = -1;
            g_setTexWhy = !entryOk
                              ? "grmShader::SetTexture signature mismatch at RVA " + hex(kSetTextureRva)
                              : "grmShader::UpdateGpuTextureSlot signature mismatch at RVA " + hex(kUpdateGpuTexRva);
        }
    }
    if (g_setTexState < 0 && why) *why = g_setTexWhy;
    return g_setTexState > 0;
}

bool ecsLookupAvailable() {
    if (simMode()) return false;
    if (g_ecsState == 0) {
        g_ecsState = fits(kEcsEntityFromIdRva) ? 1 : -1;
    }
    return g_ecsState > 0;
}

bool pointerLike(uint64_t p)  { return p >= 0x10000ull && p <= 0x7FFFFFFEFFFFull && (p & 7ull) == 0; }
bool pointerLike4(uint64_t p) { return p >= 0x10000ull && p <= 0x7FFFFFFEFFFFull && (p & 3ull) == 0; }

// ---- Plain-data SEH wrappers ----------------------------------------------------------------
uint64_t sehResolveEntity(uint64_t fnAddr, uint64_t a, uint64_t b) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try {
        return reinterpret_cast<uint64_t(__fastcall*)(const void*)>(fnAddr)(ref);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return 0;
    }
}

uint64_t sehEcsFromId(uint64_t fnAddr, uint32_t ecsId) {
    __try {
        return reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(fnAddr)(ecsId);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return 0;
    }
}

unsigned sehShaderSetVar(uint64_t fnAddr, uint64_t shaderPtr, uint8_t handle1Based, const void* src, size_t bytes) {
    __try {
        reinterpret_cast<void(__fastcall*)(void*, uint8_t, const void*, size_t)>(fnAddr)(
            reinterpret_cast<void*>(shaderPtr), handle1Based, src, bytes);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

unsigned sehShaderSetTexture(uint64_t fnAddr, uint64_t shaderPtr, uint16_t slot, uint8_t kind, uint64_t texObj, uint64_t extRef) {
    __try {
        reinterpret_cast<void(__fastcall*)(void*, uint16_t, uint8_t, void*, void*)>(fnAddr)(
            reinterpret_cast<void*>(shaderPtr), slot, kind,
            reinterpret_cast<void*>(texObj), reinterpret_cast<void*>(extRef));
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

unsigned sehGetClonedSg(uint64_t fnAddr, uint64_t dhPtr, uint64_t* sgOut) {
    __try {
        *sgOut = reinterpret_cast<uint64_t(__fastcall*)(void*)>(fnAddr)(reinterpret_cast<void*>(dhPtr));
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        *sgOut = 0;
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

// An entity's own copy of its shader group. The game's function for it (CloneForDh) is not called: it leaves an entry of
// the same address as it is, and marks the copy so that the thread that draws may throw it away before it is held. What
// that function does is done here step by step, with the functions it calls and under its own lock; where they are is read
// from its code (cloneCalls). The drawing code (GetClonedSg) looks into the table when the number at +0x11C is not 0xFFFF;
// 0xFFFE makes it look without the mark, by which the game would drop the copy at every frame.
unsigned sehOwnCopy(const CloneCalls& c, uint64_t dhPtr, uint64_t sharedSg, uint64_t* sgOut, uint64_t* oldOut) {
    *sgOut = *oldOut = 0;
    volatile bool locked = false;
    auto* const mutex = reinterpret_cast<void*>(c.mutex);
    __try {
        void* const mem = reinterpret_cast<void*(__fastcall*)(uint32_t)>(c.alloc)(0x38);
        if (!mem) return 2u;
        reinterpret_cast<void*(__fastcall*)(void*, void*)>(c.copy)(mem, reinterpret_cast<void*>(sharedSg));
        reinterpret_cast<void(__fastcall*)(void*)>(c.lock)(mutex);
        locked = true;
        bool in = clonetable::put(*c.head, dhPtr, uint64_t(mem), oldOut);
        if (!in) {
            reinterpret_cast<void(__fastcall*)(uint32_t)>(c.grow)(c.head->count * 2);
            in = clonetable::put(*c.head, dhPtr, uint64_t(mem), oldOut);
        }
        if (in) *reinterpret_cast<volatile uint16_t*>(dhPtr + kDhCloneGateOff) = kDhPinnedGate;  // only once it can be found
        reinterpret_cast<void(__fastcall*)(void*)>(c.unlock)(mutex);
        locked = false;
        *sgOut = uint64_t(mem);
        return in ? 0u : 3u;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        __try { if (locked) reinterpret_cast<void(__fastcall*)(void*)>(c.unlock)(mutex); } __except (EXCEPTION_EXECUTE_HANDLER) {}
        return code ? code : 1u;
    }
}

// The same for a cloth prop, in the place its draw data has for a group of its own: the game ends it with the draw data.
unsigned sehOwnCloth(const CloneCalls& c, uint64_t dhPtr, uint64_t group, uint64_t* sgOut) {
    *sgOut = 0;
    __try {
        void* const mem = reinterpret_cast<void*(__fastcall*)(uint32_t)>(c.alloc)(0x38);
        if (!mem) return 2u;
        reinterpret_cast<void*(__fastcall*)(void*, void*)>(c.copy)(mem, reinterpret_cast<void*>(group));
        *sgOut = uint64_t(mem);
        *reinterpret_cast<volatile uint64_t*>(dhPtr + kDhClothGroupOff) = uint64_t(mem);
        *reinterpret_cast<volatile uint8_t*>(dhPtr + kDhClothMineOff) = 1;
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}
unsigned sehClothBack(uint64_t dhPtr, uint64_t group, uint8_t mine) {
    __try {
        *reinterpret_cast<volatile uint8_t*>(dhPtr + kDhClothMineOff) = mine;
        *reinterpret_cast<volatile uint64_t*>(dhPtr + kDhClothGroupOff) = group;
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

// Takes the copy out of the table; it is not destroyed here. live: the draw data still belongs to the entity and may be
// written. First the number, then the entry: a thread that still looks waits for the lock, finds nothing, reads the number
// again and draws with the model's own materials.
unsigned sehLetGo(const CloneCalls& c, uint64_t dhPtr, uint64_t sg, bool live, bool* wasThere) {
    *wasThere = false;
    volatile bool locked = false;
    auto* const mutex = reinterpret_cast<void*>(c.mutex);
    __try {
        reinterpret_cast<void(__fastcall*)(void*)>(c.lock)(mutex);
        locked = true;
        auto* const number = reinterpret_cast<volatile uint16_t*>(dhPtr + kDhCloneGateOff);
        if (live && *number == kDhPinnedGate) *number = 0xFFFFu;
        *wasThere = clonetable::take(*c.head, dhPtr, sg) == sg;
        reinterpret_cast<void(__fastcall*)(void*)>(c.unlock)(mutex);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        __try { if (locked) reinterpret_cast<void(__fastcall*)(void*)>(c.unlock)(mutex); } __except (EXCEPTION_EXECUTE_HANDLER) {}
        return code ? code : 1u;
    }
}

unsigned sehShaderCopy(uint64_t allocFn, uint64_t copyFn, uint64_t from, uint64_t* out) {
    *out = 0;
    __try {
        void* const mem = reinterpret_cast<void*(__fastcall*)(uint32_t)>(allocFn)(kShaderSize);
        if (!mem) return 2u;
        std::memset(mem, 0, kShaderSize);
        reinterpret_cast<void(__fastcall*)(const void*, void*)>(copyFn)(reinterpret_cast<const void*>(from), mem);
        *out = uint64_t(mem);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

unsigned sehShaderEnd(uint64_t endFn, uint64_t freeFn, uint64_t shader) {
    __try {
        reinterpret_cast<void(__fastcall*)(void*)>(endFn)(reinterpret_cast<void*>(shader));
        reinterpret_cast<void(__fastcall*)(void*, uint32_t)>(freeFn)(reinterpret_cast<void*>(shader), kShaderSize);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

// Puts a shader at one place of a group, if what is there is still what is expected.
unsigned sehPutShader(uint64_t place, uint64_t expected, uint64_t shader, bool* put) {
    *put = false;
    __try {
        auto* const at = reinterpret_cast<volatile LONG64*>(place);
        *put = uint64_t(InterlockedCompareExchange64(at, LONG64(shader), LONG64(expected))) == expected;
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

// The game's own way to a texture from pixels, called as it makes its white palette (0x5BFF1C4: 256 points in a row,
// R8G8B8A8_UNORM_SRGB, one level). The pixels are the levels one after the other, largest first, each without gaps between its
// rows (0x00BCCAB0 adds up their sizes); the game tiles them itself (0x016F7100). It copies them before it returns.
struct TextureShape { uint16_t width, height; uint8_t flat, format, levels, zero = 0; };  // flat: 1 a picture, 0 a row of points; format: DXGI
unsigned sehMakeTexture(uint64_t fnAddr, uint64_t name, TextureShape t, const void* pixels, uint64_t rowBytes, uint64_t* texOut) {
    *texOut = 0;
#pragma pack(push, 1)
    struct Desc { uint16_t width, height, depth; uint8_t shape, format, tiling, use, levels, a, b, c; } d{t.width, t.height, 1, t.flat, t.format, 0xFF, 0, t.levels, 0, 0, 0};
#pragma pack(pop)
    struct Pixels { const void* at; uint64_t rowBytes; uint64_t rest[6]; } data{pixels, rowBytes, {}};
    alignas(16) const float clear[4] = {};
    __try {
        const uint64_t made = reinterpret_cast<uint64_t(__fastcall*)(uint64_t, const void*, uint32_t, uint32_t, const void*, uint32_t, uint8_t, const void*, const void*, void*)>(fnAddr)(
            name, &d, 0, 2, &data, 8, 0, clear, nullptr, nullptr);
        if (!made) return 2u;
        *texOut = *reinterpret_cast<const uint64_t*>(made + 0x28);  // the part of it that a shader takes
        return *texOut ? 0u : 2u;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

unsigned sehDestroyGroup(uint64_t sg) {
    __try {
        const uint64_t first = **reinterpret_cast<uint64_t**>(sg);  // the first entry of its class: destroy, and free with 1
        reinterpret_cast<void*(__fastcall*)(void*, int)>(first)(reinterpret_cast<void*>(sg), 1);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

// ---- Decoded in-memory representations ------------------------------------------------------
struct DecodedTex {
    int slot = 0;
    uint32_t paramHash = 0;
    std::string paramName;
    uint64_t rawPtr = 0;
    uint64_t texObj = 0;
    uint64_t extRef = 0;
    uint64_t key = 0;  // its 64-bit name in the game's texture stores, 0 for one that lies in the model
    bool embedded = false;
    uint32_t width = 0;
    uint32_t height = 0;
};

struct DecodedParam {
    uint8_t handle = 0;  // 1-based handle for grmShader::SetVar
    int index = 0;
    uint32_t hash = 0;
    uint32_t semanticHash = 0;
    std::string name;
    uint8_t varType = 0xFF;
    uint16_t cbuf = 0;
    uint16_t byteOff = 0;
    uint16_t arrayCount = 1;
    uint32_t byteSize = 0;
    bool decoded = false;
    std::string decodeNote;
    uint8_t raw[16] = {};
};

struct DecodedShader {
    int index = 0;
    int piece = -1;  // of a ped: the number of the body part or garment, -1 for the entity's own drawable
    int lod = 0;     // of that piece: 0 the closest
    uint64_t shaderPtr = 0;
    uint64_t effectPtr = 0;
    uint32_t shaderHash = 0;
    uint16_t effectIndex = 0;
    std::string shaderName;
    std::string role;
    uint8_t cbufCount = 0;
    uint8_t texCount = 0;
    uint16_t paramCount = 0;
    uint16_t dataSize = 0;
    uint64_t cbuf0Ptr = 0;
    uint64_t gpuCbufPtr = 0;
    std::vector<DecodedTex> textures;
    std::vector<DecodedParam> params;
};

struct EntityMaterials {
    Ent ent{};
    std::string kind;
    uint64_t entPtr = 0;
    uint64_t modelInfoPtr = 0;
    uint64_t modelKey = 0;
    uint32_t modelJoaat = 0;
    uint64_t drawHandler = 0;
    uint64_t drawable = 0;
    uint64_t sharedShaderGroup = 0;
    uint64_t shaderGroup = 0;
    bool clonedInstance = false;
    bool canCloneInstance = false;
    std::string cloneNote;    // why not, when there is more to say than the number at +0x11C
    uint64_t clothGroup = 0;  // of a prop that is drawn as clothing is: the group its draw data names
    bool hasTintEffect = false;
    int tintIndex = 0;
    bool hasEcsOverrideComp = false;
    int pieces = 0;  // body parts and garments of a ped that have shaders of their own
    std::vector<DecodedShader> shaders;
    std::string error;
    double elapsedUs = 0;
};

// ---- Override & clone ledgers (for restore, disconnect & shutdown) --------------------------
struct EntKey {
    uint64_t a = 0;
    uint64_t b = 0;
    bool operator<(const EntKey& o) const { return a != o.a ? a < o.a : b < o.b; }
    bool operator==(const EntKey& o) const { return a == o.a && b == o.b; }
};

struct ClonedRec {
    Ent ent{};
    uint64_t drawHandler = 0;
    uint64_t clonedSg = 0;
    int connId = -1;
    uint64_t connGen = 0;
    bool simulated = false;
    uint64_t drawKind = 0;  // the class of the draw data when it got the copy
    bool cloth = false;     // the copy stands in the draw data itself (clothOf), where clothWas and clothMine were
    uint64_t clothWas = 0;
    uint8_t clothMine = 0;
};

struct OverrideKey {
    uint64_t shaderPtr = 0;
    uint8_t handle = 0;
    bool operator<(const OverrideKey& o) const {
        return shaderPtr != o.shaderPtr ? shaderPtr < o.shaderPtr : handle < o.handle;
    }
};

struct OverrideRec {
    uint64_t shaderPtr = 0;
    uint64_t effectPtr = 0;
    uint8_t handle = 0;
    uint8_t varType = 0;
    uint16_t cbuf = 0;
    uint16_t byteOff = 0;
    uint32_t byteSize = 0;
    uint32_t shaderHash = 0;
    std::string shaderName;
    uint32_t paramHash = 0;
    std::string paramName;
    uint8_t origBytes[16] = {};
    uint8_t curBytes[16] = {};
    EntKey ownerEnt{};  // {0,0} for model_shared; non-zero for per_instance clone
    EntKey pieceOf{};   // the ped, when the shader is one of its pieces' own
    int connId = -1;
    uint64_t connGen = 0;
    bool simulated = false;
};

struct TexOverrideKey {
    uint64_t shaderPtr = 0;
    uint16_t slot = 0;
    bool operator<(const TexOverrideKey& o) const {
        return shaderPtr != o.shaderPtr ? shaderPtr < o.shaderPtr : slot < o.slot;
    }
};

struct TexOverrideRec {
    uint64_t shaderPtr = 0;
    uint64_t effectPtr = 0;
    uint16_t slot = 0;
    uint32_t shaderHash = 0;
    std::string shaderName;
    uint32_t paramHash = 0;
    std::string paramName;
    uint64_t origRawPtr = 0;
    uint64_t origTexObj = 0;
    uint64_t origExtRef = 0;
    uint32_t origWidth = 0;
    uint32_t origHeight = 0;
    uint8_t origEmbedded = 0;
    uint64_t curTexObj = 0;
    uint64_t curExtRef = 0;
    uint64_t pinnedModelKey = 0;  // source model pinned via REQUEST_MODEL so borrowed TXD stays resident
    EntKey ownerEnt{};  // {0,0} for model_shared; non-zero for per_instance clone
    EntKey pieceOf{};   // the ped, when the shader is one of its pieces' own
    std::vector<std::pair<int, uint64_t>> garment;  // of such a piece: its own pictures, by slot and name
    int connId = -1;
    uint64_t connGen = 0;
    bool simulated = false;
};

std::map<EntKey, ClonedRec> g_clonedInstances;
std::map<OverrideKey, OverrideRec> g_overrides;
std::map<TexOverrideKey, TexOverrideRec> g_texOverrides;
std::map<uint64_t, int> g_pinnedSourceModels;

// A garment's own pictures, by slot and name: which garment it is, also after the game built the body anew at other addresses.
using Pictures = std::vector<std::pair<int, uint64_t>>;
// A picture of ours that a person's garment had when the game built their body anew (the camera came nearer, other clothes
// went on): it goes on again as soon as that garment is there (dropChangedPieces), also when it was taken off and put on.
struct ComesBack {
    Pictures garment;
    TexOverrideRec rec;
};
std::vector<ComesBack> g_comeBack;
constexpr size_t kComeBack = 512;

// A shader with another one in its place (materials.set with replace). In an entity's own copy the new one goes with the copy
// (ownerEnt). A person's pieces have groups of their own that the game ends: there the original waits in
// orig to be put back, and is ours to end when the group went without it (pieceOf).
struct Replaced {
    uint64_t group = 0, ours = 0, orig = 0;
    int at = 0;
    uint32_t wasHash = 0;
    std::string wasName;
    uint64_t drawHandler = 0, drawKind = 0;
    uint64_t pinnedModelKey = 0;  // the model that the new shader came from
    EntKey ownerEnt{}, pieceOf{};
    int connId = -1;
    uint64_t connGen = 0;
};
std::vector<Replaced> g_replaced;
const Replaced* replacedBy(uint64_t shaderPtr) {
    for (const Replaced& r : g_replaced) if (r.ours == shaderPtr) return &r;
    return nullptr;
}

void pinSourceModel(uint64_t modelKey) {
    if (!modelKey || simMode()) return;
    int& cnt = g_pinnedSourceModels[modelKey];
    if (cnt == 0 && hasNative(b1794606036::nat::kRequestModel)) {
        uint64_t a[1] = {modelKey};
        callVoid(b1794606036::nat::kRequestModel, a, 1);
    }
    ++cnt;
}

// The pictures under way may still be drawn with what was just taken off a thing: a copied shader group is destroyed, and
// the model a texture came from let go, a while later (dropRetired).
struct Retired { uint64_t group, model; double sinceMs; int frames; uint64_t shader = 0; };
std::vector<Retired> g_retired;
void retireGroup(uint64_t sg) { g_retired.push_back({sg, 0, nowMs(), 0}); }
void retireShader(uint64_t shader) { if (shader) g_retired.push_back({0, 0, nowMs(), 0, shader}); }
void unpinSourceModel(uint64_t modelKey) { if (modelKey && !simMode()) g_retired.push_back({0, modelKey, nowMs(), 0}); }

void letGoOfModel(uint64_t modelKey) {
    auto it = g_pinnedSourceModels.find(modelKey);
    if (it == g_pinnedSourceModels.end()) return;
    if (--it->second <= 0) {
        if (hasNative(b1794606036::nat::kSetModelAsNoLongerNeeded)) {
            uint64_t a[1] = {modelKey};
            callVoid(b1794606036::nat::kSetModelAsNoLongerNeeded, a, 1);
        }
        g_pinnedSourceModels.erase(it);
    }
}

bool isOverridden(uint64_t shaderPtr, uint8_t handle) {
    return g_overrides.find(OverrideKey{shaderPtr, handle}) != g_overrides.end();
}
bool isTexOverridden(uint64_t shaderPtr, uint16_t slot) {
    return g_texOverrides.find(TexOverrideKey{shaderPtr, slot}) != g_texOverrides.end();
}
bool hasOwnerEnt(const EntKey& k) { return k.a != 0 || k.b != 0; }

// ---- Reading one shader group ----------------------------------------------------------------
// The name a texture has in the game's stores, from what a shader holds for it: 0 for one that lies in the model.
uint64_t storedKey(uint64_t base, uint64_t rawPtr) {
    uint64_t table = 0, holder = 0, stored = 0, key = 0;
    uint16_t at = 0;
    const uint64_t ref = rawPtr & 0x7FFFFFFFFFFFFFFFull;
    if (!(rawPtr >> 63) || !pointerLike(ref) || !readMem(base + kGlobalTexTableRva, &table, 8) || !pointerLike(table) || !readMem(ref + 6, &at, 2)) return 0;
    // Found with four textures whose names were known.
    if (readMem(table + uint64_t(at) * 16, &holder, 8) && pointerLike(holder) && readMem(holder + 0x30, &stored, 8) && pointerLike(stored)) readMem(stored + 8, &key, 8);
    return key;
}
struct PedPiece { int piece = 0, lod = 0; uint64_t shaderGroup = 0; };
std::vector<PedPiece> readPedPieces(uint64_t base, uint64_t drawHandler) {
    std::vector<PedPiece> out;
    uint64_t look = 0, list = 0, vt = 0;
    uint32_t count = 0;
    if (!pointerLike(drawHandler) || !readMem(drawHandler + kDhPedLookOff, &look, 8) || !pointerLike(look)) return out;
    if (!readMem(look + kLookCountOff, &count, 4) || !count || count > kMaxPieces) return out;
    if (!readMem(look + kLookPiecesOff, &list, 8) || !pointerLike(list)) return out;
    std::vector<uint8_t> raw(size_t(count) * kPieceSize);
    if (!readMem(list, raw.data(), raw.size())) return out;
    for (uint32_t i = 0; i < count; ++i) for (uint32_t k = 0; k < kPieceLods; ++k) {
        uint64_t sg = 0;
        std::memcpy(&sg, raw.data() + size_t(i) * kPieceSize + size_t(k) * kPieceLodSize + 8, 8);
        if (pointerLike(sg) && readMem(sg, &vt, 8) && vt == base + kShaderGroupVtableRva) out.push_back({int(i), int(k), sg});
    }
    return out;
}

// A prop that is drawn as clothing is (bags, phone cases, duvets) does not look into the table of copies: its draw data names
// the group (0x293AF0 fills it in the first time it is drawn), with a flag for one that is this thing's own. ready is false
// before that: a group put there now would be thrown away.
struct Cloth { bool is = false, ready = false; uint64_t group = 0; uint8_t mine = 0; };
Cloth clothOf(uint64_t base, uint64_t drawHandler) {
    Cloth c;
    uint64_t kind = 0, vt = 0;
    uint8_t bits = 0;
    if (!buildHas(GamePart::materials_replace) || !readMem(drawHandler, &kind, 8) || kind != base + adr::draw_data_cloth) return c;
    if (!readMem(drawHandler + kDhClothReadyOff, &bits, 1) || !readMem(drawHandler + kDhClothGroupOff, &c.group, 8) || !readMem(drawHandler + kDhClothMineOff, &c.mine, 1)) return c;
    c.is = true;
    c.ready = (bits & 1) != 0;
    if (!c.ready || !pointerLike(c.group) || !readMem(c.group, &vt, 8) || vt != base + kShaderGroupVtableRva) c.group = 0;
    return c;
}

// Adds the shaders of one shader group to out.
bool decodeShaderGroup(uint64_t base, uint64_t shaderGroup, int piece, int lod, EntityMaterials& out, bool readParams, bool readTextures) {
    uint8_t sgBuf[0x20] = {};
    if (!readMem(shaderGroup, sgBuf, sizeof sgBuf)) {
        out.error = "shaderGroup is not readable";
        return false;
    }
    uint64_t sgVt = 0, shArr = 0;
    uint16_t shCnt = 0;
    std::memcpy(&sgVt, sgBuf + 0x00, 8);
    std::memcpy(&shArr, sgBuf + kSgShadersArrOff, 8);
    std::memcpy(&shCnt, sgBuf + kSgShaderCntOff, 2);

    if (sgVt != base + kShaderGroupVtableRva) {
        out.error = "shaderGroup vtable mismatch (" + hex(sgVt) + ", expected " + hex(base + kShaderGroupVtableRva) + ")";
        return false;
    }
    if (shCnt == 0) return true;
    if (shCnt > kMaxShaders || !pointerLike(shArr)) {
        out.error = "implausible shader count or pointer (" + std::to_string(shCnt) + ")";
        return false;
    }

    std::vector<uint64_t> shPtrs(shCnt);
    if (!readMem(shArr, shPtrs.data(), size_t(shCnt) * 8)) {
        out.error = "shader pointer array is not readable";
        return false;
    }

    uint64_t globalTexTable = 0;
    if (readTextures) readMem(base + kGlobalTexTableRva, &globalTexTable, 8);

    const int first = int(out.shaders.size());  // the numbers go on over a ped's pieces
    out.shaders.reserve(out.shaders.size() + shCnt);
    for (uint16_t i = 0; i < shCnt; ++i) {
        const uint64_t shPtr = shPtrs[i];
        if (!pointerLike(shPtr)) continue;
        uint8_t shBuf[0x40] = {};
        if (!readMem(shPtr, shBuf, sizeof shBuf)) continue;

        DecodedShader ds;
        ds.index = first + int(i);
        ds.piece = piece;
        ds.lod = lod;
        ds.shaderPtr = shPtr;
        uint64_t fxPtr = 0, pCbufPtrs = 0, pTexPtrs = 0, pGpuCbufs = 0;
        std::memcpy(&fxPtr, shBuf + kShEffectOff, 8);
        std::memcpy(&pCbufPtrs, shBuf + kShCbufPtrsOff, 8);
        std::memcpy(&pTexPtrs, shBuf + kShTexPtrsOff, 8);
        std::memcpy(&pGpuCbufs, shBuf + kShGpuCbufsOff, 8);
        ds.effectPtr = fxPtr;
        ds.gpuCbufPtr = pGpuCbufs;

        if (!pointerLike(fxPtr)) {
            out.shaders.push_back(std::move(ds));
            continue;
        }

        uint64_t layoutPtr = 0, varMetaPtr = 0;
        readMem(fxPtr + kFxLayoutOff, &layoutPtr, 8);
        uint8_t fxTail[0x90] = {};
        if (readMem(fxPtr + kFxVarMetaOff, fxTail, sizeof fxTail)) {
            std::memcpy(&varMetaPtr, fxTail + 0, 8);
            std::memcpy(&ds.shaderHash, fxTail + (kFxNameHashOff - kFxVarMetaOff), 4);
            std::memcpy(&ds.effectIndex, fxTail + (kFxIndexOff - kFxVarMetaOff), 2);
        }
        if (const char* nm = coreShaderName(ds.shaderHash)) ds.shaderName = nm;
        ds.role = classifyShaderRole(ds.shaderName);

        uint8_t layBuf[0x58] = {};
        if (!pointerLike(layoutPtr) || !readMem(layoutPtr, layBuf, sizeof layBuf)) {
            out.shaders.push_back(std::move(ds));
            continue;
        }
        ds.cbufCount = layBuf[0];
        ds.texCount = layBuf[1];
        ds.paramCount = layBuf[4];
        std::memcpy(&ds.dataSize, layBuf + 6, 2);
        uint64_t cbufSizesPtr = 0;
        std::memcpy(&cbufSizesPtr, layBuf + 0x18, 8);
        uint64_t paramArrPtr = 0;
        std::memcpy(&paramArrPtr, layBuf + kLayParamsArrOff, 8);

        if (ds.paramCount == 0 || ds.paramCount > kMaxParams || !pointerLike4(paramArrPtr)) {
            out.shaders.push_back(std::move(ds));
            continue;
        }

        std::vector<uint8_t> pEntries(size_t(ds.paramCount) * 16);
        if (!readMem(paramArrPtr, pEntries.data(), pEntries.size())) {
            out.shaders.push_back(std::move(ds));
            continue;
        }

        // Read constant buffer pointer array + sizes (bounded to at most 8 cbufs)
        std::vector<uint64_t> cbufPtrs;
        std::vector<uint16_t> cbufSizes;
        if (ds.cbufCount > 0 && ds.cbufCount <= 8 && pointerLike4(pCbufPtrs)) {
            cbufPtrs.resize(ds.cbufCount);
            if (!readMem(pCbufPtrs, cbufPtrs.data(), cbufPtrs.size() * 8)) cbufPtrs.clear();
            else if (!cbufPtrs.empty()) ds.cbuf0Ptr = cbufPtrs[0];
            if (!cbufPtrs.empty() && pointerLike4(cbufSizesPtr)) {
                cbufSizes.resize(ds.cbufCount, 0);
                if (!readMem(cbufSizesPtr, cbufSizes.data(), cbufSizes.size() * 2)) cbufSizes.clear();
            }
        }

        // Read texture pointer array
        std::vector<uint64_t> texRawPtrs;
        if (readTextures && ds.texCount > 0 && ds.texCount <= 64 && pointerLike4(pTexPtrs)) {
            texRawPtrs.resize(ds.texCount);
            if (!readMem(pTexPtrs, texRawPtrs.data(), texRawPtrs.size() * 8)) texRawPtrs.clear();
        }

        // Read VarMeta constant entries starting at varMetaPtr + numTexVars * 24 (matches grmShader::SetVar 0x04F96890).
        // Note: varMetaPtr is frequently 4-byte aligned (e.g. 0x...9C on standard, 0x...CC on standard_2lyr).
        uint16_t numTexVars = 0;
        std::vector<uint8_t> vmConstBuf;
        if (readParams && pointerLike4(varMetaPtr)) {
            uint16_t maxVarIdx = 0;
            bool anyConst = false;
            for (uint16_t k = 0; k < ds.paramCount; ++k) {
                const uint8_t* pe = pEntries.data() + size_t(k) * 16;
                if (pe[12] == 3) {
                    uint16_t vi = 0;
                    std::memcpy(&vi, pe + 10, 2);
                    if (vi < 512u && (!anyConst || vi > maxVarIdx)) {
                        maxVarIdx = vi;
                        anyConst = true;
                    }
                }
            }
            if (anyConst && readMem(varMetaPtr, &numTexVars, 2)) {
                const uint64_t constBase = varMetaPtr + uint64_t(numTexVars) * 24ull;
                const size_t wantBytes = size_t(maxVarIdx + 1u) * 24u;
                vmConstBuf.resize(wantBytes);
                if (!readMem(constBase, vmConstBuf.data(), wantBytes)) {
                    size_t got = 0;
                    while (got < wantBytes) {
                        const size_t step = (std::min<size_t>)(240u, wantBytes - got);
                        if (!readMem(constBase + got, vmConstBuf.data() + got, step)) break;
                        got += step;
                    }
                    vmConstBuf.resize(got);
                }
            }
        }

        // Bulk-read each constant buffer ONCE per shader
        std::vector<std::vector<uint8_t>> cbufData;
        if (readParams && !cbufPtrs.empty()) {
            cbufData.resize(cbufPtrs.size());
            std::vector<uint32_t> needSz(cbufPtrs.size(), 0);
            for (size_t c = 0; c < cbufPtrs.size(); ++c) {
                if (c < cbufSizes.size() && cbufSizes[c] > 0 && cbufSizes[c] <= 4096u) needSz[c] = cbufSizes[c];
            }
            for (uint16_t k = 0; k < ds.paramCount; ++k) {
                const uint8_t* pe = pEntries.data() + size_t(k) * 16;
                if (pe[12] != 3) continue;
                uint16_t ci = 0, vi = 0;
                std::memcpy(&ci, pe + 8, 2);
                std::memcpy(&vi, pe + 10, 2);
                const size_t vmOff = size_t(vi) * 24u;
                if (ci < needSz.size() && vmOff + 24u <= vmConstBuf.size()) {
                    const uint8_t vt = vmConstBuf[vmOff + 8];
                    uint16_t bo = 0;
                    std::memcpy(&bo, vmConstBuf.data() + vmOff + 12, 2);
                    const uint32_t bsz = vt < 15 ? kVarTypeBytes[vt] : 0;
                    if (bsz > 0 && bsz <= 16 && uint32_t(bo) + bsz <= 4096u) {
                        needSz[ci] = (std::max)(needSz[ci], uint32_t(bo) + bsz);
                    }
                }
            }
            for (size_t c = 0; c < cbufPtrs.size(); ++c) {
                if (needSz[c] > 0 && pointerLike4(cbufPtrs[c])) {
                    cbufData[c].resize(needSz[c]);
                    if (!readMem(cbufPtrs[c], cbufData[c].data(), needSz[c])) cbufData[c].clear();
                }
            }
        }

        for (uint16_t k = 0; k < ds.paramCount; ++k) {
            const uint8_t* pe = pEntries.data() + size_t(k) * 16;
            uint32_t h0 = 0, h1 = 0;
            uint16_t cbufOrSlot = 0, varIdx = 0;
            std::memcpy(&h0, pe + 0, 4);
            std::memcpy(&h1, pe + 4, 4);
            std::memcpy(&cbufOrSlot, pe + 8, 2);
            std::memcpy(&varIdx, pe + 10, 2);
            const uint8_t kind = pe[12];

            if (kind == 0) {
                if (!readTextures) continue;
                DecodedTex dt;
                dt.slot = int(cbufOrSlot);
                dt.paramHash = h1 ? h1 : h0;
                if (const char* pn = coreParamName(dt.paramHash)) dt.paramName = pn;
                else if (h0 && h0 != dt.paramHash) { if (const char* pn0 = coreParamName(h0)) dt.paramName = pn0; }
                if (cbufOrSlot < texRawPtrs.size()) {
                    dt.rawPtr = texRawPtrs[cbufOrSlot];
                    const bool ext = (dt.rawPtr >> 63) != 0;
                    dt.embedded = !ext && dt.rawPtr != 0;
                    uint64_t texObj = 0;
                    if (!ext) {
                        texObj = dt.rawPtr;
                    } else if (pointerLike(globalTexTable)) {
                        const uint64_t ref = dt.rawPtr & 0x7FFFFFFFFFFFFFFFull;
                        dt.extRef = ref;
                        dt.key = storedKey(base, dt.rawPtr);
                        uint16_t tidx = 0;
                        if (pointerLike(ref) && readMem(ref + 6, &tidx, 2)) {
                            uint8_t entry[16] = {};
                            if (readMem(globalTexTable + uint64_t(tidx) * 16, entry, 16)) {
                                const uint8_t cnt = (std::min)(entry[0xC], entry[0xE]);
                                uint64_t holder = 0;
                                std::memcpy(&holder, entry, 8);
                                if (cnt > 0 && pointerLike(holder)) readMem(holder + 0x28, &texObj, 8);
                            }
                        }
                    }
                    dt.texObj = texObj;
                    if (pointerLike(texObj)) {
                        uint64_t sub8 = 0;
                        if (readMem(texObj + 8, &sub8, 8) && pointerLike(sub8)) {
                            uint16_t wh[2] = {};
                            if (readMem(sub8 + 0x38, wh, 4)) {
                                dt.width = wh[0];
                                dt.height = wh[1];
                            }
                        }
                    }
                }
                ds.textures.push_back(std::move(dt));
            } else if (kind == 3) {
                if (!readParams) continue;
                DecodedParam dp;
                dp.handle = uint8_t(k + 1);  // 1-based handle expected by grmShader::SetVar
                dp.index = int(k);
                dp.semanticHash = h0;
                dp.hash = h1 ? h1 : h0;
                if (const char* pn = coreParamName(dp.hash)) dp.name = pn;
                else if (const char* pn0 = coreParamName(dp.semanticHash)) dp.name = pn0;
                dp.cbuf = cbufOrSlot;

                const size_t vmOff = size_t(varIdx) * 24u;
                if (vmOff + 24u <= vmConstBuf.size()) {
                    dp.varType = vmConstBuf[vmOff + 8];
                    uint16_t ac = 0, bo = 0;
                    std::memcpy(&ac, vmConstBuf.data() + vmOff + 10, 2);
                    std::memcpy(&bo, vmConstBuf.data() + vmOff + 12, 2);
                    dp.arrayCount = ac ? ac : 1;
                    dp.byteOff = bo;
                    dp.byteSize = dp.varType < 15 ? kVarTypeBytes[dp.varType] : 0;

                    if (dp.varType >= 15) {
                        dp.decodeNote = "unknown varType " + std::to_string(dp.varType);
                    } else if (dp.byteSize > 16) {
                        dp.decodeNote = std::string(varTypeName(dp.varType)) + " (" + std::to_string(dp.byteSize) + " bytes, not expanded)";
                    } else if (dp.cbuf >= cbufPtrs.size() || !pointerLike4(cbufPtrs[dp.cbuf])) {
                        dp.decodeNote = "cbuf " + std::to_string(dp.cbuf) + " pointer unavailable";
                    } else if (dp.cbuf < cbufData.size() && size_t(dp.byteOff) + dp.byteSize <= cbufData[dp.cbuf].size()) {
                        std::memcpy(dp.raw, cbufData[dp.cbuf].data() + dp.byteOff, dp.byteSize);
                        dp.decoded = true;
                    } else if (readMem(cbufPtrs[dp.cbuf] + dp.byteOff, dp.raw, dp.byteSize)) {
                        dp.decoded = true;
                    } else {
                        dp.decodeNote = "cbuf memory unreadable";
                    }
                } else {
                    dp.decodeNote = "VarMeta out of range (numTex=" + std::to_string(numTexVars) +
                                    " varIdx=" + std::to_string(varIdx) + " buf=" + std::to_string(vmConstBuf.size()) + ")";
                }
                ds.params.push_back(std::move(dp));
            }
        }
        out.shaders.push_back(std::move(ds));
    }

    return true;
}

// ---- Reading an entity's materials (live or simulator) --------------------------------------
bool readEntityMaterials(Ent e, EntityMaterials& out, bool readParams, bool readTextures, bool preferClone = true) {
    const double t0 = nowMs();
    out.ent = e;
    out.kind = entityKind(e);

    if (simMode()) {
        const SimMaterialsV2* sm = simMaterials();
        if (!sm) { out.error = "simulator materials bridge unavailable"; return false; }
        SimMatShader shBuf[64] = {};
        int cloned = 0, hasTint = 0, tintIdx = 0, hasEcs = 0;
        const int nSh = sm->inspect_entity(e.a, e.b, &out.drawable, &out.shaderGroup,
                                           &cloned, &hasTint, &tintIdx, &hasEcs, shBuf, 64);
        if (nSh < 0) { out.error = "entity has no drawable in simulator"; return false; }
        out.sharedShaderGroup = out.shaderGroup;
        out.clonedInstance = cloned != 0;
        out.canCloneInstance = sm->clone_entity != nullptr;
        out.hasTintEffect = hasTint != 0;
        out.tintIndex = tintIdx;
        out.hasEcsOverrideComp = hasEcs != 0;
        for (int i = 0; i < nSh; ++i) {
            DecodedShader ds;
            ds.index = i;
            ds.shaderPtr = shBuf[i].shaderPtr;
            ds.effectPtr = shBuf[i].effectPtr;
            ds.shaderHash = shBuf[i].shaderHash;
            ds.effectIndex = shBuf[i].effectIndex;
            if (const char* nm = coreShaderName(ds.shaderHash)) ds.shaderName = nm;
            ds.role = classifyShaderRole(ds.shaderName);
            ds.cbufCount = shBuf[i].cbufCount;
            ds.texCount = shBuf[i].texCount;
            ds.paramCount = shBuf[i].paramCount;
            ds.dataSize = shBuf[i].dataSize;
            SimMatParam pBuf[128] = {};
            const int nP = sm->inspect_shader(ds.shaderPtr, pBuf, 128);
            for (int k = 0; k < nP; ++k) {
                const SimMatParam& sp = pBuf[k];
                if (sp.kind == 0) {
                    if (!readTextures) continue;
                    DecodedTex dt;
                    dt.slot = int(sp.cbuf);
                    dt.paramHash = sp.hash;
                    if (const char* pn = coreParamName(sp.hash)) dt.paramName = pn;
                    dt.embedded = sp.texEmbedded != 0;
                    dt.width = sp.texWidth;
                    dt.height = sp.texHeight;
                    dt.texObj = sp.texObj;
                    dt.rawPtr = sp.texObj;
                    ds.textures.push_back(std::move(dt));
                } else if (sp.kind == 3) {
                    if (!readParams) continue;
                    DecodedParam dp;
                    dp.handle = sp.handle;
                    dp.index = k;
                    dp.hash = sp.hash;
                    dp.semanticHash = sp.semanticHash;
                    if (const char* pn = coreParamName(sp.hash)) dp.name = pn;
                    else if (const char* pn2 = coreParamName(sp.semanticHash)) dp.name = pn2;
                    dp.varType = sp.varType;
                    dp.cbuf = sp.cbuf;
                    dp.byteOff = sp.offset;
                    dp.arrayCount = sp.arrayCount ? sp.arrayCount : 1;
                    dp.byteSize = sp.varType < 15 ? kVarTypeBytes[sp.varType] : 0;
                    if (dp.byteSize >= 4 && dp.byteSize <= 16) {
                        std::memcpy(dp.raw, sp.vals, dp.byteSize);
                        dp.decoded = true;
                    }
                    ds.params.push_back(std::move(dp));
                }
            }
            out.shaders.push_back(std::move(ds));
        }
        out.elapsedUs = (nowMs() - t0) * 1000.0;
        return true;
    }

    const uint64_t base = gameBaseAddr();
    out.entPtr = sehResolveEntity(base + kEntityResolveRva, e.a, e.b);
    if (!pointerLike(out.entPtr)) {
        out.error = "could not resolve entity pointer from handle";
        return false;
    }

    uint8_t entHead[0xA0] = {};
    if (!readMem(out.entPtr, entHead, sizeof entHead)) {
        out.error = "entity memory is not readable";
        return false;
    }
    std::memcpy(&out.modelInfoPtr, entHead + kEntModelInfoOff, 8);
    std::memcpy(&out.drawHandler, entHead + kEntDrawHdrOff, 8);
    uint32_t ecsId = 0;
    std::memcpy(&ecsId, entHead + kEntEcsIdOff, 4);

    if (pointerLike(out.modelInfoPtr)) {
        uint8_t mi[12] = {};
        if (readMem(out.modelInfoPtr + kModelKeyOff, mi, sizeof mi)) {
            std::memcpy(&out.modelKey, mi, 8);
            std::memcpy(&out.modelJoaat, mi + (kModelJoaatOff - kModelKeyOff), 4);
        }
    }

    // Check per-instance ECS material override component (g_0ABBE908)
    if (ecsId && ecsLookupAvailable()) {
        uint8_t compType = 0;
        if (readMem(base + kMatCompTypeRva, &compType, 1)) {
            const uint64_t ecsObj = sehEcsFromId(base + kEcsEntityFromIdRva, ecsId);
            if (pointerLike(ecsObj)) {
                uint8_t slotByte = 0x1Eu;
                if (readMem(ecsObj + uint64_t(compType) * 6 + 0x19, &slotByte, 1) && slotByte != 0x1Eu && slotByte < 30) {
                    uint64_t compPtr = 0;
                    if (readMem(ecsObj + uint64_t(slotByte) * 8 + 0xA0, &compPtr, 8) && pointerLike(compPtr)) {
                        out.hasEcsOverrideComp = true;
                    }
                }
            }
        }
    }

    if (!pointerLike(out.drawHandler)) {
        out.error = "entity has no drawHandler (+0x28 is null)";
        return false;
    }

    uint8_t dhBuf[0x30] = {};
    if (!readMem(out.drawHandler, dhBuf, sizeof dhBuf)) {
        out.error = "entity drawHandler is not readable";
        return false;
    }
    std::memcpy(&out.drawable, dhBuf + kDhDrawableOff, 8);

    // Check per-instance clone gate (+0x11C == 0xFFFF), active clone flag (+0x127 & 0x10), and +0x129 bit 2 (variant gate writer)
    uint16_t cloneGate = 0;
    uint8_t cloneFlags = 0, varFlags = 0;
    if (readMem(out.drawHandler + kDhCloneGateOff, &cloneGate, 2) &&
        readMem(out.drawHandler + kDhCloneFlagOff, &cloneFlags, 1) &&
        readMem(out.drawHandler + kDhVarFlagOff, &varFlags, 1)) {
        out.canCloneInstance = (cloneGate == 0xFFFFu) && ((varFlags & kDhVarGateBit) == 0);
    }

    // Check CCustomShaderEffectTint (id == 0 in drawHandler + 0x18 extension list)
    uint32_t fxCnt = 0;
    uint64_t fxArr = 0, fxMask = 0;
    std::memcpy(&fxCnt, dhBuf + kDhFxCountOff, 4);
    std::memcpy(&fxArr, dhBuf + kDhFxArrayOff, 8);
    std::memcpy(&fxMask, dhBuf + kDhFxMaskOff, 8);
    if (((fxMask >> 31) & 1ull) && fxCnt > 0 && fxCnt <= 32 && pointerLike(fxArr)) {
        uint64_t fxPtrs[32] = {};
        if (readMem(fxArr, fxPtrs, size_t(fxCnt) * 8)) {
            for (uint32_t i = 0; i < fxCnt; ++i) {
                uint32_t id10 = 0xFFFFFFFFu;
                if (pointerLike(fxPtrs[i]) && readMem(fxPtrs[i] + 0x10, &id10, 4) && id10 == 0) {
                    out.hasTintEffect = true;
                    break;
                }
            }
        }
    }
    if (out.hasTintEffect && hasNative(kNatGetObjectTintIndex)) {
        uint64_t a2[2] = {e.a, e.b};
        int64_t ti = 0;
        if (callInt(kNatGetObjectTintIndex, a2, 2, &ti)) out.tintIndex = int(ti);
    }

    if (!pointerLike(out.drawable)) {
        out.error = "entity has no drawable (drawHandler+0x08 is null)";
        return false;
    }
    if (!readMem(out.drawable + kDrShaderGrpOff, &out.sharedShaderGroup, 8) || !pointerLike(out.sharedShaderGroup)) {
        out.error = "drawable has no shaderGroup (drawable+0x10 is null)";
        return false;
    }
    out.shaderGroup = out.sharedShaderGroup;

    // If this entity has a per-instance cloned grmShaderGroup (either engine-flagged or pinned by us), read it via GetClonedSg (0x05094FA0)
    const bool hasActiveClone = ((cloneFlags & kDhCloneFlagBit) != 0) ||
                                (cloneGate == kDhPinnedGate && g_clonedInstances.count(EntKey{e.a, e.b}) != 0);
    if (preferClone && hasActiveClone && materialsCloneAvailable()) {
        uint64_t clonedSg = 0;
        if (sehGetClonedSg(base + kGetClonedSgRva, out.drawHandler, &clonedSg) == 0 && pointerLike(clonedSg)) {
            out.shaderGroup = clonedSg;
            out.clonedInstance = true;
        }
    }

    if (const Cloth cloth = clothOf(base, out.drawHandler); cloth.is) {
        if (!cloth.ready) out.canCloneInstance = false;
        else if (cloth.group) out.canCloneInstance = true;
        if (!cloth.ready) out.cloneNote = "this prop is drawn as clothing is, and the game makes that ready when it is first in the picture: have the camera on it for a moment, then colour it";
        if (cloth.group) {
            const auto rec = g_clonedInstances.find(EntKey{e.a, e.b});
            const bool ours = rec != g_clonedInstances.end() && rec->second.cloth && rec->second.clonedSg == cloth.group;
            out.clothGroup = cloth.group;
            out.sharedShaderGroup = ours ? rec->second.clothWas : cloth.group;
            out.clonedInstance = ours;
            out.shaderGroup = preferClone ? cloth.group : out.sharedShaderGroup;
        }
    }
    if (!decodeShaderGroup(base, out.shaderGroup, -1, 0, out, readParams, readTextures)) return false;
    if (out.kind == "ped") {
        // A piece that cannot be read is left out: the others still count.
        std::vector<PedPiece> pieces = readPedPieces(base, out.drawHandler);
        int last = -1;
        for (const PedPiece& p : pieces) {
            const std::string was = out.error;
            if (decodeShaderGroup(base, p.shaderGroup, p.piece, p.lod, out, readParams, readTextures)) { if (p.piece != last) { ++out.pieces; last = p.piece; } }
            else out.error = was;
        }
    }
    out.elapsedUs = (nowMs() - t0) * 1000.0;
    return true;
}

// ---- JSON formatting helpers ----------------------------------------------------------------
double round4(float v) { return std::isfinite(v) ? std::round(double(v) * 10000.0) / 10000.0 : 0.0; }

Json decodeValueJson(uint8_t varType, const uint8_t* raw, uint32_t byteSize) {
    const int n = varTypeElements(varType);
    if (n <= 0 || byteSize > 16) return Json();
    if (varType == 0) {
        uint32_t v = 0;
        std::memcpy(&v, raw, 4);
        return Json(v != 0);
    }
    if (isFloatType(varType)) {
        if (n == 1) {
            float f = 0;
            std::memcpy(&f, raw, 4);
            return std::isfinite(f) ? Json(round4(f)) : Json("NaN");
        }
        Json arr = Json::array();
        for (int i = 0; i < n; ++i) {
            float f = 0;
            std::memcpy(&f, raw + i * 4, 4);
            arr.push(std::isfinite(f) ? Json(round4(f)) : Json("NaN"));
        }
        return arr;
    }
    if (isIntType(varType)) {
        if (n == 1) { int32_t v = 0; std::memcpy(&v, raw, 4); return Json(double(v)); }
        Json arr = Json::array();
        for (int i = 0; i < n; ++i) { int32_t v = 0; std::memcpy(&v, raw + i * 4, 4); arr.push(double(v)); }
        return arr;
    }
    if (isUintType(varType)) {
        if (n == 1) { uint32_t v = 0; std::memcpy(&v, raw, 4); return Json(double(v)); }
        Json arr = Json::array();
        for (int i = 0; i < n; ++i) { uint32_t v = 0; std::memcpy(&v, raw + i * 4, 4); arr.push(double(v)); }
        return arr;
    }
    return Json();
}

// ---- Instance clone creation & restore helpers ----------------------------------------------
struct RestoreOneResult {
    bool ok = false;
    bool stale = false;
    std::string why;
};

void dropRetired() {
    for (size_t i = 0; i < g_retired.size();) {
        Retired& r = g_retired[i];
        if (++r.frames < 30 || nowMs() - r.sinceMs < 1000) { ++i; continue; }
        const Retired now = r;
        g_retired.erase(g_retired.begin() + ptrdiff_t(i));
        uint64_t vt = 0;
        if (now.model) letGoOfModel(now.model);
        else if (now.shader) {
            if (const unsigned fault = sehShaderEnd(gameBaseAddr() + adr::shader_end, gameBaseAddr() + adr::block_free, now.shader)) evidenceRecord("materials:endShader", "faulted", hex32(fault));
        }
        else if (readMem(now.group, &vt, 8) && vt == gameBaseAddr() + kShaderGroupVtableRva) {
            if (const unsigned fault = sehDestroyGroup(now.group)) evidenceRecord("materials:destroyGroup", "faulted", hex32(fault));
        }
    }
}

uint64_t drawDataOf(Ent e) {
    const uint64_t at = sehResolveEntity(gameBaseAddr() + kEntityResolveRva, e.a, e.b);
    uint64_t dh = 0;
    return pointerLike(at) && readMem(at + kEntDrawHdrOff, &dh, 8) ? dh : 0;
}

RestoreOneResult releaseCloneRecord(const ClonedRec& rec);
bool ensureInstanceClone(Ent e, const EntityMaterials& em, int connId, uint64_t connGen,
                         bool& ownedCloneOut, std::string& why) {
    const EntKey ek{e.a, e.b};
    if (em.clonedInstance) {
        ownedCloneOut = (g_clonedInstances.find(ek) != g_clonedInstances.end());
        return true;
    }
    if (!materialsCloneAvailable(&why)) return false;
    if (!em.canCloneInstance) {
        why = !em.cloneNote.empty() ? em.cloneNote : "entity drawHandler+0x11C != 0xFFFF (engine disallows shaderGroup cloning on this entity)";
        return false;
    }
    if (simMode()) {
        const uint64_t sg = simMaterials()->clone_entity(e.a, e.b);
        if (!sg) { why = "simulator clone_entity failed"; return false; }
        g_clonedInstances[ek] = ClonedRec{e, 0, sg, connId, connGen, true};
        ownedCloneOut = true;
        return true;
    }
    // Its record from before it was drawn from other data, when no frame has passed since.
    if (const auto it = g_clonedInstances.find(ek); it != g_clonedInstances.end()) {
        const ClonedRec before = it->second;
        g_clonedInstances.erase(it);
        releaseCloneRecord(before);
    }
    uint64_t clonedSg = 0, old = 0, drawKind = 0;
    if (!readMem(em.drawHandler, &drawKind, 8)) { why = "entity drawHandler is not readable"; return false; }
    if (em.clothGroup) {
        uint8_t mine = 0;
        readMem(em.drawHandler + kDhClothMineOff, &mine, 1);
        if (const unsigned fault = sehOwnCloth(g_cloneCalls, em.drawHandler, em.clothGroup, &clonedSg)) {
            if (clonedSg) retireGroup(clonedSg);
            why = "copying the shader group of a cloth prop failed (" + hex32(fault) + ")";
            return false;
        }
        g_clonedInstances[ek] = ClonedRec{e, em.drawHandler, clonedSg, connId, connGen, false, drawKind, true, em.clothGroup, mine};
        ownedCloneOut = true;
        return true;
    }
    const unsigned fault = sehOwnCopy(g_cloneCalls, em.drawHandler, em.sharedShaderGroup, &clonedSg, &old);
    if (old) retireGroup(old);  // of an entity that stood at this address before
    if (fault) {
        if (fault == 3u && clonedSg) { retireGroup(clonedSg); why = "the game's table of copied shader groups takes no more"; return false; }
        if (fault == 2u) { why = "the game gave no memory for a copy of the shader group"; return false; }
        g_cloneState = -1;
        g_cloneWhy = "copying a shader group faulted (" + hex32(fault) + "); disabled for this session";
        evidenceRecord("materials:cloneForDh", "faulted", g_cloneWhy);
        why = g_cloneWhy;
        return false;
    }
    g_clonedInstances[ek] = ClonedRec{e, em.drawHandler, clonedSg, connId, connGen, false, drawKind};
    ownedCloneOut = true;
    return true;
}

// A thing that was deleted or streamed out is still drawn for a moment, and its draw data is freed when the game is done
// with it. Taking the entry out before that ends the game (24 December, +0x509510D: the number says there is a copy and the
// table has none). So the entry, the copy and the models of its textures stay until the draw data is no longer what it was:
// the first thing its destructor does is to write another class into it. The game itself destroys copies at that moment.
struct Left { uint64_t drawHandler, kind, group; std::vector<uint64_t> models; };
std::vector<Left> g_left;
bool stillDrawData(uint64_t at, uint64_t kindThen) {
    uint64_t kind = 0;
    uint16_t number = 0;
    return readMem(at, &kind, 8) && kind == kindThen && readMem(at + kDhCloneGateOff, &number, 2) && number == kDhPinnedGate;
}
// An entry that stays for good is not harmless: a new thing at that address with a variation of its own looks into the table
// without ever having been coloured. So the list outlasts this module, in a named piece of memory of the game's process
// whose handle stays open on purpose (as in scale.cpp): the next module goes on with it.
struct KeptLeft {
    static constexpr uint32_t kMost = 4096;
    uint32_t count;
    struct { uint64_t drawHandler, kind, group; } at[kMost];
};
KeptLeft* keptLeft() {
    static KeptLeft* list = [] {
        const std::wstring name = L"Local\\AuteurOwnMaterials-" + std::to_wstring(GetCurrentProcessId()) + L"-" + std::to_wstring(sizeof(KeptLeft));
        const HANDLE map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(KeptLeft), name.c_str());
        return map ? static_cast<KeptLeft*>(MapViewOfFile(map, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(KeptLeft))) : nullptr;
    }();
    return list;
}
void takeOverLeft() {
    static bool done = false;
    if (done || simMode()) return;
    done = true;
    KeptLeft* k = keptLeft();
    for (uint32_t i = 0; k && i < k->count && i < KeptLeft::kMost; ++i) g_left.push_back({k->at[i].drawHandler, k->at[i].kind, k->at[i].group, {}});
    if (k) k->count = 0;
}
void takeOutLeft() {
    for (size_t i = 0; i < g_left.size() && materialsCloneAvailable();) {
        if (stillDrawData(g_left[i].drawHandler, g_left[i].kind)) { ++i; continue; }
        const Left l = g_left[i];
        g_left.erase(g_left.begin() + ptrdiff_t(i));
        bool had = false;  // not there: something new at that address was coloured, and its entry went over this one
        if (const unsigned fault = sehLetGo(g_cloneCalls, l.drawHandler, l.group, false, &had)) {
            g_cloneState = -1;
            g_cloneWhy = "taking out the copied shader group of a deleted entity faulted (" + hex32(fault) + "); disabled for this session";
            evidenceRecord("materials:takeOutLeft", "faulted", g_cloneWhy);
        }
        if (had) retireGroup(l.group);
        for (uint64_t m : l.models) unpinSourceModel(m);
    }
}

// Gives the models that its textures came from; whoever calls lets them go.
std::vector<uint64_t> eraseChildOverridesForEnt(const EntKey& ek) {
    std::vector<uint64_t> models;
    for (auto it = g_overrides.begin(); it != g_overrides.end();) {
        if (it->second.ownerEnt == ek) it = g_overrides.erase(it);
        else ++it;
    }
    for (auto it = g_texOverrides.begin(); it != g_texOverrides.end();) {
        if (it->second.ownerEnt == ek) {
            if (it->second.pinnedModelKey) models.push_back(it->second.pinnedModelKey);
            it = g_texOverrides.erase(it);
        } else {
            ++it;
        }
    }
    for (size_t i = 0; i < g_replaced.size();) {
        if (!(g_replaced[i].ownerEnt == ek)) { ++i; continue; }
        if (g_replaced[i].pinnedModelKey) models.push_back(g_replaced[i].pinnedModelKey);
        g_replaced.erase(g_replaced.begin() + ptrdiff_t(i));
    }
    return models;
}

struct LeftModel { uint64_t drawHandler, kind, model; };
std::vector<LeftModel> g_leftModels;
bool hasClothCopy(const ClonedRec& rec) {
    uint64_t kind = 0, group = 0;
    return readMem(rec.drawHandler, &kind, 8) && kind == rec.drawKind && readMem(rec.drawHandler + kDhClothGroupOff, &group, 8) && group == rec.clonedSg;
}

RestoreOneResult releaseCloneRecord(const ClonedRec& rec) {
    RestoreOneResult r;
    const EntKey ek{rec.ent.a, rec.ent.b};
    std::vector<uint64_t> models = eraseChildOverridesForEnt(ek);
    if (rec.simulated) {
        const SimMaterialsV2* sm = simMaterials();
        if (!sm || !sm->remove_clone) { r.why = "simulator remove_clone unavailable"; return r; }
        if (!entityExists(rec.ent)) { r.stale = true; r.why = "entity was already deleted"; return r; }
        r.ok = sm->remove_clone(rec.ent.a, rec.ent.b) != 0;
        if (!r.ok) { r.stale = true; r.why = "clone already removed"; }
        return r;
    }
    if (!materialsCloneAvailable(&r.why)) return r;  // the copy stays in use, and so do the models
    const bool there = entityExists(rec.ent);
    if (rec.cloth) {
        if (there && drawDataOf(rec.ent) == rec.drawHandler && hasClothCopy(rec)) {
            if (const unsigned fault = sehClothBack(rec.drawHandler, rec.clothWas, rec.clothMine)) { r.why = "the group of a cloth prop could not be put back (" + hex32(fault) + ")"; return r; }
            retireGroup(rec.clonedSg);
            for (uint64_t m : models) unpinSourceModel(m);
            r.ok = true;
            return r;
        }
        // The game ends the copy with the draw data; the models its textures came from stay until then.
        for (uint64_t m : models) g_leftModels.push_back({rec.drawHandler, rec.drawKind, m});
        if (rec.clothMine) retireGroup(rec.clothWas);
        r.stale = true;
        r.why = there ? "the entity is drawn from other data now" : "entity was already deleted";
        return r;
    }
    if (!there || drawDataOf(rec.ent) != rec.drawHandler) {
        g_left.push_back({rec.drawHandler, rec.drawKind, rec.clonedSg, std::move(models)});
        r.stale = true;
        r.why = there ? "the entity is drawn from other data now" : "entity was already deleted";
        return r;
    }
    bool had = false;
    if (const unsigned fault = sehLetGo(g_cloneCalls, rec.drawHandler, rec.clonedSg, true, &had)) {
        g_cloneState = -1;
        g_cloneWhy = "giving back a copied shader group faulted (" + hex32(fault) + "); disabled for this session";
        evidenceRecord("materials:removeClonedSg", "faulted", g_cloneWhy);
        r.why = g_cloneWhy;
        return r;
    }
    if (had) retireGroup(rec.clonedSg);
    for (uint64_t m : models) unpinSourceModel(m);
    r.ok = true;
    return r;
}

// A ped's pieces go when it changes clothes or is deleted, and their shaders with them. The next garment can get the same
// address, so an address alone proves nothing: what stands there now has to be what was put there. If it is not, the piece
// is another one, and the texture that the old one had is freed memory.
bool sameTexture(const DecodedTex& now, const TexOverrideRec& rec) {
    return now.texObj == rec.curTexObj || (rec.curExtRef != 0 && now.extRef == rec.curExtRef);
}
bool sameValue(const DecodedParam& now, const OverrideRec& rec) {
    return now.byteSize == rec.byteSize && std::memcmp(now.raw, rec.curBytes, std::min<size_t>(rec.byteSize, sizeof rec.curBytes)) == 0;
}
bool standsThere(const EntityMaterials& em, const TexOverrideRec& rec) {
    for (const auto& s : em.shaders) if (s.piece >= 0 && s.shaderPtr == rec.shaderPtr && s.effectPtr == rec.effectPtr)
        for (const auto& x : s.textures) if (x.slot == int(rec.slot)) return sameTexture(x, rec);
    return false;
}
bool standsThere(const EntityMaterials& em, const OverrideRec& rec) {
    for (const auto& s : em.shaders) if (s.piece >= 0 && s.shaderPtr == rec.shaderPtr && s.effectPtr == rec.effectPtr)
        for (const auto& x : s.params) if (x.handle == rec.handle) return sameValue(x, rec);
    return false;
}
template <class Rec> bool pieceIsGone(const Rec& rec) {
    if (hasOwnerEnt(rec.ownerEnt) && !entityExists(Ent{rec.ownerEnt.a, rec.ownerEnt.b})) return true;  // its copy went with it
    if (!hasOwnerEnt(rec.pieceOf)) return false;
    const Ent ped{rec.pieceOf.a, rec.pieceOf.b};
    EntityMaterials em;
    return !entityExists(ped) || !readEntityMaterials(ped, em, true, true, true) || !standsThere(em, rec);
}

RestoreOneResult restoreRecord(const OverrideRec& rec) {
    RestoreOneResult r;
    if (pieceIsGone(rec)) { r.stale = true; r.why = "the entity is gone, or the ped no longer wears this piece"; return r; }
    if (rec.simulated) {
        const SimMaterialsV2* sm = simMaterials();
        if (!sm) { r.why = "simulator materials bridge unavailable"; return r; }
        float vals[4] = {};
        const int n = std::min<int>(4, int(rec.byteSize / 4));
        std::memcpy(vals, rec.origBytes, size_t(n) * 4);
        r.ok = sm->set_param(rec.shaderPtr, rec.handle, vals, n) != 0;
        if (!r.ok) r.stale = true;
        return r;
    }
    if (!materialsWriteAvailable(&r.why)) return r;
    uint64_t curEffect = 0;
    if (!pointerLike(rec.shaderPtr) || !readMem(rec.shaderPtr + kShEffectOff, &curEffect, 8) || curEffect != rec.effectPtr) {
        r.stale = true;
        r.why = "shader is no longer resident (model streamed out)";
        return r;
    }
    const unsigned fault = sehShaderSetVar(gameBaseAddr() + kShaderSetVarRva, rec.shaderPtr, rec.handle, rec.origBytes, rec.byteSize);
    if (fault) {
        g_setVarState = -1;
        g_setVarWhy = "grmShader::SetVar faulted (" + hex32(fault) + "); disabled for this session";
        evidenceRecord("materials:setVar", "faulted", g_setVarWhy);
        r.why = g_setVarWhy;
        return r;
    }
    r.ok = true;
    return r;
}

RestoreOneResult restoreTexRecord(const TexOverrideRec& rec) {
    RestoreOneResult r;
    if (pieceIsGone(rec)) { r.stale = true; r.why = "the entity is gone, or the ped no longer wears this piece"; return r; }
    if (rec.simulated) {
        const SimMaterialsV2* sm = simMaterials();
        if (!sm || !sm->set_texture) { r.why = "simulator set_texture unavailable"; return r; }
        r.ok = sm->set_texture(rec.shaderPtr, rec.slot, rec.origTexObj, rec.origWidth, rec.origHeight, rec.origEmbedded) != 0;
        if (!r.ok) r.stale = true;
        return r;
    }
    if (!materialsTextureWriteAvailable(&r.why)) return r;
    uint64_t curEffect = 0;
    if (!pointerLike(rec.shaderPtr) || !readMem(rec.shaderPtr + kShEffectOff, &curEffect, 8) || curEffect != rec.effectPtr) {
        r.stale = true;
        r.why = "shader is no longer resident (model streamed out)";
        return r;
    }
    if (rec.origExtRef) {
        uint16_t probe = 0;
        if (!pointerLike(rec.origExtRef) || !readMem(rec.origExtRef + 6, &probe, 2)) {
            r.stale = true;
            r.why = "original external texture reference is no longer readable";
            return r;
        }
    }
    const unsigned fault = sehShaderSetTexture(gameBaseAddr() + kSetTextureRva, rec.shaderPtr, rec.slot, 0, rec.origTexObj, rec.origExtRef);
    if (fault) {
        g_setTexState = -1;
        g_setTexWhy = "grmShader::SetTexture faulted (" + hex32(fault) + "); disabled for this session";
        evidenceRecord("materials:setTexture", "faulted", g_setTexWhy);
        r.why = g_setTexWhy;
        return r;
    }
    r.ok = true;
    return r;
}

// Where a shader stands: the group of the entity (or of one of its pieces) that lists it, and its number there.
bool placeOf(uint64_t base, const EntityMaterials& em, uint64_t shaderPtr, uint64_t& group, int& at) {
    std::vector<uint64_t> groups{em.shaderGroup};
    if (em.kind == "ped") for (const PedPiece& p : readPedPieces(base, em.drawHandler)) groups.push_back(p.shaderGroup);
    for (uint64_t sg : groups) {
        uint64_t list = 0, one = 0;
        uint16_t n = 0;
        if (!readMem(sg + kSgShadersArrOff, &list, 8) || !readMem(sg + kSgShaderCntOff, &n, 2) || n > kMaxShaders) continue;
        for (int i = 0; i < int(n); ++i) if (readMem(list + uint64_t(i) * 8, &one, 8) && one == shaderPtr) { group = sg; at = i; return true; }
    }
    return false;
}

// Gives a group that the game ends its own shader back. When the group went, ours went with it and the original is ended here.
// The model ours came from stays until the draw data is another's, as with the copies in g_left.
RestoreOneResult putShaderBack(const Replaced& rec) {
    RestoreOneResult r;
    const Ent e{rec.pieceOf.a, rec.pieceOf.b};
    EntityMaterials em;
    uint64_t group = 0, list = 0;
    int at = 0;
    const bool there = entityExists(e);
    if (there && !readEntityMaterials(e, em, false, false, true)) { r.why = "the materials of the entity cannot be read just now: " + em.error; return r; }
    if (there && placeOf(gameBaseAddr(), em, rec.ours, group, at) && readMem(group + kSgShadersArrOff, &list, 8)) {
        bool put = false;
        const unsigned fault = sehPutShader(list + uint64_t(at) * 8, rec.ours, rec.orig, &put);
        if (fault || !put) { r.why = "the original material could not be put back" + (fault ? " (" + hex32(fault) + ")" : std::string()); return r; }
        retireShader(rec.ours);
        unpinSourceModel(rec.pinnedModelKey);
        r.ok = true;
        return r;
    }
    retireShader(rec.orig);
    if (rec.pinnedModelKey) g_leftModels.push_back({rec.drawHandler, rec.drawKind, rec.pinnedModelKey});
    r.stale = true;
    r.why = there ? "the piece that had it is no longer worn" : "entity was already deleted";
    return r;
}
void dropLeftModels() {
    for (size_t i = 0; i < g_leftModels.size();) {
        uint64_t kind = 0;
        if (readMem(g_leftModels[i].drawHandler, &kind, 8) && kind == g_leftModels[i].kind) { ++i; continue; }
        unpinSourceModel(g_leftModels[i].model);
        g_leftModels.erase(g_leftModels.begin() + ptrdiff_t(i));
    }
}

// What a script made stays in the world when its client goes, and so does its look: the windows of a car somebody asked
// for must not turn plain when the session that made it ends. The entity's own copy of its materials goes when the entity
// does (tickClones). Changes to a shared model, and to things the game itself placed, are still given back here.
// A person keeps theirs only until the game builds the body anew: with another level of detail (the camera comes much
// nearer or goes away) or other clothes every piece gets new materials, and the records of the old ones are dropped.
bool keepsItsLook(Ent e) {
    bool ours = false;
    if (entityExists(e)) ledgerForEach([&](const LedgerView& v) { if (v.ent.a == e.a && v.ent.b == e.b && v.alive && v.owner == "auteur") ours = true; });
    return ours;
}

// The names of a shader's own pictures, whatever of ours stands in their place now. A garment without a name has none.
Pictures picturesOf(const DecodedShader& s) {
    Pictures out;
    for (const DecodedTex& t : s.textures) {
        const auto swapped = g_texOverrides.find(TexOverrideKey{s.shaderPtr, uint16_t(t.slot)});
        if (swapped != g_texOverrides.end() && sameTexture(t, swapped->second)) {
            const auto& was = swapped->second.garment;
            const auto it = std::find_if(was.begin(), was.end(), [&](const auto& p) { return p.first == t.slot; });
            if (it != was.end()) out.push_back(*it);
        } else if (t.key) out.push_back({t.slot, t.key});
    }
    return out;
}
void forgetComeBack(const EntKey* who) {
    for (size_t i = 0; i < g_comeBack.size();) {
        if (who && !(g_comeBack[i].rec.pieceOf == *who)) { ++i; continue; }
        g_comeBack.erase(g_comeBack.begin() + ptrdiff_t(i));
    }
}
// Only what was made here: that stays as long as the game runs. A picture of another model is let go of with its garment.
void remember(const TexOverrideRec& rec) {
    if (rec.pinnedModelKey || rec.garment.empty() || g_comeBack.size() >= kComeBack) return;
    for (ComesBack& c : g_comeBack)
        if (c.rec.pieceOf == rec.pieceOf && c.rec.slot == rec.slot && c.rec.shaderHash == rec.shaderHash && c.garment == rec.garment) { c.rec = rec; return; }
    g_comeBack.push_back({rec.garment, rec});
}
void bringBack(const EntKey& who, const EntityMaterials& em) {
    if (simMode()) return;
    for (const ComesBack& c : g_comeBack) {
        if (!(c.rec.pieceOf == who)) continue;
        for (const DecodedShader& s : em.shaders) {
            if (s.piece < 0 || s.shaderHash != c.rec.shaderHash) continue;
            const TexOverrideKey key{s.shaderPtr, c.rec.slot};
            if (g_texOverrides.count(key)) continue;
            const auto t = std::find_if(s.textures.begin(), s.textures.end(), [&](const DecodedTex& x) { return x.slot == int(c.rec.slot); });
            if (t == s.textures.end() || !t->texObj || picturesOf(s) != c.garment) continue;
            if (sehShaderSetTexture(gameBaseAddr() + kSetTextureRva, s.shaderPtr, c.rec.slot, 0, c.rec.curTexObj, c.rec.curExtRef)) return;
            TexOverrideRec rec = c.rec;
            rec.shaderPtr = s.shaderPtr;
            rec.effectPtr = s.effectPtr;
            rec.origRawPtr = t->rawPtr;
            rec.origTexObj = t->texObj;
            rec.origExtRef = t->extRef;
            rec.origWidth = t->width;
            rec.origHeight = t->height;
            rec.origEmbedded = t->embedded ? 1 : 0;
            g_texOverrides.emplace(key, std::move(rec));
        }
    }
}

// Every change belongs to the client that made it last, and only that client's leaving takes it back, to what the game had
// there. One entity can carry changes of several clients, so its own copy of the materials stays until the last is gone.
void restoreForConn(int connId, uint64_t connGen) {
    auto leaving = [&](const auto& rec) { return rec.connId == connId && rec.connGen == connGen; };
    // What keeps its look goes to nobody, record by record: those of a person's pieces have no copy to go with. They are
    // dropped when the clothes change or the entity goes (tickClones).
    std::map<EntKey, bool> keeps;
    auto kept = [&](const EntKey& k) {
        if (!hasOwnerEnt(k)) return false;
        auto it = keeps.find(k);
        if (it == keeps.end()) it = keeps.emplace(k, keepsItsLook(Ent{k.a, k.b})).first;
        return it->second;
    };
    auto handOver = [&](auto& records) {
        for (auto& kv : records)
            if (leaving(kv.second) && (kept(kv.second.pieceOf) || kept(kv.second.ownerEnt))) kv.second.connId = -1;
    };
    handOver(g_texOverrides);
    handOver(g_overrides);
    for (size_t i = 0; i < g_comeBack.size();) {
        TexOverrideRec& rec = g_comeBack[i].rec;
        if (leaving(rec) && !kept(rec.pieceOf)) { g_comeBack.erase(g_comeBack.begin() + ptrdiff_t(i)); continue; }
        if (leaving(rec)) rec.connId = -1;
        ++i;
    }
    for (auto& rec : g_replaced) if (leaving(rec) && (kept(rec.pieceOf) || kept(rec.ownerEnt))) rec.connId = -1;

    std::set<EntKey> touched;  // entities with a copy of their own that lose something here
    for (const auto& kv : g_clonedInstances) if (leaving(kv.second)) touched.insert(kv.first);
    for (const auto& kv : g_texOverrides) if (leaving(kv.second) && hasOwnerEnt(kv.second.ownerEnt)) touched.insert(kv.second.ownerEnt);
    for (const auto& kv : g_overrides) if (leaving(kv.second) && hasOwnerEnt(kv.second.ownerEnt)) touched.insert(kv.second.ownerEnt);
    for (const EntKey& k : touched) {
        const auto it = g_clonedInstances.find(k);
        if (it == g_clonedInstances.end()) continue;
        // A change of somebody who stays (or of nobody) holds the copy, and the copy is theirs from now on.
        bool held = false;
        auto look = [&](const auto& rec) {
            if (held || !(rec.ownerEnt == k) || leaving(rec)) return;
            held = true;
            it->second.connId = rec.connId;
            it->second.connGen = rec.connGen;
        };
        for (const auto& kv : g_texOverrides) look(kv.second);
        for (const auto& kv : g_overrides) look(kv.second);
        for (const auto& rec : g_replaced) look(rec);
        if (held) continue;
        releaseCloneRecord(it->second);  // the whole copy goes, and its records with it
        g_clonedInstances.erase(it);
    }
    for (auto it = g_texOverrides.begin(); it != g_texOverrides.end();) {
        if (leaving(it->second)) {
            restoreTexRecord(it->second);
            unpinSourceModel(it->second.pinnedModelKey);
            it = g_texOverrides.erase(it);
        } else {
            ++it;
        }
    }
    for (auto it = g_overrides.begin(); it != g_overrides.end();) {
        if (leaving(it->second)) {
            restoreRecord(it->second);
            it = g_overrides.erase(it);
        } else {
            ++it;
        }
    }
    for (size_t i = 0; i < g_replaced.size();) {
        const Replaced rec = g_replaced[i];
        if (!leaving(rec) || !hasOwnerEnt(rec.pieceOf)) { ++i; continue; }
        const RestoreOneResult r = putShaderBack(rec);
        if (r.ok || r.stale) { g_replaced.erase(g_replaced.begin() + ptrdiff_t(i)); continue; }
        g_replaced[i++].connId = -1;  // nobody's now: it goes with the entity
    }
}

// Forgets the changes to garments that people no longer wear, and lets go of the models their textures came from. Pictures of
// ours go on again when the same garment is there anew.
void dropChangedPieces() {
    std::map<EntKey, std::pair<bool, EntityMaterials>> seen;
    auto gone = [&](const auto& rec) {
        if (!hasOwnerEnt(rec.pieceOf)) return false;
        auto it = seen.find(rec.pieceOf);
        if (it == seen.end()) {
            it = seen.emplace(rec.pieceOf, std::make_pair(false, EntityMaterials{})).first;
            it->second.first = readEntityMaterials(Ent{rec.pieceOf.a, rec.pieceOf.b}, it->second.second, true, true, true);
        }
        // One that cannot be read just now is asked again; a restore does not write to it either way.
        return it->second.first && !standsThere(it->second.second, rec);
    };
    for (auto it = g_texOverrides.begin(); it != g_texOverrides.end();)
        if (gone(it->second)) { remember(it->second); unpinSourceModel(it->second.pinnedModelKey); it = g_texOverrides.erase(it); } else ++it;
    for (size_t i = 0; i < g_comeBack.size();) {
        const EntKey who = g_comeBack[i].rec.pieceOf;
        if (!entityExists(Ent{who.a, who.b})) { g_comeBack.erase(g_comeBack.begin() + ptrdiff_t(i)); continue; }
        gone(g_comeBack[i++].rec);  // reads them, if that was not done yet
    }
    for (const auto& [who, read] : seen) if (read.first) bringBack(who, read.second);
    for (auto it = g_overrides.begin(); it != g_overrides.end();)
        if (gone(it->second)) it = g_overrides.erase(it); else ++it;
    for (size_t i = 0; i < g_replaced.size();) {
        const Replaced rec = g_replaced[i];
        bool lost = false;
        if (hasOwnerEnt(rec.pieceOf)) {
            const Ent e{rec.pieceOf.a, rec.pieceOf.b};
            EntityMaterials em;
            uint64_t group = 0;
            int at = 0;
            lost = !entityExists(e) || (readEntityMaterials(e, em, false, false, true) && !placeOf(gameBaseAddr(), em, rec.ours, group, at));
        }
        if (!lost) { ++i; continue; }
        g_replaced.erase(g_replaced.begin() + ptrdiff_t(i));
        putShaderBack(rec);
    }
    dropLeftModels();
}

void tickClones(double) {
    for (auto it = g_texOverrides.begin(); it != g_texOverrides.end();) {
        const EntKey& k = it->second.pieceOf;
        if (hasOwnerEnt(k) && !entityExists(Ent{k.a, k.b})) { unpinSourceModel(it->second.pinnedModelKey); it = g_texOverrides.erase(it); } else ++it;
    }
    for (auto it = g_overrides.begin(); it != g_overrides.end();) {
        const EntKey& k = it->second.pieceOf;
        if (hasOwnerEnt(k) && !entityExists(Ent{k.a, k.b})) it = g_overrides.erase(it); else ++it;
    }
    static double nextLook = 0;
    // Quickly after a body is built anew, or its own colours are seen first; reading one person takes a quarter of a millisecond.
    if (nowMs() >= nextLook) { nextLook = nowMs() + 200; dropChangedPieces(); }
    dropRetired();
}

}  // namespace

// Every frame, also in one whose time is used up (runtime.cpp skips the ticks of modules then): an entry that waits for a
// quieter frame is one that a new thing at the same address can be drawn with.
void ownMaterialsTick() {
    takeOverLeft();
    for (auto it = g_clonedInstances.begin(); it != g_clonedInstances.end();) {
        // Gone, drawn from other data, or its draw data has ended: a thing that streamed out exists and has none at all, and
        // what it gets when it comes back can lie at the same address.
        const ClonedRec& rec = it->second;
        const uint64_t data = rec.simulated ? 0 : drawDataOf(rec.ent);
        if (!entityExists(rec.ent) || (!rec.simulated && ((data && data != rec.drawHandler) || !(rec.cloth ? hasClothCopy(rec) : stillDrawData(rec.drawHandler, rec.drawKind))))) {
            releaseCloneRecord(it->second);  // drops the records of its changes too
            it = g_clonedInstances.erase(it);
        } else {
            ++it;
        }
    }
    takeOutLeft();  // last, so what was found just now goes in the same frame
}

namespace {

void restoreAllShutdown() {
    for (const auto& kv : g_clonedInstances) releaseCloneRecord(kv.second);
    g_clonedInstances.clear();
    for (const auto& kv : g_texOverrides) {
        restoreTexRecord(kv.second);
        unpinSourceModel(kv.second.pinnedModelKey);
    }
    g_texOverrides.clear();
    for (const auto& kv : g_overrides) restoreRecord(kv.second);
    g_overrides.clear();
    for (const Replaced& rec : g_replaced) if (hasOwnerEnt(rec.pieceOf)) putShaderBack(rec);
    g_replaced.clear();
    for (const LeftModel& l : g_leftModels) letGoOfModel(l.model);
    g_leftModels.clear();
    // There is no later for this module. What deleted things left in the table may still be drawn, so the next module takes it
    // out (keptLeft). The models are let go now, and a copy still in g_retired stays in the game's memory (a few kilobytes),
    // since destroying it under a picture that is being drawn would end the game.
    if (KeptLeft* k = g_left.empty() ? nullptr : keptLeft()) {
        for (const Left& l : g_left) if (k->count < KeptLeft::kMost) k->at[k->count++] = {l.drawHandler, l.kind, l.group};
    }
    for (const Left& l : g_left) for (uint64_t m : l.models) letGoOfModel(m);
    g_left.clear();
    for (const Retired& r : g_retired) if (r.model) letGoOfModel(r.model);
    g_retired.clear();
}

// ---- Request parsing & matching helpers -----------------------------------------------------
bool parseHashOrName(const Json& v, uint32_t& hashOut, std::string& rawLower) {
    if (v.isNum()) {
        hashOut = uint32_t(int64_t(v.n));
        rawLower.clear();
        return true;
    }
    if (v.isStr() && !v.s.empty()) {
        rawLower = lowerStr(v.s);
        if (rawLower.size() > 2 && rawLower[0] == '0' && rawLower[1] == 'x') {
            uint64_t x = 0;
            if (parseCell(v.s, x)) { hashOut = uint32_t(x); return true; }
        }
        hashOut = joaat(v.s.c_str());
        return true;
    }
    return false;
}

bool shaderMatchesOne(const DecodedShader& s, const Json& sel) {
    if (sel.isNull()) return true;
    if (sel.isNum()) return s.index == int(sel.n);
    if (sel.isStr()) {
        const std::string q = lowerStr(sel.s);
        if (q.empty() || q == "all" || q == "*") return true;
        if (q.size() > 2 && q[0] == '0' && q[1] == 'x') {
            uint64_t h = 0;
            if (parseCell(sel.s, h)) return s.shaderHash == uint32_t(h);
        }
        if (q == s.role) return true;
        const std::string nm = lowerStr(s.shaderName);
        if (!nm.empty() && (nm == q || nm.find(q) != std::string::npos)) return true;
        if (joaat(sel.s.c_str()) == s.shaderHash) return true;
        return false;
    }
    return false;
}

bool shaderMatches(const DecodedShader& s, const Json* sel) {
    if (!sel || sel->isNull()) return true;
    if (sel->isArr()) {
        for (const auto& item : sel->a) if (shaderMatchesOne(s, item)) return true;
        return false;
    }
    return shaderMatchesOne(s, *sel);
}

// The selection takes nothing but a ped's own pieces.
bool onlyPieceShaders(const EntityMaterials& em, const Json* sel) {
    bool any = false;
    for (const auto& s : em.shaders) if (shaderMatches(s, sel)) { if (s.piece < 0) return false; any = true; }
    return any;
}

const DecodedParam* findParam(const DecodedShader& s, const Json* paramSpec, bool isColorIntent) {
    if (paramSpec && !paramSpec->isNull()) {
        uint32_t wantHash = 0;
        std::string raw;
        if (!parseHashOrName(*paramSpec, wantHash, raw)) return nullptr;
        for (const auto& p : s.params) {
            if (p.hash == wantHash || p.semanticHash == wantHash) return &p;
            if (!raw.empty() && !p.name.empty() && lowerStr(p.name) == raw) return &p;
        }
        if (raw == "emissivecolor" || raw == "emissivecolour" || raw == "glowcolor" || raw == "glowcolour") {
            for (const auto& p : s.params)
                if (p.hash == kHashEmissiveColor || p.semanticHash == kHashEmissiveColor) return &p;
        }
        return nullptr;
    }
    if (isColorIntent) {
        for (uint32_t h : {kHashEmissiveColor, kHashTintOverride, kHashAlbedoTint, kHashMatDiffuseColor, kHashSpecularColor}) {
            for (const auto& p : s.params)
                if (p.hash == h || p.semanticHash == h) return &p;
        }
    }
    return nullptr;
}

const DecodedTex* findTexSlot(const DecodedShader& s, const Json* slotSpec) {
    if (!slotSpec || slotSpec->isNull()) {
        for (const auto& t : s.textures) if (t.paramHash == kHashDiffuseTex) return &t;
        for (const auto& t : s.textures) if (t.slot == 0) return &t;
        return s.textures.empty() ? nullptr : &s.textures[0];
    }
    if (slotSpec->isNum()) {
        const int want = int(slotSpec->n);
        for (const auto& t : s.textures) if (t.slot == want) return &t;
        return nullptr;
    }
    if (slotSpec->isStr()) {
        uint32_t wantHash = 0;
        std::string raw;
        if (!parseHashOrName(*slotSpec, wantHash, raw)) return nullptr;
        for (const auto& t : s.textures) {
            if (t.paramHash == wantHash) return &t;
            if (!raw.empty() && !t.paramName.empty() && lowerStr(t.paramName) == raw) return &t;
        }
        if (raw == "diffuse" || raw == "albedo" || raw == "base") {
            for (const auto& t : s.textures) if (t.paramHash == kHashDiffuseTex || t.slot == 0) return &t;
        }
    }
    return nullptr;
}

bool parseColorArray(const Json& j, float rgba[4], int& countOut) {
    if (!j.isArr() || j.a.size() < 3 || j.a.size() > 4) return false;
    double raw[4] = {1, 1, 1, 1};
    bool anyGt1 = false;
    for (size_t i = 0; i < j.a.size(); ++i) {
        if (!j.a[i].isNum()) return false;
        raw[i] = j.a[i].n;
        if (i < 3 && raw[i] > 1.0) anyGt1 = true;
    }
    const double scale = anyGt1 ? (1.0 / 255.0) : 1.0;
    rgba[0] = float(std::clamp(raw[0] * scale, 0.0, 4.0));
    rgba[1] = float(std::clamp(raw[1] * scale, 0.0, 4.0));
    rgba[2] = float(std::clamp(raw[2] * scale, 0.0, 4.0));
    rgba[3] = j.a.size() == 4 ? float(raw[3] > 1.0 && anyGt1 ? raw[3] / 255.0 : raw[3]) : 1.0f;
    countOut = int(j.a.size());
    return true;
}

// ---- Operation: materials.inspect -----------------------------------------------------------
Json opMaterialsInspect(const Json& req, int, uint64_t, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) return envelope("failed", kProv, ledgerIdOf(e), {}, {}, {}, "the entity does not exist");
    std::string why;
    if (!materialsReadAvailable(&why)) return envelope("unsupported", kProv, ledgerIdOf(e), {}, {}, {}, why);

    const bool withParams = req.boolean("params", true);
    const bool withTextures = req.boolean("textures", true);
    const bool onlyNamed = req.boolean("onlyNamed", false);

    EntityMaterials em;
    if (!readEntityMaterials(e, em, withParams, withTextures, true)) {
        return envelope("failed", kProv, ledgerIdOf(e),
                        Json::object().set("entity", entStr(e)).set("kind", em.kind),
                        {}, {}, em.error);
    }

    int undecodedParams = 0;
    Json shArr = Json::array();
    for (const auto& s : em.shaders) {
        Json sj = Json::object()
                      .set("index", s.index)
                      .set("ptr", hex(s.shaderPtr))
                      .set("hash", hex32(s.shaderHash))
                      .set("name", s.shaderName.empty() ? Json() : Json(s.shaderName))
                      .set("role", s.role)
                      .set("piece", s.piece < 0 ? Json() : Json(s.piece))
                      .set("lod", s.lod)
                      .set("replaces", replacedBy(s.shaderPtr) ? Json(hex32(replacedBy(s.shaderPtr)->wasHash)) : Json())
                      .set("effectIndex", int(s.effectIndex))
                      .set("cbufCount", int(s.cbufCount))
                      .set("textureCount", int(s.texCount))
                      .set("paramCount", int(s.paramCount))
                      .set("dataSize", int(s.dataSize));
        if (withTextures) {
            Json tArr = Json::array();
            for (const auto& t : s.textures) {
                Json tj = Json::object()
                              .set("slot", t.slot)
                              .set("paramHash", hex32(t.paramHash))
                              .set("paramName", t.paramName.empty() ? Json() : Json(t.paramName))
                              .set("embedded", t.embedded)
                              .set("bound", t.texObj != 0 || t.rawPtr != 0);
                if (t.texObj) tj.set("texObj", hex(t.texObj));
                if (t.extRef) tj.set("extRef", hex(t.extRef));
                const auto swapped = g_texOverrides.find(TexOverrideKey{s.shaderPtr, uint16_t(t.slot)});
                // For one that was swapped: the name of the thing's own, which a new colour starts from.
                const uint64_t key = swapped == g_texOverrides.end() ? t.key : storedKey(gameBaseAddr(), swapped->second.origRawPtr);
                if (key) { char k[17]; snprintf(k, sizeof k, "%016llx", static_cast<unsigned long long>(key)); tj.set("key", k); }
                if (t.width || t.height) tj.set("width", int(t.width)).set("height", int(t.height));
                if (swapped != g_texOverrides.end()) tj.set("overridden", true);
                tArr.push(std::move(tj));
            }
            sj.set("textures", std::move(tArr));
        }
        if (withParams) {
            Json pArr = Json::array();
            for (const auto& p : s.params) {
                if (onlyNamed && p.name.empty()) continue;
                if (!p.decoded) ++undecodedParams;
                Json pj = Json::object()
                              .set("handle", int(p.handle))
                              .set("hash", hex32(p.hash))
                              .set("name", p.name.empty() ? Json() : Json(p.name))
                              .set("type", varTypeName(p.varType))
                              .set("typeId", int(p.varType))
                              .set("cbuf", int(p.cbuf))
                              .set("offset", int(p.byteOff))
                              .set("decoded", p.decoded);
                if (p.semanticHash && p.semanticHash != p.hash) pj.set("semanticHash", hex32(p.semanticHash));
                if (p.arrayCount > 1) pj.set("arrayCount", int(p.arrayCount));
                if (p.decoded) pj.set("value", decodeValueJson(p.varType, p.raw, p.byteSize));
                else if (!p.decodeNote.empty()) pj.set("note", p.decodeNote);
                if (isOverridden(s.shaderPtr, p.handle)) pj.set("overridden", true);
                pArr.push(std::move(pj));
            }
            sj.set("params", std::move(pArr));
        }
        shArr.push(std::move(sj));
    }

    std::vector<std::string> warnings;
    if (undecodedParams > 0) {
        warnings.push_back(std::to_string(undecodedParams) + " parameter(s) could not be decoded (e.g. matrices or unreadable cbufs); marked decoded: false");
    }
    if (em.kind == "ped" && !em.pieces) warnings.push_back("this ped's body parts and garments could not be read: only its base drawable is listed");

    const bool canClone = em.canCloneInstance && materialsCloneAvailable(nullptr);
    Json perInst = Json::object()
                       .set("clonedShaderGroup", em.clonedInstance)
                       .set("canCloneShaderGroup", canClone)
                       .set("hasTintEffect", em.hasTintEffect)
                       .set("tintIndex", em.tintIndex)
                       .set("hasMaterialOverrideComponent", em.hasEcsOverrideComp);

    Json val = Json::object()
                   .set("entity", entStr(e))
                   .set("kind", em.kind)
                   .set("entityPtr", hex(em.entPtr))
                   .set("drawHandler", hex(em.drawHandler))
                   .set("drawable", hex(em.drawable))
                   .set("shaderGroup", hex(em.shaderGroup))
                   .set("sharedShaderGroup", hex(em.sharedShaderGroup))
                   .set("clonedInstance", em.clonedInstance)
                   .set("shaderCount", int(em.shaders.size()))
                   .set("pieces", em.pieces)
                   .set("sharedModel", !em.clonedInstance)
                   .set("perInstance", std::move(perInst))
                   .set("shaders", std::move(shArr))
                   .set("elapsedUs", std::round(em.elapsedUs * 10.0) / 10.0);
    if (em.modelKey) val.set("modelKey", hex(em.modelKey)).set("modelJoaat", hex32(em.modelJoaat));

    Json ver = Json::object()
                   .set("method", simMode() ? "simulator-materials-bridge" : "guarded-walk-with-ShaderGroup-vtable-check")
                   .set("writeSupported", materialsWriteAvailable(nullptr))
                   .set("cloneSupported", materialsCloneAvailable(nullptr))
                   .set("textureSwapSupported", materialsTextureWriteAvailable(nullptr));
    return envelope("verified", kProv, ledgerIdOf(e), std::move(val), std::move(ver), warnings);
}

// Textures made here are kept as long as the game runs: a shader may hold one. The same pixels again are the same texture.
constexpr uint64_t kMadeMost = 384ull << 20;
uint64_t g_madeBytes = 0;
uint64_t makeTexture(TextureShape t, const void* pixels, size_t bytes, uint64_t rowBytes, std::string& why) {
    static std::map<uint64_t, uint64_t> made;
    static std::string broken;
    if (simMode()) { why = "the simulator has no textures to make"; return 0; }
    if (!buildHas(GamePart::materials_palette, &why)) return 0;
    if (!broken.empty()) { why = broken; return 0; }
    uint64_t name = 0xCBF29CE484222325ull;
    const auto mix = [&](const void* at, size_t n) { for (size_t i = 0; i < n; ++i) name = (name ^ static_cast<const uint8_t*>(at)[i]) * 0x100000001B3ull; };
    mix(&t, sizeof t);
    mix(pixels, bytes);
    if (const auto it = made.find(name); it != made.end()) return it->second;
    if (made.size() >= 4096 || g_madeBytes + bytes > kMadeMost) { why = "the textures made since the game started take " + std::to_string(g_madeBytes >> 20) + " MB, and no more are made: they stay until the game ends"; return 0; }
    uint64_t tex = 0;
    if (const unsigned fault = sehMakeTexture(gameBaseAddr() + adr::texture_make, name, t, pixels, rowBytes, &tex)) {
        if (fault == 2u) { why = "the game made no texture"; return 0; }
        why = broken = "making a texture faulted (" + hex32(fault) + "); disabled for this session";
        evidenceRecord("materials:texture", "faulted", broken);
        return 0;
    }
    g_madeBytes += bytes;
    return made[name] = tex;
}

// A palette of one colour.
uint64_t paletteOf(const float c[4], std::string& why) {
    uint32_t rgba = 0xFF000000u;
    for (int i = 0; i < 3; ++i) rgba |= uint32_t(std::lround(std::clamp(c[i], 0.0f, 1.0f) * 255.0f)) << (8 * i);
    const std::vector<uint32_t> pixels(256, rgba);
    return makeTexture({256, 1, 0, 29, 1}, pixels.data(), pixels.size() * 4, 256 * 4, why);
}

// A palette that multiplies the material's own picture, red, green and blue each by a number that may be over 1 (halves of
// floating point: a palette of colours ends at 1, and with that a dark picture never becomes a bright colour).
uint16_t halfOf(float v) {
    v = std::clamp(v, 0.0f, 64.0f);
    if (v < 6.2e-5f) return 0;
    int e = 0;
    const float m = std::frexp(v, &e);  // m in 0.5..1
    int bits = int(std::lround((m * 2.0f - 1.0f) * 1024.0f));
    e += 14;
    if (bits == 1024) { bits = 0; ++e; }
    return uint16_t(e << 10 | bits);
}
// The same with a value for each tint: a palette's points are the parts of a thing (a sign's plate, symbol and edge), so each part keeps its place.
uint64_t gainsOf(const std::vector<float>& c, std::string& why) {
    std::vector<uint16_t> pixels(c.size() / 3 * 4, uint16_t(0x3C00));
    for (size_t i = 0; i < c.size(); ++i) pixels[i / 3 * 4 + i % 3] = halfOf(c[i]);
    return makeTexture({uint16_t(c.size() / 3), 1, 0, 10, 1}, pixels.data(), pixels.size() * 2, c.size() / 3 * 8, why);
}
uint64_t gainOf(const float c[3], std::string& why) {
    std::vector<uint16_t> pixels(256 * 4);
    for (size_t i = 0; i < pixels.size(); ++i) pixels[i] = i % 4 == 3 ? 0x3C00 : halfOf(c[i % 4]);
    return makeTexture({256, 1, 0, 10, 1}, pixels.data(), pixels.size() * 2, 256 * 8, why);
}

// A picture from a file of bare pixels: { file, width, height, levels, format }. The language writes it (own_texture.mjs).
uint64_t pictureOf(const Json& spec, DecodedTex& out, std::string& why, std::string& err) {
    const std::string file = spec.str("file"), format = lowerStr(spec.str("format", "rgba8"));
    const int w = int(spec.num("width", 0)), h = int(spec.num("height", 0)), levels = int(spec.num("levels", 1));
    const bool blocks = format == "bc7";
    if (file.empty() || w < 4 || h < 4 || w > 4096 || h > 4096 || (w & (w - 1)) || (h & (h - 1)) || levels < 1 || levels > 13 || (std::max(w, h) >> (levels - 1)) < 1 || (!blocks && format != "rgba8")) {
        err = "materials.set: texture.pixels is { file, width, height, levels, format: \"rgba8\" | \"bc7\" }, its sides powers of two from 4 to 4096";
        return 0;
    }
    size_t want = 0;
    for (int i = 0; i < levels; ++i) {
        const size_t a = size_t(std::max(1, w >> i)), b = size_t(std::max(1, h >> i));
        want += blocks ? ((a + 3) / 4) * ((b + 3) / 4) * 16 : a * b * 4;
    }
    std::ifstream in(std::filesystem::u8path(file), std::ios::binary);
    const std::vector<char> pixels((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    if (pixels.size() != want) { err = "materials.set: texture.pixels.file holds " + std::to_string(pixels.size()) + " bytes, not " + std::to_string(want); return 0; }
    out.width = uint32_t(w);
    out.height = uint32_t(h);
    return makeTexture({uint16_t(w), uint16_t(h), 1, uint8_t(blocks ? 99 : 29), uint8_t(levels)}, pixels.data(), pixels.size(), blocks ? size_t(w) * 4 : size_t(w) * 4, why);
}

}  // namespace

uint64_t madePicture(const Json& spec, std::string& why, std::string& err) {
    DecodedTex shape;
    return pictureOf(spec, shape, why, err);
}
// As shader_update_texture works it out: how far the texture's description lies behind the first one, in steps of 32 bytes.
uint32_t textureNumber(uint64_t texture) {
    static uint64_t first = 0;
    if (simMode() || !buildHas(GamePart::materials_texture)) return 0;
    if (!first) {
        const uint64_t code = gameBaseAddr() + adr::shader_update_texture + 0x67;  // sub rax, [rip + n]
        uint8_t op[7] = {};
        if (!readMem(code, op, 7) || op[0] != 0x48 || op[1] != 0x2B || op[2] != 0x05) return 0;
        int32_t off = 0;
        std::memcpy(&off, op + 3, 4);
        first = code + 7 + int64_t(off);
    }
    uint64_t from = 0, at = 0;
    return pointerLike(texture) && readMem(first, &from, 8) && readMem(texture + 0x18, &at, 8) && from && at > from && (at - from) >> 5 < 0xFFFFFFFFull ? uint32_t((at - from) >> 5) : 0;
}
uint64_t holderTexture(uint64_t holder) { uint64_t t = 0; return pointerLike(holder) && readMem(holder + 0x28, &t, 8) ? t : 0; }
uint64_t holderName(uint64_t holder) {
    uint64_t stored = 0, key = 0;
    if (pointerLike(holder) && readMem(holder + 0x30, &stored, 8) && pointerLike(stored)) readMem(stored + 8, &key, 8);
    return key;
}

namespace {

bool materialsReplaceAvailable(std::string* why) {
    if (simMode()) { if (why) *why = "the simulator does not put one material in the place of another"; return false; }
    return buildHas(GamePart::materials_replace, why) && materialsCloneAvailable(why);
}

// Puts a copy of another thing's shader in the place of this entity's: for the kinds whose colour lies in the points of the
// model or in a list of cloths, where no value and no texture reaches it. It keeps the passes it was drawn in, or a window
// would be drawn with the walls.
Json replaceShaders(Ent e, const std::string& target, const Json& spec, const Json* shaderSel, const std::string& scopeReq, int connId, uint64_t connGen, std::string& err) {
    std::string why;
    if (!materialsReplaceAvailable(&why)) return envelope("unsupported", kProv, target, {}, {}, {}, why);
    if (scopeReq == "shared") { err = "materials.set: replace changes one entity: leave scope out"; return {}; }
    Ent srcEnt{};
    if (!parseReqEnt(spec, "from", srcEnt, err)) return {};
    if (srcEnt.a == e.a && srcEnt.b == e.b) { err = "materials.set: replace.from is another entity"; return {}; }
    EntityMaterials srcEm, em;
    if (!entityExists(srcEnt) || !readEntityMaterials(srcEnt, srcEm, false, false, true)) return envelope("failed", kProv, target, {}, {}, {}, "replace.from cannot be read: " + srcEm.error);
    const DecodedShader* src = nullptr;
    for (const auto& s : srcEm.shaders) if (s.effectPtr && shaderMatches(s, spec.get("sourceShader"))) { src = &s; break; }
    if (!src) return envelope("failed", kProv, target, {}, {}, {}, "replace.from has no such shader");
    if (!readEntityMaterials(e, em, false, false, true)) return envelope("failed", kProv, target, {}, {}, {}, em.error);
    if (std::none_of(em.shaders.begin(), em.shaders.end(), [&](const DecodedShader& s) { return shaderMatches(s, shaderSel); })) return envelope("failed", kProv, target, {}, {}, {}, "no shader of this entity matches");
    if (!onlyPieceShaders(em, shaderSel)) {
        bool owned = false;
        if (!ensureInstanceClone(e, em, connId, connGen, owned, why)) return envelope("failed", kProv, target, {}, {}, {}, why);
        if (!owned) return envelope("unsupported", kProv, target, {}, {}, {}, "the game made this entity's copy of its materials itself, and ends it when it likes");
        em = {};
        if (!readEntityMaterials(e, em, false, false, true)) return envelope("failed", kProv, target, {}, {}, {}, "the copied materials cannot be read: " + em.error);
    }
    const uint64_t base = gameBaseAddr();
    uint64_t drawKind = 0;
    readMem(em.drawHandler, &drawKind, 8);
    struct Done { int index; uint64_t ours, from; uint32_t was; std::string wasName; };
    auto done = std::make_shared<std::vector<Done>>();
    for (const auto& s : em.shaders) {
        if (!shaderMatches(s, shaderSel)) continue;
        uint64_t group = 0, list = 0, ours = 0;
        int at = 0;
        // Two levels of detail of a garment can have one group between them: done with the first.
        if (const auto it = std::find_if(done->begin(), done->end(), [&](const Done& d) { return d.from == s.shaderPtr; }); it != done->end()) {
            done->push_back({s.index, it->ours, it->from, it->was, it->wasName});
            continue;
        }
        if (!placeOf(base, em, s.shaderPtr, group, at) || !readMem(group + kSgShadersArrOff, &list, 8)) return envelope(done->empty() ? "failed" : "partial", kProv, target, {}, {}, {}, "shader " + std::to_string(s.index) + " was not found in its group");
        if (const unsigned fault = sehShaderCopy(g_cloneCalls.alloc, base + adr::shader_copy, src->shaderPtr, &ours)) {
            return envelope(done->empty() ? "failed" : "partial", kProv, target, {}, {}, {}, "copying a shader failed (" + hex32(fault) + ")");
        }
        uint32_t passes = 0;
        if (!spec.boolean("sourcePasses", false) && readMem(s.shaderPtr + kShPassesOff, &passes, 4)) std::memcpy(reinterpret_cast<void*>(ours + kShPassesOff), &passes, 4);
        const bool piece = s.piece >= 0;
        // What was changed on the shader that goes: a piece gets it back as the game made it, so that is put right first.
        for (auto it = g_texOverrides.begin(); it != g_texOverrides.end();) {
            if (it->first.shaderPtr != s.shaderPtr) { ++it; continue; }
            if (piece) restoreTexRecord(it->second);
            unpinSourceModel(it->second.pinnedModelKey);
            it = g_texOverrides.erase(it);
        }
        for (auto it = g_overrides.begin(); it != g_overrides.end();) {
            if (it->first.shaderPtr != s.shaderPtr) { ++it; continue; }
            if (piece) restoreRecord(it->second);
            it = g_overrides.erase(it);
        }
        bool put = false;
        const unsigned fault = sehPutShader(list + uint64_t(at) * 8, s.shaderPtr, ours, &put);
        if (fault || !put) { retireShader(ours); return envelope(done->empty() ? "failed" : "partial", kProv, target, {}, {}, {}, "the shader could not be put in its place"); }
        Replaced rec;
        rec.wasHash = s.shaderHash;
        rec.wasName = s.shaderName;
        rec.orig = piece ? s.shaderPtr : 0;
        // One that was replaced before: the original stays the original.
        for (size_t i = 0; i < g_replaced.size(); ++i) if (g_replaced[i].ours == s.shaderPtr) {
            rec.wasHash = g_replaced[i].wasHash;
            rec.wasName = g_replaced[i].wasName;
            rec.orig = g_replaced[i].orig;
            unpinSourceModel(g_replaced[i].pinnedModelKey);
            g_replaced.erase(g_replaced.begin() + ptrdiff_t(i));
            break;
        }
        if (rec.orig != s.shaderPtr) retireShader(s.shaderPtr);
        rec.group = group;
        rec.at = at;
        rec.ours = ours;
        rec.drawHandler = em.drawHandler;
        rec.drawKind = drawKind;
        rec.pinnedModelKey = srcEm.modelKey;
        pinSourceModel(srcEm.modelKey);
        (piece ? rec.pieceOf : rec.ownerEnt) = EntKey{e.a, e.b};
        rec.connId = connId;
        rec.connGen = connGen;
        done->push_back({s.index, ours, s.shaderPtr, rec.wasHash, rec.wasName});
        g_replaced.push_back(std::move(rec));
    }
    const uint32_t wantHash = src->shaderHash;
    const std::string wantName = src->shaderName;
    return settleLater("materials.set", kProv, target, connId, connGen, 2, [e, target, done, wantHash, wantName]() -> Json {
        EntityMaterials after;
        if (!entityExists(e) || !readEntityMaterials(e, after, false, false, true)) return envelope("partial", kProv, target, {}, {}, {}, "replaced, but not read back: " + after.error);
        Json changes = Json::array();
        int confirmed = 0;
        for (const Done& d : *done) {
            bool ok = false;
            for (const auto& s : after.shaders) if (s.index == d.index) ok = s.shaderPtr == d.ours && s.shaderHash == wantHash;
            confirmed += ok;
            changes.push(Json::object().set("shaderIndex", d.index).set("shader", wantName.empty() ? hex32(wantHash) : wantName).set("shaderHash", hex32(wantHash)).set("replaces", hex32(d.was)).set("shaderPtr", hex(d.ours)).set("confirmed", ok));
        }
        const bool all = confirmed == int(done->size());
        return envelope(all ? "verified" : confirmed ? "partial" : "failed", kProv, target,
                        Json::object().set("entity", entStr(e)).set("path", "instance_replace").set("scope", "per_instance").set("clonedInstance", true)
                            .set("scopeNote", "This one entity is drawn with a copy of another material; entity.restoreMaterials() puts its own back.")
                            .set("changedCount", int(done->size())).set("confirmed", confirmed).set("changes", std::move(changes)),
                        Json::object().set("method", "the entity's own list of shaders read back 2 frames later"), {}, all ? "" : "a shader read back differently after 2 frames");
    });
}

// ---- Operation: materials.set ---------------------------------------------------------------
Json opMaterialsSet(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) return envelope("failed", kProv, ledgerIdOf(e), {}, {}, {}, "the entity does not exist");
    const std::string target = ledgerIdOf(e);
    const std::string pathReq = lowerStr(req.str("path", "auto"));
    std::string scopeReq = lowerStr(req.str("scope", "auto"));
    if (scopeReq == "per_instance") scopeReq = "instance";
    if (scopeReq == "model_shared") scopeReq = "shared";
    if (pathReq == "shared") scopeReq = "shared";
    if (scopeReq != "auto" && scopeReq != "instance" && scopeReq != "shared") {
        err = "materials.set: \"scope\" must be \"auto\", \"instance\", or \"shared\"";
        return {};
    }

    // Path 1: explicit per-instance tint palette index via SET_OBJECT_TINT_INDEX
    if (const Json* tintVal = req.get("tint")) {
        if (!tintVal->isNum() || tintVal->n < 0 || tintVal->n > 255) {
            err = "materials.set: \"tint\" is an integer palette index 0..255";
            return {};
        }
        const int want = int(tintVal->n);
        if (!hasNative(kNatSetObjectTintIndex) || !hasNative(kNatGetObjectTintIndex)) {
            return envelope("unsupported", kProv, target, {}, {}, {}, "SET_OBJECT_TINT_INDEX is not available in this build");
        }
        int64_t before = -1;
        uint64_t a2[2] = {e.a, e.b};
        callInt(kNatGetObjectTintIndex, a2, 2, &before);
        uint64_t a3[3] = {e.a, e.b, uint64_t(want)};
        callVoid(kNatSetObjectTintIndex, a3, 3);
        return settleLater("materials.set", kProv, target, connId, connGen, 2, [e, target, before, want]() -> Json {
            if (!entityExists(e)) return envelope("failed", kProv, target, {}, {}, {}, "entity stopped existing before readback");
            int64_t after = -1;
            uint64_t a2[2] = {e.a, e.b};
            callInt(kNatGetObjectTintIndex, a2, 2, &after);
            const bool ok = after == want;
            Json val = Json::object()
                           .set("entity", entStr(e))
                           .set("path", "native_tint_index")
                           .set("scope", "per_instance")
                           .set("scopeNote", "Per-entity tint palette index via SET_OBJECT_TINT_INDEX; affects only this entity.")
                           .set("before", double(before))
                           .set("after", double(after))
                           .set("asked", want);
            return envelope(ok ? "verified" : "failed", kProv, target, std::move(val),
                            Json::object().set("method", "GET_OBJECT_TINT_INDEX 2 frames later"), {},
                            ok ? "" : "tint did not take (this model may have no TintPaletteTex, or is not a tintable prop)");
        });
    }

    const Json* texSpec = req.get("texture");
    const Json* shaderSel = req.get("shader");
    if (const Json* other = req.get("replace")) {
        if (!other->isObj()) { err = "materials.set: replace is { from: entity, sourceShader? }"; return {}; }
        return replaceShaders(e, target, *other, shaderSel, scopeReq, connId, connGen, err);
    }

    // Path 2: Texture swap (grmShader::SetTexture @ 0x04F66840 + UpdateGpuTextureSlot @ 0x04F669B0)
    if (texSpec && texSpec->isObj()) {
        std::string why;
        if (!materialsTextureWriteAvailable(&why)) return envelope("unsupported", kProv, target, {}, {}, {}, why);

        Ent srcEnt{};
        // Made here, in place of another thing's texture: a palette of one colour, one that multiplies, or a picture.
        const Json* palette = texSpec->get("palette");
        const Json* gain = texSpec->get("gain");
        const Json* gains = texSpec->get("gains");
        const Json* pixels = texSpec->get("pixels");
        const Json* flat = palette ? palette : gain ? gain : gains ? gains : pixels;
        DecodedTex flatTex;
        if (flat) {
            float c[4] = {1, 1, 1, 1};
            int n = 0;
            flatTex.embedded = true;
            flatTex.width = 256;
            flatTex.height = 1;
            if (palette) {
                if (!parseColorArray(*palette, c, n)) { err = "materials.set: texture.palette is one colour, [r, g, b] (0..1 or 0..255)"; return {}; }
                flatTex.texObj = paletteOf(c, why);
            } else if (gain) {
                if (!gain->isArr() || gain->a.size() != 3 || std::any_of(gain->a.begin(), gain->a.end(), [](const Json& v) { return !v.isNum() || !(v.n >= 0) || v.n > 64; })) { err = "materials.set: texture.gain is [r, g, b], each 0 to 64: what the material's own colour is multiplied with, in light"; return {}; }
                for (int i = 0; i < 3; ++i) c[i] = float(gain->a[size_t(i)].n);
                flatTex.texObj = gainOf(c, why);
            } else if (gains) {
                std::vector<float> all;
                bool fine = gains->isArr() && gains->a.size() >= 2 && gains->a.size() <= 4096;
                if (fine) for (const Json& g : gains->a) {
                    fine = fine && g.isArr() && g.a.size() == 3;
                    if (fine) for (const Json& v : g.a) { fine = fine && v.isNum() && v.n >= 0 && v.n <= 64; all.push_back(float(v.n)); }
                    if (!fine) break;
                }
                if (!fine) { err = "materials.set: texture.gains is a list of 2 to 4096 [r, g, b], each 0 to 64: one for each point of the material's own palette"; return {}; }
                flatTex.width = uint32_t(gains->a.size());
                flatTex.texObj = gainsOf(all, why);
            } else {
                flatTex.texObj = pictureOf(*pixels, flatTex, why, err);
                if (!err.empty()) return {};
            }
            if (!flatTex.texObj) return envelope("unsupported", kProv, target, {}, {}, {}, why);
        } else if (!parseReqEnt(*texSpec, "from", srcEnt, err)) return {};
        if (!flat && !entityExists(srcEnt)) return envelope("failed", kProv, target, {}, {}, {}, "texture.from entity does not exist");

        EntityMaterials srcEm;
        if (!flat && !readEntityMaterials(srcEnt, srcEm, false, true, true)) {
            return envelope("failed", kProv, target, {}, {}, {}, "could not read source entity textures: " + srcEm.error);
        }
        const Json* srcShaderSel = texSpec->get("sourceShader");
        const Json* srcSlotSpec = texSpec->get("sourceSlot") ? texSpec->get("sourceSlot") : texSpec->get("slot");
        const DecodedTex* chosenSrc = flat ? &flatTex : nullptr;
        int chosenSrcShaderIdx = -1;
        uint32_t chosenSrcShaderHash = 0;
        for (const auto& s : srcEm.shaders) {
            if (flat || !shaderMatches(s, srcShaderSel)) continue;
            const DecodedTex* cand = findTexSlot(s, srcSlotSpec);
            if (cand && cand->texObj != 0) {
                chosenSrc = cand;
                chosenSrcShaderIdx = s.index;
                chosenSrcShaderHash = s.shaderHash;
                break;
            }
        }
        if (!chosenSrc) {
            return envelope("failed", kProv, target,
                            Json::object().set("sourceEntity", entStr(srcEnt)).set("sourceShaders", int(srcEm.shaders.size())),
                            {}, {}, "source entity has no bound texture matching sourceShader/sourceSlot");
        }
        const DecodedTex srcTex = *chosenSrc;

        // Inspect target entity first to decide instance vs shared scope
        EntityMaterials preEm;
        if (!readEntityMaterials(e, preEm, false, true, scopeReq != "shared")) {
            return envelope("failed", kProv, target, {}, {}, {}, preEm.error);
        }

        bool useInstance = false;
        std::string cloneWhy;
        if (scopeReq == "instance" && !onlyPieceShaders(preEm, shaderSel)) {
            if (!preEm.clonedInstance && (!materialsCloneAvailable(&cloneWhy) || !preEm.canCloneInstance)) {
                return envelope("unsupported", kProv, target,
                                Json::object().set("canCloneShaderGroup", preEm.canCloneInstance), {}, {},
                                !preEm.cloneNote.empty() ? preEm.cloneNote : cloneWhy.empty() ? "entity drawHandler+0x11C != 0xFFFF (cannot clone shaderGroup on this entity)" : cloneWhy);
            }
            useInstance = true;
        } else if (scopeReq == "auto") {
            useInstance = preEm.clonedInstance || (preEm.canCloneInstance && materialsCloneAvailable(&cloneWhy));
        }
        if (scopeReq == "auto" && !preEm.cloneNote.empty()) return envelope("failed", kProv, target, {}, {}, {}, preEm.cloneNote);
        // Pieces of a ped are its own already; only its base drawable has to be cloned.
        const bool onlyPieces = onlyPieceShaders(preEm, shaderSel);
        if (onlyPieces) useInstance = true;

        if (flat) for (const auto& s : preEm.shaders) {
            const DecodedTex* t = shaderMatches(s, shaderSel) ? findTexSlot(s, texSpec->get("slot")) : nullptr;
            if (t && pixels && t->height == 1 && t->width > 1) return envelope("failed", kProv, target, {}, {}, {}, "this slot of " + (s.shaderName.empty() ? hex32(s.shaderHash) : s.shaderName) + " holds a palette, not a picture");
            if (t && !pixels && t->height > 1) return envelope("failed", kProv, target, {}, {}, {}, "this slot of " + (s.shaderName.empty() ? hex32(s.shaderHash) : s.shaderName) + " holds a picture, not a palette: it would be drawn black");
        }

        // Verify at least one matching target shader/slot BEFORE creating a clone
        const Json* dstSlotSpec = texSpec->get("slot");
        bool anyMatch = false;
        for (const auto& s : preEm.shaders) {
            if (!shaderMatches(s, shaderSel)) continue;
            if (findTexSlot(s, dstSlotSpec)) { anyMatch = true; break; }
        }
        if (!anyMatch) {
            std::string names;
            for (const auto& s : preEm.shaders) names += (names.empty() ? "" : ", ") + (s.shaderName.empty() ? hex32(s.shaderHash) : s.shaderName);
            return envelope("failed", kProv, target,
                            Json::object().set("entity", entStr(e)).set("shaders", names), {}, {},
                            "no matching shader/texture slot found on this entity (shaders on entity: " + (names.empty() ? "none" : names) + ")");
        }

        bool ownedClone = false;
        EntityMaterials workEm;
        if (onlyPieces) {
            workEm = std::move(preEm);
        } else if (useInstance) {
            if (!ensureInstanceClone(e, preEm, connId, connGen, ownedClone, cloneWhy)) {
                if (scopeReq == "instance") return envelope("failed", kProv, target, {}, {}, {}, cloneWhy);
                useInstance = false;
                workEm = std::move(preEm);
            } else if (!readEntityMaterials(e, workEm, false, true, true)) {
                return envelope("failed", kProv, target, {}, {}, {}, "cloned shaderGroup read failed: " + workEm.error);
            }
        } else {
            workEm = std::move(preEm);
        }

        struct PlannedTexWrite {
            int shaderIndex = 0;
            uint64_t shaderPtr = 0;
            uint64_t effectPtr = 0;
            uint32_t shaderHash = 0;
            std::string shaderName;
            DecodedTex beforeTex;
            bool piece = false;
        };
        std::vector<PlannedTexWrite> writes;
        for (const auto& s : workEm.shaders) {
            if (!shaderMatches(s, shaderSel)) continue;
            const DecodedTex* dt = findTexSlot(s, dstSlotSpec);
            if (!dt) continue;
            writes.push_back(PlannedTexWrite{s.index, s.shaderPtr, s.effectPtr, s.shaderHash, s.shaderName, *dt, s.piece >= 0});
        }
        if (writes.empty()) {
            return envelope("failed", kProv, target, {}, {}, {}, "no matching shader/texture slot after cloning");
        }

        const uint64_t srcPinModel = srcEm.modelKey;
        const EntKey ownerKey = (useInstance && ownedClone) ? EntKey{e.a, e.b} : EntKey{};
        auto applied = std::make_shared<std::vector<PlannedTexWrite>>();
        for (const auto& pw : writes) {
            const TexOverrideKey key{pw.shaderPtr, uint16_t(pw.beforeTex.slot)};
            // Left by a garment that stood at this address before: what is there now is the original of this one.
            if (auto old = g_texOverrides.find(key); pw.piece && old != g_texOverrides.end() && !sameTexture(pw.beforeTex, old->second)) {
                unpinSourceModel(old->second.pinnedModelKey);
                g_texOverrides.erase(old);
            }
            if (g_texOverrides.find(key) == g_texOverrides.end()) {
                TexOverrideRec rec;
                rec.shaderPtr = pw.shaderPtr;
                rec.effectPtr = pw.effectPtr;
                rec.slot = uint16_t(pw.beforeTex.slot);
                rec.shaderHash = pw.shaderHash;
                rec.shaderName = pw.shaderName;
                rec.paramHash = pw.beforeTex.paramHash;
                rec.paramName = pw.beforeTex.paramName;
                rec.origRawPtr = pw.beforeTex.rawPtr;
                rec.origTexObj = pw.beforeTex.texObj;
                rec.origExtRef = pw.beforeTex.extRef;
                rec.origWidth = pw.beforeTex.width;
                rec.origHeight = pw.beforeTex.height;
                rec.origEmbedded = pw.beforeTex.embedded ? 1 : 0;
                rec.curTexObj = srcTex.texObj;
                rec.curExtRef = srcTex.extRef;
                rec.pinnedModelKey = srcPinModel;
                pinSourceModel(srcPinModel);
                rec.ownerEnt = pw.piece ? EntKey{} : ownerKey;
                if (pw.piece) {
                    rec.pieceOf = EntKey{e.a, e.b};
                    for (const auto& s : workEm.shaders) if (s.shaderPtr == pw.shaderPtr) rec.garment = picturesOf(s);
                }
                rec.connId = connId;
                rec.connGen = connGen;
                rec.simulated = simMode();
                g_texOverrides.emplace(key, std::move(rec));
            } else {
                auto& ex = g_texOverrides[key];
                if (ex.pinnedModelKey != srcPinModel) {
                    pinSourceModel(srcPinModel);
                    unpinSourceModel(ex.pinnedModelKey);
                    ex.pinnedModelKey = srcPinModel;
                }
                ex.curTexObj = srcTex.texObj;
                ex.curExtRef = srcTex.extRef;
                ex.connId = connId;  // whoever set it last: only their leaving takes it back
                ex.connGen = connGen;
            }

            if (simMode()) {
                if (!simMaterials()->set_texture(pw.shaderPtr, uint16_t(pw.beforeTex.slot), srcTex.texObj,
                                                 srcTex.width, srcTex.height, srcTex.embedded ? 1 : 0)) {
                    return envelope("failed", kProv, target, {}, {}, {}, "simulator set_texture failed");
                }
            } else {
                const unsigned fault = sehShaderSetTexture(gameBaseAddr() + kSetTextureRva, pw.shaderPtr,
                                                           uint16_t(pw.beforeTex.slot), 0, srcTex.texObj, srcTex.extRef);
                if (fault) {
                    g_setTexState = -1;
                    g_setTexWhy = "grmShader::SetTexture faulted (" + hex32(fault) + "); disabled for this session";
                    evidenceRecord("materials:setTexture", "faulted", g_setTexWhy);
                    return envelope("failed", kProv, target, {}, {}, {}, g_setTexWhy);
                }
            }
            applied->push_back(pw);
        }

        const bool finalInst = useInstance;
        const std::string fallbackNote = (!useInstance && !cloneWhy.empty()) ? cloneWhy : "";
        return settleLater("materials.set", kProv, target, connId, connGen, 2,
                           [e, target, applied, srcTex, srcEnt, chosenSrcShaderIdx, chosenSrcShaderHash, finalInst, fallbackNote]() -> Json {
            if (!entityExists(e)) return envelope("failed", kProv, target, {}, {}, {}, "entity stopped existing before readback");
            EntityMaterials afterEm;
            if (!readEntityMaterials(e, afterEm, false, true, finalInst)) {
                return envelope("partial", kProv, target, {}, {}, {}, "texture swap applied, but readback failed: " + afterEm.error);
            }
            Json changes = Json::array();
            int confirmed = 0, mismatched = 0;
            for (const auto& pw : *applied) {
                Json c = Json::object()
                             .set("shaderIndex", pw.shaderIndex)
                             .set("shader", pw.shaderName.empty() ? hex32(pw.shaderHash) : pw.shaderName)
                             .set("shaderHash", hex32(pw.shaderHash))
                             .set("shaderPtr", hex(pw.shaderPtr))
                             .set("slot", pw.beforeTex.slot)
                             .set("param", pw.beforeTex.paramName.empty() ? hex32(pw.beforeTex.paramHash) : pw.beforeTex.paramName)
                             .set("paramHash", hex32(pw.beforeTex.paramHash))
                             .set("beforeTexObj", hex(pw.beforeTex.texObj))
                             .set("askedTexObj", hex(srcTex.texObj));
                bool ok = false;
                for (const auto& s : afterEm.shaders) {
                    if (s.shaderPtr != pw.shaderPtr) continue;
                    for (const auto& t : s.textures) {
                        if (t.slot != pw.beforeTex.slot) continue;
                        c.set("afterTexObj", hex(t.texObj));
                        if (t.width || t.height) c.set("width", int(t.width)).set("height", int(t.height));
                        ok = (t.texObj == srcTex.texObj) || (srcTex.extRef != 0 && t.extRef == srcTex.extRef);
                        break;
                    }
                    break;
                }
                c.set("confirmed", ok);
                ok ? ++confirmed : ++mismatched;
                changes.push(std::move(c));
            }
            const std::string st = mismatched == 0 ? "verified" : (confirmed > 0 ? "partial" : "failed");
            Json val = Json::object()
                           .set("entity", entStr(e))
                           .set("path", finalInst ? "instance_clone_settexture" : "shared_shader_settexture")
                           .set("scope", finalInst ? "per_instance" : "model_shared")
                           .set("clonedInstance", finalInst)
                           .set("scopeNote", finalInst
                                                 ? "Gave this entity its own copy of its grmShaderGroup and swapped the texture via grmShader::SetTexture; other instances of the same model stay untouched until restored, entity deletion, disconnect, or shutdown."
                                                 : "Swapped texture on the model's shared grmShader (every instance of this model shows this texture until restored, client disconnect, addon shutdown, or model stream-out).")
                           .set("source", Json::object()
                                              .set("entity", hasOwnerEnt(EntKey{srcEnt.a, srcEnt.b}) ? Json(entStr(srcEnt)) : Json())
                                              .set("shaderIndex", chosenSrcShaderIdx)
                                              .set("shaderHash", hex32(chosenSrcShaderHash))
                                              .set("slot", srcTex.slot)
                                              .set("texObj", hex(srcTex.texObj))
                                              .set("extRef", srcTex.extRef ? Json(hex(srcTex.extRef)) : Json())
                                              .set("width", int(srcTex.width))
                                              .set("height", int(srcTex.height)))
                           .set("changedCount", int(applied->size()))
                           .set("confirmed", confirmed)
                           .set("changes", std::move(changes));
            std::vector<std::string> warnings;
            if (!finalInst) {
                warnings.push_back("scope is model_shared: every instance of this model shares this grmShader until restore, disconnect, or shutdown" +
                                   (fallbackNote.empty() ? "" : " (" + fallbackNote + ")"));
            }
            return envelope(st, kProv, target, std::move(val),
                            Json::object().set("method", finalInst
                                                             ? "own copy of the shader group + grmShader::SetTexture + readback 2 frames later"
                                                             : "grmShader::SetTexture + readback 2 frames later"),
                            warnings, mismatched ? "one or more texture slots read back differently after 2 frames" : "");
        });
    }

    // Path 3+: Constant parameter / colour write
    std::string why;
    if (!materialsWriteAvailable(&why)) return envelope("unsupported", kProv, target, {}, {}, {}, why);

    EntityMaterials preEm;
    if (!readEntityMaterials(e, preEm, true, false, scopeReq != "shared")) {
        return envelope("failed", kProv, target, {}, {}, {}, preEm.error);
    }

    const Json* colorSpec = req.get("color") ? req.get("color") : req.get("colour");
    const Json* valSpec = req.get("value");
    const Json* paramSpec = req.get("param");
    if (!colorSpec && !valSpec) {
        err = "materials.set: provide \"value\" (number or array), \"color\" ([r,g,b] or [r,g,b,a]), \"texture\" ({ from, slot? }), or \"tint\" (palette index)";
        return {};
    }

    float colorRgba[4] = {1, 1, 1, 1};
    int colorLen = 0;
    if (colorSpec && !parseColorArray(*colorSpec, colorRgba, colorLen)) {
        err = "materials.set: \"color\" is [r, g, b] or [r, g, b, a] (0..1 floats or 0..255 integers)";
        return {};
    }

    // Optional per-instance ECS native path if explicitly asked, or in auto mode when the entity actually HAS the ECS override component
    const bool useNativeEcs = (pathReq == "native") ||
                              (pathReq == "auto" && preEm.hasEcsOverrideComp && (!shaderSel || shaderSel->isNull()) && paramSpec != nullptr);
    if (useNativeEcs) {
        if (!preEm.hasEcsOverrideComp && pathReq == "native") {
            return envelope("failed", kProv, target,
                            Json::object().set("hasMaterialOverrideComponent", false), {}, {},
                            "this entity has no per-instance ECS material-override component (g_0ABBE908); omit path or use scope: \"instance\"");
        }
        uint32_t varHash = 0;
        std::string raw;
        if (!paramSpec || !parseHashOrName(*paramSpec, varHash, raw)) varHash = kHashTintOverride;
        const int slot = int(req.num("slot", 0));
        if (colorSpec || (valSpec && valSpec->isArr() && valSpec->a.size() >= 3)) {
            Vec3 v{};
            if (colorSpec) v = Vec3{colorRgba[0], colorRgba[1], colorRgba[2]};
            else v = Vec3{float(valSpec->a[0].n), float(valSpec->a[1].n), float(valSpec->a[2].n)};
            uint64_t c0 = 0, c1 = 0;
            packVec3(v, c0, c1);
            uint64_t a[6] = {e.a, e.b, uint64_t(int64_t(slot)), uint64_t(varHash), c0, c1};
            callVoid(kNatSetMaterialVecForEntity, a, 6);
            return envelope("dispatched", kProv, target,
                            Json::object().set("entity", entStr(e)).set("path", "native_ecs_override")
                                .set("scope", "per_instance")
                                .set("scopeNote", "Sent via _SET_MATERIAL_VECTOR_FOR_ENTITY (per-entity ECS override component). No getter exists to confirm.")
                                .set("slot", slot).set("paramHash", hex32(varHash))
                                .set("value", Json::array().push(round4(v.x)).push(round4(v.y)).push(round4(v.z))),
                            Json::object().set("method", "none: dispatch only (no getter)"));
        }
        if (valSpec && valSpec->isNum()) {
            const float f = float(valSpec->n);
            uint64_t a[5] = {e.a, e.b, uint64_t(int64_t(slot)), uint64_t(varHash), fCell(f)};
            callVoid(kNatSetMaterialFillForEnt, a, 5);
            return envelope("dispatched", kProv, target,
                            Json::object().set("entity", entStr(e)).set("path", "native_ecs_override")
                                .set("scope", "per_instance")
                                .set("scopeNote", "Sent via _SET_MATERIAL_FILL_LEVEL_FOR_ENTITY (per-entity ECS override component). No getter exists to confirm.")
                                .set("slot", slot).set("paramHash", hex32(varHash)).set("value", round4(f)),
                            Json::object().set("method", "none: dispatch only (no getter)"));
        }
    }

    // Decide instance clone vs shared model scope BEFORE cloning, and verify at least one match first
    bool anyParamMatch = false;
    for (const auto& s : preEm.shaders) {
        if (!shaderMatches(s, shaderSel)) continue;
        const DecodedParam* p = findParam(s, paramSpec, colorSpec != nullptr);
        if (p && p->decoded && p->byteSize >= 4 && p->byteSize <= 16) { anyParamMatch = true; break; }
    }
    if (!anyParamMatch) {
        std::string names;
        for (const auto& s : preEm.shaders) names += (names.empty() ? "" : ", ") + (s.shaderName.empty() ? hex32(s.shaderHash) : s.shaderName);
        return envelope("failed", kProv, target,
                        Json::object().set("entity", entStr(e)).set("shaders", names), {}, {},
                        "no matching shader/parameter found on this entity (shaders on entity: " + (names.empty() ? "none" : names) + ")");
    }

    bool useInstance = false;
    std::string cloneWhy;
    if (scopeReq == "instance" && !onlyPieceShaders(preEm, shaderSel)) {
        if (!preEm.clonedInstance && (!materialsCloneAvailable(&cloneWhy) || !preEm.canCloneInstance)) {
            return envelope("unsupported", kProv, target,
                            Json::object().set("canCloneShaderGroup", preEm.canCloneInstance), {}, {},
                            cloneWhy.empty() ? "entity drawHandler+0x11C != 0xFFFF (cannot clone shaderGroup on this entity)" : cloneWhy);
        }
        useInstance = true;
    } else if (scopeReq == "auto") {
        useInstance = preEm.clonedInstance || (preEm.canCloneInstance && materialsCloneAvailable(&cloneWhy));
    }
    if (scopeReq == "auto" && !preEm.cloneNote.empty()) return envelope("failed", kProv, target, {}, {}, {}, preEm.cloneNote);
    const bool onlyPieces = onlyPieceShaders(preEm, shaderSel);
    if (onlyPieces) useInstance = true;

    bool ownedClone = false;
    EntityMaterials em;
    if (onlyPieces) {
        em = std::move(preEm);
    } else if (useInstance) {
        if (!ensureInstanceClone(e, preEm, connId, connGen, ownedClone, cloneWhy)) {
            if (scopeReq == "instance") return envelope("failed", kProv, target, {}, {}, {}, cloneWhy);
            useInstance = false;
            em = std::move(preEm);
        } else if (!readEntityMaterials(e, em, true, false, true)) {
            return envelope("failed", kProv, target, {}, {}, {}, "cloned shaderGroup read failed: " + em.error);
        }
    } else {
        em = std::move(preEm);
    }

    struct PlannedWrite {
        int shaderIndex = 0;
        uint64_t shaderPtr = 0;
        uint64_t effectPtr = 0;
        uint32_t shaderHash = 0;
        std::string shaderName;
        DecodedParam param;
        uint8_t newBytes[16] = {};
        bool piece = false;
    };
    std::vector<PlannedWrite> writes;

    for (const auto& s : em.shaders) {
        if (!shaderMatches(s, shaderSel)) continue;
        const DecodedParam* p = findParam(s, paramSpec, colorSpec != nullptr);
        if (!p) continue;
        if (!p->decoded || p->byteSize < 4 || p->byteSize > 16) continue;

        PlannedWrite pw;
        pw.shaderIndex = s.index;
        pw.shaderPtr = s.shaderPtr;
        pw.effectPtr = s.effectPtr;
        pw.shaderHash = s.shaderHash;
        pw.shaderName = s.shaderName;
        pw.piece = s.piece >= 0;
        pw.param = *p;
        std::memcpy(pw.newBytes, p->raw, 16);

        const int nEl = varTypeElements(p->varType);
        if (colorSpec) {
            if (!isFloatType(p->varType)) continue;
            for (int i = 0; i < nEl && i < 4; ++i) {
                float v = colorRgba[i];
                if (i == 3 && colorLen == 3) v = 1.0f;
                std::memcpy(pw.newBytes + i * 4, &v, 4);
            }
        } else if (valSpec->isNum()) {
            if (isFloatType(p->varType)) {
                float f = float(valSpec->n);
                for (int i = 0; i < nEl; ++i) std::memcpy(pw.newBytes + i * 4, &f, 4);
            } else if (isIntType(p->varType)) {
                int32_t iv = int32_t(std::llround(valSpec->n));
                for (int i = 0; i < nEl; ++i) std::memcpy(pw.newBytes + i * 4, &iv, 4);
            } else if (isUintType(p->varType) || p->varType == 0) {
                uint32_t uv = uint32_t(std::llround(valSpec->n));
                for (int i = 0; i < nEl; ++i) std::memcpy(pw.newBytes + i * 4, &uv, 4);
            }
        } else if (valSpec->isArr()) {
            if (int(valSpec->a.size()) < 1 || int(valSpec->a.size()) > 4) {
                err = "materials.set: value array must have 1..4 numbers";
                return {};
            }
            for (int i = 0; i < nEl; ++i) {
                const double dv = i < int(valSpec->a.size()) ? valSpec->a[size_t(i)].n
                                  : (i == 3 && p->hash == kHashTintOverride ? 1.0 : 0.0);
                if (isFloatType(p->varType)) { float f = float(dv); std::memcpy(pw.newBytes + i * 4, &f, 4); }
                else if (isIntType(p->varType)) { int32_t iv = int32_t(std::llround(dv)); std::memcpy(pw.newBytes + i * 4, &iv, 4); }
                else { uint32_t uv = uint32_t(std::llround(dv)); std::memcpy(pw.newBytes + i * 4, &uv, 4); }
            }
        } else if (valSpec->t == Json::Bool && p->varType == 0) {
            uint32_t bv = valSpec->b ? 1u : 0u;
            std::memcpy(pw.newBytes, &bv, 4);
        } else {
            err = "materials.set: value must be a number, boolean, or array of 1..4 numbers";
            return {};
        }
        writes.push_back(std::move(pw));
    }

    if (writes.empty()) {
        return envelope("failed", kProv, target, {}, {}, {}, "no matching shader/parameter found after cloning");
    }

    const EntKey ownerKey = (useInstance && ownedClone) ? EntKey{e.a, e.b} : EntKey{};
    auto applied = std::make_shared<std::vector<PlannedWrite>>();
    for (const auto& pw : writes) {
        const OverrideKey key{pw.shaderPtr, pw.param.handle};
        if (auto old = g_overrides.find(key); pw.piece && old != g_overrides.end() && !sameValue(pw.param, old->second)) g_overrides.erase(old);
        if (g_overrides.find(key) == g_overrides.end()) {
            OverrideRec rec;
            rec.shaderPtr = pw.shaderPtr;
            rec.effectPtr = pw.effectPtr;
            rec.handle = pw.param.handle;
            rec.varType = pw.param.varType;
            rec.cbuf = pw.param.cbuf;
            rec.byteOff = pw.param.byteOff;
            rec.byteSize = pw.param.byteSize;
            rec.shaderHash = pw.shaderHash;
            rec.shaderName = pw.shaderName;
            rec.paramHash = pw.param.hash;
            rec.paramName = pw.param.name;
            std::memcpy(rec.origBytes, pw.param.raw, 16);
            std::memcpy(rec.curBytes, pw.newBytes, 16);
            rec.ownerEnt = pw.piece ? EntKey{} : ownerKey;
            if (pw.piece) rec.pieceOf = EntKey{e.a, e.b};
            rec.connId = connId;
            rec.connGen = connGen;
            rec.simulated = simMode();
            g_overrides.emplace(key, std::move(rec));
        } else {
            auto& ex = g_overrides[key];
            std::memcpy(ex.curBytes, pw.newBytes, 16);
            ex.connId = connId;  // whoever set it last: only their leaving takes it back
            ex.connGen = connGen;
        }

        if (simMode()) {
            float vals[4] = {};
            const int n = std::min<int>(4, int(pw.param.byteSize / 4));
            std::memcpy(vals, pw.newBytes, size_t(n) * 4);
            if (!simMaterials()->set_param(pw.shaderPtr, pw.param.handle, vals, n)) {
                return envelope("failed", kProv, target, {}, {}, {}, "simulator set_param failed");
            }
        } else {
            const unsigned fault = sehShaderSetVar(gameBaseAddr() + kShaderSetVarRva, pw.shaderPtr, pw.param.handle, pw.newBytes, pw.param.byteSize);
            if (fault) {
                g_setVarState = -1;
                g_setVarWhy = "grmShader::SetVar faulted (" + hex32(fault) + "); disabled for this session";
                evidenceRecord("materials:setVar", "faulted", g_setVarWhy);
                return envelope("failed", kProv, target, {}, {}, {}, g_setVarWhy);
            }
        }
        applied->push_back(pw);
    }

    const bool finalInst = useInstance;
    const std::string fallbackNote = (!useInstance && !cloneWhy.empty()) ? cloneWhy : "";
    return settleLater("materials.set", kProv, target, connId, connGen, 2, [e, target, applied, finalInst, fallbackNote]() -> Json {
        if (!entityExists(e)) return envelope("failed", kProv, target, {}, {}, {}, "entity stopped existing before readback");
        EntityMaterials afterEm;
        if (!readEntityMaterials(e, afterEm, true, false, finalInst)) {
            return envelope("partial", kProv, target, {}, {}, {}, "write applied, but readback failed: " + afterEm.error);
        }
        Json changes = Json::array();
        int confirmed = 0, mismatched = 0;
        for (const auto& pw : *applied) {
            Json c = Json::object()
                         .set("shaderIndex", pw.shaderIndex)
                         .set("shader", pw.shaderName.empty() ? hex32(pw.shaderHash) : pw.shaderName)
                         .set("shaderHash", hex32(pw.shaderHash))
                         .set("shaderPtr", hex(pw.shaderPtr))
                         .set("param", pw.param.name.empty() ? hex32(pw.param.hash) : pw.param.name)
                         .set("paramHash", hex32(pw.param.hash))
                         .set("type", varTypeName(pw.param.varType))
                         .set("before", decodeValueJson(pw.param.varType, pw.param.raw, pw.param.byteSize))
                         .set("asked", decodeValueJson(pw.param.varType, pw.newBytes, pw.param.byteSize));
            bool ok = false;
            for (const auto& s : afterEm.shaders) {
                if (s.shaderPtr != pw.shaderPtr) continue;
                for (const auto& p : s.params) {
                    if (p.handle != pw.param.handle) continue;
                    if (p.decoded) {
                        c.set("after", decodeValueJson(p.varType, p.raw, p.byteSize));
                        ok = std::memcmp(p.raw, pw.newBytes, pw.param.byteSize) == 0;
                    }
                    break;
                }
                break;
            }
            c.set("confirmed", ok);
            ok ? ++confirmed : ++mismatched;
            changes.push(std::move(c));
        }
        const std::string st = mismatched == 0 ? "verified" : (confirmed > 0 ? "partial" : "failed");
        Json val = Json::object()
                       .set("entity", entStr(e))
                       .set("path", finalInst ? "instance_clone_setvar" : "shared_shader_setvar")
                       .set("scope", finalInst ? "per_instance" : "model_shared")
                       .set("clonedInstance", finalInst)
                       .set("scopeNote", finalInst
                                             ? "Gave this entity its own copy of its grmShaderGroup and updated the parameter via grmShader::SetVar; other instances of the same model stay untouched until restored, entity deletion, disconnect, or shutdown."
                                             : "Changed on the model's shared grmShader (every instance of this model shows this change until restored, client disconnect, addon shutdown, or model stream-out).")
                       .set("changedCount", int(applied->size()))
                       .set("confirmed", confirmed)
                       .set("changes", std::move(changes));
        bool anyTintOverrideOnly = false;
        for (const auto& pw : *applied) {
            if (pw.param.hash == kHashTintOverride && lowerStr(pw.shaderName).find("emissive") == std::string::npos) {
                anyTintOverrideOnly = true;
            }
        }
        std::vector<std::string> warnings;
        if (!finalInst) {
            warnings.push_back("scope is model_shared: every instance of this model shares this grmShader until materials.restore, client disconnect, or addon shutdown" +
                               (fallbackNote.empty() ? "" : " (" + fallbackNote + ")"));
        }
        if (anyTintOverrideOnly) {
            warnings.push_back(
                "tintOverride (0xF08653A5) was updated in CPU and GPU cbuf memory, but GTA VI's non-emissive standard / standard_glass_breakable pixel shaders sample base/glass albedo from DiffuseTex rather than tintOverride; for visible colour on unlit shaders, swap DiffuseTex via texture: { from } or entity.setMaterial({ color })");
        }
        return envelope(st, kProv, target, std::move(val),
                        Json::object().set("method", finalInst
                                                         ? "own copy of the shader group + grmShader::SetVar + cbuf readback 2 frames later"
                                                         : "grmShader::SetVar + cbuf readback 2 frames later"),
                        warnings, mismatched ? "one or more parameters read back differently after 2 frames" : "");
    });
}

// ---- Operation: materials.restore -----------------------------------------------------------
Json opMaterialsRestore(const Json& req, int connId, uint64_t connGen, std::string& err) {
    // Everything goes back only when that is asked for by name. A thing that is gone, or whose materials cannot be read,
    // matches nothing: its empty list of shaders must never read as "all", which would take every client's changes back.
    const bool hasEnt = req.has("entity"), all = !hasEnt;
    if (all && !req.boolean("all", false)) { err = "materials.restore: \"entity\", or \"all\": true"; return {}; }
    std::set<uint64_t> filterShaders;
    std::string target = "all", unread;
    Ent e{};
    if (hasEnt) {
        if (!parseReqEnt(req, "entity", e, err)) return {};
        target = ledgerIdOf(e);
        if (!entityExists(e)) {
            return envelope("failed", kProv, target, Json::object().set("restored", 0).set("stale", 0).set("failed", 0), {}, {},
                            "the entity does not exist: its own changes went with it, and nothing else was touched");
        }
        EntityMaterials em;
        if (readEntityMaterials(e, em, false, false, true)) {
            for (const auto& s : em.shaders) filterShaders.insert(s.shaderPtr);
        } else {
            unread = em.error.empty() ? "no reason given" : em.error;
        }
        // Also include shared shader pointers in case the entity has shared overrides
        EntityMaterials sem;
        if (readEntityMaterials(e, sem, false, false, false)) {
            for (const auto& s : sem.shaders) filterShaders.insert(s.shaderPtr);
        }
    }
    const EntKey self{e.a, e.b};
    auto asked = [&](const auto& rec) {
        return all || rec.ownerEnt == self || rec.pieceOf == self || filterShaders.count(rec.shaderPtr) != 0;
    };

    const Json* paramSpec = req.get("param");
    uint32_t wantParamHash = 0;
    std::string wantParamRaw;
    // A param that is given and is none must not fall back to every change of the entity.
    if (paramSpec && !(parseHashOrName(*paramSpec, wantParamHash, wantParamRaw) && wantParamHash)) {
        err = "materials.restore: param is a shader parameter's name or hash, not " + paramSpec->dump().substr(0, 80) + "; leave it out for every change";
        return {};
    }
    const bool hasParamFilter = paramSpec != nullptr;

    int restored = 0, stale = 0, failed = 0;
    Json details = Json::array();

    // 1. Release whole per-instance clones when no single-param filter is requested
    if (!hasParamFilter) {
        std::vector<EntKey> cloneKeys;
        for (const auto& kv : g_clonedInstances) {
            if (!all && !(kv.first == self)) continue;
            cloneKeys.push_back(kv.first);
        }
        for (const auto& ck : cloneKeys) {
            const ClonedRec rec = g_clonedInstances[ck];
            const RestoreOneResult r = releaseCloneRecord(rec);
            Json dj = Json::object()
                          .set("kind", "instance_clone")
                          .set("entity", entStr(rec.ent))
                          .set("clonedShaderGroup", hex(rec.clonedSg));
            if (r.ok) {
                ++restored;
                dj.set("status", "restored");
                g_clonedInstances.erase(ck);
            } else if (r.stale) {
                ++stale;
                dj.set("status", "stale_unloaded").set("note", r.why);
                g_clonedInstances.erase(ck);
            } else {
                ++failed;
                dj.set("status", "failed").set("note", r.why);
            }
            details.push(std::move(dj));
        }
    }

    if (!hasParamFilter) forgetComeBack(all ? nullptr : &self);
    // 2. Restore texture overrides (shared, or single-param on a clone)
    std::vector<TexOverrideKey> tKeys;
    for (const auto& kv : g_texOverrides) {
        if (!asked(kv.second)) continue;
        if (hasParamFilter && kv.second.paramHash != wantParamHash && lowerStr(kv.second.paramName) != wantParamRaw) continue;
        tKeys.push_back(kv.first);
    }
    for (const auto& k : tKeys) {
        const TexOverrideRec rec = g_texOverrides[k];
        const RestoreOneResult r = restoreTexRecord(rec);
        Json dj = Json::object()
                      .set("kind", "texture")
                      .set("shader", rec.shaderName.empty() ? hex32(rec.shaderHash) : rec.shaderName)
                      .set("shaderPtr", hex(rec.shaderPtr))
                      .set("slot", int(rec.slot))
                      .set("param", rec.paramName.empty() ? hex32(rec.paramHash) : rec.paramName)
                      .set("restoredTexObj", hex(rec.origTexObj));
        if (r.ok) {
            ++restored;
            dj.set("status", "restored");
            unpinSourceModel(rec.pinnedModelKey);
            g_texOverrides.erase(k);
        } else if (r.stale) {
            ++stale;
            dj.set("status", "stale_unloaded").set("note", r.why);
            unpinSourceModel(rec.pinnedModelKey);
            g_texOverrides.erase(k);
        } else {
            ++failed;
            dj.set("status", "failed").set("note", r.why);
        }
        details.push(std::move(dj));
    }

    // 3. Restore constant overrides (shared, or single-param on a clone)
    std::vector<OverrideKey> keys;
    for (const auto& kv : g_overrides) {
        if (!asked(kv.second)) continue;
        if (hasParamFilter && kv.second.paramHash != wantParamHash && lowerStr(kv.second.paramName) != wantParamRaw) continue;
        keys.push_back(kv.first);
    }
    for (const auto& k : keys) {
        const OverrideRec rec = g_overrides[k];
        const RestoreOneResult r = restoreRecord(rec);
        Json dj = Json::object()
                      .set("kind", "param")
                      .set("shader", rec.shaderName.empty() ? hex32(rec.shaderHash) : rec.shaderName)
                      .set("shaderPtr", hex(rec.shaderPtr))
                      .set("param", rec.paramName.empty() ? hex32(rec.paramHash) : rec.paramName)
                      .set("restoredTo", decodeValueJson(rec.varType, rec.origBytes, rec.byteSize));
        if (r.ok) {
            ++restored;
            dj.set("status", "restored");
            g_overrides.erase(k);
        } else if (r.stale) {
            ++stale;
            dj.set("status", "stale_unloaded").set("note", r.why);
            g_overrides.erase(k);
        } else {
            ++failed;
            dj.set("status", "failed").set("note", r.why);
        }
        details.push(std::move(dj));
    }

    // 4. Shaders in a group that the game ends: the original goes back
    for (size_t i = 0; !hasParamFilter && i < g_replaced.size();) {
        const Replaced rec = g_replaced[i];
        if (!hasOwnerEnt(rec.pieceOf) || !(all || rec.pieceOf == self)) { ++i; continue; }
        const RestoreOneResult r = putShaderBack(rec);
        Json dj = Json::object().set("kind", "shader").set("shader", rec.wasName.empty() ? hex32(rec.wasHash) : rec.wasName).set("shaderHash", hex32(rec.wasHash))
                      .set("status", r.ok ? "restored" : r.stale ? "stale_unloaded" : "failed");
        if (!r.why.empty()) dj.set("note", r.why);
        details.push(std::move(dj));
        ++(r.ok ? restored : r.stale ? stale : failed);
        if (r.ok || r.stale) g_replaced.erase(g_replaced.begin() + ptrdiff_t(i)); else ++i;
    }

    // If single-param restore cleared the last override on a cloned entity, release the clone too
    if (hasParamFilter && hasEnt) {
        const EntKey ek{e.a, e.b};
        if (g_clonedInstances.count(ek)) {
            bool anyLeft = false;
            for (const auto& kv : g_overrides) if (kv.second.ownerEnt == ek) { anyLeft = true; break; }
            for (const auto& kv : g_texOverrides) if (kv.second.ownerEnt == ek) { anyLeft = true; break; }
            for (const auto& rec : g_replaced) if (rec.ownerEnt == ek) { anyLeft = true; break; }
            if (!anyLeft) {
                releaseCloneRecord(g_clonedInstances[ek]);
                g_clonedInstances.erase(ek);
            }
        }
    }

    auto remainingCount = []() -> int {
        int sharedOv = 0;
        for (const auto& kv : g_overrides) if (!hasOwnerEnt(kv.second.ownerEnt)) ++sharedOv;
        for (const auto& kv : g_texOverrides) if (!hasOwnerEnt(kv.second.ownerEnt)) ++sharedOv;
        for (const auto& rec : g_replaced) if (!hasOwnerEnt(rec.ownerEnt)) ++sharedOv;
        return int(g_clonedInstances.size()) + sharedOv;
    };

    if (!unread.empty() && filterShaders.empty() && restored + stale + failed == 0) {
        return envelope("failed", kProv, target, Json::object().set("restored", 0).set("remaining", remainingCount()), {}, {},
                        "nothing was put back: the materials of this entity cannot be read just now (" + unread + ")");
    }
    if (!hasEnt || !entityExists(e) || restored == 0) {
        Json val = Json::object()
                       .set("restored", restored)
                       .set("stale", stale)
                       .set("failed", failed)
                       .set("remaining", remainingCount())
                       .set("items", std::move(details));
        const std::string st = failed ? (restored ? "partial" : "failed") : "verified";
        return envelope(st, kProv, target, std::move(val),
                        Json::object().set("method", restored ? "materials restore (own copy taken out / SetVar / SetTexture)" : "nothing to restore"));
    }

    auto detailsPtr = std::make_shared<Json>(std::move(details));
    return settleLater("materials.restore", kProv, target, connId, connGen, 2, [e, target, restored, stale, failed, detailsPtr]() -> Json {
        int sharedOv = 0;
        for (const auto& kv : g_overrides) if (!hasOwnerEnt(kv.second.ownerEnt)) ++sharedOv;
        for (const auto& kv : g_texOverrides) if (!hasOwnerEnt(kv.second.ownerEnt)) ++sharedOv;
        for (const auto& rec : g_replaced) if (!hasOwnerEnt(rec.ownerEnt)) ++sharedOv;
        Json val = Json::object()
                       .set("entity", entStr(e))
                       .set("restored", restored)
                       .set("stale", stale)
                       .set("failed", failed)
                       .set("remaining", int(g_clonedInstances.size()) + sharedOv)
                       .set("items", *detailsPtr);
        return envelope(failed ? "partial" : "verified", kProv, target, std::move(val),
                        Json::object().set("method", "materials restore verified 2 frames later"));
    });
}

// ---- Operation: materials.overrides ---------------------------------------------------------
Json opMaterialsOverrides(const Json&, int, uint64_t, std::string&) {
    Json arr = Json::array();
    for (const auto& kv : g_clonedInstances) {
        const ClonedRec& c = kv.second;
        arr.push(Json::object()
                     .set("kind", "instance_clone")
                     .set("scope", "per_instance")
                     .set("entity", entStr(c.ent))
                     .set("clonedShaderGroup", hex(c.clonedSg)));
    }
    for (const auto& kv : g_texOverrides) {
        const TexOverrideRec& r = kv.second;
        if (hasOwnerEnt(r.ownerEnt)) continue;
        arr.push(Json::object()
                     .set("kind", "texture")
                     .set("scope", hasOwnerEnt(r.pieceOf) ? "per_instance" : "model_shared")
                     .set("entity", hasOwnerEnt(r.pieceOf) ? Json(entStr(Ent{r.pieceOf.a, r.pieceOf.b})) : Json())
                     .set("shaderPtr", hex(r.shaderPtr))
                     .set("shader", r.shaderName.empty() ? hex32(r.shaderHash) : r.shaderName)
                     .set("shaderHash", hex32(r.shaderHash))
                     .set("slot", int(r.slot))
                     .set("param", r.paramName.empty() ? hex32(r.paramHash) : r.paramName)
                     .set("paramHash", hex32(r.paramHash))
                     .set("originalTexObj", hex(r.origTexObj))
                     .set("currentTexObj", hex(r.curTexObj)));
    }
    for (const auto& kv : g_overrides) {
        const OverrideRec& r = kv.second;
        if (hasOwnerEnt(r.ownerEnt)) continue;
        arr.push(Json::object()
                     .set("kind", "param")
                     .set("scope", hasOwnerEnt(r.pieceOf) ? "per_instance" : "model_shared")
                     .set("entity", hasOwnerEnt(r.pieceOf) ? Json(entStr(Ent{r.pieceOf.a, r.pieceOf.b})) : Json())
                     .set("shaderPtr", hex(r.shaderPtr))
                     .set("shader", r.shaderName.empty() ? hex32(r.shaderHash) : r.shaderName)
                     .set("shaderHash", hex32(r.shaderHash))
                     .set("param", r.paramName.empty() ? hex32(r.paramHash) : r.paramName)
                     .set("paramHash", hex32(r.paramHash))
                     .set("handle", int(r.handle))
                     .set("type", varTypeName(r.varType))
                     .set("original", decodeValueJson(r.varType, r.origBytes, r.byteSize))
                     .set("current", decodeValueJson(r.varType, r.curBytes, r.byteSize)));
    }
    for (const Replaced& r : g_replaced) {
        if (hasOwnerEnt(r.ownerEnt)) continue;
        arr.push(Json::object().set("kind", "shader").set("scope", "per_instance").set("entity", entStr(Ent{r.pieceOf.a, r.pieceOf.b})).set("shaderPtr", hex(r.ours))
                     .set("shader", r.wasName.empty() ? hex32(r.wasHash) : r.wasName).set("shaderHash", hex32(r.wasHash)));
    }
    return envelope("verified", kProv, "overrides",
                    Json::object()
                        .set("count", int(arr.a.size()))
                        .set("clonedInstances", int(g_clonedInstances.size()))
                        .set("overrides", std::move(arr)));
}

// ---- Operation: materials.regions -----------------------------------------------------------
// Per-material geometry regions. The drawable header and the LOD -> grmModel -> grmGeometry chain
// use the RAGE gen8 resource layout (rmcDrawable +0x20 sphere, +0x30/+0x40 AABB, +0x50.. LOD
// pointers; grmModel +0x08 geometries, +0x10 count, +0x18 per-geometry AABBs, +0x20 shader map;
// grmGeometry +0x58 index count, +0x5C triangle count, +0x60 vertex count). That layout is NOT yet
// verified statically on build 1794606036, so every value is plausibility-checked (finite floats,
// min <= max, counts consistent) and the response says which layer passed. Vertex buffers are not
// read: bounds come from the authored AABB structs only.
namespace regions {
constexpr uint64_t kDrwSphereOff = 0x20, kDrwAabbMinOff = 0x30, kDrwAabbMaxOff = 0x40, kDrwLodOff = 0x50;
constexpr uint64_t kMdlGeomsOff = 0x08, kMdlGeomCountOff = 0x10, kMdlBoundsOff = 0x18, kMdlShaderMapOff = 0x20;
constexpr uint64_t kGeomIdxCountOff = 0x58, kGeomTriCountOff = 0x5C, kGeomVtxCountOff = 0x60;

bool finiteBox(const float mn[3], const float mx[3]) {
    for (int i = 0; i < 3; ++i) {
        if (!std::isfinite(mn[i]) || !std::isfinite(mx[i])) return false;
        if (mn[i] > mx[i] || std::fabs(mn[i]) > 1.0e5f || std::fabs(mx[i]) > 1.0e5f) return false;
    }
    return true;
}
Json vec3(const float v[3]) { return Json::array().push(round4(v[0])).push(round4(v[1])).push(round4(v[2])); }
Json boxJson(const float mn[3], const float mx[3]) {
    const float sz[3] = {mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]};
    const float c[3] = {(mn[0] + mx[0]) * 0.5f, (mn[1] + mx[1]) * 0.5f, (mn[2] + mx[2]) * 0.5f};
    return Json::object().set("min", vec3(mn)).set("max", vec3(mx)).set("center", vec3(c)).set("size", vec3(sz));
}
struct Region {
    int shader = -1;
    int lod = 0, model = 0, geometry = 0;
    bool hasBox = false;
    float mn[3] = {}, mx[3] = {};
    uint32_t vertices = 0, triangles = 0, indices = 0;
    bool countsOk = false;
};
}  // namespace regions

Json opMaterialsRegions(const Json& req, int, uint64_t, std::string& err) {
    using namespace regions;
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) return envelope("failed", kProv, ledgerIdOf(e), {}, {}, {}, "the entity does not exist");
    std::string why;
    if (!materialsReadAvailable(&why)) return envelope("unsupported", kProv, ledgerIdOf(e), {}, {}, {}, why);
    if (simMode()) return envelope("unsupported", kProv, ledgerIdOf(e), {}, {}, {}, "materials.regions reads live drawable memory; the simulator has no geometry");
    const int wantLod = std::clamp(int(req.num("lod", 0)), 0, 3);

    EntityMaterials em;
    if (!readEntityMaterials(e, em, false, false, true)) {
        return envelope("failed", kProv, ledgerIdOf(e), Json::object().set("entity", entStr(e)).set("kind", em.kind), {}, {}, em.error);
    }
    if (!pointerLike(em.drawable)) return envelope("failed", kProv, ledgerIdOf(e), {}, {}, {}, "entity has no drawable");

    Json notes = Json::array();
    // 1) Whole-drawable bounds.
    Json drawableJ = Json::object().set("ptr", hex(em.drawable));
    bool drawableBoxOk = false;
    float dmn[3] = {}, dmx[3] = {};
    {
        float hdr[12] = {};
        if (readMem(em.drawable + kDrwSphereOff, hdr, sizeof hdr)) {
            std::memcpy(dmn, hdr + 4, 12);
            std::memcpy(dmx, hdr + 8, 12);
            drawableBoxOk = finiteBox(dmn, dmx);
            if (drawableBoxOk) {
                drawableJ.set("aabb", boxJson(dmn, dmx));
                if (std::isfinite(hdr[3]) && hdr[3] > 0.0f && hdr[3] < 1.0e5f)
                    drawableJ.set("sphere", Json::object().set("center", vec3(hdr)).set("radius", round4(hdr[3])));
            } else {
                notes.push("drawable +0x30/+0x40 did not read as a finite min<=max box: header layout differs on this build");
            }
        } else {
            notes.push("drawable header not readable");
        }
    }
    const float slack = drawableBoxOk ? 0.05f + 0.01f * std::max({dmx[0] - dmn[0], dmx[1] - dmn[1], dmx[2] - dmn[2]}) : 0.0f;
    auto insideDrawable = [&](const float mn[3], const float mx[3]) {
        if (!drawableBoxOk) return true;
        for (int i = 0; i < 3; ++i)
            if (mn[i] < dmn[i] - slack || mx[i] > dmx[i] + slack) return false;
        return true;
    };

    // 2) LOD -> models -> geometries.
    std::vector<Region> regs;
    int modelsSeen = 0, modelsRejected = 0, boxesRejected = 0, countsRejected = 0;
    uint64_t lodPtr = 0;
    if (readMem(em.drawable + kDrwLodOff + uint64_t(wantLod) * 8, &lodPtr, 8) && pointerLike(lodPtr)) {
        uint64_t mdlArr = 0;
        uint16_t mdlCount = 0;
        if (readMem(lodPtr, &mdlArr, 8) && readMem(lodPtr + 8, &mdlCount, 2) && pointerLike(mdlArr) && mdlCount > 0 && mdlCount <= 64) {
            uint64_t mdls[64] = {};
            if (readMem(mdlArr, mdls, size_t(mdlCount) * 8)) {
                for (int m = 0; m < mdlCount; ++m) {
                    if (!pointerLike(mdls[m])) { ++modelsRejected; continue; }
                    uint8_t mb[0x30] = {};
                    if (!readMem(mdls[m], mb, sizeof mb)) { ++modelsRejected; continue; }
                    uint64_t geoArr = 0, boundsPtr = 0, mapPtr = 0;
                    uint16_t geoCount = 0;
                    std::memcpy(&geoArr, mb + kMdlGeomsOff, 8);
                    std::memcpy(&geoCount, mb + kMdlGeomCountOff, 2);
                    std::memcpy(&boundsPtr, mb + kMdlBoundsOff, 8);
                    std::memcpy(&mapPtr, mb + kMdlShaderMapOff, 8);
                    if (!pointerLike(geoArr) || geoCount == 0 || geoCount > 256) { ++modelsRejected; continue; }
                    ++modelsSeen;
                    uint64_t geos[256] = {};
                    if (!readMem(geoArr, geos, size_t(geoCount) * 8)) { ++modelsRejected; continue; }
                    uint16_t smap[256] = {};
                    const bool mapOk = pointerLike4(mapPtr) && readMem(mapPtr, smap, size_t(geoCount) * 2);
                    // AABB array: one entry per geometry (+1 combined entry first when geoCount > 1), vec4 min / vec4 max.
                    std::vector<float> bb;
                    const size_t nBoxes = geoCount > 1 ? size_t(geoCount) + 1 : 1;
                    bool boundsRead = false;
                    if (pointerLike(boundsPtr)) {
                        bb.resize(nBoxes * 8);
                        boundsRead = readMem(boundsPtr, bb.data(), bb.size() * sizeof(float));
                    }
                    for (int g = 0; g < geoCount; ++g) {
                        Region r;
                        r.lod = wantLod; r.model = m; r.geometry = g;
                        if (mapOk && smap[g] < em.shaders.size()) r.shader = int(smap[g]);
                        if (boundsRead) {
                            const size_t bi = geoCount > 1 ? size_t(g) + 1 : 0;
                            std::memcpy(r.mn, &bb[bi * 8], 12);
                            std::memcpy(r.mx, &bb[bi * 8 + 4], 12);
                            r.hasBox = finiteBox(r.mn, r.mx) && insideDrawable(r.mn, r.mx);
                            if (!r.hasBox) ++boxesRejected;
                        }
                        if (pointerLike(geos[g])) {
                            uint8_t gc[0x0C] = {};
                            if (readMem(geos[g] + kGeomIdxCountOff, gc, sizeof gc)) {
                                uint32_t idx = 0, tri = 0;
                                uint16_t vtx = 0;
                                std::memcpy(&idx, gc, 4);
                                std::memcpy(&tri, gc + 4, 4);
                                std::memcpy(&vtx, gc + 8, 2);
                                if (vtx > 0 && tri > 0 && (idx == tri * 3 || idx >= tri) && tri < 4000000u) {
                                    r.vertices = vtx; r.triangles = tri; r.indices = idx; r.countsOk = true;
                                } else {
                                    ++countsRejected;
                                }
                            }
                        }
                        regs.push_back(r);
                    }
                }
            } else {
                notes.push("LOD model array not readable");
            }
        } else {
            notes.push("LOD " + std::to_string(wantLod) + " model array failed the pointer/count check");
        }
    } else {
        notes.push("drawable has no LOD " + std::to_string(wantLod) + " pointer at drawable+" + hex(kDrwLodOff + uint64_t(wantLod) * 8));
    }

    // 3) Group by shader slot.
    Json mats = Json::array();
    for (const auto& s : em.shaders) {
        float mn[3] = {1e30f, 1e30f, 1e30f}, mx[3] = {-1e30f, -1e30f, -1e30f};
        bool any = false;
        uint64_t vtx = 0, tri = 0;
        int geomN = 0, countsN = 0;
        Json geoms = Json::array();
        for (const auto& r : regs) {
            if (r.shader != s.index) continue;
            ++geomN;
            Json gj = Json::object().set("lod", r.lod).set("model", r.model).set("geometry", r.geometry);
            if (r.hasBox) {
                gj.set("aabb", boxJson(r.mn, r.mx));
                for (int i = 0; i < 3; ++i) { mn[i] = std::min(mn[i], r.mn[i]); mx[i] = std::max(mx[i], r.mx[i]); }
                any = true;
            }
            if (r.countsOk) {
                gj.set("vertices", int(r.vertices)).set("triangles", int(r.triangles));
                vtx += r.vertices; tri += r.triangles; ++countsN;
            }
            geoms.push(std::move(gj));
        }
        Json mj = Json::object()
                      .set("shader", s.index)
                      .set("name", s.shaderName.empty() ? Json() : Json(s.shaderName))
                      .set("hash", hex32(s.shaderHash))
                      .set("role", s.role)
                      .set("geometryCount", geomN)
                      .set("aabb", any ? boxJson(mn, mx) : Json())
                      .set("vertices", countsN ? Json(double(vtx)) : Json())
                      .set("triangles", countsN ? Json(double(tri)) : Json())
                      .set("geometries", std::move(geoms));
        mats.push(std::move(mj));
    }
    int unmapped = 0;
    for (const auto& r : regs) if (r.shader < 0) ++unmapped;

    int boxed = 0, counted = 0;
    for (const auto& r : regs) { if (r.hasBox) ++boxed; if (r.countsOk) ++counted; }
    const bool full = !regs.empty() && boxed == int(regs.size()) && unmapped == 0;
    const std::string boundsSource = boxed ? "grmModel per-geometry AABB array (authored bounds)"
                                           : (drawableBoxOk ? "drawable AABB only (per-geometry bounds did not validate)" : "none");
    if (unmapped) notes.push(std::to_string(unmapped) + " geometries had no valid shader-map index");
    if (boxesRejected) notes.push(std::to_string(boxesRejected) + " per-geometry boxes failed the finite/inside-drawable check");
    if (countsRejected) notes.push(std::to_string(countsRejected) + " geometries failed the vertex/triangle count check");
    if (modelsRejected) notes.push(std::to_string(modelsRejected) + " models failed the pointer/count check");
    notes.push("bounds are local (model) space metres, from authored AABB structs; vertex buffers are not read");

    Json val = Json::object()
                   .set("entity", entStr(e))
                   .set("kind", em.kind)
                   .set("model", hex32(em.modelJoaat))
                   .set("space", "local")
                   .set("lod", wantLod)
                   .set("drawable", std::move(drawableJ))
                   .set("models", modelsSeen)
                   .set("geometryCount", int(regs.size()))
                   .set("boundsSource", boundsSource)
                   .set("countsSource", counted ? "grmGeometry index/triangle/vertex counts" : "none")
                   .set("layout", "rage_gen8_assumed_unverified_on_1794606036")
                   .set("materials", std::move(mats))
                   .set("notes", std::move(notes));
    const std::string st = full ? "verified" : (boxed || drawableBoxOk ? "partial" : "failed");
    return envelope(st, kProv, ledgerIdOf(e), std::move(val),
                    Json::object().set("method", "guarded read: drawable header, LOD -> grmModel (geometries, AABB array, shader map) -> grmGeometry counts"));
}

static const OpModule kMaterialsModule{
    kProv,
    materialsReadAvailable,
    {
        {"materials.inspect", opMaterialsInspect,
         "entity: handle; params?: bool (true); textures?: bool (true); onlyNamed?: bool (false)",
         "guarded walk of entity -> drawHandler -> cloned or shared grmShaderGroup (vtable verified) -> grmShader -> grcEffect/VarMeta/cbuf/textures",
         false},
        {"materials.set", opMaterialsSet,
         "entity: handle; shader?: index|name|role|hash|array; scope?: auto|instance|shared; param?: name|hash; value?: number|array; color?: [r,g,b,a?]; texture?: { from, slot?, sourceShader?, sourceSlot? } or { palette: [r,g,b], slot }; replace?: { from: entity, sourceShader?, sourcePasses?: bool }; tint?: int; path?: auto|shared|native",
         "copies the grmShaderGroup for the one entity when scope is instance/auto, mutates via SetVar or SetTexture, reads back 2 frames later",
         true},
        {"materials.restore", opMaterialsRestore,
         "entity?: handle; param?: name|hash; all?: bool",
         "takes copied grmShaderGroups out of the game's table and restores shared overrides (SetVar / SetTexture), confirming 2 frames later",
         true},
        {"materials.regions", opMaterialsRegions,
         "entity: handle; lod?: 0..3 (0)",
         "per shader slot: local-space AABB and vertex/triangle counts from the drawable's LOD -> grmModel -> grmGeometry chain (authored bounds, plausibility-checked; vertex buffers not read)",
         false},
        {"materials.overrides", opMaterialsOverrides,
         "",
         "lists currently active per-instance shaderGroup clones and shared-shader overrides held for restore",
         false},
    },
    OpHooks{tickClones, restoreForConn, restoreAllShutdown},
};

}  // namespace
}  // namespace ks
