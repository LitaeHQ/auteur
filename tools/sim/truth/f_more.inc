// The camera that looks where it is turned, ropes, streets with names, traffic and walkers that come back, police who remember.
namespace truth {
// ---- the camera: a script's own while one renders, else the game's behind the player or in their eyes ----
int g_view = 1;  // 0 third person, 2 first, 1 what it has when nobody asked for one (cam.view() then names none, as live); ViceHook's cameraViewModeSet (hook.h) changes it
struct View { float x = 0, y = 0, z = 0, pitch = 0, yaw = 0, fov = 50; };
View viewOf(int id) {
    const Cam& c = g_cams[id];
    uint64_t r[2] = {};
    simCamRotOf(id, r);
    View v;
    float roll = 0;
    getVec(r, v.pitch, roll, v.yaw);
    v.x = c.px; v.y = c.py; v.z = c.pz; v.fov = c.fov;
    return v;
}
View viewNow() {
    if (g_scriptCamRendering) for (const auto& [id, c] : g_cams) if (c.active) return viewOf(id);
    View v;
    const Ent& me = g_world[kPlayer];
    v.yaw = me.heading + g_lookYaw; v.pitch = g_lookUp;
    const float back = g_view == 2 ? -0.1f : me.inVeh ? 5.5f : 3.0f;
    v.x = me.x + std::sin(v.yaw) * back; v.y = me.y - std::cos(v.yaw) * back; v.z = me.z + (g_view == 2 ? 0.66f : 1.5f);
    return v;
}
// Where a place stands in the picture, 0 to 1 from the top left; false when it is behind the camera or off the picture.
bool inPicture(const View& v, float x, float y, float z, float& sx, float& sy) {
    const float dx = x - v.x, dy = y - v.y, dz = z - v.z, cy = std::cos(v.yaw), sn = std::sin(v.yaw), cp = std::cos(v.pitch), sp = std::sin(v.pitch);
    const float right = dx * cy + dy * sn, flat = -dx * sn + dy * cy, ahead = flat * cp + dz * sp, up = -flat * sp + dz * cp;
    sx = sy = -1;
    if (ahead <= 0.05f) return false;
    const float t = std::tan(v.fov * kPi / 360);
    sx = 0.5f + right / (ahead * t * (16.0f / 9.0f)) * 0.5f;
    sy = 0.5f - up / (ahead * t) * 0.5f;
    return sx >= 0 && sx <= 1 && sy >= 0 && sy <= 1;
}
SIM_NATIVE(GET_SCREEN_COORD_FROM_WORLD_COORD) {
    float x, y, z, sx, sy;
    getVec(a, x, y, z);
    r[0] = inPicture(viewNow(), x, y, z, sx, sy);
    if (a[2]) *reinterpret_cast<float*>(a[2]) = sx;
    if (a[3]) *reinterpret_cast<float*>(a[3]) = sy;
}
SIM_NATIVE(IS_ENTITY_ON_SCREEN) {
    if (!e || !e->visible) return;
    float sx, sy;
    const View v = viewNow();
    const Box b = boxOf(*e);
    for (const float h : {(b.lo[2] + b.hi[2]) / 2, b.hi[2], b.lo[2]}) if (inPicture(v, e->x, e->y, e->z + h, sx, sy)) r[0] = 1;
}
SIM_NATIVE(GET_FINAL_RENDERED_CAM_COORD) { (void)a; const View v = viewNow(); putVec(r, v.x, v.y, v.z); }
SIM_NATIVE(GET_GAMEPLAY_CAM_COORD) { (void)a; const bool was = g_scriptCamRendering; g_scriptCamRendering = false; const View v = viewNow(); g_scriptCamRendering = was; putVec(r, v.x, v.y, v.z); }
SIM_NATIVE(GET_GAMEPLAY_CAM_ROT) { (void)a; const bool was = g_scriptCamRendering; g_scriptCamRendering = false; const View v = viewNow(); g_scriptCamRendering = was; putVec(r, v.pitch, 0, v.yaw); }
SIM_NATIVE(GET_FINAL_RENDERED_CAM_ROT) { (void)a; const View v = viewNow(); putVec(r, v.pitch, 0, v.yaw); }
SIM_NATIVE(GET_FINAL_RENDERED_CAM_FOV) { (void)a; putFloat(r, viewNow().fov); }

// ---- streets: every road has a name of its own ----
SIM_NATIVE(GET_STREET_NAME_AT_COORD) {
    float x, y, z;
    getVec(a, x, y, z);
    const RoadSpot s = roadBy(x, y, 60);
    if (a[2]) *reinterpret_cast<uint32_t*>(a[2]) = s.there && s.away < 30 ? simJoaat(("sim_street_" + std::to_string(roadNumber(s))).c_str()) : 0;
    if (!a[3]) return;
    // The street that crosses it there: a road within 30 m that runs another way.
    RoadSpot over;
    over.away = 30;
    if (s.there && mapOn()) roadsMap().around(x, y, 30, [&](const RoadRow& p, uint32_t) {
        const float d = std::hypot(p.x - x, p.y - y), turn = std::fabs(std::sin(p.heading - s.heading));
        if (turn > 0.6f && d < over.away) over = {true, p.x, p.y, p.z, p.heading, d, 0, 0, 0, p.street};
    });
    *reinterpret_cast<uint32_t*>(a[3]) = over.there ? simJoaat(("sim_street_" + std::to_string(roadNumber(over))).c_str()) : 0;
}

// ---- ropes: they hold what hangs on them within their length, and are cut ----
struct RopeEnd { bool tied = false; uint64_t on = 0; int bone = 0; float x = 0, y = 0, z = 0; };
struct Rope { float lengthM = 1, to = 1, speed = 0; RopeEnd end[2]; bool broken = false; };
std::map<uint64_t, Rope> g_ropes;
bool endAt(const RopeEnd& t, float& x, float& y, float& z) {
    if (!t.on) { x = t.x; y = t.y; z = t.z; return t.tied; }
    const Ent* o = byId(t.on);
    if (!o) return false;
    if (t.bone) { bonePlace(*o, t.bone, x, y, z); return t.tied; }
    outOf(*o, t.x, t.y, t.z, x, y, z);
    return t.tied;
}
Rope* rope(const Ent* e) { if (!e) return nullptr; const auto it = g_ropes.find(e->id); return it == g_ropes.end() ? nullptr : &it->second; }
SIM_NATIVE(_ROPE_CREATE) {
    if (!a[0]) return;
    const auto* p = reinterpret_cast<const uint8_t*>(a[0]);
    const uint8_t* ends;
    Rope n;
    memcpy(&ends, p + 0x08, 8); memcpy(&n.lengthM, p + 0x14, 4);
    n.to = n.lengthM;
    for (int i = 0; ends && i < 2; ++i) {
        const uint8_t* q = ends + 40 + i * 224;  // the entries of a list start 40 bytes on (mcp/natives.mjs)
        uint64_t who[2]; uint32_t flags;
        RopeEnd& t = n.end[i];
        t.tied = true;
        memcpy(who, q + 0x80, 16); memcpy(&t.x, q + 0xB0, 12); memcpy(&flags, q + 0xD0, 4);
        if (flags & 1) { const Ent* o = find(who); if (!o) return; t.on = o->id; }
        if (flags & 0x100) memcpy(&t.bone, q + 0x90, 4);
    }
    float x = 0, y = 0, z = 0;
    endAt(n.end[0], x, y, z);
    Ent& e2 = make(3, simJoaat("rope"), x, y, z);
    e2.frozen = true;
    g_ropes[e2.id] = n;
    putEnt(r, &e2);
}
SIM_NATIVE(_ROPE_IS_BROKEN) { if (const Rope* p = rope(e)) r[0] = p->broken; }
SIM_NATIVE(_ROPE_IS_ATTACHED_TO_ENTITY) { const Ent* o = find(a + 2); if (const Rope* p = rope(e); p && o) for (const RopeEnd& t : p->end) if (t.tied && t.on == o->id) r[0] = 1; }
SIM_NATIVE(_ROPE_RELEASE_ENTITY) { const Ent* o = find(a + 2); if (Rope* p = rope(e); p && o) for (RopeEnd& t : p->end) if (t.on == o->id) t.tied = false; }
SIM_NATIVE(_ROPE_RELEASE_FROM_END) { if (Rope* p = rope(e); p && a[2] < 2) p->end[a[2]].tied = false; }
SIM_NATIVE(_ROPE_SET_LENGTH) {
    Rope* p = rope(e);
    if (!p || !a[2]) return;
    const auto* q = reinterpret_cast<const uint8_t*>(a[2]);
    memcpy(&p->to, q, 4); memcpy(&p->speed, q + 0x1C, 4);
    if (!(p->speed > 0)) p->lengthM = p->to;
}
SIM_NATIVE(_ROPE_BREAK) {
    Rope* p = rope(e);
    if (!p || p->broken || !a[2]) return;
    float at;
    memcpy(&at, reinterpret_cast<const void*>(a[2]), 4);
    Rope rest = *p;
    rest.end[0].tied = false; rest.lengthM = rest.to = std::max(0.1f, p->lengthM - at);
    p->broken = true; p->end[1].tied = false; p->lengthM = p->to = at;
    const float x = e->x, y = e->y, z = e->z;
    Ent& piece = make(3, simJoaat("rope"), x, y, z);
    piece.frozen = true;
    g_ropes[piece.id] = rest;
    putEnt(r, &piece);
}
SIM_FRAME(ropes) {
    for (auto it = g_ropes.begin(); it != g_ropes.end();) it = byId(it->first) ? std::next(it) : g_ropes.erase(it);
    for (auto& [id, p] : g_ropes) {
        if (p.speed > 0) { const float most = p.speed * float(dt); p.lengthM += std::max(-most, std::min(most, p.to - p.lengthM)); }
        float x0, y0, z0, x1, y1, z1;
        if (p.broken || !endAt(p.end[0], x0, y0, z0) || !endAt(p.end[1], x1, y1, z1)) continue;
        const float dx = x0 - x1, dy = y0 - y1, dz = z0 - z1, d = std::sqrt(dx * dx + dy * dy + dz * dz);
        Ent* load = byId(p.end[1].on);
        float k = d > p.lengthM && d > 0.01f ? (d - p.lengthM) / d : 0;
        if (!load || load->frozen || load->id == kPlayer) { load = byId(p.end[0].on); k = -k; }  // the other end holds, so this one comes
        if (!k || !load || load->frozen) continue;
        load->x += dx * k; load->y += dy * k; load->z += dz * k;
        if (load->kind == 2) { Car& c = car(*load); c.vz = 0; c.handbrake = false; }
        if (load->kind == 3) load->ext["awake"] = 1;
        for (auto& [pid, who] : g_world) if (who.inVeh == load->id) { who.x = load->x; who.y = load->y; who.z = load->z; }
    }
}

// ---- traffic and walkers: what was cleared comes back at the usual density, and what is far behind is gone ----
// Only up to what the world starts with, on the roads and out of sight, one at a time.
bool ordinary(const Ent& e) { return e.ext.count("ambient") && !e.mission && !e.ext.count("byItself"); }
bool g_roadsOff = false;
SIM_NATIVE(DISABLE_AMBIENT_ROAD_POPULATION) { (void)a; g_roadsOff = true; }
SIM_NATIVE(ENABLE_AMBIENT_ROAD_POPULATION) { (void)a; g_roadsOff = false; }
SIM_NATIVE(_CLEAR_AMBIENT_ROAD_POPULATION) {
    (void)a;
    std::vector<uint64_t> gone;
    for (const auto& [id, o] : g_world) if (ordinary(o) && (o.kind == 2 || o.inVeh)) gone.push_back(id);
    for (uint64_t id : gone) if (const Ent* me = byId(kPlayer); me && me->inVeh != id) g_world.erase(id);
}
SIM_NATIVE(GET_ENTITY_POPULATION_TYPE) { if (e) r[0] = e->ext.count("byItself") ? 5 : ordinary(*e) ? 6 : 8; }  // 5 runs by itself or stands at its place, 6 ordinary traffic, 8 made by a script (law.mjs measured them)
// On the real map the game keeps about a hundred people and forty vehicles round the player, nearly all of them standing
// (four places measured: 8 people within 40 m, 30 within 80, and as many parked cars as there is road).
void crowdRound() {
    const Ent* me = byId(kPlayer);
    if (!me || !mapOn() || g_stageMotionFixture) return;
    const float px = me->x, py = me->y, pz = me->z;
    for (int i = 0; i < 106; ++i) {
        const bool rides = i < 18;
        const float way = float(i) * 2.399f, off = rides ? 34 + float(i) * 11 : i < 48 ? 20 + float(i - 18) * 2.1f : 80 + float(i - 48) * 5;
        float x = px + std::cos(way) * off, y = py + std::sin(way) * off, g = 5;
        if (rides) { const RoadSpot s = roadBy(x, y, 60); if (!s.there) continue; x = s.x + std::cos(s.heading) * 9; y = s.y + std::sin(s.heading) * 9; }
        if (wet(x, y) || std::hypot(x - px, y - py) < 9 || !simSupportBelow(x, y, pz + 8, g)) continue;
        Ent& o = rides ? make(2, modelKey(i % 2 ? "bison" : "granger"), x, y, g + kRide, way) : make(1, modelKey(i % 2 ? "a_f_y_genpop_01" : "a_m_m_genpop_02"), x, y, g + 1, way);
        o.ext["ambient"] = 1;
        if (rides) { o.seats = 6; if (i % 3) o.ext["byItself"] = 1; }
    }
}
SIM_FRAME(streets) {
    static bool first = true;
    static double next = 0;
    static size_t cars0 = 0, people0 = 0;
    static float turnAt = 0;
    if (first) {
        first = false;
        crowdRound();
        for (auto& [id, o] : g_world) if (id != kPlayer) { o.ext["ambient"] = 1; if (o.kind == 2) cars0 += ordinary(o); else if (o.kind == 1 && !o.inVeh) ++people0; }
        if (mapOn()) cars0 = std::max(cars0, size_t(16));  // more than twelve drive about in a town
        return;
    }
    if (now() < next) return;
    next = now() + 200;
    const Ent* me = byId(kPlayer);
    if (!me || !cars0) return;
    static float fromX = me->x, fromY = me->y;
    const bool jumped = std::hypot(me->x - fromX, me->y - fromY) > 150;  // another part of the map: it has its own people
    fromX = me->x; fromY = me->y;
    size_t cars = 0, people = 0;
    std::vector<uint64_t> gone;
    for (const auto& [id, o] : g_world) {
        if ((!ordinary(o) && !(o.ext.count("byItself") && !o.mission)) || id == me->inVeh) continue;
        if (std::hypot(o.x - me->x, o.y - me->y) > 420) { gone.push_back(id); continue; }
        if (o.kind == 2) cars += ordinary(o); else if (o.kind == 1 && !o.inVeh) ++people;
    }
    for (uint64_t id : gone) g_world.erase(id);
    if (jumped && mapOn() && people < 40 && std::min({densityNow(0), densityNow(1), densityNow(3)}) > 0.5f) { crowdRound(); return; }
    turnAt += 2.4f;
    const float px = me->x, py = me->y;
    float x = px + std::cos(turnAt) * 130, y = py + std::sin(turnAt) * 130;
    float g = 5;
    const RoadSpot road = roadBy(x, y, 200);
    if (!g_roadsOff && road.there && double(cars) < double(cars0) * std::min(1.0f, densityNow(3)) && !wet(road.x, road.y) && simSupportBelow(road.x, road.y, road.z + 1, g)) {
        Ent& v = make(2, modelKey(cars % 2 ? "bison" : "granger"), road.x, road.y, g + kRide, road.heading + (cars % 4 < 2 ? 0 : kPi));
        v.seats = 4; v.wander = true; v.speed = 9; v.ext["ambient"] = 1;
        const uint64_t id = v.id;
        Ent& d = make(1, modelKey("a_m_y_genpop_01"), v.x, v.y, v.z);
        d.inVeh = id; d.seat = -1; d.ext["ambient"] = 1;
    }
    if (mapOn()) {  // people come back out of sight, near and far
        const float far_ = 90 + std::fmod(turnAt * 37, 220.0f), w = turnAt * 1.7f;
        x = 2 * (px + std::cos(w) * far_) - px; y = py + std::sin(w) * far_;
    }
    if (double(people) < double(people0) * std::min({1.0f, densityNow(0), densityNow(1), densityNow(5)}) && !wet(x * 0.5f + px * 0.5f, y) && simSupportBelow(x * 0.5f + px * 0.5f, y, me->z + 60, g))
        make(1, modelKey(people % 2 ? "a_f_y_genpop_01" : "a_m_m_genpop_02"), x * 0.5f + px * 0.5f, y, g + 1).ext["ambient"] = 1;
}

// ---- what the police know of the player: whoever of them sees a wanted player remembers it until they are absolved ----
bool g_knownFace = false, g_knownCar = false;
bool officer(const Ent& e) {
    static const std::unordered_set<uint64_t> models = {modelKey("s_m_x_vb_policeambient_00"), modelKey("s_f_x_vb_policeambient_00"), modelKey("s_m_y_cop_01")};
    const Known* k = known(e.model);
    return e.kind == 1 && e.health > 0 && ((k && k->kind == 1 && (k->sort & 4)) || models.count(e.model) || sideOf(e) == simJoaat("cop"));
}
int wantedNow() {  // the level lives in a file (ext/coord.inc), looked at five times a second
    static int level = 0; static double at = 0;
    if (now() - at > 200) { at = now(); uint64_t none[8] = {}, r[2] = {}; simNative_GET_PLAYER_WANTED_LEVEL(none, r, 0, nullptr); level = int(r[0]); }
    return level;
}
// Stars that were just given come with a look at the player that is forgotten within two seconds, when nobody sees them.
double g_rumourTo = 0;
SIM_FRAME(lawSees) {
    static double since = 0;
    static int stars = 0;
    if (wantedNow() > stars) g_rumourTo = now() + 2000;
    stars = wantedNow();
    const Ent* me = byId(kPlayer);
    bool seen = false;
    if (me && wantedNow() > 0) for (const auto& [id, o] : g_world) if (officer(o) && std::hypot(o.x - me->x, o.y - me->y) < 60) seen = true;
    if (!seen) { since = 0; return; }
    if (!since) since = now();
    g_seenAt = now();
    if (now() - since > 1200) { g_knownFace = true; g_knownCar = g_knownCar || me->inVeh != 0; }
}
SIM_NATIVE(_GET_RECOGNITION_STATE_FOR_PED_IDENTITY) { (void)a; r[0] = g_knownFace || now() < g_rumourTo ? 2 : 1; }
SIM_NATIVE(_GET_RECOGNITION_STATE_FOR_PED_APPEARANCE) { (void)a; r[0] = g_knownFace || now() < g_rumourTo ? 2 : 1; }
SIM_NATIVE(_GET_RECOGNITION_STATE_FOR_PED_VEHICLE) { (void)a; r[0] = g_knownCar ? 2 : 1; }
SIM_NATIVE(_ABSOLVE_PED_CRIMES) { (void)a; g_incident = -1; g_knownFace = g_knownCar = false; g_rumourTo = 0; }
}  // namespace truth
