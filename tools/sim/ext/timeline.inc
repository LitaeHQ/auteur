// The simulator's existing CREATE/SET/DESTROY cases own g_cams. Delay rendering one frame.
struct SimAngles { float pitch = 0, roll = 0, yaw = 0; bool explicitRot = false; bool ready = false; };
static std::map<int, SimAngles> cameraAngles;
SIM_FRAME(cameraReady) {
    for (auto& pair : g_cams) cameraAngles[pair.first].ready = true;
}
SIM_NATIVE(DOES_CAM_EXIST) { r[0] = g_cams.count(int(a[0])); }
SIM_NATIVE(IS_CAM_ACTIVE) { r[0] = g_cams.count(int(a[0])) && g_cams[int(a[0])].active; }
SIM_NATIVE(IS_CAM_RENDERING) {
    auto it = cameraAngles.find(int(a[0]));
    r[0] = g_scriptCamRendering && it != cameraAngles.end() && it->second.ready &&
           g_cams.count(int(a[0])) && g_cams[int(a[0])].active;
}
SIM_NATIVE(DESTROY_CAM) { g_cams.erase(int(a[0])); cameraAngles.erase(int(a[0])); }
SIM_NATIVE(GET_CAM_COORD) {
    if (g_cams.count(int(a[0]))) { auto& c = g_cams[int(a[0])]; putVec(r,c.px,c.py,c.pz); }
}
SIM_NATIVE(GET_CAM_FOV) { if (g_cams.count(int(a[0]))) putFloat(r,g_cams[int(a[0])].fov); }
SIM_NATIVE(SET_CAM_ROT) {
    auto& x = cameraAngles[int(a[0])];
    getVec(a+1,x.pitch,x.roll,x.yaw);
    x.explicitRot = true;
}
SIM_NATIVE(STOP_CAM_POINTING) {
    auto it = cameraAngles.find(int(a[0]));
    if (it != cameraAngles.end()) it->second.explicitRot = true;
}
static void simCamRotOf(int cid, uint64_t* r) {
    auto& c = g_cams[cid];
    auto& x = cameraAngles[cid];
    if (x.explicitRot) putVec(r,x.pitch,x.roll,x.yaw);
    else putVec(r,std::atan2(c.tz-c.pz,std::hypot(c.tx-c.px,c.ty-c.py)),0,std::atan2(c.px-c.tx,c.ty-c.py));
}
SIM_NATIVE(GET_CAM_ROT) {
    if (!g_cams.count(int(a[0]))) return;
    simCamRotOf(int(a[0]), r);
}
SIM_NATIVE(GET_FINAL_RENDERED_CAM_ROT) {
    for (const auto& pair : g_cams) {
        if (pair.second.active && g_scriptCamRendering) { simCamRotOf(pair.first, r); return; }
    }
    putVec(r, 0, 0, g_world[kPlayer].heading);
}
SIM_NATIVE(GET_FINAL_RENDERED_CAM_FOV) {
    for (const auto& pair : g_cams) {
        if (pair.second.active && g_scriptCamRendering) { putFloat(r, pair.second.fov); return; }
    }
    putFloat(r, 50.0f);
}
SIM_NATIVE(POINT_CAM_AT_COORD) {
    auto& c = g_cams[int(a[0])];
    getVec(a+1,c.tx,c.ty,c.tz);
    cameraAngles[int(a[0])].explicitRot = false;
}
static void simAim(const uint64_t* a, bool bone) {
    auto* target = find(a+1);
    if (!target) return;
    auto& c = g_cams[int(a[0])];
    getVec(a+(bone ? 4 : 3),c.tx,c.ty,c.tz);
    c.tx += target->x; c.ty += target->y; c.tz += target->z + (bone ? 0.7f : 0.f);
    cameraAngles[int(a[0])].explicitRot = false;
}
SIM_NATIVE(POINT_CAM_AT_ENTITY) { simAim(a,false); }
SIM_NATIVE(POINT_CAM_AT_PED_BONE) { simAim(a,true); }
SIM_NATIVE(GET_PED_BONE_COORDS) {
    float x,y,z;
    getVec(a+3,x,y,z);
    if (e) putVec(r,e->x+x,e->y+y,e->z+z+0.7f);
}
SIM_NATIVE(SET_ENTITY_ROTATION) {
    if (!e) return;
    float rx = 0, ry = 0, rz = 0;
    getVec(a+2, rx, ry, rz);
    e->heading = rz;
    e->ext["rotRadX"] = rx;
    e->ext["rotRadY"] = ry;
    e->ext["rotRadZ"] = rz;
}
