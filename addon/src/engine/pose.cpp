// Auteur - a posed bone that everything follows: beard, hair, shadow and what a hand holds.
//
// Where ViceHook turns a bone (its pose.cpp): the game works a body's bones out from the values of its animation in one
// function, the pose pass, and ViceHook changes what that function fetches. The skeleton then has the new pose, and all that is
// drawn from the skeleton follows. But the values themselves stay as they were, and the game reads them elsewhere too,
// through functions that never come past the pass. Those saw the body as it stood without the change.
//
// Here the change is written into the values. pose_publish takes a person's values once the animation, the aiming and the
// feet on the ground are worked out, and hands them to all of that. The hook stands before it. The pass then finds the bone
// turned already, so ViceHook has to let go of it: each bone is put on by ViceHook first, and taken over in the frame after
// the hook has seen that person and the bone turns out to have a value of its own. When the hook sees the person no longer (another
// way of being animated, or off the screen) the bone goes back to ViceHook. So nothing is lost where this does not work.
//
// What it costs: no hook until somebody poses a bone; then, for everyone else, one look at a list of at most 64 addresses.
#include "engine/pose.h"

#include "engine/builds/b1794606036.h"
#include "engine/pools.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <atomic>
#include <memory>
#include <vector>

extern "C" IMAGE_DOS_HEADER __ImageBase;

namespace ks::pose {
namespace {

constexpr const char* kProvider = "engine.pose_early";
constexpr uint64_t kNatBoneIndex = 0x41A551CEC0BD72F7ull;  // GET_PED_BONE_INDEX(ped, tag): -1 for a bone it has not
constexpr int kMaxPeople = 64, kMaxParts = 48;
constexpr double kUnseenMs = 1000;                         // the hook saw nothing of a person for this long: back to ViceHook
constexpr int kUnseenTicks = 12;                           // and for so many game frames: someone far off has a new pose only in every sixth
// The skeleton: its parts' count and pointers, and how many bones they have. A part: its records, 0x50 bytes a bone, and their count.
constexpr uint32_t kPartCount = 0x14, kParts = 0x18, kBoneCount = 0x1D4, kPartRecords = 0x28, kPartBones = 0x6C, kRecord = 0x50;
constexpr uint32_t kTable = 0x20;                          // in what pose_slots gives: the table of places

struct Held : Bone {
    const float* record = nullptr;
    bool late = false, looked = false;
    bool seen = false;             // own is known
    float own[4]{0, 0, 0, 1};      // the rotation the animation gave, without the pose
};
struct Person {
    Ent ent{};
    void* entity = nullptr;
    void* body = nullptr;          // what the game animates; the hook is given this one
    uint64_t skeleton = 0, shape = 0, table = 0;
    int bones = 0;
    std::vector<Held> held;
    uint64_t runs = 0, ranAt = 0;  // the hook counts, the tick looks
    double seenMs = -1e9;
    int unseen = kUnseenTicks;     // game frames since
};
SRWLOCK g_lock = SRWLOCK_INIT;     // the people: the hook writes what it saw, so it takes it too, for a person in the list
std::vector<std::unique_ptr<Person>> g_people;
std::atomic<void*> g_keys[kMaxPeople]{};
constexpr int kMeasure = 1 << 16;
std::atomic<int> g_on{0};          // how many keys there are, and kMeasure
std::atomic<int> g_inside{0};
std::atomic<bool> g_fault{false};
std::atomic<uint64_t> g_calls{0}, g_ours{0}, g_ticks{0}, g_ourTicks{0};
int g_hook = 0;
std::string g_why;                 // why there is no hook

struct Lock { Lock() { AcquireSRWLockExclusive(&g_lock); } ~Lock() { ReleaseSRWLockExclusive(&g_lock); } };

template <class F> F host(const char* name) { return reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), name))); }
bool same(Ent a, Ent b) { return a.a == b.a && a.b == b.b; }

// ---- On the game's animation threads ----------------------------------------------------------------------------------

