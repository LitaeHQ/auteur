// Another colour for one woven garment on one person: most shirts, jackets, trousers and skirts.
//
// Such a garment has no picture of its own. The game mixes it from up to eight areas of cloth, and what each area looks like
// stands in a table of 0xF00 bytes: 30 rows, each with 16 bytes for each of the eight areas. style_pack fills the table in
// from the garment's style, and garment_restyle (which calls it) looks the table up by what is in it, so two garments with
// different tables never share one. We let the game make the garment's own table again, put other colours in it before it is
// looked up, and that garment, on that person, has them. Its weave, its seams and its folds are other rows: they stay.
//
// The colours are ten of the rows, from 0x910: three shades of each colour, as bytes of light: a tenth of it for the depths
// between the threads, the colour itself, and a paler one for their tops. A thread that was lighter than the others stays lighter.
//
// The game makes the tables anew when it builds the body anew (the camera comes nearer, or other clothes go on): tick() sees
// that the garment has another table than ours and colours it again.
#include "engine/builds/b1794606036.h"
#include "engine/made_textures.h"
#include "engine/pools.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

extern "C" IMAGE_DOS_HEADER __ImageBase;

namespace ks {
namespace {

constexpr const char* kProvider = "engine.woven";
constexpr uint32_t kTableSize = 0xF00, kAreas = 8, kFirstColour = 0x910, kColours = 10, kRow = 0x80, kCell = 0x10;
// A print's pictures stand in three rows from 0x780, each as the number the graphics card knows it by. Another number there is
// another picture, for this garment only: so a print keeps its pattern in other colours.
constexpr uint32_t kPrints = 0x780, kPrintsEnd = 0x890;
// Printed all over: the picture of the print covers what the threads look like, so without this bit the colour shows, and the print is gone.
constexpr uint32_t kFlags = 0xE10;
constexpr uint8_t kPrinted = 1;
// The draw data of a person: the look, what each garment is drawn with, and whether it is woven.
constexpr uint32_t kDraw = 0x28, kLook = 0x150, kDrawn = 0x300, kWoven = 0x318, kDrawnSize = 0x80, kDrawnTable = 0x74;
constexpr uint32_t kGarmentCount = 0x18, kGarments = 0x20, kGarmentSize = 0x110, kStyle = 8, kItem = 0x10, kCategory = 0x1C, kMade = 0x24;
constexpr int kMaxGarments = 64, kMaxPeople = 64;

bool pointerLike(uint64_t p) { return p >= 0x10000ull && p < 0x7FFFFFFFFFFFull && !(p & 7); }
template <class F> F host(const char* name) { return reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), name))); }

// ---- In the game's own function -----------------------------------------------------------------------------------------

// A picture of the game by its name, and the number of ours that stands in for it.
struct Swap { uint64_t key = 0; uint32_t to = 0; };
constexpr size_t kSwaps = 12, kSeen = 24;
struct Seen { uint64_t key = 0; uint32_t at = 0, number = 0; uint16_t width = 0, height = 0; };
struct Work {
    bool paint = false;
    bool plain = false;     // take the print off
    Swap swap[kSwaps] = {};
    size_t swaps = 0;
    Seen seen[kSeen] = {};  // the pictures in the rows of the print, as the game put them there
    size_t looked = 0;
    int swapped = 0;
    float want[3] = {};
    bool some = false;      // only the threads of the colour from
    float from[3] = {};
    int colours = 0;        // how many it changed, or with paint off: how many there are
    uint8_t table[kTableSize] = {};
    bool print = false;     // it had a print, and lost it with the colour
};
using Pack = void (*)(uint8_t* out, void* style, void* pictures, uint32_t count, void* c, uint32_t d, uint32_t e);
Pack g_pack = nullptr;
std::atomic<DWORD> g_thread{0};  // the thread that restyles a garment for us: other garments pass by
std::atomic<int> g_inside{0};
Work* g_work = nullptr;
int g_hook = 0;
std::string g_why;

