// Auteur - Character Looks & Per-Ped ECS Body Parameter Adapters.
//
// Adapted from looks.cpp and bodyshape.cpp (MIT; routines, offsets and first bytes verified for build
// 1794606036), with the simulator adapter beside them. Never installs skeleton hooks.
//
// Looks. A model has a list of looks in the game's outfit data. looks.list reads it for a ped's model, or for a model
// by name with no ped at all. looks.apply applies a look to a ped. It reads the key (a read that
// faults is asked again a few times), its files are requested and polled until they are resident, the ped is looked
// up again before every dressing call (it can be rebuilt, change model or go), and afterwards the ped's MetaPed
// components are read back. All the waiting is an AsyncOp stepped on frames; nothing blocks the game.
//
// Body. A ped's body controls are floats in a parameter store, reached from its ECS entity through components picked
// by three one-byte type indices. body.apply keeps each control's value from before its first edit, and body.reset
// writes those back. A write is one-shot: the game can put its own value back later (an animation, a rebuild).
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <map>
#include <memory>
#include <set>

namespace ks {
namespace {

namespace nat = b1794606036::nat;
namespace mp = b1794606036::metaped;
namespace lk = b1794606036::looks;
namespace bd = b1794606036::body;
using b1794606036::Sig;

void note(const std::string& text) { logLine(("[Auteur] " + text).c_str()); }

// Ends an AsyncOp with an envelope. An operation knows fewer states than an envelope does.
bool finishOp(AsyncOp& self, Json env) {
    const std::string s = env.str("state");
    self.state = (s == "verified" || s == "partial" || s == "timed_out") ? s : (s == "dispatched" ? "partial" : "failed");
    if (self.state == "failed") self.error = env.str("reason", "failed");
    self.result = std::move(env);
    return true;
}

// The CPed of an entity reference (MetaPed's resolver). No C++ objects with destructors live in the SEH functions.
using ResolveFn = uint64_t(__fastcall*)(const void*);
uint64_t sehResolvePed(uint64_t base, uint64_t a, uint64_t b, bool* faulted) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try { return reinterpret_cast<ResolveFn>(base + mp::kResolveRva)(ref); }
    __except (EXCEPTION_EXECUTE_HANDLER) { *faulted = true; return 0; }
}

uint64_t entityModel(Ent e) {
    uint64_t a2[2] = {e.a, e.b}, r[16] = {};
    return rawCall(nat::kGetEntityModel, a2, 2, r) == 0 ? r[0] : 0;
}

// ---- Looks (build 1794606036) ---------------------------------------------------------------
constexpr int kMostLooks = 128;              // the look table's index is 16 bits; no model comes near this
constexpr double kFirstTryMs = 750.0;        // after asking for the files: the first dressing call, if they don't report in
constexpr double kRetryEveryMs = 250.0;      // between dressing calls while the game says not yet
constexpr double kGiveUpAfterMs = 10000.0;   // after asking for the files
constexpr double kAskEveryMs = 1000.0;       // between asks for the files while they aren't in
constexpr int kMostRefusals = 3;             // asks in a row the game turns away before giving up
constexpr double kKeyAgainEveryMs = 200.0;   // a faulted key read: asked again this often...
constexpr int kKeyReads = 3;                 // ...this many times
constexpr double kPollEveryMs = 100.0;       // the resident flag is polled this often
constexpr double kVerifyEveryMs = 150.0;     // the components are read back this often after the game took the look...
constexpr double kVerifySettleMs = 300.0;    // ...once more this long after they first changed...
constexpr double kVerifyGiveUpMs = 2500.0;   // ...and for this long while they haven't

struct Delegate { const void* ctx; uint64_t invoke, copy, destroy; };
static_assert(sizeof(Delegate) == 32, "DirectEquipItem copies a delegate as 32 bytes");
using ModelFn = uint64_t(__fastcall*)(uint64_t, uint32_t*, uint8_t);
using LookFn = uint8_t*(__fastcall*)(uint8_t*, uint32_t, uint32_t);
using RecordFn = uint64_t(__fastcall*)(const uint8_t*);
using DressFn = uint8_t(__fastcall*)(uint64_t, const uint8_t*, uint8_t, uint64_t, const Delegate*, const Delegate*);
using ResidentFn = uint8_t(__fastcall*)(const uint8_t*);
using RequestFn = void*(__fastcall*)(uint8_t*, const uint8_t*, uint32_t, const float*, const Delegate*, const Delegate*);

int g_looksState = 0;         // 0 unchecked, 1 ready, -1 not this build
bool g_looksFaulted = false;  // a fault in a call that isn't asked again switches looks off for the session
std::string g_looksWhy;

bool checkRealLooks(std::string* why) {
    if (g_looksFaulted) { if (why) *why = "looks adapter disabled after fault"; return false; }
    if (g_looksState != 0) { if (g_looksState < 0 && why) *why = g_looksWhy; return g_looksState > 0; }
    g_looksState = -1;
    std::string bw;
    if (!checkBuild1794606036(&bw)) { g_looksWhy = bw; if (why) *why = g_looksWhy; return false; }
    // The look's files are asked for with MetaPed's asset request, and found with its resident check.
    const Sig* sigs[] = {&mp::kResolveSig, &lk::kModelSig, &lk::kLookSig, &lk::kRecordSig, &lk::kDressSig, &mp::kResidentSig, &mp::kRequestSig};
    for (const auto* s : sigs) {
        if (!checkSig(s->rva, s->bytes, s->len)) {
            g_looksWhy = "looks signature mismatch at RVA " + hex(s->rva);
            if (why) *why = g_looksWhy;
            return false;
        }
    }
    g_looksState = 1;
    return true;
}

// 1 found, 0 not in the game's model list, -1 a fault.
int sehModelInfo(uint64_t base, uint64_t key, uint32_t* numOut, uint64_t* recOut) {
    __try {
        uint32_t n = lk::kNoModel;
        const uint64_t r = reinterpret_cast<ModelFn>(base + lk::kModelRva)(key, &n, 1);
        *numOut = n & lk::kNoModel;
        *recOut = r;
        return (r && *numOut != lk::kNoModel) ? 1 : 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) { g_looksFaulted = true; return -1; }
}
// Reading a look's key: a fault here is asked again a few times, so it doesn't switch looks off.
int sehLookKey(uint64_t base, uint32_t num, uint32_t idx, uint8_t key16[16]) {
    __try {
        std::memset(key16, 0, 16);
        reinterpret_cast<LookFn>(base + lk::kLookRva)(key16, num, idx);
        return 1;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return -1; }
}
// 1 its files are in, 0 not yet, -1 a fault.
int sehLookResident(uint64_t base, const uint8_t key16[16]) {
    __try { return reinterpret_cast<ResidentFn>(base + lk::kResidentRva)(key16) ? 1 : 0; }
    __except (EXCEPTION_EXECUTE_HANDLER) { g_looksFaulted = true; return -1; }
}
// 1 the game took the request, 0 it didn't (its invalid key came back), -1 a fault.
int sehLookRequest(uint64_t base, const uint8_t key16[16]) {
    alignas(16) uint8_t out[16] = {};
    alignas(16) float pos[4] = {};  // the game reads it with an aligned load
    alignas(16) Delegate none[2] = {};
    __try {
        reinterpret_cast<RequestFn>(base + mp::kRequestRva)(out, key16, 0, pos, &none[0], &none[1]);
        return std::memcmp(out, key16, 12) == 0 ? 1 : 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) { g_looksFaulted = true; return -1; }
}
// 1 taken, 0 not taken (yet), 2 no outfit record yet (its files aren't in), -1 a fault.
int sehDressLook(uint64_t base, uint64_t pedPtr, const uint8_t key16[16]) {
    alignas(16) Delegate none[2] = {};
    __try {
        const uint64_t rec = reinterpret_cast<RecordFn>(base + lk::kRecordRva)(key16);
        if (!rec || !readable(rec + lk::kStampOff, 8)) return 2;
        const uint64_t stamp = *reinterpret_cast<const uint64_t*>(rec + lk::kStampOff);
        return reinterpret_cast<DressFn>(base + lk::kDressRva)(pedPtr, key16, lk::kWholeLookMode, stamp, &none[0], &none[1]) ? 1 : 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) { g_looksFaulted = true; return -1; }
}

// The ped's object, the model whose looks are meant (number and record) and the hash those looks are filed under.
// self: the record of the ped's own model (the same as record, except for another model's look).
struct LookTarget { uint64_t ped = 0, record = 0, self = 0; uint32_t number = 0, filed = 0; };
enum class LookRes { Ok, NoPed, NoLooks, Faulted };

// The looks of a model, read once (the look table doesn't change while the game runs).
struct KnownLooks { uint32_t number = 0, filed = 0; std::vector<uint32_t> ids; };
std::map<uint64_t, KnownLooks> g_knownLooks;  // by model record
std::set<Ent> g_lookBusy;                     // peds a look is being put on

uint64_t modelRecordOf(uint64_t pedPtr) {
    uint64_t info = 0;
    return pedPtr && readMem(pedPtr + lk::kModelInfoOff, &info, 8) ? info : 0;
}
uint32_t filedUnder(uint64_t record) {
    uint32_t filed = 0;
    return readMem(record + lk::kFiledOff, &filed, 4) ? filed : 0;
}

// A model's own looks, with no ped: the record through the game's key -> number map.
LookRes lookTargetModel(uint64_t base, uint64_t model, LookTarget& t, std::string& why) {
    t = LookTarget{};
    const int r = sehModelInfo(base, model, &t.number, &t.record);
    if (r < 0) { why = "the game's model lookup faulted (looks disabled for this session)"; return LookRes::Faulted; }
    if (!r) { why = "that model isn't in the game's model list"; return LookRes::NoLooks; }
    t.filed = filedUnder(t.record);
    t.self = t.record;
    return LookRes::Ok;
}
// A ped and the looks of its own model. The model's record must be the one the ped itself points at.
LookRes lookTargetOwn(uint64_t base, Ent ped, LookTarget& t, std::string& why) {
    t = LookTarget{};
    const uint64_t pedPtr = sehResolvePed(base, ped.a, ped.b, &g_looksFaulted);
    if (!pedPtr) {
        why = g_looksFaulted ? "fault reading the ped (looks disabled for this session)" : "the game has no ped there";
        return g_looksFaulted ? LookRes::Faulted : LookRes::NoPed;
    }
    const uint64_t info = modelRecordOf(pedPtr);
    const int r = sehModelInfo(base, entityModel(ped), &t.number, &t.record);
    if (r < 0) { why = "the game's model lookup faulted (looks disabled for this session)"; return LookRes::Faulted; }
    if (!r || !info || t.record != info) { why = "its model isn't one the game can read the looks of"; return LookRes::NoLooks; }
    t.ped = pedPtr;
    t.filed = filedUnder(t.record);
    t.self = info;
    return LookRes::Ok;
}
// A ped and the looks of another model (`donor`): the look is built for the donor's model and put on the ped.
LookRes lookTargetDonor(uint64_t base, Ent ped, uint64_t donor, LookTarget& t, std::string& why) {
    t = LookTarget{};
    const uint64_t pedPtr = sehResolvePed(base, ped.a, ped.b, &g_looksFaulted);
    if (!pedPtr) {
        why = g_looksFaulted ? "fault reading the ped (looks disabled for this session)" : "the game has no ped there";
        return g_looksFaulted ? LookRes::Faulted : LookRes::NoPed;
    }
    const uint64_t self = modelRecordOf(pedPtr);
    if (!self) { why = "the ped's model can't be read"; return LookRes::NoPed; }
    const int r = sehModelInfo(base, donor, &t.number, &t.record);
    if (r < 0) { why = "the game's model lookup faulted (looks disabled for this session)"; return LookRes::Faulted; }
    if (!r) { why = "the donor model isn't in the game's model list"; return LookRes::NoLooks; }
    t.ped = pedPtr;
    t.filed = filedUnder(t.record);
    t.self = self;
    return LookRes::Ok;
}

// The model's looks in the game's order: look N while it is filed under the model's own hash. Past the last one the
// game gives its invalid key (id 0) or starts over, so an id of 0, another filing hash or the first id again ends the
// list. False when the game's look routine faulted (nothing is kept: asked again next time).
bool lookIds(uint64_t base, const LookTarget& t, std::vector<uint32_t>& out, std::string& why) {
    const auto it = g_knownLooks.find(t.record);
    if (it != g_knownLooks.end() && it->second.number == t.number && it->second.filed == t.filed) {
        out = it->second.ids;
        return true;
    }
    out.clear();
    alignas(16) uint8_t key[16];
    for (int i = 0; t.filed && i < kMostLooks; ++i) {
        if (sehLookKey(base, t.number, uint32_t(i), key) < 0) {
            why = "the game's looks couldn't be read just now: try again";
            out.clear();
            return false;
        }
        uint32_t id = 0, under = 0;
        std::memcpy(&id, key, 4);
        std::memcpy(&under, key + 4, 4);
        if (!id || under != t.filed || (i > 0 && id == out.front())) break;
        out.push_back(id);
    }
    g_knownLooks[t.record] = KnownLooks{t.number, t.filed, out};
    return true;
}

// 1 the same ped with the same model (its object in *pedPtr), 0 gone or another model, -1 a fault.
int lookSamePed(uint64_t base, Ent ped, const LookTarget& t, uint64_t* pedPtr) {
    *pedPtr = sehResolvePed(base, ped.a, ped.b, &g_looksFaulted);
    if (g_looksFaulted) return -1;
    return *pedPtr && modelRecordOf(*pedPtr) == t.self ? 1 : 0;
}

// The items the ped wears (sorted), through metaped.inspect: the same readback on the game and in the simulator.
bool readWornItems(Ent ped, std::vector<uint32_t>& out) {
    out.clear();
    std::string e;
    const Json r = opMetaPedInspect(Json::object().set("ped", entStr(ped)), e);
    const Json* value = r.get("value");
    const Json* comps = value ? value->get("components") : nullptr;
    if (!e.empty() || !r.boolean("ok", false) || !comps || !comps->isArr()) return false;
    for (const Json& c : comps->a) {
        uint64_t item = 0;
        if (parseCell(c.str("item"), item)) out.push_back(uint32_t(item));
    }
    std::sort(out.begin(), out.end());
    return true;
}

// A tracked ped of `model`, for the simulator: its adapter reads a look table through a ped.
Ent simPedOfModel(uint64_t model) {
    Ent me{};
    callEnt(nat::kPlayerPedId, nullptr, 0, &me);
    if (me.valid() && entityModel(me) == model) return me;
    for (const Ent e : ledgerActive("ped"))
        if (entityExists(e) && entityModel(e) == model) return e;
    return Ent{};
}

// One look going on one ped, across frames.
struct LookOp {
    enum Phase { Key, Load, Verify };
    alignas(16) uint8_t key[16] = {};
    Ent ped;
    LookTarget t;
    uint64_t donor = 0;
    int index = 0;
    uint32_t id = 0;
    Phase phase = Key;
    double startMs = 0, nextMs = 0;
    int keyReads = 0;
    double loadStartMs = 0, nextTryMs = 0, nextAskMs = 0;
    int calls = 0, asks = 0, refusals = 0, last = 2, resident = 0;
    std::vector<uint32_t> before;  // what the ped wore before the look
    bool haveBefore = false, changeSeen = false, stayUndressed = false;
    double dressedMs = 0;
    int reads = 0;
};

Json lookValue(const LookOp& s, bool applied) {
    return Json::object()
        .set("index", s.index)
        .set("lookId", hex32(s.id))
        .set("donorModel", s.donor ? hex(s.donor) : std::string("self"))
        .set("applied", applied)
        .set("dressCalls", s.calls)
        .set("fileRequests", s.asks)
        .set("filesResident", s.resident == 1)
        .set("elapsedMs", std::floor(nowMs() - s.startMs));
}

bool lookFail(LookOp& s, AsyncOp& self, const char* state, const std::string& reason) {
    g_lookBusy.erase(s.ped);
    note("looks.apply: look " + std::to_string(s.index) + " (" + hex32(s.id) + ") not put on " + self.target + ": " + reason);
    return finishOp(self, envelope(state, "engine.looks", self.target, lookValue(s, false), {}, {}, reason));
}

// The game took the look. `after`: what the ped wears now, when that could be read.
bool lookDone(LookOp& s, AsyncOp& self, const std::vector<uint32_t>* after, const std::string& warning) {
    g_lookBusy.erase(s.ped);
    Json value = lookValue(s, true);
    Json verification = Json::object().set("method", after ? "DirectEquipItem+component-readback" : "DirectEquipItem");
    bool changed = false;
    if (after) {
        int added = 0, removed = 0;
        for (const uint32_t item : *after) added += std::binary_search(s.before.begin(), s.before.end(), item) ? 0 : 1;
        for (const uint32_t item : s.before) removed += std::binary_search(after->begin(), after->end(), item) ? 0 : 1;
        changed = added > 0 || removed > 0;
        value.set("components", Json::object()
                                    .set("before", int(s.before.size()))
                                    .set("after", int(after->size()))
                                    .set("added", added)
                                    .set("removed", removed));
        verification.set("observations", s.reads);
    }
    std::vector<std::string> warnings;
    if (!warning.empty()) warnings.push_back(warning);
    if (s.stayUndressed) warnings.push_back("this ped has the stayUndressed policy: the look's clothing is stripped again");
    note("looks.apply: " + self.target + " in look " + std::to_string(s.index) + " (" + hex32(s.id) + "), " +
         std::to_string(s.calls) + " dressing call(s), " + std::to_string(s.asks) + " file request(s), components " +
         (changed ? "changed" : "not seen to change"));
    return finishOp(self, envelope(changed ? "verified" : "dispatched", "engine.looks", self.target, std::move(value),
                                   std::move(verification), std::move(warnings)));
}

// One frame of a look going on. true: finished.
bool stepLook(LookOp& s, AsyncOp& self) {
    const double now = nowMs();
    if (now < s.nextMs) return false;
    const uint64_t base = gameBaseAddr();
    uint64_t pedPtr = 0;

    if (s.phase == LookOp::Key) {
        // The look's key. Reading it can fault the first time after a model change and work a moment later, so a
        // faulted read is made again 0.2 s apart a few times, with the ped looked up again in between.
        if (s.keyReads > 0) {
            const int same = lookSamePed(base, s.ped, s.t, &pedPtr);
            if (same < 0) return lookFail(s, self, "failed", "fault reading the ped (looks disabled for this session)");
            if (!same) return lookFail(s, self, "failed", entityExists(s.ped) ? "the ped changed model" : "the ped is gone");
        }
        if (sehLookKey(base, s.t.number, uint32_t(s.index), s.key) <= 0) {
            if (++s.keyReads >= kKeyReads) return lookFail(s, self, "unavailable", "the game's looks couldn't be read just now: try again");
            s.nextMs = now + kKeyAgainEveryMs;
            return false;
        }
        uint32_t got = 0, under = 0;
        std::memcpy(&got, s.key, 4);
        std::memcpy(&under, s.key + 4, 4);
        if (got != s.id || under != s.t.filed) {
            g_knownLooks.erase(s.t.record);
            return lookFail(s, self, "refused", "the game's looks for this model changed: list them again");
        }
        s.phase = LookOp::Load;
        s.loadStartMs = now;
        s.nextTryMs = now + kFirstTryMs;
        s.nextAskMs = now;
    }

    if (s.phase == LookOp::Load) {
        // Its files asked for (again every second while they aren't in), then the ped dressed: as soon as the files
        // are in, or tried after 0.75 s and every 0.25 s while the game has no outfit record yet or says not yet.
        s.resident = sehLookResident(base, s.key);
        if (s.resident < 0) return lookFail(s, self, "failed", "the game's loader faulted (looks disabled for this session)");
        if (s.resident == 0 && now >= s.nextAskMs) {
            const int r = sehLookRequest(base, s.key);
            ++s.asks;
            s.nextAskMs = now + kAskEveryMs;
            if (r < 0) return lookFail(s, self, "failed", "the game's loader faulted (looks disabled for this session)");
            s.refusals = r ? 0 : s.refusals + 1;
            if (s.refusals >= kMostRefusals) return lookFail(s, self, "refused", "the game wouldn't load the look's files");
        }
        if (s.resident == 1 && !s.calls && s.nextTryMs > now) s.nextTryMs = now;  // in already: no need to wait for the first try
        if (now >= s.nextTryMs) {
            const int same = lookSamePed(base, s.ped, s.t, &pedPtr);
            if (same < 0) return lookFail(s, self, "failed", "fault reading the ped (looks disabled for this session)");
            if (!same) return lookFail(s, self, "failed", entityExists(s.ped) ? "the ped changed model" : "the ped is gone");
            s.last = sehDressLook(base, pedPtr, s.key);
            ++s.calls;
            if (s.last < 0) return lookFail(s, self, "failed", "the game's dressing faulted (looks disabled for this session)");
            if (s.last == 1) {
                s.phase = LookOp::Verify;
                s.dressedMs = now;
                s.nextMs = now + kVerifyEveryMs;
                return false;
            }
            s.nextTryMs = now + kRetryEveryMs;
        }
        if (now - s.loadStartMs >= kGiveUpAfterMs) {
            return lookFail(s, self, "timed_out", s.last == 2 ? "the look's files didn't load within 10 s"
                                                             : "the game didn't take the look within 10 s (the ped may be too far away to change)");
        }
        s.nextMs = now + kPollEveryMs;
        return false;
    }

    // Verify: the game took the look. Its pieces go on over the next frames, so the ped's components are read back
    // until they differ from what it wore before, and once more when they have settled.
    const int same = lookSamePed(base, s.ped, s.t, &pedPtr);
    if (same < 0) return lookDone(s, self, nullptr, "fault reading the ped after the game took the look (looks disabled for this session)");
    if (!same) return lookDone(s, self, nullptr, "the ped was gone or rebuilt before its components could be read back");
    std::vector<uint32_t> after;
    if (!s.haveBefore || !readWornItems(s.ped, after)) {
        return lookDone(s, self, nullptr, "the game took the look, but the ped's components couldn't be read back");
    }
    ++s.reads;
    if (after != s.before) {
        if (!s.changeSeen) {
            s.changeSeen = true;
            s.nextMs = now + kVerifySettleMs;
            return false;
        }
        return lookDone(s, self, &after, "");
    }
    if (now - s.dressedMs < kVerifyGiveUpMs) {
        s.nextMs = now + kVerifyEveryMs;
        return false;
    }
    return lookDone(s, self, &after, "the game took the look, but the ped's components read back unchanged (it may have worn this look already)");
}

// ---- Body ECS Controls (build 1794606036) ---------------------------------------------------
// more / less: the game's control ids for values above and below the character's own (less 0: one input only).
struct BodyCtl { const char* key; const char* label; const char* group; uint32_t more; uint32_t less; };
const BodyCtl kBodyControls[] = {
    {"chest_fat", "Chest Fat", "Chest", 0xFBC18785u, 0x47164EB7u},
    {"chest_muscle", "Chest Muscle", "Chest", 0xF8CA1901u, 0},
    {"breast_size", "Breast Size", "Chest", 0x377B0101u, 0x48F90678u},
    {"breast_height", "Breast Height", "Chest", 0xF9BC636Eu, 0x12B6DD5Fu},
    {"breast_spacing", "Breast Spacing", "Chest", 0xB3E7142Fu, 0x36C800C8u},
    {"breast_round", "Breast Roundness", "Chest", 0x8A7D0C78u, 0xB2EFCB7Fu},
    {"cleavage", "Cleavage", "Chest", 0xF9DC7B4Cu, 0xC7717EDFu},
    {"chest_height", "Chest Height", "Chest", 0xA064C82Bu, 0x9B89A2B0u},
    {"belly_fat", "Belly Fat", "Belly & Waist", 0xEFC858C0u, 0x74A5940Eu},
    {"belly_muscle", "Belly Muscle", "Belly & Waist", 0x860A629Au, 0},
    {"belly_round", "Belly Roundness", "Belly & Waist", 0xA1AEDE2Au, 0},
    {"love_handles", "Love Handles", "Belly & Waist", 0xB0C81E7Fu, 0x9FFEC641u},
    {"love_handles_muscle", "Love Handles Muscle", "Belly & Waist", 0x3F088CD7u, 0},
    {"hip_fat", "Hip Fat", "Hips & Butt", 0x0978BF99u, 0x596B89F1u},
    {"hip_muscle", "Hip Muscle", "Hips & Butt", 0xFC1AAED3u, 0},
    {"hip_width", "Hip Width", "Hips & Butt", 0x6C83D62Bu, 0},
    {"hip_height", "Hip Height", "Hips & Butt", 0xA64A2B22u, 0xEE16A69Cu},
    {"butt_fat", "Butt Fat", "Hips & Butt", 0xB65F7951u, 0x1D70BFC2u},
    {"butt_muscle", "Butt Muscle", "Hips & Butt", 0x2267FEEBu, 0},
    {"butt_size", "Butt Size", "Hips & Butt", 0x5A502AE2u, 0},
    {"thigh_fat", "Thigh Fat", "Legs", 0x525A6395u, 0x7636CA63u},
    {"thigh_muscle", "Thigh Muscle", "Legs", 0x9E37DC2Eu, 0},
    {"calf_fat", "Calf Fat", "Legs", 0x4C92B04Au, 0xB3925C52u},
    {"calf_muscle", "Calf Muscle", "Legs", 0x798AA11Fu, 0},
    {"shoulder_fat", "Shoulder Fat", "Arms & Shoulders", 0x6D8264CAu, 0xFB039566u},
    {"shoulder_muscle", "Shoulder Muscle", "Arms & Shoulders", 0xAB82DA7Bu, 0},
    {"upper_arm_fat", "Upper Arm Fat", "Arms & Shoulders", 0xC8A41369u, 0x5A7029E5u},
    {"upper_arm_muscle", "Upper Arm Muscle", "Arms & Shoulders", 0x37657A6Bu, 0},
    {"biceps", "Biceps", "Arms & Shoulders", 0xC0FD5915u, 0},
    {"triceps", "Triceps", "Arms & Shoulders", 0xA981E727u, 0},
    {"forearm_fat", "Forearm Fat", "Arms & Shoulders", 0x7E5F130Bu, 0x49C5AC98u},
    {"forearm_muscle", "Forearm Muscle", "Arms & Shoulders", 0x33C4E1EAu, 0},
    {"back_fat", "Back Fat", "Back & Neck", 0x722B3991u, 0xE79422CFu},
    {"back_muscle", "Back Muscle", "Back & Neck", 0x083E8443u, 0},
    {"neck_fat", "Neck Fat", "Back & Neck", 0x334633C1u, 0xEFC4DBFFu},
    {"neck_muscle", "Neck Muscle", "Back & Neck", 0x97D111CFu, 0},
};
constexpr float kCtlMin = -0.5f, kCtlMax = 1.5f;  // a control's value is kept inside this

// The id a request means: a control ("chest_fat", "Chest Fat"), its less-side input ("chest_fat_less"), an id as
// body.read prints an unnamed one ("0x47164EB7"), or the game's own name of a control (hashed). 0: none.
uint32_t controlId(const std::string& name) {
    const std::string low = lowerStr(name);
    for (const auto& c : kBodyControls) {
        if (low == c.key || low == lowerStr(c.label)) return c.more;
        if (c.less && low == std::string(c.key) + "_less") return c.less;
    }
    if (low.size() > 2 && low[0] == '0' && low[1] == 'x') {
        uint64_t id = 0;
        return parseCell(low, id) ? uint32_t(id) : 0u;
    }
    return low.empty() ? 0u : joaat(low.c_str());
}
std::string controlName(uint32_t id) {
    for (const auto& c : kBodyControls) {
        if (c.more == id) return c.key;
        if (c.less && c.less == id) return std::string(c.key) + "_less";
    }
    return hex32(id);
}

int g_bodyState = 0;
bool g_bodyFaulted = false;
std::string g_bodyWhy;
// A control's value from before body.apply first changed it, per ped: what body.reset writes back.
std::map<Ent, std::map<uint32_t, float>> g_bodyBaselines;

bool checkRealBody(std::string* why) {
    if (g_bodyFaulted) { if (why) *why = "body adapter disabled after fault"; return false; }
    if (g_bodyState != 0) { if (g_bodyState < 0 && why) *why = g_bodyWhy; return g_bodyState > 0; }
    g_bodyState = -1;
    std::string bw;
    if (!checkBuild1794606036(&bw)) { g_bodyWhy = bw; if (why) *why = g_bodyWhy; return false; }
    const Sig* sigs[] = {&mp::kResolveSig, &bd::kEntityFromIdSig, &bd::kSetParamSig};
    for (const auto* s : sigs) {
        if (!checkSig(s->rva, s->bytes, s->len)) {
            g_bodyWhy = "body ECS signature mismatch at RVA " + hex(s->rva);
            if (why) *why = g_bodyWhy;
            return false;
        }
    }
    g_bodyState = 1;
    return true;
}

uint64_t sehEcsEntity(uint64_t base, uint32_t ecsId) {
    __try { return reinterpret_cast<uintptr_t (*)(uint32_t)>(base + bd::kEntityFromIdRva)(ecsId); }
    __except (EXCEPTION_EXECUTE_HANDLER) { g_bodyFaulted = true; return 0; }
}
bool sehSetBodyParam(uint64_t base, uint64_t store, uint32_t id, float val) {
    __try {
        reinterpret_cast<void (*)(uintptr_t, uint32_t, float)>(base + bd::kSetParamRva)(uintptr_t(store), id, val);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) { g_bodyFaulted = true; return false; }
}

// A component of an ECS object by its type: the first of the type's six slot bytes that isn't "none" names the
// pointer to take.
uint64_t ecsComponent(uint64_t obj, size_t type) {
    uint8_t slots[bd::kCompSlotsPerType] = {};
    if (!readMem(obj + bd::kCompSlotsOff + type * bd::kCompSlotsPerType, slots, sizeof slots)) return 0;
    for (const uint8_t slot : slots) {
        if (slot == bd::kCompNoSlot) continue;
        uint64_t ptr = 0;
        return readMem(obj + bd::kCompPtrsOff + uint64_t(slot) * 8, &ptr, 8) ? ptr : 0;
    }
    return 0;
}

// The parameter store of a ped's body (bodyshape.cpp storeOf). why names the link that broke.
uint64_t bodyStoreOf(uint64_t base, uint64_t pedPtr, std::string& why) {
    uint32_t ecs = 0;
    if (!readMem(pedPtr + bd::kEcsOff, &ecs, 4) || !ecs) { why = "ped has no ECS handle"; return 0; }
    const uint64_t ent = sehEcsEntity(base, ecs);
    if (!ent) { why = g_bodyFaulted ? "the game's entity lookup faulted (body disabled for this session)" : "ped has no ECS entity"; return 0; }
    uint8_t t3 = 0, t1 = 0, t2 = 0;
    if (!readMem(base + bd::kType3Rva, &t3, 1) || !readMem(base + bd::kType1Rva, &t1, 1) || !readMem(base + bd::kType2Rva, &t2, 1)) {
        why = "the body component type indices can't be read";
        return 0;
    }
    uint64_t obj = 0, table = 0, store = 0;
    const uint64_t first = ecsComponent(ent, t3);
    if (!first || !readMem(first + bd::kType3ObjectOff, &obj, 8) || !obj) { why = "ped has no body parameter store (no type-3 component)"; return 0; }
    const uint64_t second = ecsComponent(obj, t1);
    if (!second || !readMem(second + bd::kType1TableOff, &table, 8) || !table) { why = "ped has no body parameter store (no type-1 component)"; return 0; }
    uint8_t index = bd::kTableNoIndex;
    if (!readMem(table + bd::kTableIndexOff + t2, &index, 1) || index == bd::kTableNoIndex ||
        !readMem(table + bd::kTableStoresOff + uint64_t(index) * 8, &store, 8) || !store) {
        why = "ped has no body parameter store (no type-2 entry)";
        return 0;
    }
    return store;
}

struct Dof { uint32_t id = 0; float value = 0; bool has = false; };

// The store's body controls (bodyshape.cpp dofsOf). False when the store doesn't look like one.
bool readStoreDofs(uint64_t store, std::vector<Dof>& out) {
    out.clear();
    uint64_t list = 0, values = 0;
    uint32_t count = 0;
    if (!readMem(store + bd::kStoreListOff, &list, 8) || !readMem(store + bd::kStoreCountOff, &count, 4) || count > bd::kStoreMaxEntries) return false;
    if (!count) return true;
    if (!readMem(store + bd::kStoreValuesOff, &values, 8)) values = 0;
    std::vector<uint8_t> raw(size_t(count) * bd::kStoreEntrySize);
    size_t have = count;
    if (!readMem(list, raw.data(), raw.size())) {  // not all of it in one read: entry by entry, up to the first that fails
        have = 0;
        while (have < count && readMem(list + have * bd::kStoreEntrySize, raw.data() + have * bd::kStoreEntrySize, bd::kStoreEntrySize)) ++have;
    }
    for (size_t k = 0; k < have; ++k) {
        const uint8_t* entry = raw.data() + k * bd::kStoreEntrySize;
        uint32_t type = 0;
        uint16_t slot = 0;
        Dof d;
        std::memcpy(&d.id, entry, 4);
        std::memcpy(&type, entry + bd::kStoreEntryTypeOff, 4);
        std::memcpy(&slot, entry + bd::kStoreEntrySlotOff, 2);
        if (type != bd::kBodyDofType) continue;
        if (values) d.has = readMem(values + uint64_t(slot) * 4, &d.value, 4) && std::isfinite(d.value);
        out.push_back(d);
    }
    return true;
}

// One ped's body controls: the simulator's, or the game's parameter store.
struct BodyView { const SimAdapterV1* sim = nullptr; Ent ped; uint64_t base = 0, store = 0; };

bool openBody(Ent ped, BodyView& v, std::string& why) {
    v = BodyView{};
    v.ped = ped;
    v.sim = simAdapter();
    if (v.sim) return true;
    v.base = gameBaseAddr();
    const uint64_t pedPtr = sehResolvePed(v.base, ped.a, ped.b, &g_bodyFaulted);
    if (!pedPtr) { why = g_bodyFaulted ? "fault reading the ped (body disabled for this session)" : "the game has no ped there"; return false; }
    v.store = bodyStoreOf(v.base, pedPtr, why);
    return v.store != 0;
}
bool readDofs(const BodyView& v, std::vector<Dof>& out, std::string& why) {
    out.clear();
    if (v.sim) {
        SimBodyDof buf[64] = {};
        const int n = v.sim->body_read(v.ped.a, v.ped.b, buf, 64);
        if (n < 0) { why = "ped has no body controls"; return false; }
        for (int i = 0; i < n; ++i) out.push_back(Dof{buf[i].id, buf[i].value, true});
        return true;
    }
    if (!readStoreDofs(v.store, out)) { why = "the ped's body parameter store can't be read"; return false; }
    return true;
}
bool writeDof(const BodyView& v, uint32_t id, float value) {
    if (v.sim) return v.sim->body_set && v.sim->body_set(v.ped.a, v.ped.b, id, value) != 0;
    return sehSetBodyParam(v.base, v.store, id, value);
}

struct BodyWant { std::string label; uint32_t id = 0; float value = 0; };
struct BodyOutcome {
    Json done = Json::object();     // label -> the value read back
    Json skipped = Json::object();  // label -> why not
    std::vector<uint32_t> doneIds;  // controls written and read back
    std::vector<uint32_t> goneIds;  // controls this ped doesn't have
};

// Writes each control with the game's setter and reads all of them back. Only controls the ped has, and whose value
// can be read, are written. keepBaseline: the value from before a control's first edit is kept for body.reset.
// False (why) when the ped's controls can't be reached at all.
bool writeControls(Ent ped, const std::vector<BodyWant>& wants, bool keepBaseline, BodyOutcome& out, std::string& why) {
    BodyView v;
    std::vector<Dof> before, after;
    if (!openBody(ped, v, why) || !readDofs(v, before, why)) return false;
    const auto find = [](const std::vector<Dof>& dofs, uint32_t id) -> const Dof* {
        for (const Dof& d : dofs)
            if (d.id == id) return &d;
        return nullptr;
    };
    std::vector<const BodyWant*> written;
    for (const BodyWant& w : wants) {
        const Dof* d = find(before, w.id);
        if (!d) { out.skipped.set(w.label.c_str(), "not a body control of this ped"); out.goneIds.push_back(w.id); continue; }
        if (!d->has) { out.skipped.set(w.label.c_str(), "its current value can't be read, so it couldn't be put back"); continue; }
        if (!writeDof(v, w.id, w.value)) {
            out.skipped.set(w.label.c_str(), v.sim ? "the control refused the value" : "the game's setter faulted (body disabled for this session)");
            if (!v.sim) break;  // the setter is off for the session
            continue;
        }
        if (keepBaseline) g_bodyBaselines[ped].emplace(w.id, d->value);  // only the first edit's: later ones keep it
        written.push_back(&w);
    }
    if (written.empty()) return true;
    std::string ignored;
    if (!readDofs(v, after, ignored)) after.clear();
    for (const BodyWant* w : written) {
        const Dof* d = find(after, w->id);
        if (d && d->has && std::fabs(d->value - w->value) <= 1e-3f) {
            out.done.set(w->label.c_str(), d->value);
            out.doneIds.push_back(w->id);
        } else {
            out.skipped.set(w->label.c_str(), "written, but it didn't read back");
        }
    }
    return true;
}

// Baselines of peds that are gone, dropped when the list has grown.
void pruneBaselines() {
    if (g_bodyBaselines.size() < 64) return;
    for (auto it = g_bodyBaselines.begin(); it != g_bodyBaselines.end();)
        it = entityExists(it->first) ? std::next(it) : g_bodyBaselines.erase(it);
}

}  // namespace

