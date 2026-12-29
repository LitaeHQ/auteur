// Auteur - The story: which missions are offered, which one runs and how far it is, and the game's own ways to start,
// pass, retry, skip and leave one.
//
// What it stands on, all of it build 1794606036:
//   - The story is a graph of nodes that a script object, the runner, steps through. An offered mission is an active
//     node whose behaviour (gamemodes, class 0xC9B96DA99E566EC4) carries the mission's content GUID, whether it waits
//     for a result and the result it got. The way from the runner to it (binder, executor, the behaviours' table) and
//     the numbers of those types are ViceHook's (src/flow.cpp, MIT); ViceHook also finds the runner for us.
//   - A content GUID leads to everything else through natives: the name's hash (which is also the text label of the
//     title), where the mission's marker is, whether it is unlocked, whether an instance of it is alive.
//   - A running story mission is an object of a class that derives from the base class 0x94E1A0545218483E in program
//     0xB63FE7D7. Its stage, its phase and its configuration are fields of that object, and the base class has the
//     functions the missions end themselves with. They are called here in the mission's own script thread, from inside
//     a native that thread has just called, which is the way ViceHook calls the story's functions in the story's thread.
//
// Reading touches nothing. Everything that changes the story needs "confirm": true in the request.
#pragma warning(push)
#pragma warning(disable : 4458)
#include "engine/builds/b1794606036.h"
#include "engine/story_classes.h"
#include "engine/story_lock.h"
#include "engine/story_numbers.h"
#include "engine/story_order.h"
#include "runtime/runtime.h"
#pragma warning(pop)

#include <intrin.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>
#include <map>
#include <memory>
#include <set>

namespace ks {
namespace {

constexpr const char* kProvider = "engine.story";

// ---- ViceHook, looked up by name (an older one lacks some of these) ---------------------------
template <class F>
F hook(const char* name) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    return vh ? reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(vh, name))) : nullptr;
}
using FlowRunFn = int (*)(const char*, char*, int);
using LabelGetFn = int (*)(uint32_t, char*, int);
using ObjectiveGetFn = int (*)(char*, int);
using ScriptListFn = int (*)(uint32_t*, uint32_t*, int);
using Watcher = void (*)(uint64_t, const uint64_t*, int, const uint64_t*);
using NativeWatchFn = BOOL (*)(uint64_t, Watcher);

unsigned guardRaw(void (*f)(void*), void* p) {
    __try {
        f(p);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return GetExceptionCode();
    }
}
template <class F>
unsigned guarded(F&& f) {
    return guardRaw([](void* p) { (*static_cast<F*>(p))(); }, &f);
}

// ---- Natives ----------------------------------------------------------------------------------
constexpr uint64_t kNatNameOfGuid = 0xFDE509DAE3D96C66ull;        // _GET_NAME_HASH_OF_GUID(guid) -> int
constexpr uint64_t kNatPositionOfGuid = 0x80FEFC7717285E68ull;    // _GET_TRANSFORM_POSITION_FROM_GUID(guid) -> vector3
constexpr uint64_t kNatUnlocked = 0x4EF42D5028285F5Full;          // _GET_IS_UNLOCKED_FOR_GUID(guid) -> bool
constexpr uint64_t kNatThreadGuid = 0x6FBAC3921B05138Full;        // _GET_SCRIPT_THREAD_GUID(threadId) -> guid
constexpr uint64_t kNatInstances = 0xAE754FE0CAE78C11ull;         // _GET_INSTANCE_ITEMS() -> int[]
constexpr uint64_t kNatInstanceGuid = 0xCF9E785D13044A44ull;      // _GET_INSTANCE_GUID(instance) -> guid
constexpr uint64_t kNatInstanceStatus = 0xC61CC6A37AB3C49Full;    // _GET_INSTANCE_ITEM_STATUS(instance) -> int
constexpr uint64_t kNatStateFlags = 0x9F423A432B425A7Full;        // _GET_STATE_FLAGS_OF_CONTENT_LOCATION(name) -> int
// What a mission's thread calls all the time, one or the other: which of them depends on the mission and on its stage (one
// that waits for the player to get into a car never asks for the time). Reached at any of these, the thread can be used.
constexpr uint64_t kOftenCalled[] = {
    0x582C0998B0981713ull,  // GET_GAME_TIMER
    0xD1F0E9882BD42914ull,  // DOES_ENTITY_EXIST
    0x6C660BB25792A0F9ull,  // GET_ENTITY_COORDS
    0x26A8372BB81C7A4Full,  // GET_PLAYER_INDEX
    0x9410969FAAADA3CBull,  // GET_ID_OF_THIS_THREAD
    0xEB31C3C7A18DFDD6ull,  // GET_FRAME_TIME
    0xDEFC528DB7C473ABull,  // _GET_GAME_TIMER_NON_SCALED_CLIPPED
    0xD86446245C11B5F8ull,  // IS_PED_IN_VEHICLE
    0xE2DA35F466854298ull,  // IS_PED_IN_ANY_VEHICLE
    0x79CD772A880E4147ull,  // GET_SCRIPT_TASK_STATUS
    0x20D007B80AB8D37Full,  // IS_SCREEN_FADED_OUT
    0x18AFB44582A4E077ull,  // IS_ENTITY_DEAD
};

