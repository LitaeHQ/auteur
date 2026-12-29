// Simulator stand-in for runtime material inspection and modification (addon/src/engine/materials.cpp).
// Mirrors GTA VI's model-keyed drawables, shared grmShaderGroup, engine per-instance cloning (CloneForDh /
// GetClonedSg / RemoveClonedSg), and GPU texture slot swapping (grmShader::SetTexture).
// Decides a model's shader layout strictly from e.kind and e.model == modelKey(...), never from spawn order.
namespace matsim {

struct MatParam {
    uint32_t hash;
    uint32_t semanticHash;
    uint8_t handle;
    uint8_t kind;        // 0 = texture, 3 = constant
    uint8_t varType;     // 0=bool, 1..4=int1..4, 5..8=uint1..4, 9..12=float1..4
    uint8_t cbuf;
    uint16_t offset;
    uint16_t arrayCount;
    float vals[4];
    uint32_t texWidth;
    uint32_t texHeight;
    uint8_t texEmbedded;
    uint64_t texObj;
};

struct MatShader {
    uint64_t shaderPtr;
    uint64_t effectPtr;
    uint32_t shaderHash;
    uint16_t effectIndex;
    uint8_t cbufCount;
    uint8_t texCount;
    uint16_t paramCount;
    uint16_t dataSize;
};

struct MaterialsV2 {
    uint32_t version;  // 2
    int (*supported)(uint32_t build);
    int (*inspect_entity)(uint64_t a, uint64_t b, uint64_t* drawableOut, uint64_t* sgOut,
                          int* clonedOut, int* hasTintOut, int* tintIdxOut, int* hasEcsOverrideOut,
                          MatShader* shadersOut, int maxShaders);
    int (*inspect_shader)(uint64_t shaderPtr, MatParam* paramsOut, int maxParams);
    int (*set_param)(uint64_t shaderPtr, uint8_t handle1Based, const float vals[4], int numFloats);
    int (*set_texture)(uint64_t shaderPtr, uint16_t texSlot, uint64_t texObj, uint32_t w, uint32_t h, uint8_t emb);
    uint64_t (*clone_entity)(uint64_t a, uint64_t b);
    int (*remove_clone)(uint64_t a, uint64_t b);
};

struct SimShaderState {
    MatShader hdr{};
    std::vector<MatParam> params;
};

struct SimModelMat {
    uint64_t drawablePtr = 0;
    uint64_t sgPtr = 0;
    bool hasTint = false;
    std::vector<uint64_t> shaderPtrs;
};

struct SimCloneMat {
    uint64_t sgPtr = 0;
    std::vector<uint64_t> shaderPtrs;
};

std::map<uint64_t, SimModelMat>& modelMats() { static std::map<uint64_t, SimModelMat> m; return m; }
std::map<uint64_t, SimCloneMat>& clonedMats() { static std::map<uint64_t, SimCloneMat> m; return m; }
std::map<uint64_t, SimShaderState>& shaderStates() { static std::map<uint64_t, SimShaderState> s; return s; }
uint64_t& nextPtr() { static uint64_t p = 0x2700010000ull; return p; }
uint64_t& nextTex() { static uint64_t t = 0x2800010000ull; return t; }

uint64_t allocTex() {
    const uint64_t t = nextTex();
    nextTex() += 0x100;
    return t;
}

SimShaderState makeShader(uint32_t shaderHash, uint16_t fxIdx, bool isGlass, bool hasTintTex, uint64_t diffTexObj = 0) {
    SimShaderState st;
    st.hdr.shaderPtr = nextPtr(); nextPtr() += 0x100;
    st.hdr.effectPtr = 0x10A000000ull + uint64_t(fxIdx) * 0x1000ull;
    st.hdr.shaderHash = shaderHash;
    st.hdr.effectIndex = fxIdx;
    st.hdr.cbufCount = 1;
    st.hdr.texCount = hasTintTex ? 3 : 2;
    st.hdr.dataSize = 0x168;

    uint8_t h = 1;
    auto addTex = [&](uint32_t ph, uint8_t slot, uint32_t w, uint32_t ht, bool emb, uint64_t obj) {
        MatParam p{};
        p.hash = ph; p.semanticHash = ph; p.handle = h++; p.kind = 0; p.cbuf = slot;
        p.texWidth = w; p.texHeight = ht; p.texEmbedded = emb ? 1 : 0;
        p.texObj = obj ? obj : allocTex();
        st.params.push_back(p);
    };
    auto addConst = [&](uint32_t ph, uint8_t vt, uint16_t off, float x, float y = 0, float z = 0, float w = 0) {
        MatParam p{};
        p.hash = ph; p.semanticHash = ph; p.handle = h++; p.kind = 3; p.varType = vt; p.cbuf = 0; p.offset = off;
        p.vals[0] = x; p.vals[1] = y; p.vals[2] = z; p.vals[3] = w;
        st.params.push_back(p);
    };

    addTex(0xC8E8C282u, 0, 512, 512, false, diffTexObj);  // DiffuseTex
    addTex(0x1E77BF4Cu, 1, 512, 512, false, 0);           // BumpTex
    if (hasTintTex) addTex(0x2C8D7182u, 2, 256, 8, true, 0);  // TintPaletteTex

    addConst(0xF08653A5u, 12, 0x30, 1.0f, 1.0f, 1.0f, 0.0f);  // tintOverride (float4)
    addConst(0xA98E2243u, 9,  0x14, 1.0f);                    // SpecularColor (float)
    addConst(0xF6712B81u, 9,  0x60, 1.0f);                    // Bumpiness (float)
    addConst(0xB5FE3ACBu, 9,  0x0C, isGlass ? 0.5f : 0.0f);   // fresnel (float)
    if (!isGlass) {
        addConst(0xB1B16AAFu, 11, 0xA0, 1.0f, 1.0f, 1.0f);    // albedo tint (float3)
    }
    st.hdr.paramCount = uint16_t(st.params.size());
    return st;
}

bool isEmissivePropModel(uint64_t model) {
    static const uint64_t kNeonBar = modelKey("prop_am_sign_neon_bar_01a");
    static const uint64_t kTanning = modelKey("prop_am_tanning_booth_01a");
    return model == kNeonBar || model == kTanning;
}

bool isSwatchPropModel(uint64_t model) {
    static const uint64_t kSwatches[] = {
        modelKey("prop_am_cs_stripper_one_piece_01a"),
        modelKey("prop_am_coke_flamingo_01a"),
        modelKey("prop_am_card_clbfut_badge_dypink_01a"),
        modelKey("prop_am_card_eduni_capsule_pink_01a"),
        modelKey("mint_mat_flamingo_01a"),
        modelKey("le_led_diode_02_red"),
        modelKey("le_trafficlight_01a_cap_red"),
        modelKey("prop_am_cs_icecream_scoop_01a"),
        modelKey("prop_am_cs_icecream_scoop_02a"),
        modelKey("le_screen_b_ocean_view_hotel_01"),
        modelKey("ec_giantorange_temp"),
        modelKey("le_led_diode_02_orange"),
        modelKey("le_led_diode_02_yellow"),
        modelKey("le_led_diode_02_green"),
        modelKey("mint_ky35_hse1b_new_wall_green"),
        modelKey("mint_ky35_hse1b_new_wall_blue"),
        modelKey("prop_am_card_joh_blue_purple_01a"),
        modelKey("prop_am_card_clbfut_badge_gold_01a"),
        modelKey("mint_wall_whiteboard_bunker_01a"),
        modelKey("le_sphere_ufo_orrery_black"),
    };
    for (uint64_t k : kSwatches) if (model == k) return true;
    return false;
}

SimModelMat& ensureModel(const Ent& e) {
    auto& mm = modelMats();
    auto it = mm.find(e.model);
    if (it != mm.end()) return it->second;

    SimModelMat m;
    m.drawablePtr = nextPtr(); nextPtr() += 0x1000;
    m.sgPtr = nextPtr(); nextPtr() += 0x100;

    if (e.kind == 2) {
        // Vehicle: body shader + standard_vehicle_glass
        m.hasTint = false;
        auto s0 = makeShader(0x476AC73Au, 147, false, false);
        auto s1 = makeShader(0xFA9CC069u, 116, true, false);   // standard_vehicle_glass
        m.shaderPtrs = {s0.hdr.shaderPtr, s1.hdr.shaderPtr};
        shaderStates()[s0.hdr.shaderPtr] = std::move(s0);
        shaderStates()[s1.hdr.shaderPtr] = std::move(s1);
    } else if (e.kind == 1) {
        // Ped: base drawable shader
        m.hasTint = false;
        auto s0 = makeShader(0xBCF03FC1u, 10, false, false);   // standard
        m.shaderPtrs = {s0.hdr.shaderPtr};
        shaderStates()[s0.hdr.shaderPtr] = std::move(s0);
    } else if (isEmissivePropModel(e.model)) {
        // Neon/emissive prop: standard_emissive_layer + standard
        m.hasTint = true;
        auto s0 = makeShader(0xF119F925u, 220, false, true);   // standard_emissive_layer
        MatParam ec{};
        ec.hash = 0x7AB0FD74u; ec.semanticHash = 0x7AB0FD74u; ec.handle = uint8_t(s0.params.size() + 1);
        ec.kind = 3; ec.varType = 11; ec.cbuf = 0; ec.offset = 0xB0;
        ec.vals[0] = 0.965f; ec.vals[1] = 0.843f; ec.vals[2] = 0.059f;
        s0.params.push_back(ec);
        MatParam em{};
        em.hash = 0x5EEBED48u; em.semanticHash = 0x5EEBED48u; em.handle = uint8_t(s0.params.size() + 1);
        em.kind = 3; em.varType = 9; em.cbuf = 0; em.offset = 0xC0;
        em.vals[0] = 2250.0f;
        s0.params.push_back(em);
        s0.hdr.paramCount = uint16_t(s0.params.size());
        auto s1 = makeShader(0xBCF03FC1u, 10, false, true);    // standard
        m.shaderPtrs = {s0.hdr.shaderPtr, s1.hdr.shaderPtr};
        shaderStates()[s0.hdr.shaderPtr] = std::move(s0);
        shaderStates()[s1.hdr.shaderPtr] = std::move(s1);
    } else if (isSwatchPropModel(e.model)) {
        // Solid-colour swatch prop: single standard shader with deterministic distinct DiffuseTex identity
        m.hasTint = false;
        const uint64_t swatchTex = 0x2900000000ull | ((e.model & 0xFFFFF0ull) << 4);
        auto s0 = makeShader(0xBCF03FC1u, 10, false, false, swatchTex);
        m.shaderPtrs = {s0.hdr.shaderPtr};
        shaderStates()[s0.hdr.shaderPtr] = std::move(s0);
    } else {
        // Object/building piece: standard wall + standard_glass_breakable (mirrors ds_13_bglass02)
        m.hasTint = true;
        auto s0 = makeShader(0xBCF03FC1u, 10, false, true);    // standard
        auto s1 = makeShader(0x6A817597u, 200, true, false);   // standard_glass_breakable
        m.shaderPtrs = {s0.hdr.shaderPtr, s1.hdr.shaderPtr};
        shaderStates()[s0.hdr.shaderPtr] = std::move(s0);
        shaderStates()[s1.hdr.shaderPtr] = std::move(s1);
    }
    return mm.emplace(e.model, std::move(m)).first->second;
}

int supported(uint32_t build) { return (build == 1u || build == 1794606036u) ? 1 : 0; }

int inspectEntity(uint64_t a, uint64_t b, uint64_t* drawableOut, uint64_t* sgOut,
                  int* clonedOut, int* hasTintOut, int* tintIdxOut, int* hasEcsOverrideOut,
                  MatShader* shadersOut, int maxShaders) {
    Ent* e = findPair(a, b);
    if (!e) return -1;
    SimModelMat& m = ensureModel(*e);
    if (drawableOut) *drawableOut = m.drawablePtr;
    if (hasTintOut) *hasTintOut = m.hasTint ? 1 : 0;
    if (tintIdxOut) *tintIdxOut = e->ext.count("tint") ? int(e->ext["tint"]) : 0;
    if (hasEcsOverrideOut) *hasEcsOverrideOut = e->ext.count("hasEcsMatOverride") && e->ext["hasEcsMatOverride"] != 0 ? 1 : 0;

    auto cit = clonedMats().find(e->id);
    const bool isCloned = (cit != clonedMats().end());
    if (clonedOut) *clonedOut = isCloned ? 1 : 0;
    if (sgOut) *sgOut = isCloned ? cit->second.sgPtr : m.sgPtr;
    const auto& ptrs = isCloned ? cit->second.shaderPtrs : m.shaderPtrs;

    int n = 0;
    for (uint64_t sp : ptrs) {
        if (n >= maxShaders) break;
        auto it = shaderStates().find(sp);
        if (it != shaderStates().end()) shadersOut[n++] = it->second.hdr;
    }
    return n;
}

int inspectShader(uint64_t shaderPtr, MatParam* paramsOut, int maxParams) { ::truth::cannot("shaders");
    auto it = shaderStates().find(shaderPtr);
    if (it == shaderStates().end()) return -1;
    const auto& ps = it->second.params;
    const int n = int(ps.size() < size_t(maxParams) ? ps.size() : size_t(maxParams));
    for (int i = 0; i < n; ++i) paramsOut[i] = ps[size_t(i)];
    return n;
}

int setParam(uint64_t shaderPtr, uint8_t handle1Based, const float vals[4], int numFloats) {
    auto it = shaderStates().find(shaderPtr);
    if (it == shaderStates().end()) return 0;
    for (auto& p : it->second.params) {
        if (p.handle == handle1Based && p.kind == 3) {
            const int n = numFloats < 4 ? numFloats : 4;
            for (int i = 0; i < n; ++i) p.vals[i] = vals[i];
            return 1;
        }
    }
    return 0;
}

int setTexture(uint64_t shaderPtr, uint16_t texSlot, uint64_t texObj, uint32_t w, uint32_t h, uint8_t emb) {
    auto it = shaderStates().find(shaderPtr);
    if (it == shaderStates().end()) return 0;
    for (auto& p : it->second.params) {
        if (p.kind == 0 && p.cbuf == uint8_t(texSlot)) {
            p.texObj = texObj;
            p.texWidth = w;
            p.texHeight = h;
            p.texEmbedded = emb;
            return 1;
        }
    }
    return 0;
}

uint64_t cloneEntity(uint64_t a, uint64_t b) {
    Ent* e = findPair(a, b);
    if (!e) return 0;
    SimModelMat& m = ensureModel(*e);
    // Match CloneForDh: release any existing clone before creating a fresh one
    auto old = clonedMats().find(e->id);
    if (old != clonedMats().end()) {
        for (uint64_t sp : old->second.shaderPtrs) shaderStates().erase(sp);
        clonedMats().erase(old);
    }
    SimCloneMat cm;
    cm.sgPtr = nextPtr(); nextPtr() += 0x100;
    for (uint64_t sp : m.shaderPtrs) {
        auto it = shaderStates().find(sp);
        if (it == shaderStates().end()) continue;
        SimShaderState copy = it->second;
        copy.hdr.shaderPtr = nextPtr(); nextPtr() += 0x100;
        cm.shaderPtrs.push_back(copy.hdr.shaderPtr);
        shaderStates()[copy.hdr.shaderPtr] = std::move(copy);
    }
    const uint64_t sg = cm.sgPtr;
    clonedMats()[e->id] = std::move(cm);
    return sg;
}

int removeClone(uint64_t a, uint64_t b) {
    Ent* e = findPair(a, b);
    if (!e) return 0;
    auto it = clonedMats().find(e->id);
    if (it == clonedMats().end()) return 0;
    for (uint64_t sp : it->second.shaderPtrs) shaderStates().erase(sp);
    clonedMats().erase(it);
    return 1;
}

const MaterialsV2 kApi = {2, supported, inspectEntity, inspectShader, setParam, setTexture, cloneEntity, removeClone};

}  // namespace matsim

extern "C" __declspec(dllexport) const matsim::MaterialsV2* auteurSimMaterials() {
    return &matsim::kApi;
}

SIM_NATIVE(_SET_MATERIAL_FILL_LEVEL_FOR_ENTITY) { if (e) e->ext["materialFills"] += 1; }
