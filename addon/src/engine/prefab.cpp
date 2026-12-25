// Auteur - Building things out of parts: the controls of one entity (scale, transparency, visibility, collision,
// tint, light colour, shader vectors), its bones, and assemblies: a root and a tree of parts, spawned, attached and
// read back as one thing that can be changed, cloned and deleted together.
//
// What is known about each native, from the native database, the knowledge base and the game's decompiled scripts:
//   _SET_OBJECT_SCALE (0xCC3E4B57B7CE42AB, unnamed in ViceHook's database): (object, float). The executable stores the
//     float in the object component and rebuilds the physics bound. Live: the drawing AND the collision scale together
//     (a probe from above meets a 0.9 m crate's top at 0.45 m after 0.5, at 1.71 m after 1.9), and the scale survives
//     an attachment. Neither has an upper limit near 2 (drawn and hit by rays at 2, 3 and 5, a crate and a chair at 10 and 20); what stays the unscaled model's
//     is the box the game leaves a prop out of the picture by, and how far off it is drawn: see scale.cpp, which makes
//     both follow. No getter: the readback is that probe from above, compared with the model's height times the scale.
//   SET_ENTITY_ALPHA (entity, 0..255, bool): the scripts pass false as the last argument. GET_ENTITY_ALPHA reads it.
//   SET_ENTITY_COLLISION (entity, on, keepPhysics, bool): the scripts pass (on, 0, 0). GET_ENTITY_COLLISION_DISABLED.
//   SET_OBJECT_TINT_INDEX / GET_OBJECT_TINT_INDEX: the getter echoes any index 0..7 on every prop tried, so it confirms
//     only that the index was stored. Live: a palette is the model's own. td_resi_wall_windows_* walls change colour
//     (0-1 cream, 2-3 and 6-7 greens, 4-5 brick red); the glass panes am_ext_glass_bk_04_e and ds_13_bglass02, a neon
//     sign and a flag cone looked the same at every index. No pink in any palette seen.
//   _SET_LIGHTS_COLOR_FOR_ENTITY (entity, r, g, b): whole numbers 0..255, clamped by the native. Only the model's light
//     emitters change (a lamp, a warning light; facts' lightSources), not its surfaces, and it shows at night. Read back
//     from the record of each light. See sendLights.
//   _SET_MATERIAL_VECTOR_FOR_ENTITY (entity, slot, variable, vector3): sets a shader variable of a drawable's shader
//     group. Its only caller (clublaunchparty) passes slot 0 and a variable it derives from a hash through a script
//     helper that only stores the hash, so a variable is a plain hash; the values it sets are angles, not colours.
//     Live: matDiffuseColor, dirtColor and emissiveMultiplier on slots 0..5 changed nothing visible on a neon sign, a
//     lamp, a cone or a wall, by day or night. Kept for experiments; read back from the entity's
//     list of shader variables, which most things a script makes do not have (engine/settings.cpp).
//   GET_ENTITY_BONE_INDEX_BY_NAME (entity, joaat(name)) and GET_WORLD_POSITION_OF_ENTITY_BONE (entity, index): the
//     scripts pass Hash("chassis") and similar. No native lists an entity's bones, so entity.bones probes names.
//   GET_MODEL_DIMENSIONS (model, out min, out max): the model's box relative to its origin, metres.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/settings.h"
#include "engine/attach.h"
#include "engine/perception.h"
#include "engine/scale.h"

#include <algorithm>
#include <cmath>
#include <functional>
#include <map>
#include <memory>
#include <set>

