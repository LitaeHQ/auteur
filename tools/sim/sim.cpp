// A stand-in for the game, for testing Auteur without it: this builds a ViceHook.dll that the real Auteur.asi
// loads against. It runs the addon's script fiber at about 120 frames a second, answers natives from a stateful
// world (player, traffic, peds, blips, attachments, scenarios, camera, ground/void fault zones),
// and exports SimAdapterV1 (auteurSimAdapter) so Protocol 4 subsystems (MetaPed, Looks, Body, Vehicle Mods, Camera,
// Script Threads, Scenario Points, Ground) execute real stateful logic against the exact Auteur.asi binary.
//
// It proves the plumbing and runtime contracts. It proves nothing about live game memory layouts.
#define VICEHOOK_BUILDING
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <map>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

#include "main.h"
#include "sim_ids.h"
#include "sim_data.h"
#include "stage_motion_profile.h"
#include "engine/engine.h"
#include "engine/builds/b1794606036.h"

namespace {
namespace nat = ks::b1794606036::nat;

// ---- simulated world -------------------------------------------------------------------------------------
struct Ent {
    uint64_t id = 0;
    int kind = 0;  // 1 ped, 2 vehicle, 3 object
    uint64_t model = 0;
    std::string modelName;
    float x = 0, y = 0, z = 0, heading = 0, speed = 0;
    int health = 200, maxHealth = 200;
    uint64_t inVeh = 0;
    int seat = -2;
    int seats = 4;
    float destX = 0, destY = 0;
    bool hasDest = false, wander = false, frozen = false, invincible = false;
    bool visible = true;
    bool mission = false;
    bool inAir = false;
    bool blockingEvents = false;
    bool standingStill = false;
    bool ragdoll = true;
    uint32_t activeScenario = 0;
    bool playingScenario = false;
    uint64_t attachedTo = 0;
    float attachOx = 0, attachOy = 0, attachOz = 0;
    int doorLock = 1;
    std::unordered_set<uint32_t> weapons;