bool looksAvailable(std::string* why) {
    if (const SimAdapterV1* sim = simAdapter()) {
        const bool ok = sim->metaped_supported && sim->metaped_supported(gameBuild()) != 0 && sim->looks_list != nullptr;
        if (!ok && why) *why = "looks adapter disabled for build " + std::to_string(gameBuild());
        return ok;
    }
    return checkRealLooks(why);
}

bool bodyAvailable(std::string* why) {
    if (const SimAdapterV1* sim = simAdapter()) {
        const bool ok = sim->metaped_supported && sim->metaped_supported(gameBuild()) != 0 && sim->body_read != nullptr;
        if (!ok && why) *why = "body adapter disabled for build " + std::to_string(gameBuild());
        return ok;
    }
    return checkRealBody(why);
}

// looks.list { ped } or { model }: the looks of a ped's model, or of a model by name or 0x key with no ped at all.
Json opLooksList(const Json& req, std::string& err) {
    const bool byPed = req.has("ped") || req.has("entity");
    const Json* mv = req.get("model");
    if (!byPed && !mv) { err = "looks.list: \"ped\" (a ped) or \"model\" (a model name or 0x key) is required"; return {}; }
    Ent ped{};
    uint64_t model = 0;
    std::vector<std::string> warnings;
    if (byPed) {
        if (!parseReqEnt(req, "ped", ped, err)) return {};
        if (mv) warnings.push_back("both \"ped\" and \"model\" were given: these are the looks of the ped's own model");
    } else {
        if (!mv->isStr() || mv->s.empty()) { err = "looks.list: \"model\" must be a model name or a 0x key, as a string"; return {}; }
        model = modelKey(mv->s);
        if (!model) { err = "looks.list: invalid model \"" + mv->s + "\""; return {}; }
    }
    const std::string target = byPed ? ledgerIdOf(ped) : "model:" + hex(model);
    if (byPed && !entityExists(ped)) return envelope("failed", "engine.looks", target, {}, {}, {}, "ped does not exist");
    std::string why;
    if (!looksAvailable(&why)) return envelope("unsupported", "engine.looks", target, {}, {}, {}, why);

    if (const SimAdapterV1* sim = simAdapter()) {
        if (!byPed) {
            ped = simPedOfModel(model);
            if (!ped.valid()) {
                return envelope("unavailable", "engine.looks", target, {}, {}, {},
                                "the simulator reads a look table through a ped, and no tracked ped has this model");
            }
        } else {
            model = entityModel(ped);
        }
        uint32_t ids[kMostLooks] = {};
        uint32_t filed = 0;
        const int n = sim->looks_list(ped.a, ped.b, ids, kMostLooks, &filed);
        if (n < 0) return envelope("failed", "engine.looks", target, {}, {}, {}, "the entity is not a ped with looks");
        Json arr = Json::array();
        for (int i = 0; i < n; ++i) arr.push(Json::object().set("index", i).set("id", hex32(ids[i])));
        return envelope("verified", "engine.looks", target,
                        Json::object().set("count", n).set("filedHash", hex32(filed)).set("model", hex(model)).set("looks", std::move(arr)),
                        Json::object().set("method", "look-table-read"), std::move(warnings));
    }

    const uint64_t base = gameBaseAddr();
    LookTarget t;
    const LookRes r = byPed ? lookTargetOwn(base, ped, t, why) : lookTargetModel(base, model, t, why);
    if (r == LookRes::Faulted || r == LookRes::NoPed) return envelope("failed", "engine.looks", target, {}, {}, {}, why);
    if (r == LookRes::NoLooks && !byPed) return envelope("refused", "engine.looks", target, {}, {}, {}, why);
    if (byPed) model = entityModel(ped);
    std::vector<uint32_t> ids;
    if (r == LookRes::NoLooks) warnings.push_back(why);  // a ped whose model the game gives no looks to: none
    else if (!lookIds(base, t, ids, why)) return envelope("unavailable", "engine.looks", target, {}, {}, {}, why);
    Json arr = Json::array();
    for (size_t i = 0; i < ids.size(); ++i) arr.push(Json::object().set("index", int(i)).set("id", hex32(ids[i])));
    return envelope("verified", "engine.looks", target,
                    Json::object().set("count", int(ids.size())).set("filedHash", hex32(t.filed)).set("model", hex(model)).set("looks", std::move(arr)),
                    Json::object().set("method", "DefaultLook-table"), std::move(warnings));
}