// ---- Script objects ---------------------------------------------------------------------------
constexpr uint64_t kHeaderMask = 0x00FFFFFFFFFFFFFFull;  // object header: type record, high byte = the collector's bits
constexpr uint32_t kRecSize = 0x88, kRecIdentity = 0x10, kRecIndex = 0x1C, kRecProgram = 0x50;
constexpr uint32_t kProgHash = 0x10, kProgTypes = 0x30, kProgImportCount = 0x144, kProgImports = 0x148;
constexpr uint32_t kLib = 0x08D17348, kGamemodes = 0x17CA1D94;
constexpr uint32_t kBinderType = 20563, kExecutorType = 12027;  // in kLib (ViceHook, flow.cpp)
constexpr uint32_t kBehaviourType = 4883;                                          // in kGamemodes
constexpr uint64_t kBehaviourId = 0xC9B96DA99E566EC4ull, kHostId = 0xD1F215BADC44C898ull;
// How many results a content node takes: by the class of its data (ViceHook, flow.cpp).
struct ResultClass { uint32_t type; int results; };
constexpr ResultClass kResultClasses[] = {{1316, 1}, {2293, 2}, {537, 3}, {1430, 4}, {4424, 5}};
// The two frameworks a story beat is written in, missions and encounters: where the running object keeps its host, its
// stage and its phase, and the base class's functions (code offsets: the decompiler's func_ names are those). Both take
// (object, bool endScript, ...) for passing and leaving, and (object, uint choice) for what the pause menu chooses.
struct Frame { const char* kind; uint32_t lib, host, stage, phase, passed, leave, menu; };
constexpr Frame kFrames[] = {{"mission", 0xB63FE7D7, 0x80, 0x70, 0x74, 0x020055, 0x00B810, 0x018F01},
                             {"encounter", 0x0206057F, 0x68, 0x18, 0x1C, 0x02D1AF, 0x00F91D, 0x036135}};
constexpr uint32_t kObjFlags = 0x08;
constexpr uint32_t kHostRunner = 0x08, kRunnerFlags = 0x50, kRunnerMachine = 0x48, kMachineState = 0x10;
constexpr int kHostRunning = 8;  // the state in which the script's host takes a restart or an end
// What the menu function takes, for missions and encounters alike: the stage it is at again, the stage after it, the first.
constexpr uint32_t kOutcomePassed = 0xFD05B310, kChoiceRetry = 0x4C059837, kChoiceSkip = 0xE3F63A64, kChoiceRestart = 0xC9145053;

constexpr AdrOf kYoungSpace = adr::young_space;  // game image: pointer to the 2 MB young space
constexpr uint32_t kTlsThread = 0x1478, kThreadRoot = 0x20, kThreadState = 0x10;

uint64_t q64(uint64_t p) { uint64_t v = 0; readMem(p, &v, 8); return v; }
uint32_t q32(uint64_t p) { uint32_t v = 0; readMem(p, &v, 4); return v; }
uint8_t q8(uint64_t p) { uint8_t v = 0; readMem(p, &v, 1); return v; }

uint64_t recordOf(uint64_t obj) { return q64(obj) & kHeaderMask; }
uint64_t typeRecord(uint64_t prog, uint32_t index) { const uint64_t t = q64(prog + kProgTypes); return t ? t + uint64_t(kRecSize) * index : 0; }
// Is this address an object: its header a type record that sits where its own program says?
bool isObject(uint64_t obj) {
    const uint64_t rec = obj > 0x10000 && !(obj & 7) ? recordOf(obj) : 0, prog = rec ? q64(rec + kRecProgram) : 0;
    return prog && typeRecord(prog, q32(rec + kRecIndex)) == rec;
}
uint32_t programOf(uint64_t obj) { return q32(q64(recordOf(obj) + kRecProgram) + kProgHash); }

// The script thread that runs on this OS thread. The game's TLS slot is found once: the one whose block holds a VM
// thread with a table of functions inside the game's image and a program with imports.
std::atomic<int> g_slot{-1};
uint64_t blockAt(int slot) { return q64(__readgsqword(0x58) + uint64_t(slot) * 8); }
uint64_t scriptThreadIn(uint64_t block) {
    const uint64_t th = block ? q64(block + kTlsThread) : 0, base = gameBaseAddr(), vt = th ? q64(th) : 0;
    if (vt < base || vt >= base + b1794606036::kImageSize) return 0;
    const uint32_t imports = q32(q64(th + kThreadRoot) + kProgImportCount);
    return imports && imports < 4096 ? th : 0;
}
uint64_t scriptThread() {
    const int known = g_slot.load();
    if (known >= 0) return scriptThreadIn(blockAt(known));
    for (int s = 0; s < 128; ++s)
        if (const uint64_t th = scriptThreadIn(blockAt(s))) { g_slot = s; return th; }
    return 0;
}

// The program NAME among those PROG imports, 0 when it does not.
uint64_t importedBy(uint64_t prog, uint32_t name) {
    const uint64_t tab = q64(prog + kProgImports);
    for (uint32_t i = 0, n = std::min<uint32_t>(q32(prog + kProgImportCount), 512); tab && i < n; ++i)
        if (const uint64_t p = q64(tab + 24ull * i); p && q32(p + kProgHash) == name) return p;
    return 0;
}

// Which framework a class builds on: 0 missions, 1 encounters, -1 neither.
int frameOfClass(uint64_t rec) {
    const uint64_t id = q64(rec + kRecIdentity);
    if (std::binary_search(std::begin(kMissionClasses), std::end(kMissionClasses), id)) return 0;
    return std::binary_search(std::begin(kEncounterClasses), std::end(kEncounterClasses), id) ? 1 : -1;
}