float lightOf(const uint8_t* c) { return (0.2126f * c[0] + 0.7152f * c[1] + 0.0722f * c[2]) / 255.f; }
void put(uint8_t* to, const float* c) { for (int i = 0; i < 3; ++i) to[i] = uint8_t(std::clamp(c[i] * 255.f + 0.5f, 0.f, 255.f)); }
// The three shades of one colour, worked out as the game does.
void shades(uint8_t* cell, const float* c) {
    const float top = (std::max)({c[0], c[1], c[2]}), low = (std::min)({c[0], c[1], c[2]}), paler = 0.55f * top + 0.45f;
    const float strength = 0.55f * (top - low) / (top + 1e-10f);
    float deep[3], pale[3];
    for (int i = 0; i < 3; ++i) {
        deep[i] = c[i] * 0.1f;
        pale[i] = paler * (1.f - strength * (top - low > 1e-9f ? (top - c[i]) / (top - low) : 0.f));
    }
    put(cell, deep); put(cell + 4, c); put(cell + 8, pale);
}
// k times the asked colour. What would be brighter than bright goes towards white, so that a pale thread still shows on a yellow shirt.
void shade(const float* want, float k, float* out) {
    const float top = (std::max)({want[0], want[1], want[2], 1e-4f}), m = top * k, past = std::clamp((m - 1.f) / 6.f, 0.f, 1.f);
    for (int i = 0; i < 3; ++i) { const float full = want[i] / top; out[i] = m <= 1.f ? want[i] * k : full + (1.f - full) * past; }
}
// How much a colour is the one that has to change, 0 to 1: the same hue, or for a grey, black or white the same lightness.
// The same rule as likeness() in mcp/lang/own_texture.mjs, which does the pictures.
struct Tone { float l, x, y, s; };
Tone toneOf(const float* c) {
    const float r = std::cbrt(c[0]), g = std::cbrt(c[1]), b = std::cbrt(c[2]), x = r - g, y = (r + g) / 2 - b;
    return {(r + g + b) / 3, x, y, std::hypot(x, y)};
}
float stepOf(float v, float lo, float hi) { const float t = std::clamp((v - lo) / (hi - lo), 0.f, 1.f); return t * t * (3 - 2 * t); }
float likeness(const float* from, const uint8_t* cell) {
    const float c[3] = {cell[0] / 255.f, cell[1] / 255.f, cell[2] / 255.f};
    const Tone f = toneOf(from), p = toneOf(c);
    if (f.s < 0.08f) return (1 - stepOf(p.s, 0.08f, 0.2f)) * (1 - stepOf(std::fabs(p.l - f.l), 0.18f, 0.4f));
    return stepOf((p.x * f.x + p.y * f.y) / (std::max)(1e-6f, p.s * f.s), 0.6f, 0.85f) * stepOf(p.s, 0.04f, 0.11f);
}
// One colour of several: its threads as light or dark among each other as they were, the others untouched.
void recolourSome(uint8_t* table, const float* want, const float* from, int& n) {
    float sum = 0, all = 0;
    const auto each = [&](auto&& f) {
        for (uint32_t a = 0; a < kAreas; ++a) for (uint32_t r = 0; r < kColours; ++r) {
            uint8_t* cell = table + kFirstColour + r * kRow + a * kCell;
            if (cell[7]) if (const float k = likeness(from, cell + 4); k > 0.05f) f(cell, k);
        }
    };
    each([&](uint8_t* cell, float k) { sum += k * lightOf(cell + 4); all += k; });
    if (!(all > 0)) return;
    each([&](uint8_t* cell, float k) {
        float c[3];
        shade(want, sum > 1e-4f ? lightOf(cell + 4) * all / sum : 1.f, c);
        for (int i = 0; i < 3; ++i) c[i] = c[i] * k + cell[4 + i] / 255.f * (1 - k);
        const uint8_t whole = cell[7];
        shades(cell, c);
        cell[7] = whole;
        ++n;
    });
}
void recolour(uint8_t* table, const float* want, int& n) {
    float mean[kAreas] = {}, all = 0;
    int areas = 0;
    for (uint32_t a = 0; a < kAreas; ++a) {
        int some = 0;
        for (uint32_t r = 0; r < kColours; ++r) {
            const uint8_t* c = table + kFirstColour + r * kRow + a * kCell + 4;
            if (c[3]) { mean[a] += lightOf(c); ++some; }
        }
        if (some) { mean[a] /= float(some); all += mean[a]; ++areas; }
    }
    if (!areas) return;
    all /= float(areas);
    for (uint32_t a = 0; a < kAreas; ++a) for (uint32_t r = 0; r < kColours; ++r) {
        uint8_t* cell = table + kFirstColour + r * kRow + a * kCell;
        if (!cell[7]) continue;
        // Within an area as light or dark as it was; between areas half of that, or a black collar would stay black on a blue shirt.
        const float in = mean[a] > 1e-4f ? lightOf(cell + 4) / mean[a] : 1.f, between = all > 1e-4f ? std::sqrt(mean[a] / all) : 1.f;
        float c[3];
        shade(want, in * std::clamp(between, 0.4f, 1.6f), c);
        const uint8_t whole = cell[7];
        shades(cell, c);
        cell[7] = whole;
        ++n;
    }
}
// Which picture each number in the rows of the print is, from the style the game made the table with: it has seven for each of
// the eight areas of cloth. Then ours in their place.
void prints(uint8_t* table, uint64_t style) {
    Work& w = *g_work;
    uint64_t holders[7 * kAreas] = {};
    if (!readMem(style + 0x18, holders, sizeof holders)) return;
    std::sort(std::begin(holders), std::end(holders));
    uint64_t last = 0;
    for (const uint64_t holder : holders) {
        if (holder == last) continue;
        last = holder;
        const uint64_t texture = holderTexture(holder);
        const uint32_t number = texture ? textureNumber(texture) : 0;
        if (!number) continue;
        const uint64_t key = holderName(holder);
        for (uint32_t at = kPrints; at + 4 <= kPrintsEnd; at += 4) {
            uint32_t there = 0;
            std::memcpy(&there, w.table + at, 4);
            if (there != number) continue;
            if (w.looked < kSeen) {
                Seen& s = w.seen[w.looked++];
                uint64_t sub = 0;
                s.key = key; s.at = at; s.number = number;
                if (readMem(texture + 8, &sub, 8) && pointerLike(sub)) { readMem(sub + 0x38, &s.width, 2); readMem(sub + 0x3A, &s.height, 2); }
            }
            for (size_t i = 0; i < w.swaps; ++i) if (key && w.swap[i].key == key) { std::memcpy(table + at, &w.swap[i].to, 4); ++w.swapped; }
        }
    }
}
void hkPack(uint8_t* out, void* style, void* pictures, uint32_t count, void* c, uint32_t d, uint32_t e) {
    ++g_inside;
    g_pack(out, style, pictures, count, c, d, e);
    if (g_thread.load(std::memory_order_relaxed) == GetCurrentThreadId() && g_work) {
        std::memcpy(g_work->table, out, kTableSize);
        if (out[kFlags] & kPrinted) prints(out, reinterpret_cast<uint64_t>(style));
        if (g_work->paint) {
            if (g_work->some) recolourSome(out, g_work->want, g_work->from, g_work->colours); else recolour(out, g_work->want, g_work->colours);
            if (g_work->plain && g_work->colours && (out[kFlags] & kPrinted)) { out[kFlags] &= uint8_t(~kPrinted); g_work->print = true; }
        }
    }
    --g_inside;
}

