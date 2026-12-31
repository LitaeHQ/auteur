// People over time: they walk, follow, get in and out, wander, fight, flee, fall, crouch, hold their hands up. Simple
// behaviour that reads back like the game's; tools/check/check-sim-truth.mjs compares the two. Headings are radians here
// as in the game: 0 is north, counter-clockwise.
//
// What a person is told to do is one Task; a second order replaces the first. A sequence is a list of them.
namespace truth {
constexpr float kPace[4] = {0.0f, 1.45f, 3.1f, 5.6f};  // m/s: standing, walking, jogging, running

constexpr double kReaction = 700;  // ms

enum class Do { nothing, go, follow, enter, leave, wander, stand, fight, flee, cower, handsUp, aim, shoot, jump, climb, arrest, carry, face, cover };
struct Task {
    Do what = Do::nothing;
    float x = 0, y = 0, z = 0;  // a place
    uint64_t who = 0;           // someone or something
    float near_ = 1.2f, pace = 1, radius = 0;
    double forMs = -1;          // -1: until told otherwise
    int seat = -1, how = 0;
};
struct Clip { uint32_t dict = 0, name = 0, filter = 0; double t0 = 0; float phase0 = 0, rate = 1; int mode = 0; double lengthMs = 2500, forMs = -1; bool over = false; };
struct Mind {
    Task task;
    double since = 0;                 // when the task began, and when its last step did (0: not yet)
    double step = 0;
    std::vector<Task> list; int at = -1; bool again = false;
    std::vector<Clip> clips;
    double ragdollTo = 0, downAt = 0, upAt = 0, jumpTo = 0, climbTo = 0, aimTo = 0, hitAt = 0, stride = 0;
    bool out = false, cuffed = false, crouch = false, injured = false;
    float vx = 0, vy = 0, vz = 0;     // pushed
    float drunk = 0, wet = 0, sweat = 0; bool blood = false, dirt = false;
    uint32_t side = 0, walk = 0, feeling = 0; float limp = 0;
    std::vector<uint32_t> marks;
    uint64_t carries = 0, carriedBy = 0, inTrunk = 0;
    std::vector<uint64_t> hurtBy;
};
std::unordered_map<uint64_t, Mind> g_minds;
Mind& mind(const Ent& e) { return g_minds[e.id]; }
float turn(float a) { return std::atan2(std::sin(a), std::cos(a)); }
float toward(float dx, float dy) { return std::atan2(-dx, dy); }
double now() { return simNowMs(); }
bool inScenario(const Ent& e) { const auto at = e.ext.find("scenarioAt"); return e.playingScenario && (at == e.ext.end() || now() >= at->second); }

void order(Ent& e, const Task& t) {
    Mind& m = mind(e);
    m.task = t; m.since = now(); m.step = 0;
    e.playingScenario = false; e.standingStill = t.what == Do::stand; e.hasDest = e.wander = false;
    if (!e.inVeh) e.speed = 0;
}
// An order with no ped goes into the list that is open.
struct Sequence { std::vector<Task> list; bool again = false, used = false; };
Sequence g_lists[64];
int g_open = -1;
void give(Ent* e, uint64_t cell, const Task& t) {
    if (e) { mind(*e).at = -1; mind(*e).list.clear(); order(*e, t); }
    else if (!cell && g_open >= 0) g_lists[g_open].list.push_back(t);
}
void next(Ent& e, Mind& m) {  // the task is done: the next of the list, or nothing
    if (m.at < 0) { order(e, {}); return; }
    if (++m.at >= int(m.list.size())) { if (!m.again) { m.at = -1; m.list.clear(); order(e, {}); return; } m.at = 0; }
    order(e, m.list[size_t(m.at)]);
}
bool able(const Ent& e, const Mind& m) {
    return e.health > 0 && !e.attachedTo && !m.out && !m.cuffed && now() > m.ragdollTo && now() > m.upAt && !m.carriedBy;
}
bool lying(const Ent& e, const Mind& m) { return e.health <= 0 || m.out || now() < m.ragdollTo || (m.upAt && now() < m.upAt); }

// Walks towards a place; true when it is there. A ped of the game stops a little short of where it was sent.
bool walk(Ent& e, Mind& m, float x, float y, float stop, float pace, double dt) {
    const float dx = x - e.x, dy = y - e.y, d = std::hypot(dx, dy);
    if (d <= stop) { e.speed = 0; return true; }
    const float off = turn(toward(dx, dy) - e.heading), most = 6.0f * float(dt);
    e.heading += std::max(-most, std::min(most, off));
    const float want = std::fabs(off) > 1.2f ? 0.4f : pace;
    e.speed += std::max(-8.0f * float(dt), std::min(5.0f * float(dt), want - e.speed));
    const float step = std::min(e.speed * float(dt), d);
    e.x += dx / d * step; e.y += dy / d * step;
    m.stride += step;
    return false;
}
float paceOf(uint64_t cell) { const float n = asFloat(cell); return kPace[n >= 2.5f ? 3 : n >= 1.5f ? 2 : 1]; }

// Where a door of a vehicle is, from outside: the driver's is on the left, and the seats alternate from there.
void doorOf(const Ent& v, int seat, float& x, float& y) {
    float z;
    outOf(v, seat == -1 || seat % 2 ? -1.5f : 1.5f, seat <= 0 ? 0.3f : -0.7f, 0, x, y, z);
}
Ent* inSeat(uint64_t veh, int seat) { for (auto& [id, p] : g_world) if (p.kind == 1 && p.inVeh == veh && p.seat == seat) return &p; return nullptr; }
void sit(Ent& e, Ent& v, int seat) { e.inVeh = v.id; e.seat = seat; e.x = v.x; e.y = v.y; e.z = v.z; e.heading = v.heading; e.speed = 0; }
void standBeside(Ent& e) {
    Ent* v = byId(e.inVeh);
    const int seat = e.seat;
    e.inVeh = 0; e.seat = -2; e.speed = 0;
    if (!v) return;
    doorOf(*v, seat, e.x, e.y);
    float g = v->z - 0.5f;
    simSupportBelow(e.x, e.y, v->z + 0.5f, g);
    e.z = g + 1.0f; e.heading = v->heading;
    if (seat == -1) { v->hasDest = v->wander = false; }
}
uint32_t gunInHand(Ent* e) { const uint32_t w = w2Current(e); const W2Weapon* k = w2Weapon(w); return k && k->ammo && std::string(k->group) != "GROUP_THROWN" ? w : 0; }

// Somebody held in place (frozen) still aims, shoots and holds a posture; what needs steps waits.
bool standing(Do w) { return w == Do::nothing || w == Do::aim || w == Do::shoot || w == Do::stand || w == Do::cower || w == Do::handsUp; }
void act(Ent& e, Mind& m, double dt) {
    if (e.frozen && !standing(m.task.what)) { e.speed = 0; return; }
    const Task t = m.task;
    const double t0 = now(), age = t0 - m.since;
    const bool over = t.forMs >= 0 && age >= t.forMs;
    Ent* o = t.who ? byId(t.who) : nullptr;
    if (e.playingScenario && t.what != Do::nothing) { m.at = -1; m.task = {}; e.speed = 0; return; }
    // Told to go somewhere, a person needs a moment before the first step; within a list one order follows the other.
    if (m.at <= 0 && !e.inVeh && age < (t.what == Do::flee ? 2500 : kReaction) && (t.what == Do::go || t.what == Do::follow || t.what == Do::flee || t.what == Do::wander)) { e.speed = std::max(0.0f, e.speed - float(6 * dt)); return; }
    switch (t.what) {
    case Do::nothing:
        if (e.inVeh || e.speed <= 0) return;
        if (e.speed < 3 || age > 900) e.speed = std::max(0.0f, e.speed - float(5 * dt));  // a runner needs a moment more
        if (e.id != kPlayer) { e.x -= std::sin(e.heading) * e.speed * float(dt); e.y += std::cos(e.heading) * e.speed * float(dt); }
        return;
    case Do::go: if (e.inVeh) { standBeside(e); m.since = t0; } if (walk(e, m, t.x, t.y, t.near_, t.pace, dt) || over) next(e, m); return;
    case Do::follow:
        if (!o) { next(e, m); return; }
        if (e.inVeh) return;
        if (std::hypot(o->x - e.x, o->y - e.y) > t.near_ + (e.speed > 0 ? 0.0f : 0.6f)) walk(e, m, o->x, o->y, t.near_, t.pace, dt);
        else e.speed = 0;
        return;
    case Do::enter: {
        if (!o || o->kind != 2 || over) { next(e, m); return; }
        if (e.inVeh == o->id && e.seat == t.seat) { next(e, m); return; }
        if (t.seat < -1 || t.seat > o->seats - 2 || (o->doorLock > 1 && e.id != kPlayer)) return;
        float x, y;
        doorOf(*o, t.seat, x, y);
        if (!m.step) { if (std::fabs(o->speed) < 2 && walk(e, m, x, y, 0.35f, t.pace, dt)) { m.step = t0; e.heading = o->heading; } return; }
        if (t0 - m.step < 2200) return;
        if (Ent* there = inSeat(o->id, t.seat)) { if (there->id == e.id) return; standBeside(*there); }  // who sat there is out
        sit(e, *o, t.seat);
        next(e, m);
        return;
    }
    case Do::leave:
        if (!e.inVeh) { next(e, m); return; }
        if (Ent* v = byId(e.inVeh)) if (e.seat == -1) { v->hasDest = v->wander = false; if (std::fabs(v->speed) > 1.5f) { v->speed -= std::copysign(std::min(std::fabs(v->speed), float(9 * dt)), v->speed); m.since = t0; return; } }
        if (age > 1400) { standBeside(e); next(e, m); }
        return;
    case Do::wander:
        if (e.inVeh) return;
        if (!m.step || t0 > m.step || walk(e, m, m.task.near_, m.task.pace, 0.5f, kPace[1], dt)) {
            // The next place to stroll to: kept in the task's spare numbers.
            const float a = float((e.id * 37 + uint64_t(t0) / 7) % 628) / 100.0f, reach = t.radius > 0 ? t.radius * (0.4f + 0.5f * float(uint64_t(t0) % 97) / 97.0f) : 15.0f;
            m.task.near_ = (t.radius > 0 ? t.x : e.x) + std::cos(a) * reach; m.task.pace = (t.radius > 0 ? t.y : e.y) + std::sin(a) * reach;
            m.step = t0 + 14000;
        }
        return;
    case Do::face: {
        float x = t.x, y = t.y;
        if (o) { x = o->x; y = o->y; }
        const float off = turn(toward(x - e.x, y - e.y) - e.heading), most = 4.0f * float(dt);
        e.heading += std::max(-most, std::min(most, off));
        if (std::fabs(off) < 0.02f && (t.forMs <= 0 || over)) next(e, m);
        return;
    }
    case Do::fight: {
        if (!o || o->health <= 0) { next(e, m); return; }
        const uint32_t gun = gunInHand(&e);
        if (e.inVeh) return;
        if (!walk(e, m, o->x, o->y, gun ? 14.0f : 1.1f, kPace[3], dt)) return;
        if (t0 - m.hitAt < (gun ? 700 : 1300)) return;
        m.hitAt = t0;
        mind(*o).hurtBy.push_back(e.id);
        if (!o->invincible) { o->health -= gun ? 12 : 6; if (o->health <= 0) kill(*o); }
        return;
    }
    case Do::flee: {
        const float fx = o ? o->x : t.x, fy = o ? o->y : t.y;
        const float d = std::max(0.1f, std::hypot(e.x - fx, e.y - fy));
        if (!e.inVeh) walk(e, m, e.x + (e.x - fx) / d * 20, e.y + (e.y - fy) / d * 20, 0.5f, kPace[3], dt);
        if (over) next(e, m);
        return;
    }
    case Do::carry:
        if (!o) { next(e, m); return; }
        if (!m.step) { if (walk(e, m, o->x, o->y, 0.9f, kPace[1], dt)) m.step = t0; return; }
        if (t0 - m.step > 1800) { m.carries = o->id; mind(*o).carriedBy = e.id; next(e, m); }
        return;
    case Do::arrest:
        if (!o) { next(e, m); return; }
        walk(e, m, o->x, o->y, 1.0f, kPace[2], dt);
        return;
    case Do::aim: case Do::shoot:
        if (o || t.x != 0 || t.y != 0) e.heading = toward((o ? o->x : t.x) - e.x, (o ? o->y : t.y) - e.y);
        if (!over && age > 450) m.aimTo = t0 + 400;  // longer than a slow frame
        if (t.what == Do::shoot && age > 500 && t0 - m.hitAt > 320) {
            m.hitAt = t0;
            if (o) { mind(*o).hurtBy.push_back(e.id); if (!o->invincible) { o->health -= 26; if (o->health <= 0) kill(*o); } }
        }
        if (over) next(e, m);
        return;
    case Do::climb:
        if (age > 1500) { float x, y, z; outOf(e, 0, 1.6f, 0, x, y, z); e.x = x; e.y = y; next(e, m); }
        return;
    case Do::jump: { const float s = e.speed; e.x -= std::sin(e.heading) * 3.5f * float(dt); e.y += std::cos(e.heading) * 3.5f * float(dt); e.speed = std::max(s, 3.5f); if (age > 900) next(e, m); return; }
    case Do::cover: if (walk(e, m, t.x, t.y, 0.3f, kPace[2], dt)) e.speed = 0; return;
    case Do::stand: case Do::cower: case Do::handsUp: if (!e.inVeh) e.speed = 0; if (over) next(e, m); return;
    }
}

SIM_FRAME(people) {
    for (auto it = g_minds.begin(); it != g_minds.end();) it = g_world.count(it->first) ? std::next(it) : g_minds.erase(it);
    for (auto& [id, e] : g_world) {
        if (e.kind != 1) continue;
        Mind& m = mind(e);
        if (m.carriedBy) if (Ent* by = byId(m.carriedBy)) { e.x = by->x; e.y = by->y; e.z = by->z + 0.4f; e.heading = by->heading; } else m.carriedBy = 0;
        if (m.inTrunk) if (Ent* car = byId(m.inTrunk)) { float x, y, z; outOf(*car, 0, -1.9f, 0.2f, x, y, z); e.x = x; e.y = y; e.z = z; } else m.inTrunk = 0;
        if (e.inVeh) if (Ent* v = byId(e.inVeh)) e.heading = v->heading;
        if (!e.frozen && !e.inVeh && (m.vx || m.vy || m.vz)) {  // pushed: it slides and falls, and comes to rest
            e.x += m.vx * float(dt); e.y += m.vy * float(dt);
            if (m.vz > 0) { e.z += m.vz * float(dt) + float(15.0 * dt); m.vz = std::max(0.0f, m.vz - float(9.8 * dt)); }
            const float k = std::exp(float((e.inAir ? -0.2 : -4.0) * dt));
            m.vx *= k; m.vy *= k;
            if (std::hypot(m.vx, m.vy) < 0.05f && m.vz <= 0) m.vx = m.vy = m.vz = 0;
            e.speed = std::hypot(m.vx, m.vy);
        }
        if (!able(e, m)) { if (!e.inVeh && !m.vx && !m.vy) e.speed = 0; continue; }
        act(e, m, dt);
    }
}

// ---- where the parts of a body are ----
// In the ped's own axes: x right, y ahead, z over its position, which is 1 m over its feet.
struct Bone { const char* name; float x, y, z; char part; };  // part: h head and chest, a arm, l leg, p pelvis
constexpr Bone kBones[] = {
    {"skel_root", 0, 0, -0.05f, 'p'}, {"skel_head", 0, 0.03f, 0.66f, 'h'}, {"ph_r_hand", 0.27f, 0.08f, -0.13f, 'a'}, {"ph_l_hand", -0.27f, 0.08f, -0.13f, 'a'},
    {"skel_pelvis", 0, 0, -0.05f, 'p'}, {"skel_spine0", 0, 0, 0.05f, 'h'}, {"skel_spine1", 0, 0, 0.15f, 'h'}, {"skel_spine2", 0, 0, 0.26f, 'h'}, {"skel_spine3", 0, 0, 0.36f, 'h'}, {"skel_neck1", 0, 0.01f, 0.55f, 'h'},
    {"skel_l_clavicle", -0.05f, 0, 0.47f, 'h'}, {"skel_l_upperarm", -0.18f, 0, 0.45f, 'h'}, {"skel_l_forearm", -0.24f, 0, 0.18f, 'a'}, {"skel_l_hand", -0.27f, 0.05f, -0.07f, 'a'},
    {"skel_r_clavicle", 0.05f, 0, 0.47f, 'h'}, {"skel_r_upperarm", 0.18f, 0, 0.45f, 'h'}, {"skel_r_forearm", 0.24f, 0, 0.18f, 'a'}, {"skel_r_hand", 0.27f, 0.05f, -0.07f, 'a'},
    {"skel_l_thigh", -0.1f, 0, -0.08f, 'l'}, {"skel_l_calf", -0.1f, 0, -0.5f, 'l'}, {"skel_l_foot", -0.1f, 0, -0.92f, 'l'}, {"skel_l_toe0", -0.1f, 0.14f, -0.97f, 'l'},
    {"skel_r_thigh", 0.1f, 0, -0.08f, 'l'}, {"skel_r_calf", 0.1f, 0, -0.5f, 'l'}, {"skel_r_foot", 0.1f, 0, -0.92f, 'l'}, {"skel_r_toe0", 0.1f, 0.14f, -0.97f, 'l'},
};
constexpr int kBoneCount = int(std::size(kBones));
struct Part { const char* name; float x, y, z; };
constexpr Part kCarParts[] = {{"chassis", 0, 0, 0}, {"bodyshell", 0, 0, 0}, {"wheel_lf", -0.8f, 1.4f, -0.2f}, {"wheel_rf", 0.8f, 1.4f, -0.2f}, {"wheel_lr", -0.8f, -1.4f, -0.2f}, {"wheel_rr", 0.8f, -1.4f, -0.2f},
    {"bonnet", 0, 1.2f, 0.4f}, {"boot", 0, -1.8f, 0.4f}, {"roof", 0, -0.2f, 0.85f}, {"door_dside_f", -0.9f, 0.5f, 0.2f}, {"door_pside_f", 0.9f, 0.5f, 0.2f}, {"door_dside_r", -0.9f, -0.5f, 0.2f}, {"door_pside_r", 0.9f, -0.5f, 0.2f},
    {"seat_dside_f", -0.4f, 0, 0.1f}, {"seat_pside_f", 0.4f, 0, 0.1f}, {"steeringwheel", -0.4f, 0.5f, 0.4f}, {"engine", 0, 1.3f, 0.2f}, {"exhaust", -0.4f, -2.1f, -0.2f}};
int boneIndex(const Ent* e, uint32_t hash) {
    if (e && e->kind == 1) for (int i = 0; i < kBoneCount; ++i) if (simJoaat(kBones[i].name) == hash) return i + 1;
    if (e && e->kind == 2) for (int i = 0; i < int(std::size(kCarParts)); ++i) if (simJoaat(kCarParts[i].name) == hash) return i + 1;
    if (e && e->kind < 3) cannot("bodies");  // the game has hundreds more
    return -1;
}
// The game's own number for a bone, and what hangs on it: turning an upper arm takes the forearm and the hand along.
int tagOfBone(const char* name) {
    uint32_t h = 0;
    for (; *name; ++name) { h = (h << 4) + uint8_t(toupper(uint8_t(*name))); if (const uint32_t g = h & 0xF0000000u) { h ^= g >> 24; h &= ~g; } }
    return int(h % 0xFE8F) + 0x170;
}
int boneByTag(int tag) { for (int i = 0; i < kBoneCount; ++i) if (tagOfBone(kBones[i].name) == tag) return i; return -1; }
bool hangsOn(const std::string& bone, const std::string& on) {
    if (bone == on) return false;
    const auto limb = [](const std::string& n, const char* const* chain, int k) { for (int i = 0; i < k; ++i) if (n.find(chain[i]) != std::string::npos) return i; return -1; };
    static const char* const arm[] = {"clavicle", "upperarm", "forearm", "hand"}; static const char* const leg[] = {"thigh", "calf", "foot", "toe"}; static const char* const mid[] = {"pelvis", "spine0", "spine1", "spine2", "spine3", "neck", "head"};
    const char side = bone.find("_l_") != std::string::npos ? 'l' : bone.find("_r_") != std::string::npos ? 'r' : 'm', other = on.find("_l_") != std::string::npos ? 'l' : on.find("_r_") != std::string::npos ? 'r' : 'm';
    const int a1 = limb(bone, arm, 4), a2 = limb(on, arm, 4), l1 = limb(bone, leg, 4), l2 = limb(on, leg, 4), m1 = limb(bone, mid, 7), m2 = limb(on, mid, 7);
    if (other == 'm') return m2 >= 0 && ((side == 'm' && m1 > m2) || (a1 >= 0 && side != 'm' && m2 < 5) || (l1 >= 0 && m2 == 0));
    return side == other && ((a1 >= 0 && a2 >= 0 && a1 > a2) || (l1 >= 0 && l2 >= 0 && l1 > l2));
}
struct Posed { bool turned = false, moved = false; float rx = 0, ry = 0, rz = 0, mx = 0, my = 0, mz = 0; };
std::map<uint64_t, std::map<int, Posed>> g_posed;  // entity -> bone -> how it is held
bool poseBone(Ent& e, int tag, float x, float y, float z) { const int b = boneByTag(tag); if (b < 0) return false; Posed& p = g_posed[e.id][b]; p.turned = true; p.rx = x; p.ry = y; p.rz = z; return true; }
bool moveBone(Ent& e, int tag, float x, float y, float z) { const int b = boneByTag(tag); if (b < 0) return false; Posed& p = g_posed[e.id][b]; p.moved = true; p.mx = x; p.my = y; p.mz = z; return true; }
void unposeBone(Ent& e, int tag) { if (!tag) { for (auto& [b, p] : g_posed[e.id]) p.turned = false; return; } auto it = g_posed[e.id].find(boneByTag(tag)); if (it != g_posed[e.id].end()) it->second.turned = false; }
void unmoveBone(Ent& e, int tag) { if (!tag) { for (auto& [b, p] : g_posed[e.id]) p.moved = false; return; } auto it = g_posed[e.id].find(boneByTag(tag)); if (it != g_posed[e.id].end()) it->second.moved = false; }
bool handsAreUp(const Ent& e, const Mind& m) { return able(e, m) && m.task.what == Do::handsUp && now() - m.since > 500; }
void bonePlace(const Ent& e, int index, float& x, float& y, float& z) {
    x = e.x; y = e.y; z = e.z;
    if (e.kind == 2 && index >= 1 && index <= int(std::size(kCarParts))) { const Part& p = kCarParts[index - 1]; outOf(e, p.x, p.y, p.z, x, y, z); return; }
    if (e.kind != 1 || index < 1 || index > kBoneCount) return;
    const Bone& b = kBones[index - 1];
    const Mind& m = mind(e);
    float bx = b.x, by = b.y, bz = b.z;
    const bool left = b.x < 0;
    if (lying(e, m) || m.carriedBy || m.inTrunk) { by = bz + 0.05f; bz = m.carriedBy || m.inTrunk ? 0.1f : -0.86f; }
    else if (e.inVeh) { if (b.part == 'l') { bz = std::string(b.name).find("thigh") != std::string::npos ? -0.05f : -0.45f; by += 0.45f; } if (b.part == 'a') { bz = 0.25f; by = 0.4f; } }
    else {
        float drop = 0;
        const bool settled = now() - m.since > 500;
        if (m.crouch) drop = 0.45f;
        if (m.task.what == Do::cower && settled) drop = 0.55f;
        if (m.task.what == Do::cover) drop = 0.4f;
        if (m.task.what == Do::handsUp && settled) drop = m.task.how == 1 ? 0.45f : m.task.how == 6 ? 0.8f : m.task.how == 5 ? 0.5f : 0;
        if (b.part != 'l') bz -= drop; else if (bz > -0.6f) bz -= drop * 0.5f;
        if (b.part == 'a' && handsAreUp(e, m)) { bz = 0.62f - drop + (std::string(b.name).find("forearm") != std::string::npos ? -0.2f : 0.0f); by = 0.05f; bx = left ? -0.35f : 0.35f; }
        if (b.part == 'a' && (now() < m.aimTo)) { bz = 0.42f; by = 0.55f; bx *= 0.3f; }
        if (b.part == 'a' && m.task.what == Do::cower && settled) { bz = b.z > 0 ? 0.0f : 0.1f; by = 0.2f; }
        if (b.part == 'a' && m.cuffed) { by = -0.2f; bx *= 0.3f; }
        // A step is about 0.75 m: the feet and the hands swing against each other.
        if (e.speed > 0.2f) {
            const float swing = std::sin(float(m.stride) / 0.75f * kPi) * std::min(0.4f, 0.2f + e.speed * 0.05f) * (left ? 1.0f : -1.0f);
            if (b.part == 'l') { const float k = -b.z; by += swing * k; if (swing > 0) bz += 0.05f * k; }
            if (b.part == 'a') by -= swing * 0.7f;
        } else if (!m.clips.empty() && b.part == 'a') {  // a clip moves the arms
            by += 0.15f * std::sin(float(now() - m.clips.back().t0) / 300.0f); bz += 0.2f * std::fabs(std::sin(float(now() - m.clips.back().t0) / 400.0f));
        }
    }
    if (const auto held = g_posed.find(e.id); held != g_posed.end()) for (const auto& [i, p] : held->second) {
        const Bone& on = kBones[i];
        const bool below = hangsOn(b.name, on.name);
        if (p.moved && (below || &on == &b)) { bx += p.mx; by += p.my; bz += p.mz; }
        if (p.turned && below) {  // about the bone's own place, one axis after the other
            float x1 = bx - on.x, y1 = by - on.y, z1 = bz - on.z, t;
            const float rx = p.rx * kPi / 180, ry = p.ry * kPi / 180, rz = p.rz * kPi / 180;
            t = y1 * std::cos(rx) - z1 * std::sin(rx); z1 = y1 * std::sin(rx) + z1 * std::cos(rx); y1 = t;
            t = x1 * std::cos(ry) + z1 * std::sin(ry); z1 = -x1 * std::sin(ry) + z1 * std::cos(ry); x1 = t;
            t = x1 * std::cos(rz) - y1 * std::sin(rz); y1 = x1 * std::sin(rz) + y1 * std::cos(rz); x1 = t;
            bx = on.x + x1; by = on.y + y1; bz = on.z + z1;
        }
    }
    outOf(e, bx, by, bz, x, y, z);
}
SIM_NATIVE(GET_ENTITY_BONE_INDEX_BY_NAME) { r[0] = uint64_t(int64_t(boneIndex(e, uint32_t(a[2])))); }
SIM_NATIVE(GET_WORLD_POSITION_OF_ENTITY_BONE) { if (!e) return; if (e->kind == 1 && !mind(*e).clips.empty()) cannot("bodies"); float x, y, z; bonePlace(*e, int(int32_t(a[2])), x, y, z); putVec(r, x, y, z); }
SIM_NATIVE(GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS) { if (!e) return; float ox, oy, oz, x, y, z; getVec(a + 2, ox, oy, oz); outOf(*e, ox, oy, oz, x, y, z); putVec(r, x, y, z); }

// ---- orders ----
SIM_NATIVE(TASK_GO_TO_COORD_ANY_MEANS) { Task t; t.what = Do::go; getVec(a + 2, t.x, t.y, t.z); t.pace = paceOf(a[4]); t.near_ = 1.25f; give(e, a[0], t); }
SIM_NATIVE(TASK_GO_TO_ENTITY) { Task t; t.what = Do::follow; t.who = a[2]; t.near_ = std::max(0.8f, asFloat(a[5])); t.pace = paceOf(a[6]); t.forMs = int32_t(a[4]) > 0 ? double(int32_t(a[4])) : -1;
    if (e && mind(*e).task.what == Do::follow && mind(*e).task.who == t.who) { mind(*e).task = t; return; } give(e, a[0], t); }
SIM_NATIVE(TASK_STAND_STILL) { Task t; t.what = Do::stand; t.forMs = double(int32_t(a[2])); give(e, a[0], t); }
SIM_NATIVE(TASK_WANDER_STANDARD) { Task t; t.what = Do::wander; give(e, a[0], t); }
SIM_NATIVE(TASK_WANDER_IN_AREA) { Task t; t.what = Do::wander; getVec(a + 2, t.x, t.y, t.z); t.radius = std::max(2.0f, asFloat(a[4])); give(e, a[0], t); }
SIM_NATIVE(TASK_TURN_PED_TO_FACE_COORD) { Task t; t.what = Do::face; getVec(a + 2, t.x, t.y, t.z); t.forMs = double(int32_t(a[4])); give(e, a[0], t); }
SIM_NATIVE(TASK_ENTER_VEHICLE) { Task t; t.what = Do::enter; t.who = a[2]; t.forMs = double(int32_t(a[4])); t.seat = int(int32_t(a[5])); t.pace = paceOf(a[6]); give(e, a[0], t); }
SIM_NATIVE(TASK_LEAVE_VEHICLE) { Task t; t.what = Do::leave; if (e) { Mind& m = mind(*e); if (m.task.what == Do::leave) return; } give(e, a[0], t); }
SIM_NATIVE(TASK_COMBAT_PED) { if (e && e->ext.count("ambient") && mapOn()) cannot("crowd"); Task t; t.what = Do::fight; t.who = a[2]; give(e, a[0], t); }
SIM_NATIVE(TASK_FLEE_PED) { Task t; t.what = Do::flee; t.who = a[2]; give(e, a[0], t); }
SIM_NATIVE(TASK_ARREST_PED) { Task t; t.what = Do::arrest; t.who = a[2]; give(e, a[0], t); }
SIM_NATIVE(TASK_COWER) { Task t; t.what = Do::cower; t.forMs = double(int32_t(a[2])); if (e && e->inVeh) return; give(e, a[0], t); }
SIM_NATIVE(_TASK_INTIMIDATED_2) { Task t; t.what = Do::handsUp; t.who = a[2]; t.how = int(int32_t(a[4])); if (e && e->inVeh) return; give(e, a[0], t); }
SIM_NATIVE(_IS_PED_INTIMIDATED) { r[0] = e && able(*e, mind(*e)) && mind(*e).task.what == Do::handsUp; }
SIM_NATIVE(TASK_SET_CROUCH_MOVEMENT) { if (e && !e->inVeh) mind(*e).crouch = a[2] != 0; }
SIM_NATIVE(TASK_JUMP) { Task t; t.what = Do::jump; if (e && (e->inVeh || e->frozen || !able(*e, mind(*e)))) return; give(e, a[0], t); }
SIM_NATIVE(IS_PED_JUMPING) { r[0] = e && mind(*e).task.what == Do::jump; }
SIM_NATIVE(TASK_CLIMB) {
    if (!e || e->inVeh || e->frozen || !able(*e, mind(*e))) return;
    // Something right in front of it that stands on its height.
    float x, y, z;
    outOf(*e, 0, 1.0f, 0, x, y, z);
    for (const auto& [id, o] : g_world)
        if (o.kind != 1 && id != e->id && std::hypot(o.x - x, o.y - y) < (o.kind == 2 ? 2.2f : 1.3f) && std::fabs(o.z - e->z) < 2) { Task t; t.what = Do::climb; give(e, a[0], t); return; }
}
SIM_NATIVE(IS_PED_CLIMBING) { r[0] = e && mind(*e).task.what == Do::climb; }
SIM_NATIVE(IS_PED_VAULTING) { r[0] = e && mind(*e).task.what == Do::climb; }
void clearTasks(Ent* e, bool atOnce = false) {
    if (!e) return;
    Mind& m = mind(*e);
    const float speed = !atOnce && !e->inVeh && e->speed > 1 ? e->speed : 0;
    m.at = -1; m.list.clear(); m.aimTo = 0;
    order(*e, {});
    if (speed > 0) e->speed = speed;  // who walks or runs is let go of and slows down (live)
    e->activeScenario = 0; e->standingStill = false;
    if (e->inVeh && e->seat == -1) if (Ent* v = byId(e->inVeh)) v->hasDest = v->wander = false;
}
SIM_NATIVE(CLEAR_PED_TASKS) { clearTasks(e); }
SIM_NATIVE(CLEAR_PED_TASKS_IMMEDIATELY) { clearTasks(e, true); if (e) { mind(*e).clips.clear(); mind(*e).crouch = false; if (e->inVeh) standBeside(*e); } }

SIM_NATIVE(OPEN_SEQUENCE_TASK) {
    for (int i = 1; i < 64; ++i) if (!g_lists[i].used) { g_lists[i] = {}; g_lists[i].used = true; g_open = i; if (a[0]) *reinterpret_cast<int32_t*>(a[0]) = i; r[0] = uint64_t(i); return; }
}
SIM_NATIVE(CLOSE_SEQUENCE_TASK) { (void)a; g_open = -1; }
SIM_NATIVE(SET_SEQUENCE_TO_REPEAT) { const uint32_t i = uint32_t(a[0]); if (i < 64) g_lists[i].again = a[1] != 0; }
SIM_NATIVE(TASK_PERFORM_SEQUENCE) {
    const uint32_t i = uint32_t(a[2]);
    if (!e || i >= 64 || !g_lists[i].used || g_lists[i].list.empty()) return;
    Mind& m = mind(*e);
    m.list = g_lists[i].list; m.again = g_lists[i].again; m.at = 0;
    order(*e, m.list[0]);
}
SIM_NATIVE(CLEAR_SEQUENCE_TASK) { if (a[0]) { auto* p = reinterpret_cast<int32_t*>(a[0]); if (*p > 0 && *p < 64) g_lists[*p] = {}; *p = 0; } }
SIM_NATIVE(GET_SEQUENCE_PROGRESS) { r[0] = uint64_t(int64_t(e ? mind(*e).at : -1)); }

// The numbers the game's scripts ask after a task by: 0 and 1 are "under way", 7 is "none".
SIM_NATIVE(GET_SCRIPT_TASK_STATUS) {
    r[0] = 7;
    if (!e) return;
    const Do w = mind(*e).task.what;
    const int n = int(int32_t(a[2]));
    if ((n == 19 && w == Do::climb) || (n == 28 && w == Do::cower) || (n == 112 && w == Do::jump) || (n == 248 && w == Do::wander && mind(*e).task.radius > 0) || (n == 252 && w == Do::wander && mind(*e).task.radius <= 0)) r[0] = 1;
}
SIM_NATIVE(GET_IS_TASK_ACTIVE) { const int n = int(int32_t(a[2])); if (e) r[0] = (n == 343 && mind(*e).task.what == Do::fight) || (n == 435 && mind(*e).task.what == Do::cover && e->speed == 0); }
SIM_NATIVE(IS_PED_IN_COMBAT) { r[0] = e && e->health > 0 && mind(*e).task.what == Do::fight && (!a[2] || a[2] == mind(*e).task.who); }
SIM_NATIVE(IS_PED_FLEEING) { r[0] = e && mind(*e).task.what == Do::flee; }
SIM_NATIVE(_IS_PED_ARRESTING_ANY_PED) { r[0] = e && mind(*e).task.what == Do::arrest; }
SIM_NATIVE(IS_PED_BEING_ARRESTED) { if (e) for (const auto& [id, m] : g_minds) if (m.task.what == Do::arrest && m.task.who == e->id) r[0] = 1; }
SIM_NATIVE(TASK_ENTER_COVER) {
    if (!e) return;
    Task t; t.what = Do::cover;
    getVec(a + 12, t.x, t.y, t.z);
    give(e, a[0], t);
}

// ---- falling, sleeping, tied hands ----
SIM_NATIVE(_REQUEST_RAGDOLL_FOR_PED) {
    if (!e || e->inVeh || e->frozen || !e->ragdoll || !a[2]) return;
    const int ms = *reinterpret_cast<int32_t*>(a[2] + 4);
    clearTasks(e);
    mind(*e).ragdollTo = now() + std::max(200, ms); mind(*e).upAt = mind(*e).ragdollTo + 1500;
    r[0] = 1;
}
SIM_NATIVE(IS_PED_RAGDOLL) { r[0] = e && now() < mind(*e).ragdollTo; }
SIM_NATIVE(TASK_KNOCKED_OUT) { if (!e || e->inVeh || e->health <= 0 || e->invincible) return; clearTasks(e); Mind& m = mind(*e); if (!m.out) { m.out = true; m.downAt = now(); e->health = std::min(e->health, 10); } }
SIM_NATIVE(WAS_PED_KNOCKED_OUT) { r[0] = e && mind(*e).out; }
SIM_NATIVE(_REMOVE_KNOCKED_OUT_STATE) { if (!e || !mind(*e).out) return; mind(*e).out = false; mind(*e).upAt = now() + 2500; e->health = e->maxHealth / 2; }
SIM_NATIVE(CUFF_PED) { if (e) mind(*e).cuffed = true; }
SIM_NATIVE(UNCUFF_PED) { if (e) mind(*e).cuffed = false; }
SIM_NATIVE(SET_ENABLE_HANDCUFFS) { if (e) mind(*e).cuffed = a[2] != 0; }
SIM_NATIVE(IS_PED_CUFFED) { r[0] = e && mind(*e).cuffed; }
SIM_NATIVE(IS_PED_FALLING) { r[0] = e && e->inAir && !e->inVeh; }
SIM_NATIVE(IS_PED_SWIMMING) { float water = NAN; if (e) { simLayersAt(e->x, e->y, &water); r[0] = !std::isnan(water) && e->z < water + 0.3f && !e->inVeh; } }
SIM_NATIVE(IS_ENTITY_IN_WATER) { float water = NAN; if (e) { simLayersAt(e->x, e->y, &water); r[0] = !std::isnan(water) && e->z < water + 0.3f; } }
SIM_NATIVE(SET_ENTITY_VELOCITY) {
    if (!e || e->frozen || e->attachedTo) return;
    float x, y, z;
    getVec(a + 2, x, y, z);
    if (e->kind == 1) { if (e->inVeh) return; Mind& m = mind(*e); m.vx = x; m.vy = y; m.vz = z; e->speed = std::hypot(x, y); return; }
    if (!x && !y && !z) { e->ext.erase("vx"); e->ext.erase("vy"); e->ext.erase("vz"); e->speed = 0; return; }  // no push: it stays where it is
    e->ext["vx"] = x; e->ext["vy"] = y; e->ext["vz"] = z;
    e->speed = std::hypot(x, y);
}

// ---- how someone is ----
SIM_NATIVE(_SET_PED_DRUNKNESS) { if (e) mind(*e).drunk = asFloat(a[3]); }
SIM_NATIVE(_RESET_PED_DRUNKNESS) { if (e) mind(*e).drunk = 0; }
SIM_NATIVE(_HOW_DRUNK_IS_PED) { if (e) putFloat(r, mind(*e).drunk); }
SIM_NATIVE(_SET_PED_WETNESS_AMOUNT) { if (e) mind(*e).wet = asFloat(a[2]); }
SIM_NATIVE(CLEAR_PED_WETNESS) { if (e) mind(*e).wet = 0; }
SIM_NATIVE(_GET_PED_WETNESS_AMOUNT) { if (e) putFloat(r, mind(*e).wet); }
SIM_NATIVE(SET_PED_SWEAT) { if (e) mind(*e).sweat = asFloat(a[2]); }
SIM_NATIVE(_CLEAR_PED_SWEAT) { if (e) mind(*e).sweat = 0; }
SIM_NATIVE(_GET_PED_SWEAT) { if (e) putFloat(r, mind(*e).sweat); }
SIM_NATIVE(APPLY_PED_DAMAGE_PACK) { if (e) { mind(*e).blood = true; mind(*e).marks.push_back(uint32_t(a[2])); } }
SIM_NATIVE(CLEAR_PED_BLOOD_DAMAGE) { if (e) { mind(*e).blood = false; mind(*e).marks.clear(); } }
SIM_NATIVE(CLEAR_PED_DAMAGE_DECAL_BY_ZONE) { if (e) { mind(*e).blood = false; mind(*e).marks.clear(); } }
SIM_NATIVE(_IS_BLOODY) { r[0] = e && mind(*e).blood; }
SIM_NATIVE(_IS_DIRTY) { r[0] = e && mind(*e).dirt; }
SIM_NATIVE(CLEAR_PED_ENV_DIRT) { if (e) mind(*e).dirt = false; }
SIM_NATIVE(_FAKE_SET_PED_LOCO_INJURED) { if (e) mind(*e).limp = a[2] ? asFloat(a[3]) : 0; }
SIM_NATIVE(HAS_MOTION_TYPE_ASSET_LOADED) { (void)a; r[0] = 1; }
SIM_NATIVE(_SET_PED_DESIRED_LOCO_MOTION_TYPE) { cannot("gaits"); if (e) mind(*e).walk = uint32_t(a[2]); }
SIM_NATIVE(_CLEAR_PED_DESIRED_LOCO_MOTION_TYPE) { if (e) mind(*e).walk = 0; }
SIM_NATIVE(_PED_EMOTIONAL_PRESET_LOCO_MOTION) { if (e) mind(*e).feeling = uint32_t(a[2]); }
SIM_NATIVE(_PED_CLEAR_LOCO_MOTION) { if (e) mind(*e).feeling = 0; }

// ---- sides ----
uint32_t sideOf(const Ent& e) { const uint32_t s = mind(e).side; return s ? s : simJoaat(e.id == kPlayer ? "PLAYER" : e.gender ? "CIVFEMALE" : "CIVMALE"); }
std::map<std::pair<uint32_t, uint32_t>, int> g_feelings;
// What the game's own groups feel for the player, and the player for them, as read in the game.
int usual(uint32_t x, uint32_t y) {
    static const std::map<uint32_t, int> forPlayer = {{simJoaat("rel_player_ally"), 1}, {simJoaat("rel_player_like"), 2}, {simJoaat("rel_player_dislike"), 4}, {simJoaat("rel_player_enemy"), 5}, {simJoaat("rel_hate_all_peds"), 5}};
    const uint32_t player = simJoaat("PLAYER");
    if (x == y) return 1;
    if (x != player && y != player) return x == simJoaat("rel_hate_all_peds") || x == simJoaat("rel_hate_all_peds_but_player") ? 5 : 3;
    const auto it = forPlayer.find(x == player ? y : x);
    return it == forPlayer.end() ? 3 : it->second;
}
int feeling(const Ent& x, const Ent& y) { auto it = g_feelings.find({sideOf(x), sideOf(y)}); return it != g_feelings.end() ? it->second : usual(sideOf(x), sideOf(y)); }
// The groups there are: the game's own, and those a script made. Nobody is put in one that is not there.
std::unordered_set<uint32_t>& groups() {
    static std::unordered_set<uint32_t> all = [] {
        std::unordered_set<uint32_t> s;
        for (const char* n : {"player", "cop", "civmale", "civfemale", "rel_player_ally", "rel_player_like", "rel_player_dislike", "rel_player_enemy", "rel_player_cop", "rel_no_relationship", "rel_guard", "rel_bouncer", "rel_service",
                              "rel_hate_all_peds", "rel_hate_all_peds_but_player", "rel_gang_3am_club", "rel_gang_cashcity", "rel_gang_fap", "rel_gang_final_chapter", "rel_gang_gravellis", "rel_gang_guardia", "rel_gang_kingfishers",
                              "rel_gang_kolt_and_associates", "rel_gang_la_polilla_negra", "rel_gang_m7", "rel_gang_ptt", "rel_gang_russianmafia", "rel_gang_san_4_san"}) s.insert(simJoaat(n));
        return s;
    }();
    return all;
}
SIM_NATIVE(ADD_RELATIONSHIP_GROUP) { groups().insert(uint32_t(a[0])); if (a[1]) *reinterpret_cast<uint32_t*>(a[1]) = uint32_t(a[0]); r[0] = 1; }
SIM_NATIVE(SET_PED_RELATIONSHIP_GROUP_HASH) { if (e && groups().count(uint32_t(a[2]))) mind(*e).side = uint32_t(a[2]); }
SIM_NATIVE(GET_PED_RELATIONSHIP_GROUP_HASH) { if (e) r[0] = sideOf(*e); }
SIM_NATIVE(SET_RELATIONSHIP_BETWEEN_GROUPS) { g_feelings[{uint32_t(a[1]), uint32_t(a[2])}] = int(int32_t(a[0])); }
SIM_NATIVE(GET_RELATIONSHIP_BETWEEN_PEDS) { const Ent* o = find(a + 2); if (e && o) r[0] = uint64_t(feeling(*e, *o)); }
SIM_NATIVE(_IS_FRIENDLY_WITH_PED) { const Ent* o = find(a + 2); r[0] = e && o && feeling(*e, *o) <= 2; }
SIM_NATIVE(TASK_COMBAT_HATED_TARGETS) {
    if (!e) return;
    Ent* best = nullptr; float bd = std::max(5.0f, asFloat(a[4]));
    for (auto& [id, o] : g_world) if (o.kind == 1 && id != e->id && o.health > 0 && feeling(*e, o) == 5) { const float d = std::hypot(o.x - e->x, o.y - e->y); if (d < bd) { bd = d; best = &o; } }
    if (best) { Task t; t.what = Do::fight; t.who = best->id; give(e, a[0], t); }
}

// ---- carrying ----
SIM_NATIVE(_REQUEST_CARRIABLE_CONFIG) { (void)a; r[0] = 1; }
SIM_NATIVE(_HAS_REQUESTED_CARRIABLE_CONFIG_LOADED) { (void)a; r[0] = 1; }
SIM_NATIVE(_GET_CURRENT_OPTIMAL_CARRY_CONFIG) { (void)a; r[0] = 0x6D7A1C11u; }
void putDown(Ent& who) {
    Mind& m = mind(who);
    if (Ent* by = byId(m.carriedBy)) { mind(*by).carries = 0; float x, y, z; outOf(*by, 0, 0.8f, 0, x, y, z); who.x = x; who.y = y; who.z = by->z; }
    m.carriedBy = 0; m.inTrunk = 0;
}
SIM_NATIVE(TASK_CARRIABLE) {
    Ent* o = find(a + 3);
    if (!e || !o) return;
    if (o->kind == 2) { putDown(*e); mind(*e).inTrunk = o->id; return; }
    Task t; t.what = Do::carry; t.who = e->id; give(o, a[3], t);
}
SIM_NATIVE(GET_CARRIABLE_ENTITY_STATE) { if (e) r[0] = mind(*e).carriedBy ? 5 : mind(*e).inTrunk ? 7 : 0; }
SIM_NATIVE(_GET_CHARACTER_CARRYING_PED) { if (e) if (Ent* by = byId(mind(*e).inTrunk ? mind(*e).inTrunk : mind(*e).carriedBy)) putEnt(r, by); }  // or the car they lie in
SIM_NATIVE(_GET_FIRST_ENTITY_PED_IS_CARRYING) { if (e) if (Ent* o = byId(mind(*e).carries)) putEnt(r, o); }
SIM_NATIVE(DETACH_CARRIABLE_ENTITY) { if (e) putDown(*e); }
SIM_NATIVE(_TASK_DROP_CARRIED_ENTITY) { if (e) if (Ent* o = byId(mind(*e).carries)) putDown(*o); }

// ---- clips ----
// PLAY_ENTITY_SCRIPTED_ANIM(entity, record): dictionary at 0x08, clip at 0x0C, first phase 0x10, rate 0x14, filter 0x1C,
// for how long 0x28 (-1: as long as it is), how 0x38 (0 once, 1 again and again, 2 hold the last frame).
Clip* playing(Ent* e, uint32_t dict, uint32_t name) {
    if (e) for (Clip& c : mind(*e).clips) if (c.dict == dict && c.name == name) return &c;
    return nullptr;
}
float phaseOf(const Clip& c) {
    const double p = c.phase0 + (now() - c.t0) * c.rate / c.lengthMs;
    return float(c.mode == 1 ? p - std::floor(p) : std::min(1.0, p));
}
// Nobody loose stays tilted: upright again within a second. Held (frozen) or hung on something they stay so (live, 2026-12-31).
SIM_FRAME(balance) {
    (void)dt;
    for (auto& [id, e] : g_world) if (e.kind == 1 && !e.frozen && !e.attachedTo) { e.ext.erase("pitch"); e.ext.erase("roll"); }
}
SIM_FRAME(clips) {
    for (auto& [id, m] : g_minds)
        m.clips.erase(std::remove_if(m.clips.begin(), m.clips.end(), [](const Clip& c) { const double t = now() - c.t0; return (c.forMs >= 0 && t >= c.forMs) || (c.mode == 0 && c.phase0 + t * c.rate / c.lengthMs >= 1); }), m.clips.end());
}
SIM_NATIVE(PLAY_ENTITY_SCRIPTED_ANIM) {
    if (!e || !a[2]) return;
    const auto* p = reinterpret_cast<const uint8_t*>(a[2]);
    auto u = [&](int o) { uint32_t v; memcpy(&v, p + o, 4); return v; };
    auto f = [&](int o) { float v; memcpy(&v, p + o, 4); return v; };
    Clip c;
    c.dict = u(0x08); c.name = u(0x0C); c.phase0 = f(0x10); c.rate = f(0x14); c.filter = u(0x1C); c.mode = int(u(0x38) & 0xFFFF);
    const double seconds = clipSeconds(c.dict, c.name);
    if (seconds < 0) return;  // the game has no clip of that name
    c.lengthMs = seconds * 1000;
    c.forMs = int32_t(u(0x28)) >= 0 ? double(int32_t(u(0x28))) : -1; c.t0 = now();
    auto& l = mind(*e).clips;
    l.erase(std::remove_if(l.begin(), l.end(), [&](const Clip& o) { return o.filter == c.filter; }), l.end());
    l.push_back(c);
    if (!c.filter && !e->inVeh) { Mind& m = mind(*e); if (m.task.what != Do::nothing && m.task.what != Do::handsUp && m.task.what != Do::carry) order(*e, {}); }
    r[0] = 1;
}
SIM_NATIVE(IS_ENTITY_PLAYING_ANIM) { r[0] = playing(e, uint32_t(a[2]), uint32_t(a[3])) ? 1 : 0; }
SIM_NATIVE(GET_ENTITY_ANIM_CURRENT_TIME) { const Clip* c = playing(e, uint32_t(a[2]), uint32_t(a[3])); putFloat(r, c ? phaseOf(*c) : 0.0f); }
SIM_NATIVE(STOP_ENTITY_ANIM) { if (Clip* c = playing(e, uint32_t(a[2]), uint32_t(a[3]))) { c->forMs = now() - c->t0 + 120; r[0] = 1; } }
SIM_NATIVE(STOP_ANIM_TASK) { if (Clip* c = playing(e, uint32_t(a[2]), uint32_t(a[3]))) { c->forMs = 0; } }
// Dictionaries by their hash: one the game has is there a moment after it is asked for.
std::unordered_map<uint32_t, double> g_dicts;
SIM_NATIVE(DOES_ANIM_DICT_EXIST) { r[0] = clipSeconds(uint32_t(a[0]), 0) > -2; }
SIM_NATIVE(REQUEST_ANIM_DICT) { if (clipSeconds(uint32_t(a[0]), 0) > -2) g_dicts.try_emplace(uint32_t(a[0]), now() + 30); }
SIM_NATIVE(HAS_ANIM_DICT_LOADED) { const auto it = g_dicts.find(uint32_t(a[0])); r[0] = it != g_dicts.end() && now() >= it->second; }
SIM_NATIVE(REMOVE_ANIM_DICT) { g_dicts.erase(uint32_t(a[0])); }
}  // namespace truth