// ---- The script heap --------------------------------------------------------------------------
// ViceHook says where the story's runner is; the allocation it lies in is the old space, where everything that lives
// longer than a moment ends up. Nothing found by a scan is kept without its header being looked at again.
struct Heap { uint64_t runner = 0, state = 0; std::string why; };
Heap storyRunner() {
    static Heap last;
    if (last.runner && isObject(last.runner) && q64(last.runner + 8) && isObject(q64(last.runner + 8)) && programOf(last.runner) == kLib) {
        last.state = q64(last.runner + 8);
        return last;
    }
    last = {};
    auto run = hook<FlowRunFn>("flowRun");
    if (!run) { last.why = "this ViceHook has no flowRun"; return last; }
    std::string out(4096, '\0');
    if (guarded([&] { run("", out.data(), int(out.size())); })) { last.why = "ViceHook's flow command faulted"; return last; }
    out.resize(std::strlen(out.c_str()));
    const size_t a = out.find("runner 0x"), b = out.find("state 0x", a == std::string::npos ? 0 : a);
    if (a == std::string::npos || b == std::string::npos) { last.why = "the story's runner was not found: " + out.substr(0, 200); return last; }
    last.runner = std::strtoull(out.c_str() + a + 9, nullptr, 16);
    last.state = std::strtoull(out.c_str() + b + 8, nullptr, 16);
    return last;
}
template <class F>
void scanHeap(uint64_t inside, F&& each) {
    MEMORY_BASIC_INFORMATION mi{};
    if (!VirtualQuery(reinterpret_cast<void*>(inside), &mi, sizeof mi)) return;
    static std::vector<uint64_t> buf;
    void* const alloc = mi.AllocationBase;
    uint64_t left = 1ull << 30;
    for (uint64_t at = reinterpret_cast<uint64_t>(alloc); left && VirtualQuery(reinterpret_cast<void*>(at), &mi, sizeof mi) && mi.AllocationBase == alloc; at += mi.RegionSize) {
        if (mi.State != MEM_COMMIT || !(mi.Protect & (PAGE_READWRITE | PAGE_EXECUTE_READWRITE))) continue;
        const uint64_t n = std::min<uint64_t>(mi.RegionSize, left);
        left -= n;
        buf.resize(size_t(n / 8));
        if (!readMem(at, buf.data(), size_t(n))) continue;
        for (size_t i = 0; i < buf.size(); ++i) each(at + i * 8, buf[i]);
    }
}

// Objects made a moment ago are in the young space until the next collection moves them: a mission that has just started
// is found there. The global that points at it is ViceHook's (patterns.cpp, young_space).
template <class F>
void scanBoth(uint64_t inside, F&& each) {
    scanHeap(inside, each);
    MEMORY_BASIC_INFORMATION old{}, young{};
    const uint64_t y = q64(gameBaseAddr() + kYoungSpace);
    if (y > 0x10000 && VirtualQuery(reinterpret_cast<void*>(inside), &old, sizeof old) && VirtualQuery(reinterpret_cast<void*>(y), &young, sizeof young) && young.State == MEM_COMMIT && young.AllocationBase != old.AllocationBase) scanHeap(y, each);
}

// ---- Dictionaries: {+0x10 entries, +0x18 count}; the entries {i32 hash (< 0 free), i32 next, key, value} -------
template <class F>
bool eachEntry(uint64_t dict, F&& each) {
    const uint64_t arr = q64(dict + 0x10);
    const int count = int(q32(dict + 0x18));
    const uint32_t size = q32(arr + 0x10);
    if (!dict || !arr || count < 0 || count > 100000 || size < 12 || size > 128) return false;
    std::vector<uint8_t> all(size_t(count) * size);
    if (count && !readMem(arr + 0x28, all.data(), all.size())) return false;
    for (int i = 0; i < count; ++i) {
        const uint8_t* e = all.data() + size_t(i) * size;
        int32_t hash;
        std::memcpy(&hash, e, 4);
        if (hash >= 0) each(e, size);
    }
    return true;
}
std::set<uint32_t> nodesOf(uint64_t state, uint32_t field) {
    std::set<uint32_t> out;
    eachEntry(q64(state + field), [&](const uint8_t* e, uint32_t) { uint32_t k; std::memcpy(&k, e + 8, 4); out.insert(k); });
    return out;
}

// ---- What a GUID is ---------------------------------------------------------------------------
struct Guid { uint64_t a = 0, b = 0; bool operator==(const Guid& o) const { return a == o.a && b == o.b; } bool any() const { return a || b; } };
std::string guidStr(Guid g) { return hex(g.a) + ":" + hex(g.b); }
uint32_t nameOf(Guid g) {
    const uint64_t a[2] = {g.a, g.b};
    int64_t v = 0;
    return g.any() && callInt(kNatNameOfGuid, a, 2, &v) ? uint32_t(v) : 0;
}
std::string titleOf(uint32_t name) {
    auto get = hook<LabelGetFn>("textLabelGet");
    char text[256] = {};
    if (!get || !name || guarded([&] { get(name, text, sizeof text); })) return {};
    return text;
}
Json guidJson(Guid g) {
    const uint64_t a[2] = {g.a, g.b};
    const uint32_t name = nameOf(g);
    const std::string title = titleOf(name);
    Vec3 at;
    bool unlocked = false;
    const bool haveAt = callVec3(kNatPositionOfGuid, a, 2, &at) && (at.x || at.y || at.z);
    const bool haveLock = callBool(kNatUnlocked, a, 2, &unlocked);
    // What the game keeps of a content by its name; a pass sets a flag in it (Discovery, state 7).
    const uint64_t n[1] = {name};
    int64_t flags = -1;
    const bool haveFlags = name && callInt(kNatStateFlags, n, 1, &flags);
    return Json::object().set("guid", guidStr(g)).set("stateFlags", haveFlags ? Json(double(flags)) : Json()).set("name", hex32(name)).set("title", title.empty() ? Json() : Json(title))
        .set("at", haveAt ? Json::array().push(double(at.x)).push(double(at.y)).push(double(at.z)) : Json())
        .set("unlocked", haveLock ? Json(unlocked) : Json());
}