    // Protocol 4 stateful subsystems
    int gender = 0;  // 0 male, 1 female
    bool hasBase = true;
    std::vector<ks::SimMetaComponent> components;
    std::vector<uint32_t> looks;
    uint32_t activeLook = 0;
    std::vector<ks::SimBodyDof> bodyDofs;
    std::map<uint32_t, uint32_t> vehSlots;  // slot -> item
    uint32_t vehPreset = 0;
    uint32_t vehPaint[3] = {0, 0, 0};
    bool animSceneActive = false;
    std::string animSceneName;
    // State of simulator extensions (tools/sim/ext/*.inc), by name: ext["alpha"], ext["scale"]...
    std::map<std::string, double> ext;
};

struct Blip {
    uint64_t id = 0;
    float x = 0, y = 0, z = 0;
    uint64_t entity = 0;
    uint32_t sprite = 0;
    float scale = 1.0f;
};

struct Cam {
    int id = 0;
    bool exists = false;
    bool active = false;
    float px = 0, py = 0, pz = 0;
    float tx = 0, ty = 0, tz = 0;
    float fov = 50.0f;
};

std::map<uint64_t, Ent> g_world;
std::map<uint64_t, Blip> g_blips;
std::map<int, Cam> g_cams;
bool g_scriptCamRendering = false;
int g_nextCamId = 1;
uint64_t g_nextId = 100;
uint64_t g_nextBlipId = 500;
constexpr uint64_t kPlayer = 1;
bool g_stageMotionFixture = false;
int g_hours = 12, g_minutes = 0;
double g_clockAcc = 0, g_timeScale = 1, g_gameMs = 0;
bool g_clockHeld = false;
uint64_t g_frame = 0, g_draws = 0;
std::unordered_set<std::string> g_loadedAnimDicts;

// Real GTA VI MetaPed category hashes (matching addon/src/engine/metaped.cpp)
constexpr uint32_t kCatUpper = 0x1B3E549Cu;     // shirts
constexpr uint32_t kCatLower = 0x1D4C528Au;     // pants
constexpr uint32_t kCatFootwear = 0xD7C6BADDu;  // shoes
constexpr uint32_t kCatHair = 0x864B03AEu;      // hair (kept)
constexpr uint32_t kCatHead = 0x378AD10Cu;      // heads (kept)
constexpr uint32_t kCatBaseTops = 0x34596CE1u;  // basetops (kept)
constexpr uint32_t kCatBaseBots = 0x4E347DC1u;  // basebottoms (kept)
constexpr uint32_t kIncompatItem = 0xDEADBEEFu;
constexpr uint32_t kMaleOnlyItem = 0x10101010u;

uint64_t tagOf(int kind) { return 0x2000000000000ull | uint64_t(kind); }
Ent* find(const uint64_t* cells) {
    if (!cells) return nullptr;
    auto it = g_world.find(cells[0]);
    return it != g_world.end() && cells[1] == tagOf(it->second.kind) ? &it->second : nullptr;
}
Ent* findPair(uint64_t a, uint64_t b) {
    uint64_t c[2] = {a, b};
    return find(c);
}
void putEnt(uint64_t* r, const Ent* e) {
    r[0] = e ? e->id : 0;
    r[1] = e ? tagOf(e->kind) : 0;
}
void putVec(uint64_t* r, float x, float y, float z) {
    uint32_t a, b, c;
    memcpy(&a, &x, 4);
    memcpy(&b, &y, 4);
    memcpy(&c, &z, 4);
    r[0] = uint64_t(a) | (uint64_t(b) << 32);
    r[1] = c;
}
void getVec(const uint64_t* a, float& x, float& y, float& z) {
    memcpy(&x, &a[0], 4);
    memcpy(&y, reinterpret_cast<const char*>(&a[0]) + 4, 4);
    memcpy(&z, &a[1], 4);
}
float asFloat(uint64_t c) { float f; memcpy(&f, &c, 4); return f; }
void putFloat(uint64_t* r, float f) { uint32_t u; memcpy(&u, &f, 4); r[0] = u; }

void populateDefaultAppearance(Ent& e) {
    e.components.clear();
    auto addComp = [&](uint32_t item, uint32_t cat) {
        ks::SimMetaComponent c{};
        c.item = item;
        c.category = cat;
        memcpy(c.key, &item, 4);
        memcpy(c.key + 4, &cat, 4);
        e.components.push_back(c);
    };
    addComp(0xA0000001u, kCatHead);
    addComp(0xA0000002u, kCatHair);
    addComp(0xA0000003u, kCatBaseTops);
    addComp(0xA0000004u, kCatBaseBots);
    addComp(0xB0000001u, kCatUpper);
    addComp(0xB0000002u, kCatLower);
    addComp(0xB0000003u, kCatFootwear);
}

void populateDefaultPedData(Ent& e) {
    populateDefaultAppearance(e);
    e.looks = {0x11110001u, 0x11110002u, 0x11110003u};
    e.activeLook = e.looks[0];
    e.bodyDofs.clear();
    static const uint32_t kBodyIds[] = {0xF8CA1901u, 0xFBC18785u, 0x860A629Au, 0x6C83D62Bu, 0x5A502AE2u, 0xC0FD5915u};
    for (uint32_t id : kBodyIds) {
        ks::SimBodyDof d{};
        d.id = id;
        d.value = 0.0f;
        d.minVal = -0.5f;
        d.maxVal = 1.5f;
        e.bodyDofs.push_back(d);
    }
}

void populateDefaultVehData(Ent& e) {
    e.vehSlots[0x50000001u] = 0x70000001u;  // bumper
    e.vehSlots[0x50000002u] = 0x70000002u;  // spoiler
    e.vehSlots[0x50000003u] = 0x70000003u;  // wheels
    e.vehPreset = 0x90000001u;
}

uint64_t modelKey(const std::string& name) {
    auto rotl = [](uint64_t x, int r) { return (x << r) | (x >> (64 - r)); };
    auto fmix = [](uint64_t k) { k ^= k >> 33; k *= 0xff51afd7ed558ccdull; k ^= k >> 33; k *= 0xc4ceb9fe1a85ec53ull; return k ^ (k >> 33); };
    std::string s = name;
    for (char& c : s) c = char(tolower(static_cast<unsigned char>(c)));
    const uint8_t* data = reinterpret_cast<const uint8_t*>(s.data());
    const size_t len = s.size(), blocks = len / 16;
    uint64_t h1 = 0, h2 = 0;
    const uint64_t c1 = 0x87c37b91114253d5ull, c2 = 0x4cf5ad432745937full;
    for (size_t i = 0; i < blocks; ++i) {
        uint64_t k1, k2;
        memcpy(&k1, data + i * 16, 8);
        memcpy(&k2, data + i * 16 + 8, 8);
        k1 *= c1; k1 = rotl(k1, 31); k1 *= c2; h1 ^= k1;
        h1 = rotl(h1, 27); h1 += h2; h1 = h1 * 5 + 0x52dce729;
        k2 *= c2; k2 = rotl(k2, 33); k2 *= c1; h2 ^= k2;
        h2 = rotl(h2, 31); h2 += h1; h2 = h2 * 5 + 0x38495ab5;
    }
    const uint8_t* tail = data + blocks * 16;
    uint64_t k1 = 0, k2 = 0;
    for (size_t i = (len & 15); i > 8; --i) k2 ^= uint64_t(tail[i - 1]) << ((i - 9) * 8);
    if ((len & 15) > 8) { k2 *= c2; k2 = rotl(k2, 33); k2 *= c1; h2 ^= k2; }
    for (size_t i = std::min<size_t>(len & 15, 8); i > 0; --i) k1 ^= uint64_t(tail[i - 1]) << ((i - 1) * 8);
    if (len & 15) { k1 *= c1; k1 = rotl(k1, 31); k1 *= c2; h1 ^= k1; }
    h1 ^= len; h2 ^= len;
    h1 += h2; h2 += h1;
    h1 = fmix(h1); h2 = fmix(h2);
    return h1 + h2;
}

Ent& make(int kind, uint64_t model, float x, float y, float z, float heading = 0, bool initiallyVisible = true) {
    Ent e;
    e.id = g_nextId++;
    e.kind = kind;
    e.model = model;
    e.x = x; e.y = y; e.z = z; e.heading = heading;
    e.visible = initiallyVisible;
    e.ext["madeMs"] = double(GetTickCount64());
    e.health = e.maxHealth = kind == 2 ? 1000 : 200;
    if (kind == 1) {
        if (model == modelKey("cs_mandy") || model == modelKey("a_f_y_genpop_01") || model == modelKey("player_story000_00"))
            e.gender = 1;
        populateDefaultPedData(e);
    } else if (kind == 2) {
        populateDefaultVehData(e);
    }
    return g_world[e.id] = e;
}

// ---- the ground: stacked surfaces, collision that streams in, interiors, a floor that gives way ------------
// The game has many walkable layers over one (x, y): a roof over a floor inside an interior over the street. Its
// collision arrives some time after it is asked for, an interior's floors only once the interior is loaded, and
// a floor can hold for a moment and then let a ped through. These sites reproduce each, so a landing that picks
// the roof, reports before a fall, or ignores streaming fails here as it would in the game:
//   VCIA terminal  (-2337.4, -763.5): street 5, interior 7001 floor 10.1, roof 31; collision streams in 700 ms
//                  after it is asked for, and the interior floor exists only once 7001 is pinned and ready.
//   Transport Security (-1860.3, -1001.5): interior 7002 floor 4.7 (its only floor) under a roof at 12.5.
//   Deck (3500, 3500): a deck at 20 over the street at 5 that a ped falls through 0.2 s after standing on it.
//   Runway (-1234, 5678): ground 14.5. Water (4500, 4500): sea bed -8 under sea level 0. Void (-9999, -9999):
//   nothing at all. Everywhere else: ground 5.
// Every slab (roof, interior floor, deck) has an underside 0.4 m below its top, which only an upward probe hits.
struct SimSurface {
    float z;
    int kind;          // 0 ground, 1 roof, 2 interior floor, 3 sea bed, 4 deck that gives way
    int interior;      // the interior this floor belongs to (0: none)
    uint32_t material;
};
struct SimSite {
    float cx, cy, hx, hy;  // centre and half extents; hy == 0: a circle of radius hx
    bool ownGround;        // the default ground at 5 does not reach under it
    int zone;              // streaming zone, -1: always loaded
    float water;           // water surface height, or NAN
    std::vector<SimSurface> surfaces;
    bool covers(float x, float y) const {
        return hy <= 0 ? std::hypot(x - cx, y - cy) < hx : std::fabs(x - cx) <= hx && std::fabs(y - cy) <= hy;
    }
};
struct SimZone { float cx, cy, r; double delayMs; double requestedMs = -1, lastRequestMs = -1; };
struct SimInterior { int id; float cx, cy, hx, hy, zLo, zHi, ax, ay, az; uint32_t nameHash; double pinnedMs = -1; double readyAfterMs = 500; };

constexpr uint32_t kMatAsphalt = 0x10DD5498u, kMatConcrete = 0x46CA81E8u, kMatTile = 0x3ECFC5B7u, kMatSand = 0x8388FA6Cu, kMatWood = 0x3A6F1E9Bu;
uint32_t simJoaat(const char* s) {
    uint32_t h = 0;
    for (; *s; ++s) { h += uint8_t(*s >= 'A' && *s <= 'Z' ? *s + 32 : *s); h += h << 10; h ^= h >> 6; }
    h += h << 3; h ^= h >> 11; h += h << 15;
    return h;
}
std::vector<SimZone> g_zones = {{-2337.4f, -763.5f, 150.0f, getenv("AUTEUR_SIM_MAP") ? 0.0 : 700.0}};
std::vector<SimInterior> g_interiors = getenv("AUTEUR_SIM_MAP") ? std::vector<SimInterior>{} : std::vector<SimInterior>{
    {7001, -2337.4f, -763.5f, 60.0f, 40.0f, 8.0f, 29.5f, -2337.4f, -763.5f, 10.1f, simJoaat("int_ter_2_gfa_bespoke")},
    {7002, -1860.3f, -1001.5f, 15.0f, 15.0f, 3.0f, 12.0f, -1861.1f, -1011.8f, 4.6f, simJoaat("ap14_lok_1_gfa")},
};
// With the real map (truth/a_map.inc) there are none of them.
const std::vector<SimSite> g_sites = getenv("AUTEUR_SIM_MAP") ? std::vector<SimSite>{} : std::vector<SimSite>{
    {-2337.4f, -763.5f, 60.0f, 40.0f, true, 0, NAN, {{31.0f, 1, 0, kMatConcrete}, {10.1f, 2, 7001, kMatTile}, {5.0f, 0, 0, kMatAsphalt}}},
    {-1860.3f, -1001.5f, 15.0f, 15.0f, true, -1, NAN, {{12.5f, 1, 0, kMatConcrete}, {4.7f, 2, 7002, kMatTile}}},
    {3500.0f, 3500.0f, 10.0f, 10.0f, false, -1, NAN, {{20.0f, 4, 0, kMatWood}}},
    {-1234.0f, 5678.0f, 100.0f, 0.0f, true, -1, NAN, {{14.5f, 0, 0, kMatAsphalt}}},
    {4500.0f, 4500.0f, 100.0f, 0.0f, true, -1, 0.0f, {{-8.0f, 3, 0, kMatSand}}},
    {-9999.0f, -9999.0f, 50.0f, 0.0f, true, -1, NAN, {}},
};
double simNowMs() { return double(GetTickCount64()); }

bool simZoneLoaded(int zone) {
    if (zone < 0 || zone >= int(g_zones.size())) return true;
    const SimZone& z = g_zones[size_t(zone)];
    return z.requestedMs >= 0 && simNowMs() - z.requestedMs >= z.delayMs;
}
// REQUEST_COLLISION_AT_COORD and the player's own presence ask for it; it is dropped again 5 s after the last ask.
void simRequestCollision(float x, float y) {
    for (SimZone& z : g_zones) {
        if (std::hypot(x - z.cx, y - z.cy) > z.r) continue;
        if (z.requestedMs < 0) z.requestedMs = simNowMs();
        z.lastRequestMs = simNowMs();
    }
}
void simStreamTick(float px, float py) {
    for (SimZone& z : g_zones) {
        if (std::hypot(px - z.cx, py - z.cy) <= z.r) {
            if (z.requestedMs < 0) z.requestedMs = simNowMs();
            z.lastRequestMs = simNowMs();
        } else if (z.requestedMs >= 0 && simNowMs() - z.lastRequestMs > 5000.0) {
            z.requestedMs = z.lastRequestMs = -1;
        }
    }
}
struct SimLayer { SimSurface s; bool loaded; int zone; };
namespace truth {  // a_known.inc, a_people.inc, a_map.inc
bool landAt(float x, float y, float& z); double now(); bool inScenario(const Ent& e);
bool mapOn(); int mapInteriorAt(float x, float y, float z); bool mapInteriorReady(int id); void mapLayers(float x, float y, std::vector<SimLayer>& out);
int mapSpots(float x, float y, float z, float radius, uint64_t* a, uint64_t* b, uint32_t* type, float* px, float* py, float* pz, float* head, int most);
}
SimInterior* simInteriorById(int id) {
    for (SimInterior& i : g_interiors) if (i.id == id) return &i;
    return nullptr;
}
int simInteriorAt(float x, float y, float z) {
    if (truth::mapOn()) return truth::mapInteriorAt(x, y, z);
    for (const SimInterior& i : g_interiors)
        if (std::fabs(x - i.cx) <= i.hx && std::fabs(y - i.cy) <= i.hy && z >= i.zLo && z <= i.zHi) return i.id;
    return 0;
}
bool simInteriorReady(int id) {
    if (truth::mapOn()) return truth::mapInteriorReady(id);
    const SimInterior* i = simInteriorById(id);
    return i && i->pinnedMs >= 0 && simNowMs() - i->pinnedMs >= i->readyAfterMs;
}
// Every surface over (x, y), top first, and whether each has collision now.
// The floor of the open sea is only there round the player; the water is always.
bool simSeaLoaded(float x, float y) { const Ent& me = g_world[kPlayer]; return std::hypot(me.x - x, me.y - y) < 250; }
std::vector<SimLayer> simLayersAt(float x, float y, float* waterOut = nullptr) {
    std::vector<SimLayer> out;
    bool ownGround = false;
    if (waterOut) *waterOut = NAN;
    for (const SimSite& site : g_sites) {
        if (!site.covers(x, y)) continue;
        ownGround = ownGround || site.ownGround;
        if (waterOut && !std::isnan(site.water)) *waterOut = site.water;
        for (const SimSurface& s : site.surfaces)
            out.push_back({s, simZoneLoaded(site.zone) && (s.interior == 0 || simInteriorReady(s.interior)), site.zone});
    }
    if (!ownGround) {
        float z = 5;
        if (truth::landAt(x, y, z)) out.push_back({{z, 0, 0, kMatAsphalt}, true, -1});
        else { out.push_back({{-8.0f, 3, 0, kMatSand}, simSeaLoaded(x, y), -1}); if (waterOut && std::isnan(*waterOut)) *waterOut = 0.3f; }
    }
    truth::mapLayers(x, y, out);
    std::sort(out.begin(), out.end(), [](const SimLayer& a, const SimLayer& b) { return a.s.z > b.s.z; });
    return out;
}
bool simCollisionLoadedAt(float x, float y) {
    for (const SimSite& site : g_sites)
        if (site.covers(x, y) && !simZoneLoaded(site.zone)) return false;
    float z = 5;
    for (const SimSite& site : g_sites) if (site.covers(x, y) && site.ownGround) return true;
    return truth::landAt(x, y, z) || simSeaLoaded(x, y);
}
// The highest surface with collision at or below fromZ (skipDeck: a deck that has given way for this ped).
bool simSupportBelow(float x, float y, float fromZ, float& zOut, int* kindOut = nullptr, bool skipDeck = false) {
    for (const SimLayer& l : simLayersAt(x, y)) {
        if (!l.loaded || l.s.z > fromZ || (skipDeck && l.s.kind == 4)) continue;
        zOut = l.s.z;
        if (kindOut) *kindOut = l.s.kind;
        return true;
    }
    return false;
}

// What a probe straight down from far above finds: the highest surface with collision (a roof, when there is one),
// or the water above it.
bool simGroundAt(float x, float y, float& zOut, int& waterOut) {
    waterOut = 0;
    float water = NAN;
    const std::vector<SimLayer> layers = simLayersAt(x, y, &water);
    for (const SimLayer& l : layers) {
        if (!l.loaded) continue;
        zOut = l.s.z;
        if (!std::isnan(water) && water > l.s.z) { zOut = water; waterOut = 1; }
        return true;
    }
    if (!layers.empty() && !std::isnan(water) && water > layers[0].s.z) { zOut = water; waterOut = 1; return true; }
    return false;
}

std::wstring g_dir;
FILE* g_log = nullptr;
void logText(const std::string& s) {
    if (!g_log) g_log = _wfsopen((g_dir + L"ViceHook.log").c_str(), L"a", _SH_DENYNO);
    if (!g_log) return;
    SYSTEMTIME t;
    GetLocalTime(&t);
    fprintf(g_log, "[%02d:%02d:%02d.%03d] %s\n", t.wHour, t.wMinute, t.wSecond, t.wMilliseconds, s.c_str());
    fflush(g_log);
}

// What a script asked that only the game can answer: a line in doubts.txt, read by truth/unmodelled.mjs. A thing that is
// asked again and again is written three times a second, so that whoever reads the file knows which script it was.
namespace truth {
void cannot(const std::string& what) {
    static std::map<std::string, double> had;
    double& at = had[what];
    if (at && simNowMs() - at < 300) return;
    at = simNowMs();
    if (FILE* f = _wfsopen((g_dir + L"doubts.txt").c_str(), L"a", _SH_DENYNO)) { fprintf(f, "%s\n", what.c_str()); fclose(f); }
}
}  // namespace truth

// ---- fibers ----------------------------------------------------------------------------------------------
void* g_mainFiber = nullptr;
void* g_scriptFiber = nullptr;
void (*g_scriptMain)() = nullptr;
ULONGLONG g_wake = 0;
int g_nowWorker = -1;  // which of the scripts beside the first has its turn (truth/ops.h)
void CALLBACK scriptThunk(void*) {
    g_scriptMain();
    for (;;) SwitchToFiber(g_mainFiber);
}

// ---- SimAdapterV1 implementation -------------------------------------------------------------------------
bool isSupportedBuild(uint32_t build) { return build == 1; }

int sa_metaped_supported(uint32_t build) { return isSupportedBuild(build) ? 1 : 0; }

int sa_metaped_list(uint64_t a, uint64_t b, ks::SimMetaComponent* out, int maxOut, int* genderOut, int* hasBaseOut) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 1) return -1;
    if (genderOut) *genderOut = e->gender;
    if (hasBaseOut) *hasBaseOut = e->hasBase ? 1 : 0;
    truth::cannot("looks");
    const int n = std::min(maxOut, int(e->components.size()));
    for (int i = 0; i < n; ++i) out[i] = e->components[size_t(i)];
    return n;
}

