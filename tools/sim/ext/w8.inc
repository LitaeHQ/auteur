// Simulator natives for building things out of parts (engine/prefab.cpp, the attach region of tasks_blips_cam.cpp).
// They keep what was set so a check can read it back, and they hold the game's units: ATTACH_ENTITY_TO_ENTITY takes
// its rotation in radians (the game's scripts pass 3.1415927 for a half turn) and GET_ENTITY_ROTATION answers in
// degrees, so an attach that sent degrees unconverted reads back about 57 times too large.

static uint32_t w8Joaat(const char* s) {
    uint32_t h = 0;
    for (; *s; ++s) {
        h += uint32_t(tolower(static_cast<unsigned char>(*s)));
        h += h << 10;
        h ^= h >> 6;
    }
    h += h << 3;
    h ^= h >> 11;
    h += h << 15;
    return h;
}

// A few bones per kind, by name; objects have none (GET_ENTITY_BONE_INDEX_BY_NAME answers -1).
static int w8Bone(const Ent* e, uint32_t hash) {
    static const char* const veh[] = {"chassis", "bodyshell", "wheel_lf", "wheel_rf", "wheel_lr", "wheel_rr", "bonnet", "boot", "roof"};
    static const char* const ped[] = {"skel_root", "skel_head", "ph_r_hand", "ph_l_hand"};
    if (!e) return -1;
    if (e->kind == 2) for (int i = 0; i < 9; ++i) if (w8Joaat(veh[i]) == hash) return i + 1;
    if (e->kind == 1) for (int i = 0; i < 4; ++i) if (w8Joaat(ped[i]) == hash) return i + 1;
    return -1;
}

// _SET_OBJECT_SCALE: only objects keep it, as only the object component has the field.
SIM_NATIVE(_0xCC3E4B57B7CE42AB) { ::truth::cannot("records"); if (e && e->kind == 3) e->ext["scale"] = asFloat(a[2]); }
SIM_NATIVE(SET_ENTITY_ALPHA) { if (e) e->ext["alpha"] = double(int32_t(a[2]) & 0xFF); }
SIM_NATIVE(GET_ENTITY_ALPHA) { r[0] = e ? uint64_t(e->ext.count("alpha") ? e->ext["alpha"] : 255) : 0; }
SIM_NATIVE(RESET_ENTITY_ALPHA) { if (e) e->ext.erase("alpha"); }
SIM_NATIVE(SET_ENTITY_COLLISION) { if (e) e->ext["collisionOff"] = a[2] ? 0 : 1; }
SIM_NATIVE(GET_ENTITY_COLLISION_DISABLED) { r[0] = e && e->ext.count("collisionOff") && e->ext["collisionOff"] != 0 ? 1 : 0; }
// Tint palettes belong to props: a vehicle or a ped keeps no tint, so a readback shows the request did not take.
SIM_NATIVE(SET_OBJECT_TINT_INDEX) { if (e && e->kind == 3) e->ext["tint"] = double(int32_t(a[2])); }
SIM_NATIVE(GET_OBJECT_TINT_INDEX) { r[0] = uint64_t(int64_t(e && e->ext.count("tint") ? int(e->ext["tint"]) : 0)); }
// Floats 0..1 per channel, as the game reads them (live: integers turned the light black).
SIM_NATIVE(_SET_LIGHTS_COLOR_FOR_ENTITY) {
    if (!e) return;
    auto ch = [&](uint64_t c) { float f; uint32_t u = uint32_t(c); std::memcpy(&f, &u, 4); return int32_t(std::lround(std::clamp(f, 0.0f, 1.0f) * 255)); };
    e->ext["lights"] = double((ch(a[2]) << 16) | (ch(a[3]) << 8) | ch(a[4]));
}
SIM_NATIVE(_0x81DAE8386FD92B07) { if (e) e->ext["materialSets"] += 1; }

SIM_NATIVE(GET_ENTITY_BONE_INDEX_BY_NAME) { r[0] = uint64_t(int64_t(w8Bone(e, uint32_t(a[2])))); }
SIM_NATIVE(GET_WORLD_POSITION_OF_ENTITY_BONE) { if (e) putVec(r, e->x, e->y, e->z + 0.1f * float(int32_t(a[2]))); }

// As the built-in attach (the offset scaled by the host's object scale), and it keeps the bone, the rotation as sent (radians) and the four flags.
SIM_NATIVE(ATTACH_ENTITY_TO_ENTITY) {
    Ent* target = find(a + 2);
    if (!e || !target || e->id == target->id) return;
    e->attachedTo = target->id;
    getVec(a + 5, e->attachOx, e->attachOy, e->attachOz);
    // As the game: the offset is multiplied by the host's object scale (live, Dec 2026).
    if (auto it = target->ext.find("scale"); it != target->ext.end()) {
        const float k = float(it->second);
        e->attachOx *= k; e->attachOy *= k; e->attachOz *= k;
    }
    float rx = 0, ry = 0, rz = 0;
    getVec(a + 7, rx, ry, rz);
    e->ext["attachRotRadX"] = rx;
    e->ext["attachRotRadY"] = ry;
    e->ext["attachRotRadZ"] = rz;
    e->ext["attachBone"] = double(int32_t(a[4]));
    e->ext["attachFlags"] = double((a[9] ? 1 : 0) | (a[10] ? 2 : 0) | (a[11] ? 4 : 0) | (a[12] ? 8 : 0));
    e->ext["attachRotOrder"] = double(int32_t(a[13]));
    e->x = target->x + e->attachOx;
    e->y = target->y + e->attachOy;
    e->z = target->z + e->attachOz;
}
SIM_NATIVE(IS_ENTITY_ATTACHED_TO_ENTITY) {
    const Ent* p = find(a + 2);
    r[0] = e && p && e->attachedTo == p->id ? 1 : 0;
}
// Degrees. An attached entity turns with its host (the host's heading is kept in radians here, as the addon sends).
SIM_NATIVE(GET_ENTITY_ROTATION) {
    if (!e) return;
    constexpr float kToDeg = 57.29577951308232f;
    if (e->attachedTo && g_world.count(e->attachedTo)) {
        const Ent& host = g_world[e->attachedTo];
        // The right wheel bones of a vehicle are turned half round about its length (live, Dec 2026: roll 3.142 on wheel_rf, 0 on wheel_lf).
        const int bone = int(e->ext["attachBone"]);
        if (host.kind == 2 && (bone == w8Bone(&host, w8Joaat("wheel_rf")) || bone == w8Bone(&host, w8Joaat("wheel_rr")))) {
            putVec(r, 0, 180, host.heading * kToDeg - float(e->ext["attachRotRadZ"]) * kToDeg);
            return;
        }
        putVec(r, float(e->ext["attachRotRadX"]) * kToDeg, float(e->ext["attachRotRadY"]) * kToDeg,
               host.heading * kToDeg + float(e->ext["attachRotRadZ"]) * kToDeg);
        return;
    }
    putVec(r, 0, 0, e->heading * kToDeg);
}