// ---- The offered missions ---------------------------------------------------------------------
struct Offer { uint32_t node = 0; Guid guid; int results = 0; uint32_t result = 0; bool listening = false; };
std::vector<Offer> offers(const Heap& h, std::string& why) {
    std::vector<Offer> out;
    const uint64_t lib = q64(recordOf(h.runner) + kRecProgram), binderRec = typeRecord(lib, kBinderType), execRec = typeRecord(lib, kExecutorType);
    static uint64_t binder = 0;
    auto good = [&](uint64_t b) { return b && recordOf(b) == binderRec && q64(b + 8) == h.runner && recordOf(q64(b + 16)) == execRec; };
    if (!good(binder)) {
        binder = 0;
        std::vector<uint64_t> found;
        scanHeap(h.runner, [&](uint64_t at, uint64_t w) { if ((w & kHeaderMask) == binderRec) found.push_back(at); });
        for (uint64_t b : found) if (good(b)) binder = b;
    }
    if (!binder) { why = "the object that ties the story's nodes to their missions was not found"; return out; }
    const uint64_t dict = q64(q64(binder + 16) + 0x28);
    const uint32_t keyAt = q8(dict + 0x29), valueAt = q32(dict + 0x2C) & 0xFFFF;
    const bool read = eachEntry(dict, [&](const uint8_t* e, uint32_t size) {
        if (keyAt + 4 > size || valueAt + 16 > size) return;
        Offer o;
        uint64_t beh;
        std::memcpy(&o.node, e + keyAt, 4);
        std::memcpy(&beh, e + valueAt + 8, 8);
        const uint64_t rec = recordOf(beh), prog = q64(rec + kRecProgram);
        if (q32(prog + kProgHash) != kGamemodes || rec != typeRecord(prog, kBehaviourType) || q64(rec + kRecIdentity) != kBehaviourId) return;
        readMem(beh + 0x58, &o.guid, 16);
        o.result = q32(beh + 0x78);
        o.listening = q8(beh + 0x7E) == 1;
        const uint64_t data = recordOf(q64(beh + 0x70));
        for (const ResultClass& c : kResultClasses) if (data == typeRecord(prog, c.type)) o.results = c.results;
        out.push_back(o);
    });
    if (!read) why = "the table of the story's running nodes does not look as expected";
    return out;
}
Json offerJson(const Offer& o) {
    return guidJson(o.guid).set("node", hex32(o.node)).set("results", o.results).set("result", double(o.result)).set("waiting", o.listening);
}
bool storyAvailable(std::string* why) { return buildHas(GamePart::story, why); }
bool ready(Json& refusal) {
    std::string why;
    if (!storyAvailable(&why)) { refusal = envelope("unsupported", kProvider, "story", {}, {}, {}, why); return false; }
    return true;
}

// story.nodes: the offered missions, and how the asked-for nodes stand.
Json opNodes(const Json& req, int, uint64_t, std::string&) {
    Json no;
    if (!ready(no)) return no;
    const Heap h = storyRunner();
    if (!h.runner) return envelope("failed", kProvider, "story", {}, {}, {}, h.why + " (still loading, or a frame without the story's script: ask again)");
    const std::set<uint32_t> active = nodesOf(h.state, 0x18), done = nodesOf(h.state, 0x20);
    std::string why;
    Json list = Json::array(), asked = Json::object();
    for (const Offer& o : offers(h, why)) if (active.count(o.node)) list.push(offerJson(o));
    if (const Json* names = req.get("names"); names && names->isArr()) {
        Json flags = Json::object();
        for (const Json& x : names->a) {
            uint64_t v = 0;
            if (!x.isStr() || !parseCell(x.s, v)) continue;
            const uint64_t n[1] = {v & 0xFFFFFFFF};
            int64_t got = -1;
            flags.set(x.s.c_str(), callInt(kNatStateFlags, n, 1, &got) ? Json(double(got)) : Json());
        }
        asked.set("flags", std::move(flags));
    }
    if (const Json* want = req.get("nodes"); want && want->isArr())
        for (const Json& x : want->a) {
            uint64_t v = 0;
            if (x.isStr() && parseCell(x.s, v)) asked.set(x.s.c_str(), active.count(uint32_t(v)) ? "active" : done.count(uint32_t(v)) ? "done" : "not reached");
        }
    Json v = Json::object().set("missions", std::move(list)).set("active", double(active.size())).set("done", double(done.size())).set("ticking", q8(h.runner + 0x20) != 0).set("asked", std::move(asked));
    if (req.boolean("ids", false)) {
        Json a = Json::array(), d = Json::array();
        for (uint32_t n : active) a.push(hex32(n));
        for (uint32_t n : done) d.push(hex32(n));
        v.set("activeIds", std::move(a)).set("doneIds", std::move(d));
    }
    return envelope(why.empty() ? "verified" : "partial", kProvider, "story", std::move(v), Json::object().set("method", "the story graph's own tables"), {}, why);
}