namespace ks {
namespace {

namespace pn {
constexpr uint64_t kSetObjectScale = 0xCC3E4B57B7CE42ABull;             // _0xCC3E4B57B7CE42AB
constexpr uint64_t kSetEntityAlpha = 0xE2618458F20896D4ull;             // SET_ENTITY_ALPHA
constexpr uint64_t kGetEntityAlpha = 0xB050D415E44AFE9Dull;             // GET_ENTITY_ALPHA
constexpr uint64_t kResetEntityAlpha = 0xB88626548BB4610Bull;           // RESET_ENTITY_ALPHA
constexpr uint64_t kGetEntityCollisionDisabled = 0xF0BA562555D0522Cull; // GET_ENTITY_COLLISION_DISABLED
constexpr uint64_t kSetObjectTintIndex = 0xACDB2FCC68E25FFAull;         // SET_OBJECT_TINT_INDEX
constexpr uint64_t kGetObjectTintIndex = 0x04745BDC452B1AF1ull;         // GET_OBJECT_TINT_INDEX
constexpr uint64_t kSetLightsColorForEntity = 0x9DD690B6913D5986ull;    // _SET_LIGHTS_COLOR_FOR_ENTITY
constexpr uint64_t kIsEntityFrozen = 0xA848BFF0F7C2B682ull;             // _IS_ENTITY_FROZEN
constexpr uint64_t kSetMaterialVectorForEntity = 0x81DAE8386FD92B07ull; // _0x81DAE8386FD92B07
constexpr uint64_t kGetWorldPositionOfEntityBone = 0xCB97E35A7D305AF1ull;  // GET_WORLD_POSITION_OF_ENTITY_BONE
constexpr uint64_t kGetEntityRotation = 0x3CD34B701F635079ull;          // GET_ENTITY_ROTATION
constexpr uint64_t kIsEntityAttachedToEntity = 0x6B68FAC1EAB5C3ADull;   // IS_ENTITY_ATTACHED_TO_ENTITY
}  // namespace pn

constexpr const char* kProv = "engine.prefab";
constexpr float kDegToRad = 0.017453292519943295f;
constexpr size_t kMostParts = 64;
constexpr int kDeepest = 8;
constexpr int kReadFrames = 8;  // frames a readback may wait for the game to show a change
constexpr const char* kAnchorModel = "prop_am_beer_barracho_cap_01a";  // a bottle cap, hidden: the root of a free assembly. A prop without physics (a wall box, a poster) takes no children

Json v3(Vec3 v) {
    auto rd = [](float f) { return std::round(double(f) * 1000.0) / 1000.0; };
    return Json::array().push(rd(v.x)).push(rd(v.y)).push(rd(v.z));
}

// ---- reading and applying the controls of one entity ----------------------------------------
struct Material {
    int slot = 0;
    uint32_t variable = 0;
    std::string variableName;
    Vec3 value{};
};

struct Settings {
    bool hasScale = false; float scale = 1.0f;
    bool hasAlpha = false; int alpha = 255;
    bool resetAlpha = false;
    bool hasVisible = false; bool visible = true;
    bool hasCollision = false; bool collision = true;
    bool hasTint = false; int tint = 0;
    bool hasLights = false; int lights[3] = {0, 0, 0};
    bool hasFrozen = false; bool frozen = false;
    std::vector<Material> materials;
    bool any() const { return hasScale || hasAlpha || resetAlpha || hasVisible || hasCollision || hasTint || hasLights || hasFrozen || !materials.empty(); }
};

bool isBool(const Json* j) { return j && j->t == Json::Bool; }

bool parseSettings(const Json& j, const std::string& where, Settings& s, std::string& err) {
    auto bad = [&](const std::string& m) { err = where + ": " + m; return false; };
    if (const Json* v = j.get("scale")) {
        if (!v->isNum() || !(v->n > 0)) return bad("scale is a number above 0 (1 = the model's own size)");
        if (v->n > 20.0) return bad("scale " + std::to_string(v->n) + " is refused: tried up to 20 (1 = the model's own size). Take a larger model");
        s.hasScale = true; s.scale = float(v->n);
    }
    if (const Json* v = j.get("alpha")) {
        if (!v->isNum() || v->n < 0 || v->n > 255) return bad("alpha is 0 (invisible) to 255 (opaque)");
        s.hasAlpha = true; s.alpha = int(std::lround(v->n));
    }
    if (const Json* v = j.get("resetAlpha")) { if (!isBool(v)) return bad("resetAlpha is true or false"); s.resetAlpha = v->b; }
    if (s.hasAlpha && s.resetAlpha) return bad("give alpha or resetAlpha, not both");
    if (const Json* v = j.get("visible")) { if (!isBool(v)) return bad("visible is true or false"); s.hasVisible = true; s.visible = v->b; }
    if (const Json* v = j.get("collision")) {
        // In a part, "collision" names the setting; the attach flag of the same name is "attachCollision".
        if (!isBool(v)) return bad("collision is true or false");
        s.hasCollision = true; s.collision = v->b;
    }
    if (const Json* v = j.get("frozen")) { if (!isBool(v)) return bad("frozen is true or false"); s.hasFrozen = true; s.frozen = v->b; }
    if (const Json* v = j.get("tint")) {
        if (!v->isNum() || v->n < 0 || v->n > 255) return bad("tint is a tint index, 0 or more (the game's scripts use 0..7)");
        s.hasTint = true; s.tint = int(v->n);
    }
    if (const Json* v = j.get("lights")) {
        if (!v->isArr() || v->a.size() != 3) return bad("lights is a colour [r, g, b], each 0..255");
        for (int i = 0; i < 3; ++i) {
            if (!v->a[i].isNum() || v->a[i].n < 0 || v->a[i].n > 255) return bad("lights is a colour [r, g, b], each 0..255");
            s.lights[i] = int(v->a[i].n);
        }
        s.hasLights = true;
    }
    if (const Json* v = j.get("material")) {
        if (!v->isArr()) return bad("material is a list of { slot, variable, value: [x, y, z] }");
        for (const Json& m : v->a) {
            Material mat;
            mat.slot = int(m.num("slot", m.num("index", 0)));
            const Json* var = m.get("variable");
            if (var && var->isStr() && !var->s.empty()) {
                uint64_t h = 0;
                if (var->s.size() > 2 && var->s[0] == '0' && (var->s[1] == 'x' || var->s[1] == 'X') && parseCell(var->s, h)) mat.variable = uint32_t(h);
                else { mat.variable = joaat(var->s.c_str()); mat.variableName = var->s; }
            } else if (var && var->isNum()) {
                mat.variable = uint32_t(int64_t(var->n));
            } else {
                return bad("each material entry needs \"variable\": a shader variable name or its hash");
            }
            const Json* val = m.get("value");
            if (!val || !val->isArr() || val->a.size() != 3) return bad("each material entry needs \"value\": [x, y, z]");
            if (!val->a[0].isNum() || !val->a[1].isNum() || !val->a[2].isNum()) return bad("a material value is three numbers [x, y, z]");
            mat.value = Vec3{float(val->a[0].n), float(val->a[1].n), float(val->a[2].n)};
            s.materials.push_back(mat);
        }
    }
    return true;
}

// Whole numbers 0..255, as the database says: the native clamps them to that and packs them into the record of each of
// the entity's lights (engine/settings.cpp reads them there). Until December 24 floats were sent, whose bits are huge
// whole numbers: every channel above 0 became 255, so pink came out white and only pure colours looked right.
// A colour sent on the frame a lamp is created, or before its light switched on at dusk, did not show; so a build sends it
// again two frames in, and the tick sends every assembly lamp's colour again (prefabTick).
void sendLights(Ent e, const Settings& s) {
    if (!s.hasLights || !hasNative(pn::kSetLightsColorForEntity)) return;
    uint64_t a[5] = {e.a, e.b, uint64_t(uint32_t(s.lights[0])), uint64_t(uint32_t(s.lights[1])), uint64_t(uint32_t(s.lights[2]))};
    callVoid(pn::kSetLightsColorForEntity, a, 5);
}

void applySettings(Ent e, const Settings& s) {
    if (s.hasScale && hasNative(pn::kSetObjectScale)) {
        uint64_t a[3] = {e.a, e.b, fCell(s.scale)};
        callVoid(pn::kSetObjectScale, a, 3);
        scaleFollowed(e, s.scale);  // its box and draw distance stay the unscaled model's otherwise
    }
    if (s.hasAlpha) {
        uint64_t a[4] = {e.a, e.b, uint64_t(s.alpha), 0};
        callVoid(pn::kSetEntityAlpha, a, 4);
    }
    if (s.resetAlpha) {
        uint64_t a[2] = {e.a, e.b};
        callVoid(pn::kResetEntityAlpha, a, 2);
    }
    if (s.hasVisible) {
        uint64_t a[3] = {e.a, e.b, s.visible ? 1ull : 0ull};
        callVoid(b1794606036::nat::kSetEntityVisible, a, 3);
    }
    if (s.hasCollision) {
        uint64_t a[5] = {e.a, e.b, s.collision ? 1ull : 0ull, 0, 0};
        callVoid(b1794606036::nat::kSetEntityCollision, a, 5);
    }
    if (s.hasFrozen) {
        uint64_t a[3] = {e.a, e.b, s.frozen ? 1ull : 0ull};
        callVoid(b1794606036::nat::kFreezeEntityPosition, a, 3);
    }
    if (s.hasTint) {
        uint64_t a[3] = {e.a, e.b, uint64_t(s.tint)};
        callVoid(pn::kSetObjectTintIndex, a, 3);
    }
    if (s.hasLights && hasNative(pn::kSetLightsColorForEntity)) {
        sendLights(e, s);
    }
    for (const Material& m : s.materials) {
        if (!hasNative(pn::kSetMaterialVectorForEntity)) break;
        uint64_t c0 = 0, c1 = 0;
        packVec3(m.value, c0, c1);
        uint64_t a[6] = {e.a, e.b, uint64_t(int64_t(m.slot)), uint64_t(m.variable), c0, c1};
        callVoid(pn::kSetMaterialVectorForEntity, a, 6);
    }
}

bool modelBox(Ent e, Vec3& lo, Vec3& hi);

// An object's scale, measured: a line probe straight down onto it meets its collision top, and the collision scales
// with the drawing (see the top of this file), so (top - origin) / the model's own top = the scale. Only for an
// upright object (pitch and roll under 5 degrees) whose collision is on and whose model top is at least 0.2 m up.
// false + why when it cannot be measured.
bool measureScale(Ent e, float asked, double& measured, std::string& why) {
    Vec3 lo{}, hi{};
    if (!modelBox(e, lo, hi)) { why = "the model's box could not be read"; return false; }
    if (hi.z < 0.2f) { why = "the model's top is less than 0.2 m above its origin (a hanging or flat model), too close to measure"; return false; }
    uint64_t a3[3] = {e.a, e.b, 0}, r3[3] = {e.a, e.b, 2}, a2[2] = {e.a, e.b};
    Vec3 pos{}, rot{};
    if (!callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &pos)) { why = "its position could not be read"; return false; }
    if (callVec3(pn::kGetEntityRotation, r3, 3, &rot) && (std::fabs(rot.x) > 5 || std::fabs(rot.y) > 5)) {
        why = "it is tilted; the probe from above only measures an upright object"; return false;
    }
    bool colOff = false;
    if (hasNative(pn::kGetEntityCollisionDisabled) && callBool(pn::kGetEntityCollisionDisabled, a2, 2, &colOff) && colOff) {
        why = "its collision is off, and the probe meets collision"; return false;
    }
    // Straight down through the middle of its box (the origin of a wall or a sign is often at one end of it).
    Vec3 mid = pos;
    {
        const Vec3 c{(lo.x + hi.x) * 0.5f * asked, (lo.y + hi.y) * 0.5f * asked, 0};
        uint64_t c0 = 0, c1 = 0;
        packVec3(c, c0, c1);
        uint64_t oa[4] = {e.a, e.b, c0, c1};
        if (!callVec3(b1794606036::nat::kGetOffsetFromEntityInWorldCoords, oa, 4, &mid)) mid = pos;
    }
    // The middle of its box first, then its origin (a flag cone's middle is cloth without collision, its pole has some).
    std::string firstWhy;
    for (const Vec3 at : {mid, pos}) {
        float top = pos.z + hi.z * std::max(asked, 1.0f) * 1.5f + 2.0f;
        const float bottom = pos.z + lo.z * asked - 0.5f;
        std::string w;
        // Other parts may lie above it (a part on its top): the probe starts again just under each one, four times at most.
        for (int tries = 0; tries < 5 && top > bottom; ++tries) {
            RayHit h;
            std::string rwhy;
            // Map and object layers: a wall panel's collision answers on the map layer (live: td_resi_wall_windows_a_3).
            if (!raycast(Vec3{at.x, at.y, top}, Vec3{at.x, at.y, bottom}, kProbeMap | kProbeObjects, Ent{}, h, &rwhy)) { why = "the probe did not answer: " + rwhy; return false; }
            if (!h.hit || !h.entity.valid()) {
                w = "the probe from above met no collision of its own (a map piece spawned as an object has none: live, lo_int1_01_shed)";
                break;
            }
            if (h.entity.a == e.a && h.entity.b == e.b) {
                measured = (h.pos.z - pos.z) / hi.z;
                return true;
            }
            top = h.pos.z - 0.05f;
            w = "other entities lie above it; the probe did not reach it";
        }
        if (firstWhy.empty()) firstWhy = w;
    }
    why = firstWhy.empty() ? "the probe from above did not reach it" : firstWhy;
    return false;
}

struct Tally {
    int confirmed = 0;    // read back as asked
    int mismatched = 0;   // read back otherwise
    int unconfirmable = 0;  // sent; the game has no getter for it
    std::vector<std::string> notes;
};

// What the game says now about every setting that was asked for.
Json readSettings(Ent e, const Settings& s, Tally& t, const std::string& who) {
    Json out = Json::object();
    uint64_t a2[2] = {e.a, e.b};
    auto result = [&](const char* name, Json asked, Json read, int ok) {  // ok: 1 yes, 0 no, -1 can't be read
        Json r = Json::object().set("asked", std::move(asked));
        if (!read.isNull()) r.set("read", std::move(read));
        if (ok < 0) { r.set("confirmed", Json()); ++t.unconfirmable; }
        else { r.set("confirmed", ok == 1); ok == 1 ? ++t.confirmed : ++t.mismatched; if (ok == 0) t.notes.push_back(who + ": " + name + " did not take"); }
        out.set(name, std::move(r));
    };
    if (s.hasScale) {
        double measured = 0;
        std::string why;
        if (!hasNative(pn::kSetObjectScale)) {
            out.set("scale", Json::object().set("asked", double(s.scale)).set("confirmed", Json()).set("note", "not sent: _SET_OBJECT_SCALE is not in this build"));
            ++t.unconfirmable;
        } else if (measureScale(e, s.scale, measured, why) && std::fabs(measured - s.scale) <= 0.05 * s.scale + 0.02) {
            result("scale", Json(double(s.scale)), Json(std::round(measured * 1000) / 1000), 1);
        } else if (float drawn = 0, solid = 0; scaleRead(e, drawn, solid)) {
            // The middle of a chair or a bowl lies lower than its box: the probe says nothing there. The factors do.
            const bool ok = std::fabs(drawn - s.scale) < 1e-3f * s.scale && (solid == 0 || std::fabs(solid - s.scale) < 1e-3f * s.scale);
            result("scale", Json(double(s.scale)), Json(std::round(double(drawn) * 1000) / 1000), ok ? 1 : 0);
        } else {
            out.set("scale", Json::object().set("asked", double(s.scale)).set("confirmed", Json())
                                 .set("note", "sent with _SET_OBJECT_SCALE; no getter, and it could not be measured: " + why));
            ++t.unconfirmable;
        }
    }
    if (s.hasAlpha || s.resetAlpha) {
        int64_t alpha = -1;
        const bool got = callInt(pn::kGetEntityAlpha, a2, 2, &alpha);
        const int want = s.resetAlpha ? 255 : s.alpha;
        result(s.resetAlpha ? "resetAlpha" : "alpha", Json(want), got ? Json(double(alpha)) : Json(), got ? (std::abs(int(alpha) - want) <= 1 ? 1 : 0) : -1);
    }
    if (s.hasVisible) {
        bool vis = false;
        const bool got = callBool(b1794606036::nat::kIsEntityVisible, a2, 2, &vis);
        result("visible", Json(s.visible), got ? Json(vis) : Json(), got ? (vis == s.visible ? 1 : 0) : -1);
    }
    if (s.hasCollision) {
        bool disabled = false;
        const bool got = hasNative(pn::kGetEntityCollisionDisabled) && callBool(pn::kGetEntityCollisionDisabled, a2, 2, &disabled);
        result("collision", Json(s.collision), got ? Json(!disabled) : Json(), got ? ((!disabled) == s.collision ? 1 : 0) : -1);
    }
    if (s.hasFrozen) {
        bool frozen = false;
        const bool got = hasNative(pn::kIsEntityFrozen) && callBool(pn::kIsEntityFrozen, a2, 2, &frozen);
        result("frozen", Json(s.frozen), got ? Json(frozen) : Json(), got ? (frozen == s.frozen ? 1 : 0) : -1);
    }
    if (s.hasTint) {
        int64_t tint = -1;
        const bool got = callInt(pn::kGetObjectTintIndex, a2, 2, &tint);
        result("tint", Json(s.tint), got ? Json(double(tint)) : Json(), got ? (tint == s.tint ? 1 : 0) : -1);
    }
    if (s.hasLights) {
        const Json asked = Json::array().push(s.lights[0]).push(s.lights[1]).push(s.lights[2]);
        const uint32_t want = uint32_t(std::clamp(s.lights[0], 0, 255)) | uint32_t(std::clamp(s.lights[1], 0, 255)) << 8 | uint32_t(std::clamp(s.lights[2], 0, 255)) << 16;
        std::vector<uint32_t> lamps;
        if (readLightColours(e, lamps) && !lamps.empty()) {
            Json seen = Json::array();
            bool all = true;
            for (uint32_t v : lamps) {
                seen.push(Json::array().push(int(v & 0xFF)).push(int(v >> 8 & 0xFF)).push(int(v >> 16 & 0xFF)));
                all = all && (v & 0xFFFFFF) == want;
            }
            result("lights", asked, std::move(seen), all ? 1 : 0);
        } else {
            out.set("lights", Json::object().set("asked", asked).set("confirmed", Json()).set("note", "no light of this entity could be read: its model may have no lamp (facts' lightSources), or it is not lit yet"));
            ++t.unconfirmable;
        }
    }
    if (!s.materials.empty()) {
        Json list = Json::array();
        std::vector<uint32_t> none;
        const bool live = readLightColours(e, none);  // whether this build's records can be read at all
        bool all = true;
        for (const Material& m : s.materials) {
            Json one = Json::object().set("slot", m.slot).set("variable", hex32(m.variable)).set("value", v3(m.value));
            if (!m.variableName.empty()) one.set("variableName", m.variableName);
            Vec3 now{};
            const bool found = readShaderVector(e, m.slot, m.variable, now);
            if (found) one.set("read", v3(now));
            all = all && found && std::fabs(now.x - m.value.x) < 1e-4f && std::fabs(now.y - m.value.y) < 1e-4f && std::fabs(now.z - m.value.z) < 1e-4f;
            list.push(std::move(one));
        }
        out.set("material", Json::object().set("asked", std::move(list)).set("confirmed", live ? Json(all) : Json())
                                .set("note", !live ? "sent with _SET_MATERIAL_VECTOR_FOR_ENTITY; it cannot be read back here" :
                                             all ? "it stands in the entity's list of shader variables; whether its shader uses it is only to be seen" :
                                                   "it is not in the entity's list of shader variables: most things a script makes have no such list, and then the game drops it"));
        if (!live) ++t.unconfirmable; else if (all) ++t.confirmed; else { ++t.mismatched; t.notes.push_back(who + ": material did not take"); }
    }
    return out;
}

// What did not take, in words, for an answer's reason.
std::string joinNotes(const Tally& t, const char* otherwise) {
    if (t.notes.empty()) return otherwise;
    std::string out;
    for (const std::string& n : t.notes) out += (out.empty() ? "" : "; ") + n;
    return out + " (a frame or more after it was asked; a prop's tint needs a model with a tint palette, a vehicle or ped has none)";
}

std::string stateOf(const Tally& t) {
    if (t.mismatched == 0 && t.unconfirmable == 0) return "verified";
    if (t.confirmed == 0 && t.mismatched == 0) return "dispatched";
    if (t.confirmed == 0 && t.unconfirmable == 0) return "failed";
    return "partial";
}

// Runs `read` on a later frame (never the one the request came in on) and answers with what it returns. read(last)
// may return null to look again on the next frame, until `last`.
Json answerLater(const char* op, const std::string& target, const Json& req, int connId, uint64_t connGen,
                 std::function<Json(bool last)> read) {
    auto frames = std::make_shared<int>(0);
    AsyncOp aop;
    aop.op = op;
    aop.provider = kProv;
    aop.target = target;
    aop.connId = connId;
    aop.connGen = connGen;
    aop.step = [frames, read](AsyncOp& self, double) -> bool {
        if (++*frames < 2) return false;
        Json r = read(*frames >= kReadFrames);
        if (r.isNull()) return false;
        return finishOperation(self, std::move(r));
    };
    const std::string id = operationStart(std::move(aop));
    if (req.boolean("async", false)) return envelope("dispatched", kProv, target, Json::object().set("operationId", id));
    return Json::object().set("_asyncOpId", id);
}

// ---- entity.appearance ----------------------------------------------------------------------
Json opEntityAppearance(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    auto s = std::make_shared<Settings>();
    if (!parseSettings(req, "entity.appearance", *s, err)) return {};
    if (!s->any()) { err = "entity.appearance: nothing to change. Fields: scale, alpha, resetAlpha, visible, collision, frozen, tint, lights, material"; return {}; }
    if (!entityExists(e)) return envelope("failed", kProv, ledgerIdOf(e), {}, {}, {}, "the entity does not exist");
    if (s->hasScale && s->scale != 1.0f && entityKind(e) != "object") { err = "entity.appearance: scale works on objects only, and this is a " + entityKind(e) + ": the game keeps its size"; return {}; }
    applySettings(e, *s);
    const std::string target = ledgerIdOf(e);
    return answerLater("entity.appearance", target, req, connId, connGen, [e, s, target](bool last) -> Json {
        if (!entityExists(e)) return envelope("failed", kProv, target, {}, {}, {}, "the entity stopped existing before the readback");
        Tally t;
        Json settings = readSettings(e, *s, t, target);
        if (t.mismatched && !last) return Json();  // the game may show it a frame later
        const std::string st = stateOf(t);
        return envelope(st, kProv, target, Json::object().set("entity", entStr(e)).set("kind", entityKind(e)).set("settings", std::move(settings)),
                        Json::object().set("method", "each setting read back with its getter a frame or more later; confirmed: null means the game has no getter for it"),
                        t.notes, st == "verified" ? "" : st == "dispatched" ? "sent; none of these settings can be read back" : joinNotes(t, "some settings have no getter: see settings"));
    });
}

// ---- entity.bones ---------------------------------------------------------------------------
// Bone names the game's own scripts look up (GET_ENTITY_BONE_INDEX_BY_NAME(..., Hash("chassis"))), plus the usual
// RAGE names for the same parts. A probe, not a listing: this build has no native that lists an entity's bones.
const char* const kVehicleBones[] = {"chassis", "chassis_dummy", "bodyshell", "engine", "engine_cowl", "exhaust", "exhaust_2", "bonnet", "boot",
                                     "windscreen", "windscreen_r", "windscreen_lf", "windscreen_rf", "window_rr", "door_dside_f", "door_pside_f",
                                     "door_dside_r", "door_pside_r", "wheel_lf", "wheel_rf", "wheel_lr", "wheel_rr", "seat_dside_f", "seat_pside_f",
                                     "steeringwheel", "headlight_l", "headlight_r", "taillight_l", "taillight_r", "bumper_f", "bumper_r", "roof",
                                     "neon_r", "aileron_r", "gear_rr", "fuel_cap", "grill"};
const char* const kPedBones[] = {"skel_root", "skel_pelvis", "skel_spine0", "skel_spine3", "skel_neck_1", "skel_head", "skel_l_clavicle",
                                 "skel_r_clavicle", "skel_l_hand", "skel_r_hand", "ph_l_hand", "ph_r_hand", "skel_l_foot", "skel_r_foot",
                                 "skel_l_finger13", "skel_tail0"};
const char* const kObjectBones[] = {"root", "body", "lid", "door", "handle", "screen", "chain", "bulb", "lever", "knob_01", "knob_02", "padlock",
                                    "safe_door", "electricbox"};

Json opEntityBones(const Json& req, int, uint64_t, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) return envelope("failed", kProv, ledgerIdOf(e), {}, {}, {}, "the entity does not exist");
    const std::string kind = entityKind(e);
    std::vector<std::string> names;
    bool probe = false;
    if (const Json* n = req.get("names")) {
        if (!n->isArr()) { err = "entity.bones: names is a list of bone names"; return {}; }
        for (const Json& x : n->a) if (x.isStr() && !x.s.empty()) names.push_back(x.s);
    } else if (req.has("name")) {
        names.push_back(req.str("name"));
    } else {
        probe = true;
        if (kind == "vehicle") names.assign(std::begin(kVehicleBones), std::end(kVehicleBones));
        else if (kind == "ped") names.assign(std::begin(kPedBones), std::end(kPedBones));
        else names.assign(std::begin(kObjectBones), std::end(kObjectBones));
        // Names the knowledge base has for this model (from the game's files), sent by the language as "also".
        if (const Json* also = req.get("also"); also && also->isArr())
            for (const Json& x : also->a)
                if (x.isStr() && !x.s.empty() && x.s.size() < 64 && std::find(names.begin(), names.end(), x.s) == names.end()) names.push_back(x.s);
    }
    if (names.empty()) { err = "entity.bones: no names to try (names: [\"chassis\", ...])"; return {}; }
    auto bonePos = [&](int idx, Vec3& out) {
        uint64_t a[3] = {e.a, e.b, uint64_t(int64_t(idx))};
        return hasNative(pn::kGetWorldPositionOfEntityBone) && callVec3(pn::kGetWorldPositionOfEntityBone, a, 3, &out);
    };
    Json found = Json::array(), missing = Json::array();
    for (const std::string& name : names) {
        const int idx = boneIndexByName(e, name);
        if (idx < 0) { missing.push(name); continue; }
        Json b = Json::object().set("name", name).set("index", idx);
        Vec3 p{};
        if (bonePos(idx, p)) b.set("pos", v3(p));
        found.push(std::move(b));
    }
    Json value = Json::object().set("entity", entStr(e)).set("kind", kind).set("bones", std::move(found)).set("missing", std::move(missing));
    if (req.has("index")) {
        const int idx = int(req.num("index", 0));
        Vec3 p{};
        Json one = Json::object().set("index", idx);
        if (bonePos(idx, p)) one.set("pos", v3(p));
        value.set("byIndex", std::move(one));
    }
    std::vector<std::string> warn;
    if (probe) warn.push_back("a probe of " + std::to_string(names.size()) + " names the game's scripts use for a " + kind +
                              " (and the model's own names from the knowledge base, when it has them): this build has no native that lists an entity's bones, so others may exist. entity.bones([\"name\", ...]) tries your own");
    return envelope("verified", kProv, ledgerIdOf(e), std::move(value),
                    Json::object().set("method", "GET_ENTITY_BONE_INDEX_BY_NAME(entity, joaat(name)) and GET_WORLD_POSITION_OF_ENTITY_BONE"), warn);
}

