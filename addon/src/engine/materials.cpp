// Auteur - Runtime Material Inspector and Editor (GTA VI Xbox Series build 1794606036).
//
// Walks the live RAGE rendering chain for any entity (object, building piece, glass prop, vehicle, ped):
//   CEntity* (resolved via 0x00350170)
//     +0x28 -> fwDrawData* (drawHandler)
//       +0x08  -> rmcDrawable* (shared model drawable)
//         +0x10 -> shared grmShaderGroup* (verified against vtable RVA 0x065F6D88)
//       +0x11C -> uint16_t cloneGate (0xFFFF allows per-instance shaderGroup cloning)
//       +0x127 -> uint8_t  cloneFlags (bit 0x10 set when entity has a per-instance cloned grmShaderGroup,
//                 looked up via GetClonedSg @ 0x05094FA0, created via CloneForDh @ 0x00953A00,
//                 released via RemoveClonedSg @ 0x05238060 and automatically in ~fwDrawData @ 0x05237D80)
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
//                          grmShaderGroup via CloneForDh (0x00953A00) before editing, leaving every other
//                          instance of the model untouched. "shared" edits the shared drawable's grmShaderGroup.
//   - Cleanup:             Every cloned instance and every shared override is tracked and restored on request,
//                          on client disconnect, and on addon shutdown (OpHooks), after verifying liveness.
//
// Full reverse-engineering notes and live memory evidence: addon/src/engine/materials-notes.md.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/materials.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <map>
#include <memory>
#include <set>
#include <vector>