// ---- What is running --------------------------------------------------------------------------
struct Mission { uint64_t at = 0; uint32_t script = 0, name = 0, node = 0; int frame = 0; };
uint64_t hostOf(const Mission& m) { return q64(m.at + kFrames[m.frame].host); }
int hostStateOf(const Mission& m) { return int(q32(q64(q64(hostOf(m) + kHostRunner) + kRunnerMachine) + kMachineState)); }
// The objects of the given scripts whose class is a mission's or an encounter's. Nothing is kept from one look to the
// next: the programs are unloaded and loaded again between missions, and their type records then lie elsewhere.
std::vector<Mission> missionObjects(const Heap& h, const std::set<uint32_t>& scripts, std::string& why) {
    std::vector<Mission> out;
    struct Known { uint64_t rec = 0; int frame = -1; };
    static std::vector<Known> known;  // direct-mapped, for this look only: a heap holds a few thousand classes over and over
    known.assign(1 << 14, {});
    const uint64_t near4g = recordOf(h.runner) >> 32;
    int hostless = 0;
    scanBoth(h.runner, [&](uint64_t at, uint64_t w) {
        const uint64_t rec = w & kHeaderMask;
        if ((rec & 7) || (rec >> 32) + 2 < near4g || (rec >> 32) > near4g + 2) return;
        Known& k = known[(rec >> 3) & (known.size() - 1)];
        if (k.rec != rec) k = {rec, typeRecord(q64(rec + kRecProgram), q32(rec + kRecIndex)) == rec ? frameOfClass(rec) : -1};
        if (k.frame < 0) return;
        Mission m;
        m.at = at, m.frame = k.frame, m.script = programOf(at);
        if (!scripts.count(m.script)) return;
        const uint64_t host = hostOf(m);
        if (isObject(host) && q64(recordOf(host) + kRecIdentity) == kHostId && isObject(q64(host + kHostRunner))) out.push_back(m);
        else ++hostless;
    });
    if (out.empty() && hostless) why = "a mission's object is there, but nothing drives it yet (or any more)";
    // One that ended a moment ago can still lie in the heap: the one its host still runs is the mission.
    if (out.size() > 1) std::stable_sort(out.begin(), out.end(), [](const Mission& a, const Mission& b) { return hostStateOf(a) == kHostRunning && hostStateOf(b) != kHostRunning; });
    std::set<uint32_t> seen;
    out.erase(std::remove_if(out.begin(), out.end(), [&](const Mission& m) { return !seen.insert(m.script).second; }), out.end());
    return out;
}
struct Thread { uint32_t id = 0, script = 0; Guid guid; };
std::vector<Thread> threads() {
    std::vector<Thread> out;
    auto list = hook<ScriptListFn>("scriptList");
    uint32_t ids[256] = {}, hashes[256] = {};
    int n = 0;
    if (!list || guarded([&] { n = list(ids, hashes, 256); })) return out;
    for (int i = 0; i < std::min(n, 256); ++i) {
        Thread t{ids[i], hashes[i], {}};
        const uint64_t a[1] = {ids[i]};
        Ent e;
        if (callEnt(kNatThreadGuid, a, 1, &e)) t.guid = {e.a, e.b};
        out.push_back(t);
    }
    return out;
}
Json missionJson(const Mission& m) {
    const uint64_t runner = q64(hostOf(m) + kHostRunner);
    // Missions answer their configuration from code and leave the field empty: the name is the content's own.
    const uint32_t name = m.name;
    const std::string title = titleOf(name);
    const int phase = int(q32(m.at + kFrames[m.frame].phase));
    return Json::object().set("script", hex32(m.script)).set("name", hex32(name)).set("title", title.empty() ? Json() : Json(title))
        .set("kind", kFrames[m.frame].kind).set("node", m.node ? Json(hex32(m.node)) : Json()).set("stage", hex32(q32(m.at + kFrames[m.frame].stage)))
        .set("phase", phase).set("flags", hex(q64(m.at + kObjFlags))).set("hostState", hostStateOf(m)).set("hostFlags", hex32(q32(runner + kRunnerFlags)));
}
std::string objectiveText() {
    auto get = hook<ObjectiveGetFn>("hudObjectiveGet");
    char text[1024] = {};
    int n = -1;
    if (!get || guarded([&] { n = get(text, sizeof text); }) || n < 0) return {};
    return text;
}
std::vector<Mission> runningMissions(const std::vector<Thread>& ts, std::string& why) {
    const Heap h = storyRunner();
    if (!h.runner) { why = h.why; return {}; }
    std::set<uint32_t> scripts;
    for (const Thread& t : ts) if (t.guid.any()) scripts.insert(t.script);
    if (scripts.empty()) return {};
    std::vector<Mission> out = missionObjects(h, scripts, why);
    std::string ignore;
    const std::vector<Offer> on = offers(h, ignore);  // the story node it belongs to: a shop or a street encounter has none
    for (Mission& m : out)
        for (const Thread& t : ts) {
            if (!t.guid.any() || t.script != m.script) continue;
            m.name = nameOf(t.guid);
            for (const Offer& o : on) if (o.guid == t.guid) m.node = o.node;
        }
    return out;
}
Json opRunning(const Json&, int, uint64_t, std::string&) {
    Json no;
    if (!ready(no)) return no;
    const std::vector<Thread> ts = threads();
    std::string why;
    Json content = Json::array(), missions = Json::array(), instances = Json::array();
    for (const Thread& t : ts)
        if (t.guid.any()) content.push(guidJson(t.guid).set("thread", double(t.id)).set("script", hex32(t.script)));
    for (const Mission& m : runningMissions(ts, why)) {
        Json j = missionJson(m);
        for (const Thread& t : ts) if (t.guid.any() && t.script == m.script) j.set("thread", double(t.id)).set("guid", guidStr(t.guid));
        missions.push(std::move(j));
    }
    // The instances of content the game holds, running or being loaded.
    uint64_t r[16] = {};
    if (hasNative(kNatInstances) && rawCall(kNatInstances, nullptr, 0, r) == 0 && r[0]) {
        const uint32_t n = q32(r[0] + 8);
        std::vector<uint32_t> ids(std::min<uint32_t>(n, 512));
        if (!ids.empty() && readMem(r[0] + 0x28, ids.data(), ids.size() * 4))
            for (uint32_t id : ids) {
                const uint64_t a[1] = {id};
                Ent g;
                int64_t status = -1;
                if (!callEnt(kNatInstanceGuid, a, 1, &g) || !g.valid()) continue;
                callInt(kNatInstanceStatus, a, 1, &status);
                instances.push(Json::object().set("id", double(id)).set("guid", guidStr({g.a, g.b})).set("name", hex32(nameOf({g.a, g.b}))).set("status", double(status)));
            }
    }
    return envelope(why.empty() ? "verified" : "partial", kProvider, "running",
                    Json::object().set("missions", std::move(missions)).set("content", std::move(content)).set("instances", std::move(instances)).set("objective", objectiveText()),
                    Json::object().set("method", "the running scripts' own objects"), {}, why);
}