int sa_metaped_probe(uint64_t a, uint64_t b, uint32_t item, uint32_t, int* residentOut, uint8_t key12Out[12], char* reasonOut, int reasonCap) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 1) {
        if (reasonOut && reasonCap > 0) snprintf(reasonOut, reasonCap, "entity not a live ped");
        return 0;
    }
    if (item == kIncompatItem) {
        if (reasonOut && reasonCap > 0) snprintf(reasonOut, reasonCap, "item incompatible with ped metaped body");
        return 0;
    }
    if (item == kMaleOnlyItem && e->gender == 1) {
        if (reasonOut && reasonCap > 0) snprintf(reasonOut, reasonCap, "male-only item incompatible with female ped");
        return 0;
    }
    if (residentOut) *residentOut = 1;
    if (key12Out) {
        memset(key12Out, 0, 12);
        memcpy(key12Out, &item, 4);
    }
    return 1;
}

uint32_t inferSimCat(uint32_t item) {
    // The trousers and shoes everybody here is made with go back where they were.
    if (item == 0xB0000002u) return kCatLower;
    if (item == 0xB0000003u) return kCatFootwear;
    if ((item & 0xFF000000u) == 0x22000000u) return kCatHair;
    if ((item & 0xFF000000u) == 0x33000000u) return kCatLower;
    if ((item & 0xFF000000u) == 0x44000000u) return kCatFootwear;
    return kCatUpper;
}

int sa_metaped_equip(uint64_t a, uint64_t b, uint32_t item, uint32_t pack, char* reasonOut, int reasonCap) {
    int res = 0;
    uint8_t k12[12]{};
    if (!sa_metaped_probe(a, b, item, pack, &res, k12, reasonOut, reasonCap)) return 0;
    Ent* e = findPair(a, b);
    const uint32_t cat = inferSimCat(item);
    for (auto& c : e->components) {
        if (c.category == cat) {
            c.item = item;
            memcpy(c.key, k12, 12);
            return 1;
        }
    }
    ks::SimMetaComponent c{};
    c.item = item;
    c.category = cat;
    memcpy(c.key, k12, 12);
    e->components.push_back(c);
    return 1;
}

int sa_metaped_remove_item(uint64_t a, uint64_t b, uint32_t item) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 1) return 0;
    const size_t before = e->components.size();
    e->components.erase(std::remove_if(e->components.begin(), e->components.end(),
        [item](const ks::SimMetaComponent& c) { return c.item == item; }), e->components.end());
    return e->components.size() < before ? 1 : 0;
}

int sa_metaped_strip(uint64_t a, uint64_t b, const uint32_t* cats, int nCats, int* removedOut) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 1) return 0;
    std::unordered_set<uint32_t> target;
    for (int i = 0; i < nCats; ++i) target.insert(cats[i]);
    const size_t before = e->components.size();
    e->components.erase(std::remove_if(e->components.begin(), e->components.end(),
        [&](const ks::SimMetaComponent& c) {
            if (!target.empty()) return target.count(c.category) > 0;
            return c.category != kCatHead && c.category != kCatHair && c.category != kCatBaseTops && c.category != kCatBaseBots;
        }), e->components.end());
    if (removedOut) *removedOut = int(before - e->components.size());
    return 1;
}

int sa_looks_list(uint64_t a, uint64_t b, uint32_t* idsOut, int maxOut, uint32_t* filedOut) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 1) return -1;
    truth::cannot("looks");
    if (filedOut) *filedOut = e->activeLook;
    const int n = std::min(maxOut, int(e->looks.size()));
    for (int i = 0; i < n; ++i) idsOut[i] = e->looks[size_t(i)];
    return n;
}

