// Screen projection, shape tests and scripted-animation play state, for mcp/lang/modules/spatial.mjs and layers.mjs.
// Deterministic: the camera is the one GET_FINAL_RENDERED_CAM_COORD reports when no script camera renders (3 m south
// of the player, 1.5 m up, looking north, 50 degrees vertical field of view, 16:9); a script camera that renders is
// used at its position, still looking north. Shape tests never hit. A scripted anim's phase runs 0..1 over 4 s, looping.

static void simCamPos(float& x, float& y, float& z) {
    for (const auto& [cid, c] : g_cams)
        if (c.active && g_scriptCamRendering) { x = c.px; y = c.py; z = c.pz; return; }
    const Ent& me = g_world[kPlayer];
    x = me.x; y = me.y - 3.0f; z = me.z + 1.5f;
}
// Projects a world point; false when behind the camera or off the frame. sx, sy in 0..1 from the top left.
static bool simProject(float wx, float wy, float wz, float& sx, float& sy) {
    float cx, cy, cz;
    simCamPos(cx, cy, cz);
    const float fwd = wy - cy;
    if (fwd <= 0.05f) { sx = sy = -1.0f; return false; }
    const float t = 0.46630766f;  // tan(25 degrees)
    sx = 0.5f + (wx - cx) / (fwd * t * (16.0f / 9.0f)) * 0.5f;
    sy = 0.5f - (wz - cz) / (fwd * t) * 0.5f;
    return sx >= 0 && sx <= 1 && sy >= 0 && sy <= 1;
}

SIM_NATIVE(GET_SCREEN_COORD_FROM_WORLD_COORD) {
    float x, y, z, sx, sy;
    getVec(a, x, y, z);
    const bool on = simProject(x, y, z, sx, sy);
    if (auto* px = reinterpret_cast<float*>(a[2])) *px = sx;
    if (auto* py = reinterpret_cast<float*>(a[3])) *py = sy;
    r[0] = on ? 1 : 0;
}
SIM_NATIVE(IS_ENTITY_ON_SCREEN) {
    float sx, sy;
    r[0] = e && e->visible && simProject(e->x, e->y, e->z, sx, sy) ? 1 : 0;
}

static int g_simShapeTests = 0;
SIM_NATIVE(START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE) { r[0] = uint64_t(++g_simShapeTests); }
SIM_NATIVE(START_SHAPE_TEST_LOS_PROBE) { r[0] = uint64_t(++g_simShapeTests); }
// Ready (2), and nothing hit: the hit flag and the hit entity are left 0.
SIM_NATIVE(GET_SHAPE_TEST_RESULT) {
    if (auto* hit = reinterpret_cast<int32_t*>(a[1])) *hit = 0;
    r[0] = a[0] != 0 && int(a[0]) <= g_simShapeTests ? 2 : 0;
}

// Scripted animation: PLAY_ENTITY_SCRIPTED_ANIM's second argument is the game's own struct, so the sim does not read
// which clip it names: the entity plays "a clip", and IS_ENTITY_PLAYING_ANIM / GET_ENTITY_ANIM_CURRENT_TIME answer
// for any dict and clip while it plays.
SIM_NATIVE(PLAY_ENTITY_SCRIPTED_ANIM) {
    if (!e) return;
    e->ext["animPlaying"] = 1;
    e->ext["animStart"] = simNowMs();
    r[0] = 1;
}
SIM_NATIVE(IS_ENTITY_PLAYING_ANIM) {
    r[0] = e && e->ext.count("animPlaying") && e->ext["animPlaying"] != 0 ? 1 : 0;
}
SIM_NATIVE(GET_ENTITY_ANIM_CURRENT_TIME) {
    if (!e || !e->ext.count("animPlaying") || e->ext["animPlaying"] == 0) { putFloat(r, 0.0f); return; }
    const double t = (simNowMs() - e->ext["animStart"]) / 4000.0;
    putFloat(r, float(t - std::floor(t)));
}
SIM_NATIVE(STOP_ANIM_TASK) { if (e) e->ext["animPlaying"] = 0; }
SIM_NATIVE(STOP_ENTITY_ANIM) { if (e) e->ext["animPlaying"] = 0; }