namespace ks {
namespace {

constexpr const char* kProv = "engine.materials";
constexpr uint32_t kMaxShaders = 256u;
constexpr uint32_t kMaxParams = 255u;

// ---- Build 1794606036 RVAs, offsets and signatures ------------------------------------------
constexpr uint64_t kEntityResolveRva     = 0x00350170ull;  // CEntity*(const Ref16*)
constexpr uint64_t kDoesHaveDrawableRva  = 0x03C35010ull;  // bool(CEntity*)
constexpr uint64_t kShaderPlaceRva       = 0x00325270ull;  // grmShader::Place
constexpr uint64_t kShaderSetVarRva      = 0x04F96890ull;  // void(grmShader*, uint8_t handle1Based, const void* src, size_t bytes)
constexpr uint64_t kGetTexRva            = 0x04EE12A0ull;  // grcTexture*(uint64_t* pTex, uint64_t slot)
constexpr uint64_t kDrawableWalkRva      = 0x04F43650ull;  // drawable -> shaderGroup -> VarMeta walk
constexpr uint64_t kCloneForDhRva        = 0x00953A00ull;  // grmShaderGroup*(fwDrawData*)
constexpr uint64_t kGetClonedSgRva       = 0x05094FA0ull;  // grmShaderGroup*(fwDrawData*)
constexpr uint64_t kRemoveClonedSgRva    = 0x05238060ull;  // void(fwDrawData*)
constexpr uint64_t kSetTextureRva        = 0x04F66840ull;  // void(grmShader*, uint16_t slot, uint8_t kind, grcTexture*, void* extRef)
constexpr uint64_t kUpdateGpuTexRva      = 0x04F669B0ull;  // void(grmShader*, uint64_t slot) [detoured by vodka at +0..+5]
constexpr uint64_t kShaderGroupVtableRva = 0x065F6D88ull;  // grmShaderGroup vtable (verified on ped, prop, glass, vehicle)
constexpr uint64_t kGlobalTexTableRva    = 0x09C3E108ull;  // global texture entry table (stride 16)
constexpr uint64_t kMatCompTypeRva       = 0x0ABBE908ull;  // u8 ECS component type for _SET_MATERIAL_*_FOR_ENTITY
constexpr uint64_t kEcsEntityFromIdRva   = b1794606036::body::kEntityFromIdRva;  // 0x04D9FA40

// Script native IDs
constexpr uint64_t kNatSetObjectTintIndex      = 0xACDB2FCC68E25FFAull;  // SET_OBJECT_TINT_INDEX(entity, int)
constexpr uint64_t kNatGetObjectTintIndex      = 0x04745BDC452B1AF1ull;  // GET_OBJECT_TINT_INDEX(entity) -> int
constexpr uint64_t kNatSetMaterialVecForEntity = 0x81DAE8386FD92B07ull;  // _SET_MATERIAL_VECTOR_FOR_ENTITY(entity, slot, hash, vec3)
constexpr uint64_t kNatSetMaterialFillForEnt   = 0x4D610E569969AA00ull;  // _SET_MATERIAL_FILL_LEVEL_FOR_ENTITY(entity, slot, hash, float)

// Core hashes needed by the addon's own logic (emissive/glass/surface role detection, diffuse texture
// slot default, and colour/glow intent shortcuts). The full 860-shader / 76-parameter name table is NOT
// compiled into git; it is extracted per machine into git-ignored mcp/knowledge/data/material-names.json
// by `node tools/extract-material-names.mjs` and applied by mcp/lang/modules/materials.mjs.
constexpr uint32_t kHashDiffuseTex      = 0xC8E8C282u;  // joaat("DiffuseTex")
constexpr uint32_t kHashEmissiveColor   = 0x7AB0FD74u;  // float3 RGB emissive colour on standard_emissive* (live visual proof)
constexpr uint32_t kHashEmissiveMult    = 0x5EEBED48u;  // joaat("emissiveMultiplier")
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
constexpr uint32_t kEntModelInfoOff = 0x20u;
constexpr uint32_t kEntDrawHdrOff   = 0x28u;
constexpr uint32_t kEntEcsIdOff     = 0x9Cu;
constexpr uint32_t kModelKeyOff     = 0x60u;
constexpr uint32_t kModelJoaatOff   = 0x68u;
constexpr uint32_t kDhDrawableOff   = 0x08u;
constexpr uint32_t kDhFxCountOff    = 0x1Cu;
constexpr uint32_t kDhFxArrayOff    = 0x20u;
constexpr uint32_t kDhFxMaskOff     = 0x28u;
constexpr uint32_t kDhCloneGateOff  = 0x11Cu;
constexpr uint32_t kDhCloneFlagOff  = 0x127u;
constexpr uint8_t  kDhCloneFlagBit  = 0x10u;
constexpr uint32_t kDhVarFlagOff    = 0x129u;
constexpr uint8_t  kDhVarGateBit    = 0x04u;
constexpr uint16_t kDhPinnedGate    = 0xFFFEu;
constexpr uint32_t kDrShaderGrpOff  = 0x10u;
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

struct NamedSig { const char* name; uint64_t rva; uint8_t len; uint8_t bytes[24]; };

constexpr NamedSig kReadSigs[] = {
    {"entity_resolve", kEntityResolveRva, 16, {0x56, 0x48, 0x83, 0xEC, 0x20, 0xE8, 0x56, 0x71, 0x0E, 0x00, 0x48, 0x85, 0xC0, 0x74, 0x1E, 0x48}},
    {"does_have_drawable", kDoesHaveDrawableRva, 16, {0x48, 0x85, 0xC9, 0x74, 0x12, 0x48, 0x8B, 0x41, 0x28, 0x48, 0x85, 0xC0, 0x74, 0x09, 0x48, 0x83}},
    {"grmShader_place", kShaderPlaceRva, 16, {0x55, 0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x53, 0x48, 0x83, 0xEC, 0x68}},
    {"grmShader_getTex", kGetTexRva, 16, {0x48, 0x8B, 0x04, 0xD1, 0x48, 0x85, 0xC0, 0x79, 0x3C, 0x48, 0xB9, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF}},
    {"drawable_walk", kDrawableWalkRva, 16, {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x28}},
};

constexpr NamedSig kCloneSigs[] = {
    {"clone_for_dh", kCloneForDhRva, 16, {0x41, 0x57, 0x41, 0x56, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x38, 0xC5, 0xF9, 0x7F, 0x74}},
    {"get_cloned_sg", kGetClonedSgRva, 16, {0x56, 0x57, 0x48, 0x83, 0xEC, 0x28, 0x66, 0x83, 0xB9, 0x1C, 0x01, 0x00, 0x00, 0xFF, 0x0F, 0x94}},
    {"remove_cloned_sg", kRemoveClonedSgRva, 16, {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x48}},
};

constexpr NamedSig kSetTexSig = {
    "grmShader_setTexture", kSetTextureRva, 16,
    {0x41, 0x56, 0x56, 0x57, 0x53, 0x48, 0x83, 0xEC, 0x28, 0x45, 0x84, 0xC0, 0x0F, 0x85, 0x86, 0x00}
};

// Note: vodka/larp places a 5-byte E9 detour at +0 of grmShader::SetVar (0x04F96890) and
// UpdateGpuTextureSlot (0x04F669B0) to sync host D3D12 buffers/descriptors; bytes from +6 onward remain intact.
constexpr NamedSig kSetVarTailSig = {
    "grmShader_setVar_body", kShaderSetVarRva + 6, 22,
    {0x41, 0x54, 0x56, 0x57, 0x53, 0x48, 0x83, 0xEC, 0x40, 0x84, 0xD2, 0x0F, 0x84, 0x85, 0x00, 0x00, 0x00, 0x48, 0x8B, 0x01, 0x48, 0x89}
};
constexpr uint8_t kSetVarOrigHead[6] = {0x41, 0x57, 0x41, 0x56, 0x41, 0x55};

constexpr NamedSig kUpdateGpuTexTailSig = {
    "grmShader_updateGpuTex_body", kUpdateGpuTexRva + 6, 14,
    {0x56, 0x57, 0x53, 0x48, 0x83, 0xEC, 0x48, 0x48, 0x8B, 0x41, 0x30, 0x48, 0x85, 0xC0}
};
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
        g_readState = -1;
        if (!checkBuild1794606036(&g_readWhy)) {
            // g_readWhy populated
        } else {
            g_readState = 1;
            for (const auto& s : kReadSigs) {
                if (!checkSig(s.rva, s.bytes, s.len)) {
                    g_readState = -1;
                    g_readWhy = std::string(s.name) + " signature mismatch at RVA " + hex(s.rva);
                    break;
                }
            }
        }
    }
    if (g_readState < 0 && why) *why = g_readWhy;
    return g_readState > 0;
}

