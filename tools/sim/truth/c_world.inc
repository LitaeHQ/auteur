// The world around people: fires and explosions, the ways and the roads, the clock and the picture, the police.
namespace truth {
// ---- fire ----
struct Fire { float x, y, z; double to; };
std::vector<Fire> g_fires;
std::unordered_map<uint64_t, double> g_burning;  // entity -> until when
struct Bang { float x, y, z; int kind; double at; };
std::vector<Bang> g_bangs;
bool wet(float x, float y) { float water = NAN; simLayersAt(x, y, &water); return !std::isnan(water); }
void burnsAt(float x, float y, float z) { if (!wet(x, y)) g_fires.push_back({x, y, z, now() + 15000}); }
SIM_NATIVE(START_SCRIPT_FIRE) { float x, y, z; getVec(a, x, y, z); if (wet(x, y)) return; g_fires.push_back({x, y, z, now() + 25000}); r[0] = g_fires.size(); }
SIM_NATIVE(GET_NUMBER_OF_FIRES_IN_RANGE) {
    float x, y, z;
    getVec(a, x, y, z);
    for (const Fire& f : g_fires) if (std::hypot(f.x - x, f.y - y) <= asFloat(a[2])) ++r[0];
    for (const auto& [id, to] : g_burning) if (const Ent* b = byId(id)) if (std::hypot(b->x - x, b->y - y) <= asFloat(a[2])) r[0] += b->kind == 2 && to - now() < 10500 ? 2 : 1;  // a vehicle burns inside first, then it spreads
}
SIM_NATIVE(STOP_FIRE_IN_RANGE) {
    float x, y, z;
    getVec(a, x, y, z);
    const float R = asFloat(a[2]);
    g_fires.erase(std::remove_if(g_fires.begin(), g_fires.end(), [&](const Fire& f) { return std::hypot(f.x - x, f.y - y) <= R; }), g_fires.end());
}
SIM_NATIVE(START_ENTITY_FIRE) { if (e && !e->invincible && !wet(e->x, e->y)) { g_burning[e->id] = now() + 12000; r[0] = 1; } }
SIM_NATIVE(STOP_ENTITY_FIRE) { if (e) g_burning.erase(e->id); }
SIM_NATIVE(IS_ENTITY_ON_FIRE) { r[0] = e && g_burning.count(e->id); }
SIM_FRAME(fires) {
    const double t = now();
    g_fires.erase(std::remove_if(g_fires.begin(), g_fires.end(), [&](const Fire& f) { return t > f.to; }), g_fires.end());
    g_bangs.erase(std::remove_if(g_bangs.begin(), g_bangs.end(), [&](const Bang& b) { return t > b.at + 1200; }), g_bangs.end());
    static double tick = 0;
    if (t - tick < 500) return;
    tick = t;
    for (auto it = g_burning.begin(); it != g_burning.end();) {
        Ent* b = byId(it->first);
        if (!b || t > it->second) { it = g_burning.erase(it); continue; }
        if (b->kind == 1 && !b->invincible) { b->health -= 12; if (b->health <= 0) kill(*b); }
        if (b->kind == 2) car(*b).engineHealth -= 40;
        ++it;
    }
}
void goesOff(float x, float y, float z, int kind = 0) {
    g_bangs.push_back({x, y, z, kind, now()});
    for (auto& [id, p] : g_world) {
        const float d = std::hypot(p.x - x, p.y - y);
        // Who is near and not told to keep calm runs from it.
        if (mapOn() && d >= 12 && d < 40 && p.kind == 1 && p.id != kPlayer && !p.inVeh && !p.frozen && !p.blockingEvents && p.health > 0) { Task t; t.what = Do::flee; t.x = x; t.y = y; t.forMs = 12000; give(&p, 0, t); }
        if (p.id == kPlayer || p.invincible || d >= 12) continue;
        kill(p);
        if (p.kind == 2) { p.health = 0; p.ext["wreck"] = 1; Car& c = car(p); c.engineHealth = -4000; c.bodyHealth = 0; c.engine = false; g_burning[p.id] = now() + 10000; }
    }
}
SIM_NATIVE(ADD_EXPLOSION) { float x, y, z; getVec(a, x, y, z); goesOff(x, y, z, int(int32_t(a[2]))); }
SIM_NATIVE(EXPLODE_VEHICLE) { if (e) goesOff(e->x, e->y, e->z, 7); }
SIM_NATIVE(IS_EXPLOSION_IN_SPHERE) { float x, y, z; getVec(a + 1, x, y, z); for (const Bang& b : g_bangs) if ((int32_t(a[0]) < 0 || int32_t(a[0]) == b.kind) && std::hypot(b.x - x, b.y - y) <= asFloat(a[3])) r[0] = 1; }

// ---- the way on foot, and the roads ----
// The ground is open here: a way is a straight line, bent round nothing. Water has none.
struct Path { float x0, y0, x1, y1, z; double from; bool ok; };
std::map<int, Path> g_paths;
int g_nextPath = 1;
SIM_NATIVE(NAVMESH_REQUEST_PATH) {
    if (mapOn()) cannot("ways");
    Path p{};
    float z0, z1, g = 0;
    getVec(a + 2, p.x0, p.y0, z0); getVec(a + 4, p.x1, p.y1, z1);
    p.from = now();
    p.ok = !wet(p.x1, p.y1) && simSupportBelow(p.x1, p.y1, z1 + 2.0f, g) && std::fabs(g - z1) < 3;
    p.z = g;
    g_paths[g_nextPath] = p;
    r[0] = uint64_t(g_nextPath++);
}
SIM_NATIVE(_NAVMESH_REQUESTED_PATH_QUERY_STATUS) { auto it = g_paths.find(int(a[0])); if (it != g_paths.end()) r[0] = now() - it->second.from > 60 ? 1 : 2; }
SIM_NATIVE(_NAVMESH_REQUESTED_PATH_WAYPOINTS_FOUND) { auto it = g_paths.find(int(a[0])); r[0] = it != g_paths.end() && it->second.ok; }
SIM_NATIVE(_NAVMESH_REQUESTED_PATH_NUM_WAYPOINTS) { auto it = g_paths.find(int(a[0])); r[0] = it != g_paths.end() && it->second.ok ? 2 : 0; }
SIM_NATIVE(_NAVMESH_REQUESTED_PATH_WAYPOINT_BY_INDEX) { auto it = g_paths.find(int(a[0])); if (it != g_paths.end()) a[1] ? putVec(r, it->second.x1, it->second.y1, it->second.z) : putVec(r, it->second.x0, it->second.y0, it->second.z); }
SIM_NATIVE(_NAVMESH_CLEAR_REQUESTED_PATH) { g_paths.erase(int(a[0])); }
SIM_NATIVE(GET_CLOSEST_VEHICLE_NODE_WITH_HEADING) {
    float x, y, z;
    getVec(a, x, y, z);
    const RoadSpot s = roadBy(x, y, mapOn() ? 25 : 400, z);  // the game knows none further off (184 places, live)
    // The road markers have gaps: nothing here, but a road not far off, may well be a road in the game.
    if (!s.there) { if (mapOn() && roadBy(x, y, 120, z).there) cannot("roads"); return; }
    if (a[2]) mapOn() ? putVec(reinterpret_cast<uint64_t*>(a[2]), s.nx, s.ny, s.nz) : putVec(reinterpret_cast<uint64_t*>(a[2]), s.x, s.y, s.z);
    if (a[3]) {  // of the two ways a road runs the game nearly always names the one between south and north by way of the east (180 to 360, live)
        const float turned = std::fmod(s.heading + 4 * kPi, 2 * kPi);
        *reinterpret_cast<float*>(a[3]) = mapOn() && turned < kPi ? turned + kPi : s.heading;
    }
    r[0] = 1;
}
SIM_NATIVE(IS_POINT_ON_ROAD) { float x, y, z; getVec(a, x, y, z); r[0] = onRoad(x, y); }

// ---- clock and picture ----
bool g_weatherHeld = false, g_weatherForced = false;
// Of rain the game shows the variant AM_RAIN, and that name is what it reads back.
uint32_t shownAs(uint32_t weather) { return weather == simJoaat("rain") ? simJoaat("am_rain") : weather; }
// The game goes on naming the old weather while the new one comes, and names the new one when it is there (scene_state.mjs).
double g_weatherAt = 0;
SIM_NATIVE(SET_WEATHER_TYPE) {
    const bool slow = a[3] != 0 && asFloat(a[4]) > 0;
    tlWeatherNext = uint32_t(a[0]);
    g_weatherForced = true;
    if (slow) g_weatherAt = now() + asFloat(a[4]) * 1000; else { g_weatherAt = 0; tlWeatherPrev = tlWeatherNext; }
}
SIM_NATIVE(CLEAR_WEATHER_TYPE_PERSIST) { g_weatherForced = g_weatherHeld = false; }
// The engine lets go of a weather that is held, without a native (weather_hold.cpp): here every AUTEUR_SIM_WEATHER_DROP milliseconds.
SIM_FRAME(weatherDrop) {
    static const double every = [] { char s[16] = ""; GetEnvironmentVariableA("AUTEUR_SIM_WEATHER_DROP", s, sizeof s); return std::atof(s); }();
    static double next = now() + every;
    if (!every || now() < next) return;
    next = now() + every;
    g_weatherForced = g_weatherHeld = false;
    tlWeatherPrev = tlWeatherNext = simJoaat("clouds");
}
SIM_FRAME(weather) { if (g_weatherAt && now() >= g_weatherAt) { g_weatherAt = 0; tlWeatherPrev = tlWeatherNext; } }
SIM_NATIVE(GET_PREV_WEATHER_TYPE_HASH_NAME) { (void)a; r[0] = shownAs(tlWeatherPrev); }
SIM_NATIVE(GET_NEXT_WEATHER_TYPE_HASH_NAME) { (void)a; r[0] = shownAs(g_weatherAt ? tlWeatherPrev : tlWeatherNext); }
SIM_NATIVE(_SET_WEATHER_TYPE_FROZEN) { g_weatherHeld = a[0] != 0; }
SIM_NATIVE(IS_SCREEN_FADED_IN) { (void)a; r[0] = 1; }
SIM_NATIVE(PAUSE_CLOCK) { g_clockHeld = a[0] != 0; }
SIM_NATIVE(SET_TIME_SCALE) { g_timeScale = std::max(0.0f, std::min(1.0f, asFloat(a[0]))); }
SIM_NATIVE(_GET_SCRIPT_TIME_SCALE) { (void)a; putFloat(r, float(g_timeScale)); }
SIM_NATIVE(GET_GAME_TIMER) { (void)a; r[0] = uint64_t(g_gameMs); }
SIM_NATIVE(GET_FRAME_COUNT) { (void)a; r[0] = g_frame; }
SIM_NATIVE(GET_FRAME_TIME) { (void)a; putFloat(r, float(0.0083 * g_timeScale)); }
SIM_NATIVE(DELETE_OBJECT) {
    auto* ref = reinterpret_cast<uint64_t*>(a[0]);
    if (Ent* o = find(ref); o && o->kind == 3) { for (auto& [id, x] : g_world) if (x.attachedTo == o->id) x.attachedTo = 0; g_world.erase(ref[0]); ref[0] = ref[1] = 0; }
}

// ---- the camera behind the player ----
float g_lookYaw = 0, g_lookUp = 0;
SIM_NATIVE(GET_GAMEPLAY_CAM_RELATIVE_HEADING) { (void)a; putFloat(r, g_lookYaw); }
SIM_NATIVE(GET_GAMEPLAY_CAM_RELATIVE_PITCH) { (void)a; putFloat(r, g_lookUp); }
SIM_NATIVE(_CAM_SET_GAMEPLAY_RELATIVE_HEADING_AND_PITCH) { g_lookYaw = asFloat(a[0]); g_lookUp = asFloat(a[1]); }
SIM_NATIVE(_RESET_GAMEPLAY_CAM_HEADING_AND_PITCH) { (void)a; g_lookYaw = g_lookUp = 0; }
SIM_NATIVE(IS_GAMEPLAY_CAM_RENDERING) { (void)a; r[0] = !g_scriptCamRendering; }

// ---- the police ----
int g_mostStars = 6;
bool g_policeIgnore = false;
double g_seenAt = 0;  // when one of them last saw a wanted player
SIM_NATIVE(SET_MAX_WANTED_LEVEL) { g_mostStars = std::max(0, std::min(6, int(int32_t(a[0])))); }
SIM_NATIVE(GET_MAX_WANTED_LEVEL) { (void)a; r[0] = uint64_t(g_mostStars); }
SIM_NATIVE(SET_POLICE_IGNORE_PLAYER) { g_policeIgnore = a[2] != 0; }

// ---- controls ----
void shootAhead(Ent& e);  // d_weapons.inc
struct Press { float value; uint64_t frame; };
std::unordered_map<uint32_t, Press> g_press;
SIM_NATIVE(SET_CONTROL_VALUE_NEXT_FRAME) { g_press[uint32_t(a[1])] = {asFloat(a[2]), g_frame}; r[0] = 1; }
float pressed(uint32_t control);
float anyOf(std::initializer_list<uint32_t> controls) { float most = 0; for (uint32_t c : controls) if (std::fabs(pressed(c)) > std::fabs(most)) most = pressed(c); return most; }
float pressed(uint32_t control) { auto it = g_press.find(control); return it != g_press.end() && g_frame - it->second.frame <= 1 ? it->second.value : 0.0f; }
SIM_NATIVE(GET_CONTROL_NORMAL) { putFloat(r, pressed(uint32_t(a[1]))); }
SIM_NATIVE(IS_CONTROL_PRESSED) { r[0] = pressed(uint32_t(a[1])) > 0.5f; }
// The player walks and drives by the controls that are held.
SIM_FRAME(controls) {
    Ent* me = byId(kPlayer);
    if (!me || g_press.empty()) return;
    static const uint32_t up = simJoaat("input_move_up_only"), down = simJoaat("input_move_down_only"), ud = simJoaat("input_move_ud"), lr = simJoaat("input_move_lr"), sprint = simJoaat("input_sprint"),
                          steer = simJoaat("input_veh_move_lr"), steerBoat = simJoaat("input_veh_boat_turn_lr"), hand = simJoaat("input_veh_handbrake"), out = simJoaat("input_veh_exit"), in = simJoaat("input_enter"), duck = simJoaat("input_duck"), fire = simJoaat("input_attack"), aim = simJoaat("input_aim"), jump = simJoaat("input_jump");
    // What is told once a press, and not for as long as it is held.
    static std::unordered_map<uint32_t, bool> held;
    const auto once = [&](uint32_t c) { const bool now = pressed(c) > 0.5f, was = held[c]; held[c] = now; return now && !was; };
    const bool wantsOut = once(out), wantsIn = once(in), ducks = once(duck), fires = once(fire);
    if (me->inVeh && wantsOut) { Task t; t.what = Do::leave; order(*me, t); }
    static const auto gas = {simJoaat("input_veh_accelerate"), simJoaat("input_veh_car_accelerate"), simJoaat("input_veh_boat_accelerate"), simJoaat("input_veh_pushbike_pedal"), simJoaat("input_veh_fly_throttle_up"), simJoaat("input_veh_plane_throttle_up")},
                      brake = {simJoaat("input_veh_brake"), simJoaat("input_veh_car_brake"), simJoaat("input_veh_boat_brake"), simJoaat("input_veh_pushbike_rear_brake"), simJoaat("input_veh_fly_throttle_down"), simJoaat("input_veh_plane_throttle_down")};
    if (Ent* v = byId(me->inVeh); v && me->seat == -1 && !v->frozen) {
        Car& c = car(*v);
        const float g = anyOf(gas), b = anyOf(brake), s = anyOf({steer, steerBoat});
        if (pressed(hand) > 0.5f && std::fabs(v->speed) > 0) v->speed -= std::copysign(std::min(std::fabs(v->speed), float(9 * dt)), v->speed);
        if (g || b) { c.way = Way::none; c.engine = true; v->speed = std::max(-10.0f, std::min(topSpeed(*v), v->speed + (g * 7.0f - b * 11.0f) * float(dt))); }
        if (s && std::fabs(v->speed) > 0.5f) v->heading -= s * 0.9f * float(dt);
        return;
    }
    Mind& m = mind(*me);
    if (me->frozen || !able(*me, m)) return;
    if (ducks) m.crouch = !m.crouch;
    if (wantsIn) {
        Ent* at = nullptr; float best = 6;
        for (auto& [id, v] : g_world) if (v.kind == 2 && std::hypot(v.x - me->x, v.y - me->y) < best) { best = std::hypot(v.x - me->x, v.y - me->y); at = &v; }
        if (at) { Task t; t.what = Do::enter; t.who = at->id; t.pace = kPace[2]; order(*me, t); }
    }
    if (fires && gunInHand(me)) shootAhead(*me);
    if (pressed(aim) > 0.5f) m.aimTo = now() + 60;
    const float ahead = pressed(up) - pressed(down) - pressed(ud), side = pressed(lr);
    if (std::fabs(ahead) + std::fabs(side) > 0.2f) walk(*me, m, me->x + side * 5, me->y + ahead * 5, 0.5f, pressed(sprint) > 0.5f ? kPace[3] : kPace[2], dt);
    if (pressed(jump) > 0.5f && m.task.what != Do::jump) { Task t; t.what = Do::jump; order(*me, t); }
}
}  // namespace truth
