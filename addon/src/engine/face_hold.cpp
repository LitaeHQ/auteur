// Auteur - a face held at any moment: face.hold, face.free, face.channels.
//
// A face clip of the game runs by itself: there is nothing to stop or set. But what it gives is numbers, one or two for each
// channel of the face (jaw, eyelids, brows). Mood, clips, speech and blinks are put together in them, and then worker jobs make the
// bones of the face out of them (expressions_job). Before such a job they are replaced: by what a clip gives at a time of our
// choice, asked of the game's own function for that (clip_pose), by single values, or by the values the face had. As it is the last
// word before the face is made, nothing the game adds comes over it, and with nothing written the face is the game's again.
// Where the finished animation is handed on (pose_publish, pose.cpp) is too late: the bones are made, and the channels empty.
//
// The clip is worked out into a copy, and only channels of the face are taken from it: some face clips turn the head as well.
//
// The eyeballs are bones, and no job turns them: what looks about for a person writes their rotation into the same values, and the same
// turn into the two eye channels, which only the lids follow. In 50 readings of one person looking about the eyeball was the channel times
// 40 degrees to the side and 30 up, within 0.05 degrees in nine of ten. So the eyeball is written as well, from the channel the face is made of.
#include "engine/builds/b1794606036.h"
#include "engine/face_hold.h"
#include "engine/posetable.h"
#include "runtime/camera_director.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <atomic>
#include <filesystem>
#include <fstream>
#include <memory>

extern "C" IMAGE_DOS_HEADER __ImageBase;

namespace ks {
namespace {

namespace nat = b1794606036::nat;

constexpr const char* kProvider = "engine.face_hold";
constexpr uint64_t kNatFrameTime = 0xEB31C3C7A18DFDD6ull;  // GET_FRAME_TIME
constexpr uint64_t kNatSeenFrom = 0xD3651963B68394E5ull;   // GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS
constexpr uint64_t kNatBoneIndex = 0x41A551CEC0BD72F7ull;  // GET_PED_BONE_INDEX(ped, tag): -1 for a bone it has not
constexpr uint64_t kNatBoneAt = 0xCB97E35A7D305AF1ull;     // GET_WORLD_POSITION_OF_ENTITY_BONE(entity, the bone's number)
constexpr uint32_t kFaceKind = 0x364D3BDB;                 // a channel of a face, among the kinds of value an animation has
constexpr uint32_t kFramesToWait = 6;                      // so long a face in the picture never takes
constexpr int kMaxPeople = 32, kMaxChannels = 256, kMaxBytes = 0x10000;
constexpr uint32_t kClipSeconds = 0x78, kClipHolders = 0x10;

// The layout of an animation's values: its tracks, how many, and the size of the values in bytes.
struct Track { uint32_t name, kind; uint16_t type, place; };
static_assert(sizeof(Track) == 12);
constexpr uint32_t kLayoutSignature = 0x28, kLayoutCount = 0x30, kLayoutBytes = 0x34;
// The job: numbers of 8 bytes in it, and the way from it to the body whose drivers it works out.
constexpr int kJobValues = 5, kJobLayout = 6, kJobRun = 13;
constexpr int64_t kRunOwner = 0x98 - 0xB0;
constexpr uint32_t kSkeletonBones = 0x1D4, kSkeletonNow = 0x1D8;   // how many, and which of its sets of matrices is the newest
constexpr uint32_t kOwnerStore = 0xA8, kOwnerBody = 0xB0;
constexpr uint32_t kTable = 0x20;                          // in what pose_slots gives: the table of places
// The eyeballs, left and right: their tags, and how far one turns for a value of 1 of its channel. At rest it has no rotation of its own;
// its axes are x to their left, y up, z forward.
constexpr int kEyeballs[2] = {6354, 7890};
constexpr double kEyeSidewaysDeg = 40, kEyeUpDeg = 30, kDeg = 180 / 3.14159265358979;

enum Base { kLive, kRest, kStill };                        // what a channel shows that nothing else sets: the game's value, 0, the value it had
struct Channel { uint32_t name = 0; int n = 0; float v[4]{}; };
struct Seen { uint32_t name = 0; uint16_t type = 0, place = 0; int n = 0; bool ours = false; float was[4]{}, now[4]{}; };
// Values over time of one's own, evenly spread: a mouth that speaks. For each channel how much of it shows (0 to 1), then its numbers.
struct Curve {
    std::vector<Channel> channels;                         // v is not used
    std::vector<float> values;
    int frames = 0, row = 0;
    float fps = 0, time = 0, rate = 0;
    bool loop = false, leaves = false;                     // leaves: gone at its end, and the hold with it when nothing else is held
    int sound = 0;                                         // its time is where this sound is
    float soundRate = 0;
    bool sounded = false;
    float seconds() const { return fps > 0 ? float(frames - 1) / fps : 0; }
};
// What the eyes look at. Worked out anew every frame, as the head and the target move; how far each eye turns goes in like any channel.
struct Gaze {
    enum To { kNone, kPoint, kThing, kCamera } to = kNone;
    Ent thing{};
    int bone = -1, head = -1;                              // the bone of the thing that is looked at, and the one of the head that looks
    Vec3 at{};                                             // the point, or what is added to the thing's place
    float turned[2][2]{};                                  // left and right eye: to their left and up, as the channels have it
    float shown[2][2]{};                                   // what the last frame's face had there
    double off[2][2]{};                                    // how far (degrees) an eye at rest is from straight ahead of the head bone: some have 1.4
    bool sees = false, wide = false;                       // wide: the target is more to the side than eyes turn
};
struct Hold { uint32_t dict = 0; uint8_t loaded = 0, pad[3] = {}; };
struct Held {
    Ent ent{};
    void* body = nullptr;
    void* entity = nullptr;
    uint64_t skeleton = 0, table = 0;
    int bones = 0, eyeballs[2] = {-1, -1}, places[2] = {-1, -1};  // their numbers in the skeleton, and where `table` has their rotation
    int connId = -1;
    uint64_t connGen = 0;
    bool writes = false;                                   // false: only looked at
    Base base = kLive;
    uint32_t dict = 0, name = 0;
    uint64_t clip = 0;
    Hold hold;
    float seconds = 0, time = 0, rate = 0;
    bool loop = false;
    std::vector<Channel> set, still;
    std::unique_ptr<Curve> curve;
    Gaze gaze;
    bool keep = false;                                     // take the values of the next frame as `still`
    float weight = 1, goal = 1, perSecond = 0;             // how much of the face is ours, and how fast that changes
    bool going = false;
    int count = 0;
    Seen seen[kMaxChannels];
    int fromClip = 0;
    std::vector<Channel> gave;                             // what the clip gives at gaveAt
    uint64_t gaveClip = 0;
    float gaveAt = -1;
    uint64_t runs = 0;                                     // frames the game worked this face out in
    uint32_t lastTick = 0;
    float madeClip = -1, madeCurve = -1, madeWeight = 0;   // the moment the last frame's face was made of
    uint32_t setTick = 0;                                  // since when a film asks for this moment
    double watchedMs = 0;
};
SRWLOCK g_lock = SRWLOCK_INIT;
struct Lock { Lock() { AcquireSRWLockExclusive(&g_lock); } ~Lock() { ReleaseSRWLockExclusive(&g_lock); } };
std::vector<std::unique_ptr<Held>> g_held;
std::atomic<int> g_count{0};
std::atomic<bool> g_fault{false};
std::atomic<uint32_t> g_tick{1};
int g_hook = 0;
template <class F> F host(const char* name) { return reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), name))); }