// ---- model boxes -----------------------------------------------------------------------------
// GTA VI's model keys are 64-bit (0x4FEB6B18FD68F29B): callInt keeps 32 bits, so the key is taken from the raw cell.
uint64_t entityModelKey(Ent e) {
    uint64_t a2[2] = {e.a, e.b};
    uint64_t r[16] = {};
    if (rawCall(b1794606036::nat::kGetEntityModel, a2, 2, r) != 0) return 0;
    return r[0];
}

bool modelBox(Ent e, Vec3& lo, Vec3& hi) {
    const uint64_t model = entityModelKey(e);
    if (!model) return false;
    alignas(16) float bufLo[8] = {0}, bufHi[8] = {0};
    uint64_t a[3] = {uint64_t(model), reinterpret_cast<uint64_t>(bufLo), reinterpret_cast<uint64_t>(bufHi)};
    if (!callVoid(b1794606036::nat::kGetModelDimensions, a, 3)) return false;
    lo = Vec3{bufLo[0], bufLo[1], bufLo[2]};
    hi = Vec3{bufHi[0], bufHi[1], bufHi[2]};
    return (hi.x - lo.x) > 0.0f || (hi.y - lo.y) > 0.0f || (hi.z - lo.z) > 0.0f;
}

// ---- assemblies ------------------------------------------------------------------------------
struct Part {
    // asked for
    std::string name;
    std::string kind = "object";  // object, vehicle, ped, anchor; "entity" for an existing root
    std::string model;
    uint64_t key = 0;
    int parent = -1;
    int depth = 0;
    AttachSpec place;
    std::string against;  // top, bottom, front, back, left, right: against that face of the parent's box
    float gap = 0;
    Settings settings;
    bool inside = false;  // a vehicle root: put the player in the driver's seat
    // what came of it
    Ent ent{};
    bool owned = true;
    bool made = false;
    bool attachOk = false;
    Vec3 offsetUsed{};
    std::string layoutNote;
    std::string attachWhy;  // why it does not hang as asked, when that is known before the readback
    std::string error;
};

