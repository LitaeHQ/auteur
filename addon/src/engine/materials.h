// Auteur - Simulator bridge contract for runtime material inspection and modification.
// Implemented optionally by tools/sim/ext/mat.inc and looked up via GetProcAddress(ViceHook.dll, "auteurSimMaterials").
#pragma once
#include <cstdint>

namespace ks {

struct SimMatParam {
    uint32_t hash;
    uint32_t semanticHash;
    uint8_t handle;
    uint8_t kind;        // 0 = texture, 3 = constant
    uint8_t varType;     // 0=bool, 1..4=int1..4, 5..8=uint1..4, 9..12=float1..4
    uint8_t cbuf;        // cbuf index (const) or texture slot (tex)
    uint16_t offset;
    uint16_t arrayCount;
    float vals[4];
    uint32_t texWidth;
    uint32_t texHeight;
    uint8_t texEmbedded;
    uint64_t texObj;     // simulated grcTexture* identity for texture swap readback
};

struct SimMatShader {
    uint64_t shaderPtr;
    uint64_t effectPtr;
    uint32_t shaderHash;
    uint16_t effectIndex;
    uint8_t cbufCount;
    uint8_t texCount;
    uint16_t paramCount;
    uint16_t dataSize;
};

struct SimMaterialsV2 {
    uint32_t version;  // 2
    int (*supported)(uint32_t build);
    int (*inspect_entity)(uint64_t a, uint64_t b, uint64_t* drawableOut, uint64_t* sgOut,
                          int* clonedOut, int* hasTintOut, int* tintIdxOut, int* hasEcsOverrideOut,
                          SimMatShader* shadersOut, int maxShaders);
    int (*inspect_shader)(uint64_t shaderPtr, SimMatParam* paramsOut, int maxParams);
    int (*set_param)(uint64_t shaderPtr, uint8_t handle1Based, const float vals[4], int numFloats);
    int (*set_texture)(uint64_t shaderPtr, uint16_t texSlot, uint64_t texObj, uint32_t w, uint32_t h, uint8_t emb);
    uint64_t (*clone_entity)(uint64_t a, uint64_t b);
    int (*remove_clone)(uint64_t a, uint64_t b);
};

}  // namespace ks