// looks.apply { ped, index, donorModel?, async? }: look `index` of the ped's own model, or of another model, on the ped.
Json opLooksApply(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = ledgerIdOf(ped);
    if (!entityExists(ped)) return envelope("failed", "engine.looks", target, {}, {}, {}, "ped does not exist");
    std::string why;
    if (!looksAvailable(&why)) return envelope("unsupported", "engine.looks", target, {}, {}, {}, why);
    const double wanted = req.num("index", 0);
    if (!(wanted >= 0 && wanted < kMostLooks)) return envelope("refused", "engine.looks", target, {}, {}, {}, "no such look index for this model");
    const int index = int(wanted);
    uint64_t donor = 0;
    if (req.has("donorModel")) {
        const std::string name = req.str("donorModel");
        if (name.empty()) { err = "looks.apply: \"donorModel\" must be a model name or a 0x key, as a string"; return {}; }
        donor = modelKey(name);
    }
    const std::string donorText = donor ? hex(donor) : std::string("self");

    if (const SimAdapterV1* sim = simAdapter()) {
        char reason[128] = {};
        const int ok = sim->looks_apply ? sim->looks_apply(ped.a, ped.b, donor, index, reason, sizeof reason) : 0;
        // Read back: the look the ped wears now is the one that was asked for.
        uint32_t ids[kMostLooks] = {};
        uint32_t active = 0;
        const int n = ok ? sim->looks_list(ped.a, ped.b, ids, kMostLooks, &active) : -1;
        const bool worn = ok && index < n && active == ids[index];
        Json value = Json::object().set("index", index).set("donorModel", donorText).set("applied", ok != 0);
        if (index < n) value.set("lookId", hex32(ids[index]));
        return envelope(worn ? "verified" : (ok ? "dispatched" : "refused"), "engine.looks", target, std::move(value),
                        Json::object().set("method", "look-apply").set("readback", worn), {},
                        reason[0] ? std::string(reason) : std::string(ok ? "" : "the simulator has no look apply"));
    }

    if (g_lookBusy.count(ped)) return envelope("refused", "engine.looks", target, {}, {}, {}, "a look is already being put on this ped");
    const uint64_t base = gameBaseAddr();
    LookTarget t;
    const LookRes r = donor ? lookTargetDonor(base, ped, donor, t, why) : lookTargetOwn(base, ped, t, why);
    if (r != LookRes::Ok) return envelope(r == LookRes::NoLooks ? "refused" : "failed", "engine.looks", target, {}, {}, {}, why);
    std::vector<uint32_t> ids;
    if (!lookIds(base, t, ids, why)) return envelope("unavailable", "engine.looks", target, {}, {}, {}, why);
    if (ids.empty()) return envelope("refused", "engine.looks", target, {}, {}, {}, "this model has no looks of its own");
    if (index >= int(ids.size())) {
        return envelope("refused", "engine.looks", target, Json::object().set("index", index).set("count", int(ids.size())), {}, {},
                        "no such look index for this model: it has looks 0 to " + std::to_string(ids.size() - 1));
    }

    auto st = std::make_shared<LookOp>();
    st->ped = ped;
    st->t = t;
    st->donor = donor;
    st->index = index;
    st->id = ids[size_t(index)];
    st->startMs = nowMs();
    st->haveBefore = readWornItems(ped, st->before);
    st->stayUndressed = policyFor(ped).stayUndressed;
    g_lookBusy.insert(ped);

    AsyncOp aop;
    aop.op = "looks.apply";
    aop.provider = "engine.looks";
    aop.target = target;
    aop.cleanup = [st](AsyncOp&) { g_lookBusy.erase(st->ped); };
    aop.step = [st](AsyncOp& self, double) -> bool { return stepLook(*st, self); };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.looks", target,
                        Json::object().set("operationId", opId).set("index", index).set("lookId", hex32(st->id)).set("donorModel", donorText));
    }
    return Json::object().set("_asyncOpId", opId);
}