// ---- Calling a function of the running mission, in its own thread ------------------------------
// script_call(thread, {offset, program}, argc, args, ret, retc): found by its first bytes (ViceHook's pattern).
struct FnRef { uint32_t offset, pad; uint64_t program; };
using ScriptCallFn = void (*)(void*, FnRef*, uint32_t, const uint64_t*, uint64_t*, uint32_t);
ScriptCallFn scriptCallAt() {
    static ScriptCallFn at = nullptr;
    static bool looked = false;
    if (looked) return at;
    looked = true;
    static const uint8_t head[] = {0x41, 0x57, 0x41, 0x56, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x30, 0x48, 0x8B, 0x41, 0x08, 0x48, 0x89, 0xCE};
    static const uint8_t tail[] = {0x4C, 0x89, 0xCB, 0x44, 0x89, 0xC5, 0x49, 0x89, 0xD6, 0x44, 0x8B, 0xB8, 0x48, 0x03, 0x00, 0x00};
    // Nine bytes between the two are a load a layer may have written a call of its own over.
    uint8_t code[sizeof head + 9 + sizeof tail] = {};
    const uint64_t from = gameBaseAddr() + adr::script_call;
    if (readMem(from, code, sizeof code) && !std::memcmp(code, head, sizeof head) && !std::memcmp(code + sizeof head + 9, tail, sizeof tail)) at = reinterpret_cast<ScriptCallFn>(from);
    return at;
}

struct Order {
    std::atomic<int> calls{0};  // of the watched natives, by any script, since the order was given
    OrderSlot slot;             // whose turn it is, and until when (story_order.h)
    Mission mission;
    uint32_t function = 0, argc = 0;
    uint64_t args[6] = {};
    unsigned fault = 0;
    int endState = -1;
    std::string why;
} g_order;
std::atomic<bool> g_scriptSuspect{false};  // a call faulted or did not return: the mission's thread can't be trusted

unsigned callInScript(uint64_t thread, FnRef* fn, uint32_t argc, const uint64_t* args, int* endState) {
    uint64_t ret[4] = {};
    volatile uint8_t was = 0;
    volatile bool saved = false;
    __try {
        auto* state = reinterpret_cast<uint8_t*>(thread + kThreadState);
        was = *state;
        saved = true;
        *state = 1;  // the VM runs a function only in this state; the script that is mid-native gets its own back
        scriptCallAt()(reinterpret_cast<void*>(thread), fn, argc, args, ret, 0);
        *endState = *state;
        *state = was;
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = GetExceptionCode();
        if (saved) __try { *reinterpret_cast<uint8_t*>(thread + kThreadState) = was; } __except (EXCEPTION_EXECUTE_HANDLER) {}
        return code;
    }
}
// Runs on whichever thread of the game's a script called the watched native on, right after the native. Only the
// mission's own script goes on: its root program carries the script's hash.
void onNative(uint64_t, const uint64_t*, int, const uint64_t*) {
    if (g_order.slot.stage.load(std::memory_order_acquire) != OrderSlot::kWaiting) return;
    ++g_order.calls;
    if (!g_order.slot.due(GetTickCount64())) return;
    const uint64_t th = scriptThread(), root = th ? q64(th + kThreadRoot) : 0;
    if (!root || q32(root + kProgHash) != g_order.mission.script) return;
    if (!g_order.slot.begin()) return;
    const uint64_t lib = importedBy(root, kFrames[g_order.mission.frame].lib);
    const uint64_t at = g_order.mission.at, host = hostOf(g_order.mission);
    if (!lib) g_order.why = "the mission's script does not use its framework's program";
    else if (!isObject(at) || programOf(at) != g_order.mission.script || q64(recordOf(host) + kRecIdentity) != kHostId) g_order.why = "the mission's object is no longer there";
    else {
        FnRef fn{g_order.function, 0, lib};
        g_order.fault = callInScript(th, &fn, g_order.argc, g_order.args, &g_order.endState);
        if (g_order.fault || g_order.endState != 2) g_scriptSuspect = true;
    }
    g_order.slot.end();
}