bool materialsWriteAvailable(std::string* why = nullptr) {
    if (!materialsReadAvailable(why)) return false;
    if (simMode()) return true;
    if (g_setVarState == 0) {
        uint8_t head[6] = {};
        const bool tailOk = checkSig(kSetVarTailSig.rva, kSetVarTailSig.bytes, kSetVarTailSig.len);
        const bool headOk = readMem(gameBaseAddr() + kShaderSetVarRva, head, sizeof(head)) &&
                            (std::memcmp(head, kSetVarOrigHead, 6) == 0 || head[0] == 0xE9 ||
                             (head[0] == 0xFF && head[1] == 0x25));
        if (tailOk && headOk) {
            g_setVarState = 1;
        } else {
            g_setVarState = -1;
            g_setVarWhy = "grmShader::SetVar signature mismatch at RVA " + hex(kShaderSetVarRva);
        }
    }
    if (g_setVarState < 0 && why) *why = g_setVarWhy;
    return g_setVarState > 0;
}

bool materialsCloneAvailable(std::string* why = nullptr) {
    if (!materialsReadAvailable(why)) return false;
    if (simMode()) {
        const SimMaterialsV2* sm = simMaterials();
        const bool ok = sm && sm->clone_entity && sm->remove_clone;
        if (!ok && why) *why = "simulator bridge does not implement clone_entity/remove_clone";
        return ok;
    }
    if (g_cloneState == 0) {
        g_cloneState = 1;
        for (const auto& s : kCloneSigs) {
            if (!checkSig(s.rva, s.bytes, s.len)) {
                g_cloneState = -1;
                g_cloneWhy = std::string(s.name) + " signature mismatch at RVA " + hex(s.rva);
                break;
            }
        }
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
        const bool entryOk = checkSig(kSetTexSig.rva, kSetTexSig.bytes, kSetTexSig.len);
        const bool tailOk = checkSig(kUpdateGpuTexTailSig.rva, kUpdateGpuTexTailSig.bytes, kUpdateGpuTexTailSig.len);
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
        g_ecsState = checkSig(b1794606036::body::kEntityFromIdSig.rva,
                              b1794606036::body::kEntityFromIdSig.bytes,
                              b1794606036::body::kEntityFromIdSig.len) ? 1 : -1;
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

unsigned sehCloneForDh(uint64_t fnAddr, uint64_t dhPtr, uint64_t* sgOut) {
    __try {
        *sgOut = reinterpret_cast<uint64_t(__fastcall*)(void*)>(fnAddr)(reinterpret_cast<void*>(dhPtr));
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        *sgOut = 0;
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

unsigned sehRemoveClonedSg(uint64_t fnAddr, uint64_t dhPtr) {
    __try {
        reinterpret_cast<void(__fastcall*)(void*)>(fnAddr)(reinterpret_cast<void*>(dhPtr));
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

// Pin/unpin a CloneForDh entry against fwDrawData::AddToDrawList's per-frame RemoveClonedSg (0x0008F647):
//   - GetClonedSg (0x05094FA0) looks up (dh -> clonedSg) in 0x0876FE38 whenever (dh+0x11C != 0xFFFF) || (dh+0x127 & 0x10).
//   - RemoveClonedSg (0x05238060) returns immediately whenever (dh+0x127 & 0x10) == 0.
// Write ordering guarantees zero race window with the render thread in both directions.
unsigned sehPinClonedDh(uint64_t dhPtr, bool pin) {
    __try {
        auto* gate = reinterpret_cast<volatile uint16_t*>(dhPtr + kDhCloneGateOff);
        auto* flg  = reinterpret_cast<volatile uint8_t*>(dhPtr + kDhCloneFlagOff);
        if (pin) {
            *gate = kDhPinnedGate;
            *flg = uint8_t(*flg & ~kDhCloneFlagBit);
        } else {
            *flg = uint8_t(*flg | kDhCloneFlagBit);
            *gate = 0xFFFFu;
        }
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
    bool hasTintEffect = false;
    int tintIndex = 0;
    bool hasEcsOverrideComp = false;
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
    uint64_t pinnedModelKey = 0;  // source model pinned via REQUEST_MODEL so borrowed TXD stays resident
    EntKey ownerEnt{};  // {0,0} for model_shared; non-zero for per_instance clone
    int connId = -1;
    uint64_t connGen = 0;
    bool simulated = false;
};

std::map<EntKey, ClonedRec> g_clonedInstances;
std::map<OverrideKey, OverrideRec> g_overrides;
std::map<TexOverrideKey, TexOverrideRec> g_texOverrides;
std::map<uint64_t, int> g_pinnedSourceModels;

void pinSourceModel(uint64_t modelKey) {
    if (!modelKey || simMode()) return;
    int& cnt = g_pinnedSourceModels[modelKey];
    if (cnt == 0 && hasNative(b1794606036::nat::kRequestModel)) {
        uint64_t a[1] = {modelKey};
        callVoid(b1794606036::nat::kRequestModel, a, 1);
    }
    ++cnt;
}

void unpinSourceModel(uint64_t modelKey) {
    if (!modelKey || simMode()) return;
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

    uint8_t sgBuf[0x20] = {};
    if (!readMem(out.shaderGroup, sgBuf, sizeof sgBuf)) {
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
    if (shCnt == 0) {
        out.elapsedUs = (nowMs() - t0) * 1000.0;
        return true;
    }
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

    out.shaders.reserve(shCnt);
    for (uint16_t i = 0; i < shCnt; ++i) {
        const uint64_t shPtr = shPtrs[i];
        if (!pointerLike(shPtr)) continue;
        uint8_t shBuf[0x40] = {};
        if (!readMem(shPtr, shBuf, sizeof shBuf)) continue;

        DecodedShader ds;
        ds.index = int(i);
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

bool ensureInstanceClone(Ent e, const EntityMaterials& em, int connId, uint64_t connGen,
                         bool& ownedCloneOut, std::string& why) {
    const EntKey ek{e.a, e.b};
    if (em.clonedInstance) {
        ownedCloneOut = (g_clonedInstances.find(ek) != g_clonedInstances.end());
        return true;
    }
    if (!materialsCloneAvailable(&why)) return false;
    if (!em.canCloneInstance) {
        why = "entity drawHandler+0x11C != 0xFFFF (engine disallows shaderGroup cloning on this entity)";
        return false;
    }
    if (simMode()) {
        const uint64_t sg = simMaterials()->clone_entity(e.a, e.b);
        if (!sg) { why = "simulator clone_entity failed"; return false; }
        g_clonedInstances[ek] = ClonedRec{e, 0, sg, connId, connGen, true};
        ownedCloneOut = true;
        return true;
    }
    const uint64_t base = gameBaseAddr();
    uint64_t clonedSg = 0;
    const unsigned fault = sehCloneForDh(base + kCloneForDhRva, em.drawHandler, &clonedSg);
    if (fault) {
        g_cloneState = -1;
        g_cloneWhy = "CloneForDh (0x00953A00) faulted (" + hex32(fault) + "); disabled for this session";
        evidenceRecord("materials:cloneForDh", "faulted", g_cloneWhy);
        why = g_cloneWhy;
        return false;
    }
    if (!pointerLike(clonedSg)) {
        why = "CloneForDh (0x00953A00) returned null for this entity";
        return false;
    }
    uint64_t vt = 0;
    if (!readMem(clonedSg, &vt, 8) || vt != base + kShaderGroupVtableRva) {
        why = "cloned shaderGroup vtable mismatch (" + hex(vt) + ")";
        return false;
    }
    // Pin against fwDrawData::AddToDrawList's per-frame RemoveClonedSg (0x0008F647)
    const unsigned pinFault = sehPinClonedDh(em.drawHandler, true);
    if (pinFault) {
        sehRemoveClonedSg(base + kRemoveClonedSgRva, em.drawHandler);
        why = "failed to pin cloned drawHandler (" + hex32(pinFault) + ")";
        return false;
    }
    g_clonedInstances[ek] = ClonedRec{e, em.drawHandler, clonedSg, connId, connGen, false};
    ownedCloneOut = true;
    return true;
}

void eraseChildOverridesForEnt(const EntKey& ek) {
    for (auto it = g_overrides.begin(); it != g_overrides.end();) {
        if (it->second.ownerEnt == ek) it = g_overrides.erase(it);
        else ++it;
    }
    for (auto it = g_texOverrides.begin(); it != g_texOverrides.end();) {
        if (it->second.ownerEnt == ek) {
            unpinSourceModel(it->second.pinnedModelKey);
            it = g_texOverrides.erase(it);
        } else {
            ++it;
        }
    }
}

RestoreOneResult releaseCloneRecord(const ClonedRec& rec) {
    RestoreOneResult r;
    const EntKey ek{rec.ent.a, rec.ent.b};
    eraseChildOverridesForEnt(ek);
    if (rec.simulated) {
        const SimMaterialsV2* sm = simMaterials();
        if (!sm || !sm->remove_clone) { r.why = "simulator remove_clone unavailable"; return r; }
        if (!entityExists(rec.ent)) { r.stale = true; r.why = "entity was already deleted"; return r; }
        r.ok = sm->remove_clone(rec.ent.a, rec.ent.b) != 0;
        if (!r.ok) { r.stale = true; r.why = "clone already removed"; }
        return r;
    }
    if (!materialsCloneAvailable(&r.why)) return r;
    if (!entityExists(rec.ent)) {
        // ~fwDrawData (0x05237D80) already called RemoveClonedSg(dh) when the entity was destroyed.
        r.stale = true;
        r.why = "entity was already deleted (engine ~fwDrawData released the clone)";
        return r;
    }
    const uint64_t base = gameBaseAddr();
    const uint64_t entPtr = sehResolveEntity(base + kEntityResolveRva, rec.ent.a, rec.ent.b);
    uint64_t curDh = 0;
    if (!pointerLike(entPtr) || !readMem(entPtr + kEntDrawHdrOff, &curDh, 8) || curDh != rec.drawHandler) {
        r.stale = true;
        r.why = "entity drawHandler changed or was unloaded";
        return r;
    }
    // Unpin back to engine-native state (dh+0x127 |= 0x10, dh+0x11C = 0xFFFF) before RemoveClonedSg
    sehPinClonedDh(rec.drawHandler, false);
    const unsigned fault = sehRemoveClonedSg(base + kRemoveClonedSgRva, rec.drawHandler);
    if (fault) {
        g_cloneState = -1;
        g_cloneWhy = "RemoveClonedSg (0x05238060) faulted (" + hex32(fault) + "); disabled for this session";
        evidenceRecord("materials:removeClonedSg", "faulted", g_cloneWhy);
        r.why = g_cloneWhy;
        return r;
    }
    r.ok = true;
    return r;
}

RestoreOneResult restoreRecord(const OverrideRec& rec) {
    RestoreOneResult r;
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

void restoreForConn(int connId, uint64_t connGen) {
    for (auto it = g_clonedInstances.begin(); it != g_clonedInstances.end();) {
        if (it->second.connId == connId && it->second.connGen == connGen) {
            releaseCloneRecord(it->second);
            it = g_clonedInstances.erase(it);
        } else {
            ++it;
        }
    }
    for (auto it = g_texOverrides.begin(); it != g_texOverrides.end();) {
        if (it->second.connId == connId && it->second.connGen == connGen) {
            restoreTexRecord(it->second);
            unpinSourceModel(it->second.pinnedModelKey);
            it = g_texOverrides.erase(it);
        } else {
            ++it;
        }
    }
    for (auto it = g_overrides.begin(); it != g_overrides.end();) {
        if (it->second.connId == connId && it->second.connGen == connGen) {
            restoreRecord(it->second);
            it = g_overrides.erase(it);
        } else {
            ++it;
        }
    }
}

void tickClones(double) {
    if (g_clonedInstances.empty()) return;
    for (auto it = g_clonedInstances.begin(); it != g_clonedInstances.end();) {
        if (!entityExists(it->second.ent)) {
            eraseChildOverridesForEnt(it->first);
            it = g_clonedInstances.erase(it);
        } else {
            ++it;
        }
    }
}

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
                if (t.width || t.height) tj.set("width", int(t.width)).set("height", int(t.height));
                if (isTexOverridden(s.shaderPtr, uint16_t(t.slot))) tj.set("overridden", true);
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
    if (em.kind == "ped" && em.shaders.size() <= 1) {
        warnings.push_back("peds use MetaPed composite drawables for clothing/head pieces; drawHandler+0x08 holds only the base drawable");
    }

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
                   .set("drawable", hex(em.drawable))
                   .set("shaderGroup", hex(em.shaderGroup))
                   .set("sharedShaderGroup", hex(em.sharedShaderGroup))
                   .set("clonedInstance", em.clonedInstance)
                   .set("shaderCount", int(em.shaders.size()))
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

    // Path 2: Texture swap (grmShader::SetTexture @ 0x04F66840 + UpdateGpuTextureSlot @ 0x04F669B0)
    if (texSpec && texSpec->isObj()) {
        std::string why;
        if (!materialsTextureWriteAvailable(&why)) return envelope("unsupported", kProv, target, {}, {}, {}, why);

        Ent srcEnt{};
        if (!parseReqEnt(*texSpec, "from", srcEnt, err)) return {};
        if (!entityExists(srcEnt)) return envelope("failed", kProv, target, {}, {}, {}, "texture.from entity does not exist");

        EntityMaterials srcEm;
        if (!readEntityMaterials(srcEnt, srcEm, false, true, true)) {
            return envelope("failed", kProv, target, {}, {}, {}, "could not read source entity textures: " + srcEm.error);
        }
        const Json* srcShaderSel = texSpec->get("sourceShader");
        const Json* srcSlotSpec = texSpec->get("sourceSlot") ? texSpec->get("sourceSlot") : texSpec->get("slot");
        const DecodedTex* chosenSrc = nullptr;
        int chosenSrcShaderIdx = -1;
        uint32_t chosenSrcShaderHash = 0;
        for (const auto& s : srcEm.shaders) {
            if (!shaderMatches(s, srcShaderSel)) continue;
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
        if (scopeReq == "instance") {
            if (!preEm.clonedInstance && (!materialsCloneAvailable(&cloneWhy) || !preEm.canCloneInstance)) {
                return envelope("unsupported", kProv, target,
                                Json::object().set("canCloneShaderGroup", preEm.canCloneInstance), {}, {},
                                cloneWhy.empty() ? "entity drawHandler+0x11C != 0xFFFF (cannot clone shaderGroup on this entity)" : cloneWhy);
            }
            useInstance = true;
        } else if (scopeReq == "auto") {
            useInstance = preEm.clonedInstance || (preEm.canCloneInstance && materialsCloneAvailable(&cloneWhy));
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
        if (useInstance) {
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
        };
        std::vector<PlannedTexWrite> writes;
        for (const auto& s : workEm.shaders) {
            if (!shaderMatches(s, shaderSel)) continue;
            const DecodedTex* dt = findTexSlot(s, dstSlotSpec);
            if (!dt) continue;
            writes.push_back(PlannedTexWrite{s.index, s.shaderPtr, s.effectPtr, s.shaderHash, s.shaderName, *dt});
        }
        if (writes.empty()) {
            return envelope("failed", kProv, target, {}, {}, {}, "no matching shader/texture slot after cloning");
        }

        const uint64_t srcPinModel = srcEm.modelKey;
        const EntKey ownerKey = (useInstance && ownedClone) ? EntKey{e.a, e.b} : EntKey{};
        auto applied = std::make_shared<std::vector<PlannedTexWrite>>();
        for (const auto& pw : writes) {
            const TexOverrideKey key{pw.shaderPtr, uint16_t(pw.beforeTex.slot)};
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
                rec.pinnedModelKey = srcPinModel;
                pinSourceModel(srcPinModel);
                rec.ownerEnt = ownerKey;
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
                                                 ? "Cloned this entity's grmShaderGroup via CloneForDh (0x00953A00) and swapped the texture via grmShader::SetTexture (0x04F66840); other instances of the same model stay untouched until restored, entity deletion, disconnect, or shutdown."
                                                 : "Swapped texture on the model's shared grmShader (every instance of this model shows this texture until restored, client disconnect, addon shutdown, or model stream-out).")
                           .set("source", Json::object()
                                              .set("entity", entStr(srcEnt))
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
                                                             ? "CloneForDh (0x00953A00) + grmShader::SetTexture (0x04F66840) + readback 2 frames later"
                                                             : "grmShader::SetTexture (0x04F66840) + readback 2 frames later"),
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
    if (scopeReq == "instance") {
        if (!preEm.clonedInstance && (!materialsCloneAvailable(&cloneWhy) || !preEm.canCloneInstance)) {
            return envelope("unsupported", kProv, target,
                            Json::object().set("canCloneShaderGroup", preEm.canCloneInstance), {}, {},
                            cloneWhy.empty() ? "entity drawHandler+0x11C != 0xFFFF (cannot clone shaderGroup on this entity)" : cloneWhy);
        }
        useInstance = true;
    } else if (scopeReq == "auto") {
        useInstance = preEm.clonedInstance || (preEm.canCloneInstance && materialsCloneAvailable(&cloneWhy));
    }

    bool ownedClone = false;
    EntityMaterials em;
    if (useInstance) {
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
            rec.ownerEnt = ownerKey;
            rec.connId = connId;
            rec.connGen = connGen;
            rec.simulated = simMode();
            g_overrides.emplace(key, std::move(rec));
        } else {
            std::memcpy(g_overrides[key].curBytes, pw.newBytes, 16);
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
                                             ? "Cloned this entity's grmShaderGroup via CloneForDh (0x00953A00) and updated the parameter via grmShader::SetVar (0x04F96890); other instances of the same model stay untouched until restored, entity deletion, disconnect, or shutdown."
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
                                                         ? "CloneForDh (0x00953A00) + grmShader::SetVar (0x04F96890) + cbuf readback 2 frames later"
                                                         : "grmShader::SetVar (0x04F96890) + cbuf readback 2 frames later"),
                        warnings, mismatched ? "one or more parameters read back differently after 2 frames" : "");
    });
}

// ---- Operation: materials.restore -----------------------------------------------------------
Json opMaterialsRestore(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const bool all = req.boolean("all", false);
    std::set<uint64_t> filterShaders;
    std::string target = "all";
    Ent e{};
    bool hasEnt = false;

    if (!all && req.has("entity")) {
        if (!parseReqEnt(req, "entity", e, err)) return {};
        hasEnt = true;
        target = ledgerIdOf(e);
        if (entityExists(e)) {
            EntityMaterials em;
            if (readEntityMaterials(e, em, false, false, true)) {
                for (const auto& s : em.shaders) filterShaders.insert(s.shaderPtr);
            }
            // Also include shared shader pointers in case the entity has shared overrides
            EntityMaterials sem;
            if (readEntityMaterials(e, sem, false, false, false)) {
                for (const auto& s : sem.shaders) filterShaders.insert(s.shaderPtr);
            }
        }
    }

    const Json* paramSpec = req.get("param");
    uint32_t wantParamHash = 0;
    std::string wantParamRaw;
    const bool hasParamFilter = paramSpec && !paramSpec->isNull() && parseHashOrName(*paramSpec, wantParamHash, wantParamRaw);

    int restored = 0, stale = 0, failed = 0;
    Json details = Json::array();

    // 1. Release whole per-instance clones when no single-param filter is requested
    if (!hasParamFilter) {
        std::vector<EntKey> cloneKeys;
        for (const auto& kv : g_clonedInstances) {
            if (!all && hasEnt && !(kv.first == EntKey{e.a, e.b})) continue;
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

    // 2. Restore texture overrides (shared, or single-param on a clone)
    std::vector<TexOverrideKey> tKeys;
    for (const auto& kv : g_texOverrides) {
        if (!all && hasEnt && !filterShaders.empty() && !filterShaders.count(kv.second.shaderPtr)) continue;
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
        if (!all && hasEnt && !filterShaders.empty() && !filterShaders.count(kv.second.shaderPtr)) continue;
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

    // If single-param restore cleared the last override on a cloned entity, release the clone too
    if (hasParamFilter && hasEnt) {
        const EntKey ek{e.a, e.b};
        if (g_clonedInstances.count(ek)) {
            bool anyLeft = false;
            for (const auto& kv : g_overrides) if (kv.second.ownerEnt == ek) { anyLeft = true; break; }
            for (const auto& kv : g_texOverrides) if (kv.second.ownerEnt == ek) { anyLeft = true; break; }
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
        return int(g_clonedInstances.size()) + sharedOv;
    };

    if (!hasEnt || !entityExists(e) || restored == 0) {
        Json val = Json::object()
                       .set("restored", restored)
                       .set("stale", stale)
                       .set("failed", failed)
                       .set("remaining", remainingCount())
                       .set("items", std::move(details));
        const std::string st = failed ? (restored ? "partial" : "failed") : "verified";
        return envelope(st, kProv, target, std::move(val),
                        Json::object().set("method", restored ? "materials restore (RemoveClonedSg / SetVar / SetTexture)" : "nothing to restore"));
    }

    auto detailsPtr = std::make_shared<Json>(std::move(details));
    return settleLater("materials.restore", kProv, target, connId, connGen, 2, [e, target, restored, stale, failed, detailsPtr]() -> Json {
        int sharedOv = 0;
        for (const auto& kv : g_overrides) if (!hasOwnerEnt(kv.second.ownerEnt)) ++sharedOv;
        for (const auto& kv : g_texOverrides) if (!hasOwnerEnt(kv.second.ownerEnt)) ++sharedOv;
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
                     .set("scope", "model_shared")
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
                     .set("scope", "model_shared")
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
         "entity: handle; shader?: index|name|role|hash|array; scope?: auto|instance|shared; param?: name|hash; value?: number|array; color?: [r,g,b,a?]; texture?: { from, slot?, sourceShader?, sourceSlot? }; tint?: int; path?: auto|shared|native",
         "clones grmShaderGroup per-instance via CloneForDh (0x00953A00) when scope is instance/auto, mutates via SetVar (0x04F96890) or SetTexture (0x04F66840), reads back 2 frames later",
         true},
        {"materials.restore", opMaterialsRestore,
         "entity?: handle; param?: name|hash; all?: bool",
         "releases cloned grmShaderGroups (RemoveClonedSg 0x05238060) and restores shared overrides (SetVar / SetTexture), confirming 2 frames later",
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