// looks.copy { from, to, index? }: a look of the source ped's model on the target ped.
Json opLooksCopy(const Json& req, std::string& err) {
    Ent src{}, dst{};
    if (!parseReqEnt(req, "from", src, err) || !parseReqEnt(req, "to", dst, err)) return {};
    if (!entityExists(src) || !entityExists(dst)) return envelope("failed", "engine.looks", ledgerIdOf(dst), {}, {}, {}, "source or target ped does not exist");
    Json applyReq = Json::object().set("ped", entStr(dst)).set("donorModel", hex(entityModel(src))).set("index", req.num("index", 0));
    if (req.has("async")) applyReq.set("async", req.boolean("async", false));
    return opLooksApply(applyReq, err);
}

// ---- Body Controls --------------------------------------------------------------------------
Json opBodySchema(const Json& /*req*/, std::string& /*err*/) {
    Json list = Json::array();
    for (const auto& c : kBodyControls) {
        list.push(Json::object()
                      .set("key", c.key)
                      .set("label", c.label)
                      .set("group", c.group)
                      .set("moreHash", hex32(c.more))
                      .set("lessHash", c.less ? hex32(c.less) : std::string(""))
                      .set("min", kCtlMin)
                      .set("max", kCtlMax));
    }
    std::string why;
    const bool ok = bodyAvailable(&why);
    return envelope(ok ? "verified" : "unsupported", "engine.body", "schema",
                    Json::object().set("controls", std::move(list)).set("count", int(std::size(kBodyControls))),
                    {}, {}, ok ? "" : why);
}

