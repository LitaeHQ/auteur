// Auteur - vehicle customisation in the game and in the simulator: what a vehicle can wear (slots, the parts the game
// lists for each, the paint catalogue, presets), and fitting, removing, painting, presets, snapshot and restore, each
// read back from the game at least 0.4 s later.
//
// GTA VI has no GTA V-style colour or mod setter (research/paint/NOTES.md in Kerosene: 58 of them are gone). Paint,
// liveries, window tints, wheels, plates and body parts are all mod items from the item database, each in a named
// slot. Adapted from Kerosene (MIT; build/kerosene/src): the way a part is fitted (what is in the slot off, the new
// part on with the four-cell fit native, checked 0.4 s later, and the game's own add when the native refused it) is
// vehshop.cpp fit() and tick(); the slot reader, slot and part lists, fitted-part list, kit, catalogue walk and the
// game's add are vehmods.cpp; the paint catalogue and nearest-colour match are vehmods.cpp paints() / nearestPaint()
// with vehcustom.cpp paintFor(); presets, and the bodyless presets whose body has to be put back, are vehpresets.cpp
// applyKeepingBody(); restore is vehsaved.cpp restore(). Addresses and first bytes: engine/garage.h.
//
// What runs where: natives (fit, remove, slot read fallback, item slot, paint colour, presets, dirt) are called the
// way Kerosene calls them. The game's routines (resolve the car, its mod component, the slot reader, the slot and
// part lists, the game's add) are called only on build 1794606036, only when their first bytes match, and each under
// SEH; one fault switches that routine off for the session. Nothing here writes game memory itself: the only writes
// are the ones the game's own routines and natives make. In the simulator the routines are the simulator's stand-in
// (tools/sim/ext/w10.inc, auteurSimGarage) and the natives are the simulator's.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/garage.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <map>
#include <memory>
#include <set>
#include <unordered_map>

