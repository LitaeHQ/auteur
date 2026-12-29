// Vehicles over time: they pull away, turn towards where they are sent, brake before it and roll out when nobody drives;
// what is pushed slides, falls and comes to rest. Doors, windows, lights, engine and damage read back as they were set.
namespace truth {
enum class Way { none, there, about, fly };
struct Car {
    Way way = Way::none;
    float x = 0, y = 0, z = 0, cruise = 0, stop = 7.0f, up = 0;
    bool engine = false, known = false, siren = false, muted = false, alarm = false, handbrake = false, inside = false, lookedAt = false;
    double engineAt = 0;
    float engineHealth = 1000, bodyHealth = 1000, tank = 1000, vz = 0;
    float door[6] = {}, doorTo[6] = {};
    uint32_t windowsDown = 0, windowsGone = 0, tyresGone = 0;
    int lamps = 0, blink = 0;   // SET_VEHICLE_LIGHTS: 0 by itself, 1 off, 2 on; blink 1 right, 2 left
    uint64_t trailer = 0, pulls = 0;
    float dirt = 0;
    float gas = 0, brake = 0, grip = 1; double pedalTo = 0;  // what ViceHook holds down, until when; the grip put on the wheels
};
std::unordered_map<uint64_t, Car> g_cars;
Car& car(const Ent& v) {
    Car& c = g_cars[v.id];
    if (!c.known) { c.known = true; c.engine = std::fabs(v.speed) > 0.1f || inSeat(v.id, -1) != nullptr; }
    return c;
}

void flies(Ent& v, Car& c, double dt) {
    const float dx = c.x - v.x, dy = c.y - v.y, d = std::hypot(dx, dy), high = c.z - v.z;
    v.inAir = true;
    if (d > c.stop) {
        v.heading += std::max(-1.0f * float(dt), std::min(1.0f * float(dt), turn(toward(dx, dy) - v.heading)));
        const float want = std::min(c.cruise, std::max(3.0f, d * 0.4f));
        v.speed += std::max(-8.0f * float(dt), std::min(5.0f * float(dt), want - v.speed));
        v.x += dx / d * std::min(d, v.speed * float(dt)); v.y += dy / d * std::min(d, v.speed * float(dt));
    } else v.speed = std::max(0.0f, v.speed - float(8 * dt));
    v.z += std::max(-6.0f * float(dt), std::min(8.0f * float(dt), high));
}
// Someone who drives at the pace of a town pulls away gently; faster orders come with a heavier foot.
float pulls(const Car& c) { return c.cruise < 14 ? 1.3f : 3.0f; }
void drives(Ent& v, Car& c, double dt) {
    if (now() < c.pedalTo && c.engine) {
        c.way = Way::none;
        v.speed = std::min(topSpeed(v), v.speed + 7.0f * c.gas * float(dt));
        v.speed = std::max(std::min(v.speed, 0.0f), v.speed - 11.0f * c.brake * std::min(1.0f, c.grip) * float(dt));
        v.x += -std::sin(v.heading) * v.speed * float(dt);
        v.y += std::cos(v.heading) * v.speed * float(dt);
        return;
    }
    // Whoever was told to stop driving takes the foot off; and nothing goes before the engine runs.
    if ((c.way == Way::there && !v.hasDest) || (c.way == Way::about && !v.wander)) c.way = Way::none;
    if (c.way != Way::none && !c.engine) return;
    if (c.way == Way::there) {
        const float dx = c.x - v.x, dy = c.y - v.y, d = std::hypot(dx, dy), off = turn(toward(dx, dy) - v.heading);
        if (d < c.stop && v.speed < 1.0f) { c.way = Way::none; v.speed = 0; return; }
        // Slower into a bend and before the end; the wheel turns as fast as the car rolls.
        const float want = std::min({c.cruise, std::fabs(off) > 0.5f ? 6.0f : c.cruise, std::sqrt(std::max(0.0f, 9.0f * (d - c.stop + 1.0f)))});
        v.speed += std::max(-9.0f * float(dt), std::min(pulls(c) * float(dt), (d < c.stop ? 0.0f : want) - v.speed));
        const float most = std::min(1.3f, v.speed / 5.0f) * float(dt);
        v.heading += std::max(-most, std::min(most, off));
    } else if (c.way == Way::about) {
        v.speed += std::max(-6.0f * float(dt), std::min(pulls(c) * float(dt), c.cruise - v.speed));
    } else if (v.speed != 0) {  // nobody at the wheel, or nothing to do: it rolls out
        const float less = (c.handbrake ? 9.0f : 0.4f + 0.1f * std::fabs(v.speed)) * float(dt);
        v.speed = std::fabs(v.speed) <= less ? 0 : v.speed - std::copysign(less, v.speed);
    }
    v.x += -std::sin(v.heading) * v.speed * float(dt);
    v.y += std::cos(v.heading) * v.speed * float(dt);
}
// A thing that was let go, pushed or woken falls to what is under it; one that was only made hangs where it was put.
SIM_NATIVE(ACTIVATE_PHYSICS) { if (e && e->kind == 3) e->ext["awake"] = 1; }
SIM_FRAME(falling) {
    for (auto& [id, o] : g_world) {
        if (o.kind != 3) continue;
        const auto awake = o.ext.find("awake");
        if (awake == o.ext.end() || o.frozen || o.attachedTo || o.ext.count("vx")) continue;
        float z = 0;
        if (!restsAt(o, o.z + 0.3f, z)) continue;
        double& v = awake->second;  // how fast it falls, from 1
        if (o.z > z + 0.005f) { if (o.z > z + 0.5f) cannot("physics"); v += 9.8 * dt; o.z = std::max(z, o.z - float((v - 1) * dt)); o.speed = float(v - 1); }
        else { v = 1; o.speed = 0; }
    }
}
SIM_FRAME(vehicles) {
    for (auto it = g_cars.begin(); it != g_cars.end();) it = g_world.count(it->first) ? std::next(it) : g_cars.erase(it);
    for (auto& [id, v] : g_world) {
        if (v.kind == 1 || v.attachedTo) continue;
        if (v.frozen) { v.speed = 0; if (v.kind == 2) car(v); }
        const auto vx = v.ext.find("vx");
        if (vx != v.ext.end() && !v.frozen) {  // pushed
            if (std::fabs(float(v.ext["vz"])) > 2 || std::hypot(float(vx->second), float(v.ext["vy"])) > 6) cannot("physics");
            float x = float(vx->second), y = float(v.ext["vy"]), z = float(v.ext["vz"]), g = 0;
            v.x += x * float(dt); v.y += y * float(dt); v.z += z * float(dt);
            const float rest = v.kind == 2 ? kRide : 0.0f;
            const bool ground = simSupportBelow(v.x, v.y, v.z + 0.5f, g);
            if (ground && v.z <= g + rest + 0.02f) { v.z = std::max(v.z, g + rest); z = z < -2 ? -z * 0.25f : 0; const float k = std::exp(float(-2.2 * dt)); x *= k; y *= k; }
            else z -= float(9.8 * dt);
            v.speed = std::sqrt(x * x + y * y + z * z);
            if (std::hypot(x, y) < 0.15f && z == 0) { v.ext.erase("vx"); v.ext.erase("vy"); v.ext.erase("vz"); v.speed = 0; }
            else { v.ext["vx"] = x; v.ext["vy"] = y; v.ext["vz"] = z; }
        } else if (v.kind == 2 && !v.frozen) {
            Car& c = car(v);
            Ent* who = inSeat(id, -1);
            if (v.wander && c.way == Way::none) { c.way = Way::about; c.cruise = std::max(4.0f, v.speed); }  // the traffic the world starts with
            if (!who || who->health <= 0 || v.health <= 0 || c.engineHealth <= 0) { if (c.way != Way::none) c.way = Way::none; v.wander = false; }
            if (who && who->health > 0 && !c.engine && c.engineHealth > 0 && who->id != kPlayer) { if (!c.engineAt) c.engineAt = now() + 700; if (now() > c.engineAt) { c.engine = true; c.engineAt = 0; } }
            if (c.way == Way::fly) flies(v, c, dt);
            else {
                drives(v, c, dt);
                float g = 0;
                if (simSupportBelow(v.x, v.y, v.z + 0.6f, g)) {
                    if (v.z > g + kRide + 0.02f) { const float step = std::min(0.034f, float(dt)); c.vz += 9.8f * step; v.z = std::max(g + kRide, v.z - c.vz * step); v.inAir = v.z > g + kRide + 0.4f; }
                    else { c.vz = 0; v.inAir = false; v.z = g + kRide; }  // uphill it goes along
                }
            }
            if (c.pulls) if (Ent* t = byId(c.pulls)) { float x, y, z; outOf(v, 0, -7.0f, 0, x, y, z); t->x = x; t->y = y; t->heading = v.heading; t->speed = v.speed; }
        }
        if (v.kind == 2) {
            Car& c = car(v);
            for (int i = 0; i < 6; ++i) { const float most = 1.8f * float(dt); c.door[i] += std::max(-most, std::min(most, c.doorTo[i] - c.door[i])); }
            for (auto& [pid, p] : g_world) if (p.inVeh == id) { p.x = v.x; p.y = v.y; p.z = v.z; p.inAir = v.inAir; }
        }
    }
    // What is fastened to something goes and turns with it.
    for (auto& [id, e] : g_world) {
        if (!e.attachedTo) continue;
        if (const Ent* host = byId(e.attachedTo)) {
            float bx = 0, by = 0, bz = 0;
            bonePlace(*host, host->kind == 3 ? 0 : int(e.ext["attachBone"]), bx, by, bz);
            float x, y, z;
            outOf(*host, e.attachOx, e.attachOy, e.attachOz, x, y, z);
            e.x = x + bx - host->x; e.y = y + by - host->y; e.z = z + bz - host->z;
            e.speed = host->speed; e.heading = host->heading + float(e.ext["attachRotRadZ"]);
        }
    }
}

// ---- driving ----
void send(Ent* ped, Ent* v, Way way, float speed) {
    if (!ped || !v || v->kind != 2) return;
    Car& c = car(*v);
    c.way = way; c.cruise = std::min(speed, topSpeed(*v)); c.stop = 7.0f; v->hasDest = way == Way::there; v->wander = way == Way::about;
    if (ped->inVeh == v->id) { Mind& m = mind(*ped); m.at = -1; m.list.clear(); m.task = {}; m.since = now(); }
}
SIM_NATIVE(TASK_VEHICLE_DRIVE_TO_COORD) {
    Ent* v = find(a + 2);
    if (!e || !v || e->inVeh != v->id || e->seat != -1) return;
    send(e, v, Way::there, asFloat(a[6]));
    Car& c = car(*v);
    getVec(a + 4, c.x, c.y, c.z);
}
SIM_NATIVE(TASK_VEHICLE_DRIVE_WANDER) {
    if (DeleteFileW((g_dir + L"stall-drive").c_str())) return;  // a test asks for a drive that never starts
    Ent* v = find(a + 2);
    if (e && v && e->inVeh == v->id && e->seat == -1) send(e, v, Way::about, asFloat(a[4]));
}
SIM_NATIVE(TASK_BOAT_MISSION) { Ent* v = find(a + 2); if (!v) return; send(e, v, Way::there, asFloat(a[11])); Car& c = car(*v); getVec(a + 8, c.x, c.y, c.z); }
SIM_NATIVE(TASK_HELI_MISSION) { Ent* v = find(a + 2); if (!v) return; send(e, v, Way::fly, std::max(8.0f, asFloat(a[11]))); Car& c = car(*v); getVec(a + 8, c.x, c.y, c.z); c.stop = 5; c.engine = true; }
SIM_NATIVE(TASK_PLANE_MISSION) { Ent* v = find(a + 2); if (!v) return; send(e, v, Way::fly, std::max(35.0f, asFloat(a[11]))); Car& c = car(*v); getVec(a + 8, c.x, c.y, c.z); c.stop = 40; c.engine = true; }
SIM_NATIVE(SET_DRIVE_TASK_CRUISE_SPEED) { if (e && e->inVeh) if (Ent* v = byId(e->inVeh)) car(*v).cruise = asFloat(a[2]); }
SIM_NATIVE(SET_VEHICLE_FORWARD_SPEED) { if (e && !e->frozen) { e->speed = asFloat(a[2]); if (e->kind == 2) car(*e).engine = true; } }
SIM_NATIVE(SET_VEHICLE_HANDBRAKE) { if (e && e->kind == 2) car(*e).handbrake = a[2] != 0; }
SIM_NATIVE(SET_VEHICLE_ENGINE_ON) { if (e && e->kind == 2) { Car& c = car(*e); c.engine = a[2] != 0 && c.engineHealth > 0; c.engineAt = 0; } }
SIM_NATIVE(GET_IS_VEHICLE_ENGINE_RUNNING) { r[0] = e && e->kind == 2 && car(*e).engine; }

// ---- doors, windows, lights ----
SIM_NATIVE(SET_VEHICLE_DOOR_OPEN) { const uint32_t d = uint32_t(a[2]); if (e && e->kind == 2 && d < 6 && (d < 2 || d > 3 || e->seats > 2)) { car(*e).doorTo[d] = 1; if (a[4]) car(*e).door[d] = 1; } }
SIM_NATIVE(SET_VEHICLE_DOOR_SHUT) { const uint32_t d = uint32_t(a[2]); if (e && e->kind == 2 && d < 6) { car(*e).doorTo[d] = 0; if (a[3]) car(*e).door[d] = 0; } }
SIM_NATIVE(GET_VEHICLE_DOOR_ANGLE_RATIO) { const uint32_t d = uint32_t(a[2]); if (e && e->kind == 2 && d < 6) putFloat(r, car(*e).door[d]); }
SIM_NATIVE(GET_VEHICLE_DOOR_LOCK_STATUS) { if (e && e->kind == 2) r[0] = uint64_t(e->doorLock); }
SIM_NATIVE(ROLL_DOWN_WINDOW) { if (e && e->kind == 2 && a[2] < 4) car(*e).windowsDown |= 1u << a[2]; }
SIM_NATIVE(ROLL_UP_WINDOW) { if (e && e->kind == 2 && a[2] < 4) car(*e).windowsDown &= ~(1u << a[2]); }
SIM_NATIVE(REMOVE_VEHICLE_WINDOW) { if (e && e->kind == 2 && a[2] < 4) car(*e).windowsGone |= 1u << a[2]; }
SIM_NATIVE(IS_VEHICLE_WINDOW_INTACT) { if (e && e->kind == 2 && a[2] < 4) r[0] = !((car(*e).windowsDown | car(*e).windowsGone) & (1u << a[2])); }
SIM_NATIVE(SET_VEHICLE_LIGHTS) { if (e && e->kind == 2) car(*e).lamps = int(int32_t(a[2])); }
SIM_NATIVE(SET_VEHICLE_INDICATOR_LIGHTS) { if (e && e->kind == 2) { int& b = car(*e).blink; const int bit = a[2] ? 2 : 1; b = a[3] ? b | bit : b & ~bit; } }
SIM_NATIVE(SET_VEHICLE_INTERIORLIGHT) { if (e && e->kind == 2) car(*e).inside = a[2] != 0; }
SIM_NATIVE(SET_VEHICLE_ALARM) { if (e && e->kind == 2 && !a[2]) car(*e).alarm = false; }
SIM_NATIVE(START_VEHICLE_ALARM) { if (e && e->kind == 2) car(*e).alarm = true; }
SIM_NATIVE(_STOP_VEHICLE_ALARM) { if (e && e->kind == 2) car(*e).alarm = false; }
SIM_NATIVE(IS_VEHICLE_ALARM_ACTIVATED) { r[0] = e && e->kind == 2 && car(*e).alarm; }
// A police car is an ordinary model with the police kit on (ext/w10.inc), and the kit brings the siren.
bool hasSiren(Ent& v) {
    static const std::unordered_set<uint64_t> own = {modelKey("polstanier2"), modelKey("stanierg2"), modelKey("ambulance"), modelKey("ambulance2"), modelKey("firetruk2"), modelKey("riot"), modelKey("polmav")};
    w10::init(v);
    if (v.vehPreset && std::find(std::begin(kSirenPresets), std::end(kSirenPresets), v.vehPreset) != std::end(kSirenPresets)) return true;
    return own.count(v.model) || uint32_t(v.ext["kit"]) == w10::kKitPolice;
}
SIM_NATIVE(_SET_EMERGENCY_VEHICLE_SIREN_STATE) { if (e && e->kind == 2 && hasSiren(*e)) car(*e).siren = a[2] != 0; }
SIM_NATIVE(SET_VEHICLE_HAS_MUTED_SIRENS) { if (e && e->kind == 2) car(*e).muted = a[2] != 0; }
SIM_NATIVE(SET_VEHICLE_DIRT_LEVEL) { if (e && e->kind == 2) car(*e).dirt = std::max(0.0f, std::min(1.0f, asFloat(a[2]))); }
SIM_NATIVE(GET_VEHICLE_DIRT_LEVEL) { if (e && e->kind == 2) putFloat(r, car(*e).dirt); }
SIM_NATIVE(IS_VEHICLE_SIREN_ON) { r[0] = e && e->kind == 2 && car(*e).siren; }

// ---- damage: the natives count the engine and the body from 0 to 1 ----
SIM_NATIVE(GET_VEHICLE_ENGINE_HEALTH) { if (e && e->kind == 2) putFloat(r, car(*e).engineHealth / 1000); }
SIM_NATIVE(SET_VEHICLE_ENGINE_HEALTH) { if (e && e->kind == 2) car(*e).engineHealth = asFloat(a[2]) * 1000; }
SIM_NATIVE(GET_VEHICLE_BODY_HEALTH) { if (e && e->kind == 2) putFloat(r, car(*e).bodyHealth / 1000); }
SIM_NATIVE(SET_VEHICLE_BODY_HEALTH) { if (e && e->kind == 2) car(*e).bodyHealth = asFloat(a[2]) * 1000; }
SIM_NATIVE(_DOES_VEHICLE_HAVE_ANY_VISIBLE_DAMAGE) { if (e && e->kind == 2) { const Car& c = car(*e); r[0] = c.bodyHealth < 990 || c.windowsGone || c.tyresGone; } }
SIM_NATIVE(SET_VEHICLE_TYRE_BURST) { if (e && e->kind == 2 && a[2] < 8) car(*e).tyresGone |= 1u << a[2]; }
SIM_NATIVE(SET_VEHICLE_TYRE_FIXED) { if (e && e->kind == 2 && a[2] < 8) car(*e).tyresGone &= ~(1u << a[2]); }
SIM_NATIVE(IS_VEHICLE_TYRE_BURST) { if (e && e->kind == 2 && a[2] < 8) r[0] = (car(*e).tyresGone >> a[2]) & 1; }
SIM_NATIVE(SET_VEHICLE_FIXED) {
    if (!e || e->kind != 2) return;
    Car& c = car(*e);
    e->ext.erase("wreck");
    e->health = e->maxHealth; c.engineHealth = c.bodyHealth = c.tank = 1000; c.windowsGone = c.windowsDown = c.tyresGone = 0;
    for (int i = 0; i < 6; ++i) c.door[i] = c.doorTo[i] = 0;
}

// ---- trailers ----
SIM_NATIVE(ATTACH_VEHICLE_TO_TRAILER) { Ent* t = find(a + 2); if (e && t && e->kind == 2 && t->kind == 2 && std::hypot(e->x - t->x, e->y - t->y) < 15) car(*e).pulls = t->id; }
SIM_NATIVE(DETACH_VEHICLE_FROM_TRAILER) { if (e && e->kind == 2) car(*e).pulls = 0; }
SIM_NATIVE(IS_VEHICLE_ATTACHED_TO_TRAILER) { r[0] = e && e->kind == 2 && car(*e).pulls && byId(car(*e).pulls); }
SIM_NATIVE(GET_VEHICLE_TRAILER_VEHICLE) { if (e && e->kind == 2 && a[2]) if (Ent* t = byId(car(*e).pulls)) { putEnt(reinterpret_cast<uint64_t*>(a[2]), t); r[0] = 1; } }

// ---- how fast something goes ----
SIM_NATIVE(GET_ENTITY_VELOCITY) {
    if (!e) return;
    const Ent* v = e->inVeh ? byId(e->inVeh) : e;
    if (!v) return;
    if (v->ext.count("vx")) { putVec(r, float(v->ext.at("vx")), float(v->ext.at("vy")), float(v->ext.at("vz"))); return; }
    putVec(r, -std::sin(v->heading) * v->speed, std::cos(v->heading) * v->speed, 0);
}
}  // namespace truth