struct Assembly {
    std::string id, name;
    std::vector<Part> parts;  // parts[0] is the root; a part's parent always comes before it
    Json request;             // what built it, for clone
    bool building = true;
    double createdMs = 0;
    Vec3 at{};
    float headingDeg = 0;
    bool placed = false;  // "at" was given (otherwise in front of the player)
    std::string client;     // the label of the client that asked for it: its parts are recorded as that client's
    bool restored = false;  // rebuilt from the ledger's tags after a reload of the plugins (no request: no clone)
};

std::map<std::string, std::shared_ptr<Assembly>> g_assemblies;
std::vector<Json> g_dissolved;  // assemblies removed because their root went away, newest last
int g_nextAssembly = 1;

bool parseModel(const std::string& m, uint64_t& key) {
    if (m.size() > 2 && m[0] == '0' && (m[1] == 'x' || m[1] == 'X')) return parseCell(m, key) && key != 0;
    key = modelKey(m);
    return key != 0;
}

bool parsePart(const Json& j, int parent, int depth, const std::string& path, std::vector<Part>& out, std::map<std::string, int>& names,
               std::vector<std::string>& warnings, std::string& err) {
    if (!j.isObj()) { err = path + ": a part is an object { model, offset, rotDeg, ... }"; return false; }
    if (depth > kDeepest) { err = path + ": parts nest at most " + std::to_string(kDeepest) + " deep"; return false; }
    if (out.size() >= kMostParts) { err = "an assembly has at most " + std::to_string(kMostParts) + " parts, root included"; return false; }
    Part p;
    p.parent = parent;
    p.depth = depth;
    p.name = j.str("name");
    if (p.name.empty()) p.name = "part" + std::to_string(out.size());
    if (names.count(p.name)) { err = path + ": the name \"" + p.name + "\" is used twice; part names are unique in an assembly"; return false; }
    const std::string where = "part \"" + p.name + "\"";
    p.kind = j.str("kind", "object");
    if (p.kind != "object" && p.kind != "vehicle" && p.kind != "ped") { err = where + ": kind is object, vehicle or ped"; return false; }
    p.model = j.str("model");
    if (p.model.empty() || !parseModel(p.model, p.key)) { err = where + ": \"model\" (a model name or 0x key) is required"; return false; }
    if (!parseAttachPlacement(j, where, p.place, warnings, err)) return false;
    // In a part, "collision" is the part's own collision; the attach native's flag is "attachCollision".
    p.place.flags.collision = j.has("flags") ? p.place.flags.collision : j.boolean("attachCollision", false);
    p.against = j.str("against");
    if (!p.against.empty() && p.against != "top" && p.against != "bottom" && p.against != "front" && p.against != "back" &&
        p.against != "left" && p.against != "right") { err = where + ": against is top, bottom, front, back, left or right"; return false; }
    p.gap = float(j.num("gap", 0));
    if (!parseSettings(j, where, p.settings, err)) return false;
    names[p.name] = int(out.size());
    out.push_back(p);
    const int me = int(out.size()) - 1;
    if (const Json* kids = j.get("children")) {
        if (!kids->isArr()) { err = where + ": children is a list of parts"; return false; }
        for (size_t i = 0; i < kids->a.size(); ++i)
            if (!parsePart(kids->a[i], me, depth + 1, path + ".children[" + std::to_string(i) + "]", out, names, warnings, err)) return false;
    }
    return true;
}

// Reads the whole request before anything is spawned, so a mistake anywhere costs nothing.
bool parseAssembly(const Json& req, Assembly& a, std::vector<std::string>& warnings, std::string& err) {
    const Json* root = req.get("root");
    if (!root || !root->isObj()) { err = "assembly.build: \"root\" is { entity } (an existing one) or { kind: vehicle|ped|object|anchor, model, ... }"; return false; }
    Part r;
    r.name = root->str("name", "root");
    if (root->has("entity")) {
        if (!parseReqEnt(*root, "entity", r.ent, err)) return false;
        if (!entityExists(r.ent)) { err = "assembly.build: the root entity does not exist"; return false; }
        r.kind = "entity";
        r.owned = false;
        r.made = true;
    } else {
        r.kind = root->str("kind", "anchor");
        if (r.kind == "anchor") {
            r.model = root->str("model", kAnchorModel);
            // An anchor is a point to hang parts on: unseen, not in the way, not falling.
            r.settings.hasVisible = true; r.settings.visible = false;
            r.settings.hasCollision = true; r.settings.collision = false;
            r.settings.hasFrozen = true; r.settings.frozen = true;
        } else if (r.kind != "vehicle" && r.kind != "ped" && r.kind != "object") {
            err = "assembly.build: root kind is vehicle, ped, object or anchor (or give root.entity)";
            return false;
        } else {
            r.model = root->str("model");
        }
        if (r.model.empty() || !parseModel(r.model, r.key)) { err = "assembly.build: root.model (a model name or 0x key) is required for a " + r.kind + " root"; return false; }
        r.inside = root->boolean("inside", false);
        if (r.inside && r.kind != "vehicle") { err = "assembly.build: root.inside puts the player in a vehicle root; this root is a " + r.kind; return false; }
    }
    if (!parseSettings(*root, "root", r.settings, err)) return false;
    a.parts.push_back(r);
    std::map<std::string, int> names{{r.name, 0}};
    const Json* parts = req.get("parts");
    if (parts && !parts->isArr()) { err = "assembly.build: parts is a list"; return false; }
    if (parts)
        for (size_t i = 0; i < parts->a.size(); ++i)
            if (!parsePart(parts->a[i], 0, 1, "parts[" + std::to_string(i) + "]", a.parts, names, warnings, err)) return false;
    // A bone by name on an existing root can be checked now, before anything is made.
    if (!a.parts[0].owned) {
        for (Part& p : a.parts) {
            if (p.parent != 0 || p.place.boneName.empty()) continue;
            if (boneIndexByName(a.parts[0].ent, p.place.boneName) < 0) {
                err = "part \"" + p.name + "\": the root has no bone named \"" + p.place.boneName + "\"; entity.bones lists the names it has";
                return false;
            }
        }
    }
    if (const Json* at = req.get("at")) {
        if (!at->isArr() || at->a.size() != 3) { err = "assembly.build: at is [x, y, z]"; return false; }
        a.at = Vec3{float(at->a[0].n), float(at->a[1].n), float(at->a[2].n)};
        a.placed = true;
    }
    a.headingDeg = float(req.num("heading", 0));
    a.name = req.str("name");
    return true;
}

bool spawnPart(const Assembly& a, Part& p, Vec3 pos, float headingDeg, std::string& err) {
    RequestClientScope client(a.client);
    Vector3 vp{};
    vp.x = pos.x; vp.y = pos.y; vp.z = pos.z;
    Entity raw{};
    BOOL ok = FALSE;
    const std::string kind = p.kind == "anchor" ? "object" : p.kind;
    setMarkerContext("assembly.build", p.name.c_str(), hex(p.key).c_str());
    if (kind == "vehicle") ok = spawnVehicle(p.key, vp, headingDeg * kDegToRad, &raw);
    else if (kind == "ped") ok = spawnPed(p.key, vp, headingDeg * kDegToRad, &raw);
    else ok = spawnObject(p.key, vp, &raw);
    if (!ok || !raw.valid()) { err = "the game refused to spawn " + kind + " \"" + p.model + "\" (is the model name right?)"; return false; }
    p.ent = Ent{raw.a, raw.b};
    p.made = true;
    std::vector<std::string> tags = {"assembly:" + a.id, "assemblyName:" + a.name, "part:" + p.name};
    if (p.parent >= 0) {
        tags.push_back("root:" + ledgerIdOf(a.parts[0].ent));
        tags.push_back("parent:" + a.parts[size_t(p.parent)].name);
    } else {
        tags.push_back("assemblyRoot");
    }
    ledgerRecordSpawn(p.ent, kind, p.key, "assembly", "auteur", tags);
    // Directly created peds start invisible; anything else is made visible too, unless its settings say otherwise.
    uint64_t vis[3] = {p.ent.a, p.ent.b, 1};
    callVoid(b1794606036::nat::kSetEntityVisible, vis, 3);
    uint64_t mission[4] = {p.ent.a, p.ent.b, 1, 1};
    callVoid(b1794606036::nat::kSetEntityAsMissionEntity, mission, 4);
    uint64_t h[3] = {p.ent.a, p.ent.b, fCell(headingDeg * kDegToRad)};
    callVoid(b1794606036::nat::kSetEntityHeading, h, 3);
    return true;
}

float scaleOf(const Part& p) { return p.settings.hasScale ? p.settings.scale : 1.0f; }

// The game multiplies an attach offset by the parent's object scale (live: offset [0, 1, 1] on a crate scaled 0.5 put
// the child at [0, 0.5, 0.5], scaled 1.5 at [0, 1.5, 1.5]); the child keeps its own size. A part's offset is metres,
// so what is sent is divided by the parent's scale. The readback (GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS, which does
// not scale) is compared with the metres.
Vec3 offsetToSend(const Part& parent, Vec3 metres) {
    const float ps = scaleOf(parent);
    return Vec3{metres.x / ps, metres.y / ps, metres.z / ps};
}