// body.read { ped }: the ped's body controls by name (a control's less-side input as "<key>_less").
Json opBodyRead(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = ledgerIdOf(ped);
    if (!entityExists(ped)) return envelope("failed", "engine.body", target, {}, {}, {}, "ped does not exist");
    std::string why;
    if (!bodyAvailable(&why)) return envelope("unsupported", "engine.body", target, {}, {}, {}, why);

    BodyView v;
    std::vector<Dof> dofs;
    if (!openBody(ped, v, why) || !readDofs(v, dofs, why)) return envelope("unavailable", "engine.body", target, {}, {}, {}, why);
    Json vals = Json::object();
    int found = 0;
    for (const Dof& d : dofs) {
        if (!d.has) continue;
        vals.set(controlName(d.id).c_str(), d.value);
        ++found;
    }
    const auto edits = g_bodyBaselines.find(ped);
    return envelope("verified", "engine.body", target,
                    Json::object()
                        .set("values", std::move(vals))
                        .set("count", found)
                        .set("present", int(dofs.size()))
                        .set("edited", edits != g_bodyBaselines.end() ? int(edits->second.size()) : 0),
                    Json::object().set("method", v.sim ? "ecs-parameter-read" : "ecs-parameter-store"));
}

// body.apply { ped, values: { control: value } }: writes the controls, keeping what each was before its first edit.
Json opBodyApply(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = ledgerIdOf(ped);
    if (!entityExists(ped)) return envelope("failed", "engine.body", target, {}, {}, {}, "ped does not exist");
    const Json* vals = req.get("values");
    if (!vals || !vals->isObj()) { err = "body.apply: \"values\" object required"; return {}; }
    std::string why;
    if (!bodyAvailable(&why)) return envelope("unsupported", "engine.body", target, {}, {}, {}, why);

    BodyOutcome out;
    std::vector<BodyWant> wants;
    for (const auto& kv : vals->o) {
        if (!kv.second.isNum() || !std::isfinite(kv.second.n)) { out.skipped.set(kv.first.c_str(), "not a number"); continue; }
        const uint32_t id = controlId(kv.first);
        if (!id) { out.skipped.set(kv.first.c_str(), "not a control name or id"); continue; }
        wants.push_back(BodyWant{kv.first, id, std::max(kCtlMin, std::min(kCtlMax, float(kv.second.n)))});
    }
    pruneBaselines();
    if (!wants.empty() && !writeControls(ped, wants, true, out, why)) return envelope("unavailable", "engine.body", target, {}, {}, {}, why);

    const int okCount = int(out.doneIds.size()), asked = int(vals->o.size());
    Json value = Json::object().set("applied", std::move(out.done)).set("count", okCount);
    if (!out.skipped.o.empty()) value.set("skipped", std::move(out.skipped));
    return envelope(okCount == 0 ? "failed" : (okCount == asked ? "verified" : "partial"), "engine.body", target, std::move(value),
                    Json::object().set("method", simAdapter() ? "ecs-parameter-readback" : "ecs-setter-readback").set("observations", okCount),
                    {}, okCount ? "" : "no body control was set");
}