const uint32_t kEyes[2] = {joaat("face_l_eye"), joaat("face_r_eye")};
int numbersOf(uint16_t type) { switch (type & 0xFF) { case 0: return 3; case 1: return 4; case 3: return 2; default: return 1; } }

// ---- On the game's worker threads ----------------------------------------------------------------------------------------
// An animation's values, as the game's functions take them.
struct Frame { uint64_t values, layout, store, pad[2], signature; uint32_t one, count, bytes, rest; };
static_assert(sizeof(Frame) == 0x40);

// What the clip gives each channel at its time. Worked out once for a moment: the drivers of one body run in several jobs a frame.
void clipRaw(Held& h, const Frame& frame, int n, uint8_t* room) {
    if (h.gaveClip == h.clip && h.gaveAt == h.time && int(h.gave.size()) == n && h.gave[size_t(n) - 1].name == h.seen[n - 1].name) return;
    constexpr uint32_t kNot = 0x7FC0FACE;                  // no number: what the clip leaves alone
    float* values = reinterpret_cast<float*>(room);
    std::memcpy(room, reinterpret_cast<const void*>(frame.values), frame.bytes);
    for (int i = 0; i < n; ++i) for (int k = 0; k < h.seen[i].n; ++k) std::memcpy(values + h.seen[i].place + k, &kNot, 4);
    alignas(16) Frame own = frame;
    own.values = reinterpret_cast<uint64_t>(room);
    reinterpret_cast<void (*)(uint64_t, Frame*, float)>(gameBaseAddr() + adr::clip_pose)(h.clip, &own, h.time);
    h.gave.resize(size_t(n));
    h.fromClip = 0;
    for (int i = 0; i < n; ++i) {
        const Seen& s = h.seen[i];
        Channel& c = h.gave[size_t(i)];
        uint32_t bits = 0;
        std::memcpy(&bits, values + s.place, 4);
        c.name = s.name, c.n = bits == kNot ? 0 : s.n;
        std::memcpy(c.v, values + s.place, size_t(s.n) * 4);
        h.fromClip += c.n > 0;
    }
    h.gaveClip = h.clip, h.gaveAt = h.time;
}
bool writeRaw(const Frame& frame, Held& h, uint8_t* room) {
    float* values = reinterpret_cast<float*>(frame.values);
    const auto* tracks = *reinterpret_cast<const Track* const*>(frame.layout);
    if (!tracks || !frame.count || frame.count > 0x4000 || frame.bytes > kMaxBytes) return false;
    // A layout with channels nobody gave a value is not the one a face is made of.
    int n = 0;
    bool given = false;
    for (uint32_t i = 0; i < frame.count && n < kMaxChannels; ++i) {
        if (tracks[i].kind != kFaceKind || (uint32_t(tracks[i].place) + numbersOf(tracks[i].type)) * 4 > frame.bytes) continue;
        given |= std::isfinite(values[tracks[i].place]) != 0;
        ++n;
    }
    if (!given) return false;
    // The game copies values from one layout to the next within a frame: what is ours there already does not count as the game's.
    const bool still = h.keep;
    if (still) h.still.clear();
    int at = 0;
    for (uint32_t i = 0; i < frame.count && at < n; ++i) {
        const Track& t = tracks[i];
        if (t.kind != kFaceKind || (uint32_t(t.place) + numbersOf(t.type)) * 4 > frame.bytes) continue;
        Seen& s = h.seen[at++];
        const bool same = s.name == t.name && s.ours && !std::memcmp(s.now, values + t.place, size_t(numbersOf(t.type)) * 4);
        if (still) {
            Channel c;
            c.name = t.name, c.n = numbersOf(t.type);
            std::memcpy(c.v, s.name == t.name && s.ours ? s.now : values + t.place, size_t(c.n) * 4);
            h.still.push_back(c);
        }
        s.name = t.name, s.type = t.type, s.place = t.place, s.n = numbersOf(t.type);
        if (!same) std::memcpy(s.was, values + s.place, size_t(s.n) * 4);
        std::memcpy(s.now, values + s.place, size_t(s.n) * 4);
        s.ours = false;
    }
    h.count = n, h.keep = false;
    if (h.lastTick != g_tick) h.lastTick = g_tick, ++h.runs;
    if (!h.writes) return false;
    if (h.clip) clipRaw(h, frame, n, room);
    const Curve* curve = h.curve.get();
    const float* rowA = nullptr;
    const float* rowB = nullptr;
    float between = 0;
    if (curve && curve->frames > 1) {
        const float place = std::clamp(curve->time * curve->fps, 0.0f, float(curve->frames - 1));
        const int first = std::min(int(place), curve->frames - 2);
        rowA = curve->values.data() + size_t(first) * curve->row, rowB = rowA + curve->row, between = place - float(first);
    }
    for (int i = 0; i < n; ++i) {
        Seen& s = h.seen[i];
        // A value nobody gave is no number: the game takes it for none. In the way there it counts as at rest.
        float to[4], from[4];
        for (int k = 0; k < 4; ++k) from[k] = to[k] = std::isfinite(s.was[k]) ? s.was[k] : 0;
        bool set = std::isfinite(s.was[0]) != 0;
        if (h.base == kRest) std::memset(to, 0, sizeof to), set = true;
        else if (h.base == kStill && size_t(i) < h.still.size() && h.still[size_t(i)].name == s.name && std::isfinite(h.still[size_t(i)].v[0])) std::memcpy(to, h.still[size_t(i)].v, sizeof to), set = true;
        if (h.clip && h.gave[size_t(i)].n) std::memcpy(to, h.gave[size_t(i)].v, sizeof to), set = true;
        if (rowA) {
            int place = 0;
            const auto mixed = [&](int k) { return rowA[place + k] + (rowB[place + k] - rowA[place + k]) * between; };
            for (const Channel& c : curve->channels) {
                const float shows = c.name == s.name ? std::clamp(mixed(0), 0.0f, 1.0f) : 0;
                if (shows > 0) { set = true; for (int k = 0; k < std::min(c.n, s.n); ++k) to[k] += (mixed(1 + k) - to[k]) * shows; }
                place += c.n + 1;
            }
        }
        if (h.gaze.sees) for (int eye = 0; eye < 2; ++eye) if (s.name == kEyes[eye]) std::memcpy(to, h.gaze.turned[eye], sizeof(float) * size_t(std::min(2, s.n))), set = true;
        for (const Channel& c : h.set) if (c.name == s.name) std::memcpy(to, c.v, size_t(std::min(c.n, s.n)) * 4), set = true;
        if (!set) continue;
        for (int k = 0; k < s.n; ++k) {
            if (!std::isfinite(to[k])) to[k] = from[k];
            s.now[k] = from[k] + (to[k] - from[k]) * h.weight;
            values[s.place + k] = s.now[k];
        }
        s.ours = true;
    }
    h.madeClip = h.clip ? h.time : -1, h.madeCurve = rowA ? curve->time : -1, h.madeWeight = h.weight;
    return true;
}
// The eyeballs, after the channels: each stands as its channel says.
void eyeballsRaw(const Frame& frame, Held& h) {
    if (h.eyeballs[0] < 0 || h.eyeballs[1] < 0 || !h.entity || !frame.store) return;
    const uint64_t base = gameBaseAddr(), skeleton = reinterpret_cast<uint64_t (*)(void*)>(base + adr::skeleton_of)(h.entity);
    // Another body than the one the bones were found in: the next tick finds them again.
    if (!skeleton || skeleton != h.skeleton || *reinterpret_cast<const int*>(skeleton + kSkeletonBones) != h.bones) return;
    uint64_t table = 0;
    reinterpret_cast<void (*)(uint64_t, uint64_t*, uint64_t, uint64_t)>(base + adr::pose_slots)(frame.store, &table, frame.layout, skeleton);
    if (!table) return;
    const auto* at = reinterpret_cast<const uint16_t*>(table + kTable);
    for (int eye = 0; eye < 2; ++eye) {
        if (h.table != table) h.places[eye] = pose::own(at, h.bones, h.eyeballs[eye], pose::kRot) ? pose::placeOf(at, h.eyeballs[eye], pose::kRot) : -1;
        if (h.places[eye] < 0 || uint32_t(h.places[eye] + 4) * 4 > frame.bytes) continue;
        for (int i = 0; i < h.count; ++i) {
            const Seen& s = h.seen[i];
            if (s.name != kEyes[eye] || !s.ours || !std::isfinite(s.now[0]) || !std::isfinite(s.now[1])) continue;
            // The shortest way from straight ahead, as the game turns them: never about the line of sight.
            const double yaw = s.now[0] * kEyeSidewaysDeg / kDeg, up = s.now[1] * kEyeUpDeg / kDeg;
            const double x = std::sin(yaw) * std::cos(up), y = std::sin(up), z = 1 + std::cos(yaw) * std::cos(up), len = std::sqrt(x * x + y * y + z * z);
            const float q[4] = {float(-y / len), float(x / len), 0, float(z / len)};
            std::memcpy(reinterpret_cast<float*>(frame.values) + h.places[eye], q, sizeof q);
        }
    }
    h.table = table;
    reinterpret_cast<void (*)(uint64_t*)>(base + adr::pose_slots_done)(&table);
}
bool jobRaw(const uint64_t* job, uint8_t* room) {
    __try {
        const uint64_t owner = *reinterpret_cast<const uint64_t*>(job[kJobRun] + kRunOwner);
        const void* body = owner ? *reinterpret_cast<void* const*>(owner + kOwnerBody) : nullptr;
        if (!body) return true;
        Held* h = nullptr;
        for (auto& x : g_held) if (x->body == body) { h = x.get(); break; }
        Frame frame{};
        frame.values = job[kJobValues], frame.layout = job[kJobLayout];
        if (!h || !frame.values || !frame.layout) return true;
        frame.store = *reinterpret_cast<const uint64_t*>(owner + kOwnerStore), frame.signature = *reinterpret_cast<const uint64_t*>(frame.layout + kLayoutSignature);
        frame.one = 1, frame.count = *reinterpret_cast<const uint32_t*>(frame.layout + kLayoutCount), frame.bytes = *reinterpret_cast<const uint16_t*>(frame.layout + kLayoutBytes);
        if (writeRaw(frame, *h, room)) eyeballsRaw(frame, *h);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
using JobFn = uint64_t (*)(uint64_t*);
JobFn g_job = nullptr;
std::atomic<int> g_inside{0};
uint64_t hkJob(uint64_t* job) {
    if (g_count.load(std::memory_order_relaxed) && job && !g_fault) {
        ++g_inside;
        {
            alignas(32) thread_local static uint8_t room[kMaxBytes];
            Lock lock;
            if (!jobRaw(job, room)) g_fault = true;
        }
        --g_inside;
    }
    return g_job(job);
}

// ---- On the script thread ------------------------------------------------------------------------------------------------
bool available(std::string* why) {
    if (simAdapter()) return true;
    if (g_fault) { if (why) *why = "holding a face faulted once in this game"; return false; }
    return buildHas(GamePart::face_hold, why);
}
uint64_t sehClip(uint32_t dict, uint32_t clip) {
    __try { return reinterpret_cast<uint64_t(__fastcall*)(uint32_t, uint32_t)>(gameBaseAddr() + adr::face_clip)(dict, clip); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
bool sehHold(Hold* h, uint32_t dict) {
    __try { reinterpret_cast<void(__fastcall*)(Hold*, uint32_t, int, uint32_t)>(gameBaseAddr() + adr::clip_dict_hold)(h, dict, 1, 0xFFFF); return true; }
    __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
void sehLetGo(Hold* h) {
    __try { reinterpret_cast<void(__fastcall*)(Hold*)>(gameBaseAddr() + adr::clip_dict_let_go)(h); }
    __except (EXCEPTION_EXECUTE_HANDLER) {}
}
void sehCount(uint64_t clip, long by) {                    // a clip somebody holds is not taken out of memory (clips.cpp looks at it too)
    __try { InterlockedExchangeAdd(reinterpret_cast<volatile long*>(clip + kClipHolders), by); } __except (EXCEPTION_EXECUTE_HANDLER) {}
}
void* bodyOf(Ent e) {
    alignas(16) const uint64_t ref[2] = {e.a, e.b};
    __try {
        const uint64_t entity = reinterpret_cast<uint64_t (*)(const void*)>(gameBaseAddr() + adr::entity_resolve)(ref);
        return entity ? reinterpret_cast<void*>(reinterpret_cast<uint64_t (*)(uint64_t)>(gameBaseAddr() + adr::body_of)(entity)) : nullptr;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return nullptr; }
}
// Where a sound is, in samples. 1: it plays, 0: it is over, -1: no such sound.
using PlayingFn = int (*)(int);
using StateFn = BOOL (*)(int, uint64_t*, float*);
int sehSound(PlayingFn playing, StateFn state, int id, uint64_t* samples) {
    float volume = 0;
    __try { return playing && state && state(id, samples, &volume) ? playing(id) : -1; } __except (EXCEPTION_EXECUTE_HANDLER) { return -1; }
}
int soundAt(int id, uint64_t* samples) {
    static const auto playing = host<PlayingFn>("audioPlaying");
    static const auto state = host<StateFn>("audioState");
    return sehSound(playing, state, id, samples);
}
void keys() { g_count = int(g_held.size()); }              // the lock is held
bool hooked(std::string* why) {
    if (g_hook || simAdapter()) return true;
    if (const auto install = host<int (*)(HMODULE, void*, void*, void**, const void*, int)>("hookInstall"))
        g_hook = install(reinterpret_cast<HMODULE>(&__ImageBase), reinterpret_cast<void*>(gameBaseAddr() + adr::expressions_job), reinterpret_cast<void*>(&hkJob), reinterpret_cast<void**>(&g_job), nullptr, 0);
    if (!g_hook && why) *why = "ViceHook could not hook the place where faces are made (ViceHook.log says why)";
    return g_hook != 0;
}
void dropClip(Held& h) {
    uint64_t clip = 0;
    Hold hold;
    { Lock lock; clip = h.clip, hold = h.hold; h.clip = 0, h.hold = Hold{}, h.dict = h.name = 0, h.seconds = h.rate = 0; }
    if (clip) sehCount(clip, -1);
    if (hold.dict) sehLetGo(&hold);
}
Held* heldOf(Ent e) {
    for (auto& h : g_held) if (h->ent == e) return h.get();
    return nullptr;
}
void erase(size_t i) {
    dropClip(*g_held[i]);
    Lock lock;
    g_held.erase(g_held.begin() + ptrdiff_t(i));
    keys();
}
// Where bones are, seen from one of them (the head), in millimetres and as a quaternion. From the skeleton itself, where they count from
// the body: a place in the world is only right to a quarter of a millimetre and more. Bones the skeleton works out on demand are left out.
struct BoneAt { float q[4], pos[4], size[4]; };
static_assert(sizeof(BoneAt) == 0x30);
int sehBones(Ent e, int from, int count, BoneAt* out, bool* has, int* all) {
    alignas(16) const uint64_t ref[2] = {e.a, e.b};
    __try {
        const uint64_t base = gameBaseAddr(), entity = reinterpret_cast<uint64_t (*)(const void*)>(base + adr::entity_resolve)(ref);
        const uint64_t skeleton = entity ? reinterpret_cast<uint64_t (*)(uint64_t)>(base + adr::skeleton_of)(entity) : 0;
        if (!skeleton) return 0;
        *all = *reinterpret_cast<const int*>(skeleton + kSkeletonBones);
        const int64_t now = *reinterpret_cast<const int*>(skeleton + kSkeletonNow);
        const uint64_t data = *reinterpret_cast<const uint64_t*>(skeleton);
        int n = 0;
        for (; n < count && from + n < *all; ++n) {
            const int16_t slot = reinterpret_cast<const int16_t*>(data + uint64_t(now) * 0x60 + 0x30)[from + n];
            has[n] = slot >= 0;
            if (slot >= 0) std::memcpy(&out[n], reinterpret_cast<const void*>(data + 0x30 + uint64_t(now) * 0x30 + uint64_t(slot) * 0x30), sizeof(BoneAt));
        }
        return n;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return -1; }
}
// The skeleton, and which of its bones the eyeballs are. Asked every frame: another jacket numbers them anew.
struct Eyeballs { void* entity = nullptr; uint64_t skeleton = 0; int bones = 0, at[2] = {-1, -1}; };
void sehSkeleton(Ent e, Eyeballs& out) {
    alignas(16) const uint64_t ref[2] = {e.a, e.b};
    __try {
        const uint64_t base = gameBaseAddr(), entity = reinterpret_cast<uint64_t (*)(const void*)>(base + adr::entity_resolve)(ref);
        out.skeleton = entity ? reinterpret_cast<uint64_t (*)(uint64_t)>(base + adr::skeleton_of)(entity) : 0;
        out.bones = out.skeleton ? *reinterpret_cast<const int*>(out.skeleton + kSkeletonBones) : 0;
        out.entity = reinterpret_cast<void*>(entity);
    } __except (EXCEPTION_EXECUTE_HANDLER) { out = Eyeballs{}; }
}
Eyeballs eyeballsOf(Ent e) {
    Eyeballs r;
    if (simAdapter()) return r;
    sehSkeleton(e, r);
    for (int eye = 0; eye < 2 && r.skeleton; ++eye) {
        uint64_t a[3] = {e.a, e.b, uint64_t(kEyeballs[eye])};
        int64_t at = -1;
        if (callInt(kNatBoneIndex, a, 3, &at) && int32_t(at) >= 0 && int32_t(at) < r.bones) r.at[eye] = int32_t(at);
    }
    return r;
}
void foundIn(Held& h, const Eyeballs& f) {                 // the lock is held
    if (f.skeleton != h.skeleton || f.bones != h.bones || f.at[0] != h.eyeballs[0] || f.at[1] != h.eyeballs[1]) h.table = 0;
    h.entity = f.entity, h.skeleton = f.skeleton, h.bones = f.bones, h.eyeballs[0] = f.at[0], h.eyeballs[1] = f.at[1];
}
constexpr double kEyeMost = 1;                             // the game turns them no further
void turnedBack(const float* q, const double* v, double* r) {                                                      // v by the inverse of q
    const double x = -q[0], y = -q[1], z = -q[2], w = q[3], t[3] = {2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])};
    r[0] = v[0] + w * t[0] + y * t[2] - z * t[1], r[1] = v[1] + w * t[1] + z * t[0] - x * t[2], r[2] = v[2] + w * t[2] + x * t[1] - y * t[0];
}
void gazeNow(Held& h, const Eyeballs& eyes) {
    Gaze g;
    float shown[2][2]{};
    {
        Lock lock;
        g = h.gaze;
        for (int i = 0; i < h.count; ++i) for (int eye = 0; eye < 2; ++eye) if (h.seen[i].name == kEyes[eye]) std::memcpy(shown[eye], h.seen[i].now, sizeof shown[eye]);
    }
    if (g.to == Gaze::kNone || simAdapter()) return;
    Vec3 world = g.at, seen{};
    bool ok = true;
    if (g.to == Gaze::kCamera) ok = callVec3(nat::kGetFinalRenderedCamCoord, nullptr, 0, &world);
    else if (g.to == Gaze::kThing) {
        const uint64_t a[3] = {g.thing.a, g.thing.b, uint64_t(g.bone >= 0 ? g.bone : 0)};
        Vec3 there{};
        ok = entityExists(g.thing) && (g.bone >= 0 ? callVec3(kNatBoneAt, a, 3, &there) : callVec3(nat::kGetEntityCoords, a, 3, &there));
        world = Vec3{there.x + g.at.x, there.y + g.at.y, there.z + g.at.z};
    }
    uint64_t a[4] = {h.ent.a, h.ent.b, 0, 0};
    packVec3(world, a[2], a[3]);
    BoneAt head{}, ball[2]{};
    bool has = false;
    int all = 0;
    ok = ok && callVec3(kNatSeenFrom, a, 4, &seen) && sehBones(h.ent, g.head, 1, &head, &has, &all) == 1 && has;
    for (int eye = 0; eye < 2; ++eye) ok = ok && eyes.at[eye] >= 0 && sehBones(h.ent, eyes.at[eye], 1, &ball[eye], &has, &all) == 1 && has;
    if (ok) {
        g.wide = false;
        for (int eye = 0; eye < 2; ++eye) {
            const double d[3] = {double(seen.x) - ball[eye].pos[0], double(seen.y) - ball[eye].pos[1], double(seen.z) - ball[eye].pos[2]};
            double v[3];                                   // seen from the head: up, forward, to their left
            turnedBack(head.q, d, v);
            // Where the eyeball is turned against what its channel said. Only while it hardly moves: the bones are a frame old.
            if (std::fabs(shown[eye][0] - g.shown[eye][0]) < 0.01f && std::fabs(shown[eye][1] - g.shown[eye][1]) < 0.01f) {
                const float* b = ball[eye].q;
                const double ahead[3] = {2 * (double(b[0]) * b[2] + double(b[3]) * b[1]), 2 * (double(b[1]) * b[2] - double(b[3]) * b[0]), 1 - 2 * (double(b[0]) * b[0] + double(b[1]) * b[1])};
                double is[3];
                turnedBack(head.q, ahead, is);
                const double off[2] = {std::atan2(is[2], is[1]) * kDeg - shown[eye][0] * kEyeSidewaysDeg, std::atan2(is[0], std::hypot(is[1], is[2])) * kDeg - shown[eye][1] * kEyeUpDeg};
                for (int k = 0; k < 2; ++k) if (std::fabs(off[k]) < 10) g.off[eye][k] += (off[k] - g.off[eye][k]) * 0.3;
            }
            const double yaw = (std::atan2(v[2], v[1]) * kDeg - g.off[eye][0]) / kEyeSidewaysDeg, pitch = (std::atan2(v[0], std::hypot(v[1], v[2])) * kDeg - g.off[eye][1]) / kEyeUpDeg;
            g.wide |= std::fabs(yaw) > kEyeMost || std::fabs(pitch) > kEyeMost;
            g.turned[eye][0] = float(std::clamp(yaw, -kEyeMost, kEyeMost)), g.turned[eye][1] = float(std::clamp(pitch, -kEyeMost, kEyeMost));
        }
    }
    Lock lock;
    h.gaze.sees = h.gaze.sees || ok;                       // a target that is gone: the eyes stay where they were
    if (ok) h.gaze.wide = g.wide, std::memcpy(h.gaze.turned, g.turned, sizeof g.turned), std::memcpy(h.gaze.off, g.off, sizeof g.off);
    std::memcpy(h.gaze.shown, shown, sizeof shown);
}
void tick(double) {
    if (g_held.empty()) return;
    ++g_tick;
    float dt = 0;
    callFloat(kNatFrameTime, nullptr, 0, &dt);
    if (!(dt >= 0 && dt < 1)) dt = 0;
    for (size_t i = g_held.size(); i-- > 0;) {
        Held& h = *g_held[i];
        void* body = simAdapter() ? nullptr : bodyOf(h.ent);
        bool over = false;
        if (Curve* c = h.curve.get()) {
            float time = c->time + c->rate * dt;
            if (c->sound) {
                uint64_t samples = 0;
                const int plays = soundAt(c->sound, &samples);
                if (samples) c->sounded = true;
                time = plays == 1 ? float(double(samples) / c->soundRate) : c->sounded || plays < 0 ? c->seconds() : 0;
            }
            if (c->loop && c->seconds() > 0) time = std::fmod(std::fmod(time, c->seconds()) + c->seconds(), c->seconds());
            Lock lock;
            c->time = std::clamp(time, 0.0f, c->seconds());
            if (c->leaves && !c->loop && c->time >= c->seconds()) h.curve.reset(), over = h.base == kLive && !h.clip && h.set.empty() && h.gaze.to == Gaze::kNone;
        }
        // Who asked for this face lately still waits for an answer: then it is only no longer written.
        const bool letGo = over || (h.going && h.weight <= 0), watched = realMs() - h.watchedMs <= 3000;
        if (!entityExists(h.ent) || ((letGo || !h.writes) && !watched)) { erase(i); continue; }
        if (letGo) {
            dropClip(h);
            Lock lock;
            h.writes = h.going = h.keep = false, h.base = kLive, h.weight = h.goal = 1, h.perSecond = 0, h.gaze = Gaze{}, h.curve.reset(), h.set.clear(), h.still.clear();
        }
        const Eyeballs eyes = eyeballsOf(h.ent);
        gazeNow(h, eyes);
        Lock lock;
        h.body = body;
        foundIn(h, eyes);
        if (h.perSecond > 0) {
            const float step = h.perSecond * dt;
            h.weight = h.weight < h.goal ? std::min(h.goal, h.weight + step) : std::max(h.goal, h.weight - step);
        } else h.weight = h.goal;
        if (h.clip && h.rate != 0) {
            h.time += h.rate * dt;
            if (h.loop && h.seconds > 0) h.time = std::fmod(std::fmod(h.time, h.seconds) + h.seconds, h.seconds);
            else h.time = std::clamp(h.time, 0.0f, h.seconds);
        }
    }
    Lock lock;
    keys();
}

bool hashOf(const Json* v, uint32_t& out) {
    uint64_t x = 0;
    if (!v) return false;
    if (v->isNum()) { out = uint32_t(int64_t(v->n)); return out != 0; }
    if (!v->isStr() || v->s.empty()) return false;
    out = parseCell(v->s, x) ? uint32_t(x) : joaat(v->s.c_str());
    return out != 0;
}
bool pedOf(const Json& req, Ent& e, std::string& err) {
    if (!parseReqEnt(req, "entity", e, err)) return false;
    if (!entityExists(e)) { err = "that entity is gone"; return false; }
    if (entityKind(e) != "ped") { err = "that is not a ped"; return false; }
    return true;
}
Json state(const Held& h, bool channels) {                 // the lock is held
    Json v = Json::object().set("held", h.writes && !h.going).set("base", h.base == kLive ? "live" : h.base == kRest ? "rest" : "still").set("weight", double(h.weight)).set("frames", double(h.runs)).set("channels", h.count);
    if (h.clip || h.dict) v.set("clip", hex32(h.name)).set("dict", hex32(h.dict)).set("time", double(h.time)).set("seconds", double(h.seconds)).set("rate", double(h.rate)).set("loop", h.loop).set("fromClip", h.fromClip);
    if (h.curve) v.set("curve", Json::object().set("time", double(h.curve->time)).set("seconds", double(h.curve->seconds())).set("rate", double(h.curve->rate)).set("sound", h.curve->sound));
    if (h.gaze.to != Gaze::kNone) v.set("gaze", Json::object().set("sees", h.gaze.sees).set("wide", h.gaze.wide));
    if (channels) {
        Json l = Json::array();
        for (int i = 0; i < h.count; ++i) {
            const Seen& s = h.seen[i];
            Json was = Json::array(), now = Json::array();
            for (int k = 0; k < s.n; ++k) was.push(double(s.was[k])), now.push(double(s.now[k]));
            l.push(Json::object().set("name", hex32(s.name)).set("type", int(s.type)).set("place", int(s.place)).set("game", std::move(was)).set("shown", std::move(now)));
        }
        v.set("list", std::move(l));
    }
    return v;
}
// The values of a curve come in a file, 32-bit numbers row by row: seconds of speech are too many for a request.
bool curveOf(const Json& c, std::unique_ptr<Curve>& out, std::string& err) {
    auto made = std::make_unique<Curve>();
    made->fps = float(c.num("fps", 0)), made->frames = int(c.num("frames", 0)), made->row = 0;
    const Json* l = c.get("channels");
    if (!(made->fps >= 1 && made->fps <= 240) || made->frames < 2 || made->frames > 1000000 || !l || !l->isArr() || l->a.empty() || l->a.size() > size_t(kMaxChannels)) { err = "face.hold: curve is { file, fps, frames, channels: [[channel, how many numbers]] }"; return false; }
    for (const Json& x : l->a) {
        Channel to;
        if (!x.isArr() || x.a.size() != 2 || !hashOf(&x.a[0], to.name) || !x.a[1].isNum() || x.a[1].n < 1 || x.a[1].n > 4) { err = "face.hold: curve.channels are [channel, how many numbers]"; return false; }
        to.n = int(x.a[1].n);
        made->row += to.n + 1;
        made->channels.push_back(to);
    }
    const size_t numbers = size_t(made->frames) * made->row;
    std::ifstream in(std::filesystem::u8path(c.str("file")), std::ios::binary);
    if (numbers <= (32u << 20)) made->values.resize(numbers);
    if (!in || made->values.empty() || !in.read(reinterpret_cast<char*>(made->values.data()), std::streamsize(numbers * 4))) { err = "face.hold: the curve's file cannot be read, or is too short"; return false; }
    for (float v : made->values) if (!(std::fabs(v) <= 2)) { err = "face.hold: a curve's values are numbers from -2 to 2"; return false; }
    out = std::move(made);
    return true;
}
Held* take(Ent e, int connId, uint64_t connGen, std::string& err) {
    if (Held* h = heldOf(e)) return h;
    if (g_held.size() >= size_t(kMaxPeople)) { err = "32 faces are held or watched already"; return nullptr; }
    if (!hooked(&err)) return nullptr;
    auto made = std::make_unique<Held>();
    made->ent = e, made->connId = connId, made->connGen = connGen;
    made->body = simAdapter() ? nullptr : bodyOf(e);
    made->watchedMs = realMs();
    foundIn(*made, eyeballsOf(e));
    Lock lock;
    g_held.push_back(std::move(made));
    keys();
    return g_held.back().get();
}
// Answers when the hook has seen this face `more` times since now.
Json whenSeen(const char* op, Ent e, int connId, uint64_t connGen, bool channels) {
    AsyncOp a;
    a.op = op, a.provider = kProvider, a.target = ledgerIdOf(e), a.connId = connId, a.connGen = connGen;
    uint64_t from = 0;
    if (const Held* h = heldOf(e)) from = h->runs;
    a.step = [=](AsyncOp& self, double) {
        Held* h = heldOf(e);
        if (!h) return finishOperation(self, envelope("failed", kProvider, self.target, {}, {}, {}, "the person went"));
        Json v;
        uint64_t runs;
        { Lock lock; runs = h->runs; if (runs >= from + 2 || nowMs() - self.startedMs > 1500) v = state(*h, channels); }
        if (runs >= from + 2) return finishOperation(self, envelope("verified", kProvider, self.target, std::move(v), Json::object().set("method", "the values the game makes the face of")));
        if (nowMs() - self.startedMs > 1500) return finishOperation(self, envelope("dispatched", kProvider, self.target, std::move(v), {}, {}, "the game did not animate this face in that time (off the screen or far away)"));
        return false;
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}

Json opBones(const Json& req, int, uint64_t, std::string& err) {
    Ent e;
    if (!pedOf(req, e, err)) return {};
    const int head = int(req.num("head", -1)), from = int(req.num("from", -1)), count = int(req.num("count", 0));
    if (head < -1 || from < 0 || count < 1 || count > 512) { err = "face.bones: head, from: bone indices (head -1: seen from the body); count: 1 to 512"; return {}; }
    if (simAdapter()) return envelope("unavailable", kProvider, ledgerIdOf(e), {}, {}, {}, "the simulator has no skeletons");
    BoneAt zero{{0, 0, 0, 1}, {}, {}}, bones[512];
    bool has[512], hasHead = head < 0;
    int all = 0;
    const int one = head < 0 ? 1 : sehBones(e, head, 1, &zero, &hasHead, &all), n = sehBones(e, from, count, bones, has, &all);
    if (one < 1 || !hasHead || n < 0) return envelope("failed", kProvider, ledgerIdOf(e), {}, {}, {}, "their skeleton cannot be read");
    // v turned by a quaternion, or back
    const auto turned = [](const float* q, const float* v, float way, double* r) {
        const double x = q[0] * way, y = q[1] * way, z = q[2] * way, w = q[3];
        const double t[3] = {2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])};
        r[0] = v[0] + w * t[0] + y * t[2] - z * t[1], r[1] = v[1] + w * t[1] + z * t[0] - x * t[2], r[2] = v[2] + w * t[2] + x * t[1] - y * t[0];
    };
    const auto round = [](double v, double k) { return std::round(v * k) / k; };
    Json l = Json::array();
    for (int i = 0; i < n; ++i) {
        if (!has[i]) { l.push(Json()); continue; }
        const float *a = zero.q, *b = bones[i].q, d[3] = {bones[i].pos[0] - zero.pos[0], bones[i].pos[1] - zero.pos[1], bones[i].pos[2] - zero.pos[2]};
        double r[3];
        turned(a, d, -1, r);
        const double q[4] = {double(a[3]) * b[0] - double(a[0]) * b[3] - double(a[1]) * b[2] + double(a[2]) * b[1], double(a[3]) * b[1] + double(a[0]) * b[2] - double(a[1]) * b[3] - double(a[2]) * b[0],
            double(a[3]) * b[2] - double(a[0]) * b[1] + double(a[1]) * b[0] - double(a[2]) * b[3], double(a[3]) * b[3] + double(a[0]) * b[0] + double(a[1]) * b[1] + double(a[2]) * b[2]};
        Json one = Json::array();
        for (double v : r) one.push(round(v * 1000, 1000));
        for (double v : q) one.push(round(v, 1e5));
        l.push(std::move(one));
    }
    // Which way the eyeballs are turned in the head, in degrees to their left and up.
    Json eyes = Json::array();
    if (const Eyeballs f = eyeballsOf(e); head >= 0 && f.at[0] >= 0 && f.at[1] >= 0)
        for (int eye = 0; eye < 2; ++eye) {
            BoneAt ball{};
            bool there = false;
            if (sehBones(e, f.at[eye], 1, &ball, &there, &all) != 1 || !there) continue;
            const float forward[3] = {0, 0, 1};
            double body[3], v[3];
            turned(ball.q, forward, 1, body);
            const float b[3] = {float(body[0]), float(body[1]), float(body[2])};
            turned(zero.q, b, -1, v);                      // up, forward, to their left
            eyes.push(Json::array().push(round(std::atan2(v[2], v[1]) * kDeg, 100)).push(round(std::atan2(v[0], std::hypot(v[1], v[2])) * kDeg, 100)));
        }
    // The moment these bones were made of, when the face is held: asked for apart, it would be another frame's.
    Json made = Json::object();
    { Lock lock; if (const Held* h = heldOf(e); h && h->writes) made.set("clip", double(h->madeClip)).set("curve", double(h->madeCurve)); }
    return envelope("verified", kProvider, ledgerIdOf(e), Json::object().set("bones", all).set("made", std::move(made)).set("eyes", std::move(eyes)).set("list", std::move(l)), Json::object().set("method", "the skeleton itself"));
}

Json opHold(const Json& req, int connId, uint64_t connGen, std::string& err) {
    simCannot("faces");
    Ent e;
    if (!pedOf(req, e, err)) return {};
    uint32_t dict = 0, name = 0;
    const Json* clip = req.get("clip");
    const bool noClip = clip && clip->isNull();
    if (clip && !noClip && (!hashOf(clip, name) || !hashOf(req.get("dict"), dict))) { err = "face.hold: clip and dict are names or hashes"; return {}; }
    const std::string base = req.str("base");
    if (!base.empty() && base != "live" && base != "rest" && base != "still") { err = "face.hold: base is live, rest or still"; return {}; }
    std::vector<Channel> set;
    if (const Json* l = req.get("set")) {
        if (!l->isArr() || l->a.size() > size_t(kMaxChannels)) { err = "face.hold: set is a list of [channel, number, number?]"; return {}; }
        for (const Json& c : l->a) {
            Channel to;
            if (!c.isArr() || c.a.size() < 2 || c.a.size() > 5 || !hashOf(&c.a[0], to.name)) { err = "face.hold: set is a list of [channel, number, number?]"; return {}; }
            for (size_t i = 1; i < c.a.size(); ++i) {
                if (!c.a[i].isNum() || !(std::fabs(c.a[i].n) <= 2)) { err = "face.hold: a channel's value is a number from -2 to 2"; return {}; }
                to.v[to.n++] = float(c.a[i].n);
            }
            set.push_back(to);
        }
    }
    std::unique_ptr<Curve> curve;
    const Json* asked = req.get("curve");
    if (asked && !asked->isNull() && !curveOf(*asked, curve, err)) return {};
    Gaze gaze;
    const Json* look = req.get("gaze");
    if (look && !look->isNull()) {
        const Json* at = look->get("at");
        gaze.head = int(look->num("head", -1)), gaze.bone = int(look->num("bone", -1));
        if (at && at->isArr() && at->a.size() == 3 && std::all_of(at->a.begin(), at->a.end(), [](const Json& x) { return x.isNum(); })) gaze.at = Vec3{float(at->a[0].n), float(at->a[1].n), float(at->a[2].n)};
        gaze.to = look->boolean("camera", false) ? Gaze::kCamera : look->has("entity") ? Gaze::kThing : at ? Gaze::kPoint : Gaze::kNone;
        if (gaze.to == Gaze::kNone || gaze.head < 0) { err = "face.hold: gaze is { head: the bone of the head that looks, and at: [x, y, z] | entity, bone?, at? | camera: true }"; return {}; }
        if (gaze.to == Gaze::kThing && !parseReqEnt(*look, "entity", gaze.thing, err)) return {};
    }
    if (simAdapter()) return envelope("verified", kProvider, ledgerIdOf(e), Json::object().set("held", true), Json::object().set("method", "simulated"));
    Held* h = take(e, connId, connGen, err);
    if (!h) return envelope("failed", kProvider, ledgerIdOf(e), {}, {}, {}, err);
    if (noClip) dropClip(*h);
    if (dict && (dict != h->dict || name != h->name || req.boolean("again", false))) {
        const uint64_t at = sehClip(dict, name);
        if (!at) return envelope("failed", kProvider, ledgerIdOf(e), {}, {}, {}, "no such clip in that dictionary, or the dictionary is not loaded (anim.dictionary(dict, \"load\"))");
        Hold hold;
        if (!sehHold(&hold, dict)) return envelope("failed", kProvider, ledgerIdOf(e), {}, {}, {}, "the dictionary could not be kept in memory");
        dropClip(*h);
        sehCount(at, 1);
        float seconds = 0;
        readMem(at + kClipSeconds, &seconds, 4);
        Lock lock;
        h->clip = at, h->dict = dict, h->name = name, h->hold = hold, h->seconds = seconds, h->time = 0, h->rate = 0, h->loop = false;
    }
    {
        Lock lock;
        if (!base.empty()) { h->base = base == "live" ? kLive : base == "rest" ? kRest : kStill; h->keep = h->base == kStill; }
        if (req.boolean("clearSet", false)) h->set.clear();
        // Where the eyes go is said by one of the two, whichever came last.
        const auto eye = [](const Channel& c) { return c.name == kEyes[0] || c.name == kEyes[1]; };
        if (gaze.to != Gaze::kNone) h->set.erase(std::remove_if(h->set.begin(), h->set.end(), eye), h->set.end());
        else if (std::any_of(set.begin(), set.end(), eye)) h->gaze = Gaze{};
        for (const Channel& c : set) {
            auto it = std::find_if(h->set.begin(), h->set.end(), [&](const Channel& x) { return x.name == c.name; });
            if (it == h->set.end()) h->set.push_back(c); else *it = c;
        }
        if (const Json* l = req.get("unset")) if (l->isArr()) for (const Json& c : l->a) {
            uint32_t x = 0;
            if (hashOf(&c, x)) h->set.erase(std::remove_if(h->set.begin(), h->set.end(), [&](const Channel& k) { return k.name == x; }), h->set.end());
        }
        if (asked) h->curve = std::move(curve);
        if (look) h->gaze = gaze;
        if (Curve* c = h->curve.get()) {
            if (req.has("curveTime")) c->time = float(std::clamp(req.num("curveTime", 0), 0.0, double(c->seconds())));
            if (req.has("curveRate")) c->rate = float(std::clamp(req.num("curveRate", 0), -20.0, 20.0));
            if (req.has("curveLoop")) c->loop = req.boolean("curveLoop", false);
            if (req.has("curveLeaves")) c->leaves = req.boolean("curveLeaves", false);
            if (req.has("sound")) c->sound = int(req.num("sound", 0)), c->soundRate = float(std::clamp(req.num("soundRate", 48000), 1000.0, 400000.0)), c->sounded = false;
        }
        if (req.has("phase")) h->time = float(std::clamp(req.num("phase", 0), 0.0, 1.0)) * h->seconds;
        if (req.has("time")) h->time = float(std::clamp(req.num("time", 0), 0.0, double(h->seconds)));
        if (req.has("step")) h->time = float(std::clamp(h->time + req.num("step", 0), 0.0, double(h->seconds)));
        if (req.has("rate")) h->rate = float(std::clamp(req.num("rate", 0), -20.0, 20.0));
        if (req.has("loop")) h->loop = req.boolean("loop", false);
        const double fade = std::clamp(req.num("fadeMs", 0), 0.0, 10000.0);
        if (!h->writes || h->going) h->weight = h->going ? h->weight : 0;
        h->writes = true, h->going = false;
        h->goal = float(std::clamp(req.num("weight", 1), 0.0, 1.0));
        h->perSecond = fade > 0 ? float(1000 / fade) : 0;
        if (fade <= 0) h->weight = h->goal;
        h->connId = connId, h->connGen = connGen;
    }
    if (req.has("wait") && !req.boolean("wait", true)) { Lock lock; return envelope("dispatched", kProvider, ledgerIdOf(e), state(*h, false)); }
    return whenSeen("face.hold", e, connId, connGen, req.boolean("list", false));
}
Json opFree(const Json& req, int, uint64_t, std::string& err) {
    Ent e;
    if (!parseReqEnt(req, "entity", e, err)) return {};
    Held* h = heldOf(e);
    const bool was = h && h->writes;
    if (h) {
        const double fade = std::clamp(req.num("fadeMs", 0), 0.0, 10000.0);
        Lock lock;
        h->going = true, h->goal = 0, h->perSecond = fade > 0 ? float(1000 / fade) : 0;
        if (fade <= 0) h->weight = 0, h->writes = false;
    }
    return envelope("verified", kProvider, ledgerIdOf(e), Json::object().set("was", was), Json::object().set("method", "nothing is written any more"));
}
Json opChannels(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent e;
    if (!pedOf(req, e, err)) return {};
    if (simAdapter()) return envelope("unavailable", kProvider, ledgerIdOf(e), {}, {}, {}, "the simulator has no faces");
    Held* h = take(e, connId, connGen, err);
    if (!h) return envelope("failed", kProvider, ledgerIdOf(e), {}, {}, {}, err);
    h->watchedMs = realMs();
    // now: what the last frame had, for who reads every frame.
    if (req.boolean("now", false) && h->runs) { Lock lock; return envelope("verified", kProvider, ledgerIdOf(e), state(*h, true), Json::object().set("method", "the values the game makes the face of")); }
    return whenSeen("face.channels", e, connId, connGen, true);
}
void disconnect(int connId, uint64_t connGen) {
    for (size_t i = g_held.size(); i-- > 0;) if (g_held[i]->connId == connId && g_held[i]->connGen == connGen) erase(i);
}
void shutdown() {
    while (!g_held.empty()) erase(g_held.size() - 1);
    if (!g_hook) return;
    if (const auto remove = host<BOOL (*)(int)>("hookRemove")) remove(g_hook);
    g_hook = 0;
    for (int i = 0; i < 100 && g_inside; ++i) Sleep(10);
    Sleep(30);  // for a thread at the first or last instructions, where it is not counted
}

const OpModule kFaceHold{kProvider, available, {
    {"face.hold", opHold, "entity: ped; clip, dict (loaded) | clip: null; phase | time | step: seconds; rate; loop; base?: live|rest|still; set?: [[channel, number, number?]]; unset?: [channel]; clearSet?; curve?: { file, fps, frames, channels } | null; curveTime?; curveRate?; curveLoop?; curveLeaves?; sound?, soundRate?: the curve follows this sound; gaze?: { head: bone, at: [x, y, z] | entity, bone?, at? | camera: true } | null; weight?; fadeMs?; list?; wait?", "the values the game makes the face of, a frame later", true},
    {"face.bones", opBones, "entity: ped; head: the bone they are seen from; from, count: bone indices", "list: [x, y, z in mm, then a quaternion] for each bone", false},
    {"face.free", opFree, "entity: ped; fadeMs?", "nothing is written any more", false},
    {"face.channels", opChannels, "entity: ped; now?: the last frame's, without waiting", "game: what the game gave; shown: what the face is made of", true},
}, {tick, disconnect, shutdown}};

}  // namespace

namespace facehold {
bool moment(Ent e, float clip, float curve) {
    Lock lock;
    Held* h = heldOf(e);
    if (!h || !h->writes || h->going) return false;
    const float wasClip = h->time, wasCurve = h->curve ? h->curve->time : -1;
    if (clip >= 0) h->time = std::min(clip, h->seconds), h->rate = 0;
    if (curve >= 0 && h->curve) h->curve->time = std::min(curve, h->curve->seconds()), h->curve->rate = 0, h->curve->sound = 0;
    if (!h->setTick || wasClip != h->time || wasCurve != (h->curve ? h->curve->time : -1)) h->madeClip = h->madeCurve = -1, h->madeWeight = 0, h->setTick = g_tick;
    return true;
}
Stands stands(Ent e, float clip, float curve, bool goesOn) {
    Lock lock;
    const Held* h = heldOf(e);
    if (!h || g_fault || !h->writes) return kOff;
    // Out of the picture or far away the game works no face out, and a film does not wait for it.
    if (h->lastTick < h->setTick) return g_tick - std::min(h->lastTick, h->setTick) < kFramesToWait || (!goesOn && g_tick - h->setTick < kFramesToWait) ? kOff : kNotMade;
    return h->madeWeight >= 1 && (clip < 0 || std::fabs(h->madeClip - std::min(clip, h->seconds)) < 1e-4f) && (curve < 0 || (h->curve && std::fabs(h->madeCurve - std::min(curve, h->curve->seconds())) < 1e-4f)) ? kStands : kOff;
}
void letGo(Ent e) { for (size_t i = 0; i < g_held.size(); ++i) if (g_held[i]->ent == e) return erase(i); }
}  // namespace facehold

}  // namespace ks