// A vector turned by a rotation in degrees [pitch X, roll Y, yaw Z], the attach native's order 2 (Z, then X, then Y
// applied to the vector last-to-first). Only yaw is used by the layouts in practice; pitch and roll are approximate.
Vec3 turnDeg(Vec3 v, Vec3 r) {
    const float x = r.x * kDegToRad, y = r.y * kDegToRad, z = r.z * kDegToRad;
    // Y (roll)
    Vec3 a{v.x * std::cos(y) + v.z * std::sin(y), v.y, -v.x * std::sin(y) + v.z * std::cos(y)};
    // X (pitch)
    Vec3 b{a.x, a.y * std::cos(x) - a.z * std::sin(x), a.y * std::sin(x) + a.z * std::cos(x)};
    // Z (yaw)
    return Vec3{b.x * std::cos(z) - b.y * std::sin(z), b.x * std::sin(z) + b.y * std::cos(z), b.z};
}

// A box after a turn: the box round the eight turned corners.
void turnBox(Vec3& lo, Vec3& hi, Vec3 rDeg) {
    if (rDeg.x == 0 && rDeg.y == 0 && rDeg.z == 0) return;
    Vec3 nlo{1e9f, 1e9f, 1e9f}, nhi{-1e9f, -1e9f, -1e9f};
    for (int i = 0; i < 8; ++i) {
        const Vec3 c = turnDeg(Vec3{(i & 1) ? hi.x : lo.x, (i & 2) ? hi.y : lo.y, (i & 4) ? hi.z : lo.z}, rDeg);
        nlo = Vec3{std::min(nlo.x, c.x), std::min(nlo.y, c.y), std::min(nlo.z, c.z)};
        nhi = Vec3{std::max(nhi.x, c.x), std::max(nhi.y, c.y), std::max(nhi.z, c.z)};
    }
    lo = nlo;
    hi = nhi;
}

// Where a part goes against a face of its parent's box: the two boxes touch on that face (plus the gap), the part's
// own offset is added on the other two axes. Boxes are taken unrotated, times each part's scale.
void layoutPart(const Part& parent, Part& p) {
    p.offsetUsed = p.place.offset;
    if (p.against.empty()) return;
    Vec3 pl{}, ph{}, cl{}, ch{};
    if (!modelBox(parent.ent, pl, ph) || !modelBox(p.ent, cl, ch)) {
        p.layoutNote = "against \"" + p.against + "\" was not applied: the model box of the part or of its parent could not be read; the offset was used as given";
        return;
    }
    const float ps = scaleOf(parent), cs = scaleOf(p);
    auto mul = [](Vec3 v, float s) { return Vec3{v.x * s, v.y * s, v.z * s}; };
    pl = mul(pl, ps); ph = mul(ph, ps); cl = mul(cl, cs); ch = mul(ch, cs);
    turnBox(cl, ch, p.place.rotDeg);  // the part's box as it hangs, turned by its own rot
    Vec3 o = p.place.offset;
    if (p.against == "top") o.z += ph.z - cl.z + p.gap;
    else if (p.against == "bottom") o.z += pl.z - ch.z - p.gap;
    else if (p.against == "front") o.y += ph.y - cl.y + p.gap;
    else if (p.against == "back") o.y += pl.y - ch.y - p.gap;
    else if (p.against == "right") o.x += ph.x - cl.x + p.gap;
    else if (p.against == "left") o.x += pl.x - ch.x - p.gap;
    p.offsetUsed = o;
    p.layoutNote = "against the parent's " + p.against + " face (the parent's box in its own frame, the part's box turned by its rot; both scaled; sent divided by the parent's scale, as the game scales an attach offset)";
}

// What the game would not do on the frame a part was made. Some models take no children (live: a lamp did not attach
// to td_resi_wall_windows_a_3 but did to a glass pane and to a car), so such a part is hung on its grandparent at the
// same place (the parent's turn applied to the offset and added to the rotation), when both hang on root bones.
void latePass(Assembly& a) {
    for (Part& p : a.parts) {
        if (!p.made || !entityExists(p.ent)) continue;
        sendLights(p.ent, p.settings);
        if (p.parent < 0) continue;
        Part& par = a.parts[size_t(p.parent)];
        if (par.parent < 0 || !par.made) continue;
        uint64_t q[4] = {p.ent.a, p.ent.b, par.ent.a, par.ent.b};
        bool on = true;
        if (!callBool(pn::kIsEntityAttachedToEntity, q, 4, &on) || on) continue;
        const Vec3 r = par.place.rotDeg;
        if (par.place.bone > 0 || p.place.bone > 0) {
            p.attachWhy = "the game would not hang it on \"" + par.name + "\" (that model takes no children), and as a bone is used it was not moved to \"" +
                          a.parts[size_t(par.parent)].name + "\"";
            continue;
        }
        const int gpi = par.parent;
        Part& gp = a.parts[size_t(gpi)];
        const Vec3 t = turnDeg(p.offsetUsed, r);
        const Vec3 o{par.offsetUsed.x + t.x, par.offsetUsed.y + t.y, par.offsetUsed.z + t.z};
        p.place.rotDeg = Vec3{p.place.rotDeg.x + r.x, p.place.rotDeg.y + r.y, p.place.rotDeg.z + r.z};
        p.layoutNote = "the game would not hang it on \"" + par.name + "\" (that model takes no children), so it hangs on \"" + gp.name +
                       "\" at the same place" + ((r.x != 0 || r.y != 0) ? " (its parent is pitched or rolled: the turn is approximate)" : "") +
                       (p.layoutNote.empty() ? "" : "; " + p.layoutNote);
        p.parent = gpi;
        p.against.clear();
        p.place.offset = o;
        p.offsetUsed = o;
        AttachSpec s = p.place;
        s.child = p.ent;
        s.parent = gp.ent;
        s.offset = offsetToSend(gp, o);
        attachApply(s);
    }
}

// ---- the ledger keeps assemblies -----------------------------------------------------------------
// The addon's memory (g_assemblies) is lost when the plugins are reloaded; the ledger is not (ledgerRestore). So every
// part carries tags: "assembly:<id>", "assemblyName:<name>", "part:<name>", "root:<root's ledger id>" and
// "parent:<part>" (not on the root, which has "assemblyRoot"), "place:<offset m x,y,z>,<rot deg x,y,z>,<bone>",
// "scale:<s>", "lights:<r>,<g>,<b>". What a root's deletion takes along is read from those tags (sweepOrphans), and the
// registry is rebuilt from them after a reload (ensureRestored).
bool isAssemblyTag(const std::string& t) {
    for (const char* pre : {"assembly:", "assemblyName:", "part:", "root:", "parent:", "place:", "scale:", "lights:"})
        if (t.rfind(pre, 0) == 0) return true;
    return t == "assemblyRoot";
}

std::string fmtNum(double v) {
    char b[32];
    snprintf(b, sizeof b, "%.4g", v);
    return b;
}

void tagPart(const Assembly& a, const Part& p) {
    if (!p.made || !entityExists(p.ent)) return;
    std::vector<std::string> old;
    ledgerForEach([&](const LedgerView& v) {
        if (v.ent == p.ent) for (const std::string& t : v.tags) if (isAssemblyTag(t)) old.push_back(t);
    });
    std::vector<std::string> add = {"assembly:" + a.id, "assemblyName:" + a.name, "part:" + p.name};
    if (p.parent >= 0) {
        const Vec3 o = p.offsetUsed, r = p.place.rotDeg;
        add.push_back("root:" + ledgerIdOf(a.parts[0].ent));
        add.push_back("parent:" + a.parts[size_t(p.parent)].name);
        add.push_back("place:" + fmtNum(o.x) + "," + fmtNum(o.y) + "," + fmtNum(o.z) + "," + fmtNum(r.x) + "," + fmtNum(r.y) + "," + fmtNum(r.z) + "," +
                      std::to_string(p.place.bone));
    } else {
        add.push_back("assemblyRoot");
    }
    if (p.settings.hasScale) add.push_back("scale:" + fmtNum(p.settings.scale));
    if (p.settings.hasLights) add.push_back("lights:" + std::to_string(p.settings.lights[0]) + "," + std::to_string(p.settings.lights[1]) + "," + std::to_string(p.settings.lights[2]));
    std::vector<std::string> remove;
    for (const std::string& t : old) if (std::find(add.begin(), add.end(), t) == add.end()) remove.push_back(t);
    ledgerTag(p.ent, add, remove);  // an existing root that is not in the ledger has no tags; its parts name it by handle
}

void tagAll(const Assembly& a) {
    for (const Part& p : a.parts) tagPart(a, p);
}

bool rootAlive(const std::string& ref) {
    Ent r{};
    return (ledgerLookup(ref, r) || parseEntStr(ref, r)) && entityExists(r);
}

void dissolved(const std::string& id, const std::string& name, const std::string& why, int deleted) {
    g_dissolved.push_back(Json::object().set("assembly", id).set("name", name).set("reason", why).set("partsDeleted", deleted).set("atMs", nowMs()));
    if (g_dissolved.size() > 16) g_dissolved.erase(g_dissolved.begin());
}

// Deletes every part whose tagged root no longer exists: by the ledger alone, so it holds when the addon forgot the
// assembly (a reload of the plugins, assembly.forget) and whatever path deleted the root.
int sweepOrphans() {
    struct Orphan { Ent ent; std::string assembly; };
    std::map<std::string, std::vector<Orphan>> byRoot;
    ledgerForEach([&](const LedgerView& v) {
        if (!v.alive) return;
        std::string rootRef, asmId;
        for (const std::string& t : v.tags) {
            if (t.rfind("root:", 0) == 0) rootRef = t.substr(5);
            else if (t.rfind("assembly:", 0) == 0) asmId = t.substr(9);
        }
        if (!rootRef.empty()) byRoot[rootRef].push_back(Orphan{v.ent, asmId});
    });
    int total = 0;
    for (auto& kv : byRoot) {
        if (rootAlive(kv.first)) continue;
        std::map<std::string, int> perAssembly;
        for (const Orphan& o : kv.second) {
            perAssembly[o.assembly] += 0;
            if (!entityExists(o.ent)) { ledgerMarkGone(o.ent, "its assembly's root is gone"); continue; }
            attachForget(o.ent);
            std::string why;
            if (deleteEntitySafe(o.ent, why)) { ++perAssembly[o.assembly]; ++total; }
        }
        for (auto& pa : perAssembly) {
            auto it = g_assemblies.find(pa.first);
            const std::string name = it != g_assemblies.end() ? it->second->name : pa.first;
            if (it != g_assemblies.end()) g_assemblies.erase(it);
            dissolved(pa.first, name, "its root (" + kv.first + ") no longer exists; its parts were found by their ledger tags", pa.second);
        }
    }
    return total;
}