int sa_looks_apply(uint64_t a, uint64_t b, uint64_t, int index, char* reasonOut, int reasonCap) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 1) {
        if (reasonOut && reasonCap > 0) snprintf(reasonOut, reasonCap, "entity not found");
        return 0;
    }
    if (index < 0 || index >= int(e->looks.size())) {
        if (reasonOut && reasonCap > 0) snprintf(reasonOut, reasonCap, "look index out of range");
        return 0;
    }
    e->activeLook = e->looks[size_t(index)];
    return 1;
}

int sa_body_read(uint64_t a, uint64_t b, ks::SimBodyDof* out, int maxOut) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 1) return -1;
    const int n = std::min(maxOut, int(e->bodyDofs.size()));
    for (int i = 0; i < n; ++i) out[i] = e->bodyDofs[size_t(i)];
    return n;
}

int sa_body_set(uint64_t a, uint64_t b, uint32_t controlId, float value) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 1) return 0;
    for (auto& d : e->bodyDofs) {
        if (d.id == controlId) {
            d.value = std::max(d.minVal, std::min(d.maxVal, value));
            return 1;
        }
    }
    return 0;
}

int sa_vmods_list(uint64_t a, uint64_t b, uint32_t* slotsOut, uint32_t* itemsOut, int maxOut) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 2) return -1;
    int i = 0;
    for (const auto& [slot, item] : e->vehSlots) {
        if (i >= maxOut) break;
        if (slotsOut) slotsOut[i] = slot;
        if (itemsOut) itemsOut[i] = item;
        ++i;
    }
    return i;
}

int sa_vmods_fit(uint64_t a, uint64_t b, uint32_t item, int add) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 2) return 0;
    const uint32_t slot = 0x50000000u | (item & 0x0Fu);
    if (add) {
        e->vehSlots[slot] = item;
        return 1;
    }
    for (auto it = e->vehSlots.begin(); it != e->vehSlots.end(); ++it) {
        if (it->second == item) { e->vehSlots.erase(it); return 1; }
    }
    return 0;
}

int sa_vmods_presets(uint64_t a, uint64_t b, uint32_t* out, int maxOut) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 2) return -1;
    truth::cannot("parts");
    static const uint32_t kPresets[3] = {0x90000001u, 0x90000002u, 0x90000003u};
    const int n = std::min(maxOut, 3);
    for (int i = 0; i < n; ++i) out[i] = kPresets[i];
    return n;
}

int sa_vmods_apply_preset(uint64_t a, uint64_t b, uint32_t preset) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 2) return 0;
    e->vehPreset = preset;
    e->vehSlots[0x50000001u] = preset ^ 0x1010u;
    return 1;
}

int sa_vmods_paint(uint64_t a, uint64_t b, int slot, uint32_t paintItem) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 2 || slot < 0 || slot >= 3) return 0;
    e->vehPaint[slot] = paintItem;
    return 1;
}

int sa_cam_supported() { return getenv("AUTEUR_SIM_ALT_BUILD") ? 0 : 1; }

int sa_cam_set(float px, float py, float pz, float tx, float ty, float tz, float fov, int* camIdOut) {
    if (!sa_cam_supported()) return 0;
    int id = g_nextCamId++;
    Cam c{};
    c.id = id;
    c.exists = true;
    c.active = true;
    c.px = px; c.py = py; c.pz = pz;
    c.tx = tx; c.ty = ty; c.tz = tz;
    c.fov = fov;
    g_cams[id] = c;
    g_scriptCamRendering = true;
    if (camIdOut) *camIdOut = id;
    return 1;
}

int sa_cam_release(int camId) {
    g_cams.erase(camId);
    g_scriptCamRendering = false;
    return 1;
}

int sa_cam_status(int camId, int* renderingOut) {
    auto it = g_cams.find(camId);
    const bool active = it != g_cams.end() && it->second.exists && it->second.active && g_scriptCamRendering;
    if (renderingOut) *renderingOut = active ? 1 : 0;
    return active ? 1 : 0;
}

int sa_script_threads(int* idsOut, char namesOut[][64], int maxOut) {
    static const struct { int id; const char* name; } kThreads[] = {
        {101, "main"},
        {102, "ambient_club_delights"},
        {103, "freemode_sim"}
    };
    const int n = std::min(maxOut, 3);
    for (int i = 0; i < n; ++i) {
        if (idsOut) idsOut[i] = kThreads[i].id;
        if (namesOut) snprintf(namesOut[i], 64, "%s", kThreads[i].name);
    }
    return n;
}

int sa_scenario_points(float x, float y, float z, float radius, uint64_t* aOut, uint64_t* bOut, uint32_t* typeOut,
                       float* pxOut, float* pyOut, float* pzOut, float* headOut, int maxOut) {
    if (truth::mapOn()) return truth::mapSpots(x, y, z, radius, aOut, bOut, typeOut, pxOut, pyOut, pzOut, headOut, maxOut);
    struct Pt { uint64_t id; uint32_t type; float x, y, z, h; };
    const Pt pts[] = {
        {9001, 0x2F4E8A11u, -3091.0f, -404.0f, 5.1f, 90.0f},
        {9002, 0x7A21BC34u, -3088.0f, -408.0f, 5.1f, 180.0f},
        {9003, 0x99C0FFEEu, -3095.0f, -402.0f, 5.1f, 0.0f}
    };
    int n = 0;
    for (const auto& p : pts) {
        if (n >= maxOut) break;
        const float d = std::sqrt((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) + (p.z - z) * (p.z - z));
        if (d <= radius) {
            if (aOut) aOut[n] = p.id;
            if (bOut) bOut[n] = 0x5000000000001ull;
            if (typeOut) typeOut[n] = p.type;
            if (pxOut) pxOut[n] = p.x;
            if (pyOut) pyOut[n] = p.y;
            if (pzOut) pzOut[n] = p.z;
            if (headOut) headOut[n] = p.h;
            ++n;
        }
    }
    return n;
}

int sa_animscene_status(uint64_t a, uint64_t b, int* activeOut, char* nameOut, int nameCap) {
    Ent* e = findPair(a, b);
    if (!e) return 0;
    if (activeOut) *activeOut = e->animSceneActive ? 1 : 0;
    if (nameOut && nameCap > 0) snprintf(nameOut, nameCap, "%s", e->animSceneName.c_str());
    return 1;
}

int sa_ground_z(float x, float y, float* zOut, int* waterOut) {
    float z = 5.0f;
    int w = 0;
    if (!simGroundAt(x, y, z, w)) return 0;
    if (zOut) *zOut = z;
    if (waterOut) *waterOut = w;
    return 1;
}

const ks::SimAdapterV1 g_simAdapter = {
    1,
    sa_metaped_supported,
    sa_metaped_list,
    sa_metaped_probe,
    sa_metaped_equip,
    sa_metaped_remove_item,
    sa_metaped_strip,
    sa_looks_list,
    sa_looks_apply,
    sa_body_read,
    sa_body_set,
    sa_vmods_list,
    sa_vmods_fit,
    sa_vmods_presets,
    sa_vmods_apply_preset,
    sa_vmods_paint,
    sa_cam_supported,
    sa_cam_set,
    sa_cam_release,
    sa_cam_status,
    sa_script_threads,
    sa_scenario_points,
    sa_animscene_status,
    sa_ground_z
};

// ---- natives ---------------------------------------------------------------------------------------------
uint64_t g_id = 0, g_args[32], g_ret[16];
int g_argc = 0;
struct Managed {
    uint64_t head[5];
    uint64_t elems[512 * 2];
};
Managed g_lists[8];
int g_listAt = 0;
int g_threadIter = 0;

void nearList(const uint64_t* a, bool peds) {
    Ent* who = find(a);
    auto* buf = reinterpret_cast<uint64_t*>(a[2]);
    if (!who || !buf) return;
    Managed& m = g_lists[g_listAt++ & 7];
    std::vector<std::pair<float, Ent*>> found;
    for (auto& [id, e] : g_world) {
        if (e.id == who->id || e.kind != (peds ? 1 : 2)) continue;
        const float d = std::hypot(e.x - who->x, e.y - who->y);
        if (d < 90) found.push_back({d, &e});
    }
    std::sort(found.begin(), found.end(), [](auto& x, auto& y) { return x.first < y.first; });
    if (found.size() > 16) found.resize(16);  // like the game: a short list (proves ledger > nearby cap!)
    m.head[0] = 0x1111; m.head[1] = 0; m.head[2] = found.size(); m.head[3] = 0; m.head[4] = 0x2222;
    for (size_t i = 0; i < found.size(); ++i) { m.elems[i * 2] = found[i].second->id; m.elems[i * 2 + 1] = tagOf(found[i].second->kind); }
    buf[0] = reinterpret_cast<uint64_t>(&m);
}

