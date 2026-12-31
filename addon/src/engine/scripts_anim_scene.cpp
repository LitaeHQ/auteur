// Auteur - Script VM Introspection, Managed Script-Object Reflection, AnimScenes & Scenario Points.
//
// Evidence discipline: nothing here guesses a layout or fakes playback. What is live on build 1794606036:
//   - script threads with their script hashes, script start for scripts that take no arguments (once streamed in);
//   - the calling program's import table and the 136-byte type records of every module it imports;
//   - animation dictionaries (status / request / load until loaded / remove);
//   - AnimScene objects: CREATE_ANIM_SCENE and _FIND_SCENE_FOR_ENTITY, held across frames by the engine's own GC
//     pin (signature-verified), with their type record and first bytes for inspection.
// What stays pending is named as such: binding entities to a scene and starting or stopping it need the managed
// method / params schema, which one live VM-hook capture supplies (not yet recorded).
// json.h (shared) names a local like a member: its one /W4 note is not this file's to fix.
#pragma warning(push)
#pragma warning(disable : 4458)
#include "runtime/runtime.h"
#pragma warning(pop)
#include "runtime/borrowed.h"
#include "engine/perception.h"
#include "engine/pools.h"
#include "engine/hooks_mem.h"
#include "engine/builds/b1794606036.h"

#include <intrin.h>
#include <algorithm>
#include <map>
#include <memory>
#include <set>