bool g_restoredFromLedger = false;

// After a reload of the plugins: the assemblies the ledger still holds, rebuilt from their tags (once per load).
void ensureRestored() {
    if (g_restoredFromLedger) return;
    g_restoredFromLedger = true;
    struct Rec { Ent ent; std::string kind, source; uint64_t model; std::map<std::string, std::string> tag; bool root; };
    std::map<std::string, std::vector<Rec>> byAsm;
    int highest = 0;
    ledgerForEach([&](const LedgerView& v) {
        Rec r{v.ent, v.kind, v.source, v.model, {}, false};
        for (const std::string& t : v.tags) {
            if (t == "assemblyRoot") { r.root = true; continue; }
            const size_t c = t.find(':');
            if (c != std::string::npos && isAssemblyTag(t)) r.tag[t.substr(0, c)] = t.substr(c + 1);
        }
        auto it = r.tag.find("assembly");
        if (it == r.tag.end()) return;
        if (it->second.rfind("asm", 0) == 0) highest = std::max(highest, std::atoi(it->second.c_str() + 3));
        if (v.alive) byAsm[it->second].push_back(std::move(r));
    });
    g_nextAssembly = std::max(g_nextAssembly, highest + 1);
    for (auto& kv : byAsm) {
        if (g_assemblies.count(kv.first)) continue;
        auto a = std::make_shared<Assembly>();
        a->id = kv.first;
        a->building = false;
        a->restored = true;
        a->createdMs = nowMs();
        // The root: tagged as such, or named by its parts (an existing entity the ledger may not hold).
        Part root;
        root.name = "root";
        std::string rootRef;
        for (const Rec& r : kv.second) {
            if (a->name.empty() && r.tag.count("assemblyName")) a->name = r.tag.at("assemblyName");
            if (r.root) { root.ent = r.ent; root.kind = r.kind; root.key = r.model; root.owned = r.source == "assembly"; if (r.tag.count("part")) root.name = r.tag.at("part"); }
            else if (rootRef.empty() && r.tag.count("root")) rootRef = r.tag.at("root");
        }
        if (!root.ent.valid() && !rootRef.empty()) {
            Ent e{};
            if (ledgerLookup(rootRef, e) || parseEntStr(rootRef, e)) { root.ent = e; root.kind = "entity"; root.owned = false; }
        }
        if (!root.ent.valid() || !entityExists(root.ent)) continue;  // sweepOrphans takes its parts
        if (a->name.empty()) a->name = a->id;
        root.made = true;
        root.attachOk = true;
        a->parts.push_back(root);
        // The rest, each after its parent.
        std::vector<const Rec*> left;
        for (const Rec& r : kv.second) if (!r.root) left.push_back(&r);
        for (int pass = 0; pass < kDeepest + 2 && !left.empty(); ++pass) {
            std::vector<const Rec*> later;
            for (const Rec* r : left) {
                const std::string parentName = r->tag.count("parent") ? r->tag.at("parent") : root.name;
                int pi = -1;
                for (size_t k = 0; k < a->parts.size(); ++k) if (a->parts[k].name == parentName) pi = int(k);
                if (pi < 0) { later.push_back(r); continue; }
                Part p;
                p.name = r->tag.count("part") ? r->tag.at("part") : "part" + std::to_string(a->parts.size());
                p.kind = r->kind;
                p.key = r->model;
                p.parent = pi;
                p.depth = a->parts[size_t(pi)].depth + 1;
                p.ent = r->ent;
                p.made = true;
                p.attachOk = true;
                if (r->tag.count("place")) {
                    float f[7] = {0, 0, 0, 0, 0, 0, 0};
                    std::sscanf(r->tag.at("place").c_str(), "%f,%f,%f,%f,%f,%f,%f", &f[0], &f[1], &f[2], &f[3], &f[4], &f[5], &f[6]);
                    p.place.offset = p.offsetUsed = Vec3{f[0], f[1], f[2]};
                    p.place.rotDeg = Vec3{f[3], f[4], f[5]};
                    p.place.bone = int(f[6]);
                }
                if (r->tag.count("scale")) { p.settings.hasScale = true; p.settings.scale = float(std::atof(r->tag.at("scale").c_str())); }
                if (r->tag.count("lights")) {
                    p.settings.hasLights = true;
                    std::sscanf(r->tag.at("lights").c_str(), "%d,%d,%d", &p.settings.lights[0], &p.settings.lights[1], &p.settings.lights[2]);
                }
                p.layoutNote = "rebuilt from the ledger after a reload of the plugins";
                a->parts.push_back(std::move(p));
            }
            if (later.size() == left.size()) break;
            left.swap(later);
        }
        g_assemblies[a->id] = a;
    }
}

Json partJson(const Assembly& a, const Part& p, Tally* t, bool read) {
    Json j = Json::object().set("name", p.name).set("kind", p.kind).set("parent", p.parent >= 0 ? Json(a.parts[size_t(p.parent)].name) : Json());
    if (!p.model.empty()) j.set("model", p.model);
    if (p.made) j.set("handle", entStr(p.ent)).set("id", ledgerIdOf(p.ent));
    j.set("made", p.made);
    if (!p.error.empty()) j.set("error", p.error);
    if (!read || !p.made) return j;
    const bool exists = entityExists(p.ent);
    j.set("exists", exists);
    if (!exists) return j;
    if (p.parent >= 0) {
        AttachSpec s = p.place;
        s.child = p.ent;
        s.parent = a.parts[size_t(p.parent)].ent;
        s.offset = p.offsetUsed;
        const AttachRead r = attachRead(s);
        Json at = attachReadJson(s, r);
        if (!p.layoutNote.empty()) at.set("layout", p.layoutNote);
        const std::string& parentName = a.parts[size_t(p.parent)].name;
        std::string why;
        if (!r.attached)
            why = !p.attachWhy.empty() ? p.attachWhy
                                       : "the game reports it not attached: it would not hang it on \"" + parentName + "\" (some models take no children; " +
                                             (a.parts[size_t(p.parent)].parent >= 0 ? "moving it to the grandparent was not possible)" : "the root has no parent to move it to)");
        else if (!r.toParent) why = "attached, but to another entity than \"" + parentName + "\"";
        else if (r.posChecked && r.posErrorM > 0.25f) {
            char b[96];
            snprintf(b, sizeof b, "it hangs %.2f m from where the offset says (more than 0.25 m)", r.posErrorM);
            why = b;
            if (p.place.bone > 0) why += "; the offset is in the bone's frame, the check uses the entity's";
        }
        if (!why.empty()) at.set("reason", why);
        j.set("attach", std::move(at));
    }
    if (p.settings.any() && t) j.set("settings", readSettings(p.ent, p.settings, *t, p.name));
    return j;
}

// Deletes what an assembly made, children before parents. An existing root is left alone unless includeRoot.
int deleteParts(Assembly& a, bool includeRoot, std::vector<std::string>& notes) {
    int n = 0;
    for (size_t i = a.parts.size(); i-- > 0;) {
        Part& p = a.parts[i];
        if (!p.made || !entityExists(p.ent)) continue;
        if (!p.owned && !includeRoot) continue;
        std::string why;
        if (p.parent >= 0) attachForget(p.ent);
        if (deleteEntitySafe(p.ent, why)) ++n;
        else notes.push_back("part \"" + p.name + "\" not deleted: " + why);
    }
    return n;
}