Json opAct(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Json no;
    if (!ready(no)) return no;
    const std::string action = req.str("action");
    if (action != "pass" && action != "leave" && action != "retry" && action != "skip" && action != "restart") { err = "story.act: action is pass, leave, retry, skip or restart"; return {}; }
    if (!req.boolean("confirm", false)) { err = "story.act changes the story: \"confirm\": true required"; return {}; }
    if (g_scriptSuspect) return envelope("failed", kProvider, action, {}, {}, {}, "an earlier call into a mission script went wrong in this session: restart the game first");
    if (!g_order.slot.vacant(GetTickCount64())) return envelope("failed", kProvider, action, {}, {}, {}, "another call into a mission is still under way");
    if (!scriptCallAt()) return envelope("unsupported", kProvider, action, {}, {}, {}, "the game's script_call was not found in this build");
    std::string why;
    const std::vector<Mission> ms = runningMissions(threads(), why);
    std::vector<Mission> fit;
    const std::string want = req.str("script");
    for (const Mission& m : ms) if (want.empty() || hex32(m.script) == want) fit.push_back(m);
    if (fit.size() != 1) return envelope("failed", kProvider, action, {}, {}, {}, fit.empty() ? "no story mission is running" + (why.empty() ? "" : ": " + why) : "more than one mission script is running: say which with script");
    const Json before = missionJson(fit[0]);
    if (int(before.num("hostState", -1)) != kHostRunning)
        return envelope("failed", kProvider, action, Json::object().set("mission", before), {}, {}, "the mission's script is loading or already ending: it takes no such call now");
    if (!storyCodeHolds(kFrames[fit[0].frame].lib, &why)) return envelope("unsupported", kProvider, action, {}, {}, {}, why);
    auto watch = hook<NativeWatchFn>("nativeWatch");
    int watched = 0;  // asked for again every time: the same watcher twice is one, and a reload forgets them
    if (watch) for (const uint64_t id : kOftenCalled) guarded([&] { watched += watch(id, &onNative) ? 1 : 0; });
    if (!watched) return envelope("unsupported", kProvider, action, {}, {}, {}, "the mission's thread could not be reached: ViceHook could watch none of the calls a mission makes");
    // Passing or skipping moves the story: from here on the game's saves wait. Giving up and going back do not move it.
    const bool moves = action == "pass" || action == "skip";
    const int change = moves ? storyWillChange("story." + action, std::clamp(req.num("afterMs", 0), 0.0, 60000.0)) : 0;
    if (moves && !change)
        return envelope("refused", kProvider, action, {}, {}, {}, "the game's saves can't be made to wait in this session, so the changed story would go into the save: nothing was done");
    g_order.calls = 0;
    const uint64_t self = fit[0].at, end = req.boolean("end", true) ? 1 : 0;
    g_order.mission = fit[0];
    g_order.fault = 0, g_order.endState = -1, g_order.why.clear();
    const Frame& fr = kFrames[g_order.mission.frame];
    const bool first = g_order.mission.frame == 0;
    const uint64_t result = uint64_t(req.num("result", 0));
    auto order = [](uint32_t fn, std::initializer_list<uint64_t> args) { g_order.function = fn, g_order.argc = uint32_t(args.size()); std::copy(args.begin(), args.end(), g_order.args); };
    if (action == "pass") first ? order(fr.passed, {self, end, result, kOutcomePassed}) : order(fr.passed, {self, end, 0, kOutcomePassed, result, 0});
    else if (action == "leave") first ? order(fr.leave, {self, end}) : order(fr.leave, {self, end, 0});
    else order(fr.menu, {self, action == "retry" ? kChoiceRetry : action == "skip" ? kChoiceSkip : kChoiceRestart});
    const double afterMs = std::clamp(req.num("afterMs", 0), 0.0, 60000.0), limitMs = std::clamp(req.num("limitMs", 6000), 0.0, 6000.0);
    const uint64_t serial = g_order.slot.give(GetTickCount64(), uint64_t(afterMs), uint64_t(limitMs));
    AsyncOp a;
    a.op = "story.act", a.provider = kProvider, a.target = action, a.connId = connId, a.connGen = connGen;
    const double until = nowMs() + afterMs + limitMs;
    // The client left or the operation was cancelled: what the mission's thread has not begun is not done any more.
    a.cleanup = [serial, change](AsyncOp&) { if (g_order.slot.leave(serial)) storyUnchanged(change); };
    a.step = [action, before, until, limitMs, serial, change](AsyncOp& me, double) {
        // The limit is the wall clock's and this operation's clock stands still in a pause: a newer order can have taken the
        // place of this one. What is there then is not this one's to report or to withdraw.
        const OrderSlot::Fate fate = g_order.slot.look(serial, nowMs() >= until);
        if (fate == OrderSlot::Fate::waits) return false;
        if (fate != OrderSlot::Fate::done) storyUnchanged(change);
        if (fate == OrderSlot::Fate::superseded) return finishOperation(me, envelope("timed_out", kProvider, action, {}, {}, {}, "its time ran out in a pause and a newer order took its place: this one was not carried out"));
        if (fate == OrderSlot::Fate::done) {
            Json v = Json::object().set("action", action).set("mission", before);
            if (!g_order.why.empty()) storyUnchanged(change);  // the function was not called at all
            if (!g_order.why.empty()) return finishOperation(me, envelope("failed", kProvider, action, std::move(v), {}, {}, g_order.why));
            if (g_order.fault) return finishOperation(me, envelope("failed", kProvider, action, std::move(v), {}, {}, "the mission's function faulted (" + hex32(g_order.fault) + "): restart the game"));
            if (g_order.endState != 2) return finishOperation(me, envelope("failed", kProvider, action, std::move(v), {}, {}, "the mission's function did not return (state " + std::to_string(g_order.endState) + "): restart the game"));
            return finishOperation(me, envelope("dispatched", kProvider, action, std::move(v), Json::object().set("method", "the mission's own function, in its own thread"), {}, "called: what came of it is read from the story afterwards"));
        }
        return finishOperation(me, envelope("timed_out", kProvider, action, {}, {}, {}, "the mission's script made none of the calls to hook onto in " + std::to_string(int(limitMs / 1000)) + " s (other scripts made " + std::to_string(g_order.calls.load()) + "): is the game paused?"));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}

void storyShutdown() { g_order.slot.stage = OrderSlot::kNone; }

// ---- A changed story and the save ------------------------------------------------------------
StoryLock g_lock;
constexpr const char* kLockVar = "AUTEUR_STORY_CHANGED";  // in this process's environment: the addon can be reloaded, the change stays
void lockWrite() {
    if (!g_lock.on()) { SetEnvironmentVariableA(kLockVar, nullptr); return; }
    char head[96];
    sprintf_s(head, "%lu %llx %llx %d ", GetCurrentProcessId(), g_lock.base, g_lock.runner, g_lock.differed ? 1 : 0);
    SetEnvironmentVariableA(kLockVar, (head + g_lock.changes.back().by).c_str());
}
void lockRead() {
    static bool read = false;
    if (read) return;
    read = true;
    char s[256] = {};
    const DWORD n = GetEnvironmentVariableA(kLockVar, s, sizeof s);
    if (!n || n >= sizeof s) return;
    unsigned long pid = 0;
    unsigned long long base = 0, runner = 0;
    int differed = 0, at = 0;
    // A game started from a game inherits the variable: the number of the process says whose it is.
    if (sscanf_s(s, "%lu %llx %llx %d %n", &pid, &base, &runner, &differed, &at) < 4 || pid != GetCurrentProcessId()) return;
    g_lock.touch(base, runner, at > 0 ? s + at : "", nowMs());
    g_lock.differed = differed != 0;
}
uint64_t storyMark(uint64_t* runner, bool* free) {
    std::string ignore;
    const Heap h = storyAvailable(&ignore) ? storyRunner() : Heap{};
    if (!h.runner) return 0;
    *runner = h.runner, *free = q8(h.runner + 0x20) != 0;
    const std::set<uint32_t> active = nodesOf(h.state, 0x18), done = nodesOf(h.state, 0x20);
    if (active.empty()) return 0;
    uint64_t m = 14695981039346656037ull;
    auto add = [&](uint32_t n) { for (int i = 0; i < 4; ++i) m = (m ^ ((n >> (8 * i)) & 0xFF)) * 1099511628211ull; };
    for (const uint32_t n : active) add(n);
    add(0);
    for (const uint32_t n : done) add(n);
    return m ? m : 1;
}

// story.contents: title, place and flags of any content by its GUID, offered now or not.
Json opContents(const Json& req, int, uint64_t, std::string& err) {
    Json no;
    if (!ready(no)) return no;
    const Json* list = req.get("guids");
    if (!list || !list->isArr() || list->a.size() > 400) { err = "story.contents: guids is a list of at most 400 \"0x..:0x..\""; return {}; }
    Json out = Json::array();
    for (const Json& x : list->a) {
        Ent e;
        if (!x.isStr() || !parseEntStr(x.s, e)) { err = "story.contents: \"" + (x.isStr() ? x.s : std::string("?")) + "\" is no GUID"; return {}; }
        out.push(guidJson({e.a, e.b}));
    }
    return envelope("verified", kProvider, "contents", Json::object().set("contents", std::move(out)), Json::object().set("method", "the game's own records of its contents"));
}

const OpModule kStory{kProvider, storyAvailable, {
    {"story.contents", opContents, "guids: up to 400", "the game's own records"},
    {"story.nodes", opNodes, "nodes?: node ids to say active, done or not reached; ids?: bool, every id", "the story graph's own tables"},
    {"story.running", opRunning, "", "the running scripts' own objects"},
    {"story.act", opAct, "action: pass | leave | retry | skip | restart; confirm: true; script?: hash; result?: 0..4; end?: bool; afterMs?: not before that long; limitMs?: and then within that long, 6000", "none: story.nodes and story.running show what came of it", true},
}, {nullptr, nullptr, storyShutdown}};

}  // namespace