void kill(Ent& e) { e.health = 0; e.speed = 0; e.hasDest = e.wander = false; }

// ---- simulator extensions --------------------------------------------------------------------------------
// A file tools/sim/ext/<name>.inc adds natives and per-frame behaviour without editing this file:
//
//   SIM_NATIVE(SET_ENTITY_ALPHA) { if (e) e->ext["alpha"] = double(int32_t(a[2])); }
//   SIM_NATIVE(GET_ENTITY_ALPHA) { r[0] = e ? uint64_t(e->ext.count("alpha") ? e->ext["alpha"] : 255) : 0; }
//   SIM_FRAME(spin) { for (auto& [id, x] : g_world) ... }          // runs every simulated frame, dt in seconds
//
// Inside a SIM_NATIVE body: a = the argument cells, r = the 16 result cells (zeroed), argc, and e = the entity in
// the first two cells (or null). Everything above this point of the file is in reach: find(a + n), g_world, Ent,
// putEnt / putVec / putFloat, asFloat, simGroundAt, make. gen.mjs reads the names and writes their ids and the
// include list; a native named here replaces the built-in one below.
using SimNativeFn = void (*)(const uint64_t* a, uint64_t* r, int argc, Ent* e);
std::map<uint64_t, SimNativeFn>& simExtNatives() { static std::map<uint64_t, SimNativeFn> m; return m; }
std::vector<void (*)(double)>& simExtFrames() { static std::vector<void (*)(double)> v; return v; }
struct SimNativeReg { SimNativeReg(uint64_t id, SimNativeFn fn) { simExtNatives()[id] = fn; } };
struct SimFrameReg { SimFrameReg(void (*fn)(double)) { simExtFrames().push_back(fn); } };
#define SIM_NATIVE(NAME) \
    static void simNative_##NAME(const uint64_t* a, uint64_t* r, int argc, Ent* e); \
    static SimNativeReg simNativeReg_##NAME(N_##NAME, simNative_##NAME); \
    static void simNative_##NAME(const uint64_t* a, uint64_t* r, int argc, Ent* e)
#define SIM_FRAME(NAME) \
    static void simFrame_##NAME(double dt); \
    static SimFrameReg simFrameReg_##NAME(simFrame_##NAME); \
    static void simFrame_##NAME(double dt)
#include "sim_ext.h"

std::unordered_set<uint64_t> g_unmodelled;  // natives that were called and that nothing here acts out
void writeUnmodelled() {
    FILE* f = _wfopen((g_dir + L"unmodelled.txt").c_str(), L"w");
    if (!f) return;
    for (uint64_t id : g_unmodelled) fprintf(f, "%llu\n", static_cast<unsigned long long>(id));
    fclose(f);
}