Json startBuild(std::shared_ptr<Assembly> a, const Json& req, int connId, uint64_t connGen, std::vector<std::string> warnings) {
    ensureRestored();
    a->id = "asm" + std::to_string(g_nextAssembly++);
    if (a->name.empty()) a->name = a->id;
    a->createdMs = nowMs();
    a->client = runtimeRequestClient();
    a->request = req;
    // Where the root goes: "at", or 6 m in front of the player.
    if (!a->placed) {
        const ViewFrame view = readViewFrame();
        if (view.ok) {
            const float rad = view.playerHeadingDeg * kDegToRad;
            a->at = Vec3{view.playerPos.x - std::sin(rad) * 6.0f, view.playerPos.y + std::cos(rad) * 6.0f, view.playerPos.z};
            if (!req.has("heading")) a->headingDeg = view.playerHeadingDeg;
            warnings.push_back("no \"at\": the root was put 6 m in front of the player");
        }
    }
    g_assemblies[a->id] = a;

    auto next = std::make_shared<size_t>(0);
    auto settle = std::make_shared<int>(0);
    AsyncOp aop;
    aop.op = "assembly.build";
    aop.provider = kProv;
    aop.target = a->id;
    aop.connId = connId;
    aop.connGen = connGen;
    aop.step = [a, next, settle, warnings](AsyncOp& self, double deadlineMs) -> bool {
        // One spawn per step at most: in the game each create waits a few frames for the game's own async create.
        if (*next < a->parts.size()) {
            Part& p = a->parts[*next];
            if (*next == 0 && !p.owned) {
                applySettings(p.ent, p.settings);
                ++*next;
                return false;
            }
            if (p.parent >= 0) {
                Part& parent = a->parts[size_t(p.parent)];
                if (!parent.made || !entityExists(parent.ent)) {
                    p.error = "not made: its parent \"" + parent.name + "\" was not made";
                    ++*next;
                    return false;
                }
            }
            Vec3 pos = a->at;
            float heading = a->headingDeg;
            if (p.parent >= 0) {
                // Made where it will hang, so the attach does not drag it across the map.
                const Part& parent = a->parts[size_t(p.parent)];
                uint64_t c0 = 0, c1 = 0;
                packVec3(p.place.offset, c0, c1);
                uint64_t oa[4] = {parent.ent.a, parent.ent.b, c0, c1};
                if (!callVec3(b1794606036::nat::kGetOffsetFromEntityInWorldCoords, oa, 4, &pos)) pos = a->at;
            }
            std::string why;
            if (!spawnPart(*a, p, pos, heading, why)) {
                p.error = why;
                if (*next == 0) {
                    a->building = false;
                    g_assemblies.erase(a->id);
                    return finishOperation(self, envelope("failed", kProv, a->id, Json::object().set("assembly", a->id).set("root", partJson(*a, p, nullptr, false)),
                                                          {}, warnings, "the root was not made: " + why));
                }
                ++*next;
                return false;
            }
            applySettings(p.ent, p.settings);
            if (*next == 0 && p.inside) {
                Ent me{};
                if (callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) && me.valid()) {
                    uint64_t seat[5] = {me.a, me.b, p.ent.a, p.ent.b, uint64_t(int64_t(-1))};
                    callVoid(b1794606036::nat::kSetPedIntoVehicle, seat, 5);
                }
            }
            if (p.parent >= 0) {
                Part& parent = a->parts[size_t(p.parent)];
                layoutPart(parent, p);
                AttachSpec s = p.place;
                s.child = p.ent;
                s.parent = parent.ent;
                s.offset = offsetToSend(parent, p.offsetUsed);
                std::string boneErr;
                if (!resolveAttachBone(s, boneErr)) {
                    // A part that can't hang where it was asked to is not left loose in the world.
                    p.error = "not attached and deleted: " + boneErr;
                    std::string delWhy;
                    deleteEntitySafe(p.ent, delWhy);
                    p.made = false;
                } else {
                    p.place.bone = s.bone;
                    attachApply(s);
                }
            }
            ++*next;
            (void)deadlineMs;
            return false;
        }
        // Everything is made: read it all back from a later frame. Two frames in, the late pass: lamps get their colour
        // again, and a part the game would not hang on its parent is hung on the grandparent at the same place.
        ++*settle;
        if (*settle == 2) latePass(*a);
        if (*settle < 5) return false;
        a->building = false;
        tagAll(*a);
        Tally t;
        Json parts = Json::array();
        int made = 0, attached = 0, wanted = 0;
        std::vector<std::string> notes = warnings;
        for (Part& p : a->parts) {
            Json pj = partJson(*a, p, &t, true);
            if (p.made && entityExists(p.ent)) ++made;
            if (p.parent >= 0) {
                ++wanted;
                const Json* at = pj.get("attach");
                p.attachOk = at && at->boolean("attached", false) && at->boolean("toParent", false) && at->boolean("posOk", true);
                if (p.attachOk) ++attached;
                else if (p.made) notes.push_back("part \"" + p.name + "\" is not attached as asked: " + (at ? at->str("reason", "see its attach") : std::string("no readback")));
            }
            if (!p.error.empty()) notes.push_back("part \"" + p.name + "\": " + p.error);
            parts.push(std::move(pj));
        }
        for (const std::string& n : t.notes) notes.push_back(n);
        const bool allMade = made == int(a->parts.size());
        const bool allAttached = attached == wanted;
        std::string state = "verified";
        if (!allMade || !allAttached || t.mismatched) state = "partial";
        else if (t.unconfirmable) state = "partial";
        std::string reason;
        if (!allMade) reason = std::to_string(int(a->parts.size()) - made) + " part(s) not made";
        if (!allAttached) {
            reason += std::string(reason.empty() ? "" : "; ") + std::to_string(wanted - attached) + " part(s) not attached as asked (";
            bool first = true;
            for (const Part& p : a->parts)
                if (p.parent >= 0 && p.made && !p.attachOk) { reason += (first ? "" : ", ") + p.name; first = false; }
            reason += ": each part's attach.reason says why)";
        }
        if (t.mismatched) reason += std::string(reason.empty() ? "" : "; ") + std::to_string(t.mismatched) + " setting(s) read back otherwise";
        if (t.unconfirmable && reason.empty()) reason = std::to_string(t.unconfirmable) + " setting(s) sent that the game has no readback for (lights, material, frozen; scale where the probe from above cannot reach the part): look at them";
        Json value = Json::object()
                         .set("assembly", a->id)
                         .set("name", a->name)
                         .set("root", entStr(a->parts[0].ent))
                         .set("at", v3(a->at))
                         .set("headingDeg", double(a->headingDeg))
                         .set("made", made)
                         .set("attached", attached)
                         .set("ofParts", int(a->parts.size()))
                         .set("settingsConfirmed", t.confirmed)
                         .set("settingsMismatched", t.mismatched)
                         .set("settingsUnconfirmable", t.unconfirmable)
                         .set("parts", std::move(parts));
        return finishOperation(self, envelope(state, kProv, a->id, std::move(value),
                                              Json::object().set("method", "every part: DOES_ENTITY_EXIST, IS_ENTITY_ATTACHED_TO_ENTITY, its position against the requested offset, and each setting's getter, read 5 frames after the last part was made (lamps re-coloured and refused parts re-hung at frame 2)"),
                                              notes, reason));
    };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) return envelope("dispatched", kProv, a->id, Json::object().set("operationId", opId).set("assembly", a->id));
    return Json::object().set("_asyncOpId", opId);
}

Json opAssemblyBuild(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto a = std::make_shared<Assembly>();
    std::vector<std::string> warnings;
    if (!parseAssembly(req, *a, warnings, err)) return {};
    return startBuild(a, req, connId, connGen, warnings);
}

std::shared_ptr<Assembly> findAssembly(const Json& req, std::string& err) {
    ensureRestored();
    const std::string id = req.has("assembly") ? req.str("assembly") : req.str("id");
    auto it = g_assemblies.find(id);
    if (it != g_assemblies.end()) return it->second;
    for (auto& kv : g_assemblies)
        if (kv.second->name == id) return kv.second;
    err = "no assembly \"" + id + "\" (assembly.list shows them; one whose root was deleted is removed with its parts)";
    return nullptr;
}

Json summary(const Assembly& a) {
    int alive = 0;
    for (const Part& p : a.parts) if (p.made && entityExists(p.ent)) ++alive;
    Json names = Json::array();
    for (const Part& p : a.parts) names.push(p.name);
    return Json::object().set("assembly", a.id).set("name", a.name).set("root", entStr(a.parts[0].ent)).set("building", a.building)
        .set("parts", int(a.parts.size())).set("alive", alive).set("partNames", std::move(names)).set("restored", a.restored);
}

Json opAssemblyList(const Json&, int, uint64_t, std::string&) {
    ensureRestored();
    Json list = Json::array();
    for (auto& kv : g_assemblies) list.push(summary(*kv.second));
    Json gone = Json::array();
    for (const Json& g : g_dissolved) gone.push(g);
    return envelope("verified", kProv, "", Json::object().set("assemblies", std::move(list)).set("dissolved", std::move(gone)));
}

Json opAssemblyGet(const Json& req, int, uint64_t, std::string& err) {
    auto a = findAssembly(req, err);
    if (!a) return {};
    Tally t;
    Json parts = Json::array();
    for (const Part& p : a->parts) parts.push(partJson(*a, p, &t, true));
    Json v = summary(*a);
    v.set("partsRead", std::move(parts));
    return envelope("verified", kProv, a->id, std::move(v), Json::object().set("method", "read now: existence, attachment and each setting's getter"));
}

Json opAssemblyShow(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto a = findAssembly(req, err);
    if (!a) return {};
    if (a->building) { err = "assembly " + a->id + " is still being built"; return {}; }
    const bool on = req.boolean("visible", true);
    std::vector<size_t> touched;
    for (size_t i = 0; i < a->parts.size(); ++i) {
        Part& p = a->parts[i];
        if (!p.made || !entityExists(p.ent)) continue;
        // An anchor stays hidden: it is a point, not a thing to see. So does a root built hidden, unless asked.
        if (i == 0 && (p.kind == "anchor" || (p.settings.hasVisible && !p.settings.visible)) && !req.boolean("includeRoot", false)) continue;
        uint64_t v[3] = {p.ent.a, p.ent.b, on ? 1ull : 0ull};
        callVoid(b1794606036::nat::kSetEntityVisible, v, 3);
        touched.push_back(i);
    }
    return answerLater("assembly.show", a->id, req, connId, connGen, [a, on, touched](bool last) -> Json {
        int ok = 0;
        Json bad = Json::array();
        for (size_t i : touched) {
            const Part& p = a->parts[i];
            bool vis = !on;
            uint64_t a2[2] = {p.ent.a, p.ent.b};
            callBool(b1794606036::nat::kIsEntityVisible, a2, 2, &vis);
            if (vis == on) ++ok;
            else bad.push(p.name);
        }
        if (!bad.a.empty() && !last) return Json();
        const bool all = bad.a.empty();
        return envelope(all ? "verified" : "partial", kProv, a->id,
                        Json::object().set("visible", on).set("parts", int(touched.size())).set("confirmed", ok).set("notConfirmed", std::move(bad)),
                        Json::object().set("method", "IS_ENTITY_VISIBLE on each part, a frame or more later"), {},
                        all ? "" : "some parts did not read back as asked");
    });
}

Json opAssemblyPart(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto a = findAssembly(req, err);
    if (!a) return {};
    if (a->building) { err = "assembly " + a->id + " is still being built"; return {}; }
    const std::string name = req.str("part");
    size_t idx = a->parts.size();
    for (size_t i = 0; i < a->parts.size(); ++i) if (a->parts[i].name == name) idx = i;
    if (idx == a->parts.size()) {
        std::string list;
        for (const Part& p : a->parts) list += (list.empty() ? "" : ", ") + p.name;
        err = "assembly " + a->id + " has no part \"" + name + "\"; its parts: " + list;
        return {};
    }
    Part& p = a->parts[idx];
    if (!p.made || !entityExists(p.ent)) return envelope("failed", kProv, a->id, {}, {}, {}, "part \"" + name + "\" does not exist (any more)");
    auto changed = std::make_shared<Settings>();
    if (!parseSettings(req, "part \"" + name + "\"", *changed, err)) return {};
    std::vector<std::string> warnings;
    const bool replace = idx > 0 && (req.has("offset") || req.has("rotDeg") || req.has("rotRad") || req.has("bone") || req.has("against"));
    if (replace) {
        AttachSpec s = p.place;
        s.offset = p.place.offset;
        if (!parseAttachPlacement(req, "part \"" + name + "\"", s, warnings, err)) return {};
        if (!req.has("rotDeg") && !req.has("rotRad")) s.rotDeg = p.place.rotDeg;
        if (!req.has("bone")) { s.bone = p.place.bone; s.boneName = p.place.boneName; }
        s.child = p.ent;
        s.parent = a->parts[size_t(p.parent)].ent;
        if (!resolveAttachBone(s, err)) return {};
        p.place = s;
        if (req.has("against")) p.against = req.str("against");
        if (req.has("gap")) p.gap = float(req.num("gap", 0));
        layoutPart(a->parts[size_t(p.parent)], p);
        s.offset = offsetToSend(a->parts[size_t(p.parent)], p.offsetUsed);
        attachApply(s);
    }
    if (!changed->any() && !replace) { err = "assembly.part: nothing to change. Settings (scale, alpha, visible, collision, tint, lights, material) or a placement (offset, rotDeg, bone, against)"; return {}; }
    applySettings(p.ent, *changed);
    // Remember the new settings, so the assembly's readback and a clone carry them.
    Settings& keep = p.settings;
    const Settings& c = *changed;
    if (c.hasScale) { keep.hasScale = true; keep.scale = c.scale; }
    if (c.hasAlpha) { keep.hasAlpha = true; keep.alpha = c.alpha; keep.resetAlpha = false; }
    if (c.resetAlpha) { keep.resetAlpha = true; keep.hasAlpha = false; }
    if (c.hasVisible) { keep.hasVisible = true; keep.visible = c.visible; }
    if (c.hasCollision) { keep.hasCollision = true; keep.collision = c.collision; }
    if (c.hasTint) { keep.hasTint = true; keep.tint = c.tint; }
    if (c.hasLights) { keep.hasLights = true; std::copy(c.lights, c.lights + 3, keep.lights); }
    if (c.hasFrozen) { keep.hasFrozen = true; keep.frozen = c.frozen; }
    if (!c.materials.empty()) keep.materials = c.materials;
    if (c.hasScale) {
        // The game scales the children's offsets with this part: hang them again so they stay where they were, in metres.
        for (Part& kid : a->parts) {
            if (kid.parent != int(idx) || !kid.made || !entityExists(kid.ent)) continue;
            layoutPart(p, kid);
            AttachSpec ks2 = kid.place;
            ks2.child = kid.ent;
            ks2.parent = p.ent;
            ks2.offset = offsetToSend(p, kid.offsetUsed);
            attachApply(ks2);
        }
    }
    tagAll(*a);
    return answerLater("assembly.part", a->id, req, connId, connGen, [a, idx, changed, replace, warnings](bool last) -> Json {
        Part& p = a->parts[idx];
        if (!entityExists(p.ent)) return envelope("failed", kProv, a->id, {}, {}, warnings, "the part stopped existing");
        Tally t;
        Json v = Json::object().set("assembly", a->id).set("part", p.name).set("handle", entStr(p.ent));
        if (changed->any()) v.set("settings", readSettings(p.ent, *changed, t, p.name));
        bool attachOk = true;
        if (replace) {
            AttachSpec s = p.place;
            s.child = p.ent;
            s.parent = a->parts[size_t(p.parent)].ent;
            s.offset = p.offsetUsed;
            const AttachRead r = attachRead(s);
            attachOk = r.attached && r.toParent && (!r.posChecked || r.posErrorM <= 0.25f);
            v.set("attach", attachReadJson(s, r));
        }
        if ((t.mismatched || !attachOk) && !last) return Json();
        std::string st = changed->any() ? stateOf(t) : "verified";
        if (!attachOk) st = "partial";
        std::vector<std::string> notes = warnings;
        for (const std::string& n : t.notes) notes.push_back(n);
        return envelope(st, kProv, a->id, std::move(v), Json::object().set("method", "the changed settings' getters and the attachment, a frame or more later"), notes,
                        st == "verified" ? "" : "not everything read back as asked (confirmed: null means no getter)");
    });
}