namespace ks {
namespace {

namespace nat = b1794606036::nat;

// ---- Natives (ids and cell counts checked against the 1.0.2.1 NativeDB) ---------------------
constexpr uint64_t kNatHashOfThread = 0xCA4D7C2F8DB34762ull;        // (threadId) -> uint script name hash, 0 when ending
constexpr uint64_t kNatHasScriptLoaded = 0xBB37C9E0E033A2A5ull;     // HAS_SCRIPT_WITH_NAME_HASH_LOADED(hash) -> bool
// The build's only script request native: (hash, cancel token, Task<bool> type token) -> Task. It is never called
// here: the type token belongs to the calling program and a wrong one crashes the game.
constexpr uint64_t kNatRequestScriptAsync = 0xC1D326E309B1F532ull;
constexpr uint64_t kNatCreateAnimScene = 0x6E60C14FB1196778ull;     // (sceneHash, flags, playbackListHash, boolA, boolB) -> AnimScene*
constexpr uint64_t kNatCanCreateAnimScene = 0xEE566962A01B2640ull;  // (sceneHash) -> bool
constexpr uint64_t kNatIsAnimSceneRegistered = 0x900CAA52D9109732ull;  // (sceneHash) -> bool
constexpr uint64_t kNatFindSceneForEntity = 0x9537FF710F2109A1ull;  // (entity) -> AnimScene* or 0

// ---- Engine routines (RVAs, build 1794606036) -----------------------------------------------
constexpr AdrOf kGcPinRva = adr::gc_pin;    // void(uint64_t holder[4], void* obj); handle = (uint32_t)holder[0]
constexpr AdrOf kGcUnpinRva = adr::gc_unpin;  // void(uint64_t holder[4])

// Script program: +0x10 name hash, +0x2C own type count, +0x30 type records, +0x144 import count, +0x148 imports.
constexpr uint32_t kProgNameHashOff = 0x10, kProgTypeCountOff = 0x2C, kProgTypeRecordsOff = 0x30,
                   kProgImportCountOff = 0x144, kProgImportsOff = 0x148;
// Type record (136 bytes).
constexpr uint32_t kTypeRecordSize = 136, kRecIdentityOff = 0x10, kRecNameJoaatOff = 0x18, kRecGenericBaseOff = 0x34,
                   kRecFlagsOff = 0x6C, kRecInstanceSizeOff = 0x70;
constexpr uint32_t kRecValueTypeMask = 0x1Cu;
constexpr uint32_t kTaskOfTToken = 0x8000002Fu;  // generic base of a closed Task<T>
// TLS block: +0x1470 script heap context (strong-handle table at +0x1610, slot size at +0x161C), +0x1478 VM thread.
constexpr FldOf kHeapSlotSizeOff = fld::heap_slot_size;
constexpr FldOf kHeapSlotsOff = fld::heap_slots;
constexpr FldOf kTlsVmThreadOff = fld::vm_thread;
constexpr FldOf kTlsHeapCtxOff = fld::heap_context;

constexpr int kDefaultStackSize = 1424;
constexpr size_t kMaxManagedRefs = 16;
constexpr int kAnimSceneKindsAll = 31;  // what every game script passes to IS_ENTITY_PLAYING_ANIM_SCENE

std::map<int, uint32_t> g_startedThreads;  // thread id -> the script hash Auteur started there

struct ManagedRef {
    std::string id;
    std::string typeName;
    uint64_t typeHash = 0;
    double createdAt = 0;
    // The engine's strong handle: it keeps the object alive while the GC moves it.
    uint64_t holder[4] = {0, 0, 0, 0};
    bool pinned = false;
    bool isTask = false;
    uint32_t nameJoaat = 0;
    uint32_t instanceSize = 0;
    uint32_t sceneHash = 0;
    int ownerThread = 0;
    uint32_t ownerScript = 0;
    std::string source;
    std::vector<Ent> cast;  // who was bound to a scene Auteur made
    Vec3 plays{};           // where it was last seen to play
    bool playsKnown = false;
};
std::map<std::string, ManagedRef> g_objects;
int g_objectSeq = 0;

uint32_t parseHash(const Json& v) {
    if (v.isNum()) return uint32_t(v.n);
    if (v.isStr()) {
        if (v.s.size() > 2 && v.s[0] == '0' && (v.s[1] == 'x' || v.s[1] == 'X')) {
            uint64_t x = 0;
            if (parseCell(v.s, x)) return uint32_t(x);
        }
        return joaat(v.s.c_str());
    }
    return 0;
}

bool parseU64(const Json& v, uint64_t& out) {
    if (v.isNum() && v.n >= 0) {
        out = uint64_t(v.n);
        return true;
    }
    return v.isStr() && parseCell(v.s, out);
}

std::string hexBytes(const uint8_t* p, size_t n) {
    static const char kDigits[] = "0123456789ABCDEF";
    std::string out;
    out.reserve(n * 2 + n / 8);
    for (size_t i = 0; i < n; ++i) {
        if (i && i % 8 == 0) out += ' ';
        out += kDigits[p[i] >> 4];
        out += kDigits[p[i] & 0x0F];
    }
    return out;
}

// ---- The game's TLS block and the calling script program ------------------------------------
// The layer gives the game's TLS a slot of its own, so the slot is found: the one whose block holds a VM thread
// (+0x1478) with a vtable inside the image whose slot 4 answers a program that has an import table.
int g_tlsSlot = -1;

uint64_t tlsBlockAt(int slot) {
    uint64_t blk = 0;
    return readMem(__readgsqword(0x58) + uint64_t(slot) * 8, &blk, 8) ? blk : 0;
}

uint64_t sehProgramOfThread(uint64_t fn, uint64_t vmThread) {
    __try {
        return reinterpret_cast<uint64_t (*)(uint64_t)>(fn)(vmThread);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return 0;
    }
}

uint64_t programViaSlot(int slot, uint64_t base, uint64_t imgEnd) {
    const uint64_t blk = tlsBlockAt(slot);
    uint64_t ctx = 0, vt = 0, f4 = 0;
    if (!blk || !readMem(blk + kTlsVmThreadOff, &ctx, 8) || !ctx || !readMem(ctx, &vt, 8) || vt < base || vt >= imgEnd ||
        !readMem(vt + 0x20, &f4, 8) || f4 < base || f4 >= imgEnd)
        return 0;
    const uint64_t prog = sehProgramOfThread(f4, ctx);
    uint32_t count = 0;
    uint64_t tab = 0;
    if (!prog || !readMem(prog + kProgImportCountOff, &count, 4) || !count || count > 65536 ||
        !readMem(prog + kProgImportsOff, &tab, 8) || !readable(tab, 24))
        return 0;
    return prog;
}

uint64_t discoverScriptProgram(int* slotOut = nullptr) {
    if (simAdapter()) return 0;
    std::string why;
    if (!checkBuild1794606036(&why)) return 0;
    const uint64_t base = gameBaseAddr();
    const uint64_t imgEnd = base + b1794606036::kImageSize;
    if (g_tlsSlot >= 0) {
        if (const uint64_t p = programViaSlot(g_tlsSlot, base, imgEnd)) {
            if (slotOut) *slotOut = g_tlsSlot;
            return p;
        }
    }
    for (int slot = 0; slot < 128; ++slot) {
        if (const uint64_t p = programViaSlot(slot, base, imgEnd)) {
            g_tlsSlot = slot;
            if (slotOut) *slotOut = slot;
            return p;
        }
    }
    return 0;
}

// ---- Managed objects ------------------------------------------------------------------------
struct ObjInfo {
    bool ok = false;
    uint64_t record = 0, typeHash = 0;
    uint32_t nameJoaat = 0, flags = 0, genericBase = 0;
    uint16_t instanceSize = 0;
    std::string head;  // the object's first bytes, hex
};

// Managed object: +0x00 type record*, data from +0x08. A pointer a native returned is good for the current tick
// only (the GC moves objects), so this is called right away or on an address resolved from a pin.
ObjInfo inspectManaged(uint64_t obj, size_t dumpBytes = 64) {
    ObjInfo o;
    uint8_t rec[kTypeRecordSize] = {};
    if (!obj || !readMem(obj, &o.record, 8) || !readMem(o.record, rec, sizeof rec)) return o;
    std::memcpy(&o.typeHash, rec + kRecIdentityOff, 8);
    std::memcpy(&o.nameJoaat, rec + kRecNameJoaatOff, 4);
    std::memcpy(&o.genericBase, rec + kRecGenericBaseOff, 4);
    std::memcpy(&o.flags, rec + kRecFlagsOff, 4);
    std::memcpy(&o.instanceSize, rec + kRecInstanceSizeOff, 2);
    uint8_t bytes[512] = {};
    const size_t n = std::max<size_t>(8, std::min(dumpBytes, sizeof bytes));
    if (readMem(obj, bytes, n)) o.head = hexBytes(bytes, n);
    o.ok = true;
    return o;
}

void putObjInfo(Json& j, const ObjInfo& o) {
    j.set("typeHash", hex(o.typeHash))
        .set("nameJoaat", hex32(o.nameJoaat))
        .set("instanceSize", int(o.instanceSize))
        .set("typeFlags", hex32(o.flags))
        .set("isValueType", (o.flags & kRecValueTypeMask) != 0)
        .set("hex", o.head);
}

int g_gcState = 0;  // 0 unchecked, 1 ok, -1 refused
std::string g_gcWhy;

bool gcPinAvailable(std::string* why) {
    if (g_gcState == 0) {
        g_gcState = -1;
        std::string buildWhy;
        if (simAdapter()) g_gcWhy = "the simulator has no managed script heap";
        else if (!buildHas(GamePart::script_objects, &buildWhy)) g_gcWhy = buildWhy;
        else g_gcState = 1;
    }
    if (g_gcState < 0 && why) *why = g_gcWhy;
    return g_gcState > 0;
}

unsigned sehGcPin(uint64_t base, uint64_t* holder, uint64_t obj) {
    __try {
        reinterpret_cast<void(__fastcall*)(uint64_t*, void*)>(base + kGcPinRva)(holder, reinterpret_cast<void*>(obj));
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

unsigned sehGcUnpin(uint64_t base, uint64_t* holder) {
    __try {
        reinterpret_cast<void(__fastcall*)(uint64_t*)>(base + kGcUnpinRva)(holder);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
}

// Where a pinned object is now: heap context -> strong-handle table -> slot (handle bits 4..27), low 56 bits.
uint64_t resolvePinned(uint32_t handle) {
    int slot = -1;
    if (!handle || !discoverScriptProgram(&slot) || slot < 0) return 0;
    const uint64_t blk = tlsBlockAt(slot);
    uint64_t ctx = 0, slots = 0, v = 0;
    uint32_t stride = 0;
    if (!blk || !readMem(blk + kTlsHeapCtxOff, &ctx, 8) || !ctx || !readMem(ctx + kHeapSlotsOff, &slots, 8) || !slots ||
        !readMem(ctx + kHeapSlotSizeOff, &stride, 4) || !stride ||
        !readMem(slots + uint64_t((handle >> 4) & 0xFFFFFFu) * stride, &v, 8))
        return 0;
    return v & 0x00FFFFFFFFFFFFFFull;
}

uint32_t pinHandleOf(const ManagedRef& m) { return m.pinned ? uint32_t(m.holder[0]) : 0u; }

// Pins `obj` under a new tracked id. Empty id: refused or failed (why says so).
std::string trackPinned(uint64_t obj, const ObjInfo& info, const char* prefix, const char* typeName, std::string& why) {
    if (!gcPinAvailable(&why)) return {};
    if (g_objects.size() >= kMaxManagedRefs) {
        why = "the limit of " + std::to_string(kMaxManagedRefs) + " tracked managed objects is reached: object.release one first";
        return {};
    }
    const std::string id = std::string(prefix) + ":" + std::to_string(++g_objectSeq);
    ManagedRef& m = g_objects[id];  // pinned in place: the holder never moves afterwards
    m.id = id;
    m.typeName = typeName;
    m.typeHash = info.typeHash;
    m.nameJoaat = info.nameJoaat;
    m.instanceSize = info.instanceSize;
    m.isTask = info.genericBase == kTaskOfTToken;
    m.createdAt = nowMs();
    const unsigned fault = sehGcPin(gameBaseAddr(), m.holder, obj);
    if (fault || !uint32_t(m.holder[0])) {
        why = fault ? "gc_pin faulted (" + hex32(fault) + ")" : std::string("gc_pin gave no handle");
        if (fault) {
            g_gcState = -1;
            g_gcWhy = "GC pinning is disabled after an engine fault this session";
            evidenceRecord("scriptobjects:gc_pin", "faulted", why);
        }
        g_objects.erase(id);
        return {};
    }
    m.pinned = true;
    return id;
}

// Gives a pin back. A Task must be finished first: releasing a running one corrupted the script heap.
bool releasePin(ManagedRef& m, bool force, std::string& why) {
    if (!m.pinned) return true;
    if (!gcPinAvailable(&why)) return false;
    if (m.isTask && !force) {
        const uint64_t at = resolvePinned(pinHandleOf(m));
        uint8_t status = 0;
        if (!at || !readMem(at + 0x12, &status, 1) || status != 5) {
            why = "the object is a Task that has not finished (status " + std::to_string(int(status)) + "): releasing it now would corrupt the script heap";
            return false;
        }
    }
    const unsigned fault = sehGcUnpin(gameBaseAddr(), m.holder);
    m.pinned = false;  // never retried: after a fault the handle's state is unknown
    if (fault) {
        why = "gc_unpin faulted (" + hex32(fault) + ")";
        evidenceRecord("scriptobjects:gc_unpin", "faulted", why);
        return false;
    }
    return true;
}

// ---- Script threads -------------------------------------------------------------------------
bool threadScriptHash(int tid, uint32_t& out) {
    if (!hasNative(kNatHashOfThread)) return false;
    const uint64_t a1[1] = {uint64_t(uint32_t(tid))};
    uint64_t r[16] = {};
    if (rawCall(kNatHashOfThread, a1, 1, r) != 0) return false;
    out = uint32_t(r[0]);
    return true;
}

bool threadActive(int tid) {
    bool active = false;
    const uint64_t a2[2] = {uint64_t(uint32_t(tid)), 0};
    return callBool(nat::kIsThreadActive, a2, 2, &active) && active;
}

// A thread id is ours only while the thread still runs the script Auteur started there (ids are reused).
bool ownsThread(int tid) {
    const auto it = g_startedThreads.find(tid);
    if (it == g_startedThreads.end()) return false;
    uint32_t now = 0;
    if (threadScriptHash(tid, now) && now != it->second) {
        g_startedThreads.erase(it);
        return false;
    }
    return true;
}

int currentThreadId() {
    int64_t tid = 0;
    return hasNative(nat::kGetIdOfThisThread) && callInt(nat::kGetIdOfThisThread, nullptr, 0, &tid) ? int(tid) : 0;
}

// Thread ids running the script `hash` (needs the hash native).
std::vector<int> threadsRunning(uint32_t hash) {
    std::vector<int> out;
    if (simAdapter() || !hasNative(kNatHashOfThread) || !hasNative(nat::kScriptThreadIteratorReset) ||
        !hasNative(nat::kScriptThreadIteratorNext))
        return out;
    callVoid(nat::kScriptThreadIteratorReset, nullptr, 0);
    for (int guard = 0; guard < 2048; ++guard) {
        int64_t tid = 0;
        if (!callInt(nat::kScriptThreadIteratorNext, nullptr, 0, &tid) || tid <= 0) break;
        uint32_t h = 0;
        if (threadScriptHash(int(tid), h) && h == hash) out.push_back(int(tid));
    }
    return out;
}

bool scriptExists(uint32_t hash) {
    bool exists = false;
    const uint64_t a1[1] = {uint64_t(hash)};
    return hasNative(nat::kDoesScriptWithNameHashExist) && callBool(nat::kDoesScriptWithNameHashExist, a1, 1, &exists) && exists;
}

bool scriptLoaded(uint32_t hash) {
    bool loaded = false;
    const uint64_t a1[1] = {uint64_t(hash)};
    return hasNative(kNatHasScriptLoaded) && callBool(kNatHasScriptLoaded, a1, 1, &loaded) && loaded;
}

bool scriptStartSupported(std::string* why) {
    if (simAdapter()) {
        if (why) *why = "the simulator has no script store: script.start is live on build 1794606036 only";
        return false;
    }
    if (!checkBuild1794606036(why)) return false;
    if (!hasNative(nat::kDoesScriptWithNameHashExist) || !hasNative(kNatHasScriptLoaded) ||
        !hasNative(nat::kStartNewScriptWithNameHash) || !hasNative(nat::kIsThreadActive)) {
        if (why) *why = "a script start native is absent in this build";
        return false;
    }
    return true;
}

const char* const kNotLoadedReason =
    "the script's program is not streamed in, and the launcher only starts a streamed-in program. This build has no "
    "plain request native: its one request native (0xC1D326E309B1F532) takes a Task<bool> type token of the calling "
    "program that is not validated, so Auteur does not call it. Start it while the game has the script loaded";

// START_NEW_SCRIPT_WITH_NAME_HASH(hash, args = 0, stackSize, unread): only for a script that takes no arguments.
Json startLoadedScript(uint32_t hash, int stackSize) {
    const std::string target = hex32(hash);
    const uint64_t a4[4] = {uint64_t(hash), 0, uint64_t(uint32_t(stackSize)), 0};
    uint64_t r[16] = {};
    const unsigned fault = rawCall(nat::kStartNewScriptWithNameHash, a4, 4, r);
    Json value = Json::object();
    value.set("hash", target).set("stackSize", stackSize);
    if (fault) {
        return envelope("failed", "engine.scriptvm", target, value.set("started", false), {}, {},
                        "START_NEW_SCRIPT_WITH_NAME_HASH faulted (" + hex32(fault) + ")");
    }
    const int tid = int(uint32_t(r[0]));
    if (tid <= 0) {
        return envelope("failed", "engine.scriptvm", target, value.set("started", false).set("threadId", 0), {}, {},
                        "the launcher returned thread id 0: the script store refused the program");
    }
    g_startedThreads[tid] = hash;
    const bool active = threadActive(tid);
    uint32_t running = 0;
    const bool haveHash = threadScriptHash(tid, running);
    value.set("started", true).set("threadId", tid).set("active", active);
    if (haveHash) value.set("threadHash", hex32(running)).set("hashMatches", running == hash);
    const bool ok = active && (!haveHash || running == hash);
    return envelope(ok ? "verified" : "partial", "engine.scriptvm", target, std::move(value),
                    Json::object().set("method", "START_NEW_SCRIPT_WITH_NAME_HASH").set("check", "IS_THREAD_ACTIVE"),
                    {"the thread is Auteur's: script.stop ends it"},
                    ok ? "" : "a thread id came back but the thread does not read as active with this script");
}

// ---- Program type reflection ----------------------------------------------------------------
struct ImportEntry {
    uint64_t module;        // a program
    uint32_t nameHash;      // its name hash
    uint32_t staticOffset;
    uint32_t firstToken;    // this program's tokens for the module's types: [firstToken, endToken)
    uint32_t endToken;
};
static_assert(sizeof(ImportEntry) == 24, "import entries are 24 bytes");

struct TypeFilter {
    bool byModule = false, byName = false, byIdentity = false;
    uint32_t moduleHash = 0, nameJoaat = 0;
    uint64_t identityHash = 0;
};

struct TypeScan {
    uint32_t imports = 0;
    double totalTypes = 0;
    size_t matched = 0;
    bool truncated = false;
    Json types = Json::array();
    Json modules = Json::array();
};

// Entry 0 is the program itself, the rest are its imports. A token selects a record of the entry whose range
// holds it: records = *(module + 0x30), record = records + 136 * (token - firstToken).
void scanTypes(uint64_t prog, const TypeFilter& f, size_t offset, size_t limit, TypeScan& out) {
    uint64_t tab = 0;
    if (!readMem(prog + kProgImportCountOff, &out.imports, 4) || !readMem(prog + kProgImportsOff, &tab, 8)) return;
    const uint32_t imports = std::min<uint32_t>(out.imports, 4096);
    constexpr uint32_t kChunk = 128;
    std::vector<uint8_t> buf(size_t(kChunk) * kTypeRecordSize);
    bool full = false;
    for (uint32_t i = 0; i < imports; ++i) {
        ImportEntry e{};
        if (!readMem(tab + uint64_t(i) * sizeof e, &e, sizeof e)) break;
        uint32_t ownCount = 0;
        uint64_t records = 0;
        const bool moduleOk = e.module && readMem(e.module + kProgTypeCountOff, &ownCount, 4) &&
                              readMem(e.module + kProgTypeRecordsOff, &records, 8) && records;
        uint32_t count = e.endToken > e.firstToken ? e.endToken - e.firstToken : 0;
        const bool beyondOwn = moduleOk && ownCount && count > ownCount;
        if (beyondOwn) count = ownCount;  // never read past the module's own record array
        count = std::min<uint32_t>(count, 1u << 20);
        out.totalTypes += count;
        if (out.modules.a.size() < 256) {
            Json m = Json::object();
            m.set("index", int(i))
                .set("moduleHash", hex32(e.nameHash))
                .set("staticOffset", e.staticOffset)
                .set("firstToken", hex32(e.firstToken))
                .set("endToken", hex32(e.endToken))
                .set("types", count)
                .set("ownCount", ownCount)
                .set("readable", moduleOk);
            if (beyondOwn) m.set("rangeExceedsOwnCount", true);
            out.modules.push(std::move(m));
        }
        if (!moduleOk || full || (f.byModule && e.nameHash != f.moduleHash)) continue;
        for (uint32_t first = 0; first < count && !full; first += kChunk) {
            const uint32_t n = std::min(kChunk, count - first);
            if (!readMem(records + uint64_t(first) * kTypeRecordSize, buf.data(), size_t(n) * kTypeRecordSize)) break;
            for (uint32_t k = 0; k < n; ++k) {
                const uint8_t* rec = buf.data() + size_t(k) * kTypeRecordSize;
                uint64_t identity = 0;
                uint32_t nameJoaat = 0, flags = 0;
                uint16_t instanceSize = 0;
                std::memcpy(&identity, rec + kRecIdentityOff, 8);
                std::memcpy(&nameJoaat, rec + kRecNameJoaatOff, 4);
                std::memcpy(&flags, rec + kRecFlagsOff, 4);
                std::memcpy(&instanceSize, rec + kRecInstanceSizeOff, 2);
                if ((f.byIdentity && identity != f.identityHash) || (f.byName && nameJoaat != f.nameJoaat)) continue;
                if (out.types.a.size() >= limit) {  // one more match than fits: say so and stop reading
                    out.truncated = true;
                    full = true;
                    break;
                }
                if (out.matched++ < offset) continue;
                out.types.push(Json::object()
                                   .set("token", hex32(e.firstToken + first + k))
                                   // Where the record is in memory: what an object of this type holds at +0x00.
                                   .set("record", hex(records + uint64_t(first + k) * kTypeRecordSize))
                                   .set("typeIndex", double(first + k))
                                   .set("moduleIndex", int(i))
                                   .set("moduleHash", hex32(e.nameHash))
                                   .set("identityHash", hex(identity))
                                   .set("nameJoaat", hex32(nameJoaat))
                                   .set("flags", hex32(flags))
                                   .set("isValueType", (flags & kRecValueTypeMask) != 0)
                                   .set("isForwarded", int32_t(flags) < 0)
                                   .set("instanceSize", int(instanceSize)));
            }
        }
    }
}

// "nameJoaat" (a hash) or "name" ("Namespace.Name", hashed here), "moduleHash" (a hash or a script name),
// "identityHash" / "hash" (64-bit). false: a filter was given but is not a hash.
bool parseTypeFilter(const Json& req, TypeFilter& f, std::string& err, const char* op) {
    if (const Json* v = req.get("moduleHash")) {
        f.byModule = true;
        f.moduleHash = parseHash(*v);
    }
    if (const Json* v = req.get("nameJoaat")) {
        f.byName = true;
        f.nameJoaat = parseHash(*v);
    } else if (const Json* n = req.get("name")) {
        f.byName = true;
        f.nameJoaat = parseHash(*n);
    }
    const Json* id = req.get("identityHash");
    if (!id) id = req.get("hash");
    if (id) {
        if (!parseU64(*id, f.identityHash)) {
            err = std::string(op) + ": the identity hash must be a 64-bit number (\"0x...\")";
            return false;
        }
        f.byIdentity = true;
    }
    return true;
}

// ---- Animation dictionaries -----------------------------------------------------------------
// The game takes the dictionary's name hash.
bool dictLoaded(uint32_t d) {
    bool loaded = false;
    const uint64_t a1[1] = {d};
    return callBool(nat::kHasAnimDictLoaded, a1, 1, &loaded) && loaded;
}

Json dictValue(uint32_t d, const std::string& action, bool exists, bool loaded) {
    return Json::object().set("hash", hex32(d)).set("exists", exists).set("loaded", loaded).set("action", action);
}

// ---- AnimScenes -----------------------------------------------------------------------------
bool animSceneLive(std::string* why) {
    if (simAdapter()) {
        if (why) *why = "the simulator has no AnimScene manager";
        return false;
    }
    return checkBuild1794606036(why);
}

// The ped's AnimScene object, as the game wraps it. Read-only on the engine side, but each call allocates a managed
// wrapper: the pointer is good for this tick only unless it is pinned.
bool findSceneObject(Ent ped, uint64_t& objOut, unsigned& faultOut) {
    objOut = 0;
    const uint64_t a2[2] = {ped.a, ped.b};
    uint64_t r[16] = {};
    faultOut = rawCall(kNatFindSceneForEntity, a2, 2, r);
    if (faultOut) return false;
    objOut = r[0];
    return true;
}

bool sceneNativeBool(uint64_t id, uint32_t hash, bool& out) {
    const uint64_t a1[1] = {uint64_t(hash)};
    return hasNative(id) && callBool(id, a1, 1, &out);
}

// Which tracked object a request names. Over the pipe "id" is the request's own id, so the object's id travels as
// "objectId" (or "object"); a string "id" is still taken, for a caller that sets nothing else.
std::string objectIdOf(const Json& req) {
    std::string id = req.str("objectId");
    if (id.empty()) id = req.str("object");
    if (id.empty()) id = req.str("id");
    return id;
}

const char* const kSceneMethodsReason =
    "bind, start, stop and the scene's variables go through the AnimScene type's engine methods (SetEntity, Load, "
    "Start, Abort, SetBool...), which need build 1794606036's engine method table";

}  // namespace

bool scriptVmAvailable(std::string* why) {
    if (const SimAdapterV1* sim = simAdapter()) {
        const bool ok = sim->script_threads != nullptr;
        if (!ok && why) *why = "simulator script_threads unavailable";
        return ok;
    }
    const bool ok = hasNative(nat::kScriptThreadIteratorReset) && hasNative(nat::kScriptThreadIteratorNext) &&
                    hasNative(nat::kIsThreadActive);
    if (!ok && why) *why = "script thread iterator natives absent in this build";
    return ok;
}

bool scriptObjectsAvailable(std::string* why) {
    if (simAdapter()) {
        if (why) *why = "the simulator has no script programs to look into";
        return false;
    }
    if (!checkBuild1794606036(why)) return false;
    return true;
}

void scriptObjectsReleaseAll() {
    for (auto& kv : g_objects) {
        std::string ignored;
        releasePin(kv.second, false, ignored);
    }
    // A Task that is still running keeps its pin (a small leak): releasing it would corrupt the heap.
    g_objects.clear();
}

// ---- Script VM Operations -------------------------------------------------------------------
Json opScriptThreads(const Json& /*req*/, std::string& /*err*/) {
    std::string why;
    if (!scriptVmAvailable(&why)) return envelope("unsupported", "engine.scriptvm", "threads", {}, {}, {}, why);

    Json threads = Json::array();
    if (const SimAdapterV1* sim = simAdapter(); sim && sim->script_threads) {
        int ids[64] = {};
        char names[64][64] = {};
        const int n = sim->script_threads(ids, names, 64);
        for (int i = 0; i < n; ++i) {
            threads.push(Json::object()
                             .set("id", ids[i])
                             .set("name", std::string(names[i]))
                             .set("hash", hex32(joaat(names[i])))
                             .set("ownedByAuteur", g_startedThreads.count(ids[i]) > 0));
        }
        return envelope("verified", "engine.scriptvm", "threads",
                        Json::object().set("threads", std::move(threads)).set("count", n),
                        Json::object().set("method", "sim-script-threads"));
    }

    const bool haveHash = hasNative(kNatHashOfThread);
    callVoid(nat::kScriptThreadIteratorReset, nullptr, 0);
    std::vector<int> ids;
    for (int guard = 0; guard < 2048; ++guard) {
        int64_t tid = 0;
        if (!callInt(nat::kScriptThreadIteratorNext, nullptr, 0, &tid) || tid <= 0) break;
        ids.push_back(int(tid));
    }
    // The hashes are read after the iteration is over, so nothing else runs between two iterator steps.
    for (int tid : ids) {
        Json t = Json::object();
        t.set("id", tid).set("active", threadActive(tid));
        if (haveHash) {
            uint32_t h = 0;
            t.set("hash", threadScriptHash(tid, h) ? Json(hex32(h)) : Json());
        }
        t.set("ownedByAuteur", ownsThread(tid));
        threads.push(std::move(t));
    }
    std::vector<std::string> warnings;
    if (!haveHash) warnings.push_back("the thread hash native (0xCA4D7C2F8DB34762) is absent in this build: threads are listed without their script hash");
    return envelope("verified", "engine.scriptvm", "threads",
                    Json::object().set("threads", std::move(threads)).set("count", double(ids.size())),
                    Json::object().set("method", haveHash ? "SCRIPT_THREAD_ITERATOR + thread hash native" : "SCRIPT_THREAD_ITERATOR"),
                    std::move(warnings));
}

Json opScriptDescribe(const Json& req, std::string& err) {
    const Json* sv = req.get("script");
    if (!sv) { err = "script.describe: \"script\" name or hash required"; return {}; }
    const uint32_t hash = parseHash(*sv);
    const bool exists = scriptExists(hash);
    const bool loaded = scriptLoaded(hash);
    std::string why;
    const bool startOk = scriptStartSupported(&why);
    Json running = Json::array();
    for (int tid : threadsRunning(hash)) running.push(tid);

    Json missing = Json::array();
    if (!startOk) missing.push(why);
    else if (exists && !loaded) missing.push(kNotLoadedReason);
    const bool isRunning = !running.a.empty();
    Json value = Json::object();
    value.set("hash", hex32(hash))
        .set("exists", exists)
        .set("loaded", hasNative(kNatHasScriptLoaded) ? Json(loaded) : Json())
        .set("startSupported", startOk)
        .set("startableNow", startOk && exists && loaded)
        .set("startArguments", "none: only scripts that take no arguments can be started")
        .set("defaultStackSize", kDefaultStackSize)
        .set("runningThreads", std::move(running))
        .set("requestNative", Json::object()
                                  .set("id", hex(kNatRequestScriptAsync))
                                  .set("used", false)
                                  .set("why", "needs a Task<bool> type token of the calling program that is not validated"))
        .set("missingPrerequisites", std::move(missing));
    std::vector<std::string> warnings;
    if (isRunning) warnings.push_back("the script is already running: script.start refuses a second copy unless allowDuplicate is true");
    return envelope("verified", "engine.scriptvm", hex32(hash), std::move(value),
                    Json::object().set("method", "DOES_SCRIPT_WITH_NAME_HASH_EXIST + HAS_SCRIPT_WITH_NAME_HASH_LOADED"), std::move(warnings));
}

Json opScriptStart(const Json& req, std::string& err) {
    const Json* sv = req.get("script");
    if (!sv) { err = "script.start: \"script\" name or hash required"; return {}; }
    const uint32_t hash = parseHash(*sv);
    if (!hash) { err = "script.start: \"script\" is not a name or a hash"; return {}; }
    const std::string target = hex32(hash);
    const Json notStarted = Json::object().set("hash", target).set("started", false);

    std::string why;
    if (!scriptStartSupported(&why)) return envelope("unsupported", "engine.scriptvm", target, notStarted, {}, {}, why);
    if (const Json* args = req.get("args"); args && !args->isNull()) {
        return envelope("refused", "engine.scriptvm", target, notStarted, {}, {},
                        "only scripts that take no arguments can be started: an argument object is a managed script object whose type is not validated");
    }
    if (!scriptExists(hash)) {
        return envelope("failed", "engine.scriptvm", target, Json::object().set("hash", target).set("started", false).set("exists", false),
                        Json::object().set("method", "DOES_SCRIPT_WITH_NAME_HASH_EXIST"), {}, "no script with this name hash exists");
    }
    if (!req.boolean("allowDuplicate", false)) {
        const std::vector<int> already = threadsRunning(hash);
        if (!already.empty()) {
            Json ids = Json::array();
            for (int tid : already) ids.push(tid);
            return envelope("refused", "engine.scriptvm", target,
                            Json::object().set("hash", target).set("started", false).set("runningThreads", std::move(ids)), {}, {},
                            "the script is already running; a second copy of a game script can break the game (pass allowDuplicate: true to start one anyway)");
        }
    }
    const int stackSize = int(std::max(64.0, std::min(1048576.0, std::floor(req.num("stackSize", double(kDefaultStackSize))))));
    const double timeoutMs = std::max(0.0, std::min(30000.0, req.num("timeoutMs", 4000.0)));

    if (scriptLoaded(hash)) return startLoadedScript(hash, stackSize);
    if (timeoutMs <= 0.0) {
        return envelope("unavailable", "engine.scriptvm", target, Json::object().set("hash", target).set("started", false).set("loaded", false),
                        Json::object().set("method", "HAS_SCRIPT_WITH_NAME_HASH_LOADED"), {}, kNotLoadedReason);
    }

    // Not streamed in: wait for the game to load it (nothing here can request it), then start it.
    struct Pending {
        uint32_t hash = 0;
        int stackSize = 0;
        double deadlineMs = 0, timeoutMs = 0;
    };
    auto st = std::make_shared<Pending>();
    st->hash = hash;
    st->stackSize = stackSize;
    st->timeoutMs = timeoutMs;
    st->deadlineMs = nowMs() + timeoutMs;

    AsyncOp aop;
    aop.op = "script.start";
    aop.provider = "engine.scriptvm";
    aop.target = target;
    aop.step = [st](AsyncOp& self, double) -> bool {
        if (!scriptLoaded(st->hash)) {
            if (nowMs() < st->deadlineMs) return false;
            self.state = "timed_out";
            self.result = envelope("timed_out", "engine.scriptvm", self.target,
                                   Json::object().set("hash", self.target).set("started", false).set("loaded", false).set("waitedMs", st->timeoutMs),
                                   Json::object().set("method", "HAS_SCRIPT_WITH_NAME_HASH_LOADED"), {}, kNotLoadedReason);
            return true;
        }
        self.result = startLoadedScript(st->hash, st->stackSize);
        const std::string state = self.result.str("state");
        self.state = state == "verified" || state == "partial" ? state : "failed";
        if (self.state == "failed") self.error = self.result.str("reason");
        return true;
    };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.scriptvm", target, Json::object().set("operationId", opId).set("hash", target).set("waitingFor", "loaded"));
    }
    return Json::object().set("_asyncOpId", opId);
}

Json opScriptStatus(const Json& req, std::string& err) {
    const int tid = int(req.num("threadId", 0));
    if (tid <= 0) { err = "script.status: \"threadId\" > 0 required"; return {}; }
    bool active = false;
    if (hasNative(nat::kIsThreadActive)) active = threadActive(tid);
    Json value = Json::object();
    value.set("threadId", tid).set("active", active);
    uint32_t h = 0;
    if (!simAdapter() && threadScriptHash(tid, h)) value.set("hash", hex32(h));
    value.set("ownedByAuteur", ownsThread(tid));
    return envelope("verified", "engine.scriptvm", "thread:" + std::to_string(tid), std::move(value),
                    Json::object().set("method", "IS_THREAD_ACTIVE"));
}

Json opScriptStop(const Json& req, std::string& err) {
    const int tid = int(req.num("threadId", 0));
    if (tid <= 0) { err = "script.stop: \"threadId\" > 0 required"; return {}; }
    const bool force = req.boolean("force", false);
    if (!force && !ownsThread(tid)) {
        return envelope("refused", "engine.scriptvm", "thread:" + std::to_string(tid),
                        Json::object().set("terminated", false), {}, {},
                        "refusing to terminate a game script thread not started by Auteur (pass force: true to override)");
    }
    if (!hasNative(nat::kTerminateThread)) {
        return envelope("unsupported", "engine.scriptvm", "thread:" + std::to_string(tid), {}, {}, {}, "TERMINATE_THREAD absent");
    }
    const uint64_t a[1] = {uint64_t(uint32_t(tid))};
    callVoid(nat::kTerminateThread, a, 1);
    g_startedThreads.erase(tid);
    return envelope("verified", "engine.scriptvm", "thread:" + std::to_string(tid), Json::object().set("terminated", true));
}

// ---- Read-Only Managed Script-Object Type Reflection ----------------------------------------
Json opScriptTypes(const Json& req, std::string& err) {
    std::string why;
    if (!scriptObjectsAvailable(&why)) {
        return envelope("unsupported", "engine.scriptobjects", "types", {}, {}, {}, why);
    }
    TypeFilter f;
    if (!parseTypeFilter(req, f, err, "script.types")) return {};
    int slot = -1;
    const uint64_t prog = discoverScriptProgram(&slot);
    if (!prog) {
        return envelope("unavailable", "engine.scriptobjects", "types", {}, {}, {},
                        "could not locate active TLS script program on this fiber");
    }
    const size_t limit = size_t(std::max(1.0, std::min(2048.0, req.num("limit", 128.0))));
    const size_t offset = size_t(std::max(0.0, std::min(4.0e6, req.num("offset", 0.0))));
    TypeScan scan;
    scanTypes(prog, f, offset, limit, scan);
    uint32_t programHash = 0;
    readMem(prog + kProgNameHashOff, &programHash, 4);
    Json value = Json::object();
    value.set("tlsSlot", slot)
        .set("programHash", hex32(programHash))
        .set("imports", scan.imports)
        .set("totalTypes", scan.totalTypes)
        .set("offset", double(offset))
        .set("returned", double(scan.types.a.size()))
        .set("truncated", scan.truncated)
        .set("types", std::move(scan.types));
    if (req.boolean("modules", true)) value.set("modules", std::move(scan.modules));
    return envelope("verified", "engine.scriptobjects", "types", std::move(value),
                    Json::object().set("method", "tls-script-program-import-table").set("recordSize", int(kTypeRecordSize)),
                    {"the program is the one of the game script this frame runs on: tokens are per program, a type's identity is its hash"});
}

Json opScriptType(const Json& req, std::string& err) {
    TypeFilter f;
    if (!parseTypeFilter(req, f, err, "script.type")) return {};
    if (!f.byIdentity && !f.byName) { err = "script.type: \"hash\" (64-bit identity hash) or \"nameJoaat\" / \"name\" required"; return {}; }
    const std::string want = f.byIdentity ? hex(f.identityHash) : hex32(f.nameJoaat);
    std::string why;
    if (!scriptObjectsAvailable(&why)) return envelope("unsupported", "engine.scriptobjects", want, {}, {}, {}, why);
    int slot = -1;
    const uint64_t prog = discoverScriptProgram(&slot);
    if (!prog) {
        return envelope("unavailable", "engine.scriptobjects", want, {}, {}, {},
                        "could not locate active TLS script program on this fiber");
    }
    TypeScan scan;
    scanTypes(prog, f, 0, 16, scan);
    if (scan.types.a.empty()) {
        return envelope("failed", "engine.scriptobjects", want, {}, {}, {}, "no type record with this hash is in the current script program or its imports");
    }
    Json value = scan.types.a[0];
    value.set("matches", double(scan.types.a.size()));
    // A module imported twice, or a type forwarded from another module, shows up under more than one token.
    if (scan.types.a.size() > 1) value.set("all", std::move(scan.types));
    return envelope("verified", "engine.scriptobjects", want, std::move(value),
                    Json::object().set("method", "tls-script-program-import-table").set("tlsSlot", slot));
}

Json opObjectDescribe(const Json& req, std::string& err) {
    const std::string id = objectIdOf(req);
    if (id.empty()) { err = "object.describe: \"objectId\" required"; return {}; }
    auto it = g_objects.find(id);
    if (it == g_objects.end()) { err = "object.describe: unknown managed object \"" + id + "\""; return {}; }
    const ManagedRef& m = it->second;
    Json value = Json::object();
    value.set("objectId", id)
        .set("typeName", m.typeName)
        .set("typeHash", hex(m.typeHash))
        .set("nameJoaat", hex32(m.nameJoaat))
        .set("instanceSize", double(m.instanceSize))
        .set("source", m.source)
        .set("ageMs", std::floor(nowMs() - m.createdAt))
        .set("pinned", m.pinned);
    if (m.sceneHash) value.set("sceneHash", hex32(m.sceneHash));
    std::vector<std::string> warnings;
    if (m.ownerThread > 0) {
        const bool alive = threadActive(m.ownerThread);
        value.set("ownerThread", m.ownerThread).set("ownerScript", hex32(m.ownerScript)).set("ownerActive", alive);
        if (!alive) warnings.push_back("the script thread that owns this object has ended: an AnimScene dies with its script");
    }
    if (m.pinned) {
        value.set("pinHandle", hex32(pinHandleOf(m)));
        const uint64_t at = resolvePinned(pinHandleOf(m));
        const size_t dump = size_t(std::max(8.0, std::min(512.0, req.num("dumpBytes", 64.0))));
        const ObjInfo now = at ? inspectManaged(at, dump) : ObjInfo{};
        if (now.ok) {
            value.set("address", hex(at)).set("typeMatches", now.typeHash == m.typeHash).set("hex", now.head);
        } else {
            value.set("address", Json());
            warnings.push_back("the pinned object's current address could not be resolved on this frame");
        }
    }
    if (!m.cast.empty()) {
        Json cast = Json::array();
        for (const Ent& e : m.cast) {
            Vec3 at{};
            const uint64_t a3[3] = {e.a, e.b, 0};
            const bool there = entityExists(e) && callVec3(nat::kGetEntityCoords, a3, 3, &at);
            cast.push(Json::object().set("entity", entStr(e)).set("pos", there ? vec3Json(at) : Json()));
        }
        value.set("cast", std::move(cast)).set("plays", m.playsKnown ? vec3Json(m.plays) : Json());
    }
    return envelope("verified", "engine.scriptobjects", id, std::move(value), Json::object().set("method", "gc-strong-handle"), std::move(warnings));
}

constexpr const char* kBorrowedScene = "scene";
static bool sceneGiveBack(const std::string& id, bool force, Json& value, std::string& why);
Json opObjectRelease(const Json& req, std::string& err) {
    const std::string id = objectIdOf(req);
    if (id.empty()) { err = "object.release: \"objectId\" required"; return {}; }
    auto it = g_objects.find(id);
    if (it == g_objects.end()) {
        return envelope("failed", "engine.scriptobjects", id, Json::object().set("released", false), {}, {}, "unknown managed object");
    }
    const bool wasPinned = it->second.pinned;
    std::string why;
    Json value = Json::object();
    const bool let = sceneGiveBack(id, req.boolean("force", false), value, why);
    if (!let && g_objects.count(id))
        return envelope("refused", "engine.scriptobjects", id, value.set("released", false).set("pinned", true), {}, {}, why);
    borrowReturned(kBorrowedScene, id);
    value.set("released", true).set("unpinned", let && wasPinned);
    return envelope(let && why.empty() ? "verified" : "partial", "engine.scriptobjects", id, std::move(value),
                    Json::object().set("method", wasPinned ? "gc_unpin" : "untracked"), {}, why);
}

// ---- Engine type methods ----------------------------------------------------------------------
// A managed object's type record (+0x00) holds its virtual slot table at +0x58 and the slot count at +0x7E. A slot
// entry whose bits 32..39 are 0xFF and whose bit 19 is set names an engine method: index (entry & 0x7FFFF) into the
// engine's method descriptor table, whose address is kept at RVA 0x098C4848 (the VM's resolver at 0x055C6B00 reads
// it). A descriptor (0x30 bytes): +0x00 the method name's case-sensitive one-at-a-time hash, +0x04 its token,
// +0x08 argument kinds, +0x14 result cells, +0x15 argument cells (this included), +0x1C the owning type's token,
// +0x20 the handler, void(NativeContext*), which the VM calls exactly like a native (build 1794606036).
namespace {
constexpr AdrOf kMethodTablePtrRva = adr::method_table;
constexpr uint32_t kRecSlotsOff = 0x58, kRecSlotCountOff = 0x7E, kRecTokenOff = 0x1C;
constexpr uint32_t kMaxMethodSlots = 2048;

struct EngineMethod {
    uint32_t hash = 0, token = 0, ownerType = 0, slot = 0;
    uint8_t argc = 0, retc = 0;
    uint64_t kinds = 0, handler = 0;
};

uint32_t joaatExact(const std::string& s) {
    uint32_t h = 0;
    for (unsigned char c : s) {
        h += c;
        h += (h << 10);
        h ^= (h >> 6);
    }
    h += (h << 3);
    h ^= (h >> 11);
    h += (h << 15);
    return h;
}

bool methodsLive(std::string* why) {
    if (simAdapter()) {
        if (why) *why = "the simulator has no engine method table";
        return false;
    }
    if (!buildHas(GamePart::script_methods, why)) return false;
    return true;
}

// The running program's import table (entry 0 is the program itself), each entry's own record array and the
// program's token range for it: what script.types walks. False with why when there is no program on this fiber.
struct RecordRange {
    uint64_t records = 0;
    uint32_t firstToken = 0, count = 0;
};
bool typeRecordRanges(std::vector<RecordRange>& out, std::string& why) {
    out.clear();
    const uint64_t prog = discoverScriptProgram();
    if (!prog) { why = "no script program on this fiber to check type records against"; return false; }
    uint32_t imports = 0;
    uint64_t tab = 0;
    if (!readMem(prog + kProgImportCountOff, &imports, 4) || !readMem(prog + kProgImportsOff, &tab, 8) || !tab) {
        why = "the script program's import table is not readable";
        return false;
    }
    imports = std::min<uint32_t>(imports, 4096);
    std::vector<ImportEntry> entries(imports);
    if (imports && !readMem(tab, entries.data(), size_t(imports) * sizeof(ImportEntry))) {
        why = "the script program's import table is not readable";
        return false;
    }
    for (const ImportEntry& e : entries) {
        uint32_t ownCount = 0;
        RecordRange r;
        if (!e.module || !readMem(e.module + kProgTypeCountOff, &ownCount, 4) ||
            !readMem(e.module + kProgTypeRecordsOff, &r.records, 8) || !r.records)
            continue;
        r.firstToken = e.firstToken;
        r.count = e.endToken > e.firstToken ? e.endToken - e.firstToken : 0;
        if (ownCount && r.count > ownCount) r.count = ownCount;
        r.count = std::min<uint32_t>(r.count, 1u << 20);
        if (r.count) out.push_back(r);
    }
    return true;
}

// True when rec is one of the type records script.types lists: on a record boundary inside a module's own record
// array. token gets the running program's token for it.
bool knownTypeRecord(uint64_t rec, uint32_t& token, std::string& why) {
    std::vector<RecordRange> ranges;
    if (!typeRecordRanges(ranges, why)) return false;
    for (const auto& r : ranges) {
        if (rec < r.records || rec >= r.records + uint64_t(r.count) * kTypeRecordSize) continue;
        if ((rec - r.records) % kTypeRecordSize) break;
        token = r.firstToken + uint32_t((rec - r.records) / kTypeRecordSize);
        return true;
    }
    why = hex(rec) + " is not a type record of the running program (script.types lists them)";
    return false;
}

// An engine-registered type (AnimScene among them) keeps its one record in the game image, outside every script
// module's record array, and its token (+0x1C) has bit 31 set. Such a record is taken only when it lies on an
// 8-byte boundary inside the image, carries an identity, and its slot table (+0x58, count at +0x7E) is readable and
// holds at least one engine method entry (bits 32..39 0xFF and bit 19): the callers then resolve each entry through
// the engine's descriptor table, which checks the handler address again.
bool engineImageTypeRecord(uint64_t rec, uint32_t& token, std::string& why) {
    const uint64_t base = gameBaseAddr();
    if (!base || rec < base + 0x1000 || rec + kTypeRecordSize > base + b1794606036::kImageSize || (rec & 7)) return false;
    uint8_t r[kTypeRecordSize] = {};
    if (!readMem(rec, r, sizeof r)) return false;
    uint64_t identity = 0, slots = 0;
    uint32_t tok = 0;
    uint16_t count = 0;
    std::memcpy(&identity, r + 0x10, 8);
    std::memcpy(&tok, r + 0x1C, 4);
    std::memcpy(&slots, r + 0x58, 8);
    std::memcpy(&count, r + 0x7E, 2);
    if (!identity || !(tok & 0x80000000u) || !slots || !count || count > 2048) {
        why = hex(rec) + " lies in the game image but does not read as an engine type record";
        return false;
    }
    std::vector<uint64_t> entries(count);
    if (!readMem(slots, entries.data(), size_t(count) * 8)) {
        why = hex(rec) + " lies in the game image but its slot table is not readable";
        return false;
    }
    for (uint64_t e : entries)
        if (((e >> 32) & 0xFF) == 0xFF && (e & 0x80000)) { token = tok; return true; }
    why = hex(rec) + " lies in the game image but its slot table names no engine method";
    return false;
}

// A record either of the running program (script.types lists it) or of an engine-registered type in the image.
// engineOwned says which.
bool acceptedTypeRecord(uint64_t rec, uint32_t& token, bool& engineOwned, std::string& why) {
    engineOwned = false;
    if (knownTypeRecord(rec, token, why)) return true;
    std::string imageWhy;
    if (engineImageTypeRecord(rec, token, imageWhy)) { engineOwned = true; why.clear(); return true; }
    if (!imageWhy.empty()) why += "; " + imageWhy;
    return false;
}

// The record of the running program's type token (as script.types gives it).
bool recordOfToken(uint32_t token, uint64_t& rec, std::string& why) {
    std::vector<RecordRange> ranges;
    if (!typeRecordRanges(ranges, why)) return false;
    for (const auto& r : ranges) {
        if (token < r.firstToken || token - r.firstToken >= r.count) continue;
        rec = r.records + uint64_t(token - r.firstToken) * kTypeRecordSize;
        return true;
    }
    why = "type token " + hex32(token) + " is not one of the running program's (script.types lists them)";
    return false;
}

bool engineMethodsOfRecord(uint64_t rec, std::vector<EngineMethod>& out, uint32_t& typeToken, uint64_t& typeHash, std::string& why);

// The engine methods of obj's type, one per slot (script-defined methods and builtin slots are left out). obj must
// be readable and its +0x00 must be a known type record: a raw address is checked before anything is read through it.
bool engineMethodsOf(uint64_t obj, std::vector<EngineMethod>& out, uint32_t& typeToken, uint64_t& typeHash, std::string& why) {
    out.clear();
    if (!methodsLive(&why)) return false;
    uint64_t rec = 0;
    if (!obj || !readMem(obj, &rec, 8) || !rec) { why = "the object at " + hex(obj) + " is not readable"; return false; }
    uint32_t progToken = 0;
    bool engineOwned = false;
    if (!acceptedTypeRecord(rec, progToken, engineOwned, why)) {
        why = "refused: " + hex(obj) + " does not read as a managed object (its first qword " + hex(rec) + " is not a known type record; " + why + ")";
        return false;
    }
    if (!engineMethodsOfRecord(rec, out, typeToken, typeHash, why)) return false;
    if (engineOwned && out.empty()) {
        why = "refused: " + hex(obj) + " points at an image record whose engine methods do not resolve";
        return false;
    }
    return true;
}

// The engine methods in one type record's slot table (+0x58, count at +0x7E, the type's token at +0x1C).
bool engineMethodsOfRecord(uint64_t rec, std::vector<EngineMethod>& out, uint32_t& typeToken, uint64_t& typeHash, std::string& why) {
    out.clear();
    if (!methodsLive(&why)) return false;
    uint64_t slots = 0, table = 0;
    uint16_t count = 0;
    if (!readMem(rec + kRecSlotsOff, &slots, 8) || !readMem(rec + kRecSlotCountOff, &count, 2) ||
        !readMem(rec + kRecIdentityOff, &typeHash, 8) || !readMem(rec + kRecTokenOff, &typeToken, 4)) {
        why = "the object's type record is not readable";
        return false;
    }
    if (!slots || !count || count > kMaxMethodSlots) { why = "the object's type has no method slots"; return false; }
    std::vector<uint64_t> entries(count);
    if (!readMem(slots, entries.data(), size_t(count) * 8)) { why = "the type's slot table is not readable"; return false; }
    const uint64_t base = gameBaseAddr();
    if (!readMem(base + kMethodTablePtrRva, &table, 8) || !table) { why = "the engine method table is not readable"; return false; }
    for (uint32_t i = 0; i < count; ++i) {
        const uint64_t e = entries[i];
        if (((e >> 32) & 0xFF) != 0xFF || !(e & 0x80000)) continue;
        const uint32_t idx = uint32_t(e & 0x7FFFF);
        uint64_t dp = 0;
        uint8_t d[0x30] = {};
        if (!readMem(table + uint64_t(idx) * 8, &dp, 8) || !dp || !readMem(dp, d, sizeof d)) continue;
        EngineMethod m;
        std::memcpy(&m.hash, d, 4);
        std::memcpy(&m.token, d + 4, 4);
        std::memcpy(&m.kinds, d + 8, 8);
        m.retc = d[0x14];
        m.argc = d[0x15];
        std::memcpy(&m.ownerType, d + 0x1C, 4);
        std::memcpy(&m.handler, d + 0x20, 8);
        m.slot = i;
        if ((m.token & 0x3FFFFFFFu) != idx || m.argc == 0 || m.retc > 16) continue;
        if (m.handler < base + 0x1000 || m.handler >= base + b1794606036::kImageSize) continue;
        out.push_back(m);
    }
    return true;
}

// A method by name ("SetEntity", hashed case-sensitively), name hash ("0x..."), or slot (a number or "slot:N"). Among
// methods of one name, the one that takes cells arguments (this included).
bool pickMethod(const std::vector<EngineMethod>& all, const Json& sel, size_t cells, EngineMethod& out, std::string& why) {
    bool bySlot = false;
    uint32_t slot = 0, hash = 0;
    std::string label;
    if (sel.isNum()) {
        bySlot = true;
        slot = uint32_t(sel.n);
        label = "slot " + std::to_string(slot);
    } else if (sel.isStr() && sel.s.rfind("slot:", 0) == 0) {
        bySlot = true;
        slot = uint32_t(std::strtoul(sel.s.c_str() + 5, nullptr, 10));
        label = sel.s;
    } else if (sel.isStr() && sel.s.size() > 2 && sel.s[0] == '0' && (sel.s[1] == 'x' || sel.s[1] == 'X')) {
        uint64_t v = 0;
        if (!parseCell(sel.s, v)) { why = "bad method hash " + sel.s; return false; }
        hash = uint32_t(v);
        label = sel.s;
    } else if (sel.isStr() && !sel.s.empty()) {
        hash = joaatExact(sel.s);
        label = sel.s;
    } else {
        why = "a method is a name, a name hash (\"0x...\") or a slot";
        return false;
    }
    std::vector<const EngineMethod*> named;
    for (const auto& m : all)
        if (bySlot ? m.slot == slot : m.hash == hash) named.push_back(&m);
    if (named.empty()) { why = "the object's type has no engine method " + label + " (object.methods lists them)"; return false; }
    for (const auto* m : named)
        if (m->argc == cells) { out = *m; return true; }
    why = "method " + label + " takes " + std::to_string(int(named.front()->argc) - 1) + " argument cell(s) after the object, " +
          std::to_string(cells ? cells - 1 : 0) + " given (an entity is 2 cells, a vector 2)";
    return false;
}

Json methodJson(const EngineMethod& m) {
    return Json::object()
        .set("slot", double(m.slot))
        .set("hash", hex32(m.hash))
        .set("token", hex32(m.token))
        .set("owner", hex32(m.ownerType))
        .set("argCells", int(m.argc) - 1)
        .set("resultCells", int(m.retc))
        .set("kinds", hex(m.kinds))
        .set("handlerRva", hex(m.handler - gameBaseAddr()));
}

bool objectAddressOf(const Json& req, uint64_t& addr, std::string& label, std::string& why) {
    const std::string id = objectIdOf(req);
    if (!id.empty() && !(id.size() > 2 && id[0] == '0' && (id[1] == 'x' || id[1] == 'X'))) {
        auto it = g_objects.find(id);
        if (it == g_objects.end()) { why = "unknown managed object \"" + id + "\""; return false; }
        if (!it->second.pinned) { why = "\"" + id + "\" is no longer held"; return false; }
        addr = resolvePinned(pinHandleOf(it->second));
        label = id;
        if (!addr) { why = "the pinned object's address could not be resolved on this frame"; return false; }
        const ObjInfo now = inspectManaged(addr, 8);
        if (!now.ok || now.typeHash != it->second.typeHash) { why = "\"" + id + "\" no longer reads as its type"; return false; }
        return true;
    }
    const Json* a = req.get("address");
    const std::string text = a && a->isStr() ? a->s : id;
    if (text.empty() || !parseCell(text, addr) || !addr) { why = "\"objectId\" (a pinned object) or \"address\" required"; return false; }
    label = hex(addr);
    return true;
}
}  // namespace

Json opObjectMethods(const Json& req, std::string& err) {
    uint64_t obj = 0;
    std::string label, why;
    std::vector<EngineMethod> all;
    uint32_t typeToken = 0;
    uint64_t typeHash = 0;
    const Json* tv = req.get("type");
    const Json* rv = req.get("record");
    if (tv || rv) {
        // A type without a live object: {"type": token} (script.types' token) or {"record": "0x..."} (its record).
        if (!methodsLive(&why)) return envelope(simAdapter() ? "unsupported" : "failed", "engine.scriptobjects", "type", {}, {}, {}, why);
        uint64_t rec = 0, v = 0;
        if (tv) {
            if (tv->isNum()) v = uint64_t(tv->n);
            else if (!tv->isStr() || !parseCell(tv->s, v)) { err = "object.methods: \"type\" is a type token (a number or \"0x...\")"; return {}; }
            label = "type:" + hex32(uint32_t(v));
            if (!recordOfToken(uint32_t(v), rec, why)) return envelope("failed", "engine.scriptobjects", label, {}, {}, {}, why);
        } else {
            if (!rv->isStr() || !parseCell(rv->s, rec) || !rec) { err = "object.methods: \"record\" is a type record address (\"0x...\")"; return {}; }
            label = "record:" + hex(rec);
            uint32_t progToken = 0;
            bool engineOwned = false;
            if (!acceptedTypeRecord(rec, progToken, engineOwned, why)) return envelope("failed", "engine.scriptobjects", label, {}, {}, {}, "refused: " + why);
        }
        if (!engineMethodsOfRecord(rec, all, typeToken, typeHash, why))
            return envelope("failed", "engine.scriptobjects", label, {}, {}, {}, why);
        Json list = Json::array();
        for (const auto& m : all) list.push(methodJson(m));
        return envelope("verified", "engine.scriptobjects", label,
                        Json::object().set("record", hex(rec)).set("typeToken", hex32(typeToken)).set("typeHash", hex(typeHash))
                            .set("count", int(all.size())).set("methods", std::move(list)),
                        Json::object().set("method", "type-record-slot-table").set("descriptorTable", hex(kMethodTablePtrRva)));
    }
    if (!objectAddressOf(req, obj, label, why)) { err = "object.methods: " + why; return {}; }
    if (!engineMethodsOf(obj, all, typeToken, typeHash, why)) {
        return envelope(simAdapter() ? "unsupported" : "failed", "engine.scriptobjects", label, {}, {}, {}, why);
    }
    Json list = Json::array();
    for (const auto& m : all) list.push(methodJson(m));
    return envelope("verified", "engine.scriptobjects", label,
                    Json::object().set("typeToken", hex32(typeToken)).set("typeHash", hex(typeHash)).set("count", int(all.size())).set("methods", std::move(list)),
                    Json::object().set("method", "type-record-slot-table").set("descriptorTable", hex(kMethodTablePtrRva)));
}

bool engineMethodCall(uint64_t obj, const Json& method, const uint64_t* args, size_t nargs, uint64_t* out16, Json& info, std::string& err) {
    std::vector<EngineMethod> all;
    uint32_t typeToken = 0;
    uint64_t typeHash = 0;
    if (!engineMethodsOf(obj, all, typeToken, typeHash, err)) return false;
    EngineMethod m;
    if (!pickMethod(all, method, nargs + 1, m, err)) return false;
    // ActivateContext of the interface: a name it does not know makes it write past its table, and the game ends soon after.
    // These three were tried: a mission cutscene, a scripted cutscene in the game, the camera of an activity.
    if (m.hash == 0x20741624 && (!nargs || (uint32_t(args[0]) != 0x788B10BD && uint32_t(args[0]) != 0xE4C91EEC && uint32_t(args[0]) != 0x00050288))) {
        err = "refused: ActivateContext with a name the interface does not know ends the game; hud.visible(false) hides the game's own signs";
        return false;
    }
    uint64_t cells[32] = {};
    if (nargs + 1 > 32) { err = "more than 31 argument cells"; return false; }
    cells[0] = obj;
    for (size_t i = 0; i < nargs; ++i) cells[i + 1] = args[i];
    uint64_t ret[16] = {};
    uint64_t faultRip = 0;
    uint32_t leak = 0;
    setMarkerContext("method", "call", hex32(m.hash).c_str());
    const unsigned fault = callEngineHandlerGuarded(m.handler, cells, int(nargs + 1), ret, int(m.retc), &faultRip, &leak);
    clearMarkerContext();
    info = methodJson(m);
    info.set("typeHash", hex(typeHash));
    if (fault) {
        err = "engine method " + hex32(m.hash) + " (slot " + std::to_string(m.slot) + ") faulted (" + hex32(fault) + ") at " +
              hex(faultRip) + "; it was caught" + (leak ? " and a leaked native lock was released" : "");
        return false;
    }
    std::memcpy(out16, ret, sizeof ret);
    return true;
}

// An object a native without arguments makes, held for a module of the addon and in no list a client sees.
bool heldMake(uint64_t native, uint64_t (&holder)[4], std::string& why) {
    if (!gcPinAvailable(&why)) return false;
    uint64_t r[16] = {};
    if (!hasNative(native) || rawCall(native, nullptr, 0, r) != 0 || !r[0]) { why = "the native that makes it gave nothing"; return false; }
    const unsigned fault = sehGcPin(gameBaseAddr(), holder, r[0]);
    if (fault || !uint32_t(holder[0])) { why = "the object could not be held"; return false; }
    return true;
}
uint64_t heldAt(const uint64_t (&holder)[4]) { return resolvePinned(uint32_t(holder[0])); }
void heldDrop(uint64_t (&holder)[4]) {
    if (uint32_t(holder[0])) sehGcUnpin(gameBaseAddr(), holder);
    std::memset(holder, 0, sizeof holder);
}

// Calls a method of a tracked AnimScene by name. False with why when it cannot (no scene, no method, a fault).
static bool sceneCall(const Json& req, const char* name, std::initializer_list<uint64_t> args, uint64_t* out16, std::string& label, std::string& why) {
    uint64_t obj = 0;
    if (!objectAddressOf(req, obj, label, why)) return false;
    Json info;
    const std::vector<uint64_t> a(args);
    return engineMethodCall(obj, Json(std::string(name)), a.data(), a.size(), out16, info, why);
}

// ---- How a scene goes back to the game ------------------------------------------------------
constexpr double kLookMs = 250, kStillMs = 8000;

static bool sceneRuns(const std::string& id) {
    uint64_t r[16] = {};
    std::string label, why;
    return sceneCall(Json::object().set("objectId", id), "IsRunning", {0}, r, label, why) && uint32_t(r[0]) != 0;
}

// The way the game's own scripts end a scene: Abort if it runs, and in the same frame the reference is dropped. While a
// scene runs the world loads where it plays and nowhere else, so letting go of the pin alone would not do. False when the
// pin could not be let go; value and why tell what was done.
static bool sceneGiveBack(const std::string& id, bool force, Json& value, std::string& why) {
    auto it = g_objects.find(id);
    if (it == g_objects.end()) return true;
    if (it->second.source == "CREATE_ANIM_SCENE") {
        uint64_t r[16] = {};
        std::string label, not_;
        if (sceneRuns(id)) {
            const bool aborted = sceneCall(Json::object().set("objectId", id), "Abort", {0, 0, 0}, r, label, not_);
            value.set("aborted", aborted);
            if (!aborted) why = "Abort: " + not_;
        }
    }
    std::string pin;
    const bool let = releasePin(it->second, force, pin);
    if (!pin.empty()) why = pin;
    if (!let && it->second.pinned) return false;  // refused before anything was done to the pin: it stays held
    g_objects.erase(it);
    return let;
}

// Where the scene plays: where its cast is. Kept, for the game takes a cast away that the player has left far behind. The
// player counts only when the scene starts: later they may have been put somewhere else.
static void scenePlaysAt(ManagedRef& m, bool withPlayer) {
    Ent me{};
    callEnt(nat::kPlayerPedId, nullptr, 0, &me);
    for (const Ent& e : m.cast) {
        const uint64_t a3[3] = {e.a, e.b, 0};
        if ((e == me && !withPlayer) || !entityExists(e) || !callVec3(nat::kGetEntityCoords, a3, 3, &m.plays)) continue;
        m.playsKnown = true;
        return;
    }
}
static bool sceneInSight(ManagedRef& m) {
    constexpr float kSightM = 200.0f;
    Vec3 cam{};
    scenePlaysAt(m, false);
    if (!m.playsKnown || !callVec3(nat::kGetFinalRenderedCamCoord, nullptr, 0, &cam)) return true;
    return std::hypot(m.plays.x - cam.x, m.plays.y - cam.y, m.plays.z - cam.z) < kSightM;
}

// A scene that still runs when its script is over plays to its end, as asked. It goes back when it has ended, when it
// begins again, when the camera has left it, or when it stands still: some scenes repeat or wait until their script says
// what comes next, and nobody is left to say it.
static void sceneBorrowed(const std::string& id) {
    borrow(kBorrowedScene, id, [id, lookedAt = 0.0, movedAt = 0.0, phase = -1.0f, length = -1.0f](bool now) mutable {
        auto it = g_objects.find(id);
        if (it == g_objects.end()) return true;
        if (!now) {
            const double t = nowMs();
            if (t - lookedAt < kLookMs) return false;
            lookedAt = t;
            if (sceneRuns(id)) {
                auto number = [&](const char* name) {
                    uint64_t r[16] = {};
                    std::string label, why;
                    return sceneCall(Json::object().set("objectId", id), name, {}, r, label, why) ? cellF(r[0]) : -1.0f;
                };
                const float at = number("GetPhase"), whole = number("GetDuration");
                const bool again = at >= 0.0f && at < phase - 0.02f && whole == length;  // another length: its next part
                if (at != phase || movedAt == 0.0) movedAt = t;
                phase = at;
                length = whole;
                if (!again && t - movedAt < kStillMs && sceneInSight(it->second)) return false;
            }
        }
        Json value = Json::object();
        std::string why;
        sceneGiveBack(id, false, value, why);
        return true;
    });
}

// ---- Animation Dictionaries, Clip Playback & AnimScenes -------------------------------------
Json opAnimDictionary(const Json& req, std::string& err) {
    const Json* dv = req.get("dict");
    if (!dv) { err = "anim.dictionary: \"dict\" name or hash required"; return {}; }
    const std::string action = req.str("action", "status");
    if (action != "status" && action != "request" && action != "load" && action != "remove") {
        err = "anim.dictionary: unknown action \"" + action + "\" (use \"status\", \"request\", \"load\" or \"remove\")";
        return {};
    }
    const uint32_t d = parseHash(*dv);
    const std::string target = hex32(d);
    if (!hasNative(nat::kHasAnimDictLoaded) || (action == "request" && !hasNative(nat::kRequestAnimDict)) ||
        (action == "load" && !hasNative(nat::kRequestAnimDict)) || (action == "remove" && !hasNative(nat::kRemoveAnimDict))) {
        return envelope("unsupported", "engine.animation", target, {}, {}, {}, "an animation dictionary streaming native is absent in this build");
    }
    const uint64_t a1[1] = {d};
    bool exists = false;
    const bool knowExists = hasNative(nat::kDoesAnimDictExist) && callBool(nat::kDoesAnimDictExist, a1, 1, &exists);
    if (!knowExists) exists = true;  // unknown: let the request decide
    bool loaded = dictLoaded(d);
    const Json method = Json::object().set("method", "STREAMING_ANIM_DICT");

    if (action == "status") return envelope("verified", "engine.animation", target, dictValue(d, action, exists, loaded), method);

    if (action == "remove") {
        callVoid(nat::kRemoveAnimDict, a1, 1);
        loaded = dictLoaded(d);
        if (!loaded) return envelope("verified", "engine.animation", target, dictValue(d, action, exists, false), method);
        return envelope("dispatched", "engine.animation", target, dictValue(d, action, exists, true), method,
                        {"the request was dropped but the dictionary is still loaded: something else holds it"});
    }

    if (!exists) return envelope("failed", "engine.animation", target, dictValue(d, action, false, loaded), method, {}, "no animation dictionary with this name hash exists");
    if (loaded) return envelope("verified", "engine.animation", target, dictValue(d, action, true, true), method);

    callVoid(nat::kRequestAnimDict, a1, 1);
    loaded = dictLoaded(d);
    if (action == "request") {
        return envelope(loaded ? "verified" : "dispatched", "engine.animation", target, dictValue(d, action, true, loaded), method);
    }

    // load: verified only once the dictionary reads as loaded.
    if (loaded) return envelope("verified", "engine.animation", target, dictValue(d, action, true, true).set("waitedMs", 0), method);
    const double timeoutMs = std::max(100.0, std::min(30000.0, req.num("timeoutMs", 3000.0)));
    const char* const timedOut = "the dictionary did not finish loading in time; it stays requested (action \"remove\" drops the request)";

    const double startedMs = nowMs();
    AsyncOp aop;
    aop.op = "anim.dictionary";
    aop.provider = "engine.animation";
    aop.target = target;
    aop.step = [d, startedMs, timeoutMs, timedOut](AsyncOp& self, double) -> bool {
        const double waited = nowMs() - startedMs;
        const bool nowLoaded = dictLoaded(d);
        if (!nowLoaded && waited < timeoutMs) return false;
        self.state = nowLoaded ? "verified" : "timed_out";
        self.result = envelope(self.state, "engine.animation", self.target,
                               dictValue(d, "load", true, nowLoaded).set("waitedMs", std::floor(waited)),
                               Json::object().set("method", "REQUEST_ANIM_DICT + HAS_ANIM_DICT_LOADED"), {}, nowLoaded ? "" : timedOut);
        return true;
    };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.animation", target, dictValue(d, action, true, false).set("operationId", opId), method);
    }
    return Json::object().set("_asyncOpId", opId);
}

Json opAnimPlay(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string action = req.str("action", "play");
    const Json* dv = req.get("dict");
    const Json* cv = req.get("clip");
    if (!dv || !cv || !parseHash(*dv) || !parseHash(*cv) ||
        (action != "play" && action != "stop" && action != "status")) {
        err = "anim.play requires dict, clip and action play, stop or status";
        return {};
    }
    const uint32_t d = parseHash(*dv);
    const uint32_t clip = parseHash(*cv);
    const std::string target = ledgerIdOf(ped);
    Json value = Json::object().set("dict", hex32(d)).set("clip", hex32(clip)).set("action", action);
    auto reject = [&](const char* state, const char* reason) {
        return envelope(state, "engine.animation", target, value, {}, {}, reason);
    };
    constexpr uint64_t kNatPlayScripted = 0xB818030E885E113Aull;  // PLAY_ENTITY_SCRIPTED_ANIM
    constexpr uint64_t kNatPlaying = 0x593B6EB7211B62A3ull;  // IS_ENTITY_PLAYING_ANIM
    constexpr uint64_t kNatStopClip = 0x79216EA6879A6E26ull;  // STOP_ENTITY_ANIM
    if ((!simAdapter() && !checkBuild1794606036(nullptr)) || !hasNative(kNatPlaying) ||
        !hasNative(kNatPlayScripted) || !hasNative(kNatStopClip))
        return reject("unsupported", "clip playback requires build 1794606036 and its task natives; try ped.scenario");
    if (!entityExists(ped)) return reject("failed", "actor is no longer present");
    const uint64_t pair[5] = {ped.a, ped.b, d, clip, 1};
    bool playing = false;
    if (!callBool(kNatPlaying, pair, 5, &playing)) return reject("failed", "could not read clip state");
    value.set("playing", playing);
    if (action == "status" || (action == "stop" && !playing))
        return envelope("verified", "engine.animation", target, value, Json::object().set("method", "IS_ENTITY_PLAYING_ANIM"));

    uint64_t result[16]{};
    if (action == "stop") {
        const uint64_t stop[5] = {ped.a, ped.b, d, clip, 0x3f800000}; // 1.0f
        if (rawCall(kNatStopClip, stop, 5, result)) return reject("failed", "STOP_ENTITY_ANIM faulted");
    } else {
        if (!dictLoaded(d)) return reject("failed", "load the dictionary with anim.dictionary first");
        const double ms = req.num("durationMs", 5500), in = req.num("blendIn", .125), out = req.num("blendOut", .125);
        if (!(ms >= 1 && ms <= 600000 && in >= 0 && in <= 10 && out >= 0 && out <= 10))
            return reject("refused", "durationMs must be 1..600000, blends 0..10 seconds");
        // Resolve the current program's native class on this frame. Never persist its record across reloads.
        TypeFilter filter;
        filter.byIdentity = true;
        filter.identityHash = 0x01666BEF06C0E884ull;
        TypeScan scan;
        const uint64_t prog = simAdapter() ? 0 : discoverScriptProgram();
        if (prog) scanTypes(prog, filter, 0, 1, scan);
        if (!simAdapter() && (scan.types.a.size() != 1 || scan.truncated)) return reject("unsupported", "no unique scripted animation type in this program");
        const Json type = simAdapter() ? Json::object() : scan.types.a.front();
        // Synchronous input block (type_01666BEF06C0E884, 0x90 bytes). The game's scripts construct it with
        // f_14 = 1, f_18 = 1, f_20 = f_24 = 0.125, f_28 = -1, f_50 = -1 and then set fields from their arguments
        // (headerdata.cs func_173E7A). Measured in the game on build 1794606036 (2026-12-18, a spawned ped, phase read
        // with GET_ENTITY_ANIM_CURRENT_TIME every 200 ms, bones through GET_WORLD_POSITION_OF_ENTITY_BONE):
        //   +0x10 start phase (0.5 starts the clip at 0.52), +0x14 rate (0.5 halves, 2 doubles, 0 freezes),
        //   +0x18 and +0x50 no effect seen on phase (kept at the constructor's 1 and -1),
        //   +0x1C bone filter hash (0 whole body; Hash("Upperbody_filter") arms, spine and head with legs and pelvis
        //         left to the ped's own motion; 0x52768EF6, the club scripts' filter, arms only; a hash the game does
        //         not know plays the whole body),
        //   +0x38 word 0: 0 plays once and ends, 1 loops, 2 holds the last frame (phase stays 1),
        //   +0x48 word 2: 0x8000 keeps the legs and pelvis out, like a filter (idle_e and the var04 gestures use it).
        struct alignas(16) Params {
            uint64_t record;
            uint32_t dictionary, name;
            float startPhase, rate, unknown18;
            uint32_t filter;
            float blendIn, blendOut;
            int32_t duration;
            uint32_t reserved[3];
            uint64_t flags[3];
            float unknown50;
            uint8_t tail[60];
        };
        static_assert(sizeof(Params) == 0x90 && offsetof(Params, flags) == 0x38 && offsetof(Params, unknown50) == 0x50 &&
                      offsetof(Params, filter) == 0x1C && offsetof(Params, rate) == 0x14);
        Params p{};
        if (!simAdapter() && (type.num("instanceSize", 0) != sizeof p || type.boolean("isForwarded", true) || type.boolean("isValueType", true) ||
            !parseCell(type.str("record"), p.record) || !p.record))
            return reject("unsupported", "the animation parameter layout does not match this build");
        p.dictionary = d;
        p.name = clip;
        const double rate = req.num("rate", 1), phase = req.num("phase", 0);
        if (!(rate >= 0 && rate <= 10 && phase >= 0 && phase <= 1))
            return reject("refused", "rate must be 0..10, phase 0..1");
        p.startPhase = float(phase);
        p.rate = float(rate);
        p.unknown18 = 1.f;
        p.unknown50 = -1.f;
        p.blendIn = float(in);
        p.blendOut = float(out);
        p.duration = int32_t(ms);
        // Whole body, looping until durationMs: word 0 = 1 (loop), word 1 = 1 (as every script call sets it), word 2 = 0.
        p.flags[0] = p.flags[1] = 1;
        p.flags[2] = 0;
        // Optional raw override of the three flag words.
        if (const Json* f = req.get("flags"); f && f->isArr()) {
            for (size_t i = 0; i < 3 && i < f->a.size(); ++i)
                if (f->a[i].isNum() && f->a[i].n >= 0) p.flags[i] = uint64_t(f->a[i].n);
        }
        // The bone filter (+0x1C): the game's scripts write a filter name's hash there (Hash("Upperbody_filter") =
        // 0x35B1D869 in shared.cs, 0x52768EF6 in clublaunchparty.cs) to play a clip on part of the body. 0 is the
        // whole body.
        if (const Json* fv = req.get("filter"); fv && !(fv->isNum() && fv->n == 0)) {
            const uint32_t filter = parseHash(*fv);
            if (!filter) return reject("refused", "filter is a filter name or its hash (\"Upperbody_filter\")");
            p.filter = filter;
            value.set("filter", hex32(filter));
        }
        // Raw fields of the block for what has no name yet: [{ "offset": 0x10..0x8F, "f32" | "u32" | "u8": value }].
        // The record pointer and the two hashes (0x00..0x0F) are never taken from here.
        if (const Json* fs = req.get("fields"); fs && fs->isArr()) {
            Json wrote = Json::array();
            for (const Json& f : fs->a) {
                const double off = f.num("offset", -1);
                const Json* f32 = f.get("f32");
                const Json* u32 = f.get("u32");
                const Json* u8 = f.get("u8");
                const size_t width = u8 ? 1 : 4;
                if (!(off >= 0x10 && off + width <= sizeof p) || off != std::floor(off) || (!f32 && !u32 && !u8))
                    return reject("refused", "fields: each is { offset: 0x10..0x8F, f32 | u32 | u8: value }");
                uint8_t* at = reinterpret_cast<uint8_t*>(&p) + size_t(off);
                if (f32) { const float v = float(f32->n); std::memcpy(at, &v, 4); }
                else if (u32) { const uint32_t v = uint32_t(u32->n); std::memcpy(at, &v, 4); }
                else *at = uint8_t(u8->n);
                wrote.push(f);
            }
            value.set("fields", std::move(wrote));
        }
        value.set("flags", Json::array().push(double(p.flags[0])).push(double(p.flags[1])).push(double(p.flags[2])))
            .set("rate", rate).set("phase", phase);
        const uint64_t args[3] = {ped.a, ped.b, reinterpret_cast<uint64_t>(&p)};
        if (rawCall(kNatPlayScripted, args, 3, result)) return reject("failed", "PLAY_ENTITY_SCRIPTED_ANIM faulted");
    }
    AsyncOp op;
    op.op = "anim.play";
    op.provider = "engine.animation";
    op.target = target;
    op.step = [kNatPlaying, ped, dict = d, clip, want = action == "play", playing, value, start = nowMs()](AsyncOp& self, double) mutable {
        const uint64_t args[5] = {ped.a, ped.b, dict, clip, 1};
        bool active = false;
        const double elapsed = nowMs() - start;
        const bool read = entityExists(ped) && callBool(kNatPlaying, args, 5, &active);
        if (read && active != want && elapsed < 1200) return false;
        value.set("playing", read ? Json(active) : Json()).set("waitedMs", std::floor(elapsed));
        const char* reason = !read ? "actor disappeared or clip check failed" :
            active != want ? (want ? "clip did not start; check anim.clips or try anim.resolve for scenarios" : "clip is still playing") :
            want && playing ? "clip was already active; restart unconfirmed" : "";
        return finishOperation(self, envelope(!read || active != want ? "failed" : *reason ? "partial" : "verified",
            self.provider, self.target, value, Json::object().set("method", "IS_ENTITY_PLAYING_ANIM")
                .set("dispatch", want ? "PLAY_ENTITY_SCRIPTED_ANIM" : "STOP_ENTITY_ANIM"), {}, reason));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

Json opAnimState(const Json& req, std::string& err) {
    return opPedScenarioState(req, err);
}

Json opAnimSceneDescribe(const Json& req, std::string& /*err*/) {
    const Json* sv = req.get("scene");
    const bool hasScene = sv && ((sv->isStr() && !sv->s.empty()) || sv->isNum());
    const uint32_t hash = hasScene ? parseHash(*sv) : 0u;
    const std::string name = sv && sv->isStr() ? sv->s : std::string();

    std::string liveWhy, gcWhy;
    const bool live = animSceneLive(&liveWhy);
    const bool gcOk = live && gcPinAvailable(&gcWhy);
    const bool hasCreate = live && hasNative(kNatCreateAnimScene);
    const bool hasCanCreate = live && hasNative(kNatCanCreateAnimScene);
    const bool hasRegistered = live && hasNative(kNatIsAnimSceneRegistered);
    const bool hasFind = live && hasNative(kNatFindSceneForEntity);
    const bool hasIsPlaying = hasNative(nat::kIsEntityPlayingAnimScene) || (simAdapter() && simAdapter()->animscene_status);

    Json available = Json::array();
    Json unavailable = Json::array();
    (hasCreate && hasCanCreate && gcOk ? available : unavailable).push("create");
    (hasIsPlaying ? available : unavailable).push("state");
    (hasFind ? available : unavailable).push("find_for_entity");
    (hasRegistered ? available : unavailable).push("is_registered");
    (hasCanCreate ? available : unavailable).push("can_create");
    std::string methodsWhy;
    const bool methodsOk = methodsLive(&methodsWhy);
    Json pending = Json::array();
    for (const char* st : {"bind", "start", "stop", "variables"}) (methodsOk ? available : pending).push(st);

    Json value = Json::object();
    value.set("scene", name);
    if (hasScene) {
        value.set("sceneHash", hex32(hash));
        bool flag = false;
        value.set("isRegistered", hasRegistered && sceneNativeBool(kNatIsAnimSceneRegistered, hash, flag) ? Json(flag) : Json());
        value.set("canCreate", hasCanCreate && sceneNativeBool(kNatCanCreateAnimScene, hash, flag) ? Json(flag) : Json());
    }
    Json tracked = Json::array();
    for (const auto& kv : g_objects)
        if (kv.second.typeName == "AnimScene") tracked.push(kv.first);
    value.set("availableStages", std::move(available))
        .set("unavailableStages", std::move(unavailable))
        .set("pendingStages", pending)
        .set("missingStages", pending)
        .set("pendingReason", methodsOk ? Json() : Json(std::string(kSceneMethodsReason) + ": " + methodsWhy))
        .set("hasIsPlayingNative", hasNative(nat::kIsEntityPlayingAnimScene))
        .set("hasTaskEnterNative", hasNative(nat::kTaskEnterAnimScene))
        .set("gcPin", gcOk ? Json::object().set("available", true) : Json::object().set("available", false).set("reason", live ? gcWhy : liveWhy))
        .set("createDefaults", Json::object().set("flags", 0).set("playbackListHash", 0).set("boolA", false).set("boolB", true))
        .set("trackedScenes", std::move(tracked));
    std::vector<std::string> warnings;
    if (!live) warnings.push_back(liveWhy);
    return envelope("verified", "engine.animation", name.empty() ? (hasScene ? hex32(hash) : std::string("animscene")) : name, std::move(value),
                    Json::object().set("method", "capability-introspection"), std::move(warnings));
}

Json opAnimSceneCreate(const Json& req, std::string& err) {
    const Json* sv = req.get("scene");
    if (!sv || (sv->isStr() && sv->s.empty())) { err = "animscene.create: \"scene\" name or hash required"; return {}; }
    const uint32_t hash = parseHash(*sv);
    if (!hash) { err = "animscene.create: \"scene\" is not a name or a hash"; return {}; }
    const std::string target = sv->isStr() ? sv->s : hex32(hash);

    std::string why;
    if (!animSceneLive(&why)) return envelope("unsupported", "engine.animation", target, {}, {}, {}, why);
    if (!hasNative(kNatCreateAnimScene) || !hasNative(kNatCanCreateAnimScene)) {
        return envelope("unsupported", "engine.animation", target, {}, {}, {}, "CREATE_ANIM_SCENE / _CAN_CREATE_ANIM_SCENE absent in this build");
    }
    // Without a pin the new object would be reclaimed after this tick, so no pin means no create.
    if (!gcPinAvailable(&why)) return envelope("unsupported", "engine.animation", target, {}, {}, {}, why);
    if (g_objects.size() >= kMaxManagedRefs) {
        return envelope("refused", "engine.animation", target, {}, {}, {},
                        "the limit of " + std::to_string(kMaxManagedRefs) + " tracked managed objects is reached: object.release one first");
    }

    uint64_t flags = 0;
    if (const Json* fv = req.get("flags"); fv && !parseU64(*fv, flags)) { err = "animscene.create: \"flags\" must be a number"; return {}; }
    const uint32_t playbackList = req.has("playbackList") ? parseHash(*req.get("playbackList"))
                                  : req.has("playbackListHash") ? parseHash(*req.get("playbackListHash")) : 0u;
    const bool boolA = req.boolean("boolA", false);
    const bool boolB = req.boolean("boolB", true);

    Json value = Json::object();
    value.set("sceneHash", hex32(hash)).set("flags", hex(flags)).set("playbackListHash", hex32(playbackList)).set("boolA", boolA).set("boolB", boolB);
    bool registered = false;
    if (sceneNativeBool(kNatIsAnimSceneRegistered, hash, registered)) value.set("isRegistered", registered);

    bool canCreate = false;
    if (!sceneNativeBool(kNatCanCreateAnimScene, hash, canCreate) || !canCreate) {
        return envelope("unavailable", "engine.animation", target, value.set("canCreate", false).set("created", false),
                        Json::object().set("method", "_CAN_CREATE_ANIM_SCENE"), {},
                        "the game cannot create this scene now: the scene hash is not a loaded anim scene asset, or the scene pool is full");
    }
    value.set("canCreate", true);

    const uint64_t a5[5] = {uint64_t(hash), flags, uint64_t(playbackList), boolA ? 1ull : 0ull, boolB ? 1ull : 0ull};
    uint64_t r[16] = {};
    const unsigned fault = rawCall(kNatCreateAnimScene, a5, 5, r);
    if (fault) return envelope("failed", "engine.animation", target, value.set("created", false), {}, {}, "CREATE_ANIM_SCENE faulted (" + hex32(fault) + ")");
    const uint64_t obj = r[0];
    if (!obj) return envelope("failed", "engine.animation", target, value.set("created", false), Json::object().set("method", "CREATE_ANIM_SCENE"), {}, "CREATE_ANIM_SCENE returned no scene");

    const ObjInfo info = inspectManaged(obj);
    if (!info.ok) {
        return envelope("failed", "engine.animation", target, value.set("created", true).set("objectPtr", hex(obj)), {}, {},
                        "CREATE_ANIM_SCENE returned a value that does not read as a managed object; it was not pinned");
    }
    value.set("created", true).set("objectPtr", hex(obj));
    putObjInfo(value, info);

    const std::string id = trackPinned(obj, info, "scene", "AnimScene", why);
    if (id.empty()) {
        return envelope("partial", "engine.animation", target, value.set("pinned", false), Json::object().set("method", "CREATE_ANIM_SCENE"),
                        {"the scene object is not held: the pointer is good for this tick only"}, why);
    }
    ManagedRef& m = g_objects[id];
    m.sceneHash = hash;
    m.source = "CREATE_ANIM_SCENE";
    m.ownerThread = currentThreadId();
    if (m.ownerThread > 0) threadScriptHash(m.ownerThread, m.ownerScript);
    sceneBorrowed(id);
    value.set("objectId", id).set("pinned", true).set("pinHandle", hex32(pinHandleOf(m)));
    std::vector<std::string> warnings;
    if (m.ownerThread > 0) {
        value.set("ownerThread", m.ownerThread).set("ownerScript", hex32(m.ownerScript));
        warnings.push_back("the scene is bound to the game script thread this frame runs on (thread " + std::to_string(m.ownerThread) + ") and dies with it");
    } else {
        warnings.push_back("the scene is bound to the game script thread this frame runs on and dies with it");
    }
    warnings.push_back("animscene.bind / start / stop drive it; object.release { objectId: \"" + id + "\" } gives the scene back to the game; without it that happens once your script is over and the scene has ended");
    return envelope("verified", "engine.animation", target, std::move(value),
                    Json::object().set("method", "CREATE_ANIM_SCENE + gc_pin").set("gate", "_CAN_CREATE_ANIM_SCENE"), std::move(warnings));
}

// Binding, starting and stopping go through the AnimScene type's own engine methods (SetEntity, RemoveEntity, Load,
// IsLoaded, Start, IsRunning, Abort), called exactly as the VM calls them. A role is the scene's name for an actor
// ("jason", "brian"), hashed like the game scripts' Hash("...").
Json opAnimSceneBind(const Json& req, std::string& err) {
    Ent e{};
    const char* field = req.has("entity") ? "entity" : "ped";
    if (!parseReqEnt(req, field, e, err)) return {};
    const Json* rv = req.get("role");
    const uint32_t role = rv ? parseHash(*rv) : 0;
    if (!role) { err = "animscene.bind: \"role\" (the scene's name for this actor, or its hash) required"; return {}; }
    const bool remove = req.boolean("remove", false);
    const uint64_t flags = uint64_t(int64_t(req.num("flags", 0)));
    Json value = Json::object().set("role", hex32(role)).set("entity", ledgerIdOf(e)).set("removed", remove);
    std::string label, why;
    if (!methodsLive(&why)) return envelope("unsupported", "engine.animation", objectIdOf(req), value, {}, {}, why);
    if (!entityExists(e)) return envelope("failed", "engine.animation", objectIdOf(req), value, {}, {}, "the entity does not exist");
    uint64_t r[16] = {};
    if (remove) {
        if (!sceneCall(req, "RemoveEntity", {role, e.a, e.b}, r, label, why)) return envelope("failed", "engine.animation", label, value, {}, {}, why);
        return envelope("verified", "engine.animation", label, value, Json::object().set("method", "AnimScene.RemoveEntity"));
    }
    if (!sceneCall(req, "SetEntity", {role, e.a, e.b, flags}, r, label, why)) return envelope("failed", "engine.animation", label, value, {}, {}, why);
    const bool accepted = (r[0] & 0xFFFFFFFFull) != 0;
    value.set("accepted", accepted);
    if (auto it = g_objects.find(label); it != g_objects.end()) it->second.cast.push_back(e);  // accepted is false for roles that read back too
    // Read the role back: GetPed answers a ped bound under that role.
    uint64_t g[16] = {};
    std::string why2, label2;
    if (sceneCall(req, "GetPed", {role, 0}, g, label2, why2)) {
        const Ent got{g[0], g[1]};
        value.set("readBack", got.valid() ? Json(entStr(got)) : Json()).set("readBackMatches", got == e);
        if (got == e) return envelope("verified", "engine.animation", label, value, Json::object().set("method", "AnimScene.SetEntity").set("check", "AnimScene.GetPed"));
    }
    if (!accepted) return envelope("failed", "engine.animation", label, value, Json::object().set("method", "AnimScene.SetEntity"), {},
                                   "the scene refused the entity for this role: the role name may not exist in this scene (scripts.source shows the game's roles)");
    return envelope("partial", "engine.animation", label, value, Json::object().set("method", "AnimScene.SetEntity"), {},
                    "the scene accepted the entity; GetPed does not read it back (an object or vehicle role, or a role read under another name)");
}

Json opAnimSceneStart(const Json& req, std::string& err) {
    std::string label, why;
    uint64_t obj = 0;
    if (!methodsLive(&why)) return envelope("unsupported", "engine.animation", objectIdOf(req), {}, {}, {}, why);
    // The wait re-resolves the scene every frame, which only a pinned object survives: the GC moves objects, so a raw
    // address would be reused for up to timeoutMs after it may have gone stale.
    {
        const std::string id = objectIdOf(req);
        const bool raw = id.empty() || (id.size() > 2 && id[0] == '0' && (id[1] == 'x' || id[1] == 'X'));
        if (raw) {
            err = "animscene.start: needs \"objectId\", a pinned scene (scene:N); a raw address is not stable across the frames it waits";
            return {};
        }
    }
    if (!objectAddressOf(req, obj, label, why)) { err = "animscene.start: " + why; return {}; }
    const double timeoutMs = std::max(200.0, std::min(60000.0, req.num("timeoutMs", 10000)));
    uint64_t r[16] = {};
    if (req.boolean("reset", false) && !sceneCall(req, "Reset", {}, r, label, why))
        return envelope("failed", "engine.animation", label, {}, {}, {}, why);
    AsyncOp op;
    op.op = "animscene.start";
    op.provider = "engine.animation";
    op.target = label;
    op.step = [req, label, timeoutMs, phase = 0, began = nowMs(), loadAt = 0.0, startAt = 0.0](AsyncOp& self, double) mutable {
        uint64_t out[16] = {};
        std::string lb, why;
        auto fail = [&](const std::string& reason) {
            return finishOperation(self, envelope("failed", self.provider, self.target,
                Json::object().set("stage", phase == 0 ? "load" : phase == 1 ? "loading" : "start").set("waitedMs", std::floor(nowMs() - began)), {}, {}, reason));
        };
        auto flag = [&](const char* name) -> int {
            uint64_t o[16] = {};
            std::string l, w;
            if (!sceneCall(req, name, {0}, o, l, w)) { why = w; return -1; }
            return (o[0] & 0xFFFFFFFFull) != 0;
        };
        if (phase == 0) {
            const int loaded = flag("IsLoaded");
            if (loaded < 0) return fail(why);
            if (!loaded && flag("IsLoading") != 1 && !sceneCall(req, "Load", {}, out, lb, why)) return fail(why);
            loadAt = nowMs();
            phase = 1;
            if (!loaded) return false;
        }
        if (phase == 1) {
            const int loaded = flag("IsLoaded");
            if (loaded < 0) return fail(why);
            if (!loaded) {
                if (nowMs() - began > timeoutMs)
                    return finishOperation(self, envelope("timed_out", self.provider, self.target,
                        Json::object().set("stage", "loading").set("waitedMs", std::floor(nowMs() - began)), {}, {},
                        "the scene did not finish loading: bind every role it needs first (scripts.source shows the game's own SetEntity calls for this scene)"));
                return false;
            }
            if (!sceneCall(req, "Start", {}, out, lb, why)) return fail(why);
            startAt = nowMs();
            phase = 2;
            return false;
        }
        const int running = flag("IsRunning");
        if (running < 0) return fail(why);
        if (!running && nowMs() - startAt < 1500) return false;
        const int finished = running ? 0 : flag("IsFinished");
        if (auto it = g_objects.find(label); running && it != g_objects.end()) scenePlaysAt(it->second, true);
        Json value = Json::object().set("running", running == 1).set("finished", finished == 1)
                         .set("loadMs", std::floor(startAt - loadAt)).set("waitedMs", std::floor(nowMs() - began));
        return finishOperation(self, envelope(running ? "verified" : finished == 1 ? "partial" : "failed", self.provider, self.target, value,
            Json::object().set("method", "AnimScene.Load + Start").set("check", "AnimScene.IsRunning"), {},
            running ? "" : finished == 1 ? "the scene started and already finished" : "Start was called but the scene does not report running"));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

Json opAnimSceneStop(const Json& req, std::string& err) {
    std::string label, why;
    uint64_t obj = 0;
    if (!methodsLive(&why)) return envelope("unsupported", "engine.animation", objectIdOf(req), {}, {}, {}, why);
    if (!objectAddressOf(req, obj, label, why)) { err = "animscene.stop: " + why; return {}; }
    uint64_t r[16] = {};
    const uint64_t a = uint64_t(int64_t(req.num("mode", 0)));
    if (!sceneCall(req, "Abort", {a, 0, 0}, r, label, why)) return envelope("failed", "engine.animation", label, {}, {}, {}, why);
    uint64_t q[16] = {};
    const bool read = sceneCall(req, "IsRunning", {0}, q, label, why);
    const bool running = read && (q[0] & 0xFFFFFFFFull) != 0;
    Json value = Json::object().set("aborted", true).set("running", read ? Json(running) : Json());
    return envelope(read && !running ? "verified" : "partial", "engine.animation", label, value,
                    Json::object().set("method", "AnimScene.Abort").set("check", "AnimScene.IsRunning"), {},
                    !read ? why : running ? "Abort was called and the scene still reports running (it may blend out over a few frames)" : "");
}

// The scene's own flags and timing, through its methods.
Json opAnimSceneObjectState(const Json& req, std::string& err) {
    std::string label, why;
    uint64_t obj = 0;
    if (!methodsLive(&why)) return envelope("unsupported", "engine.animation", objectIdOf(req), {}, {}, {}, why);
    if (!objectAddressOf(req, obj, label, why)) { err = "animscene.state: " + why; return {}; }
    Json value = Json::object();
    // IsLoaded, IsLoading, IsRunning and IsFinished take one cell after the scene; IsAborted, WasAborted and
    // IsPaused take none (object.methods gives each method's cells). Either form is tried, so a getter the build
    // declares the other way still reads.
    for (const char* name : {"IsLoaded", "IsLoading", "IsRunning", "IsFinished", "IsAborted", "WasAborted", "IsPaused"}) {
        uint64_t r[16] = {};
        std::string l, w;
        const bool read = sceneCall(req, name, {0}, r, l, w) || sceneCall(req, name, {}, r, l, w);
        value.set(name, read ? Json((r[0] & 0xFFFFFFFFull) != 0) : Json());
    }
    for (const char* name : {"GetPhase", "GetRate", "GetTime", "GetDuration"}) {
        uint64_t r[16] = {};
        std::string l, w;
        value.set(name, sceneCall(req, name, {}, r, l, w) ? Json(double(cellF(r[0]))) : Json());
    }
    return envelope("verified", "engine.animation", label, std::move(value), Json::object().set("method", "AnimScene methods"));
}

Json opAnimSceneFind(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = ledgerIdOf(ped);
    std::string why;
    if (!animSceneLive(&why)) return envelope("unsupported", "engine.animation", target, {}, {}, {}, why);
    if (!hasNative(kNatFindSceneForEntity)) return envelope("unsupported", "engine.animation", target, {}, {}, {}, "_FIND_SCENE_FOR_ENTITY absent in this build");
    if (!entityExists(ped)) return envelope("failed", "engine.animation", target, {}, {}, {}, "ped does not exist");

    uint64_t obj = 0;
    unsigned fault = 0;
    if (!findSceneObject(ped, obj, fault)) return envelope("failed", "engine.animation", target, {}, {}, {}, "_FIND_SCENE_FOR_ENTITY faulted (" + hex32(fault) + ")");
    Json value = Json::object();
    value.set("found", obj != 0).set("foundScenePtr", obj ? Json(hex(obj)) : Json());
    const Json method = Json::object().set("method", "_FIND_SCENE_FOR_ENTITY");
    if (!obj) return envelope("verified", "engine.animation", target, std::move(value), method);

    const size_t dump = size_t(std::max(8.0, std::min(512.0, req.num("dumpBytes", 64.0))));
    const ObjInfo info = inspectManaged(obj, dump);
    if (!info.ok) return envelope("partial", "engine.animation", target, std::move(value), method, {}, "the returned value does not read as a managed object");
    putObjInfo(value, info);
    std::vector<std::string> warnings;
    if (req.boolean("pin", false)) {
        const std::string id = trackPinned(obj, info, "scene", "AnimScene", why);
        if (id.empty()) {
            warnings.push_back("not pinned: " + why);
        } else {
            g_objects[id].source = "_FIND_SCENE_FOR_ENTITY";
            sceneBorrowed(id);
            value.set("objectId", id).set("pinned", true).set("pinHandle", hex32(pinHandleOf(g_objects[id])));
        }
    } else {
        warnings.push_back("not pinned: the pointer is good for this tick only (pass pin: true to hold it)");
    }
    return envelope("verified", "engine.animation", target, std::move(value), method, std::move(warnings));
}

Json opAnimSceneState(const Json& req, std::string& err) {
    if (!objectIdOf(req).empty() && !req.has("ped")) return opAnimSceneObjectState(req, err);
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.animation", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    if (const SimAdapterV1* sim = simAdapter(); sim && sim->animscene_status) {
        int active = 0; char name[64] = {};
        sim->animscene_status(ped.a, ped.b, &active, name, sizeof name);
        return envelope("verified", "engine.animation", ledgerIdOf(ped),
                        Json::object().set("playingAnimScene", active != 0).set("scene", std::string(name)),
                        Json::object().set("method", "sim-animscene-state"));
    }
    if (!hasNative(nat::kIsEntityPlayingAnimScene)) {
        return envelope("unsupported", "engine.animation", ledgerIdOf(ped), {}, {}, {}, "IS_ENTITY_PLAYING_ANIM_SCENE absent");
    }
    // IS_ENTITY_PLAYING_ANIM_SCENE(entity, kinds, scene handle): every game script passes kinds 31 and, for "any
    // scene", a null handle.
    const int kinds = int(std::max(0.0, std::min(65535.0, req.num("kinds", double(kAnimSceneKindsAll)))));
    Ent scene{};
    if (const Json* sc = req.get("sceneHandle"); sc && sc->isStr() && !parseEntStr(sc->s, scene)) {
        err = "animscene.state: \"sceneHandle\" must be \"0xA:0xB\"";
        return {};
    }
    const uint64_t a5[5] = {ped.a, ped.b, uint64_t(uint32_t(kinds)), scene.a, scene.b};
    bool playing = false;
    callBool(nat::kIsEntityPlayingAnimScene, a5, 5, &playing);
    Json value = Json::object();
    value.set("playingAnimScene", playing).set("kinds", kinds);
    std::string methodName = "IS_ENTITY_PLAYING_ANIM_SCENE";
    std::vector<std::string> warnings;

    std::string why;
    if (req.boolean("find", true) && animSceneLive(&why) && hasNative(kNatFindSceneForEntity)) {
        uint64_t obj = 0;
        unsigned fault = 0;
        if (!findSceneObject(ped, obj, fault)) {
            warnings.push_back("_FIND_SCENE_FOR_ENTITY faulted (" + hex32(fault) + ")");
        } else {
            methodName += " + _FIND_SCENE_FOR_ENTITY";
            value.set("foundScenePtr", obj ? Json(hex(obj)) : Json());
            // Inspected on this tick and let go: nothing is pinned here.
            if (const ObjInfo info = obj ? inspectManaged(obj) : ObjInfo{}; info.ok) putObjInfo(value, info);
            else if (obj) warnings.push_back("the found scene does not read as a managed object");
        }
    }
    return envelope("verified", "engine.animation", ledgerIdOf(ped), std::move(value),
                    Json::object().set("method", methodName), std::move(warnings));
}

// ---- World Scenario Points (poles, VIP sofas, bars, benches...) -----------------------------
Json opScenarioFind(const Json& req, std::string& err) {
    Vec3 at{};
    if (req.has("at") || req.has("pos")) {
        if (!parseReqVec3(req, req.has("at") ? "at" : "pos", at, err)) return {};
    } else {
        Ent me{};
        callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me);
        uint64_t a3[3] = {me.a, me.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &at);
    }
    const float radius = float(std::max(1.0, std::min(200.0, req.num("radius", 30.0))));

    if (const SimAdapterV1* sim = simAdapter(); sim && sim->scenario_points) {
        uint64_t pa[32] = {}, pb[32] = {};
        uint32_t types[32] = {};
        float px[32] = {}, py[32] = {}, pz[32] = {}, hd[32] = {};
        const int n = sim->scenario_points(at.x, at.y, at.z, radius, pa, pb, types, px, py, pz, hd, 32);
        Json pts = Json::array();
        for (int i = 0; i < n; ++i) {
            pts.push(Json::object()
                         .set("point", entStr(Ent{pa[i], pb[i]}))
                         .set("type", hex32(types[i]))
                         .set("pos", Json::array().push(px[i]).push(py[i]).push(pz[i]))
                         .set("headingDeg", hd[i]));
        }
        return envelope("verified", "engine.animation", "scenarios",
                        Json::object().set("points", std::move(pts)).set("count", n),
                        Json::object().set("method", "sim-scenario-points"));
    }

    // types: the nearest spot of each of these kinds, those on furniture (bar stools, benches) included, which the search
    // by area leaves out.
    if (const Json* types = req.get("types"); types && types->isArr() && hasNative(b1794606036::nat::kFindScenarioOfTypeHash)) {
        Json pts = Json::array();
        uint64_t c0 = 0, c1 = 0;
        packVec3(at, c0, c1);
        size_t asked = 0;
        for (const Json& t : types->a) {
            if (++asked > 1024) break;
            const uint32_t th = parseHash(t);
            uint64_t fa[6] = {c0, c1, uint64_t(th), fCell(radius), 0, 0};
            Ent pt{};
            if (!th || !callEnt(b1794606036::nat::kFindScenarioOfTypeHash, fa, 6, &pt) || !pt.valid()) continue;
            uint64_t p3[3] = {pt.a, pt.b, 1};
            Vec3 pp{};
            if (!callVec3(b1794606036::nat::kGetScenarioPointCoords, p3, 3, &pp)) continue;
            float hd = 0;
            callFloat(b1794606036::nat::kGetScenarioPointHeading, p3, 3, &hd);
            Json one = Json::object().set("point", entStr(pt)).set("type", hex32(th))
                           .set("pos", Json::array().push(pp.x).push(pp.y).push(pp.z)).set("headingDeg", hd * 57.2957795f);
            Ent user{};
            if (hasNative(b1794606036::nat::kGetPedUsingScenarioPoint) && callEnt(b1794606036::nat::kGetPedUsingScenarioPoint, p3, 3, &user) && user.valid() && entityExists(user))
                one.set("user", entStr(user));
            pts.push(std::move(one));
        }
        const int count = int(pts.a.size());
        return envelope("verified", "engine.animation", "scenarios", Json::object().set("points", std::move(pts)).set("count", count),
                        Json::object().set("method", "FIND_SCENARIO_OF_TYPE_HASH").set("types", int(std::min<size_t>(asked, 1024))));
    }

    if (req.has("type") && hasNative(b1794606036::nat::kFindScenarioOfTypeHash)) {
        const uint32_t th = parseHash(*req.get("type"));
        uint64_t c0 = 0, c1 = 0; packVec3(at, c0, c1);
        uint64_t a[6] = {c0, c1, uint64_t(th), fCell(radius), 0, 0};
        Ent pt{};
        callEnt(b1794606036::nat::kFindScenarioOfTypeHash, a, 6, &pt);
        Json pts = Json::array();
        if (pt.valid()) {
            Vec3 pPos{};
            uint64_t p3[3] = {pt.a, pt.b, 1};  // 1: in the world; 0 is the place on the furniture it belongs to
            callVec3(b1794606036::nat::kGetScenarioPointCoords, p3, 3, &pPos);
            float pHead = 0;
            callFloat(b1794606036::nat::kGetScenarioPointHeading, p3, 3, &pHead);
            pts.push(Json::object()
                         .set("point", entStr(pt))
                         .set("type", hex32(th))
                         .set("pos", Json::array().push(pPos.x).push(pPos.y).push(pPos.z))
                         .set("headingDeg", pHead * 57.2957795f));
        }
        return envelope("verified", "engine.animation", "scenarios",
                        Json::object().set("points", std::move(pts)).set("count", int(pts.a.size())),
                        Json::object().set("method", "FIND_SCENARIO_OF_TYPE_HASH"));
    }

    if (!hasNative(b1794606036::nat::kGetScenarioPointsInArea))
        return envelope("unsupported", "engine.animation", "scenarios", {}, {}, {}, "GET_SCENARIO_POINTS_IN_AREA absent");
    // Every point around: the game answers how many and leaves a managed array of 16-byte handles (count at +0x10). Where
    // its elements begin is told by the points themselves: a handle read at the wrong place has no position in the area.
    uint64_t c0 = 0, c1 = 0;
    packVec3(at, c0, c1);
    alignas(16) uint64_t slot[8] = {};
    uint64_t aa[4] = {c0, c1, fCell(radius), reinterpret_cast<uint64_t>(slot)}, r[16] = {};
    if (rawCall(b1794606036::nat::kGetScenarioPointsInArea, aa, 4, r) != 0)
        return envelope("failed", "engine.animation", "scenarios", {}, {}, {}, "GET_SCENARIO_POINTS_IN_AREA faulted");
    const int said = int(int32_t(r[0]));
    uint64_t head[3] = {};
    Json pts = Json::array();
    int found = 0;
    const int limit = int(std::max(1.0, std::min(256.0, req.num("limit", 128.0))));
    if (said > 0 && slot[0] && readMem(slot[0], head, sizeof head) && head[2] > 0 && head[2] <= 4096) {
        std::vector<Ent> handles;
        for (uint64_t off : {uint64_t(0x28), uint64_t(0x30), uint64_t(0x20)}) {
            std::vector<uint64_t> raw(size_t(head[2]) * 2);
            if (!readMem(slot[0] + off, raw.data(), raw.size() * 8)) continue;
            Vec3 p{};
            uint64_t p3[3] = {raw[0], raw[1], 1};
            if (!raw[0] || !callVec3(b1794606036::nat::kGetScenarioPointCoords, p3, 3, &p)) continue;
            const float d = std::sqrt((p.x - at.x) * (p.x - at.x) + (p.y - at.y) * (p.y - at.y) + (p.z - at.z) * (p.z - at.z));
            if (!(d <= radius * 1.5f + 2.0f)) continue;
            for (size_t i = 0; i + 1 < raw.size(); i += 2) handles.push_back(Ent{raw[i], raw[i + 1]});
            break;
        }
        found = int(handles.size());
        for (const Ent& pt : handles) {
            if (int(pts.a.size()) >= limit) break;
            uint64_t p3[3] = {pt.a, pt.b, 1}, t[16] = {};
            Vec3 pp{};
            if (!callVec3(b1794606036::nat::kGetScenarioPointCoords, p3, 3, &pp)) continue;
            float hd = 0;
            callFloat(b1794606036::nat::kGetScenarioPointHeading, p3, 3, &hd);
            const uint32_t type = rawCall(b1794606036::nat::kGetScenarioPointType, p3, 3, t) == 0 ? uint32_t(t[0]) : 0;
            Json one = Json::object().set("point", entStr(pt)).set("type", hex32(type))
                           .set("pos", Json::array().push(pp.x).push(pp.y).push(pp.z)).set("headingDeg", hd * 57.2957795f);
            Ent user{};
            if (hasNative(b1794606036::nat::kGetPedUsingScenarioPoint) && callEnt(b1794606036::nat::kGetPedUsingScenarioPoint, p3, 3, &user) && user.valid() && entityExists(user))
                one.set("user", entStr(user));
            bool active = true;
            if (hasNative(b1794606036::nat::kIsScenarioPointActive) && callBool(b1794606036::nat::kIsScenarioPointActive, p3, 2, &active)) one.set("active", active);
            pts.push(std::move(one));
        }
    }
    std::vector<std::string> warnings;
    if (said > 0 && !found) warnings.push_back("the game counts " + std::to_string(said) + " points, their list could not be read");
    if (found > int(pts.a.size())) warnings.push_back(std::to_string(found) + " points, the first " + std::to_string(pts.a.size()) + " are listed: a smaller radius or limit");
    const int count = int(pts.a.size());
    return envelope(said > 0 && !found ? "partial" : "verified", "engine.animation", "scenarios",
                    Json::object().set("points", std::move(pts)).set("count", count).set("matched", std::max(said, found)),
                    Json::object().set("method", "GET_SCENARIO_POINTS_IN_AREA"), std::move(warnings));
}

Json opScenarioInspect(const Json& req, std::string& err) {
    Ent pt{};
    if (!parseReqEnt(req, "point", pt, err)) return {};
    Vec3 pos{};
    float head = 0;
    uint64_t a3[3] = {pt.a, pt.b, 1};
    callVec3(b1794606036::nat::kGetScenarioPointCoords, a3, 3, &pos);
    callFloat(b1794606036::nat::kGetScenarioPointHeading, a3, 3, &head);
    return envelope("verified", "engine.animation", entStr(pt),
                    Json::object().set("point", entStr(pt)).set("pos", Json::array().push(pos.x).push(pos.y).push(pos.z)).set("headingDeg", head * 57.2957795f));
}

Json opScenarioUse(const Json& req, std::string& err) {
    Ent ped{}, pt{};
    if (!parseReqEnt(req, "ped", ped, err) || !parseReqEnt(req, "point", pt, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.animation", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    if (!hasNative(b1794606036::nat::kTaskUseScenarioPoint)) {
        return envelope("unsupported", "engine.animation", ledgerIdOf(ped), {}, {}, {}, "TASK_USE_SCENARIO_POINT absent");
    }
    const bool warp = req.boolean("warp", true);
    uint64_t a[13] = {ped.a, ped.b, pt.a, pt.b, 0, uint64_t(int64_t(-1)), warp ? 1ull : 0ull, 0, 0, 0, fCell(-1.0f), 0, 0};
    callVoid(b1794606036::nat::kTaskUseScenarioPoint, a, 13);
    bool active = false, hasTask = false;
    uint64_t p2[2] = {ped.a, ped.b}, p3[3] = {ped.a, ped.b, 0};
    callBool(b1794606036::nat::kIsPedActiveInScenario, p3, 3, &active);
    callBool(b1794606036::nat::kPedHasUseScenarioTask, p2, 2, &hasTask);
    return envelope((active || hasTask) ? "verified" : "dispatched", "engine.animation", ledgerIdOf(ped),
                    Json::object().set("point", entStr(pt)).set("active", active).set("hasTask", hasTask),
                    Json::object().set("method", "TASK_USE_SCENARIO_POINT"));
}

}  // namespace ks