void runNative() {
    const uint64_t* a = g_args;
    uint64_t* r = g_ret;
    memset(g_ret, 0, sizeof g_ret);
    Ent* e = g_argc >= 2 ? find(a) : nullptr;
    {
        auto ext = simExtNatives().find(g_id);
        if (ext != simExtNatives().end()) { ext->second(a, r, g_argc, e); return; }
    }
    switch (g_id) {
    case N_PLAYER_PED_ID: putEnt(r, &g_world[kPlayer]); break;
    case N_GET_ENTITY_COORDS: if (e) putVec(r, e->x, e->y, e->z); break;
    case N_GET_ENTITY_HEADING: if (e) putFloat(r, e->heading); break;
    case N_GET_ENTITY_SPEED: if (e) { Ent* v = e->inVeh ? &g_world[e->inVeh] : e; putFloat(r, v->speed); } break;
    case N_GET_ENTITY_MODEL: if (e) r[0] = e->model; break;
    case N_GET_ENTITY_HEALTH: if (e) r[0] = uint64_t(e->health); break;
    case N_GET_ENTITY_MAX_HEALTH: if (e) r[0] = uint64_t(e->maxHealth); break;
    case N_GET_ENTITY_HEIGHT_ABOVE_GROUND:
        if (e) {
            float gz = 5.0f; int w = 0;
            if (!simGroundAt(e->x, e->y, gz, w)) putFloat(r, 999.0f);
            else putFloat(r, std::max(0.f, e->z - gz));
        }
        break;
    case N_IS_ENTITY_DEAD: r[0] = e && e->health <= 0; break;
    case N_DOES_ENTITY_EXIST: r[0] = e != nullptr; break;
    case N_IS_ENTITY_A_PED: r[0] = e && e->kind == 1; break;
    case N_IS_ENTITY_A_VEHICLE: r[0] = e && e->kind == 2; break;
    case nat::kIsEntityAnObject: r[0] = e && e->kind == 3; break;
    case N_IS_PED_A_PLAYER: r[0] = e && e->id == kPlayer; break;
    case nat::kSetEntityVisible: if (e) e->visible = a[2] != 0; break;
    case nat::kIsEntityVisible: r[0] = e && e->visible ? 1 : 0; break;
    case nat::kSetEntityAsMissionEntity: if (e) e->mission = true; break;
    case nat::kIsEntityInAir: r[0] = e && e->inAir ? 1 : 0; break;
    case nat::kSetEntityInvincible: if (e) e->invincible = a[2] != 0; break;
    case nat::kIsModelValid:
    case nat::kIsModelInCdimage: r[0] = a[0] != 0 ? 1 : 0; break;
    case nat::kHasCollisionLoadedAroundEntity:
        if (e) { float gz = 5.0f; int w = 0; r[0] = simGroundAt(e->x, e->y, gz, w) ? 1 : 0; }
        break;
    case nat::kGetGroundZAndNormalFor3dCoord: {
        float x, y, z;
        getVec(a, x, y, z);
        auto* outZ = reinterpret_cast<float*>(a[2]);
        float gz = 5.0f; int w = 0;
        if (simGroundAt(x, y, gz, w)) {
            if (outZ) *outZ = gz;
            r[0] = 1;
        } else {
            r[0] = 0;
        }
        break;
    }
    case nat::kAttachEntityToEntity: {
        Ent* target = find(a + 2);
        if (e && target && e->id != target->id) {
            e->attachedTo = target->id;
            getVec(a + 5, e->attachOx, e->attachOy, e->attachOz);
            e->x = target->x + e->attachOx;
            e->y = target->y + e->attachOy;
            e->z = target->z + e->attachOz;
        }
        break;
    }
    case nat::kDetachEntity:
        if (e) e->attachedTo = 0;
        break;
    case nat::kIsEntityAttached:
        r[0] = e && e->attachedTo != 0 ? 1 : 0;
        break;
    case nat::kGetEntityAttachedTo:
        if (e && e->attachedTo && g_world.count(e->attachedTo)) putEnt(r, &g_world[e->attachedTo]);
        break;
    case nat::kSetBlockingOfNonTempEvents:
        if (e) e->blockingEvents = a[2] != 0;
        break;
    case nat::kTaskStandStill:
        if (e) { e->standingStill = true; e->playingScenario = false; }
        break;
    case nat::kSetPedCanRagdoll:
        if (e) e->ragdoll = a[2] != 0;
        break;
    case nat::kTaskStartScenarioInPlaceHash:
        if (e) { e->activeScenario = uint32_t(a[2]); e->playingScenario = true; e->standingStill = false; e->ext["scenarioAt"] = truth::now() + 900; }
        break;
    case nat::kTaskStartScenarioAtPosition:
        if (e) { e->activeScenario = uint32_t(a[2]); e->playingScenario = true; e->standingStill = false; e->ext["scenarioAt"] = truth::now() + 900; }
        break;
    case nat::kIsPedActiveInScenario:
    case nat::kPedHasUseScenarioTask:
        r[0] = e && truth::inScenario(*e) ? 1 : 0;
        break;
    case nat::kGetScenarioPointTypePedIsUsing:
        if (e && e->ext.count("ambient")) truth::cannot("crowd");  // what somebody of the street is busy with
        r[0] = e && truth::inScenario(*e) ? uint64_t(e->activeScenario) : 0;
        break;
    case nat::kTaskUseScenarioPoint:
        if (e) { e->playingScenario = true; e->activeScenario = 0x2F4E8A11u; }
        break;
    case nat::kBlipAddForCoords: {
        Blip b{};
        b.id = g_nextBlipId++;
        getVec(a + 1, b.x, b.y, b.z);
        g_blips[b.id] = b;
        r[0] = b.id;
        r[1] = 0x4000000000001ull;
        break;
    }
    case nat::kBlipSetAttachedEntity: {
        auto it = g_blips.find(a[0]);
        Ent* target = find(a + 1);
        if (it != g_blips.end() && target) it->second.entity = target->id;
        break;
    }
    case nat::kSetBlipCoords: {
        auto it = g_blips.find(a[0]);
        if (it != g_blips.end()) getVec(a + 2, it->second.x, it->second.y, it->second.z);
        break;
    }
    case nat::kSetBlipSprite: {
        auto it = g_blips.find(a[0]);
        if (it != g_blips.end()) it->second.sprite = uint32_t(a[2]);
        break;
    }
    case nat::kSetBlipScale: {
        auto it = g_blips.find(a[0]);
        if (it != g_blips.end()) it->second.scale = asFloat(a[2]);
        break;
    }
    case nat::kDoesBlipExist:
        r[0] = g_blips.count(a[0]) ? 1 : 0;
        break;
    case nat::kGetBlipCoords: {
        auto it = g_blips.find(a[0]);
        if (it != g_blips.end()) putVec(r, it->second.x, it->second.y, it->second.z);
        break;
    }
    case nat::kRemoveBlip: {
        auto* ref = reinterpret_cast<uint64_t*>(a[0]);
        if (ref && g_blips.count(ref[0])) { g_blips.erase(ref[0]); ref[0] = ref[1] = 0; }
        break;
    }
    case nat::kCreateCamera: {
        int id = g_nextCamId++;
        Cam c{}; c.id = id; c.exists = true;
        g_cams[id] = c;
        r[0] = uint64_t(id);
        break;
    }
    case nat::kSetCamActive: {
        auto it = g_cams.find(int(a[0]));
        if (it != g_cams.end()) it->second.active = a[1] != 0;
        break;
    }
    case nat::kSetCamCoord: {
        auto it = g_cams.find(int(a[0]));
        if (it != g_cams.end()) getVec(a + 1, it->second.px, it->second.py, it->second.pz);
        break;
    }
    case nat::kSetCamFov: {
        auto it = g_cams.find(int(a[0]));
        if (it != g_cams.end()) it->second.fov = asFloat(a[1]);
        break;
    }
    case nat::kPointCamAtCoord: {
        auto it = g_cams.find(int(a[0]));
        if (it != g_cams.end()) getVec(a + 1, it->second.tx, it->second.ty, it->second.tz);
        break;
    }
    case nat::kRenderScriptCams:
        g_scriptCamRendering = a[0] != 0;
        break;
    case nat::kDestroyCam:
        g_cams.erase(int(a[0]));
        break;
    case nat::kIsCamRendering: {
        auto it = g_cams.find(int(a[0]));
        r[0] = (it != g_cams.end() && it->second.active && g_scriptCamRendering) ? 1 : 0;
        break;
    }
    case nat::kGetFinalRenderedCamCoord: {
        for (const auto& [cid, c] : g_cams) {
            if (c.active && g_scriptCamRendering) { putVec(r, c.px, c.py, c.pz); return; }
        }
        const Ent& me = g_world[kPlayer];
        putVec(r, me.x, me.y - 3.0f, me.z + 1.5f);
        break;
    }
    case nat::kScriptThreadIteratorReset: g_threadIter = 0; break;
    case nat::kScriptThreadIteratorNext: {
        static const int kIds[] = {101, 102, 103};
        r[0] = g_threadIter < 3 ? uint64_t(kIds[g_threadIter++]) : 0;
        break;
    }
    case nat::kIsThreadActive: r[0] = (a[0] >= 101 && a[0] <= 103) ? 1 : 0; break;
    case nat::kRequestAnimDict: {
        const char* d = reinterpret_cast<const char*>(a[0]);
        if (d && *d) g_loadedAnimDicts.insert(d);
        break;
    }
    case nat::kHasAnimDictLoaded: {
        const char* d = reinterpret_cast<const char*>(a[0]);
        r[0] = (d && g_loadedAnimDicts.count(d)) ? 1 : 0;
        break;
    }
    case nat::kDoesAnimDictExist: {
        const char* d = reinterpret_cast<const char*>(a[0]);
        r[0] = (d && strstr(d, "bad_dict") == nullptr) ? 1 : 0;
        break;
    }
    case nat::kIsEntityPlayingAnimScene:
        r[0] = (e && e->animSceneActive) ? 1 : 0;
        break;
    case N_GET_VEHICLE_PED_IS_USING: if (e && e->inVeh && g_world.count(e->inVeh)) putEnt(r, &g_world[e->inVeh]); break;
    case N_GET_PED_IN_VEHICLE_SEAT:
        if (e) for (auto& [id, p] : g_world) if (p.kind == 1 && p.inVeh == e->id && p.seat == int(int32_t(a[2]))) { putEnt(r, &p); break; }
        break;
    case N_IS_VEHICLE_SEAT_FREE: {
        bool taken = false;
        if (e) for (auto& [id, p] : g_world) taken |= p.kind == 1 && p.inVeh == e->id && p.seat == int(int32_t(a[2]));
        r[0] = e && !taken;
        break;
    }
    case N_GET_VEHICLE_MAX_NUMBER_OF_PASSENGERS: r[0] = e && e->kind == 2 ? uint64_t(e->seats - 1) : uint64_t(int64_t(-1)); break;
    case N_SET_PED_INTO_VEHICLE: {
        Ent* v = find(a + 2);
        const int seat = int(int32_t(a[4]));
        if (e && v && seat >= -1 && seat < v->seats - 1 && seat != 2) {  // seat 2 "refuses", as some seats of the game do
            e->inVeh = v->id; e->seat = seat; e->x = v->x; e->y = v->y; e->z = v->z;
        }
        break;
    }
    case N_SET_ENTITY_COORDS_NO_OFFSET:
        if (e) {
            getVec(a + 2, e->x, e->y, e->z);
            float gz = 5.0f;
            e->inAir = !simSupportBelow(e->x, e->y, e->z + 0.5f, gz) || (e->z - gz > 2.5f);
            if (e->kind == 1 && !e->inAir && truth::standsAt(*e) < 0.9f && e->z - gz < 1.2f) e->z = gz + truth::standsAt(*e);  // a dog put down at a person's height stands at once
            e->ext.erase("deckMs");
            e->ext.erase("deckGone");
            for (auto& [id, p] : g_world) if (p.inVeh == e->id) { p.x = e->x; p.y = e->y; p.z = e->z; p.inAir = e->inAir; }
            if (e->kind == 1 && e->inVeh) { e->inVeh = 0; e->seat = -2; }
        }
        break;
    case N_SET_ENTITY_HEADING: if (e) { e->heading = asFloat(a[2]); e->ext.erase("pitch"); e->ext.erase("roll"); } break;  // it stands a thing upright (live, 2026-12-31)
    case N_SET_VEHICLE_FORWARD_SPEED: if (e) e->speed = asFloat(a[2]); break;
    case N_GET_CLOCK_HOURS: r[0] = uint64_t(g_hours); break;
    case N_GET_CLOCK_MINUTES: r[0] = uint64_t(g_minutes); break;
    case N_SET_CLOCK_TIME: g_hours = int(a[0]) % 24; g_minutes = int(a[1]) % 60; break;
    case N_GET_PED_NEARBY_PEDS: nearList(a, true); break;
    case N_GET_PED_NEARBY_VEHICLES: nearList(a, false); break;
    case N_DELETE_VEHICLE:
    case N_DELETE_PED:
    case N_DELETE_ENTITY: {
        auto* ref = reinterpret_cast<uint64_t*>(a[0]);
        if (ref && find(ref) && ref[0] != kPlayer) {
            if (find(ref)->kind < 3 && find(ref)->ext.count("ambient")) truth::cannot("crowd");
            const uint64_t id = ref[0];
            for (auto& [pid, p] : g_world) {
                if (p.inVeh == id) { p.inVeh = 0; p.seat = -2; }
                if (p.attachedTo == id) p.attachedTo = 0;
            }
            g_world.erase(id);
            ref[0] = ref[1] = 0;
        }
        break;
    }
    case N_SET_ENTITY_HEALTH:
        // A heal through the health native leaves the MetaPed components as they are.
        if (e) { e->health = int(int32_t(a[2])); if (e->health <= 0) kill(*e); }
        break;
    case N_CLEAR_PED_TASKS:
    case N_CLEAR_PED_TASKS_IMMEDIATELY:
        if (e) {
            e->playingScenario = false;
            e->activeScenario = 0;
            e->standingStill = false;
            if (e->inVeh && e->seat == -1 && g_world.count(e->inVeh)) { Ent& v = g_world[e->inVeh]; v.hasDest = v.wander = false; }
        }
        break;
    case N_GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS:
        if (e) {
            float ox, oy, oz;
            getVec(a + 2, ox, oy, oz);
            const float rad = e->heading * 3.14159265f / 180.0f;
            const float s = std::sin(rad), c = std::cos(rad);
            putVec(r, e->x + ox * c - oy * s, e->y + ox * s + oy * c, e->z + oz);
        }
        break;
    case N_REQUEST_MODEL:
    case N_SET_MODEL_AS_NO_LONGER_NEEDED: break;
    case N_HAS_MODEL_LOADED: r[0] = GetFileAttributesW((g_dir + L"stall-models").c_str()) == INVALID_FILE_ATTRIBUTES; break;
    case N_GET_MODEL_DIMENSIONS: {
        auto* lo = reinterpret_cast<float*>(a[1]);
        auto* hi = reinterpret_cast<float*>(a[2]);
        if (g_stageMotionFixture && a[0] == sim_stage_motion::kModel) {
            if (lo && hi) {
                std::copy_n(sim_stage_motion::kMin, 3, lo);
                std::copy_n(sim_stage_motion::kMax, 3, hi);
            }
            break;
        }
        const float w = 1.6f + float(a[0] % 7) * 0.1f, l = 3.5f + float((a[0] >> 8) % 40) * 0.2f, hgt = 1.2f + float((a[0] >> 16) % 10) * 0.1f;
        if (lo && hi) { lo[0] = -w / 2; lo[1] = -l / 2; lo[2] = 0; hi[0] = w / 2; hi[1] = l / 2; hi[2] = hgt; }
        break;
    }
    case N_GET_VEHICLE_MODEL_NUMBER_OF_SEATS: r[0] = 2 + (a[0] % 3) * 2; break;
    case N_ADD_EXPLOSION: {
        float x, y, z;
        getVec(a, x, y, z);
        for (auto& [id, p] : g_world) if (p.id != kPlayer && std::hypot(p.x - x, p.y - y) < 12) kill(p);
        break;
    }
    case N_HAS_PED_GOT_WEAPON: r[0] = e && e->weapons.count(uint32_t(a[2])); break;
    case N_GET_VEHICLE_ESTIMATED_MAX_SPEED: if (e) putFloat(r, 40.f + float(e->model % 50)); break;
    case N_TASK_VEHICLE_DRIVE_WANDER: { if (DeleteFileW((g_dir + L"stall-drive").c_str())) break; Ent* v = find(a + 2); if (e && v) { v->wander = true; v->speed = asFloat(a[4]); } break; }
    case N_TASK_VEHICLE_DRIVE_TO_COORD: {
        Ent* v = find(a + 2);
        if (e && v) { float z; getVec(a + 4, v->destX, v->destY, z); v->hasDest = true; v->speed = asFloat(a[6]); }
        break;
    }
    case nat::kTaskPlaneMission: {
        Ent* v = find(a + 2);
        if (e && v) { v->wander = true; v->speed = std::max(v->speed, 35.0f); }
        break;
    }
    case N_FREEZE_ENTITY_POSITION: if (e) e->frozen = a[2] != 0; break;
    case N_SET_VEHICLE_FIXED: if (e) e->health = e->maxHealth; break;
    case nat::kSetVehicleDoorsLocked: if (e) e->doorLock = int(a[2]); break;
    case N_GET_CLOSEST_VEHICLE: { volatile int* bad = nullptr; *bad = 1; break; }  // faults, as it did in the game
    case N_ACTIVATE_AUDIO_SLOWMO_MODE: if (int32_t(a[0]) == 666) ExitProcess(9); break;  // "the game dies inside a native"
    default: g_unmodelled.insert(g_id); truth::cannot("native " + std::to_string(g_id)); break;  // everything else: accepted, answers zero (named in unmodelled.txt)
    }
}

