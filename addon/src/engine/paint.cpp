// Auteur - paint of one's own and dirt of a vehicle (provider engine.paint).
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/garage.h"
#include "engine/paint_orders.h"

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>

namespace ks {
namespace {

namespace gb = b1794606036::garage;
constexpr const char* kProv = "engine.paint";

bool pointerLike(uint64_t p) { return p >= 0x10000ull && p <= 0x7FFFFFFEFFFFull && (p & 7ull) == 0; }
bool matches(const gb::Routine& r) { return fits(r.rva); }

bool paintAvailable(std::string* why) {
    if (simAdapter()) { if (why) *why = "the simulator has no vehicle materials"; return false; }
    if (!buildKnows(GamePart::car_paint, why)) return false;
    static const bool ok = matches(gb::kVehicleResolve) && matches(gb::kModCompEcs);
    if (!ok && why) *why = "a vehicle routine is not where this build has it";
    return ok;
}

uint64_t sehOne(uint64_t fn, const void* a) {
    __try { return reinterpret_cast<uint64_t(__fastcall*)(const void*)>(fn)(a); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}

// ---- the vehicle's shader effect: what of the renderer is this one car's own --------------------------------------
// The draw data's extension 0x15. Its setters write a value here and mark the block changed; the dirt setter then
// copies the car's block to every part entity (0x00967B90).
constexpr gb::Routine kFindEffect = {adr::vehicle_effect};
constexpr size_t kEffectBytes = 0x8B8;

struct Car { uint64_t at = 0, effect = 0; uint32_t ecs = 0; };
bool carOf(Ent v, Car& c, std::string* why) {
    const uint64_t base = gameBaseAddr();
    if (!matches(kFindEffect)) { *why = "the shader effect lookup is not where this build has it"; return false; }
    alignas(16) uint64_t ref[2] = {v.a, v.b};
    c.at = sehOne(base + gb::kVehicleResolve.rva, ref);
    uint64_t draw = 0;
    if (!c.at || !readMem(c.at + gb::kEcsHandleOff, &c.ecs, 4) || !readMem(c.at + 0x28, &draw, 8) || !pointerLike(draw)) { *why = "the vehicle has no draw data"; return false; }
    c.effect = sehOne(base + kFindEffect.rva, reinterpret_cast<const void*>(draw));
    if (!pointerLike(c.effect)) { *why = "the vehicle has no shader effect"; return false; }
    return true;
}

Json opEffect(const Json& req, int, uint64_t, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    std::string why;
    Car c;
    if (!paintAvailable(&why) || !carOf(v, c, &why)) return envelope("unsupported", kProv, ledgerIdOf(v), {}, {}, {}, why);
    std::vector<uint8_t> b(kEffectBytes);
    if (!readMem(c.effect, b.data(), b.size())) return envelope("failed", kProv, ledgerIdOf(v), {}, {}, {}, "the shader effect is not readable");
    std::string s;
    char t[4];
    for (uint8_t x : b) { snprintf(t, sizeof t, "%02X", x); s += t; }
    return envelope("verified", kProv, ledgerIdOf(v), Json::object().set("vehicle", hex(c.at)).set("effect", hex(c.effect)).set("base", hex(gameBaseAddr())).set("hex", s),
                    Json::object().set("method", "guarded reads"));
}

// ---- the car's paint entries --------------------------------------------------------------------------------------
// Whenever a car's parts or paint change, the game works its materials out again on the CPU and writes them, as entries
// of 0xE4 bytes, into this frame's upload buffer, from which the renderer copies them to the car's own slice of the
// GPU's buffer. An entry has up to three coats, each with its colour as the palette record gives it, linear light in 8 bits
// a channel, red in the low byte: +0x04, +0x50 and +0x9C, and a second one 12 bytes on: +0x10, +0x5C and +0xA8. A plain
// paint has the same colour in both places of its first coat, and a car follows the second. Two routines write entries, and both are called from the same scheduler
// (0x0082C970): one entry for every material of the car (0x03775B90, called directly at 0x0082CFA1), and 16 for every
// extra paint layer (0x03779000, called in a job at 0x03777900). Both run as always; then, for a car with a colour of
// its own, the coats that hold the fitted paint's colour are given the other colour, before the upload.
//
// The first routine mostly gives its work to jobs and returns at once; what it names at 0x03775EC8 runs when they are
// done. So the colour is given there, with the car and the buffer kept from the call; only when the routine does the
// work itself is it given on its return.
//
// A redirect is one instruction (a call, or the lea that names a function) inside one aligned 8-byte word: it is
// changed with one atomic write, so no thread can see half of it. It goes to a stub page that is never freed and jumps
// on to the function here, or to the game's routine once the addon unloads.
struct Site { AdrOf at; gb::Routine to; int head; uint8_t opcode[3]; };  // head: the bytes before the 32-bit distance
constexpr int kSiteCount = 3;
constexpr Site kSites[kSiteCount] = {{adr::paint_body_call, {adr::paint_body_fill}, 1, {0xE8}},
                                     {adr::paint_layer_call, {adr::paint_layer_fill}, 1, {0xE8}},
                                     {adr::paint_body_after, {adr::paint_body_done}, 3, {0x48, 0x8D, 0x0D}}};
// The instruction and the word it is in, as the game has them: read before the first redirect.
struct Word { uint64_t rva = 0; int distAt = 0; uint8_t was[8] = {}; };
Word g_words[kSiteCount];
bool readWord(int i) {
    Word& w = g_words[i];
    if (w.rva) return true;
    const Site& s = kSites[i];
    const uint64_t at = s.at, word = at & ~7ull;
    const size_t first = size_t(at - word);
    int32_t rel = 0;
    // The whole instruction has to be in one word, and has to go where the description says.
    if (!fits(s.at) || first + s.head + 4 > 8 || !readMem(gameBaseAddr() + word, w.was, 8)) return false;
    std::memcpy(&rel, w.was + first + s.head, 4);
    if (std::memcmp(w.was + first, s.opcode, s.head) != 0 || at + s.head + 4 + int64_t(rel) != uint64_t(s.to.rva)) return false;
    w.distAt = int(first) + s.head;
    w.rva = word;
    return true;
}
// The scheduler keeps the vehicle in rdi and leaves the eighth argument's place unused (it reserves 0x40 bytes and
// fills seven): the first stub puts the vehicle there, as the routine itself is not told which car it works for.
constexpr uint8_t kStubCode[kSiteCount][11] = {{0x48, 0x89, 0x7C, 0x24, 0x40, 0xFF, 0x25, 0x05, 0x00, 0x00, 0x00},   // mov [rsp+0x40], rdi; jmp [stub+0x10]
                                               {0xFF, 0x25, 0x0A, 0x00, 0x00, 0x00, 0xCC, 0xCC, 0xCC, 0xCC, 0xCC},   // jmp [stub+0x10]
                                               {0xFF, 0x25, 0x0A, 0x00, 0x00, 0x00, 0xCC, 0xCC, 0xCC, 0xCC, 0xCC}};
constexpr size_t kStubBytes = 0x20;
// The address of a car's first layer entry in this frame's buffer.
constexpr gb::Routine kEntryAt = {adr::paint_entry_at};
constexpr uint32_t kMaterialCountOff = 0xF00;  // i32 in the car's material set
constexpr uint32_t kFirstEntryOff = 0x142C;  // u16 in the car's paint block
constexpr size_t kEntryBytes = 0xE4;
constexpr int kColours[6] = {0x04, 0x10, 0x50, 0x5C, 0x9C, 0xA8};
constexpr int kFrameEntries = 400;           // what one frame's buffer holds (0x16440 bytes)
constexpr int kMaxCars = 256, kMaxSeen = 48;  // cars with a colour of their own at a time: more than ever stand around the player

struct Written {               // by one of the two routines, the last time it ran for this car
    uint64_t wroteAt[8] = {};  // the first coats given the other colour, to read them back
    uint32_t back[8] = {};     // and what stood there one game frame later: the buffer is used again within a few
    int nBack = 0; bool readNext = false;
    int entries = 0, fills = 0, applied = 0;
    uint64_t first = 0;        // the first entry
    int left = 0;              // places that held the fitted paint's colour all the same, a game frame later
    int shown = 0;             // of those, in the second place of a coat: the one the body follows
    uint32_t seen[kMaxSeen][6] = {};  // what the game itself wrote
};
struct Own {
    Ent ent; uint32_t ecs = 0; bool live = false, on = false;
    uint32_t asked = 0;        // the colour as asked, sRGB, 0x00BBGGRR
    uint32_t rgb = 0;          // the same as an entry holds it, linear
    uint32_t over = 0;         // the fitted paint's colour, linear, which it takes the place of
    double clearedAt = 0;      // when it was let go; its place is free soon after
    double orderedAt = 0;
    bool kept = false;         // whoever ordered it said that it took
    uint32_t item = 0;         // the paint in the slot when it did
    Written by[2];
    void startOver() { for (Written& w : by) w = Written{}; }
    int fills() const { return by[0].fills + by[1].fills; }
    int applied() const { return by[0].applied + by[1].applied; }
};
Own g_own[kMaxCars];
SRWLOCK g_ownLock = SRWLOCK_INIT;
std::atomic<int> g_inFill{0}, g_liveCars{0};
using MaterialsFn = void(__fastcall*)(void*, void*, void*, void*, void*, uint32_t, void*, void*);
using DoneFn = void(__fastcall*)(void**);
using LayersFn = void(__fastcall*)(void*, void*, void*, void*, int, int);
using EntryFn = uint64_t(__fastcall*)(uint16_t);
MaterialsFn g_materials = nullptr;
LayersFn g_layers = nullptr;
DoneFn g_done = nullptr;
EntryFn g_entryAt = nullptr;
uint8_t* g_stub = nullptr;
bool g_redirected[kSiteCount] = {};
Passes g_passes;  // under the lock

void afterFill(int by, uint32_t ecs, uint64_t entries, int count) {
    __try {
        if (!ecs || !entries || count <= 0) return;
        for (Own& o : g_own) {
            if (!o.live || o.ecs != ecs) continue;
            Written& w = o.by[by];
            ++w.fills;
            w.applied = w.shown = w.left = w.nBack = 0;
            w.first = entries;
            w.readNext = true;
            w.entries = count < kFrameEntries ? count : kFrameEntries;
            for (int i = 0; i < w.entries; ++i)
                for (int k = 0; k < 6; ++k) {
                    auto* at = reinterpret_cast<uint32_t*>(entries + size_t(i) * kEntryBytes + kColours[k]);
                    const uint32_t was = *at;
                    if (i < kMaxSeen) w.seen[i][k] = was;
                    if (!o.on || !was || !near1(was, o.over)) continue;
                    *at = (was & 0xFF000000u) | o.rgb;
                    if (w.applied < 8) w.wroteAt[w.applied] = reinterpret_cast<uint64_t>(at);
                    ++w.applied;
                    w.shown += k & 1;
                }
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {}
}
void afterFillLocked(int by, uint32_t ecs, uint64_t entries, int count) {
    AcquireSRWLockExclusive(&g_ownLock);
    afterFill(by, ecs, entries, count);
    ReleaseSRWLockExclusive(&g_ownLock);
}
uint32_t ecsOf(const void* veh) {
    __try { return *reinterpret_cast<const uint32_t*>(static_cast<const uint8_t*>(veh) + gb::kEcsHandleOff); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
int materialsIn(const void* set) {
    __try { return *reinterpret_cast<const int*>(static_cast<const uint8_t*>(set) + kMaterialCountOff); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}

void __fastcall paintMaterials(void* self, void* e64, void* entries, void* block, void* set, uint32_t flags, void* a7, void* veh) {
    g_inFill.fetch_add(1);
    // Without the first buffer, or with flag 4, the routine writes nothing. With flag 2 its jobs do the work, and the
    // set is given back when they are done: how many there are is read before.
    // Every car is noted, not only those with a colour: one can get its colour while its jobs run.
    const bool wanted = e64 && !(flags & 4) && set && veh, jobs = (flags & 2) != 0;
    const uint32_t ecs = wanted ? ecsOf(veh) : 0;
    const int count = wanted ? materialsIn(set) : 0;
    if (ecs && jobs) {
        AcquireSRWLockExclusive(&g_ownLock);
        g_passes.begin(block, ecs, reinterpret_cast<uint64_t>(entries), count);
        ReleaseSRWLockExclusive(&g_ownLock);
    }
    g_materials(self, e64, entries, block, set, flags, a7, veh);
    if (ecs && !jobs) afterFillLocked(0, ecs, reinterpret_cast<uint64_t>(entries), count);
    g_inFill.fetch_sub(1);
}

// What the game runs when the jobs of one car are done; what it was given starts with that car's block.
void __fastcall paintDone(void** given) {
    g_inFill.fetch_add(1);
    AcquireSRWLockExclusive(&g_ownLock);
    Passes::Pass p;
    if (g_passes.done(given[0], p)) afterFill(0, p.ecs, p.entries, p.count);
    ReleaseSRWLockExclusive(&g_ownLock);
    g_done(given);
    g_inFill.fetch_sub(1);
}

void __fastcall paintLayers(void* self, void* veh, void* block, void* list, int count, int paints) {
    g_inFill.fetch_add(1);
    // Asked before the fill, as the fill itself does first: both then mean the same frame's buffer.
    uint64_t entries = 0;
    if (g_liveCars.load(std::memory_order_acquire) > 0 && block)
        entries = g_entryAt(*reinterpret_cast<const uint16_t*>(static_cast<const uint8_t*>(block) + kFirstEntryOff));
    g_layers(self, veh, block, list, count, paints);
    if (entries && paints > 0) afterFillLocked(1, ecsOf(veh), entries, count);
    g_inFill.fetch_sub(1);
}

uint8_t* pageNear(uint64_t at) {
    for (uint64_t d = 0x0C000000ull; d < 0x70000000ull; d += 0x10000ull)
        for (const uint64_t p : {(at & ~0xFFFFull) - d, (at & ~0xFFFFull) + d})
            if (void* m = VirtualAlloc(reinterpret_cast<void*>(p), 4096, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE)) return static_cast<uint8_t*>(m);
    return nullptr;
}

bool swapCallWord(const Word& s, const uint8_t from[8], const uint8_t to[8]) {
    const uint64_t at = gameBaseAddr() + s.rva;
    DWORD old = 0;
    if (!VirtualProtect(reinterpret_cast<void*>(at), 8, PAGE_EXECUTE_READWRITE, &old)) return false;
    LONG64 a = 0, b = 0;
    std::memcpy(&a, from, 8);
    std::memcpy(&b, to, 8);
    const bool ok = InterlockedCompareExchange64(reinterpret_cast<volatile LONG64*>(at), b, a) == a;
    VirtualProtect(reinterpret_cast<void*>(at), 8, old, &old);
    FlushInstructionCache(GetCurrentProcess(), reinterpret_cast<void*>(at), 8);
    return ok;
}
void callWordTo(int i, uint8_t out[8]) {
    const Word& s = g_words[i];
    std::memcpy(out, s.was, 8);
    const int32_t rel = int32_t(int64_t(reinterpret_cast<uint64_t>(g_stub) + i * kStubBytes) - int64_t(gameBaseAddr() + s.rva + s.distAt + 4));
    std::memcpy(out + s.distAt, &rel, 4);
}
void stubTo(int i, uint64_t target) {
    InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_stub + i * kStubBytes + 0x10), LONG64(target));
}

bool redirect(std::string* why) {
    if (g_redirected[0] && g_redirected[1] && g_redirected[2]) return true;
    const uint64_t base = gameBaseAddr();
    bool as = matches(kEntryAt);
    for (int i = 0; i < kSiteCount; ++i) as = as && matches(kSites[i].to) && (g_redirected[i] || readWord(i));
    if (!as) { *why = "the paint routines are not where this build has them"; return false; }
    g_materials = reinterpret_cast<MaterialsFn>(base + kSites[0].to.rva);
    g_layers = reinterpret_cast<LayersFn>(base + kSites[1].to.rva);
    g_done = reinterpret_cast<DoneFn>(base + kSites[2].to.rva);
    g_entryAt = reinterpret_cast<EntryFn>(base + kEntryAt.rva);
    if (!g_stub) {
        uint8_t* p = pageNear(base + g_words[0].rva);
        bool near2 = p != nullptr;
        for (const Word& w : g_words) { const int64_t d = int64_t(reinterpret_cast<uint64_t>(p)) - int64_t(base + w.rva); near2 = near2 && d < 0x7FFF0000ll && d > -0x7FFF0000ll; }
        if (!near2) { *why = "no free page near the game's code"; return false; }
        std::memset(p, 0xCC, kSiteCount * kStubBytes);
        for (int i = 0; i < kSiteCount; ++i) std::memcpy(p + i * kStubBytes, kStubCode[i], sizeof kStubCode[i]);
        g_stub = p;
    }
    stubTo(0, reinterpret_cast<uint64_t>(&paintMaterials));
    stubTo(1, reinterpret_cast<uint64_t>(&paintLayers));
    stubTo(2, reinterpret_cast<uint64_t>(&paintDone));
    FlushInstructionCache(GetCurrentProcess(), g_stub, kSiteCount * kStubBytes);
    for (int i = 0; i < kSiteCount; ++i) {
        if (g_redirected[i]) continue;
        uint8_t to[8];
        callWordTo(i, to);
        g_redirected[i] = swapCallWord(g_words[i], g_words[i].was, to);
        if (!g_redirected[i]) { *why = "a call of the paint routines is not as this build has it"; return false; }
    }
    return true;
}

void paintShutdown() {
    if (!g_stub) return;
    for (int i = 0; i < kSiteCount; ++i) {
        stubTo(i, gameBaseAddr() + kSites[i].to.rva);
        if (!g_redirected[i]) continue;
        uint8_t from[8];
        callWordTo(i, from);
        if (swapCallWord(g_words[i], from, g_words[i].was)) g_redirected[i] = false;
    }
    // A thread may be between a stub and the first line here, or inside it: the work takes well under a frame.
    for (int i = 0; i < 100; ++i) { Sleep(5); if (i >= 5 && g_inFill.load() == 0) break; }
}

// A car that was let go keeps its place this long, so that a read can still say the game has worked its paint out again.
constexpr double kClearedMs = 5000;
void letGo(Own& o) {  // under the lock
    o.live = o.on = false;
    g_liveCars.fetch_sub(1);
}
// Ends an order nobody confirmed, and one whose car was painted by something else since. For the game's thread: it reads
// the car's slot, and that not under the lock.
void endOrders(const Ent* only) {
    for (Own& o : g_own) {
        AcquireSRWLockShared(&g_ownLock);
        const bool on = o.live && o.on && (!only || o.ent == *only), kept = o.kept;
        const Ent ent = o.ent;
        const double at = o.orderedAt;
        const uint32_t item = o.item;
        ReleaseSRWLockShared(&g_ownLock);
        if (!on || orderEnd(kept, at, item, nowMs(), kept ? paintItemOf(ent) : -1) == OrderEnd::none) continue;
        AcquireSRWLockExclusive(&g_ownLock);
        if (o.live && o.ent == ent) { o.on = false; o.clearedAt = nowMs(); }
        ReleaseSRWLockExclusive(&g_ownLock);
    }
}
// Frees the places of vehicles that are gone and of those let go: the latter after a while, or at once when there is no
// other place left.
void freePlaces(bool needOne) {
    Ent held[kMaxCars];
    bool gone[kMaxCars] = {};
    AcquireSRWLockShared(&g_ownLock);
    for (int i = 0; i < kMaxCars; ++i) held[i] = g_own[i].live ? g_own[i].ent : Ent{};
    ReleaseSRWLockShared(&g_ownLock);
    // Asked outside the lock: the game's own threads wait for it in the middle of a frame. Only this thread gives places.
    for (int i = 0; i < kMaxCars; ++i) gone[i] = g_own[i].live && !entityExists(held[i]);
    AcquireSRWLockExclusive(&g_ownLock);
    int free = 0;
    for (int i = 0; i < kMaxCars; ++i) {
        Own& o = g_own[i];
        if (o.live && (gone[i] || (!o.on && nowMs() - o.clearedAt > kClearedMs))) letGo(o);
        if (!o.live) ++free;
    }
    if (needOne && !free) {
        Own* oldest = nullptr;
        for (Own& o : g_own) if (!o.on && (!oldest || o.clearedAt < oldest->clearedAt)) oldest = &o;
        if (oldest) letGo(*oldest);
    }
    ReleaseSRWLockExclusive(&g_ownLock);
}

Own* ownOf(Ent v, uint32_t ecs, bool make) {
    Own* free = nullptr;
    for (Own& o : g_own) {
        if (o.live && o.ent == v && o.ecs == ecs) return &o;
        if (!o.live && !free) free = &o;
    }
    if (!make || !free) return nullptr;
    *free = Own{};
    free->ent = v;
    free->ecs = ecs;
    free->live = true;
    g_liveCars.fetch_add(1, std::memory_order_release);
    return free;
}

// ---- paint.exact -------------------------------------------------------------------------------------------------
bool rgbOf(const Json* j, double out[3]) {
    if (!j || !j->isArr() || j->a.size() != 3) return false;
    for (int i = 0; i < 3; ++i) { if (!j->a[i].isNum()) return false; out[i] = j->a[i].n; }
    return true;
}
uint32_t pack(const double c[3]) {
    uint32_t out = 0;
    for (int i = 0; i < 3; ++i) out |= uint32_t((std::max)(0.0, (std::min)(255.0, c[i])) + 0.5) << (8 * i);
    return out;
}
uint32_t linearOf(uint32_t srgb) {
    double c[3];
    for (int i = 0; i < 3; ++i) { const double x = (srgb >> (8 * i) & 255) / 255.0; c[i] = 255.0 * (x <= 0.04045 ? x / 12.92 : std::pow((x + 0.055) / 1.055, 2.4)); }
    return pack(c);
}
uint32_t srgbOf(uint32_t linear) {
    double c[3];
    for (int i = 0; i < 3; ++i) { const double x = (linear >> (8 * i) & 255) / 255.0; c[i] = 255.0 * (x <= 0.0031308 ? x * 12.92 : 1.055 * std::pow(x, 1 / 2.4) - 0.055); }
    return pack(c);
}
Json rgbJson(uint32_t c) { return Json::array().push(int(c & 255)).push(int(c >> 8 & 255)).push(int(c >> 16 & 255)); }

Json opExact(const Json& req, int, uint64_t, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    const std::string target = ledgerIdOf(v);
    std::string why;
    Car c;
    if (!entityExists(v)) return envelope("failed", kProv, target, {}, {}, {}, "the vehicle does not exist (any more)");
    if (!paintAvailable(&why) || !carOf(v, c, &why)) return envelope("unsupported", kProv, target, {}, {}, {}, why);
    const std::string act = req.str("do", "read");
    endOrders(&v);
    if (act == "set") {
        double rgb[3], over[3];
        if (!rgbOf(req.get("rgb"), rgb) || !rgbOf(req.get("over"), over)) { err = "paint.exact: \"rgb\" and \"over\" are [r, g, b], 0..255"; return {}; }
        if (!redirect(&why)) return envelope("unsupported", kProv, target, {}, {}, {}, why);
        AcquireSRWLockShared(&g_ownLock);
        const bool has = ownOf(v, c.ecs, false) != nullptr;
        ReleaseSRWLockShared(&g_ownLock);
        if (!has) freePlaces(true);
        AcquireSRWLockExclusive(&g_ownLock);
        Own* o = ownOf(v, c.ecs, true);
        if (o) {
            o->asked = pack(rgb);
            o->rgb = linearOf(o->asked);
            o->over = linearOf(pack(over));
            o->on = true;
            o->kept = false;
            o->orderedAt = nowMs();
            o->startOver();
        }
        ReleaseSRWLockExclusive(&g_ownLock);
        if (!o) return envelope("failed", kProv, target, {}, {}, {}, std::to_string(kMaxCars) + " vehicles have a colour of their own already: give one a catalogue paint, or delete it, first");
    } else if (act == "keep") {
        const int64_t item = paintItemOf(v);
        AcquireSRWLockExclusive(&g_ownLock);
        if (Own* o = ownOf(v, c.ecs, false); o && o->on && item >= 0) { o->kept = true; o->item = uint32_t(item); }
        ReleaseSRWLockExclusive(&g_ownLock);
    } else if (act == "clear") {
        AcquireSRWLockExclusive(&g_ownLock);
        // Kept until the game has worked its paint out again, so the read below can say that it holds the game's own.
        if (Own* o = ownOf(v, c.ecs, false)) { o->on = false; o->clearedAt = nowMs(); o->startOver(); }
        ReleaseSRWLockExclusive(&g_ownLock);
    }
    AcquireSRWLockShared(&g_ownLock);
    const Own* f = ownOf(v, c.ecs, false);
    const Own now = f ? *f : Own{};
    int taken = 0;
    for (const Own& o : g_own) taken += o.live && o.on;
    ReleaseSRWLockShared(&g_ownLock);
    Json at = Json::array();
    int same = 0;
    for (const Written& w : now.by)
        for (int i = 0; i < w.nBack; ++i) { at.push(rgbJson(w.back[i])); if ((w.back[i] & 0xFFFFFFu) == now.rgb) ++same; }
    Json value = Json::object().set("own", now.on).set("kept", now.on && now.kept).set("colour", now.on ? rgbJson(now.asked) : Json()).set("stored", now.on ? rgbJson(now.rgb) : Json()).set("holds", now.on ? rgbJson(srgbOf(now.rgb)) : Json()).set("fills", now.fills())
                     .set("coatsPainted", now.applied()).set("bodyPainted", now.by[0].shown + now.by[1].shown).set("left", now.by[0].left + now.by[1].left).set("inMemory", std::move(at)).set("matching", same)
                     .set("places", Json::object().set("taken", taken).set("of", kMaxCars));
    if (req.boolean("entries", false)) {
        const char* names[2] = {"materials", "layers"};
        Json all = Json::object();
        for (int b = 0; b < 2; ++b) {
            const Written& w = now.by[b];
            Json e = Json::array();
            for (int i = 0; i < w.entries && i < kMaxSeen; ++i) {
                std::string line;
                for (uint32_t c : w.seen[i]) line += (line.empty() ? "" : " ") + hex32(c);
                e.push(line);
            }
            all.set(names[b], Json::object().set("fills", w.fills).set("entries", w.entries).set("painted", w.applied).set("coats", std::move(e)));
        }
        value.set("gameWrote", std::move(all));
    }
    return envelope("verified", kProv, target, std::move(value), Json::object().set("read", "the car's paint entries in the renderer's upload buffer, one game frame after they were written"));
}

void paintTick(double) {
    if (g_liveCars.load(std::memory_order_acquire) <= 0) return;
    AcquireSRWLockExclusive(&g_ownLock);
    for (Own& o : g_own) {
        if (!o.live) continue;
        for (Written& w : o.by) {
            if (!w.readNext) continue;
            w.readNext = false;
            for (int i = 0; o.on && i < w.entries; ++i)
                for (int off : kColours) { uint32_t x = 0; if (readMem(w.first + size_t(i) * kEntryBytes + off, &x, 4) && holdsOld(x, o.over, o.rgb)) ++w.left; }
            for (int i = 0; i < w.applied && i < 8; ++i) { uint32_t x = 0; if (readMem(w.wroteAt[i], &x, 4)) w.back[w.nBack++] = x; }
        }
    }
    ReleaseSRWLockExclusive(&g_ownLock);
    static double next = 0;
    if (nowMs() < next) return;
    next = nowMs() + 1000;
    endOrders(nullptr);
    freePlaces(false);
}

static const OpModule kPaint{kProv, paintAvailable, {
    {"paint.exact", opExact, "vehicle: handle; do?: read|set|keep|clear (a set not kept within 15 s lapses); rgb: [r,g,b] sRGB; over: [r,g,b] the fitted paint's colour; entries?: bool, what the game wrote", "reads the car's entries back from the renderer's upload buffer", false},
    {"paint.effect", opEffect, "vehicle: handle", "read only: guarded memory reads", false},
}, OpHooks{paintTick, nullptr, paintShutdown}};

}  // namespace

bool ownPaintOf(Ent v, int rgb[3]) {
    endOrders(&v);
    bool has = false;
    AcquireSRWLockShared(&g_ownLock);
    for (const Own& o : g_own)
        if (o.live && o.on && o.ent == v) { has = true; for (int i = 0; i < 3; ++i) rgb[i] = int(o.asked >> (8 * i) & 255); }
    ReleaseSRWLockShared(&g_ownLock);
    return has;
}
}  // namespace ks