// body.reset { ped }: every control body.apply changed on this ped, back to what it was before.
Json opBodyReset(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = ledgerIdOf(ped);
    const auto it = g_bodyBaselines.find(ped);
    if (it == g_bodyBaselines.end() || it->second.empty()) {
        if (it != g_bodyBaselines.end()) g_bodyBaselines.erase(it);
        return envelope("verified", "engine.body", target, Json::object().set("reset", 0).set("remaining", 0));
    }
    if (!entityExists(ped)) {
        g_bodyBaselines.erase(it);
        return envelope("failed", "engine.body", target, {}, {}, {}, "ped does not exist");
    }
    std::string why;
    if (!bodyAvailable(&why)) return envelope("unsupported", "engine.body", target, {}, {}, {}, why);

    std::vector<BodyWant> wants;
    for (const auto& kv : it->second) wants.push_back(BodyWant{controlName(kv.first), kv.first, kv.second});
    BodyOutcome out;
    if (!writeControls(ped, wants, false, out, why)) return envelope("unavailable", "engine.body", target, {}, {}, {}, why);
    // What went back is forgotten, and so is a control the ped no longer has; the rest is kept for another try.
    for (const uint32_t id : out.doneIds) it->second.erase(id);
    for (const uint32_t id : out.goneIds) it->second.erase(id);
    const int restored = int(out.doneIds.size()), remaining = int(it->second.size());
    if (!remaining) g_bodyBaselines.erase(it);
    Json value = Json::object().set("reset", restored).set("restored", std::move(out.done)).set("remaining", remaining);
    if (!out.skipped.o.empty()) value.set("skipped", std::move(out.skipped));
    return envelope(remaining == 0 ? "verified" : (restored > 0 ? "partial" : "failed"), "engine.body", target, std::move(value),
                    Json::object().set("method", simAdapter() ? "ecs-parameter-readback" : "ecs-setter-readback").set("observations", restored),
                    {}, remaining ? std::to_string(remaining) + " control(s) could not be put back" : "");
}

}  // namespace ks