void physics(double dt) {
    dt = std::min(dt, 0.1) * g_timeScale;  // after a stall the world goes on from where it was
    g_gameMs += dt * 1000;
    for (auto fn : simExtFrames()) fn(dt);
    if (!g_clockHeld) g_clockAcc += dt;
    if (g_clockAcc >= 2) { g_clockAcc = 0; if (++g_minutes >= 60) { g_minutes = 0; g_hours = (g_hours + 1) % 24; } }
    if (g_world.count(kPlayer)) simStreamTick(g_world[kPlayer].x, g_world[kPlayer].y);
    for (auto& [id, e] : g_world) {
        if (e.frozen) {
            e.ext.erase("deckMs");
            e.ext.erase("deckGone");
        }
        // A ped stands on the highest surface with collision under its feet (its position is 1 m above them) and
        // falls onto it when it is higher; with none under it, it falls through the world. A deck holds a ped for
        // 0.2 s and then lets it through. Anything else only falls where there is no collision at all.
        if (!e.frozen && e.inVeh == 0 && e.kind == 1 && !e.attachedTo) {
            const float feet = e.z - truth::standsAt(e);
            float gz = 0; int kind = 0;
            const bool gone = e.ext.count("deckGone") != 0;
            // Anything under its middle holds it.
            bool support = simSupportBelow(e.x, e.y, e.z + 0.5f, gz, &kind, gone);
            if (support && kind == 4 && feet - gz < 0.1f && (e.ext["deckMs"] += dt * 1000.0) > 200.0) {
                e.ext["deckGone"] = 1;
                support = simSupportBelow(e.x, e.y, e.z + 0.5f, gz, &kind, true);
            }
            if (!support) {
                e.z -= float(25.0 * dt);
                e.inAir = true;
            } else if (feet < gz - 0.02f) {  // uphill, or let go of in the floor: it comes up onto it
                e.z += std::min(gz - feet, float(5.0 * dt));
                e.inAir = false;
            } else if (feet > gz + 0.02f) {
                e.z -= std::min(feet - gz, float(15.0 * dt));
                e.inAir = e.z - truth::standsAt(e) - gz > 0.3f;
            } else {
                e.inAir = false;
            }
        } else if (!e.frozen && e.inVeh == 0) {
            float gz = 5.0f; int w = 0;
            if (!simGroundAt(e.x, e.y, gz, w)) {
                e.z -= float(25.0 * dt);
                e.inAir = true;
            } else {
                e.inAir = false;
            }
        }
        // Vehicles, and what is fastened to something: tools/sim/truth/b_vehicles.inc.
    }
}

}  // namespace

// ---- what ViceHook.dll exports ---------------------------------------------------------------------------
extern "C" __declspec(dllexport) const ks::SimAdapterV1* auteurSimAdapter() { return &g_simAdapter; }

#include "truth/hook.h"
#include "truth/ops.h"

VH_API void scriptRegister(HMODULE, void (*main)()) { g_scriptMain = main; }
VH_API void scriptUnregister(HMODULE) {}
VH_API void scriptWait(DWORD ms) {
    if (g_nowWorker >= 0) workerWaits(GetTickCount64() + ms);
    else g_wake = GetTickCount64() + ms;
    SwitchToFiber(g_mainFiber);
}
VH_API void nativeInit(uint64_t id) { g_id = id; g_argc = 0; }
VH_API void nativePush64(uint64_t cell) { if (g_argc < 32) g_args[g_argc++] = cell; }
VH_API uint64_t* nativeCall() { runNative(); return g_ret; }
VH_API BOOL nativeExists(uint64_t id) {
    static const std::unordered_set<uint64_t> all(std::begin(kAllIds), std::end(kAllIds));
    return all.count(id) ? TRUE : FALSE;
}
VH_API void keyboardHandlerRegister(KeyboardHandler) {}
VH_API void keyboardHandlerUnregister(KeyboardHandler) {}
VH_API void blockGameInput(uint32_t) {}
VH_API BOOL getPadState(VhPad* out) { if (out) memset(out, 0, sizeof *out); return FALSE; }
VH_API void drawRect(float, float, float, float, uint32_t) { ++g_draws; }
VH_API void drawText(const char*, float, float, float, uint32_t, int) { ++g_draws; }
VH_API int createTexture(const char*) { return -1; }
VH_API void drawImage(int, float, float, float, float, float) {}
VH_API void showNotification(const char* utf8) { logText(std::string("notification: ") + (utf8 ? utf8 : "")); }
static BOOL spawnAny(int kind, uint64_t key, Vector3 pos, float heading, Entity* out) {
    if (!truth::isModel(key)) return FALSE;  // the game has none of that name
    // Reproduce real GTA VI async-ped quirk: spawnPed creates an initially invisible ped until SET_ENTITY_VISIBLE(e, TRUE)
    Ent& e = make(kind, key, pos.x, pos.y, pos.z, heading, kind != 1);
    truth::arrives(e);
    if (float gz = 0; kind == 1 && truth::standsAt(e) < 0.9f && simSupportBelow(e.x, e.y, e.z + 0.5f, gz) && e.z - gz < 1.2f) e.z = gz + truth::standsAt(e);
    if (out) { out->a = e.id; out->b = tagOf(kind); }
    return TRUE;
}
VH_API BOOL spawnObject(uint64_t key, Vector3 pos, Object* out) { return spawnAny(3, key, pos, 0, out); }
VH_API BOOL spawnVehicle(uint64_t key, Vector3 pos, float heading, Vehicle* out) { return spawnAny(2, key, pos, heading, out); }
VH_API BOOL spawnPed(uint64_t key, Vector3 pos, float heading, Ped* out) { return spawnAny(1, key, pos, heading, out); }
// AUTEUR_SIM_BUILD: a made-up timestamp, to see what Auteur does on a build nobody described (tools/check/verify-unknown-build.mjs).
VH_API uint32_t getGameVersion() { const char* made = getenv("AUTEUR_SIM_BUILD"); return made ? uint32_t(strtoul(made, nullptr, 10)) : getenv("AUTEUR_SIM_ALT_BUILD") ? 2 : 1; }
VH_API BOOL gameInView() { truth::cannot("drawn"); return FALSE; }  // the simulator has no window
VH_API uint32_t getHookVersion() { return 0x000304; }
VH_API void logLine(const char* utf8) { logText(utf8 ? utf8 : ""); }
VH_API void* getGameBase() { return GetModuleHandleW(nullptr); }
extern "C" __declspec(dllexport) uint64_t simDraws() { return g_draws; }
// The free places in the store for what is drawn (engine/drawn.h): it runs empty around [2400, 2400] and fills up again elsewhere.
extern "C" __declspec(dllexport) void auteurSimCannot(const char* what) { truth::cannot(what); }
extern "C" __declspec(dllexport) int auteurSimDrawnRoom() {
    static int room = 22000;
    const Ent& me = g_world[kPlayer];
    room = std::hypot(me.x - 2400.0f, me.y - 2400.0f) < 100.0f ? std::max(0, room - 1500) : std::min(22000, room + 1500);
    return room;
}