// ---- On the script thread -------------------------------------------------------------------------------------------------

// cloth: what its style is made from. Two garments can share one, so it goes with the garment's number.
struct Garment { int index = 0; uint64_t style = 0, cloth[2] = {}; uint8_t made[3] = {}; uint32_t table = 0; };
struct Coloured { Ent ent{}; uint64_t cloth[2] = {}; int index = 0; float want[3] = {}; bool some = false; float from[3] = {}; bool plain = false; std::vector<Swap> swaps; uint32_t table = 0; int connId = -1; uint64_t connGen = 0; };
bool same(const Coloured& c, Ent e, const Garment& g) { return c.ent.a == e.a && c.ent.b == e.b && c.index == g.index && c.cloth[0] == g.cloth[0] && c.cloth[1] == g.cloth[1]; }
std::vector<Coloured> g_coloured;
bool g_fault = false;
void give(const Coloured& c, Work& w) {
    w.paint = true;
    w.plain = c.plain;
    std::copy(c.want, c.want + 3, w.want);
    w.some = c.some;
    std::copy(c.from, c.from + 3, w.from);
    w.swaps = (std::min)(c.swaps.size(), kSwaps);
    std::copy(c.swaps.begin(), c.swaps.begin() + ptrdiff_t(w.swaps), w.swap);
}