int storyWillChange(const std::string& what, double inMs) {
    lockRead();
    auto hold = hook<uint32_t (*)(DWORD)>("holdGameSaves");
    uint32_t bits = 0xFFFFFFFFu;
    if (!hold || guarded([&] { bits = hold(60000); }) || bits == 0xFFFFFFFFu) return 0;  // hostsdk.cpp says it again in every frame
    uint64_t runner = 0;
    bool free = false;
    const uint64_t mark = storyMark(&runner, &free);
    const int change = g_lock.touch(mark, runner, what.substr(0, 80), nowMs() + inMs);
    lockWrite();
    return change;
}
void storyUnchanged(int change) {
    if (!change || !g_lock.on()) return;
    g_lock.undo(change);
    lockWrite();
}
bool storyUnsaved(std::string* by, double* forMs) {
    lockRead();
    if (!g_lock.on()) return false;
    if (by) *by = g_lock.changes.back().by;
    if (forMs) *forMs = std::max(0.0, nowMs() - g_lock.changes.back().at);
    return true;
}
void storyKept() {
    lockRead();
    g_lock.keep();
    lockWrite();
}
void storyLockFrame() {
    static double next = 0;
    if (!storyUnsaved() || nowMs() < next) return;
    next = nowMs() + 2000;
    uint64_t runner = 0;
    bool free = false;
    const uint64_t mark = storyMark(&runner, &free);
    const bool differed = g_lock.differed;
    if (g_lock.look(mark, runner, free, nowMs()) || differed != g_lock.differed) lockWrite();
}
}  // namespace ks