using Publish = uint64_t (*)(uint64_t* frame, void* body, void*, void*, void*, uint64_t, uint64_t, uint64_t, uint64_t, uint64_t);
Publish g_publish = nullptr;

// frame: the values, the layout they are in, and the store of tables made for it.
bool writeRaw(uint64_t* frame, Person* p) {
    __try {
        const uint64_t base = gameBaseAddr();
        const uint64_t skeleton = reinterpret_cast<uint64_t (*)(void*)>(base + adr::skeleton_of)(p->entity);
        // Another body than the one the bones were found in: the next tick finds them again.
        if (!skeleton || skeleton != p->skeleton || *reinterpret_cast<const int*>(skeleton + kBoneCount) != p->bones || !frame[0] || !frame[1] || !frame[2]) return true;
        uint64_t table = 0;
        reinterpret_cast<void (*)(uint64_t, uint64_t*, uint64_t, uint64_t)>(base + adr::pose_slots)(frame[2], &table, frame[1], skeleton);
        if (!table) return true;
        const auto* at = reinterpret_cast<const uint16_t*>(table + kTable);
        if (p->table != table) {
            for (Held& b : p->held) {
                b.able = 0;
                if (b.index >= 0 && b.record)
                    for (int part : {kRot, kMove, kScale}) if (own(at, p->bones, b.index, part)) b.able |= part;
            }
            p->table = table;
        }
        for (Held& b : p->held) {
            if (b.index < 0 || !b.record) continue;
            const int todo = needs(b) & b.early & b.able;
            for (int part : {kRot, kMove, kScale}) if (todo & part) write(reinterpret_cast<float*>(frame[0]), at, b.record, b, part);
            if (!(b.able & kRot)) continue;
            const float* v = reinterpret_cast<const float*>(frame[0]) + placeOf(at, b.index, kRot);
            std::memcpy(b.own, todo & kRot ? b.kept[0].was : unset(v) ? b.record : v, sizeof b.own);
            b.seen = true;
        }
        reinterpret_cast<void (*)(uint64_t*)>(base + adr::pose_slots_done)(&table);
        ++p->runs;
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
void write(uint64_t* frame, void* body) {
    Lock lock;
    for (auto& p : g_people)
        if (p->body == body) {
            if (!writeRaw(frame, p.get())) g_fault = true;
            return;
        }
}
uint64_t hkPublish(uint64_t* frame, void* body, void* a, void* b, void* c, uint64_t d, uint64_t e, uint64_t f, uint64_t g, uint64_t h) {
    if (const int on = g_on.load(std::memory_order_relaxed)) {
        const uint64_t from = on & kMeasure ? __rdtsc() : 0;
        ++g_inside;
        bool ours = false;
        for (int i = 0, n = on & (kMeasure - 1); i < n && !ours; ++i) ours = g_keys[i].load(std::memory_order_relaxed) == body;
        if (ours && body && frame && !g_fault) write(frame, body);
        --g_inside;
        if (from) {
            const uint64_t took = __rdtsc() - from;
            ++(ours ? g_ours : g_calls);
            (ours ? g_ourTicks : g_ticks) += took;
        }
    }
    return g_publish(frame, body, a, b, c, d, e, f, g, h);
}

// ---- On the script thread ------------------------------------------------------------------------------------------------

bool ready(std::string* why) {
    static int state = 0;
    if (simAdapter()) { if (why) *why = "the simulator animates nobody"; return false; }
    if (!state) state = buildHas(GamePart::pose_early, &g_why) ? 1 : -1;
    if (state > 0 && g_fault) g_why = "it faulted once in this game, so every pose is ViceHook's now";
    if (state < 0 || g_fault) { if (why) *why = g_why; return false; }
    return true;
}
bool hooked() {
    if (g_hook) return true;
    static double again = 0;
    if (!ready(nullptr) || realMs() < again) return false;
    again = realMs() + 5000;
    if (const auto install = host<int (*)(HMODULE, void*, void*, void**, const void*, int)>("hookInstall"))
        g_hook = install(reinterpret_cast<HMODULE>(&__ImageBase), reinterpret_cast<void*>(gameBaseAddr() + adr::pose_publish), reinterpret_cast<void*>(&hkPublish), reinterpret_cast<void**>(&g_publish), nullptr, 0);
    if (!g_hook) g_why = "ViceHook could not hook the place (ViceHook.log says why)";
    return g_hook != 0;
}

uint64_t callRaw(uint64_t rva, const void* a) {
    __try { return reinterpret_cast<uint64_t (*)(const void*)>(gameBaseAddr() + rva)(a); } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
void* entityOf(Ent e) {
    alignas(16) const uint64_t ref[2] = {e.a, e.b};
    return reinterpret_cast<void*>(callRaw(adr::entity_resolve, ref));
}

struct Parts { int n = 0, all = 0; uint64_t shape = 0; struct { uint64_t records; int bones; } at[kMaxParts]; };
// Every frame for every posed person, so it is one guard around plain reads.
bool partsOf(uint64_t skeleton, Parts& out) {
    if (!skeleton) return false;
    __try {
        const int count = *reinterpret_cast<const int*>(skeleton + kPartCount);
        if (count < 1 || count > kMaxParts) return false;
        out.shape = 0xCBF29CE484222325ull;
        for (int i = 0; i < count; ++i) {
            const uint64_t part = reinterpret_cast<const uint64_t*>(skeleton + kParts)[i];
            out.at[i].records = *reinterpret_cast<const uint64_t*>(part + kPartRecords);
            out.at[i].bones = *reinterpret_cast<const uint16_t*>(part + kPartBones);
            for (uint64_t v : {part, out.at[i].records, uint64_t(out.at[i].bones)}) out.shape = (out.shape ^ v) * 0x100000001B3ull;
        }
        out.n = count;
        out.all = *reinterpret_cast<const int*>(skeleton + kBoneCount);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
struct Found { int index = -1; const float* record = nullptr; };
Found find(Ent e, int tag, const Parts& parts) {
    uint64_t a[3] = {e.a, e.b, uint64_t(int64_t(tag))};
    int64_t at = -1;
    if (!callInt(kNatBoneIndex, a, 3, &at)) return {};
    int left = int(int32_t(at));
    if (left < 0) return {};
    for (int i = 0; i < parts.n; left -= parts.at[i++].bones)
        if (left < parts.at[i].bones) {
            const uint64_t record = parts.at[i].records + uint64_t(left) * kRecord;
            return parts.at[i].records && readable(record, kRecord) ? Found{int(int32_t(at)), reinterpret_cast<const float*>(record)} : Found{};
        }
    return {};
}
// Looks a person up again. false: gone.
bool look(Person& p) {
    void* entity = entityOf(p.ent);
    if (!entity) return false;
    Parts parts;
    void* body = reinterpret_cast<void*>(callRaw(adr::body_of, entity));
    const uint64_t skeleton = callRaw(adr::skeleton_of, entity);
    const bool read = partsOf(skeleton, parts);
    const bool other = !read || skeleton != p.skeleton || parts.shape != p.shape;
    // The natives are asked before the lock: they take one of the game's, and its animation may wait for ours.
    std::vector<Found> found(p.held.size());
    bool more = false;
    if (read)
        for (size_t i = 0; i < found.size(); ++i)
            if (other || !p.held[i].looked) found[i] = find(p.ent, p.held[i].tag, parts), more = true;
    Lock lock;
    p.entity = entity;
    p.body = body;
    if (!other && !more) return true;
    p.skeleton = read ? skeleton : 0, p.shape = read ? parts.shape : 0, p.bones = read ? parts.all : 0, p.table = 0;
    for (size_t i = 0; i < found.size(); ++i) {
        Held& b = p.held[i];
        if (!other && b.looked) continue;
        b.index = found[i].index, b.record = found[i].record, b.able = 0, b.looked = read, b.seen = false;
        for (Kept& k : b.kept) k = Kept{};
    }
    return true;
}
void keys() {  // the lock is held
    const int n = int(g_people.size());
    for (int i = 0; i < kMaxPeople; ++i) g_keys[i] = i < n ? g_people[size_t(i)]->body : nullptr;
    g_on = n | (g_on & kMeasure);
}
bool lateSet(Ent e, const Held& b, int parts) {
    const auto rot = host<BOOL (*)(uint64_t*, int, float, float, float)>("pedBoneRotationSet");
    const auto xf = host<BOOL (*)(uint64_t*, int, float, float, float, float, float, float)>("pedBoneTransformSet");
    uint64_t ref[2] = {e.a, e.b};
    BOOL ok = TRUE;
    __try {
        if (parts & kRot) ok = rot && rot(ref, b.tag, b.deg[0], b.deg[1], b.deg[2]);
        ref[0] = e.a, ref[1] = e.b;
        if (parts & kXform) ok = xf && xf(ref, b.tag, b.move[0], b.move[1], b.move[2], b.scale[0], b.scale[1], b.scale[2]) && ok;
    } __except (EXCEPTION_EXECUTE_HANDLER) { ok = FALSE; }
    return ok != FALSE;
}
void lateClear(Ent e, int tag, int parts) {
    const auto rot = host<void (*)(uint64_t*, int)>("pedBoneRotationClear");
    const auto xf = host<void (*)(uint64_t*, int)>("pedBoneTransformClear");
    uint64_t ref[2] = {e.a, e.b};
    __try {
        if ((parts & kRot) && rot) rot(ref, tag);
        ref[0] = e.a, ref[1] = e.b;
        if ((parts & kXform) && xf) xf(ref, tag);
    } __except (EXCEPTION_EXECUTE_HANDLER) {}
}
// Who puts each part on: us when the hook sees this person and every value it needs is the bone's own. Both changes are
// made between two frames' animation, so no frame has the pose twice or not at all.
bool sees(const Person& p) { return g_hook && !g_fault && (nowMs() - p.seenMs < kUnseenMs || p.unseen < kUnseenTicks); }
void settle(Person& p) {
    const bool seen = sees(p);
    for (Held& b : p.held) {
        int want = 0, had = 0;
        {
            Lock lock;
            const int need = needs(b);
            if (seen && !b.late && b.index >= 0 && p.table) {
                if ((b.parts & kRot) && (b.able & kRot)) want |= kRot;
                if ((b.parts & kXform) && (need & kXform & ~b.able) == 0) want |= kXform;
            }
            had = b.early;
            b.early = want;
        }
        if (const int gone = had & ~want & b.parts) lateSet(p.ent, b, gone);
        if (const int ours = want & ~had) lateClear(p.ent, b.tag, ours);
    }
}

Person* personOf(Ent e) {
    for (auto& p : g_people) if (same(p->ent, e)) return p.get();
    return nullptr;
}

void tick(double) {
    if (g_people.empty()) return;
    for (size_t i = 0; i < g_people.size();) {
        Person& p = *g_people[i];
        if (p.held.empty() || !look(p)) {
            Lock lock;
            g_people.erase(g_people.begin() + ptrdiff_t(i));
            keys();
            continue;
        }
        {
            Lock lock;
            if (p.runs != p.ranAt) p.ranAt = p.runs, p.seenMs = nowMs(), p.unseen = 0;
            else if (p.unseen < kUnseenTicks) ++p.unseen;
        }
        settle(p);
        ++i;
    }
    Lock lock;
    keys();
}
void shutdown() {
    { Lock lock; g_people.clear(); keys(); g_on = 0; }
    if (!g_hook) return;
    if (const auto remove = host<BOOL (*)(int)>("hookRemove")) remove(g_hook);
    g_hook = 0;
    for (int i = 0; i < 100 && g_inside; ++i) Sleep(10);
    Sleep(30);  // for a thread at the first or last instructions, where it is not counted
}

Json opHeld(const Json& req, int, uint64_t, std::string& err) {
    Ent e{};
    if (req.has("entity") && !parseEntStr(req.str("entity"), e)) { err = "entity: a person's handle"; return {}; }
    if (req.has("measure")) {
        g_calls = g_ours = g_ticks = g_ourTicks = 0;
        if (req.boolean("measure", false)) { hooked(); g_on |= kMeasure; } else g_on &= ~kMeasure;
    }
    Json people = Json::array();
    std::string why;
    ready(&why);
    if (why.empty() && !g_hook) why = g_why;
    Lock lock;
    for (const auto& p : g_people) {
        if (e.valid() && !same(p->ent, e)) continue;
        Json bones = Json::array();
        for (const Held& b : p->held)
            bones.push(Json::object().set("tag", b.tag).set("index", b.index).set("early", (b.parts & ~b.early) == 0).set("rot", (b.early & kRot) != 0).set("move", (b.early & kXform) != 0).set("able", b.able));
        people.push(Json::object().set("entity", entStr(p->ent)).set("frames", double(p->runs)).set("bones", std::move(bones)));
    }
    Json v = Json::object().set("hooked", g_hook != 0).set("people", std::move(people));
    if (g_on & kMeasure) {
        LARGE_INTEGER f;
        QueryPerformanceFrequency(&f);
        v.set("others", Json::object().set("calls", double(g_calls)).set("ticks", double(g_ticks))).set("posed", Json::object().set("calls", double(g_ours)).set("ticks", double(g_ourTicks)));
    }
    if (!why.empty()) v.set("why", why);
    return envelope("verified", kProvider, e.valid() ? entStr(e) : "", std::move(v), Json::object().set("method", "the list the hook works from"));
}

const OpModule kPose{kProvider, nullptr, {
    {"pose.held", opHeld, "entity?: one person (else everyone posed); measure?: true counts what the hook takes, false stops", "which bones are posed, and who puts each on: early (in the animation's values) or ViceHook (in the skeleton)", false},
}, OpHooks{tick, nullptr, shutdown}};

}  // namespace

int early(Ent e, int tag) {
    const Person* p = personOf(e);
    if (p) for (const Held& b : p->held) if (b.tag == tag) return b.early;
    return 0;
}
bool bare(Ent e, int tag, float* q) {
    Lock lock;
    const Person* p = personOf(e);
    if (p && sees(*p)) for (const Held& b : p->held) if (b.tag == tag && b.seen) { std::memcpy(q, b.own, sizeof b.own); return true; }
    return false;
}
bool good(int parts, const float* deg, const float* move, const float* scale) {
    for (int i = 0; i < 3; ++i) {
        if ((parts & kRot) && !std::isfinite(deg[i])) return false;
        if ((parts & kXform) && !(std::fabs(move[i]) <= 1.0f && scale[i] >= 0.1f && scale[i] <= 4.0f)) return false;
    }
    return true;
}
void hold(Ent e, int tag, int parts, const float* deg, const float* move, const float* scale, bool late) {
    if (!hooked()) return;
    Person* p = personOf(e);
    if (!p) {
        if (g_people.size() >= size_t(kMaxPeople)) return;  // more than that stay ViceHook's
        auto made = std::make_unique<Person>();
        made->ent = e;
        Lock lock;
        g_people.push_back(std::move(made));
        p = g_people.back().get();
    }
    {
        Lock lock;
        Held* b = nullptr;
        for (Held& x : p->held) if (x.tag == tag) b = &x;
        if (!b) {
            p->held.push_back({});
            b = &p->held.back();
            b->tag = tag;  // look() finds it
        }
        if (parts & kRot) { std::memcpy(b->deg, deg, sizeof b->deg); turn(b->deg, b->q); }
        if (parts & kXform) std::memcpy(b->move, move, sizeof b->move), std::memcpy(b->scale, scale, sizeof b->scale);
        b->parts |= parts;
        b->late = late;
    }
}
void held(Ent e) {
    Person* p = personOf(e);
    if (!p || !look(*p)) return;
    settle(*p);
    Lock lock;
    keys();
}
void drop(Ent e, int tag) {
    Lock lock;
    Person* p = personOf(e);
    if (!p) return;
    if (tag) p->held.erase(std::remove_if(p->held.begin(), p->held.end(), [&](const Held& b) { return b.tag == tag; }), p->held.end());
    else p->held.clear();
}

}  // namespace ks::pose
