// What is known of the game's models and clips, from the tables truth/data.mjs makes (none: middling sizes, and any clip
// is a real one), and how a thing stands in the world: its size, its tilt, a place in its own axes.
namespace truth {
constexpr float kPi = 3.14159265f;
Ent* byId(uint64_t id) { auto it = g_world.find(id); return it == g_world.end() ? nullptr : &it->second; }
struct Known { uint64_t key; uint16_t w, l, h; uint8_t kind, sort, seats, none; uint16_t top, mass, none2; int16_t lo[3], placed; };  // cm, km/h, 10 kg; lo: where its box begins, when placed is 1
#pragma pack(push, 1)
struct KnownClipRow { uint32_t dict, name; float seconds; };
#pragma pack(pop)
static_assert(sizeof(Known) == 32 && sizeof(KnownClipRow) == 12, "as truth/data.mjs writes them");
struct Table { const uint8_t* at = nullptr; size_t bytes = 0; };
Table tableOf(const wchar_t* file) {
    Table t;
    const HANDLE f = CreateFileW((std::wstring(kSimData) + file).c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
    if (f == INVALID_HANDLE_VALUE) return t;
    LARGE_INTEGER size{};
    GetFileSizeEx(f, &size);
    if (const HANDLE m = CreateFileMappingW(f, nullptr, PAGE_READONLY, 0, 0, nullptr)) {
        t.at = static_cast<const uint8_t*>(MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0));
        t.bytes = t.at ? size_t(size.QuadPart) : 0;
        CloseHandle(m);
    }
    CloseHandle(f);
    return t;
}
const Known* known(uint64_t model) {
    static const Table t = tableOf(L"sizes.bin");
    const auto *b = reinterpret_cast<const Known*>(t.at), *e = b + t.bytes / sizeof(Known), *p = std::lower_bound(b, e, model, [](const Known& k, uint64_t m) { return k.key < m; });
    return p != e && p->key == model ? p : nullptr;
}
// Whether the game has a model of this key at all; without the table every one is taken for real.
bool isModel(uint64_t model) {
    static const Table t = tableOf(L"names.bin");
    const auto* b = reinterpret_cast<const uint64_t*>(t.at);
    return !b || !t.bytes || std::binary_search(b, b + t.bytes / 8, model) || known(model);
}
// How high the ground is, from the squares of truth/data.mjs (GROUND there has the same numbers); false: open water.
// Without the table it is level at 5 m.
bool mapOn();  // a_map.inc
bool groundPoint(float x, float y, float& z);
bool landAt(float x, float y, float& z) {
    static const Table t = tableOf(L"heights.bin");
    constexpr int cols = 1438, rows = 1250;
    constexpr int16_t sea = -32768;
    z = 5;
    // Level all the same where the simulator starts and round its special places (g_sites in sim.cpp): checks count on their numbers.
    static constexpr float level[][3] = {{-3093.2f, -406.4f, 400}, {-2337.4f, -763.5f, 260}, {-1860.3f, -1001.5f, 150}, {3500, 3500, 150}, {2400, 2400, 150}};
    if (!mapOn()) for (const auto& l : level) if (std::hypot(x - l[0], y - l[1]) < l[2]) return true;
    if (t.bytes != size_t(cols) * rows * 2) return true;
    const auto* h = reinterpret_cast<const int16_t*>(t.at);
    const float fx = (x + 16500) / 16 - 0.5f, fy = (y + 8500) / 16 - 0.5f;
    if (!(fx >= 0 && fy >= 0 && fx < cols - 1 && fy < rows - 1)) return false;
    const int c = int(fx), r = int(fy);
    float sum = 0, weight = 0;
    for (int i = 0; i < 4; ++i) {
        const int16_t n = h[(r + i / 2) * cols + c + i % 2];
        const float w = (i % 2 ? fx - c : 1 - fx + c) * (i / 2 ? fy - r : 1 - fy + r);
        if (n != sea) { sum += w * n; weight += w; }
    }
    if (weight < 0.5f) return false;
    z = sum / weight / 50;
    if (mapOn()) {
        static std::unordered_map<uint64_t, float> had;  // asked for many times a frame: kept by the quarter metre
        if (had.size() > 200000) had.clear();
        const auto [it, fresh] = had.try_emplace(uint64_t(uint32_t(int32_t(std::floor(x * 4)))) << 32 | uint32_t(int32_t(std::floor(y * 4))), z);
        float exact;
        if (fresh && groundPoint(x, y, exact) && std::fabs(exact - z) < 6) it->second = exact;
        z = it->second;
    }
    return true;
}
const Table& clipTable() { static const Table t = tableOf(L"clips.bin"); return t; }
// How long a clip runs, or a negative number when the game has none of that name; -2: no clip of that dictionary at all.
double clipSeconds(uint32_t dict, uint32_t name) {
    const Table& t = clipTable();
    if (!t.at) return dict == simJoaat("bad_dict") ? -2 : 2.5;
    const auto *b = reinterpret_cast<const KnownClipRow*>(t.at), *e = b + t.bytes / sizeof(KnownClipRow);
    const auto before = [](const KnownClipRow& k, const std::pair<uint32_t, uint32_t>& w) { return k.dict != w.first ? k.dict < w.first : k.name < w.second; };
    const auto p = std::lower_bound(b, e, std::make_pair(dict, name), before);
    if (p != e && p->dict == dict && p->name == name) return p->seconds > 0 ? p->seconds : 2.5;
    const auto q = std::lower_bound(b, e, std::make_pair(dict, 0u), before);
    return q != e && q->dict == dict ? -1 : -2;
}

// ---- size ----
struct Box { float lo[3], hi[3]; };
constexpr float kRide = 0.5f;  // a vehicle's own position over the ground it stands on
float topSpeed(const Ent& v) {  // m/s
    const Known* k = known(v.model);
    return k && k->kind == 2 && k->top ? float(k->top) / 3.6f : 40.0f + float(v.model % 12);
}
bool animal(uint64_t model) { const Known* k = known(model); return k && k->kind == 1 && (k->sort & 2); }
float standsAt(const Ent& e) { return animal(e.model) ? 0.42f : 1.0f; }  // how high over the floor a person's or an animal's position is
// Half as wide and long on either side of its middle; a thing stands on its position, a vehicle's and a person's is higher.
Box boxOf(uint64_t model, int kind) {
    const Known* k = known(model);
    if (k) kind = k->kind;
    if (kind == 1 && mapOn()) {  // the box the game has for them all, arms and all (live)
        if (animal(model)) return {{-0.193f, -0.495f, -0.42f}, {0.193f, 0.79f, 0.45f}};
        if (k && (k->sort & 1) && model != g_world[kPlayer].model) return {{-0.595f, -0.276f, -1}, {0.595f, 0.25f, 0.865f}};
        return {{-0.665f, -0.27f, -1}, {0.665f, 0.25f, 1.01f}};
    }
    float w = 0.6f, l = 0.5f, h = 1.85f;
    if (k) { w = k->w / 100.0f; l = k->l / 100.0f; h = k->h / 100.0f; }
    else if (kind == 2) { w = 1.95f; l = 4.7f; h = 1.45f; }
    else if (kind != 1) { w = 1.6f + float(model % 7) * 0.1f; l = 3.5f + float((model >> 8) % 40) * 0.2f; h = 1.2f + float((model >> 16) % 10) * 0.1f; }
    if (kind == 1 && animal(model)) { w = 0.35f; l = 1.0f; h = 0.75f; }
    const float under = kind == 2 ? kRide : kind == 1 ? animal(model) ? 0.42f : 1.0f : 0.0f;
    if (k && k->placed) return {{k->lo[0] / 100.0f, k->lo[1] / 100.0f, k->lo[2] / 100.0f}, {k->lo[0] / 100.0f + w, k->lo[1] / 100.0f + l, k->lo[2] / 100.0f + h}};
    return {{-w / 2, -l / 2, -under}, {w / 2, l / 2, h - under}};
}
Box boxOf(const Ent& e) {
    Box b = boxOf(e.model, e.kind);
    const auto s = e.ext.find("scale");
    if (e.kind == 3 && s != e.ext.end() && s->second > 0) for (int i = 0; i < 3; ++i) { b.lo[i] *= float(s->second); b.hi[i] *= float(s->second); }
    return b;
}

// ---- how it stands: about its own length (roll), then its width (pitch), then upright (heading) ----
struct Axes { float x[3], y[3], z[3]; };
void tilt(const Ent& e, float& pitch, float& roll, float& yaw) {
    const auto n = [&](const char* k) { const auto it = e.ext.find(k); return it == e.ext.end() ? 0.0f : float(it->second); };
    pitch = roll = 0; yaw = e.heading;
    if (e.attachedTo) { pitch = n("attachRotRadX"); roll = n("attachRotRadY"); }
    else if (e.ext.count("pitch")) { pitch = n("pitch"); roll = n("roll"); }
}
Axes axesOf(const Ent& e) {
    float p, q, h;
    tilt(e, p, q, h);
    const float cp = std::cos(p), sp = std::sin(p), cr = std::cos(q), sr = std::sin(q), c = std::cos(h), s = std::sin(h);
    return {{c * cr - s * sp * sr, s * cr + c * sp * sr, -cp * sr}, {-s * cp, c * cp, sp}, {c * sr + s * sp * cr, s * sr - c * sp * cr, cp * cr}};
}
// A place given in something's own axes (x right, y ahead, z up), in the world.
void outOf(const Ent& e, float ox, float oy, float oz, float& x, float& y, float& z) {
    const Axes m = axesOf(e);
    x = e.x + m.x[0] * ox + m.y[0] * oy + m.z[0] * oz;
    y = e.y + m.x[1] * ox + m.y[1] * oy + m.z[1] * oz;
    z = e.z + m.x[2] * ox + m.y[2] * oy + m.z[2] * oz;
}
void into(const Axes& m, float dx, float dy, float dz, float* out) {
    out[0] = m.x[0] * dx + m.x[1] * dy + m.x[2] * dz;
    out[1] = m.y[0] * dx + m.y[1] * dy + m.y[2] * dz;
    out[2] = m.z[0] * dx + m.z[1] * dy + m.z[2] * dz;
}
SIM_NATIVE(SET_ENTITY_ROTATION) {
    if (!e) return;
    float x, y, z;
    getVec(a + 2, x, y, z);
    e->ext["pitch"] = x; e->ext["roll"] = y; e->heading = z;  // radians, as the game takes them
}
SIM_NATIVE(GET_ENTITY_ROTATION) {
    if (!e) return;
    float p, q, h;
    tilt(*e, p, q, h);
    const Ent* host = e->attachedTo ? byId(e->attachedTo) : nullptr;
    // The right wheels of a vehicle hang the other way round (live, Dec 2026: roll 3.142 on wheel_rf, 0 on wheel_lf).
    if (host && host->kind == 2 && (e->ext["attachBone"] == 4 || e->ext["attachBone"] == 6)) { q += kPi; h = 2 * host->heading - h; }
    const auto deg = [](float v) { return std::atan2(std::sin(v), std::cos(v)) * 180 / kPi; };
    putVec(r, deg(p), deg(q), deg(h));
}
SIM_NATIVE(GET_MODEL_DIMENSIONS) {
    auto *lo = reinterpret_cast<float*>(a[1]), *hi = reinterpret_cast<float*>(a[2]);
    if (!lo || !hi) return;
    if (g_stageMotionFixture && a[0] == sim_stage_motion::kModel) { std::copy_n(sim_stage_motion::kMin, 3, lo); std::copy_n(sim_stage_motion::kMax, 3, hi); return; }
    int kind = 3;
    for (const auto& [id, o] : g_world) if (o.model == a[0]) { kind = o.kind; break; }
    const Box b = boxOf(a[0], kind);
    std::copy_n(b.lo, 3, lo); std::copy_n(b.hi, 3, hi);
}
SIM_NATIVE(IS_PED_HUMAN) { r[0] = e && e->kind == 1 && !animal(e->model); }
SIM_NATIVE(IS_PED_MALE) { if (e && e->kind == 1) { const Known* k = known(e->model); r[0] = k && k->kind == 1 ? !(k->sort & 1) : e->gender == 0; } }

// ---- rays: they meet the ground (ext/w1.inc), and the boxes of vehicles (flag 2), people (4 or 8) and things (16) ----
struct Met { bool hit = false; float x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0; uint32_t material = 0; uint64_t ent = 0; int kind = 0; };
std::unordered_map<int64_t, Met> g_met;
int64_t g_nextRay = 0x4000;
bool hasHood(const Ent& e) { const Known* k = e.kind == 2 ? known(e.model) : nullptr; return e.kind == 2 && (!k || k->sort == 1); }
struct Wall; bool wallHit(float x0, float y0, float z0, float x1, float y1, float z1, float& t, float* n, uint32_t& material);  // a_map.inc
Met cast(float x0, float y0, float z0, float x1, float y1, float z1, int flags, uint64_t ignore, float wide = 0) {
    const W1Test g = w1Probe(x0, y0, z0, x1, y1, z1, flags & ~6, ignore);
    Met m;
    const float dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    float best = 2;
    if (g.hit) {
        m.hit = true; m.x = g.x; m.y = g.y; m.z = g.z; m.nz = g.nz; m.material = g.material;
        const float n = dx * dx + dy * dy + dz * dz;
        best = n > 0 ? ((g.x - x0) * dx + (g.y - y0) * dy + (g.z - z0) * dz) / n : 0;
    }
    const bool sounding = dx == 0 && dy == 0 && std::fabs(dz) > 60;  // a search for floors: a bin or a hedge on file is none
    float wall = 2, side[3] = {}; uint32_t made = 0;
    if ((flags & 1) && wallHit(x0, y0, z0, x1, y1, z1, wall, side, made) && wall < best) { m = {true, x0 + dx * wall, y0 + dy * wall, z0 + dz * wall, side[0], side[1], side[2], made, 0, 0}; best = wall; }
    for (const auto& [id, o] : g_world) for (int part = 0; part < (hasHood(o) ? 2 : 1); ++part) {
        if (id == ignore || o.inVeh || (o.ext.count("collisionOff") && o.ext.at("collisionOff") != 0)) continue;
        if (!(o.kind == 2 ? flags & 2 : o.kind == 1 ? flags & 12 : flags & 16)) continue;
        if (sounding && o.ext.count("map")) continue;
        if (std::hypot(o.x - (x0 + x1) / 2, o.y - (y0 + y1) / 2) > std::hypot(dx, dy) / 2 + 80) continue;
        const Axes ax = axesOf(o);
        Box b = boxOf(o);
        if (hasHood(o)) {  // the body up to the windows, and the cabin on it: the hood is lower than the roof
            const float high = b.hi[2] - b.lo[2], l = b.hi[1];
            if (part) { b.lo[2] += high * 0.6f; b.lo[1] = -l * 0.75f; b.hi[1] = l * 0.3f; } else b.hi[2] -= high * 0.35f;
        }
        float p[3], d[3], t0 = 0, t1 = best;
        into(ax, x0 - o.x, y0 - o.y, z0 - o.z, p);
        into(ax, dx, dy, dz, d);
        int side = -1; float sign = 0; bool through = true;
        for (int i = 0; i < 3 && through; ++i) {
            const float lo = b.lo[i] - wide, hi = b.hi[i] + wide;
            if (std::fabs(d[i]) < 1e-7f) { through = p[i] >= lo && p[i] <= hi; continue; }
            float a0 = (lo - p[i]) / d[i], a1 = (hi - p[i]) / d[i], s = -1;
            if (a0 > a1) { std::swap(a0, a1); s = 1; }
            if (a0 > t0) { t0 = a0; side = i; sign = s; }
            t1 = std::min(t1, a1);
            through = t0 <= t1;
        }
        if (!through || side < 0 || t0 >= best || t0 > 1) continue;  // side < 0: it starts inside, and what it starts in it does not meet
        best = t0;
        const float* n = side == 0 ? ax.x : side == 1 ? ax.y : ax.z;
        m = {true, x0 + dx * t0, y0 + dy * t0, z0 + dz * t0, n[0] * sign, n[1] * sign, n[2] * sign, 0x2D3A9C1Fu, id, o.kind};
    }
    return m;
}
int64_t ray(const uint64_t* a, float wide, int flags, uint64_t ignore) {
    float x0, y0, z0, x1, y1, z1;
    getVec(a, x0, y0, z0); getVec(a + 2, x1, y1, z1);
    g_met[g_nextRay] = cast(x0, y0, z0, x1, y1, z1, flags, ignore, wide);
    return g_nextRay++;
}
void rayResult(const uint64_t* a, uint64_t* r, bool material) {
    const auto it = g_met.find(int64_t(int32_t(a[0])));
    if (it == g_met.end()) { r[0] = 0; return; }  // no such test: failed
    const Met t = it->second;
    g_met.erase(it);
    if (a[1]) *reinterpret_cast<uint64_t*>(a[1]) = t.hit;
    w1WriteVec(a[2], t.x, t.y, t.z);
    w1WriteVec(a[3], t.nx, t.ny, t.nz);
    if (material && a[4]) *reinterpret_cast<uint64_t*>(a[4]) = t.material;
    if (auto* c = reinterpret_cast<uint64_t*>(material ? a[5] : a[4])) { c[0] = t.ent; c[1] = t.ent ? tagOf(t.kind) : 0; }
    r[0] = 2;
}
SIM_NATIVE(START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE) { r[0] = uint64_t(ray(a, 0, int(int32_t(a[4])), a[5])); }
SIM_NATIVE(START_SHAPE_TEST_LOS_PROBE) { r[0] = uint64_t(ray(a, 0, int(int32_t(a[4])), a[5])); }
SIM_NATIVE(START_SHAPE_TEST_CAPSULE) { r[0] = uint64_t(ray(a, asFloat(a[4]), int(int32_t(a[5])), a[6])); }
SIM_NATIVE(START_SHAPE_TEST_SWEPT_SPHERE) { r[0] = uint64_t(ray(a, asFloat(a[4]), int(int32_t(a[5])), a[6])); }
SIM_NATIVE(GET_SHAPE_TEST_RESULT) { rayResult(a, r, false); }
SIM_NATIVE(GET_SHAPE_TEST_RESULT_INCLUDING_MATERIAL) { rayResult(a, r, true); }

// What a thing rests on: the ground, or the top of what stands on it.
bool restsAt(const Ent& e, float from, float& z) {
    float g = 0;
    const bool any = simSupportBelow(e.x, e.y, from, g);
    const Met m = cast(e.x, e.y, from, e.x, e.y, any ? g : from - 3, 2 | 16, e.id);
    if (m.hit && m.ent) { const Ent* on = byId(m.ent); if (on && on->attachedTo != e.id && m.nz > 0.7f) { z = m.z; return true; } }
    z = g;
    return any;
}
}  // namespace truth