namespace ks {
namespace {

namespace gb = b1794606036::garage;
constexpr const char* kProv = "engine.garage";
constexpr double kSettleMs = 400.0;     // vehshop.cpp checks a fit 0.4 s later: as long as that a fit has to show
constexpr int kSettleFrames = 3;        // it is answered as soon as every slot has read right for so many frames in a row...
constexpr double kLateMs = 1000.0;      // ...and watched on so long after that: what the game takes back is told (lateNotice)
constexpr double kPresetWaitMs = 1000.0;  // vehpresets.cpp waits up to ~1 s (30 frames) for the parts to change
constexpr int kMaxFits = 256;

// ---- the simulator's stand-in ---------------------------------------------------------------------------------
const SimGarageV1* simGarage() {
    static bool checked = false;
    static const SimGarageV1* g = nullptr;
    if (!checked) {
        checked = true;
        if (HMODULE vh = GetModuleHandleW(L"ViceHook.dll")) {
            using GetFn = const SimGarageV1* (*)();
            if (auto fn = reinterpret_cast<GetFn>(reinterpret_cast<void*>(GetProcAddress(vh, "auteurSimGarage")))) {
                const SimGarageV1* x = fn();
                if (x && x->version == 1) g = x;
            }
        }
    }
    return g;
}
bool simMode() { return simAdapter() != nullptr; }

// ---- the game's routines, each switched on by its first bytes, off for good after a fault ----
struct RoutineState { int state = 0; };  // 0 unchecked, 1 usable, -1 not
RoutineState g_rResolve, g_rPartGet, g_rLists, g_rAdd;

bool routineMatches(const gb::Routine& r) { return fits(r.rva); }
bool usable(RoutineState& s, std::initializer_list<const gb::Routine*> rs) {
    if (s.state == 0) {
        s.state = buildKnows(GamePart::car_parts) ? 1 : -1;
        for (const gb::Routine* r : rs)
            if (s.state > 0 && !routineMatches(*r)) s.state = -1;
    }
    return s.state > 0;
}
bool resolveOk() { return usable(g_rResolve, {&gb::kVehicleResolve, &gb::kEntityResolve, &gb::kModComp, &gb::kModCompEcs}); }
bool partGetOk() { return resolveOk() && usable(g_rPartGet, {&gb::kPartGet}); }
bool listsOk() { return resolveOk() && usable(g_rLists, {&gb::kSlotList, &gb::kSlotParts, &gb::kListFree}); }
bool addOk() { return resolveOk() && usable(g_rAdd, {&gb::kAddPart}); }

// The SEH functions hold no C++ objects (__try cannot unwind them).
using ResolveFn = uint64_t(__fastcall*)(const void*);
using CompFn = uint64_t(__fastcall*)(uint32_t);
using PartGetFn = void(__fastcall*)(uint32_t*, uint32_t, uint32_t);
using AddPartFn = void(__fastcall*)(uint64_t, uint64_t, uint32_t, uint8_t);
struct GameList { uint32_t capacity, count; uint64_t data, spare[2]; };
using SlotListFn = void(__fastcall*)(uint32_t, GameList*);
using SlotPartsFn = void(__fastcall*)(uint32_t, uint32_t, GameList*);
using ListFreeFn = void(__fastcall*)(uint64_t);

bool pointerLike(uint64_t p) { return p >= 0x10000ull && (p >> 47) == 0; }

uint64_t sehResolve(uint64_t fn, uint64_t a, uint64_t b) {
    alignas(16) uint64_t guid[2] = {a, b};
    __try { return reinterpret_cast<ResolveFn>(fn)(guid); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
uint64_t sehComp(uint64_t fn, uint32_t ecs) {
    __try { return reinterpret_cast<CompFn>(fn)(ecs); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
// 1 read, -1 a fault.
int sehPartGet(uint64_t fn, uint32_t ecs, uint32_t slot, uint32_t* out) {
    *out = 0;
    __try { reinterpret_cast<PartGetFn>(fn)(out, ecs, slot); return 1; }
    __except (EXCEPTION_EXECUTE_HANDLER) { *out = 0; return -1; }
}
// The count copied (at most cap), -1 a fault. The list's data is freed with the game's free, as vehmods.cpp does.
int sehList(uint64_t listFn, uint64_t partsFn, uint64_t freeFn, uint32_t ecs, uint32_t slot, int slots, uint32_t* out, int cap) {
    GameList l = {};
    __try {
        if (slots) reinterpret_cast<SlotListFn>(listFn)(ecs, &l);
        else reinterpret_cast<SlotPartsFn>(partsFn)(ecs, slot, &l);
        int n = 0;
        if (l.count && pointerLike(l.data)) {
            n = int(l.count < uint32_t(cap) ? l.count : uint32_t(cap));
            for (int i = 0; i < n; ++i) out[i] = reinterpret_cast<const uint32_t*>(l.data)[i];
        }
        if (l.data) reinterpret_cast<ListFreeFn>(freeFn)(l.data);
        return n;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return -1; }
}
// The fitted parts (vehmods.cpp guardedParts): heap pointers the game's own component holds, read directly; a fault
// ends the read. -1 a fault or an implausible list.
int sehFitted(uint64_t comp, uint64_t* defs, uint32_t* hashes, int cap) {
    __try {
        const uint32_t n = *reinterpret_cast<const uint32_t*>(comp + gb::kCompPartCountOff);
        const uint64_t arr = *reinterpret_cast<const uint64_t*>(comp + gb::kCompPartArrayOff);
        if (n > uint32_t(cap) || (n && !pointerLike(arr))) return -1;
        for (uint32_t i = 0; i < n; ++i) {
            const uint64_t d = reinterpret_cast<const uint64_t*>(arr)[i];
            if (!pointerLike(d)) return -1;
            defs[i] = d;
            hashes[i] = *reinterpret_cast<const uint32_t*>(d + gb::kDefHashOff);
        }
        return int(n);
    } __except (EXCEPTION_EXECUTE_HANDLER) { return -1; }
}
int sehAdd(uint64_t fn, uint64_t comp, uint64_t def) {
    __try { reinterpret_cast<AddPartFn>(fn)(comp, def, 0, 1); return 1; }
    __except (EXCEPTION_EXECUTE_HANDLER) { return -1; }
}

struct CatEntry { uint32_t hash, slot; uint64_t def; uint32_t paintCand; };
bool paintSlot(uint32_t s) { return s == gb::kSlotPaint1 || s == gb::kSlotPaint2 || s == gb::kSlotPaint3 || s == gb::kSlotPaint2Alt; }
// The mod item catalogue in one guarded pass (vehmods.cpp guardedCatalog + guardedPaintHashes). -1: unreadable.
int sehCatalog(uint64_t base, CatEntry* out, int cap, uint32_t* total) {
    *total = 0;
    __try {
        const uint64_t cat = *reinterpret_cast<const uint64_t*>(base + gb::kModItemCatalogRva);
        const uint64_t db = *reinterpret_cast<const uint64_t*>(base + gb::kItemDatabaseBaseRva);
        if (!pointerLike(cat) || !pointerLike(db)) return -1;
        const uint32_t count = *reinterpret_cast<const uint32_t*>(cat + 0x14);
        const uint64_t offsetsAt = *reinterpret_cast<const uint64_t*>(cat + 0x18);
        *total = count;
        if (count == 0 || count > 262144 || !pointerLike(offsetsAt)) return -1;
        const auto* offsets = reinterpret_cast<const uint32_t*>(offsetsAt);
        int n = 0;
        for (uint32_t i = 0; i < count && n < cap; ++i) {
            const uint32_t off = offsets[i];
            if (!off) continue;
            const auto* e = reinterpret_cast<const uint8_t*>(db + off);
            if (e[0x19] != 1) continue;  // not a mod item
            const uint32_t hash = *reinterpret_cast<const uint32_t*>(e + 0x20);
            if (!hash) continue;
            const uint64_t meta = *reinterpret_cast<const uint64_t*>(e + 0x10);
            const uint32_t slot = pointerLike(meta) ? *reinterpret_cast<const uint32_t*>(meta + 0x0C) : 0;
            uint32_t paint = paintSlot(slot) ? 1u : 0u;
            if (!paint) {
                const uint32_t all = *reinterpret_cast<const uint32_t*>(e + 0x2C);
                const uint32_t first = e[0x70];
                const uint64_t traits = *reinterpret_cast<const uint64_t*>(e + 0x50);
                if (pointerLike(traits) && all > first && all - first <= 64) {
                    const auto* ids = reinterpret_cast<const uint32_t*>(traits + uint32_t(e[0x71]) * 4u);
                    for (uint32_t j = 0; j < all - first && !paint; ++j) paint = ids[j] == gb::kTraitPaint ? 1u : 0u;
                }
            }
            out[n].hash = hash;
            out[n].slot = slot;
            out[n].def = db + off;
            out[n].paintCand = paint;
            ++n;
        }
        return n;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return -1; }
}

// The car in the game's terms: its ECS handle and mod component (vehmods.cpp inspect()).
struct View { uint32_t ecs = 0; uint64_t comp = 0, compEcs = 0; };
// Resolved at most every 250 ms per vehicle (vehshop.cpp infoOf() caches it a second): resolving reads memory with
// VirtualQuery, about 3 ms a call under load, and an inspect reads every slot.
View viewOfUncached(Ent v);
View viewOf(Ent v) {
    static Ent s_v{};
    static double s_at = -1e18;
    static View s_w;
    const double now = nowMs();
    if (!(s_v == v) || now - s_at > 250.0) { s_w = viewOfUncached(v); s_v = v; s_at = now; }
    return s_w;
}
View viewOfUncached(Ent v) {
    View w;
    if (simMode() || !resolveOk()) return w;
    const uint64_t base = gameBaseAddr();
    uint64_t at = sehResolve(base + gb::kVehicleResolve.rva, v.a, v.b);
    if (!at) at = sehResolve(base + gb::kEntityResolve.rva, v.a, v.b);
    uint32_t ecs = 0;
    if (!at || !readMem(at + gb::kEcsHandleOff, &ecs, 4) || !ecs) return w;
    w.ecs = ecs;
    w.comp = sehComp(base + gb::kModComp.rva, ecs);
    w.compEcs = sehComp(base + gb::kModCompEcs.rva, ecs);
    return w;
}

// ---- reading a car -------------------------------------------------------------------------------------------------
// The item in a slot: the game's own reader, else the native, whose result cell keeps the argument when it cannot
// answer (Kerosene session 3): -1 means unknown, not an item.
int64_t readSlot(Ent v, uint32_t slot, const char** via = nullptr) {
    if (!simMode() && partGetOk()) {
        const View w = viewOf(v);
        if (w.ecs && w.comp) {
            uint32_t item = 0;
            const int r = sehPartGet(gameBaseAddr() + gb::kPartGet.rva, w.ecs, slot, &item);
            if (r > 0) { if (via) *via = "engine"; return item; }
            g_rPartGet.state = -1;  // a fault: the native from now on
        }
    }
    if (!hasNative(gb::kNatSlotItem)) return -1;
    uint64_t c[3] = {v.a, v.b, slot}, r[16] = {};
    if (rawCall(gb::kNatSlotItem, c, 3, r) != 0) return -1;
    const uint32_t item = uint32_t(r[0]);
    if (item == slot) return -1;
    if (via) *via = "native";
    return item;
}

bool slotList(Ent v, std::vector<uint32_t>& out) {
    out.clear();
    if (simMode()) {
        const SimGarageV1* g = simGarage();
        if (!g) return false;
        uint32_t buf[512];
        const int n = g->slot_list(v.a, v.b, buf, 512);
        if (n < 0) return false;
        out.assign(buf, buf + n);
        return true;
    }
    if (!listsOk()) return false;
    const View w = viewOf(v);
    if (!w.ecs) return false;
    uint32_t buf[512];
    const uint64_t base = gameBaseAddr();
    const int n = sehList(base + gb::kSlotList.rva, base + gb::kSlotParts.rva, base + gb::kListFree.rva, w.ecs, 0, 1, buf, 512);
    if (n < 0) { g_rLists.state = -1; return false; }
    out.assign(buf, buf + n);
    return true;
}

bool slotParts(Ent v, uint32_t slot, std::vector<uint32_t>& out) {
    out.clear();
    if (simMode()) {
        const SimGarageV1* g = simGarage();
        if (!g) return false;
        std::vector<uint32_t> buf(2048);
        const int n = g->slot_parts(v.a, v.b, slot, buf.data(), int(buf.size()));
        if (n < 0) return false;
        out.assign(buf.begin(), buf.begin() + n);
        return true;
    }
    if (!listsOk()) return false;
    const View w = viewOf(v);
    if (!w.ecs) return false;
    std::vector<uint32_t> buf(2048);
    const uint64_t base = gameBaseAddr();
    const int n = sehList(base + gb::kSlotList.rva, base + gb::kSlotParts.rva, base + gb::kListFree.rva, w.ecs, slot, 0, buf.data(), int(buf.size()));
    if (n < 0) { g_rLists.state = -1; return false; }
    out.assign(buf.begin(), buf.begin() + n);
    return true;
}

// A managed array the game hands back through an out pointer (vehpresets.cpp readHashes): count at +0x10, 4-byte
// hashes from +0x28.
std::vector<uint32_t> readManagedHashes(uint64_t nativeId, std::initializer_list<uint64_t> of) {
    std::vector<uint32_t> out;
    if (!hasNative(nativeId)) return out;
    alignas(16) uint64_t buf[8] = {};
    std::vector<uint64_t> args(of);
    args.push_back(reinterpret_cast<uint64_t>(buf));
    uint64_t r[16] = {};
    if (rawCall(nativeId, args.data(), args.size(), r) != 0) return out;
    const uint64_t arr = buf[0];
    uint64_t head[5] = {};
    if (!arr || !readMem(arr, head, sizeof head)) return out;
    const uint64_t count = head[2];
    if (!count || count > 1024) return out;
    std::vector<uint32_t> raw(static_cast<size_t>(count));
    if (!readMem(arr + 0x28, raw.data(), raw.size() * 4)) return out;
    for (uint32_t h : raw) if (h) out.push_back(h);
    return out;
}
std::vector<uint32_t> readManagedHashes(uint64_t nativeId, Ent veh) { return readManagedHashes(nativeId, {veh.a, veh.b}); }

bool contains(const std::vector<uint32_t>& l, uint32_t h) { return std::find(l.begin(), l.end(), h) != l.end(); }

// ---- hooks on a rope --------------------------------------------------------------------------------------------
// Eight parts hang an object of their own under the vehicle: a tow truck's hook, the winch hook of an off-road pickup,
// a helicopter's cargo hook. The game makes that object in the frame the part goes on and counts on its model being in
// memory (a vehicle of its own is made with all of it loaded): without it the game stops with an access violation, 6
// times of 6 with the Cargobob's hook (2026-12-23). The game's own preload of a part brings the model in, in ~0.13 s.
constexpr const char* kHookParts[] = {"cmn_towhook_crane_01",  "cmn_towhook_xlarge_01", "cmn_towhook_large_01", "cmn_towhook_medium_01",
                                      "cmn_towhook_small_01",  "cmn_towhook_xsmall_01", "cmn_towrope_large_01", "cmn_towrope_small_01"};
constexpr double kHookWaitMs = 3000.0;
constexpr const char* kNoHookModel = "it hangs a hook under the vehicle, whose model did not load within 3 s, and the game stops when a hook is made without it: try again";

// Every hook's model in memory? Asks the game for the ones that are not: call again in a later frame.
bool hooksLoaded() {
    if (simMode() || !hasNative(gb::kNatPreloadItem) || !hasNative(b1794606036::nat::kHasModelLoaded)) return true;
    bool all = true;
    for (const char* part : kHookParts) {
        uint64_t key[1] = {modelKey(part)};
        bool in = false;
        if (callBool(b1794606036::nat::kHasModelLoaded, key, 1, &in) && in) continue;
        uint64_t item[1] = {joaat(part)};
        callVoid(gb::kNatPreloadItem, item, 1);
        all = false;
    }
    return all;
}
// Does this part bring a hook: is it one, or is one among the items that come along with it?
bool bringsHook(uint32_t item) {
    const std::vector<uint32_t> linked = readManagedHashes(gb::kNatLinkedItems, {uint64_t(item)});
    for (const char* part : kHookParts)
        if (const uint32_t h = joaat(part); h == item || contains(linked, h)) return true;
    return false;
}

// Every part on the car. source: "engine" (the component's own list: every part), "native" (_GET_MOD_ITEMS_ON_VEHICLE,
// which leaves parts out: Kerosene saw 4 of a police Lowline's parts) or "" (unreadable).
bool fittedParts(Ent v, std::vector<uint32_t>& out, const char** source) {
    out.clear();
    *source = "";
    if (simMode()) {
        const SimGarageV1* g = simGarage();
        if (!g) return false;
        uint32_t buf[1024];
        const int n = g->fitted(v.a, v.b, buf, 1024);
        if (n < 0) return false;
        out.assign(buf, buf + n);
        *source = "engine";
        return true;
    }
    if (resolveOk()) {
        const View w = viewOf(v);
        if (w.compEcs) {
            constexpr int kCap = 1024;
            std::vector<uint64_t> defs(kCap);
            std::vector<uint32_t> hashes(kCap);
            const int n = sehFitted(w.compEcs, defs.data(), hashes.data(), kCap);
            if (n >= 0) {
                out.assign(hashes.begin(), hashes.begin() + n);
                *source = "engine";
                return true;
            }
        }
    }
    if (hasNative(gb::kNatItemsOn)) {
        out = readManagedHashes(gb::kNatItemsOn, v);
        *source = "native";
        return true;
    }
    return false;
}

uint32_t kitOf(Ent v) {
    if (simMode()) {
        const SimGarageV1* g = simGarage();
        return g ? g->kit(v.a, v.b) : 0;
    }
    if (!resolveOk()) return 0;
    const View w = viewOf(v);
    const uint64_t c = w.compEcs ? w.compEcs : w.comp;
    uint32_t k = 0;
    return c && readMem(c + gb::kCompKitOff, &k, 4) ? k : 0;
}

uint32_t itemSlot(uint32_t item) {
    if (!item || !hasNative(gb::kNatItemSlot)) return 0;
    uint64_t c[1] = {item}, r[16] = {};
    if (rawCall(gb::kNatItemSlot, c, 1, r) != 0) return 0;
    const uint32_t s = uint32_t(r[0]);
    return s && s != item ? s : 0;
}

bool itemRgb(uint32_t item, uint8_t rgb[3]) {
    if (!item || !hasNative(gb::kNatPaintRgb)) return false;
    alignas(16) int32_t cell[12] = {};
    uint64_t c[4] = {item, reinterpret_cast<uint64_t>(&cell[0]), reinterpret_cast<uint64_t>(&cell[4]), reinterpret_cast<uint64_t>(&cell[8])};
    uint64_t r[16] = {};
    if (rawCall(gb::kNatPaintRgb, c, 4, r) != 0 || (r[0] & 0xFF) == 0) return false;
    auto clamp = [](int32_t x) { return uint8_t(x < 0 ? 0 : x > 255 ? 255 : x); };
    rgb[0] = clamp(cell[0]), rgb[1] = clamp(cell[4]), rgb[2] = clamp(cell[8]);
    return true;
}

std::string rgbHex(const uint8_t rgb[3]) {
    char b[8];
    snprintf(b, sizeof b, "#%02X%02X%02X", rgb[0], rgb[1], rgb[2]);
    return b;
}

// ---- the catalogue: every mod item, and the paints with their colours ------------------------------------------
struct Paint { uint32_t item, slot; uint8_t rgb[3]; };
struct Catalog {
    int state = 0;  // 0 not read, 1 read (paint colours being asked), 2 ready, -1 unreadable
    int tries = 0;
    uint32_t total = 0;
    std::vector<CatEntry> items;
    std::unordered_map<uint32_t, size_t> byHash;
    std::vector<uint32_t> cands;
    size_t at = 0;
    std::vector<Paint> paints;
    std::string why;
    double startedMs = 0, tookMs = 0;
};
Catalog g_cat;

// Takes the catalogue a step further within the budget. true: it is ready or unreadable.
bool catalogStep(double budgetMs) {
    Catalog& c = g_cat;
    if (c.state == 2 || c.state == -1) return true;
    const double t0 = nowMs();
    if (c.state == 0) {
        if (!c.startedMs) c.startedMs = t0;
        ++c.tries;
        if (simMode()) {
            const SimGarageV1* g = simGarage();
            std::vector<uint32_t> h(65536), s(65536);
            const int n = g ? g->catalog(h.data(), s.data(), int(h.size())) : -1;
            if (n < 0) { c.state = -1; c.why = "the simulator has no catalogue"; return true; }
            c.items.resize(size_t(n));
            for (int i = 0; i < n; ++i) c.items[size_t(i)] = {h[size_t(i)], s[size_t(i)], h[size_t(i)], 1u};
        } else {
            std::string why;
            if (!buildKnows(GamePart::car_parts, &why)) { c.state = -1; c.why = why; return true; }
            constexpr int kCap = 131072;
            c.items.resize(kCap);
            const int n = sehCatalog(gameBaseAddr(), c.items.data(), kCap, &c.total);
            if (n < 0) {
                c.items.clear();
                if (c.tries >= 3) { c.state = -1; c.why = "the game's mod item catalogue could not be read (3 tries; " + std::to_string(c.total) + " entries)"; }
                return c.state == -1;
            }
            c.items.resize(size_t(n));
            if (n >= kCap) c.why = "the catalogue held more than 131072 mod items: the rest were left out";
        }
        for (size_t i = 0; i < c.items.size(); ++i) {
            c.byHash.emplace(c.items[i].hash, i);
            if (c.items[i].paintCand) c.cands.push_back(c.items[i].hash);
        }
        c.state = 1;
        if (!hasNative(gb::kNatPaintRgb) || !hasNative(gb::kNatItemSlot)) {
            c.state = 2;
            c.why = "the paint colour natives are not in this game: no paints by colour";
            c.tookMs = nowMs() - c.startedMs;
            return true;
        }
    }
    // Paint colours (vehmods.cpp paints()): a colour from the RGB native, the slot from the game's slot native.
    while (c.at < c.cands.size()) {
        const uint32_t h = c.cands[c.at++];
        uint8_t rgb[3];
        if (itemRgb(h, rgb)) {
            uint32_t s = itemSlot(h);
            if (!s) { const auto it = c.byHash.find(h); s = it == c.byHash.end() ? 0 : c.items[it->second].slot; }
            c.paints.push_back({h, s, {rgb[0], rgb[1], rgb[2]}});
        }
        if ((c.at & 63) == 0 && nowMs() - t0 > budgetMs) return false;
    }
    c.state = 2;
    c.tookMs = nowMs() - c.startedMs;
    return true;
}

uint64_t defOf(uint32_t item) {
    if (g_cat.state == 0) catalogStep(0.0);  // the walk itself is one pass; the colours can wait
    const auto it = g_cat.byHash.find(item);
    return it == g_cat.byHash.end() ? 0 : g_cat.items[it->second].def;
}

// The game's add (no kit check). why says what stopped it.
bool gameAdd(Ent v, uint32_t item, std::string* why) {
    if (simMode()) {
        const SimGarageV1* g = simGarage();
        if (!g) { *why = "the simulator has no add routine"; return false; }
        if (!g->add_part(v.a, v.b, item)) { *why = "the simulator's add refused it"; return false; }
        return true;
    }
    if (!addOk()) { *why = "the game's add routine is not where build 1794606036 has it (or faulted before): not called"; return false; }
    const uint64_t def = defOf(item);
    if (!def) { *why = "the item is not in the game's mod item catalogue"; return false; }
    const View w = viewOf(v);
    if (!w.compEcs) { *why = "this vehicle has no mod component"; return false; }
    if (sehAdd(gameBaseAddr() + gb::kAddPart.rva, w.compEcs, def) < 0) {
        g_rAdd.state = -1;
        *why = "the game's add routine faulted: switched off for this session";
        return false;
    }
    return true;
}

void nativeFit(Ent v, uint32_t item) { uint64_t c[4] = {v.a, v.b, item, 0}; callVoid(gb::kNatFit, c, 4); }
void nativeRemove(Ent v, uint32_t item) { uint64_t c[3] = {v.a, v.b, item}; callVoid(gb::kNatRemove, c, 3); }

// ---- request helpers ---------------------------------------------------------------------------------------------
uint32_t parseU32(const Json& v) {
    if (v.isNum()) return uint32_t(int64_t(v.n));
    if (v.isStr()) {
        if (v.s.size() > 2 && v.s[0] == '0' && (v.s[1] == 'x' || v.s[1] == 'X')) {
            uint64_t x = 0;
            if (parseCell(v.s, x)) return uint32_t(x);
        }
        return joaat(v.s.c_str());
    }
    return 0;
}
Json hexOrUnknown(int64_t x) { return x < 0 ? Json("unknown") : Json(hex32(uint32_t(x))); }

bool garageAvailable(std::string* why) {
    if (const SimAdapterV1* sim = simAdapter()) {
        const bool ok = sim->metaped_supported && sim->metaped_supported(gameBuild()) != 0 && simGarage() != nullptr;
        if (!ok && why) *why = simGarage() ? "vehicle customisation is disabled for build " + std::to_string(gameBuild())
                                           : "the simulator was built without tools/sim/ext/w10.inc";
        return ok;
    }
    if (!checkBuild1794606036(why)) return false;
    if (!hasNative(gb::kNatSlotItem) || !hasNative(gb::kNatFit) || !hasNative(gb::kNatRemove) || !hasNative(gb::kNatItemSlot)) {
        if (why) *why = "the mod item natives (fit, remove, slot read, item slot) are not in this game";
        return false;
    }
    return true;
}

// What the game's routines can do here, for an answer's "engine" field.
Json engineJson() {
    if (simMode()) return Json::object().set("routines", "simulator stand-in (tools/sim/ext/w10.inc)");
    std::string why;
    const bool build = checkBuild1794606036(&why);
    Json o = Json::object().set("build", build);
    if (!build) return o.set("why", why);
    return o.set("resolve", resolveOk()).set("slotReader", partGetOk()).set("lists", listsOk()).set("add", addOk());
}

bool vehicleFrom(const Json& req, Ent& v, std::string& err, Json& bad) {
    if (!parseReqEnt(req, "vehicle", v, err)) return false;
    if (!entityExists(v)) { bad = envelope("failed", kProv, ledgerIdOf(v), {}, {}, {}, "the vehicle does not exist (any more)"); return false; }
    std::string why;
    if (!garageAvailable(&why)) { bad = envelope("unsupported", kProv, ledgerIdOf(v), {}, {}, {}, why); return false; }
    return true;
}

Json asyncAnswer(const Json& req, AsyncOp aop, const std::string& target) {
    const std::string id = operationStart(std::move(aop));
    if (req.boolean("async", false)) return envelope("dispatched", kProv, target, Json::object().set("operationId", id));
    return Json::object().set("_asyncOpId", id);
}

// ---- garage.inspect ------------------------------------------------------------------------------------------------
// A panel from another car: a fender, bonnet or boot lid that keeps its colour whatever the car is painted. The part's
// definition says what kind of part it is, and these are of two kinds.
bool keepsOwnColour(uint32_t item) {
    constexpr uint32_t kKindOff = 0x58;
    uint32_t kind = 0;
    const uint64_t def = simMode() ? 0 : defOf(item);
    return def && readMem(def + kKindOff, &kind, 4) && (kind == 5 || kind == 7);
}

Json opInspect(const Json& req, int, uint64_t, std::string& err) {
    Ent v{};
    Json bad;
    if (!vehicleFrom(req, v, err, bad)) return bad;
    const bool withParts = req.boolean("parts", true);
    const int partsLimit = int((std::max)(0.0, (std::min)(4096.0, req.num("partsLimit", 300))));
    std::vector<std::string> warnings;

    std::vector<uint32_t> slots, fitted;
    const bool listed = slotList(v, slots);
    const char* fittedSrc = "";
    const bool haveFitted = fittedParts(v, fitted, &fittedSrc);
    std::set<uint32_t> slotSet(slots.begin(), slots.end());
    // Parts fitted in a slot the game does not list for this car (a part the game's add put on) are slots too.
    std::vector<uint32_t> extra;
    for (uint32_t h : fitted)
        if (const uint32_t s = itemSlot(h); s && !slotSet.count(s)) { slotSet.insert(s); extra.push_back(s); }
    if (!listed) warnings.push_back(simMode() ? "the simulator lists no slots for this vehicle"
                                              : "the game's slot list cannot be read on this build: slots are those of the fitted parts only");

    Json slotArr = Json::array();
    const char* via = "";
    int unknown = 0;
    auto addSlot = [&](uint32_t s, bool fromList) {
        const int64_t cur = readSlot(v, s, &via);
        if (cur < 0) ++unknown;
        Json o = Json::object().set("slot", hex32(s)).set("item", hexOrUnknown(cur));
        uint8_t rgb[3];
        if (cur > 0 && itemRgb(uint32_t(cur), rgb)) o.set("rgb", rgbHex(rgb));
        if (cur > 0 && keepsOwnColour(uint32_t(cur))) o.set("ownColour", true);
        if (!fromList) o.set("listed", false);
        if (withParts && fromList) {
            std::vector<uint32_t> ps;
            if (slotParts(v, s, ps)) {
                Json arr = Json::array(), colours = Json::object();
                for (size_t i = 0; i < ps.size() && int(i) < partsLimit; ++i) {
                    arr.push(hex32(ps[i]));
                    uint8_t c[3];
                    if (itemRgb(ps[i], c)) colours.set(hex32(ps[i]).c_str(), rgbHex(c));
                }
                o.set("parts", std::move(arr)).set("partsTotal", int(ps.size()));
                if (!colours.o.empty()) o.set("partsRgb", std::move(colours));
            }
        }
        slotArr.push(std::move(o));
    };
    for (uint32_t s : slots) addSlot(s, true);
    for (uint32_t s : extra) addSlot(s, false);
    if (unknown) warnings.push_back(std::to_string(unknown) + " slot(s) could not be read (\"unknown\")");

    Json fittedArr = Json::array();
    for (uint32_t h : fitted) fittedArr.push(hex32(h));
    if (haveFitted && std::strcmp(fittedSrc, "native") == 0)
        warnings.push_back("fitted parts read with _GET_MOD_ITEMS_ON_VEHICLE, which leaves parts out");
    Json presets = Json::array();
    for (uint32_t h : readManagedHashes(gb::kNatPossiblePresets, v)) presets.push(hex32(h));
    const uint32_t kit = kitOf(v);

    // The old vehicle.parts shape (slot and item per fitted slot) stays for callers of that operation.
    Json parts = Json::array();
    for (const Json& s : slotArr.a)
        if (const Json* it = s.get("item"); it && it->isStr() && it->s != "unknown" && it->s != hex32(0))
            parts.push(Json::object().set("slot", *s.get("slot")).set("item", *it));

    if (!listed && !haveFitted && slotArr.a.empty())
        return envelope("unsupported", kProv, ledgerIdOf(v), Json::object().set("engine", engineJson()), {}, warnings,
                        "neither the slot list nor the fitted parts of this vehicle can be read on this build");
    Json value = Json::object()
                     .set("kit", kit ? Json(hex32(kit)) : Json())
                     .set("slots", std::move(slotArr))
                     .set("fitted", std::move(fittedArr))
                     .set("presets", std::move(presets))
                     .set("parts", std::move(parts))
                     .set("engine", engineJson());
    Json ver = Json::object().set("slotList", listed ? "engine" : "none").set("slotRead", via).set("fitted", fittedSrc);
    return envelope(unknown || !listed ? "partial" : "verified", kProv, ledgerIdOf(v), std::move(value), std::move(ver), warnings);
}

// ---- garage.catalog ------------------------------------------------------------------------------------------------
bool parseRgb(const Json* j, int rgb[3]) {
    if (!j) return false;
    if (j->isArr() && j->a.size() >= 3) {
        for (int i = 0; i < 3; ++i) { if (!j->a[size_t(i)].isNum()) return false; rgb[i] = int(j->a[size_t(i)].n); }
        return true;
    }
    if (j->isObj()) { rgb[0] = int(j->num("r", -1)), rgb[1] = int(j->num("g", -1)), rgb[2] = int(j->num("b", -1)); return rgb[0] >= 0 && rgb[1] >= 0 && rgb[2] >= 0; }
    if (j->isStr()) {
        std::string s = j->s;
        if (!s.empty() && s[0] == '#') s = s.substr(1);
        if (s.size() != 6) return false;
        const unsigned long x = strtoul(s.c_str(), nullptr, 16);
        rgb[0] = int((x >> 16) & 0xFF), rgb[1] = int((x >> 8) & 0xFF), rgb[2] = int(x & 0xFF);
        return true;
    }
    return false;
}

Json catalogAnswer(const Json& req) {
    const Catalog& c = g_cat;
    if (c.state == -1) return envelope("unsupported", kProv, "", Json(), {}, {}, c.why);
    std::vector<std::string> warnings;
    if (!c.why.empty()) warnings.push_back(c.why);
    std::set<uint32_t> want;
    if (const Json* sl = req.get("slots"); sl && sl->isArr())
        for (const Json& s : sl->a) if (const uint32_t h = parseU32(s)) want.insert(h);
    std::map<uint32_t, int> perSlot;
    for (const Paint& p : c.paints) ++perSlot[p.slot];
    Json per = Json::object();
    for (const auto& kv : perSlot) per.set(hex32(kv.first).c_str(), kv.second);
    Json value = Json::object().set("items", int(c.items.size())).set("paints", int(c.paints.size())).set("paintsPerSlot", std::move(per));
    int rgb[3];
    if (parseRgb(req.get("near"), rgb)) {
        const int limit = int((std::max)(1.0, (std::min)(50.0, req.num("limit", 5))));
        std::vector<std::pair<double, const Paint*>> d;
        for (const Paint& p : c.paints) {
            if (!want.empty() && !want.count(p.slot)) continue;
            const double dr = double(p.rgb[0]) - rgb[0], dg = double(p.rgb[1]) - rgb[1], db = double(p.rgb[2]) - rgb[2];
            d.push_back({std::sqrt(dr * dr + dg * dg + db * db), &p});
        }
        const size_t k = (std::min)(d.size(), size_t(limit));
        std::partial_sort(d.begin(), d.begin() + long(k), d.end(), [](const auto& x, const auto& y) { return x.first < y.first; });
        Json arr = Json::array();
        for (size_t i = 0; i < k; ++i)
            arr.push(Json::object().set("item", hex32(d[i].second->item)).set("slot", hex32(d[i].second->slot))
                         .set("rgb", rgbHex(d[i].second->rgb)).set("distance", std::round(d[i].first * 10) / 10));
        value.set("nearest", std::move(arr));
    }
    if (const Json* io = req.get("itemsOf")) {
        const uint32_t slot = parseU32(*io);
        const int limit = int((std::max)(1.0, (std::min)(20000.0, req.num("limit", 2000))));
        Json arr = Json::array();
        int total = 0;
        for (const CatEntry& e : c.items) {
            if (e.slot != slot && itemSlot(e.hash) != slot) continue;
            if (++total <= limit) arr.push(hex32(e.hash));
        }
        value.set("itemsOf", hex32(slot)).set("list", std::move(arr)).set("listTotal", total);
        if (total > limit) warnings.push_back("itemsOf: " + std::to_string(total) + " items, the first " + std::to_string(limit) + " listed");
    }
    if (const Json* pl = req.get("paintsOf")) {
        const uint32_t slot = parseU32(*pl);
        Json arr = Json::array();
        for (const Paint& p : c.paints)
            if (p.slot == slot) arr.push(Json::object().set("item", hex32(p.item)).set("rgb", rgbHex(p.rgb)));
        value.set("paintsOf", hex32(slot)).set("list", std::move(arr));
    }
    // Batches, so a caller asks once for what it would otherwise ask slot by slot: every paint of each slot as
    // "item:#RRGGBB" strings, and every catalogue item of each slot.
    if (const Json* pi = req.get("paintsIn"); pi && pi->isArr()) {
        Json per2 = Json::object();
        for (const Json& sj : pi->a) {
            const uint32_t slot = parseU32(sj);
            Json arr = Json::array();
            for (const Paint& p : c.paints)
                if (p.slot == slot) arr.push(hex32(p.item) + ":" + rgbHex(p.rgb));
            per2.set(hex32(slot).c_str(), std::move(arr));
        }
        value.set("paintsIn", std::move(per2));
    }
    if (const Json* ii = req.get("itemsIn"); ii && ii->isArr()) {
        std::map<uint32_t, Json> lists;
        for (const Json& sj : ii->a) if (const uint32_t slot = parseU32(sj)) lists.emplace(slot, Json::array());
        for (const CatEntry& e : c.items) {
            auto it = lists.find(e.slot);
            if (it == lists.end()) it = lists.find(itemSlot(e.hash));
            if (it != lists.end()) it->second.push(hex32(e.hash));
        }
        Json per2 = Json::object();
        for (auto& kv : lists) per2.set(hex32(kv.first).c_str(), std::move(kv.second));
        value.set("itemsIn", std::move(per2));
    }
    return envelope("verified", kProv, "", std::move(value), Json::object().set("source", simMode() ? "simulator catalogue" : "game catalogue walk + _GET_PURCHASABLE_PAINT_RGB").set("builtMs", std::round(c.tookMs)), warnings);
}

Json opCatalog(const Json& req, int connId, uint64_t connGen, std::string&) {
    std::string why;
    if (!garageAvailable(&why)) return envelope("unsupported", kProv, "", {}, {}, {}, why);
    if (catalogStep(4.0)) return catalogAnswer(req);
    AsyncOp aop;
    aop.op = "garage.catalog";
    aop.provider = kProv;
    aop.connId = connId;
    aop.connGen = connGen;
    auto q = std::make_shared<Json>(req);
    aop.step = [q](AsyncOp& self, double) {
        if (!catalogStep(6.0)) return false;
        return finishOperation(self, catalogAnswer(*q));
    };
    return asyncAnswer(req, std::move(aop), "");
}

// ---- fitting: garage.fit, garage.restore -----------------------------------------------------------------------
struct FitItem {
    uint32_t slot = 0, item = 0, removeItem = 0;  // item 0: empty the slot (of removeItem, when given)
    bool any = true;                              // the game's add when the native does not take it
    bool loose = false;                           // a part outside the slots: straight to the game's add
    int64_t before = -1, after = -1;
    bool done = false, took = false, added = false, unknown = false;
    std::vector<uint32_t> fittedBefore;                    // the fitted parts when the game's add was asked
    std::vector<std::pair<uint32_t, uint32_t>> landed;     // what the add put on, in which slot (slot, item)
    std::string method, note;
};
struct FitJob {
    Ent v;
    std::string target, what;
    std::vector<FitItem> fits;
    std::vector<uint32_t> removeLoose;   // restore: parts the snapshot did not have, taken off by item
    std::shared_ptr<Json> snapshot;      // restore: what to put back
    int phase = 0;
    double at = 0, t0 = 0;
    bool noHooks = false;                // the hooks' models did not come: a part that brings one is left off
    double actedAt = 0;
    int steady = 0;                      // frames in a row that everything asked for has read right
    std::vector<std::string> warnings;
};

// Fits that were answered as done and are watched a while longer.
struct LateFit { Ent v; uint32_t slot, item; double until; };
std::vector<LateFit> g_lateFits;
// Whoever changes the car again makes what was fitted before no longer the thing to watch for.
void forgetLate(Ent v) { g_lateFits.erase(std::remove_if(g_lateFits.begin(), g_lateFits.end(), [&](const LateFit& l) { return l.v == v; }), g_lateFits.end()); }
void lateTick(double) {
    if (g_lateFits.empty()) return;
    const double now = nowMs();
    for (size_t i = 0; i < g_lateFits.size();) {
        const LateFit l = g_lateFits[i];
        const int64_t got = now < l.until && entityExists(l.v) ? readSlot(l.v, l.slot) : -1;
        if (got >= 0 && got == int64_t(l.item)) { ++i; continue; }
        if (got >= 0) lateNotice("a vehicle (" + ledgerIdOf(l.v) + ") did not keep what was fitted: slot " + hex32(l.slot) + " held " + hex32(l.item) + " and now reads " + hex32(uint32_t(got)) + ". The game or another script changed it; fit it again");
        g_lateFits.erase(g_lateFits.begin() + ptrdiff_t(i));
    }
}

void actFit(FitJob& j, FitItem& f) {
    const char* via = "";
    if (j.noHooks && f.item && bringsHook(f.item)) { f.done = true; f.note = kNoHookModel; return; }
    // The game puts an item in its own slot whatever slot was asked: that slot is the one read back.
    if (const uint32_t own = itemSlot(f.item ? f.item : f.removeItem); own && own != f.slot) {
        if (f.slot) f.note = "this item goes in slot " + hex32(own) + ", not " + hex32(f.slot) + ": read there";
        f.slot = own;
    }
    if (!f.slot) { f.done = true; f.note = "the game knows no slot for this item (_0xAC7E989CA0303B7A answered none): not a mod item"; return; }
    const int64_t cur = readSlot(j.v, f.slot, &via);
    f.before = cur;
    if (f.loose) {
        std::string why;
        if (gameAdd(j.v, f.item, &why)) { f.added = true; f.method = "game-add"; }
        else { f.done = true; f.note = why; }
        return;
    }
    if (f.item && cur == int64_t(f.item)) { f.done = f.took = true; f.method = "already"; f.after = cur; return; }
    if (!f.item) {
        // A slot reading 0 may still hold the part (slots the car does not list read 0 whatever is fitted, as window
        // tints do): then the remove goes ahead and the fitted-part list says whether it went.
        if (f.removeItem && cur > 0 && cur != int64_t(f.removeItem)) {
            f.done = f.took = true; f.method = "not-fitted"; f.after = cur;
            f.note = "that part was not in its slot";
            return;
        }
        const uint32_t off = cur > 0 ? uint32_t(cur) : f.removeItem;
        if (!off) { f.done = f.took = true; f.method = "already-empty"; f.after = cur; return; }
        nativeRemove(j.v, off);
        if (!f.removeItem) f.removeItem = off;
        f.method = "remove-native";
        return;
    }
    if (cur > 0) nativeRemove(j.v, uint32_t(cur));
    nativeFit(j.v, f.item);
    f.method = "fit-native";
}

void verifyFit(FitJob& j, FitItem& f, const std::vector<uint32_t>& fitted, bool haveFitted) {
    const int64_t got = readSlot(j.v, f.slot);
    f.after = got;
    if (got >= 0) {
        f.unknown = false;
        f.took = f.item ? got == int64_t(f.item) : (got == 0 || (f.removeItem && got != int64_t(f.removeItem)));
        // Slots the car's kit does not list read 0 even when the game's add put a part there
        // (seen live with window tints): the fitted-part list is the better witness then.
        if (haveFitted && f.item && !f.took && contains(fitted, f.item)) {
            f.took = true;
            f.note = "slot not listed for this car (reads " + hex32(uint32_t(got)) + "): found in the fitted-part list";
        } else if (haveFitted && f.item && !f.took && !f.fittedBefore.empty()) {
            // Some items are put on as other parts: a window_tints tint lands as three numbered tints in the car's
            // Window Tint 1/2/3 slots. Parts that appeared since the add, each read back in its own slot, say it took.
            // A landed part can sit in a slot other than its catalogue slot ("Factory Window Tint 21" in Window
            // Tint 2), so the slot it is read back in is searched among the car's slots when its own does not hold it.
            f.landed.clear();
            std::vector<uint32_t> carSlots;
            bool listedSlots = false;
            for (uint32_t h : fitted) {
                if (contains(f.fittedBefore, h)) continue;
                uint32_t at = 0;
                if (const uint32_t s = itemSlot(h); s && readSlot(j.v, s) == int64_t(h)) at = s;
                if (!at) {
                    if (!listedSlots) { listedSlots = true; slotList(j.v, carSlots); }
                    for (uint32_t s : carSlots) if (readSlot(j.v, s) == int64_t(h)) { at = s; break; }
                }
                if (at) f.landed.push_back({at, h});
            }
            if (!f.landed.empty()) {
                f.took = true;
                f.note = std::string(f.added ? "the game's add" : "the fit native") + " put it on as " + std::to_string(f.landed.size()) + " part(s) in other slots (landed), each read back there; its own slot reads " + hex32(uint32_t(got));
            }
        } else if (haveFitted && !f.item && f.took && f.removeItem && contains(fitted, f.removeItem)) {
            f.took = false;
            f.note = "slot reads empty but the part is still in the fitted-part list";
        }
        return;
    }
    // The slot cannot be read: the fitted-part list says it instead, when it can be read.
    if (haveFitted) {
        f.unknown = false;
        f.took = f.item ? contains(fitted, f.item) : !contains(fitted, f.removeItem);
        f.note = "slot unreadable: checked against the fitted-part list";
    } else {
        f.unknown = true;
        f.took = false;
    }
}

Json fitJson(const FitItem& f) {
    Json o = Json::object().set("slot", f.slot ? Json(hex32(f.slot)) : Json()).set("item", f.item ? Json(hex32(f.item)) : Json());
    if (f.removeItem) o.set("removed", hex32(f.removeItem));
    o.set("before", hexOrUnknown(f.before)).set("after", hexOrUnknown(f.after)).set("took", f.took);
    if (f.unknown) o.set("took", "unknown");
    if (!f.method.empty()) o.set("method", f.method);
    if (!f.note.empty()) o.set("note", f.note);
    if (!f.landed.empty()) {
        Json l = Json::array();
        for (const auto& x : f.landed) l.push(Json::object().set("slot", hex32(x.first)).set("item", hex32(x.second)));
        o.set("landed", std::move(l));
    }
    return o;
}

// Restore: what the snapshot asks for, against what is on the car now (vehsaved.cpp restore()).
void planRestore(FitJob& j) {
    const Json& s = *j.snapshot;
    std::map<uint32_t, uint32_t> want;
    if (const Json* sl = s.get("slots"); sl && sl->isObj())
        for (const auto& kv : sl->o) {
            uint64_t sh = 0;
            if (!parseCell(kv.first, sh)) continue;
            want[uint32_t(sh)] = parseU32(kv.second);
        }
    std::vector<uint32_t> parts;
    if (const Json* pl = s.get("parts"); pl && pl->isArr())
        for (const Json& p : pl->a) if (const uint32_t h = parseU32(p)) parts.push_back(h);
    for (const auto& kv : want) {
        const int64_t cur = readSlot(j.v, kv.first);
        if (cur == int64_t(kv.second)) continue;
        FitItem f;
        f.slot = kv.first;
        f.item = kv.second;
        j.fits.push_back(f);
    }
    std::vector<uint32_t> now;
    const char* src = "";
    if (fittedParts(j.v, now, &src) && std::strcmp(src, "engine") == 0) {
        // Parts on the car now that the snapshot did not have, outside the slots it covers: off.
        for (uint32_t h : now) {
            if (contains(parts, h)) continue;
            const uint32_t sl = itemSlot(h);
            if (sl && want.count(sl)) continue;
            j.removeLoose.push_back(h);
        }
        // Parts the snapshot had outside its slots, not on the car now: the game's add (vehsaved.cpp step 3).
        for (uint32_t h : parts) {
            if (contains(now, h)) continue;
            const uint32_t sl = itemSlot(h);
            if (sl && want.count(sl)) continue;
            FitItem f;
            f.slot = sl;
            f.item = h;
            f.loose = true;
            j.fits.push_back(f);
        }
    } else {
        j.warnings.push_back("the fitted-part list cannot be read: parts outside the snapshot's slots were neither added nor removed");
    }
}

bool fitStep(const std::shared_ptr<FitJob>& jp, AsyncOp& self) {
    FitJob& j = *jp;
    const double now = nowMs();
    if (!entityExists(j.v)) return finishOperation(self, envelope("failed", kProv, j.target, {}, {}, j.warnings, "the vehicle is gone"));
    if (j.phase == 0) {
        if (!j.t0) j.t0 = now;
        j.noHooks = !hooksLoaded();
        if (j.noHooks && now - j.t0 < kHookWaitMs) return false;
        if (j.snapshot) planRestore(j);
        {
            // What is on the car before anything is asked: a part that lands in other slots shows against this.
            std::vector<uint32_t> before;
            const char* src0 = "";
            if (fittedParts(j.v, before, &src0) && std::strcmp(src0, "engine") == 0)
                for (FitItem& f : j.fits) if (f.item) f.fittedBefore = before;
        }
        forgetLate(j.v);
        for (FitItem& f : j.fits) actFit(j, f);
        j.actedAt = now;
        for (uint32_t h : j.removeLoose) nativeRemove(j.v, h);
        j.at = now + kSettleMs;
        j.phase = 1;
        return false;
    }
    std::vector<uint32_t> fitted;
    const char* src = "";
    const bool haveFitted = fittedParts(j.v, fitted, &src) && std::strcmp(src, "engine") == 0;
    if (now < j.at) {
        // Sooner than that only when all of it reads right, and goes on doing so.
        bool all = haveFitted || j.removeLoose.empty();
        for (const FitItem& asked : j.fits) {
            if (asked.done || !all) continue;
            FitItem f = asked;
            verifyFit(j, f, fitted, haveFitted);
            all = f.took;
        }
        for (uint32_t h : j.removeLoose) all = all && !contains(fitted, h);
        j.steady = all ? j.steady + 1 : 0;
        if (j.steady < kSettleFrames) return false;
    }
    bool retry = false;
    for (FitItem& f : j.fits) {
        if (f.done) continue;
        verifyFit(j, f, fitted, haveFitted);
        // The native did not take it: the game's add, once (vehshop.cpp tick()).
        if (j.phase == 1 && !f.took && !f.unknown && f.item && f.any && !f.added) {
            std::string why;
            if (gameAdd(j.v, f.item, &why)) { f.added = true; f.method = "game-add"; f.note = "the fit native did not take it; the game's add (no kit check) did the second try"; retry = true; }
            else f.note = "the fit native did not take it; " + why;
        }
    }
    if (retry) {
        j.at = now + kSettleMs;
        j.steady = 0;
        j.phase = 2;
        return false;
    }
    // The answer.
    int took = 0, missed = 0, unknown = 0;
    Json arr = Json::array();
    for (FitItem& f : j.fits) {
        if (f.took) ++took;
        else if (f.unknown) ++unknown;
        else ++missed;
        arr.push(fitJson(f));
    }
    Json removedLoose = Json::array();
    int looseOff = 0;
    for (uint32_t h : j.removeLoose) {
        const bool gone = haveFitted && !contains(fitted, h);
        looseOff += gone ? 1 : 0;
        removedLoose.push(Json::object().set("item", hex32(h)).set("off", haveFitted ? Json(gone) : Json("unknown")));
        if (!gone) ++missed;
    }
    Json value = Json::object().set("fits", std::move(arr)).set("took", took).set("missed", missed).set("unknown", unknown);
    if (!j.removeLoose.empty()) value.set("removedLoose", std::move(removedLoose));
    if (j.snapshot) { const Json* e = j.snapshot->get("exact"); value.set("exact", e ? *e : Json()); }  // vehicle.restore() paints it
    Json fittedNow = Json::array();
    if (haveFitted) { for (uint32_t h : fitted) fittedNow.push(hex32(h)); value.set("fittedAfter", std::move(fittedNow)); }
    const int total = int(j.fits.size() + j.removeLoose.size());
    std::string state = "verified", reason;
    if (total == 0) state = "verified", reason = j.snapshot ? "the vehicle already matched the snapshot" : "";
    else if (missed == 0 && unknown == 0) state = "verified";
    else if (took == 0 && missed == 0) state = "dispatched", reason = "sent; the slots cannot be read back on this build";
    else if (took == 0 && looseOff == 0) state = "refused", reason = "the game did not take it (" + j.what + "): see value.fits[].note";
    else state = "partial", reason = std::to_string(missed) + " of " + std::to_string(total) + " did not take" + (unknown ? ", " + std::to_string(unknown) + " unknown" : "");
    if (!simMode()) for (const FitItem& f : j.fits) if (f.took && f.slot && f.after == int64_t(f.item)) g_lateFits.push_back({j.v, f.slot, f.item, now + kLateMs});
    Json ver = Json::object().set("readAfterMs", std::floor(now - j.actedAt)).set("steadyFrames", j.steady).set("watchedOnMs", kLateMs).set("slotRead", partGetOk() || simMode() ? "engine" : "native").set("fittedList", haveFitted);
    return finishOperation(self, envelope(state, kProv, j.target, std::move(value), std::move(ver), j.warnings, reason));
}

Json startFitJob(const Json& req, int connId, uint64_t connGen, std::shared_ptr<FitJob> jp, const char* op) {
    AsyncOp aop;
    aop.op = op;
    aop.provider = kProv;
    aop.target = jp->target;
    aop.connId = connId;
    aop.connGen = connGen;
    aop.step = [jp](AsyncOp& self, double) { return fitStep(jp, self); };
    return asyncAnswer(req, std::move(aop), jp->target);
}

bool parseFit(const Json& j, FitItem& f, std::string& err) {
    if (j.isObj()) {
        if (const Json* i = j.get("item")) f.item = parseU32(*i);
        if (const Json* s = j.get("slot")) f.slot = parseU32(*s);
        if (j.boolean("remove", false)) { f.removeItem = f.item; f.item = 0; }
        f.any = j.boolean("any", true);
    } else {
        f.item = parseU32(j);
    }
    if (!f.item && !f.removeItem && !f.slot) { err = "a fit needs an item (hash or \"0x...\"), or a slot to empty"; return false; }
    return true;
}

Json opFit(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent v{};
    Json bad;
    if (!vehicleFrom(req, v, err, bad)) return bad;
    auto jp = std::make_shared<FitJob>();
    jp->v = v;
    jp->target = ledgerIdOf(v);
    jp->what = "fit";
    const bool any = req.boolean("any", true);
    if (const Json* fl = req.get("fits"); fl && fl->isArr()) {
        for (const Json& x : fl->a) {
            FitItem f;
            if (!parseFit(x, f, err)) return {};
            if (x.isObj() && !x.has("any")) f.any = any;
            jp->fits.push_back(f);
            if (int(jp->fits.size()) > kMaxFits) { err = "garage.fit: at most 256 fits at once"; return {}; }
        }
    } else {
        FitItem f;
        if (!parseFit(req, f, err)) return {};
        f.any = any;
        jp->fits.push_back(f);
    }
    if (req.boolean("remove", false) && jp->fits.size() == 1 && jp->fits[0].item) {
        jp->fits[0].removeItem = jp->fits[0].item;
        jp->fits[0].item = 0;
        jp->what = "remove";
    }
    return startFitJob(req, connId, connGen, jp, "garage.fit");
}

// ---- garage.snapshot / garage.restore --------------------------------------------------------------------------
std::map<Ent, Json> g_snapshots;

Json takeSnapshot(Ent v, std::vector<std::string>& warnings, std::string* why) {
    std::vector<uint32_t> slots, fitted;
    const bool listed = slotList(v, slots);
    const char* src = "";
    const bool haveFitted = fittedParts(v, fitted, &src);
    std::set<uint32_t> slotSet(slots.begin(), slots.end());
    for (uint32_t h : fitted) if (const uint32_t s = itemSlot(h)) slotSet.insert(s);
    Json slotObj = Json::object();
    Json unread = Json::array();
    for (uint32_t s : slotSet) {
        const int64_t cur = readSlot(v, s);
        if (cur < 0) { unread.push(hex32(s)); continue; }
        slotObj.set(hex32(s).c_str(), hex32(uint32_t(cur)));
    }
    if (!listed) warnings.push_back("the game's slot list cannot be read: the snapshot holds the slots of the fitted parts only");
    if (!unread.a.empty()) warnings.push_back(std::to_string(unread.a.size()) + " slot(s) could not be read and are not in the snapshot");
    if (haveFitted && std::strcmp(src, "native") == 0) warnings.push_back("fitted parts from _GET_MOD_ITEMS_ON_VEHICLE, which leaves parts out");
    if (slotObj.o.empty() && fitted.empty()) {
        *why = "nothing about this vehicle's parts can be read on this build";
        return {};
    }
    Json parts = Json::array();
    for (uint32_t h : fitted) parts.push(hex32(h));
    const uint32_t kit = kitOf(v);
    int own[3];
    // A colour of its own is in no slot: the slot holds the catalogue paint under it.
    Json exact = ownPaintOf(v, own) ? Json::array().push(own[0]).push(own[1]).push(own[2]) : Json();
    return Json::object()
        .set("vehicle", ledgerIdOf(v))
        .set("exact", std::move(exact))
        .set("kit", kit ? Json(hex32(kit)) : Json())
        .set("slots", std::move(slotObj))
        .set("parts", std::move(parts))
        .set("partsSource", src)
        .set("unread", std::move(unread))
        .set("takenMs", std::round(nowMs()));
}

Json opSnapshot(const Json& req, int, uint64_t, std::string& err) {
    Ent v{};
    Json bad;
    if (!vehicleFrom(req, v, err, bad)) return bad;
    std::vector<std::string> warnings;
    std::string why;
    Json snap = takeSnapshot(v, warnings, &why);
    if (snap.isNull()) return envelope("unsupported", kProv, ledgerIdOf(v), {}, {}, warnings, why);
    g_snapshots[v] = snap;
    const int nSlots = int(snap.get("slots")->o.size()), nParts = int(snap.get("parts")->a.size());
    Json value = Json::object().set("snapshot", snap).set("slots", nSlots).set("parts", nParts);
    return envelope(warnings.empty() ? "verified" : "partial", kProv, ledgerIdOf(v), std::move(value),
                    Json::object().set("read", "every slot read now; fitted parts from the vehicle's own list"), warnings);
}

Json opRestore(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent v{};
    Json bad;
    if (!vehicleFrom(req, v, err, bad)) return bad;
    auto jp = std::make_shared<FitJob>();
    jp->v = v;
    jp->target = ledgerIdOf(v);
    jp->what = "restore";
    if (const Json* s = req.get("snapshot"); s && !(s->isObj() && s->has("slots"))) {
        err = "garage.restore: snapshot is the object garage.snapshot gave (it has slots), not " + s->dump().substr(0, 80) + "; leave it out for the last one taken here";
        return {};
    } else if (s) {
        jp->snapshot = std::make_shared<Json>(*s);
    } else {
        const auto it = g_snapshots.find(v);
        if (it == g_snapshots.end())
            return envelope("failed", kProv, ledgerIdOf(v), {}, {}, {}, "no snapshot of this vehicle: take one with garage.snapshot (vehicle.snapshot()) first, or pass it as \"snapshot\"");
        jp->snapshot = std::make_shared<Json>(it->second);
    }
    return startFitJob(req, connId, connGen, jp, "garage.restore");
}

// ---- garage.applyPreset ----------------------------------------------------------------------------------------
// Presets that leave the car without its body, and the parts of each that have to stay (vehpresets.cpp kKeep, tested
// in game 2026-12-07: Stockade police 526BC3A0 and harpoons 6459677B, Tempesta police 691E2C3B).
struct Keep { uint32_t preset; uint32_t items[11]; };
constexpr Keep kKeep[] = {
    {0x526BC3A0u, {0xD4F4F125u, 0x88201601u, 0xF4E59FE4u, 0x44FD5428u, 0x41158B4Cu, 0x720D918Du, 0xF53E76ADu, 0xBE101AADu,
                   0xE2FFD230u, 0x004DED54u, 0x7633AF9Du}},
    {0x6459677Bu, {0xD4F4F125u, 0x88201601u, 0xF4E59FE4u, 0x44FD5428u, 0x41158B4Cu, 0x720D918Du, 0xF53E76ADu, 0xBE101AADu,
                   0xE2FFD230u, 0x004DED54u, 0x7633AF9Du}},
    {0x691E2C3Bu, {0x5CB36189u, 0xF4594156u}},
};
bool keeps(uint32_t preset, uint32_t item) {
    for (const Keep& k : kKeep)
        if (k.preset == preset)
            for (uint32_t i : k.items) if (i && i == item) return true;
    return false;
}

struct PresetJob {
    Ent v;
    std::string target;
    uint32_t preset = 0, kitBefore = 0;
    std::vector<uint32_t> before, possible;
    std::string src;
    int phase = 0;
    double t0 = 0, at = 0;
    std::vector<uint32_t> putBack;
    std::vector<std::string> warnings;
};

bool presetStep(const std::shared_ptr<PresetJob>& jp, AsyncOp& self) {
    PresetJob& j = *jp;
    const double now = nowMs();
    if (!entityExists(j.v)) return finishOperation(self, envelope("failed", kProv, j.target, {}, {}, j.warnings, "the vehicle is gone"));
    std::vector<uint32_t> cur;
    const char* src = "";
    if (j.phase == 0) {
        if (!j.t0) j.t0 = now;
        if (!hooksLoaded()) {  // which parts a preset brings cannot be asked beforehand
            if (now - j.t0 < kHookWaitMs) return false;
            return finishOperation(self, envelope("failed", kProv, j.target, {}, {}, j.warnings,
                                                  "not applied: the models of the tow and winch hooks did not load within 3 s, and the game stops when a preset brings a hook without them: try again"));
        }
        forgetLate(j.v);
        fittedParts(j.v, j.before, &src);
        j.src = src;
        j.kitBefore = kitOf(j.v);
        j.possible = readManagedHashes(gb::kNatPossiblePresets, j.v);
        uint64_t c[3] = {j.v.a, j.v.b, j.preset};
        if (!callVoid(gb::kNatApplyPreset, c, 3))
            return finishOperation(self, envelope("failed", kProv, j.target, {}, {}, j.warnings, "the apply-preset native faulted"));
        j.t0 = now;
        j.phase = 1;
        return false;
    }
    fittedParts(j.v, cur, &src);
    auto changed = [&] {
        for (uint32_t h : j.before) if (!contains(cur, h)) return true;
        for (uint32_t h : cur) if (!contains(j.before, h)) return true;
        return kitOf(j.v) != j.kitBefore;
    };
    if (j.phase == 1) {
        const bool ch = changed();
        if (!ch && now - j.t0 < kPresetWaitMs) return false;
        // A bodyless preset: its body back with the game's add (vehpresets.cpp applyKeepingBody()).
        if (ch && j.src == "engine")
            for (uint32_t h : j.before)
                if (!contains(cur, h) && keeps(j.preset, h)) {
                    std::string why;
                    if (gameAdd(j.v, h, &why)) j.putBack.push_back(h);
                    else j.warnings.push_back("body part " + hex32(h) + " could not be put back: " + why);
                }
        j.at = now + 170.0;  // vehpresets.cpp waits 5 frames after putting parts back
        j.phase = 2;
        return false;
    }
    if (now < j.at) return false;
    const bool ch = changed();
    const uint32_t kitAfter = kitOf(j.v);
    Json added = Json::array(), removed = Json::array(), back = Json::array();
    for (uint32_t h : cur) if (!contains(j.before, h)) added.push(hex32(h));
    for (uint32_t h : j.before) if (!contains(cur, h)) removed.push(hex32(h));
    for (uint32_t h : j.putBack) back.push(hex32(h));
    Json value = Json::object()
                     .set("preset", hex32(j.preset))
                     .set("ofThisKit", contains(j.possible, j.preset))
                     .set("kitBefore", j.kitBefore ? Json(hex32(j.kitBefore)) : Json())
                     .set("kitAfter", kitAfter ? Json(hex32(kitAfter)) : Json())
                     .set("added", std::move(added))
                     .set("removed", std::move(removed))
                     .set("partsAfter", int(cur.size()));
    if (!j.putBack.empty()) value.set("bodyPutBack", std::move(back));
    if (j.src == "native") j.warnings.push_back("parts compared with _GET_MOD_ITEMS_ON_VEHICLE, which leaves parts out");
    Json ver = Json::object().set("compared", j.src.empty() ? "nothing readable" : j.src).set("waitedMs", std::round(now - j.t0));
    if (ch) return finishOperation(self, envelope("verified", kProv, j.target, std::move(value), std::move(ver), j.warnings));
    if (j.src.empty())
        return finishOperation(self, envelope("dispatched", kProv, j.target, std::move(value), std::move(ver), j.warnings,
                                              "applied; the vehicle's parts cannot be read on this build to confirm it"));
    return finishOperation(self, envelope("partial", kProv, j.target, std::move(value), std::move(ver), j.warnings,
                                          "no part and no kit changed within 1 s: the vehicle may already wear this preset, or the preset belongs to another kit (the game changes a kit only on a newly created vehicle; Kerosene saw this on a Stockade 17 s old)"));
}

Json opApplyPreset(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent v{};
    Json bad;
    if (!vehicleFrom(req, v, err, bad)) return bad;
    const Json* pv = req.get("preset");
    if (!pv || !parseU32(*pv)) { err = "garage.applyPreset: \"preset\" (hash or \"0x...\") required"; return {}; }
    if (!hasNative(gb::kNatApplyPreset)) return envelope("unsupported", kProv, ledgerIdOf(v), {}, {}, {}, "the apply-preset native is not in this game");
    auto jp = std::make_shared<PresetJob>();
    jp->v = v;
    jp->target = ledgerIdOf(v);
    jp->preset = parseU32(*pv);
    AsyncOp aop;
    aop.op = "garage.applyPreset";
    aop.provider = kProv;
    aop.target = jp->target;
    aop.connId = connId;
    aop.connGen = connGen;
    aop.step = [jp](AsyncOp& self, double) { return presetStep(jp, self); };
    return asyncAnswer(req, std::move(aop), jp->target);
}

// ---- garage.dirt ---------------------------------------------------------------------------------------------------
// The level lives in the vehicle's own component (+0xA4), 0 clean .. 1 filthy, and GET_VEHICLE_DIRT_LEVEL reads it from
// there. The setter leaves a level outside 0..1 alone without a word, so nothing outside it is sent.
Json opDirt(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent v{};
    Json bad;
    if (!vehicleFrom(req, v, err, bad)) return bad;
    const std::string target = ledgerIdOf(v);
    const bool canRead = hasNative(gb::kNatGetDirt);
    auto read = [v](float* out) { uint64_t c[2] = {v.a, v.b}; return callFloat(gb::kNatGetDirt, c, 2, out) && std::isfinite(*out); };
    float before = 0;
    const bool haveBefore = canRead && read(&before);
    if (!req.has("level")) {
        if (!canRead) return envelope("unsupported", kProv, target, {}, {}, {}, "there is no GET_VEHICLE_DIRT_LEVEL here");
        if (!haveBefore) return envelope("failed", kProv, target, {}, {}, {}, "GET_VEHICLE_DIRT_LEVEL gave no number");
        return envelope("verified", kProv, target, Json::object().set("level", double(before)), Json::object().set("read", "GET_VEHICLE_DIRT_LEVEL"));
    }
    if (!hasNative(gb::kNatSetDirt)) return envelope("unsupported", kProv, target, {}, {}, {}, "SET_VEHICLE_DIRT_LEVEL is not in this game");
    const double asked = req.num("level", 0);
    const double level = (std::max)(0.0, (std::min)(1.0, asked));
    std::vector<std::string> warnings;
    if (level != asked) warnings.push_back("level clamped to the game's 0..1 (asked " + std::to_string(asked) + ")");
    uint64_t c[3] = {v.a, v.b, fCell(float(level))};
    if (!callVoid(gb::kNatSetDirt, c, 3)) return envelope("failed", kProv, target, {}, {}, warnings, "SET_VEHICLE_DIRT_LEVEL faulted");
    if (!canRead) return envelope("dispatched", kProv, target, Json::object().set("level", level), {}, warnings, "sent; there is no GET_VEHICLE_DIRT_LEVEL here to read it back with");
    return settleLater("garage.dirt", kProv, target, connId, connGen, 2, [=]() -> Json {
        float now = 0;
        const bool ok = read(&now);
        Json value = Json::object().set("asked", level).set("before", haveBefore ? Json(double(before)) : Json()).set("level", ok ? Json(double(now)) : Json());
        // Driving through mud or rain moves it a little between the two frames.
        const bool took = ok && std::fabs(double(now) - level) < 0.01;
        return envelope(took ? "verified" : "failed", kProv, target, std::move(value), Json::object().set("read", "GET_VEHICLE_DIRT_LEVEL, 2 frames later"), warnings,
                        took ? "" : "the game reads another level back than was sent");
    });
}

// ---- garage.item: what the game says about one mod item, for research (read only) -----------------------------
// The slot and colour the natives give, and the item's definition as raw bytes through the guarded reader, with the
// 0x40 bytes behind every pointer-like word of it: where an item keeps data no native returns (a window tint's look).
Json opItem(const Json& req, int, uint64_t, std::string& err) {
    const Json* iv = req.get("item");
    if (!iv) { err = "garage.item: \"item\" (hash) required"; return {}; }
    std::string why;
    if (!garageAvailable(&why)) return envelope("unsupported", kProv, "", {}, {}, {}, why);
    const uint32_t item = parseU32(*iv);
    Json value = Json::object().set("item", hex32(item));
    const uint32_t slot = itemSlot(item);
    value.set("slot", slot ? Json(hex32(slot)) : Json());
    uint8_t rgb[3];
    if (itemRgb(item, rgb)) value.set("rgb", rgbHex(rgb));
    auto hexBytes = [](const uint8_t* p, size_t n) {
        std::string s;
        char b[4];
        for (size_t i = 0; i < n; ++i) { snprintf(b, sizeof b, "%02X", p[i]); s += b; if ((i & 3) == 3 && i + 1 < n) s += ' '; }
        return s;
    };
    const uint64_t def = simMode() ? 0 : defOf(item);
    if (def) {
        const size_t n = size_t((std::max)(64.0, (std::min)(512.0, req.num("bytes", 256))));
        std::vector<uint8_t> buf(n);
        if (readMem(def, buf.data(), n)) {
            value.set("def", hex(def)).set("bytes", hexBytes(buf.data(), n));
            Json ptrs = Json::object();
            for (size_t off = 0; off + 8 <= n; off += 8) {
                uint64_t p = 0;
                std::memcpy(&p, buf.data() + off, 8);
                uint8_t t[0x40];
                if (pointerLike(p) && readMem(p, t, sizeof t)) {
                    char k[8];
                    snprintf(k, sizeof k, "+%02X", unsigned(off));
                    ptrs.set(k, hex(p) + " " + hexBytes(t, sizeof t));
                }
            }
            value.set("pointers", std::move(ptrs));
        } else value.set("def", hex(def)).set("bytes", Json());
    } else if (!simMode()) value.set("def", Json());
    return envelope("verified", kProv, "", std::move(value), Json::object().set("read", "natives and the guarded memory reader"));
}

static const OpModule kGarage{kProv, garageAvailable, {
    {"garage.item", opItem, "item: hash; bytes?: how many bytes of its definition (64..512, 256)", "read only: natives and guarded memory reads", false},
    {"garage.inspect", opInspect, "vehicle: handle; parts?: bool (default true: the parts the game lists per slot); partsLimit?: per slot (300)",
     "reads the slot list, every slot, the fitted-part list, the kit and the presets now", false},
    {"garage.catalog", opCatalog, "near?: \"#RRGGBB\"|[r,g,b]|{r,g,b}; slots?: [slot hash]; limit?; itemsOf?: slot; paintsOf?: slot",
     "reads the game's mod item catalogue once (a few frames) and the paint colours with _GET_PURCHASABLE_PAINT_RGB", true},
    {"garage.fit", opFit, "vehicle: handle; item: hash | fits: [{item, slot?, remove?, any?}]; remove?: bool; any?: bool (default true: the game's add when the fit native refuses)",
     "answers when every slot has read right for 3 frames in a row, 0.4 s later at most (and again after the game's add); watched 1 s more, a notice says what did not last", true},
    {"garage.applyPreset", opApplyPreset, "vehicle: handle; preset: hash", "compares the fitted parts and kit before and after (up to 1 s)", true},
    {"garage.snapshot", opSnapshot, "vehicle: handle", "reads every slot and the fitted parts now", false},
    {"garage.restore", opRestore, "vehicle: handle; snapshot?: the object garage.snapshot returned (default: the last one taken here)",
     "puts back every slot and loose part that differs and reads them back as garage.fit does", true},
    {"garage.dirt", opDirt, "vehicle: handle; level?: 0..1 (without it: read)", "reads the level back 2 frames later (GET_VEHICLE_DIRT_LEVEL)", true},
}, {lateTick}};

const uint32_t kPaintLayers[3] = {gb::kSlotPaint1, gb::kSlotPaint2, gb::kSlotPaint3};

}  // namespace

int64_t paintItemOf(Ent v) { return readSlot(v, gb::kSlotPaint1); }

// ---- the operations runtime.cpp names (vehicle.*): the same work, under their old parameters ----------------------
bool vmodsAvailable(std::string* why) { return garageAvailable(why); }

bool presetsAvailable(std::string* why) {
    if (simAdapter()) return garageAvailable(why);
    if (!checkBuild1794606036(why)) return false;
    const bool ok = hasNative(gb::kNatPossiblePresets) && hasNative(gb::kNatApplyPreset);
    if (!ok && why) *why = "the preset natives are not in this game";
    return ok;
}

Json opVehicleParts(const Json& req, std::string& err) { return opInspect(req, -1, 0, err); }
Json opVehicleSlots(const Json& req, std::string& err) { return opInspect(req, -1, 0, err); }
Json opVehicleFit(const Json& req, std::string& err) { return opFit(req, -1, 0, err); }

Json opVehicleRemovePart(const Json& req, std::string& err) {
    Json r = req;
    r.set("remove", true);
    return opFit(r, -1, 0, err);
}

Json opVehiclePresets(const Json& req, std::string& err) {
    Ent v{};
    Json bad;
    if (!vehicleFrom(req, v, err, bad)) return bad;
    Json list = Json::array();
    for (uint32_t h : readManagedHashes(gb::kNatPossiblePresets, v)) list.push(hex32(h));
    const int n = int(list.a.size());
    const uint32_t kit = kitOf(v);
    return envelope("verified", "engine.presets", ledgerIdOf(v),
                    Json::object().set("presets", std::move(list)).set("count", n).set("kit", kit ? Json(hex32(kit)) : Json()),
                    Json::object().set("method", "_GET_POSSIBLE_PRESETS_FOR_VEHICLE"));
}

Json opVehicleApplyPreset(const Json& req, std::string& err) { return opApplyPreset(req, -1, 0, err); }

// paint: an item hash; slot: 0 primary, 1 secondary, 2 third (the old shape), or a slot hash.
Json opVehiclePaint(const Json& req, std::string& err) {
    const Json* pv = req.get("paint");
    if (!pv) { err = "vehicle.paint: \"paint\" (item hash) required"; return {}; }
    Json r = req;
    r.set("item", *pv);
    if (const Json* s = req.get("slot")) {
        if (s->isNum() && s->n >= 0 && s->n < 3) r.set("slot", hex32(kPaintLayers[int(s->n)]));
    }
    return opFit(r, -1, 0, err);
}

Json opVehicleSnapshot(const Json& req, std::string& err) { return opSnapshot(req, -1, 0, err); }
Json opVehicleRestore(const Json& req, std::string& err) { return opRestore(req, -1, 0, err); }

}  // namespace ks