Json opAssemblyDelete(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto a = findAssembly(req, err);
    if (!a) return {};
    if (a->building) { err = "assembly " + a->id + " is still being built; wait for assembly.build to answer"; return {}; }
    const bool includeRoot = req.boolean("includeRoot", false);
    std::vector<std::string> notes;
    const int deleted = deleteParts(*a, includeRoot, notes);
    g_assemblies.erase(a->id);
    if (!a->parts[0].owned && !includeRoot) notes.push_back("the root was an existing entity and was left in the world (includeRoot: true deletes it too)");
    return answerLater("assembly.delete", a->id, req, connId, connGen, [a, includeRoot, deleted, notes](bool last) -> Json {
        Json left = Json::array();
        for (const Part& p : a->parts)
            if (p.made && (p.owned || includeRoot) && entityExists(p.ent)) left.push(p.name);
        if (!left.a.empty() && !last) return Json();
        const bool all = left.a.empty();
        return envelope(all ? "verified" : "partial", kProv, a->id, Json::object().set("assembly", a->id).set("deleted", deleted).set("left", std::move(left)),
                        Json::object().set("method", "DOES_ENTITY_EXIST on every deleted part, a frame or more later"), notes,
                        all ? "" : "some parts still exist");
    });
}

// Drops the addon's memory of an assembly and leaves its entities and their ledger tags, as a reload of the plugins
// does. For tests of the ledger route: deleting its root afterwards must still take the parts along.
Json opAssemblyForget(const Json& req, int, uint64_t, std::string& err) {
    auto a = findAssembly(req, err);
    if (!a) return {};
    if (a->building) { err = "assembly " + a->id + " is still being built"; return {}; }
    tagAll(*a);
    g_assemblies.erase(a->id);
    return envelope("verified", kProv, a->id, Json::object().set("assembly", a->id).set("name", a->name).set("forgotten", true)
                                                  .set("tag", "assembly:" + a->id).set("rootTag", "root:" + ledgerIdOf(a->parts[0].ent)),
                    Json::object().set("method", "removed from the addon's registry; the ledger keeps the parts' tags"));
}

Json opAssemblyClone(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto src = findAssembly(req, err);
    if (!src) return {};
    if (src->building) { err = "assembly " + src->id + " is still being built"; return {}; }
    if (src->restored) { err = "assembly " + src->id + " was rebuilt from the ledger after a reload of the plugins, so what built it is not known: build it again with prefab.build to clone it"; return {}; }
    Json r = src->request;
    // An existing root is cloned as a new entity of the same model.
    if (!src->parts[0].owned) {
        const Part& root = src->parts[0];
        if (!entityExists(root.ent)) return envelope("failed", kProv, src->id, {}, {}, {}, "the root of the assembly to clone no longer exists");
        const uint64_t model = entityModelKey(root.ent);
        std::string kind = entityKind(root.ent);
        if (kind != "vehicle" && kind != "ped") kind = "object";
        Json newRoot = Json::object().set("kind", kind).set("model", hex(uint64_t(model)));
        if (const Json* old = r.get("root"))
            for (const auto& kv : old->o) if (kv.first != "entity" && kv.first != "kind" && kv.first != "model") newRoot.set(kv.first.c_str(), kv.second);
        r.set("root", std::move(newRoot));
    }
    // A clone goes where it is asked to, or (no "at") in front of the player like a new build.
    if (const Json* at = req.get("at")) r.set("at", *at);
    else {
        Json o = r;
        r = Json::object();
        for (const auto& kv : o.o) if (kv.first != "at") r.set(kv.first.c_str(), kv.second);
    }
    if (req.has("heading")) r.set("heading", req.num("heading", 0));
    r.set("name", req.str("name"));
    auto a = std::make_shared<Assembly>();
    std::vector<std::string> warnings;
    if (!parseAssembly(r, *a, warnings, err)) return {};
    // Same parts, with their settings as they are now (assembly.part may have changed some since the build).
    for (size_t i = 0; i < a->parts.size() && i < src->parts.size(); ++i) a->parts[i].settings = src->parts[i].settings;
    warnings.push_back("a clone of " + src->id + " (" + src->name + ")");
    return startBuild(a, r, connId, connGen, warnings);
}

// The root gone (deleted, streamed out, destroyed): its parts go too, and the assembly is dropped.
void prefabTick(double) {
    static int frame = 0;
    if (++frame % 30 != 0) return;
    ensureRestored();
    sweepOrphans();
    for (auto it = g_assemblies.begin(); it != g_assemblies.end();) {
        Assembly& a = *it->second;
        if (a.building) { ++it; continue; }
        if (entityExists(a.parts[0].ent)) {
            // A lamp's colour holds only while its light is on: one switching on at dusk comes back white (live), so
            // the colours are sent again about twice a second.
            for (const Part& p : a.parts)
                if (p.made && p.settings.hasLights && entityExists(p.ent)) sendLights(p.ent, p.settings);
            ++it;
            continue;
        }
        std::vector<std::string> notes;
        const int deleted = deleteParts(a, false, notes);
        g_dissolved.push_back(Json::object().set("assembly", a.id).set("name", a.name).set("reason", "its root no longer exists").set("partsDeleted", deleted).set("atMs", nowMs()));
        if (g_dissolved.size() > 16) g_dissolved.erase(g_dissolved.begin());
        it = g_assemblies.erase(it);
    }
}

void prefabShutdown() { g_assemblies.clear(); }

// Native ids are those of build 1794606036: ViceHook knowing the attach native is the sign they are the right ones.
bool prefabAvailable(std::string* why) {
    if (hasNative(b1794606036::nat::kAttachEntityToEntity) && hasNative(b1794606036::nat::kSetEntityVisible)) return true;
    if (why) *why = "this game build has no ATTACH_ENTITY_TO_ENTITY / SET_ENTITY_VISIBLE under the ids Auteur knows (build " + std::to_string(gameBuild()) + ")";
    return false;
}

const OpModule kPrefab{kProv, prefabAvailable, {
    {"entity.appearance", opEntityAppearance,
     "entity; scale (object scale, 1 = own size); alpha 0..255 | resetAlpha; visible; collision; frozen; tint (index); lights [r,g,b]; material [{slot, variable, value:[x,y,z]}]",
     "each setting read back with its getter a frame or more later; scale, lights, material and frozen have no getter and are reported confirmed: null", true},
    {"entity.bones", opEntityBones,
     "entity; names: [bone names] (default: a probe of names the game's scripts use for that kind); index: a bone index to read",
     "GET_ENTITY_BONE_INDEX_BY_NAME and GET_WORLD_POSITION_OF_ENTITY_BONE, read now", false},
    {"assembly.build", opAssemblyBuild,
     "root: {entity} | {kind: vehicle|ped|object|anchor, model, inside, ...settings}; parts: [{name, model, kind, offset (m), rotDeg ([pitch X, roll Y, yaw Z], degrees), bone (index or name), against (top|bottom|front|back|left|right), gap (m), ...settings, attachCollision, softPinning, fixedRot, children}]; at [x,y,z]; heading (degrees); name",
     "every part's existence, attachment and settings read back 5 frames after the last part was made", true},
    {"assembly.list", opAssemblyList, "", "existence of each assembly's parts, read now", false},
    {"assembly.get", opAssemblyGet, "assembly: id or name", "each part's existence, attachment and settings, read now", false},
    {"assembly.show", opAssemblyShow, "assembly; visible; includeRoot", "IS_ENTITY_VISIBLE on each part a frame or more later", true},
    {"assembly.part", opAssemblyPart, "assembly; part: name; settings and/or offset, rotDeg, bone, against, gap", "the changed settings and the attachment, a frame or more later", true},
    {"assembly.forget", opAssemblyForget, "assembly: id or name",
     "removed from the addon's registry only (as a reload of the plugins does); the parts keep their ledger tags, and deleting the root still deletes them", false},
    {"assembly.clone", opAssemblyClone, "assembly; at [x,y,z]; heading (degrees); name", "as assembly.build", true},
    {"assembly.delete", opAssemblyDelete, "assembly; includeRoot (also delete an existing root)", "DOES_ENTITY_EXIST on each part a frame or more later", true},
}, OpHooks{prefabTick, nullptr, prefabShutdown}};

}  // namespace
}  // namespace ks
