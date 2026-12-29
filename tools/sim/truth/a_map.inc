// The real map round the script, from the tables truth/map.mjs makes: the exact ground beside lamps and road markers, the
// roads, houses to walk round and stand on, rooms with walls and openings, doors, things that stand about, and the places
// where people do something. Only the squares that are asked for are ever read. It is there when AUTEUR_SIM_MAP is set
// (tools/sim-run.mjs does) and the tables are; else the simulator has its level ground, made-up houses and grid of streets.
namespace truth {
template <class T> struct Squares {  // as squares() in map.mjs writes them
    const T* items = nullptr; const uint32_t* starts = nullptr;
    float cell = 1, west = 0, south = 0; int cols = 0, rows = 0, count = 0;
    explicit Squares(const wchar_t* file) {
        const Table t = tableOf(file);
        if (t.bytes < 28) return;
        int32_t size = 0;
        memcpy(&cell, t.at, 4); memcpy(&west, t.at + 4, 4); memcpy(&south, t.at + 8, 4);
        memcpy(&cols, t.at + 12, 4); memcpy(&rows, t.at + 16, 4); memcpy(&count, t.at + 20, 4); memcpy(&size, t.at + 24, 4);
        const size_t head = 28 + (size_t(cols) * rows + 1) * 4;
        if (size != sizeof(T) || t.bytes != head + size_t(count) * sizeof(T)) { count = 0; return; }
        starts = reinterpret_cast<const uint32_t*>(t.at + 28);
        items = reinterpret_cast<const T*>(t.at + head);
    }
    template <class F> void around(float x, float y, float reach, F each) const {
        if (!items) return;
        const int c0 = std::max(0, int(std::floor((x - reach - west) / cell))), c1 = std::min(cols - 1, int(std::floor((x + reach - west) / cell)));
        const int r0 = std::max(0, int(std::floor((y - reach - south) / cell))), r1 = std::min(rows - 1, int(std::floor((y + reach - south) / cell)));
        for (int r = r0; r <= r1; ++r) for (int c = c0; c <= c1; ++c) for (uint32_t i = starts[r * cols + c]; i < starts[r * cols + c + 1]; ++i) each(items[i], i);
    }
};
#pragma pack(push, 1)
struct PointRow { float x, y, z, weight; };
struct RoadRow { float x, y, z, heading; uint32_t street; };
struct ThingRow { float x, y, z, heading, lo[3], hi[3]; uint64_t model; uint32_t prop, inRoom; };
struct RoomRow { float x, y, z, heading, lo[3], hi[3], ox, oy; uint32_t id, name, room, key; };  // x, y: the square it is filed in
struct WayRow { float x, y, low, top, wide, heading; uint32_t id, out; };
struct SpotRow { float x, y, z, heading; uint32_t what; };
#pragma pack(pop)
static_assert(sizeof(ThingRow) == 56 && sizeof(RoomRow) == 64 && sizeof(WayRow) == 32 && sizeof(SpotRow) == 20, "as map.mjs writes them");
const Squares<PointRow>& pointsMap() { static const Squares<PointRow> s(L"points.bin"); return s; }
const Squares<RoadRow>& roadsMap() { static const Squares<RoadRow> s(L"roads.bin"); return s; }
const Squares<ThingRow>& solidsMap() { static const Squares<ThingRow> s(L"solids.bin"); return s; }
const Squares<ThingRow>& leavesMap() { static const Squares<ThingRow> s(L"leaves.bin"); return s; }
const Squares<RoomRow>& roomsMap() { static const Squares<RoomRow> s(L"rooms.bin"); return s; }
const Squares<WayRow>& waysMap() { static const Squares<WayRow> s(L"ways.bin"); return s; }
const Squares<SpotRow>& spotsMap() { static const Squares<SpotRow> s(L"spots.bin"); return s; }
bool mapOn() { static const bool on = getenv("AUTEUR_SIM_MAP") && roadsMap().count > 0 && solidsMap().count > 0; return on; }

// A place in the axes of something that stands upright.
void flat(float ox, float oy, float heading, float x, float y, float& u, float& v) {
    const float c = std::cos(heading), s = std::sin(heading), dx = x - ox, dy = y - oy;
    u = c * dx + s * dy; v = -s * dx + c * dy;
}

// ---- the ground: what stands on it within 12 m says how high it is; a mean of the nearest that agree ----
bool groundPoint(float x, float y, float& z) {
    if (!mapOn()) return false;
    std::pair<float, float> best[8]; int n = 0;  // distance, height
    pointsMap().around(x, y, 12, [&](const PointRow& p, uint32_t) {
        const float d = std::hypot(p.x - x, p.y - y);
        if (d > 12 || (n == 8 && d >= best[7].first)) return;
        int i = n < 8 ? n++ : 7;
        for (; i > 0 && best[i - 1].first > d; --i) best[i] = best[i - 1];
        best[i] = {d, p.z};
    });
    if (!n) return false;
    float h[8]; for (int i = 0; i < n; ++i) h[i] = best[i].second;
    std::sort(h, h + n);
    const float middle = h[int(float(n - 1) * 0.4f)];
    float sum = 0, weight = 0;
    for (int i = 0; i < n; ++i) if (std::fabs(best[i].second - middle) < 0.8f) { const float w = 1 / (best[i].first * best[i].first + 1); sum += w * best[i].second; weight += w; }
    z = weight > 0 ? sum / weight : middle;
    return true;
}

// ---- rooms ----
struct InRoom { const RoomRow* room = nullptr; float floor = 0, top = 0; };
template <class F> void roomsOver(float x, float y, F each) {
    if (!mapOn()) return;
    std::vector<std::pair<uint32_t, uint32_t>> had;  // a room is filed in every square it reaches
    roomsMap().around(x, y, 0.1f, [&](const RoomRow& r, uint32_t) {
        float u, v;
        flat(r.ox, r.oy, r.heading, x, y, u, v);
        if (u < r.lo[0] || u > r.hi[0] || v < r.lo[1] || v > r.hi[1]) return;
        const std::pair<uint32_t, uint32_t> key{r.id, r.room};
        if (std::find(had.begin(), had.end(), key) != had.end()) return;
        had.push_back(key);
        each(r, r.z + r.lo[2], r.z + r.hi[2]);
    });
}
InRoom roomAt(float x, float y, float z) {
    InRoom best;
    // The first room of an interior is what is outside it, as wide as the whole: only when no other covers the place.
    roomsOver(x, y, [&](const RoomRow& r, float lo, float hi) { if (z > lo - 0.3f && z < hi && (!best.room || !best.room->room || (r.room && hi - lo < best.top - best.floor))) best = {&r, lo, hi}; });
    return best;
}
SimInterior* mapInterior(int id) {
    for (SimInterior& i : g_interiors) if (i.id == id) return &i;
    return nullptr;
}
int mapInteriorAt(float x, float y, float z) {
    InRoom in = roomAt(x, y, z);
    // The game has a doorstep belong to the interior too.
    for (int k = 0; k < 4 && !in.room; ++k) in = roomAt(x + (k == 0 ? 0.9f : k == 1 ? -0.9f : 0), y + (k == 2 ? 0.9f : k == 3 ? -0.9f : 0), z);
    if (!in.room) return 0;
    if (!mapInterior(int(in.room->id))) g_interiors.push_back({int(in.room->id), in.room->ox, in.room->oy, 0, 0, 0, 0, in.room->ox, in.room->oy, in.room->z, in.room->name, -1, 500});
    return int(in.room->id);
}
bool mapInteriorReady(int id) {  // those round the player are loaded without being asked for
    const SimInterior* i = mapInterior(id);
    const Ent& me = g_world[kPlayer];
    return i && ((i->pinnedMs >= 0 && simNowMs() - i->pinnedMs >= i->readyAfterMs) || std::hypot(me.x - i->ax, me.y - i->ay) < 90 || int([&] { const InRoom r = roomAt(me.x, me.y, me.z); return r.room ? r.room->id : 0u; }()) == id);
}

SIM_NATIVE(GET_INTERIOR_FROM_ENTITY) { if (e) r[0] = uint64_t(simInteriorAt(e->x, e->y, e->z)); }
SIM_NATIVE(GET_ROOM_KEY_FROM_ENTITY) { if (e && mapOn()) if (const InRoom in = roomAt(e->x, e->y, e->z); in.room) r[0] = in.room->key; }

// ---- every surface over a place beside the ground: roofs and the floors of rooms ----
struct Slab { float z; int kind, interior; };
// Under a road on pillars lies the ground too: what stands round about stands there, and nothing but the road is as high.
bool underRoad(float x, float y, float ground, float& z) {
    std::vector<float> low; int level = 0;
    pointsMap().around(x, y, 30, [&](const PointRow& p, uint32_t) {
        if (p.weight > 2 || std::hypot(p.x - x, p.y - y) > 30) return;
        if (p.z < ground - 4) low.push_back(p.z); else if (std::fabs(p.z - ground) < 2) ++level;
    });
    if (low.size() < 3 || level * 2 > int(low.size())) return false;
    std::nth_element(low.begin(), low.begin() + low.size() / 2, low.end());
    z = low[low.size() / 2];
    return true;
}
const std::vector<Slab>& slabsAt(float x, float y, float ground) {
    static std::unordered_map<uint64_t, std::vector<Slab>> had;
    if (had.size() > 40000) had.clear();
    const uint64_t key = uint64_t(uint32_t(int32_t(std::floor(x * 4)))) << 32 | uint32_t(int32_t(std::floor(y * 4)));
    const auto [it, fresh] = had.try_emplace(key);
    if (!fresh) return it->second;
    std::vector<Slab>& out = it->second;
    if (float low; underRoad(x, y, ground, low)) out.push_back({low, 0, 0});
    solidsMap().around(x, y, 75, [&](const ThingRow& t, uint32_t) {
        if (t.prop) return;
        float u, v;
        flat(t.x, t.y, t.heading, x, y, u, v);
        const float top = t.z + t.hi[2];
        if (u < t.lo[0] || u > t.hi[0] || v < t.lo[1] || v > t.hi[1] || std::fabs(top - ground) < 1) return;
        for (const Slab& s : out) if (std::fabs(s.z - top) < 1.2f) return;
        out.push_back({top, 1, 0});
    });
    float ceiling = -1e9f;
    roomsOver(x, y, [&](const RoomRow& r, float lo, float hi) {
        if (!r.room) return;
        ceiling = std::max(ceiling, hi);
        for (const Slab& s : out) if (s.kind == 2 && std::fabs(s.z - lo) < 0.6f) return;
        out.push_back({lo, 2, int(r.id)});
        mapInteriorAt(x, y, lo + 0.5f);
    });
    if (ceiling > -1e8f && std::none_of(out.begin(), out.end(), [&](const Slab& s) { return s.kind == 1 && s.z > ceiling - 0.5f; })) out.push_back({ceiling + 0.4f, 1, 0});
    return out;
}
void mapLayers(float x, float y, std::vector<SimLayer>& out) {
    if (!mapOn()) return;
    const float ground = out.empty() ? 0 : out[0].s.z;
    const Ent& me = g_world[kPlayer];
    const bool close_ = std::hypot(me.x - x, me.y - y) < 90;  // round the player every room is loaded, however far off its interior's middle is
    for (const Slab& s : slabsAt(x, y, ground)) {
        const bool loaded = !s.interior || close_ || mapInteriorReady(s.interior);
        // The floor of a shop lies on the ground: there is one of the two, not both.
        if (loaded && s.kind == 1 && s.z > ground + 40 && std::hypot(me.x - x, me.y - y) < 3) cannot("roofs");
        if (loaded && s.kind == 2 && !out.empty() && std::fabs(out[0].s.z - s.z) < 1.5f && out[0].s.kind == 0) out.erase(out.begin());
        out.push_back({{s.z, s.kind, s.interior, s.kind == 2 ? kMatTile : s.kind == 0 ? kMatAsphalt : kMatConcrete}, loaded, -1});
    }
}

// ---- the roads: the markers in their middle; a road runs the way they point ----
struct RoadSpot { bool there = false; float x = 0, y = 0, z = 0, heading = 0, away = 0, nx = 0, ny = 0, nz = 0; uint32_t street = 0; };  // n: the marker it was found by
// With a height, a road on another level (over a bridge, under it) counts as further away.
RoadSpot roadBy(float x, float y, float reach = 400, float z = 1e9f) {
    RoadSpot best;
    if (!mapOn()) {  // made up: they run north and south, one every 60 m, 8 m wide
        best.there = true; best.x = std::round(x / 60.0f) * 60.0f; best.y = std::round(y / 8) * 8; best.away = std::fabs(x - best.x);
        simSupportBelow(best.x, y, 500, best.z);
        return best;
    }
    best.away = 1e9f;
    float least = 1e9f;
    for (float r : {24.0f, 80.0f, reach}) {
        roadsMap().around(x, y, r, [&](const RoadRow& p, uint32_t) { const float d = std::hypot(p.x - x, p.y - y), all = d + (z > 1e8f ? 0 : 4 * std::max(0.0f, std::fabs(p.z - z) - 3)); if (all < least) { least = all; best = {true, p.x, p.y, p.z, p.heading, d, 0, 0, 0, p.street}; } });
        if (best.there && least <= r) break;
    }
    if (!best.there || best.away > reach) { best.there = false; return best; }
    best.nx = best.x; best.ny = best.y; best.nz = best.z;
    // Markers are up to 25 m apart: the place on the road is the one beside the place that was asked about.
    const float ux = -std::sin(best.heading), uy = std::cos(best.heading), along = std::max(-13.0f, std::min(13.0f, (x - best.x) * ux + (y - best.y) * uy));
    best.x += ux * along; best.y += uy * along; best.away = std::hypot(x - best.x, y - best.y);
    float g = best.z;
    if (landAt(best.x, best.y, g) && std::fabs(g - best.z) < 2) best.z = g;
    return best;
}
bool onRoad(float x, float y) { const RoadSpot s = roadBy(x, y, 40); return s.there && s.away < 4.0f; }
// Two places on one road have the same number (truth/map.mjs follows its markers).
int roadNumber(const RoadSpot& s) { return mapOn() ? int(s.street) : int(s.x / 60); }

// ---- houses and rooms in the way of a ray ----
struct Wall { bool hit = false; float t = 2, n[3] = {0, 0, 0}; uint32_t material = 0; };
// Where a ray goes into a box and out of it again; the side it goes through, and which way that looks.
bool through(const float* lo, const float* hi, const float* p, const float* d, float& t0, float& t1, int& in, int& out) {
    t0 = -1e9f; t1 = 1e9f; in = out = 0;
    for (int i = 0; i < 3; ++i) {
        if (std::fabs(d[i]) < 1e-7f) { if (p[i] < lo[i] || p[i] > hi[i]) return false; continue; }
        const float a = (lo[i] - p[i]) / d[i], b = (hi[i] - p[i]) / d[i], first = std::min(a, b), last = std::max(a, b);
        if (first > t0) { t0 = first; in = i; }
        if (last < t1) { t1 = last; out = i; }
    }
    return t0 < t1;
}
void turnBack(float heading, int side, float sign, float* n) {
    const float c = std::cos(heading), s = std::sin(heading);
    n[0] = side == 0 ? c * sign : side == 1 ? -s * sign : 0; n[1] = side == 0 ? s * sign : side == 1 ? c * sign : 0; n[2] = side == 2 ? sign : 0;
}
bool opening(uint32_t id, float x, float y, float z) {  // a doorway or a window in the wall of a room there
    bool is = false;
    waysMap().around(x, y, 4, [&](const WayRow& w, uint32_t) {
        if (is || w.id != id || z < w.low - 0.1f || z > w.top + 0.1f) return;
        float u, v;
        flat(w.x, w.y, w.heading, x, y, u, v);
        is = std::fabs(u) <= w.wide / 2 && std::fabs(v) < 0.7f;
    });
    return is;
}
Wall wallAt(float x0, float y0, float z0, float x1, float y1, float z1) {
    Wall best;
    if (!mapOn()) return best;
    const float dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, half = std::hypot(dx, dy) / 2;
    if (half > 400) return best;
    const auto local = [&](float ox, float oy, float oz, float h, float* p, float* d) { flat(ox, oy, h, x0, y0, p[0], p[1]); p[2] = z0 - oz; flat(0, 0, h, dx, dy, d[0], d[1]); d[2] = dz; };
    solidsMap().around((x0 + x1) / 2, (y0 + y1) / 2, half + 75, [&](const ThingRow& t, uint32_t) {
        if (t.prop) return;
        float p[3], d[3], a, b; int in, out;
        local(t.x, t.y, t.z, t.heading, p, d);
        if (!through(t.lo, t.hi, p, d, a, b, in, out) || a < 0 || a > 1 || a >= best.t) return;  // from inside a house its walls are those of its rooms
        best.hit = true; best.t = a; best.material = kMatConcrete;
        turnBack(t.heading, in, d[in] > 0 ? -1.0f : 1.0f, best.n);
    });
    std::vector<std::pair<uint32_t, uint32_t>> had;
    const uint32_t startsIn = [&] { const InRoom r = roomAt(x0, y0, z0); return r.room ? r.room->id : 0u; }();
    roomsMap().around((x0 + x1) / 2, (y0 + y1) / 2, half + 1, [&](const RoomRow& r, uint32_t) {
        const std::pair<uint32_t, uint32_t> key{r.id, r.room};
        if (!r.room || std::find(had.begin(), had.end(), key) != had.end()) return;
        had.push_back(key);
        float p[3], d[3], a, b; int in, out;
        local(r.ox, r.oy, r.z, r.heading, p, d);
        if (!through(r.lo, r.hi, p, d, a, b, in, out) || b < 0 || a > 1) return;
        const auto meets = [&](float t, int side, float sign) {
            if (t < 0 || t > 1 || t >= best.t) return;
            const float x = x0 + dx * t, y = y0 + dy * t, z = z0 + dz * t, len = std::sqrt(dx * dx + dy * dy + dz * dz), on = len > 0 ? 0.35f / len : 0;
            if (side != 2) {
                if (opening(r.id, x, y, z)) return;
                const InRoom next = roomAt(x + dx * on, y + dy * on, z + dz * on);  // boxes of rooms touch where there is no wall between them
                if (next.room && next.room->id == r.id && next.room->room != r.room && next.room->room) return;
            }
            best.hit = true; best.t = t; best.material = side == 2 ? kMatTile : kMatConcrete;
            turnBack(r.heading, side, sign, best.n);
        };
        if (out == 2 || startsIn == r.id) meets(b, out, d[out] > 0 ? -1.0f : 1.0f);
        if (in != 2 && a > 0 && startsIn != r.id) meets(a, in, d[in] > 0 ? -1.0f : 1.0f);
    });
    return best;
}

bool wallHit(float x0, float y0, float z0, float x1, float y1, float z1, float& t, float* n, uint32_t& material) {
    const Wall w = wallAt(x0, y0, z0, x1, y1, z1);
    if (!w.hit) return false;
    t = w.t; material = w.material; std::copy_n(w.n, 3, n);
    return true;
}
int mapSpots(float x, float y, float z, float radius, uint64_t* a, uint64_t* b, uint32_t* type, float* px, float* py, float* pz, float* head, int most) {
    cannot("crowd");
    std::vector<std::pair<float, uint32_t>> l;
    spotsMap().around(x, y, radius, [&](const SpotRow& s, uint32_t i) { const float d = std::sqrt((s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) + (s.z - z) * (s.z - z)); if (d <= radius) l.push_back({d, i}); });
    std::sort(l.begin(), l.end());
    int n = 0;
    for (const auto& [d, i] : l) {
        if (n >= most) break;
        const SpotRow& s = spotsMap().items[i];
        if (a) a[n] = 0x51000000ull + i;
        if (b) b[n] = 0x5000000000001ull;
        if (type) type[n] = s.what;
        if (px) px[n] = s.x;
        if (py) py[n] = s.y;
        if (pz) pz[n] = s.z;
        if (head) head[n] = s.heading * 180 / kPi;
        ++n;
    }
    return n;
}

// ---- what stands about: the nearest things of the map round the player are things like any other ----
SIM_FRAME(furniture) {
    if (!mapOn()) return;
    (void)dt;
    static float ax = 1e9f, ay = 1e9f;
    const Ent& me = g_world[kPlayer];
    if (std::hypot(me.x - ax, me.y - ay) < 20) return;
    ax = me.x; ay = me.y;
    std::vector<std::pair<float, uint32_t>> l;
    solidsMap().around(ax, ay, 70, [&](const ThingRow& t, uint32_t i) { if (t.prop) if (const float d = std::hypot(t.x - ax, t.y - ay); d < 70) l.push_back({d, i}); });
    std::sort(l.begin(), l.end());
    if (l.size() > 360) l.resize(360);
    static std::map<uint32_t, uint64_t> out;  // which of them are there now; one that was deleted stays gone while the player is near
    std::unordered_set<uint32_t> now;
    for (const auto& [d, i] : l) now.insert(i);
    for (auto it = out.begin(); it != out.end();) {
        if (now.count(it->first)) { ++it; continue; }
        if (const Ent* o = byId(it->second); o && !o->mission && !o->attachedTo) g_world.erase(it->second);
        it = out.erase(it);
    }
    for (const auto& [d, i] : l) {
        if (out.count(i)) continue;
        const ThingRow& t = solidsMap().items[i];
        Ent& o = make(3, t.model, t.x, t.y, t.z, t.heading);
        o.frozen = true; o.ext["map"] = 1; o.ext["ambient"] = 1;
        out[i] = o.id;
    }
}
}  // namespace truth