// The plugins loaded again, in ViceHook's order (upstream/vicehook/src/core.cpp, reloadPlugins): the unload handlers, what was
// held for the plugin, its scripts, the file itself, and then the file anew. Asked for by the addon (its "reload"), or by a word
// in the file sim.do: "reload" as with the key, "remove" when the file is gone from the folder, "stuck" when a game thread is
// still in the old copy, which then stays in the process and is told nothing.
static std::vector<void (*)()> g_unloadHandlers;
static bool g_reloadAsked = false;
VH_API void requestPluginReload() { g_reloadAsked = true; }
VH_API void unloadHandlerRegister(HMODULE, void (*handler)()) { if (handler) g_unloadHandlers.push_back(handler); }
static std::string reloadWord() {
    const std::wstring at = g_dir + L"sim.do";
    char w[16] = "";
    if (FILE* f = _wfopen(at.c_str(), L"r")) { if (fscanf(f, "%15s", w) != 1) w[0] = 0; fclose(f); DeleteFileW(at.c_str()); }
    return w[0] ? w : g_reloadAsked ? "reload" : "";
}
static bool reloadAddon(HMODULE& addon, const std::string& word) {
    g_reloadAsked = false;
    const auto handlers = std::move(g_unloadHandlers);
    g_unloadHandlers.clear();
    for (auto h : handlers) h();
    g_heard.clear();
    g_autoSave = simAutoSave;  // the hooks of a plugin go with it
    g_pauseHoldTo = std::min(g_pauseHoldTo, simNowMs() + 2000);  // ViceHook gives it ten seconds more
    DeleteFiber(g_scriptFiber);
    for (Worker& w : g_workers) DeleteFiber(w.fiber);
    g_workers.clear();
    g_scriptFiber = nullptr, g_scriptMain = nullptr, g_wake = 0;
    std::wstring file = g_dir + L"Auteur.asi";
    if (word == "stuck") { const std::wstring copy = g_dir + L"Auteur-2.asi"; CopyFileW(file.c_str(), copy.c_str(), FALSE); file = copy; }
    else FreeLibrary(addon);
    logText("plugins unloaded: " + word);
    if (word == "remove") return true;
    addon = LoadLibraryW(file.c_str());
    if (!addon || !g_scriptMain) return false;
    g_scriptFiber = CreateFiber(1 << 20, scriptThunk, nullptr);
    return true;
}

// Loads Auteur.asi from this folder and runs it for `seconds` (0: until a file named sim.stop appears here).
static int runSim(int seconds, bool stageMotionFixture) {
    g_stageMotionFixture = stageMotionFixture;
    wchar_t path[MAX_PATH * 2];
    GetModuleFileNameW(GetModuleHandleW(L"ViceHook.dll"), path, DWORD(std::size(path)));
    g_dir = path;
    g_dir = g_dir.substr(0, g_dir.find_last_of(L"\\/") + 1);
    DeleteFileW((g_dir + L"sim.stop").c_str());
    DeleteFileW((g_dir + L"ViceHook.log").c_str());
    DeleteFileW((g_dir + L"doubts.txt").c_str());

    Ent me;
    me.id = kPlayer; me.kind = 1; me.model = modelKey("player_story000_00"); me.x = -3093.2f; me.y = -406.4f; me.z = 6.0f; me.health = 130; me.maxHealth = 130; me.gender = 1;
    // With the real map the script starts at a street corner of it, where the checks in the game start too.
    const bool map = !g_stageMotionFixture && truth::mapOn();
    if (map) { me.x = -2548; me.y = -3208.3f; me.heading = 265.3f / 180 * 3.14159265f; simSupportBelow(me.x, me.y, 20, me.z); me.z += 1; }
    populateDefaultPedData(me);
    g_world[kPlayer] = me;
    const char* traffic[] = {"emerus", "zorrusso", "rancher", "boxville", "nimbus", "rhino", "bison", "granger"};
    for (int i = 0; !g_stageMotionFixture && i < 26; ++i) {
        Ent& v = make(2, modelKey(traffic[i % 8]), me.x + float((i * 37) % 200 - 100), me.y + float((i * 53) % 200 - 100), 5.5f, float(i) * 0.7f);  // radians, as the game's
        if (map) {  // on the roads round about
            const truth::RoadSpot s = truth::roadBy(me.x + float((i * 37) % 200 - 100), me.y + float((i * 53) % 200 - 100));
            v.x = s.x; v.y = s.y; v.z = s.z + 0.5f; v.heading = s.heading + (i % 4 < 2 ? 0 : 3.14159265f);
            v.model = modelKey(i % 2 ? "bison" : "granger");
            if (i >= 6 || std::hypot(v.x - me.x, v.y - me.y) < 25) { g_world.erase(v.id); continue; }
        }
        v.seats = 2 + (i % 3) * 2;
        if (i % 2) { Ent& d = make(1, modelKey("a_m_y_genpop_01"), v.x, v.y, v.z); d.inVeh = v.id; d.seat = -1; v.wander = true; v.speed = 6 + float(i % 5); }
    }
    for (int i = 0; !g_stageMotionFixture && !map && i < 22; ++i) make(1, modelKey(i % 2 ? "a_f_y_genpop_01" : "a_m_m_genpop_02"), me.x + float((i * 29) % 160 - 80), me.y + float((i * 41) % 160 - 80), 5);
    if (map) for (auto& [id, p] : g_world) if (float g = 0; id != kPlayer && p.kind == 1 && !p.inVeh && simSupportBelow(p.x, p.y, me.z + 8, g)) p.z = g + 1;

    HMODULE addon = LoadLibraryW((g_dir + L"Auteur.asi").c_str());
    if (!addon) { printf("Auteur.asi could not be loaded (%lu)\n", GetLastError()); return 2; }
    if (!g_scriptMain) { printf("the addon registered no script\n"); return 3; }

    g_mainFiber = ConvertThreadToFiber(nullptr);
    g_scriptFiber = CreateFiber(1 << 20, scriptThunk, nullptr);
    if (g_stageMotionFixture) printf("Auteur simulator profile: %s (synthetic)\n", sim_stage_motion::kName);
    printf("simulated game running: %zu entities\n", g_world.size());
    fflush(stdout);
    const ULONGLONG end = seconds > 0 ? GetTickCount64() + ULONGLONG(seconds) * 1000 : ~0ull;
    ULONGLONG last = GetTickCount64();
    while (GetTickCount64() < end) {
        const ULONGLONG now = GetTickCount64();
        physics(double(now - last) / 1000.0);
        last = now;
        ++g_frame;
        raiseEvents();
        if (g_scriptFiber && now >= g_wake) SwitchToFiber(g_scriptFiber);
        turnWorkers();
        if (const std::string word = g_reloadAsked || (g_frame & 7) == 0 ? reloadWord() : ""; !word.empty() && !reloadAddon(addon, word)) { printf("the addon did not load again\n"); return 5; }
        if ((g_frame & 63) == 0 && GetFileAttributesW((g_dir + L"sim.stop").c_str()) != INVALID_FILE_ATTRIBUTES) break;
        Sleep(8);
    }
    writeUnmodelled();
    return 0;
}

extern "C" __declspec(dllexport) int simMain(int seconds) {
    return runSim(seconds, false);
}

extern "C" __declspec(dllexport) int simMainProfile(int seconds, const char* profile) {
    if (!sim_stage_motion::named(profile)) return 4;
    wchar_t pipe[96] = {};
    const DWORD n = GetEnvironmentVariableW(L"AUTEUR_PIPE", pipe, DWORD(std::size(pipe)));
    if (!n || n >= std::size(pipe) || !sim_stage_motion::dedicatedPipe(pipe)) {
        fprintf(stderr, "Synthetic stage-motion profile requires its dedicated named pipe.\n");
        return 4;
    }
    return runSim(seconds, true);
}
