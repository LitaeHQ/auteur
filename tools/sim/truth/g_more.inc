// Small readings that decide what a script is told: the phone, the wanted score, the weather that is held, who sits in what,
// how fast and heavy a model is; and what a new person or vehicle does first: it stands on the floor, and has room.
namespace truth {
// ---- one that was just made ----
// A person stands on the floor under them, whatever height was given within a step of it. A vehicle where another stands comes beside it.
void arrives(Ent& e) {
    float g = 0;
    if (e.kind == 1 && simSupportBelow(e.x, e.y, e.z + 0.6f, g) && e.z < g + standsAt(e) + 0.4f) e.z = g + standsAt(e);
    if (e.kind == 1) for (int i = 0; i < 12; ++i) {
        const auto on = std::find_if(g_world.begin(), g_world.end(), [&](const auto& w) { return w.first != e.id && w.second.kind == 1 && !w.second.inVeh && std::hypot(w.second.x - e.x, w.second.y - e.y) < 0.5f && std::fabs(w.second.z - e.z) < 1.5f; });
        if (on == g_world.end()) return;
        e.x += std::cos(e.heading) * 1.2f; e.y += std::sin(e.heading) * 1.2f;
    }
    if (e.kind == 1 && mapOn() && e.health == 200) e.health = e.maxHealth = animal(e.model) ? 116 : 150;  // live, Dec 2026
    if (e.kind != 2) return;
    if (const Known* k = known(e.model); k && k->kind == 2) e.seats = std::max<int>(1, k->seats);
    const Box mine = boxOf(e);
    for (int i = 0; i < 12; ++i) {
        const Ent* on = nullptr;
        for (const auto& [id, o] : g_world) {
            if (id == e.id || o.kind != 2 || std::fabs(o.z - e.z) > 3) continue;
            const Box b = boxOf(o);
            float at[3];
            into(axesOf(e), o.x - e.x, o.y - e.y, 0, at);
            if (std::fabs(at[0]) < mine.hi[0] + b.hi[0] && std::fabs(at[1]) < mine.hi[1] + b.hi[1]) { on = &o; break; }
        }
        if (!on) return;
        const float step = std::max(6.2f, mine.hi[0] + boxOf(*on).hi[0] + 0.5f);
        e.x += std::cos(e.heading) * step; e.y += std::sin(e.heading) * step;
    }
}
SIM_NATIVE(GET_VEHICLE_MODEL_NUMBER_OF_SEATS) { const Known* k = known(a[0]); r[0] = k && k->kind == 2 ? std::max<int>(1, k->seats) : 4; }
SIM_NATIVE(GET_VEHICLE_ESTIMATED_MAX_SPEED) { if (e && e->kind == 2) putFloat(r, topSpeed(*e)); }

// ---- who, where, whether ----
SIM_NATIVE(IS_PED_IN_VEHICLE) { const Ent* v = find(a + 2); r[0] = e && v && e->inVeh == v->id; }
SIM_NATIVE(GET_ENTITY_TYPE) { if (e) r[0] = uint64_t(e->kind); }
SIM_NATIVE(GET_BLIP_FROM_ENTITY) { if (e) for (const auto& [id, b] : g_blips) if (b.entity == e->id) r[0] = id; }
SIM_NATIVE(IS_PED_RELOADING) { (void)a; r[0] = 0; }  // the magazine is full again at once here
SIM_NATIVE(GET_PLAYER_INDEX) { (void)a; r[0] = 0; }
SIM_NATIVE(GET_CLOCK_SECONDS) { (void)a; r[0] = uint64_t(g_clockAcc * 30); }
SIM_NATIVE(GET_ENTITY_CAN_BE_DAMAGED) { r[0] = e && !e->invincible; }
SIM_NATIVE(IS_CONTROL_JUST_PRESSED) {
    static std::unordered_map<uint32_t, uint64_t> down;  // the frame it was last seen held in
    const uint32_t c = uint32_t(a[1]);
    if (pressed(c) <= 0.5f) return;
    r[0] = g_frame - down[c] > 2;
    down[c] = g_frame;
}
SIM_NATIVE(GET_ENTITY_FORWARD_VECTOR) { if (e) { const Axes m = axesOf(*e); putVec(r, m.y[0], m.y[1], m.y[2]); } }
SIM_NATIVE(IS_PED_USING_ANY_SCENARIO) { r[0] = e && inScenario(*e); }
// A person goes to a scene of its own first, for nearly a second.
SIM_NATIVE(_IS_PED_COWERING) { r[0] = e && able(*e, mind(*e)) && mind(*e).task.what == Do::cower; }
SIM_NATIVE(_GET_PED_CURRENT_HELD_WEAPON) { if (e) r[0] = w2Current(e); }
SIM_NATIVE(_CLEAR_VEHICLE_TASKS) { if (e && e->kind == 2) { car(*e).way = Way::none; e->hasDest = e->wander = false; } }
SIM_NATIVE(SET_VEHICLE_ON_GROUND_PROPERLY) { float g = 0; if (e && e->kind == 2 && simSupportBelow(e->x, e->y, e->z + 1, g)) { e->z = g + kRide; r[0] = 1; } }
SIM_NATIVE(SET_SIREN_WITH_NO_DRIVER) { (void)a; }  // the siren runs here with nobody at the wheel anyway
SIM_NATIVE(IS_VEHICLE_SIREN_AUDIO_ON) { r[0] = e && e->kind == 2 && car(*e).siren && !car(*e).muted; }
SIM_NATIVE(SET_DRIVE_TASK_DRIVING_STYLE) { if (e) e->ext["drivingStyle"] = double(uint32_t(a[2])); }
std::map<std::pair<uint64_t, int>, bool> g_combat;
SIM_NATIVE(SET_PED_COMBAT_ATTRIBUTES) { if (e) g_combat[{e->id, int(int32_t(a[2]))}] = a[3] != 0; }
SIM_NATIVE(_GET_PED_COMBAT_ATTRIBUTE) { if (e) { const auto it = g_combat.find({e->id, int(int32_t(a[2]))}); r[0] = it != g_combat.end() && it->second; } }
// A wreck is dead with some of its health left.
SIM_NATIVE(IS_ENTITY_DEAD) { r[0] = e && (e->health <= 0 || e->ext.count("wreck")); }

// ---- the camera made with everything at once ----
SIM_NATIVE(CREATE_CAMERA_WITH_PARAMS) {
    const int id = g_nextCamId++;
    Cam c{};
    c.id = id; c.exists = true; c.active = a[6] != 0; c.fov = asFloat(a[5]);
    getVec(a + 1, c.px, c.py, c.pz);
    g_cams[id] = c;
    auto& turned = cameraAngles[id];
    getVec(a + 3, turned.pitch, turned.roll, turned.yaw);
    turned.explicitRot = true;
    r[0] = uint64_t(id);
}

// ---- the phone: -1 is away; the button brings it out, and "back" puts it away ----
int g_phone = -1;
double g_phoneAt = 0;
SIM_FRAME(phone) {
    static const uint32_t out = simJoaat("input_phone"), back = simJoaat("input_game_menu_cancel");
    static bool held = false;
    const bool a = pressed(out) > 0.5f, b = pressed(back) > 0.5f;
    const Ent* me = byId(kPlayer);
    if (me && !held && a && g_phone < 0 && able(*me, mind(*me))) { g_phone = 1; g_phoneAt = now(); }
    if (!held && b && g_phone >= 0 && now() - g_phoneAt > 300) g_phone = -1;
    if (me && (me->health <= 0 || lying(*me, mind(*me)))) g_phone = -1;
    held = a || b;
}
SIM_NATIVE(_GET_MOBILE_PHONE_STATE_FOR_PED) { r[0] = uint64_t(int64_t(e && e->id == kPlayer ? g_phone : -1)); }

// ---- the police: the score behind the stars, and how long nobody saw the player ----
SIM_NATIVE(GET_WANTED_SCORE) { (void)a; r[0] = uint64_t(wantedNow() * 200); }
SIM_NATIVE(IS_PLAYER_BEING_ARRESTED) { (void)a; for (const auto& [id, m] : g_minds) if (m.task.what == Do::arrest && m.task.who == kPlayer) r[0] = 1; }
SIM_NATIVE(_GET_TIME_SINCE_LAST_SEEN_BY_LAW) { (void)a; r[0] = uint64_t(g_seenAt ? std::max(0.0, now() - g_seenAt) : 0.0); }
}  // namespace truth