// hook false: enough to look, not to colour.
bool ready(std::string* why, bool hook) {
    static int state = 0;
    if (simAdapter()) { if (why) *why = "the simulator draws no clothes"; return false; }
    if (!state) state = buildHas(GamePart::woven_colour, &g_why) ? 1 : -1;
    if (state > 0 && g_fault) g_why = "it faulted once in this game, so it is off until the game starts again";
    if (state < 0 || g_fault) { if (why) *why = g_why; return false; }
    if (hook && !g_hook) {
        if (const auto install = host<int (*)(HMODULE, void*, void*, void**, const void*, int)>("hookInstall"))
            g_hook = install(reinterpret_cast<HMODULE>(&__ImageBase), reinterpret_cast<void*>(gameBaseAddr() + adr::style_pack), reinterpret_cast<void*>(&hkPack), reinterpret_cast<void**>(&g_pack), nullptr, 0);
        if (!g_hook && why) *why = "ViceHook could not hook the place (ViceHook.log says why)";
    }
    return !hook || g_hook != 0;
}
uint64_t sehEntity(Ent e) {
    alignas(16) const uint64_t ref[2] = {e.a, e.b};
    __try { return reinterpret_cast<uint64_t (*)(const uint64_t*)>(gameBaseAddr() + adr::entity_resolve)(ref); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
uint64_t drawOf(Ent e) {
    uint64_t draw = 0;
    const uint64_t at = sehEntity(e);
    return pointerLike(at) && readMem(at + kDraw, &draw, 8) && pointerLike(draw) ? draw : 0;
}
// The woven garments somebody has on, as the game asks for them before it restyles one.
std::vector<Garment> garmentsOf(uint64_t draw) {
    std::vector<Garment> out;
    uint64_t look = 0, list = 0, drawn = 0;
    uint32_t count = 0;
    if (!draw || !readMem(draw + kLook, &look, 8) || !pointerLike(look) || !readMem(look + kGarmentCount, &count, 4) || !count || count > uint32_t(kMaxGarments)) return out;
    if (!readMem(look + kGarments, &list, 8) || !pointerLike(list) || !readMem(draw + kDrawn, &drawn, 8) || !pointerLike(drawn)) return out;
    for (uint32_t i = 0; i < count; ++i) {
        Garment g;
        uint32_t woven = 0;
        g.index = int(i);
        const uint64_t at = list + uint64_t(i) * kGarmentSize;
        if (!readMem(at + kStyle, &g.style, 8) || !readMem(at + kMade, g.made, 3)) continue;
        if (!readMem(draw + kWoven + i * 4ull, &woven, 4) || !woven || !pointerLike(g.style) || g.made[2] != 1) continue;
        if (!readMem(g.style + 8, g.cloth, 16) || !g.cloth[0] || !readMem(drawn + uint64_t(i) * kDrawnSize + kDrawnTable, &g.table, 4)) continue;
        out.push_back(g);
    }
    return out;
}
// Every piece that is drawn on somebody, in the order the game draws them: its number, its item and its category, as metaped.components names them.
Json drawnOn(uint64_t draw) {
    Json out = Json::array();
    uint64_t look = 0, list = 0;
    uint32_t count = 0;
    if (!draw || !readMem(draw + kLook, &look, 8) || !pointerLike(look) || !readMem(look + kGarmentCount, &count, 4) || count > uint32_t(kMaxGarments) || !readMem(look + kGarments, &list, 8) || !pointerLike(list)) return out;
    for (uint32_t i = 0; i < count; ++i) {
        uint32_t item = 0, category = 0;
        const uint64_t at = list + uint64_t(i) * kGarmentSize;
        if (!readMem(at + kItem, &item, 4) || !readMem(at + kCategory, &category, 4)) break;
        out.push(Json::object().set("piece", int(i)).set("item", hex32(item)).set("category", hex32(category)));
    }
    return out;
}
bool sehRestyle(uint64_t draw, const Garment& g) {
    __try {
        reinterpret_cast<void (*)(uint64_t, uint32_t, uint64_t, uint32_t, uint32_t)>(gameBaseAddr() + adr::garment_restyle)(draw, uint32_t(g.index), g.style, g.made[0], g.made[1]);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
bool restyle(uint64_t draw, Garment& g, Work& work) {
    uint64_t drawn = 0;
    g_work = &work;
    g_thread = GetCurrentThreadId();
    const bool ok = sehRestyle(draw, g);
    g_thread = 0;
    g_work = nullptr;
    if (!ok) { g_fault = true; g_coloured.clear(); return false; }
    return readMem(draw + kDrawn, &drawn, 8) && readMem(drawn + uint64_t(g.index) * kDrawnSize + kDrawnTable, &g.table, 4);
}

void tick(double) {
    static int turn = 0;
    if (g_coloured.empty() || ++turn % 6) return;
    for (size_t i = 0; i < g_coloured.size();) {
        Coloured& c = g_coloured[i];
        if (!entityExists(c.ent)) { g_coloured.erase(g_coloured.begin() + ptrdiff_t(i)); continue; }
        ++i;
        const uint64_t draw = drawOf(c.ent);
        auto all = garmentsOf(draw);
        // Another garment in its place, or none while the body is being built: nothing to do now.
        auto g = std::find_if(all.begin(), all.end(), [&](const Garment& x) { return same(c, c.ent, x); });
        // Numbers shift when another piece comes off or goes on: then it is the one of the same cloth that nobody else here has.
        if (g == all.end()) {
            g = std::find_if(all.begin(), all.end(), [&](const Garment& x) {
                return x.cloth[0] == c.cloth[0] && x.cloth[1] == c.cloth[1] && std::none_of(g_coloured.begin(), g_coloured.end(), [&](const Coloured& o) { return same(o, c.ent, x); });
            });
            if (g != all.end()) c.index = g->index;
        }
        if (g == all.end() || g->table == c.table) continue;
        Work work;
        give(c, work);
        if (!restyle(draw, *g, work)) return;
        c.table = g->table;
    }
}
void undo(size_t i) {
    const Coloured c = g_coloured[i];
    g_coloured.erase(g_coloured.begin() + ptrdiff_t(i));
    if (!entityExists(c.ent)) return;
    const uint64_t draw = drawOf(c.ent);
    for (Garment& g : garmentsOf(draw)) if (same(c, c.ent, g)) { Work work; restyle(draw, g, work); return; }
}
bool createdByUs(Ent e) {
    bool ours = false;
    if (entityExists(e)) ledgerForEach([&](const LedgerView& v) { if (v.ent.a == e.a && v.ent.b == e.b && v.alive && v.owner == "auteur") ours = true; });
    return ours;
}
// Somebody the game made gets their own colours back when the client that coloured them leaves; whom we made keep them.
void left(int connId, uint64_t connGen) {
    for (size_t i = g_coloured.size(); i-- > 0;)
        if (g_coloured[i].connId == connId && g_coloured[i].connGen == connGen && !createdByUs(g_coloured[i].ent)) undo(i);
}
void shutdown() {
    while (!g_coloured.empty()) undo(g_coloured.size() - 1);
    if (!g_hook) return;
    if (const auto remove = host<BOOL (*)(int)>("hookRemove")) remove(g_hook);
    g_hook = 0;
    for (int i = 0; i < 100 && g_inside; ++i) Sleep(10);
    Sleep(30);  // for a thread at the first or last instructions, where it is not counted
}

std::string hexOf(const uint8_t* p, size_t n) {
    static const char* d = "0123456789abcdef";
    std::string s;
    for (size_t i = 0; i < n; ++i) { s += d[p[i] >> 4]; s += d[p[i] & 15]; }
    return s;
}
Json opWoven(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent e{};
    if (!parseEntStr(req.str("entity"), e)) { err = "woven.colour: entity is a person's handle"; return {}; }
    if (!entityExists(e)) return envelope("failed", kProvider, entStr(e), {}, {}, {}, "the person does not exist");
    std::string why;
    const Json* colour = req.get("colour");
    const bool back = req.boolean("restore", false), raw = req.boolean("raw", false);
    if (back && std::none_of(g_coloured.begin(), g_coloured.end(), [&](const Coloured& c) { return c.ent.a == e.a && c.ent.b == e.b; }))
        return envelope("verified", kProvider, entStr(e), Json::object().set("garments", Json::array()).set("held", int(g_coloured.size())), Json::object().set("method", "nothing woven was coloured on this person"));
    if (!ready(&why, colour || back || raw)) return envelope("unsupported", kProvider, entStr(e), {}, {}, {}, why);
    float want[3] = {};
    if (colour) {
        if (!colour->isArr() || colour->a.size() != 3) { err = "woven.colour: colour is [r, g, b] in light, each 0 to 1"; return {}; }
        for (size_t i = 0; i < 3; ++i) { if (!colour->a[i].isNum() || !(colour->a[i].n >= 0) || colour->a[i].n > 1) { err = "woven.colour: colour is [r, g, b] in light, each 0 to 1"; return {}; } want[i] = float(colour->a[i].n); }
    }
    float from[3] = {};
    const Json* only1 = req.get("from");
    if (only1) {
        if (!only1->isArr() || only1->a.size() != 3 || std::any_of(only1->a.begin(), only1->a.end(), [](const Json& v) { return !v.isNum() || !(v.n >= 0) || v.n > 1; })) { err = "woven.colour: from is [r, g, b] in light, each 0 to 1: the colour that changes"; return {}; }
        for (size_t i = 0; i < 3; ++i) from[i] = float(only1->a[i].n);
    }
    // keep: "print" (as it is, unless pictures says what takes its place) or "weave": the print goes.
    const bool plain = req.str("keep", "print") == "weave";
    std::vector<Swap> swaps;
    if (const Json* p = req.get("pictures")) {
        if (!p->isArr() || p->a.size() > kSwaps) { err = "woven.colour: pictures is a list of at most 12 { key, file, width, height, levels, format }"; return {}; }
        for (const Json& v : p->a) {
            Swap s;
            s.key = std::strtoull(v.str("key").c_str(), nullptr, 16);
            const uint64_t made = s.key ? madePicture(v, why, err) : 0;
            if (!err.empty()) return {};
            s.to = made ? textureNumber(made) : 0;
            if (!s.to) return envelope("failed", kProvider, entStr(e), {}, {}, {}, !why.empty() ? why : !s.key ? "a picture without a key" : "the number of the made picture could not be read");
            swaps.push_back(s);
        }
    }
    std::vector<int> only;
    if (const Json* p = req.get("garments")) {
        if (!p->isArr()) { err = "woven.colour: garments is a list of numbers"; return {}; }
        for (const Json& v : p->a) { if (!v.isNum()) { err = "woven.colour: garments is a list of numbers"; return {}; } only.push_back(int(v.n)); }
    }
    const uint64_t draw = drawOf(e);
    auto all = garmentsOf(draw);
    Json rows = Json::array();
    int asked = 0, changed = 0;
    for (Garment& g : all) {
        if (!only.empty() && std::find(only.begin(), only.end(), g.index) == only.end()) continue;
        ++asked;
        const auto held = std::find_if(g_coloured.begin(), g_coloured.end(), [&](const Coloured& c) { return same(c, e, g); });
        Json row = Json::object().set("garment", g.index).set("tableBefore", double(g.table));
        if (colour || back || raw) {
            Work work;
            // Only looked at: a garment that has our colour gets it again.
            Coloured asked;
            std::copy(want, want + 3, asked.want);
            asked.some = only1 != nullptr; std::copy(from, from + 3, asked.from);
            asked.plain = plain; asked.swaps = swaps;
            if (colour) give(asked, work);
            else if (!back && held != g_coloured.end()) give(*held, work);
            const uint32_t before = g.table;
            if (!restyle(draw, g, work)) return envelope("failed", kProvider, entStr(e), std::move(rows), {}, {}, "the game's own function faulted; this is off until the game starts again");
            if (colour) {
                Coloured c;
                c.ent = e; std::copy(g.cloth, g.cloth + 2, c.cloth); c.index = g.index; c.table = g.table; c.connId = connId; c.connGen = connGen;
                std::copy(want, want + 3, c.want); c.some = asked.some; std::copy(from, from + 3, c.from); c.plain = plain; c.swaps = swaps;
                if (held != g_coloured.end()) *held = c;
                else if (g_coloured.size() < size_t(kMaxPeople * 8)) g_coloured.push_back(c);
            } else if (back && held != g_coloured.end()) g_coloured.erase(held);
            if (work.print) row.set("print", "gone");
            row.set("colours", work.colours).set("table", double(g.table));
            if (g.table != before) ++changed;
            if (work.swapped) row.set("print", "recoloured").set("swapped", work.swapped);
            if (work.table[kFlags] & kPrinted) {
                Json seen = Json::array();
                for (size_t i = 0; i < work.looked; ++i) { char key[17]; snprintf(key, sizeof key, "%016llx", static_cast<unsigned long long>(work.seen[i].key)); seen.push(Json::object().set("key", std::string(key)).set("at", int(work.seen[i].at)).set("width", int(work.seen[i].width)).set("height", int(work.seen[i].height))); }
                row.set("printed", true).set("pictures", std::move(seen));
            }
            if (raw) row.set("raw", hexOf(work.table, kTableSize));
        }
        row.set("coloured", std::any_of(g_coloured.begin(), g_coloured.end(), [&](const Coloured& c) { return same(c, e, g); }));
        if (raw) { uint8_t head[0x110]; if (readMem(g.style, head, 0x20)) row.set("style", hexOf(head, 0x20)); }
        rows.push(std::move(row));
    }
    Json v = Json::object().set("garments", std::move(rows)).set("held", int(g_coloured.size()));
    // Which number is which piece: not everything somebody has on is drawn, so it is not the place in metaped.components.
    v.set("drawn", drawnOn(draw));
    const Json proof = Json::object().set("method", "the table the game draws the garment with, read before and after");
    if (!asked) return envelope("failed", kProvider, entStr(e), std::move(v), proof, {}, all.empty() ? "nothing woven is drawn on this person now" : "none of these garments is a woven one");
    return envelope(colour && changed < asked ? "partial" : "verified", kProvider, entStr(e), std::move(v), proof, {}, colour && changed < asked ? "some garments had this colour already, or have no colour of their own" : "");
}

const OpModule kWovenColour{kProvider, nullptr, {
    {"woven.colour", opWoven, "entity: a person; colour?: [r, g, b] in light (0..1), left out: only look; garments?: numbers from an answer; from?: [r, g, b] in light: only the threads of that colour; restore?: true gives them their own colours; pictures?: [{ key, file, width, height, levels, format }] in place of the print's own; keep?: \"print\" | \"weave\" (takes the print off); raw?: true adds the tables and the print's pictures", "colours the woven garments of one person and keeps the weave; each garment's table before and after", true},
}, OpHooks{tick, left, shutdown}};

}  // namespace
}  // namespace ks
