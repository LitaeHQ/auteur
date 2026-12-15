// Auteur - Real World Entity Pool Walkers, Suspicion Inspector & Stealth Level (build 1794606036).
//
// Layouts and addresses are the ones read in the game image (shared primitives,
// entity pools, suspicion, signatures). Rules this file keeps:
//   - nothing runs unless the PE build check and every first-byte signature of its group match (no signature holds
//     a gs:[0x58] load: layers rewrite those in memory);
//   - every read of game memory goes through a guarded read, every call into the game through a plain-data SEH frame;
//   - a pool walk is a snapshot: each element is re-checked, and a script reference is re-validated by
//     DOES_ENTITY_EXIST before it is handed out;
//   - a script reference is looked up first (mode 0, free). One is created (mode 2) only while the fixed reference
//     pool keeps its reserve, because the engine traps when that pool runs out.
// json.h (shared) names a local like a member: its one /W4 note is not this file's to fix.
#pragma warning(push)
#pragma warning(disable : 4458)
#include "engine/pools.h"
#pragma warning(pop)
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cmath>
#include <set>

namespace ks {
namespace {

namespace nat = b1794606036::nat;
using b1794606036::Sig;

// ---- Addresses (RVAs) -----------------------------------------------------------------------
constexpr uint64_t kPedPoolRva = 0x0ABB6918ull;      // Pool* "Peds"
constexpr uint64_t kVehiclePoolRva = 0x0ABBE8C8ull;  // Pool* "Vehicles"
constexpr uint64_t kObjectPoolRva = 0x0ABBE2E8ull;   // Pool* "Object"
constexpr uint64_t kRefPoolRva = 0x098F84A0ull;      // Pool* of script entity references (fixed size)
constexpr uint64_t kEntityToRefRva = 0x002A6520ull;  // void(void* ent, uint32_t out[4], int mode)
constexpr uint64_t kLocalPlayerRva = 0x0AB56E38ull;  // CPed* of the local player, null until there is one
constexpr uint64_t kLockAcquireRva = 0x00004B40ull;  // void(Lock*), recursive
constexpr uint64_t kLockReleaseRva = 0x04D9DAB0ull;  // void(Lock*)
constexpr uint64_t kResolvePedRva = 0x0526E340ull;   // CPed*(const Ref16*)
constexpr uint64_t kPlayerComponentRva = 0x04DA6540ull;  // component*(uint32_t entityId)
constexpr uint64_t kStealthByteRva = 0x09E24BC0ull;  // the byte _SET_FLOW_STEALTH_LEVEL writes

// Pool header (0x38 bytes; the global holds a pointer to it).
constexpr uint32_t kPoolItemsOff = 0x00, kPoolStrideOff = 0x08, kPoolCapacityOff = 0x0C, kPoolLiveOff = 0x10,
                   kPoolInfoOff = 0x28, kPoolLiveMaskOff = 0x30;
constexpr uint32_t kSlotMask = 0x1FFFFu;         // info low 17 bits all set: the slot is live
constexpr uint32_t kHandleGenMask = 0xFFFE0000u;  // pool handle = slot | (info & this)
constexpr uint32_t kInfoGenMask = 0x07FE0000u;    // valid iff (info & this) == (handle & kHandleGenMask)

// Entity header.
constexpr uint32_t kEntModelInfoOff = 0x20, kEntTypeOff = 0x30, kEntPosOff = 0x70, kEntIdOff = 0x9C;
constexpr uint32_t kEntHeadBytes = 0xA0;
constexpr uint32_t kModelKeyOff = 0x60, kModelJoaatOff = 0x68;

// Suspicion tracker: player component +0x10E0 -> tracker; entries +0x20 (Entry**), count +0x28 (u16), lock +0x80.
constexpr uint32_t kCompTrackerOff = 0x10E0, kTrackerEntriesOff = 0x20, kTrackerCountOff = 0x28, kTrackerLockOff = 0x80;
constexpr uint32_t kMaxSuspicionEntries = 256;

// Natives (ids and cell counts checked against the 1.0.2.1 NativeDB).
constexpr uint64_t kNatSuspicionLevelOfPed = 0x54EB353FB695866Dull;  // _GET_SUSPICION_LEVEL_OF_PED(ped) -> float
constexpr uint64_t kNatAnyPedsSuspicious = 0xCE3B788D5B3C6F40ull;    // _ARE_ANY_PEDS_SUSPICIOUS_OF_PLAYER(player) -> bool
constexpr uint64_t kNatSetFlowStealthLevel = 0xA0F0F71565FF603Eull;  // _SET_FLOW_STEALTH_LEVEL(int level)
constexpr uint64_t kNatFreePedPoolSlots = 0x356EA71DCEC88712ull;     // _GET_NUM_FREE_SLOTS_IN_PED_POOL() -> uint
constexpr uint64_t kNatIsMissionEntity = 0xB24B442EEC7E6F09ull;      // IS_ENTITY_A_MISSION_ENTITY(entity) -> bool

constexpr int kMaxStealthLevel = 30;  // the one reader divides by 1 << level: 31 turns the divisor negative

// A script reference is created only while the reference pool keeps this much free.
constexpr uint32_t kMinRefReserve = 256;
constexpr uint32_t kMaxRefCreatesPerCall = 512;
constexpr uint32_t kMaxObjectRefCreatesPerCall = 128;

// ---- Signatures -----------------------------------------------------------------------------
struct NamedSig {
    const char* name;
    Sig sig;
};

constexpr NamedSig kPoolSigs[] = {
    {"pool_init", {0x016CBE00ull, 16, {0x41, 0x57, 0x41, 0x56, 0x56, 0x57, 0x55, 0x53, 0x48, 0x81, 0xEC, 0xA8, 0x00, 0x00, 0x00, 0xC5}}},
    {"peds_pool_create", {0x01D811A0ull, 16, {0x56, 0x57, 0x53, 0x48, 0x83, 0xEC, 0x20, 0x48, 0x8B, 0x05, 0x42, 0xDD, 0xE3, 0x08, 0x41, 0xB8}}},
    {"vehicles_pool_create", {0x024DE2E0ull, 16, {0x56, 0x57, 0x48, 0x83, 0xEC, 0x28, 0x48, 0x8B, 0x05, 0x03, 0x0C, 0x6E, 0x08, 0x41, 0xB8, 0xE3}}},
    {"object_pool_create", {0x05AD8EC0ull, 16, {0x56, 0x57, 0x48, 0x83, 0xEC, 0x28, 0x48, 0x8B, 0x05, 0x23, 0x60, 0x0E, 0x05, 0x41, 0xB8, 0x61}}},
    {"entity_to_ref", {kEntityToRefRva, 16, {0x41, 0x56, 0x56, 0x57, 0x53, 0x48, 0x83, 0xEC, 0x38, 0xC5, 0xF8, 0x57, 0xC0, 0x48, 0x89, 0xD6}}},
};

constexpr NamedSig kSuspicionSigs[] = {
    {"lock_acquire", {kLockAcquireRva, 16, {0x41, 0x57, 0x41, 0x56, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x28, 0x8B, 0x69, 0x1C, 0x48}}},
    {"lock_release", {kLockReleaseRva, 16, {0x48, 0x8B, 0x01, 0xFF, 0x49, 0x10, 0x75, 0x2A, 0x49, 0xB8, 0x00, 0x00, 0x00, 0x00, 0xFF, 0xFF}}},
    {"resolve_ped", {kResolvePedRva, 16, {0x56, 0x48, 0x83, 0xEC, 0x20, 0xE8, 0x86, 0x8F, 0x1C, 0xFB, 0x48, 0x85, 0xC0, 0x74, 0x1E, 0x48}}},
    {"player_component", {kPlayerComponentRva, 16, {0x89, 0xC8, 0x25, 0x00, 0x00, 0x3E, 0x00, 0x3D, 0x00, 0x00, 0x06, 0x00, 0x75, 0x3A, 0x81, 0xE1}}},
    {"suspicion_of_ped", {0x040F85F0ull, 16, {0x56, 0x57, 0x53, 0x48, 0x83, 0xEC, 0x30, 0x80, 0x79, 0x30, 0x03, 0x75, 0x5E, 0x48, 0x8B, 0x05}}},
    {"suspicion_find", {0x040F8670ull, 16, {0x41, 0x57, 0x41, 0x56, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x38, 0xC5, 0xF8, 0x29, 0x74}}},
    {"suspicion_tracker_update", {0x001A8010ull, 16, {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53, 0x48, 0x81, 0xEC, 0x38}}},
    {"suspicion_entry_update", {0x007DC580ull, 16, {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53, 0x48, 0x81, 0xEC, 0xC8}}},
};

// The native handler whose one store the stealth readback trusts.
constexpr NamedSig kStealthSig = {"H_SET_FLOW_STEALTH",
                                  {0x044C3120ull, 15, {0x56, 0x57, 0x48, 0x83, 0xEC, 0x28, 0x83, 0x79, 0x10, 0x00, 0x48, 0x89, 0xCE, 0x78, 0x27}}};

struct SigGroup {
    int state = 0;  // 0 unchecked, 1 ok, -1 refused
    std::string why;
};
SigGroup g_poolGroup, g_suspicionGroup, g_stealthGroup;

bool checkGroup(SigGroup& g, const NamedSig* sigs, size_t count, std::string* why) {
    if (g.state == 0) {
        g.state = -1;
        std::string buildWhy;
        if (!checkBuild1794606036(&buildWhy)) {
            g.why = buildWhy;
        } else {
            g.state = 1;
            for (size_t i = 0; i < count; ++i) {
                if (checkSig(sigs[i].sig.rva, sigs[i].sig.bytes, sigs[i].sig.len)) continue;
                g.state = -1;
                g.why = std::string(sigs[i].name) + " signature mismatch at RVA " + hex(sigs[i].sig.rva);
                break;
            }
        }
    }
    if (g.state < 0 && why) *why = g.why;
    return g.state > 0;
}

bool realPoolsReady(std::string* why) { return checkGroup(g_poolGroup, kPoolSigs, std::size(kPoolSigs), why); }
bool realSuspicionReady(std::string* why) {
    return checkGroup(g_suspicionGroup, kSuspicionSigs, std::size(kSuspicionSigs), why);
}

// ---- Guarded reads --------------------------------------------------------------------------
bool sehCopy(uint64_t p, void* out, size_t n) {
    __try {
        std::memcpy(out, reinterpret_cast<const void*>(p), n);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return false;
    }
}

// One VirtualQuery per memory region instead of one per element: a pool's items are one allocation.
struct Region {
    uint64_t lo = 0, hi = 0;
    bool covers(uint64_t p, size_t n) {
        if (p >= lo && p + n <= hi) return true;
        if (p < 0x10000ull || p > 0x7FFFFFFEFFFFull) return false;
        MEMORY_BASIC_INFORMATION mi{};
        if (!VirtualQuery(reinterpret_cast<const void*>(p), &mi, sizeof mi)) return false;
        if (mi.State != MEM_COMMIT || (mi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) || !(mi.Protect & 0xEE)) return false;
        const uint64_t regionLo = reinterpret_cast<uint64_t>(mi.BaseAddress);
        const uint64_t regionHi = regionLo + mi.RegionSize;
        if (p + n <= regionHi) {
            lo = regionLo;
            hi = regionHi;
            return true;
        }
        return readable(p, n);  // spans two regions: check it whole, cache nothing
    }
};

struct PoolHdr {
    uint64_t self = 0, items = 0, info = 0;
    uint32_t stride = 0, capacity = 0, live = 0, liveMask = 0;
    bool ok = false;
    const char* bad = "";
};

// entityPool: the strict checks of an entity pool. The reference pool has the same shape with other masks, so only
// its counters are used and only they are checked.
PoolHdr readPoolHdr(uint64_t globalRva, uint32_t expectStride, bool entityPool) {
    PoolHdr h;
    const uint64_t base = gameBaseAddr();
    uint8_t raw[0x38] = {};
    if (!base || !readMem(base + globalRva, &h.self, 8) || !h.self) {
        h.bad = "the pool global is null (the pool is not created yet)";
        return h;
    }
    if (!readMem(h.self, raw, sizeof raw)) {
        h.bad = "the pool header is not readable";
        return h;
    }
    std::memcpy(&h.items, raw + kPoolItemsOff, 8);
    std::memcpy(&h.stride, raw + kPoolStrideOff, 4);
    std::memcpy(&h.capacity, raw + kPoolCapacityOff, 4);
    std::memcpy(&h.live, raw + kPoolLiveOff, 4);
    std::memcpy(&h.info, raw + kPoolInfoOff, 8);
    std::memcpy(&h.liveMask, raw + kPoolLiveMaskOff, 4);
    if (!h.capacity || h.live > h.capacity) {
        h.bad = "the pool header holds implausible counters";
        return h;
    }
    if (entityPool) {
        if (!h.items || !h.info || h.capacity > kSlotMask || h.liveMask != kSlotMask) {
            h.bad = "the pool header does not have the expected shape";
            return h;
        }
        if (h.stride != expectStride) {
            h.bad = "the pool's element size is not the one this build is known to use";
            return h;
        }
    } else if (h.capacity > 0x01000000u) {
        h.bad = "the reference pool header holds an implausible capacity";
        return h;
    }
    h.ok = true;
    return h;
}

bool decodePos(const uint8_t* ent, Vec3& out) {
    float f[3] = {};
    int16_t sector[2] = {};
    std::memcpy(f, ent + kEntPosOff, 12);
    std::memcpy(sector, ent + kEntPosOff + 12, 4);
    out = Vec3{f[0] + 32.0f * float(sector[0]), f[1] + 32.0f * float(sector[1]), f[2]};
    return std::isfinite(out.x) && std::isfinite(out.y) && std::isfinite(out.z);
}

// ---- The walk -------------------------------------------------------------------------------
struct PoolKind {
    const char* listKey;  // "peds"
    const char* kind;     // "ped"
    const char* statKey;  // "pedPool"
    uint64_t rva;
    uint32_t stride;
    uint8_t type;  // entity +0x30
    bool object;
};
constexpr PoolKind kPeds = {"peds", "ped", "pedPool", kPedPoolRva, 0x100, 3, false};
constexpr PoolKind kVehicles = {"vehicles", "vehicle", "vehiclePool", kVehiclePoolRva, 0x100, 2, false};
constexpr PoolKind kObjects = {"objects", "object", "objectPool", kObjectPoolRva, 0x110, 4, true};

enum RefStatus : int {
    kRefNone = 0,          // no reference, none asked for
    kRefExisting,          // found, free
    kRefCreated,           // created under the reserve rule
    kRefReserveProtected,  // not created: the reference pool is at its reserve
    kRefReserveUnknown,    // not created: the reference pool could not be read
    kRefBudget,            // not created: this call already created its share
    kRefCreateFailed,      // the engine gave none
    kRefStale,             // the entity went away between the walk and the conversion
    kRefDisabled,          // conversion is off after an engine fault this session
};
const char* refStatusName(int s) {
    switch (s) {
    case kRefExisting: return "existing";
    case kRefCreated: return "created";
    case kRefReserveProtected: return "reserve_protected";
    case kRefReserveUnknown: return "reserve_unknown";
    case kRefBudget: return "create_budget_reached";
    case kRefCreateFailed: return "create_failed";
    case kRefStale: return "stale";
    case kRefDisabled: return "disabled_after_fault";
    default: return "none";
    }
}

struct RawEnt {
    uint64_t ptr = 0, modelInfo = 0, key = 0, refA = 0, refB = 0;
    uint32_t slot = 0, poolHandle = 0, entityId = 0, nameJoaat = 0;
    Vec3 pos{};
    float dist = 0;
    int refStatus = kRefNone;
    bool hasModel = false;
};

struct KindResult {
    PoolHdr hdr;
    std::vector<RawEnt> ents;  // nearest first, at most the limit
    uint32_t walkedLive = 0, rejected = 0, inRadius = 0, matched = 0, filteredOut = 0, unknownState = 0;
    uint32_t refsExisting = 0, refsCreated = 0, refsWithheld = 0, refsFailed = 0;
    bool wanted = false, walked = false;
};

struct WalkOptions {
    bool peds = true, vehicles = true, objects = true;
    bool haveCenter = false;
    Vec3 center{};
    float radius = 250.0f;  // <= 0: no limit
    float minDistance = 0;  // a distance band: [minDistance, radius]
    size_t limit = 128;
    bool createRefs = true;
    std::set<uint64_t> modelKeys;     // only these models (by key), when not empty
    std::set<uint32_t> modelJoaats;   // ... or by the name's joaat
    int alive = -1, mission = -1;     // -1 any; 1 only alive / mission entities; 0 only dead / ambient
    bool postFilters() const { return alive >= 0 || mission >= 0; }
};

bool g_refFaulted = false;
unsigned g_refFaultCode = 0;
uint64_t g_refsCreatedTotal = 0;

void walkKind(const PoolKind& k, const WalkOptions& o, KindResult& r) {
    r.hdr = readPoolHdr(k.rva, k.stride, true);
    if (!r.hdr.ok || !r.wanted) return;
    const PoolHdr& h = r.hdr;
    std::vector<uint32_t> info(h.capacity);
    if (!readMem(h.info, info.data(), size_t(h.capacity) * 4)) {
        r.hdr.ok = false;
        r.hdr.bad = "the pool's slot table is not readable";
        return;
    }
    Region region;
    uint8_t head[kEntHeadBytes];
    for (uint32_t i = 0; i < h.capacity; ++i) {
        if ((h.liveMask & ~info[i]) != 0) continue;  // a free slot: its low bits are the next free index
        ++r.walkedLive;
        const uint64_t ent = h.items + uint64_t(i) * h.stride;
        if (!region.covers(ent, sizeof head) || !sehCopy(ent, head, sizeof head)) {
            ++r.rejected;
            continue;
        }
        RawEnt e;
        std::memcpy(&e.entityId, head + kEntIdOff, 4);
        // Other threads allocate and free while this runs: an element must still look like one of this pool's.
        if (head[kEntTypeOff] != k.type || (e.entityId & kSlotMask) == kSlotMask || !decodePos(head, e.pos)) {
            ++r.rejected;
            continue;
        }
        e.dist = o.haveCenter ? dist3(o.center, e.pos) : 0.0f;
        if (o.haveCenter && o.radius > 0.0f && e.dist > o.radius) continue;
        if (o.haveCenter && o.minDistance > 0.0f && e.dist < o.minDistance) continue;
        e.ptr = ent;
        e.slot = i;
        e.poolHandle = i | (info[i] & kHandleGenMask);
        std::memcpy(&e.modelInfo, head + kEntModelInfoOff, 8);
        r.ents.push_back(e);
    }
    r.walked = true;
    r.inRadius = uint32_t(r.ents.size());
    std::stable_sort(r.ents.begin(), r.ents.end(), [](const RawEnt& a, const RawEnt& b) { return a.dist < b.dist; });
    const bool byModel = !o.modelKeys.empty() || !o.modelJoaats.empty();
    std::vector<RawEnt> kept;
    for (RawEnt& e : r.ents) {
        uint8_t m[12] = {};
        if (e.modelInfo && readMem(e.modelInfo + kModelKeyOff, m, sizeof m)) {
            std::memcpy(&e.key, m, 8);
            std::memcpy(&e.nameJoaat, m + (kModelJoaatOff - kModelKeyOff), 4);
            e.hasModel = true;
        }
        if (byModel && !(e.hasModel && (o.modelKeys.count(e.key) || o.modelJoaats.count(e.nameJoaat)))) continue;
        kept.push_back(e);
    }
    r.ents.swap(kept);
    r.matched = uint32_t(r.ents.size());
    // alive / mission need the entity's script reference: they are applied while references are made (convertRefs),
    // on at most four times the limit (nearest first); what lies beyond is counted as not evaluated.
    const size_t keep = o.postFilters() ? o.limit * 4 + 64 : o.limit;
    if (r.ents.size() > keep) {
        if (o.postFilters()) r.unknownState += uint32_t(r.ents.size() - keep);
        r.ents.resize(keep);
    }
}

unsigned sehEntityToRef(uint64_t base, uint64_t ent, int mode, uint64_t out[2]) {
    alignas(16) uint32_t ref[4] = {0, 0, 0, 0};
    __try {
        reinterpret_cast<void(__fastcall*)(void*, uint32_t*, int)>(base + kEntityToRefRva)(reinterpret_cast<void*>(ent), ref, mode);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        return code ? code : 1u;
    }
    std::memcpy(out, ref, 16);
    return 0;
}

// The reserve rule, read fresh before every creation: peds and vehicles while more than max(256, cap/4) is free,
// objects while more than cap/2 is free.
bool refReserveHolds(bool object, bool& known) {
    const PoolHdr rp = readPoolHdr(kRefPoolRva, 0, false);
    known = rp.ok;
    if (!rp.ok) return false;
    const uint32_t freeSlots = rp.capacity - rp.live;
    const uint32_t reserve = object ? rp.capacity / 2 : std::max(kMinRefReserve, rp.capacity / 4);
    return freeSlots > reserve;
}

// -1: unknown (no reference to ask through), 0: fails the filters, 1: passes.
int passesPostFilters(const WalkOptions& o, const RawEnt& e) {
    if (!o.postFilters()) return 1;
    if (!e.refA && !e.refB) return -1;
    const uint64_t a2[2] = {e.refA, e.refB};
    if (o.alive >= 0) {
        bool dead = false;
        if (!callBool(nat::kIsEntityDead, a2, 2, &dead)) return -1;
        if (dead == (o.alive == 1)) return 0;
    }
    if (o.mission >= 0) {
        bool mission = false;
        if (!hasNative(kNatIsMissionEntity) || !callBool(kNatIsMissionEntity, a2, 2, &mission)) return -1;
        if (mission != (o.mission == 1)) return 0;
    }
    return 1;
}

void convertRefs(const PoolKind& k, KindResult& r, const WalkOptions& o) {
    const bool createRefs = o.createRefs || o.postFilters();
    const uint64_t base = gameBaseAddr();
    const uint32_t budget = k.object ? kMaxObjectRefCreatesPerCall : kMaxRefCreatesPerCall;
    uint32_t created = 0;
    for (RawEnt& e : r.ents) {
        if (g_refFaulted) {
            e.refStatus = kRefDisabled;
            continue;
        }
        uint32_t idNow = 0;
        uint8_t typeNow = 0;
        if (!readMem(e.ptr + kEntIdOff, &idNow, 4) || idNow != e.entityId || !readMem(e.ptr + kEntTypeOff, &typeNow, 1) ||
            typeNow != k.type) {
            e.refStatus = kRefStale;
            continue;
        }
        uint64_t ref[2] = {0, 0};
        unsigned fault = sehEntityToRef(base, e.ptr, 0, ref);  // look up only: takes nothing from the pool
        bool isNew = false;
        if (!fault && !ref[0] && !ref[1]) {
            if (!createRefs) {
                e.refStatus = kRefNone;
                continue;
            }
            if (created >= budget) {
                e.refStatus = kRefBudget;
                ++r.refsWithheld;
                continue;
            }
            bool known = false;
            if (!refReserveHolds(k.object, known)) {
                e.refStatus = known ? kRefReserveProtected : kRefReserveUnknown;
                ++r.refsWithheld;
                continue;
            }
            fault = sehEntityToRef(base, e.ptr, 2, ref);  // look up, else create: takes a slot
            if (!fault && !ref[0] && !ref[1]) {
                e.refStatus = kRefCreateFailed;
                ++r.refsFailed;
                continue;
            }
            isNew = true;
        }
        if (fault) {
            g_refFaulted = true;
            g_refFaultCode = fault;
            e.refStatus = kRefDisabled;
            evidenceRecord("pools:entity_to_ref", "faulted", "entity -> reference conversion faulted (" + hex32(fault) + "); disabled for this session");
            continue;
        }
        if (isNew) {
            ++created;
            ++g_refsCreatedTotal;
        }
        if (!entityExists(Ent{ref[0], ref[1]})) {
            e.refStatus = kRefStale;
            ++r.refsFailed;
            continue;
        }
        e.refA = ref[0];
        e.refB = ref[1];
        e.refStatus = isNew ? kRefCreated : kRefExisting;
        ++(isNew ? r.refsCreated : r.refsExisting);
    }
    if (!o.postFilters()) return;
    std::vector<RawEnt> kept;
    for (const RawEnt& e : r.ents) {
        if (kept.size() >= o.limit) break;
        const int pass = passesPostFilters(o, e);
        if (pass == 0) { ++r.filteredOut; continue; }
        if (pass < 0) { ++r.unknownState; continue; }
        kept.push_back(e);
    }
    r.ents.swap(kept);
}

struct WalkResult {
    KindResult peds, vehicles, objects;
    PoolHdr refPool;
    uint64_t localPlayer = 0;
    double elapsedMs = 0;
};

void runWalk(const WalkOptions& o, WalkResult& w) {
    const double t0 = nowMs();
    w.peds.wanted = o.peds;
    w.vehicles.wanted = o.vehicles;
    w.objects.wanted = o.objects;
    readMem(gameBaseAddr() + kLocalPlayerRva, &w.localPlayer, 8);
    walkKind(kPeds, o, w.peds);
    walkKind(kVehicles, o, w.vehicles);
    walkKind(kObjects, o, w.objects);
    if (w.peds.walked) convertRefs(kPeds, w.peds, o);
    if (w.vehicles.walked) convertRefs(kVehicles, w.vehicles, o);
    if (w.objects.walked) convertRefs(kObjects, w.objects, o);
    w.refPool = readPoolHdr(kRefPoolRva, 0, false);
    w.elapsedMs = nowMs() - t0;
}

// ---- JSON -----------------------------------------------------------------------------------
Json posJson(Vec3 p) { return Json::array().push(p.x).push(p.y).push(p.z); }
double round1(float v) { return std::round(double(v) * 10.0) / 10.0; }

Json entJsonOf(const PoolKind& k, const RawEnt& e, bool haveCenter, uint64_t localPlayer) {
    Json j = Json::object();
    j.set("kind", k.kind)
        .set("ptr", hex(e.ptr))
        .set("type", int(k.type))
        .set("entityId", hex32(e.entityId))
        .set("poolHandle", hex32(e.poolHandle))
        .set("pos", posJson(e.pos));
    if (haveCenter) j.set("distanceM", round1(e.dist));
    if (e.hasModel) {
        j.set("modelKey", hex(e.key)).set("modelJoaat", hex32(e.nameJoaat)).set("model", hex(e.key));
    } else {
        j.set("modelKey", Json()).set("modelJoaat", Json());
    }
    if (e.refA || e.refB) {
        const Ent ref{e.refA, e.refB};
        j.set("ref", entStr(ref)).set("handle", entStr(ref)).set("id", ledgerIdOf(ref));
    } else {
        j.set("ref", Json());
    }
    j.set("refStatus", refStatusName(e.refStatus));
    if (e.ptr && e.ptr == localPlayer) j.set("isPlayer", true);
    return j;
}

Json kindStatsJson(const PoolKind& k, const KindResult& r) {
    Json s = Json::object();
    s.set("available", r.hdr.ok);
    if (!r.hdr.ok) return s.set("live", 0).set("capacity", 0).set("reason", r.hdr.bad);
    s.set("live", r.hdr.live).set("capacity", r.hdr.capacity).set("stride", r.hdr.stride);
    if (!r.walked) return s.set("walked", false);
    s.set("walked", true)
        .set("walkedLive", r.walkedLive)
        .set("rejected", r.rejected)
        .set("inRadius", r.inRadius)
        .set("matched", r.matched)
        .set("filteredOut", r.filteredOut)
        .set("unknownState", r.unknownState)
        .set("returned", double(r.ents.size()))
        .set("refs", Json::object()
                         .set("existing", r.refsExisting)
                         .set("created", r.refsCreated)
                         .set("withheld", r.refsWithheld)
                         .set("failed", r.refsFailed));
    if (k.type == kPeds.type && hasNative(kNatFreePedPoolSlots)) {
        // _GET_NUM_FREE_SLOTS_IN_PED_POOL = max(0, configured - live): a free cross-check of the header just read.
        int64_t freeSlots = 0;
        if (callInt(kNatFreePedPoolSlots, nullptr, 0, &freeSlots) && freeSlots >= 0) {
            const PoolHdr now = readPoolHdr(k.rva, k.stride, true);
            const uint32_t live = now.ok ? now.live : r.hdr.live;
            s.set("nativeFreeSlots", double(freeSlots));
            s.set("crossCheck", uint64_t(freeSlots) + live == r.hdr.capacity ? "match" : "differs");
        } else {
            s.set("crossCheck", "unavailable");
        }
    }
    return s;
}

Json refPoolJson(const PoolHdr& rp) {
    Json s = Json::object();
    s.set("available", rp.ok);
    if (!rp.ok) return s.set("live", 0).set("capacity", 0).set("free", 0).set("reason", rp.bad);
    const uint32_t freeSlots = rp.capacity - rp.live;
    const uint32_t reservePedVehicle = std::max(kMinRefReserve, rp.capacity / 4);
    const uint32_t reserveObject = rp.capacity / 2;
    s.set("live", rp.live)
        .set("capacity", rp.capacity)
        .set("free", freeSlots)
        .set("reservePedVehicle", reservePedVehicle)
        .set("reserveObject", reserveObject)
        .set("mayCreatePedVehicleRefs", freeSlots > reservePedVehicle)
        .set("mayCreateObjectRefs", freeSlots > reserveObject)
        .set("createdThisSession", double(g_refsCreatedTotal));
    if (g_refFaulted) s.set("conversionDisabled", true).set("faultCode", hex32(g_refFaultCode));
    return s;
}

Json statsJson(const WalkResult& w) {
    return Json::object()
        .set(kPeds.statKey, kindStatsJson(kPeds, w.peds))
        .set(kVehicles.statKey, kindStatsJson(kVehicles, w.vehicles))
        .set(kObjects.statKey, kindStatsJson(kObjects, w.objects))
        .set("refPool", refPoolJson(w.refPool))
        .set("elapsedMs", std::round(w.elapsedMs * 100.0) / 100.0);
}

// ---- Simulator ------------------------------------------------------------------------------
int passesPostFilters(const WalkOptions& o, const RawEnt& e);
// The simulator has no pools: the same answer comes from the player, the session ledger and the nearby lists.
void simNearby(bool peds, Ent who, std::vector<Ent>& out) {
    const uint64_t natId = peds ? nat::kGetPedNearbyPeds : nat::kGetPedNearbyVehicles;
    if (!hasNative(natId)) return;
    alignas(16) uint64_t buf[8] = {};
    const uint64_t args[4] = {who.a, who.b, reinterpret_cast<uint64_t>(buf), uint64_t(int64_t(-1))};
    uint64_t r[16] = {};
    if (rawCall(natId, args, peds ? 4 : 3, r) != 0) return;
    uint64_t head[5] = {};
    const uint64_t arr = buf[0];
    if (!arr || !readMem(arr, head, sizeof head) || !head[2] || head[2] > 512) return;
    std::vector<uint64_t> cells(size_t(head[2]) * 2);
    if (!readMem(arr + 0x28, cells.data(), cells.size() * 8)) return;
    for (size_t i = 0; i + 1 < cells.size(); i += 2)
        if (cells[i] || cells[i + 1]) out.push_back(Ent{cells[i], cells[i + 1]});
}

struct SimEnt {
    Ent ref;
    Vec3 pos{};
    float dist = 0;
    uint64_t model = 0;
};

uint32_t simMatched[3] = {}, simFilteredOut = 0, simUnknown = 0;  // of the last simCollect
void simCollect(const WalkOptions& o, std::vector<SimEnt>& peds, std::vector<SimEnt>& vehicles, std::vector<SimEnt>& objects) {
    simMatched[0] = simMatched[1] = simMatched[2] = 0;
    simFilteredOut = simUnknown = 0;
    std::set<Ent> seen;
    std::vector<Ent> all;
    auto add = [&](Ent e) {
        if (e.valid() && seen.insert(e).second) all.push_back(e);
    };
    Ent me{};
    if (callEnt(nat::kPlayerPedId, nullptr, 0, &me) && me.valid()) {
        add(me);
        std::vector<Ent> nearby;
        simNearby(true, me, nearby);
        simNearby(false, me, nearby);
        for (Ent e : nearby) add(e);
    }
    for (Ent e : ledgerActive("all")) add(e);
    for (Ent e : all) {
        if (!entityExists(e)) continue;
        const std::string kind = entityKind(e);
        std::vector<SimEnt>* into = kind == "ped" ? (o.peds ? &peds : nullptr)
                                    : kind == "vehicle" ? (o.vehicles ? &vehicles : nullptr)
                                    : kind == "object" ? (o.objects ? &objects : nullptr) : nullptr;
        if (!into) continue;
        SimEnt s;
        s.ref = e;
        const uint64_t a3[3] = {e.a, e.b, 0};
        if (!callVec3(nat::kGetEntityCoords, a3, 3, &s.pos)) continue;
        s.dist = o.haveCenter ? dist3(o.center, s.pos) : 0.0f;
        if (o.haveCenter && o.radius > 0.0f && s.dist > o.radius) continue;
        if (o.haveCenter && o.minDistance > 0.0f && s.dist < o.minDistance) continue;
        uint64_t r[16] = {};
        const uint64_t a2[2] = {e.a, e.b};
        if (rawCall(nat::kGetEntityModel, a2, 2, r) == 0) s.model = r[0];
        if ((!o.modelKeys.empty() || !o.modelJoaats.empty()) && !o.modelKeys.count(s.model) && !o.modelJoaats.count(uint32_t(s.model))) continue;
        RawEnt probe;
        probe.refA = e.a;
        probe.refB = e.b;
        const int pass = passesPostFilters(o, probe);
        if (pass == 0) { ++simFilteredOut; continue; }
        if (pass < 0) { ++simUnknown; continue; }
        into->push_back(s);
    }
    for (std::vector<SimEnt>* list : {&peds, &vehicles, &objects}) {
        std::stable_sort(list->begin(), list->end(), [](const SimEnt& a, const SimEnt& b) { return a.dist < b.dist; });
        simMatched[list == &peds ? 0 : list == &vehicles ? 1 : 2] = uint32_t(list->size());
        if (list->size() > o.limit) list->resize(o.limit);
    }
}

Json simEntJson(const char* kind, const SimEnt& s, bool haveCenter) {
    Json j = Json::object();
    j.set("kind", kind).set("ptr", Json()).set("entityId", Json()).set("pos", posJson(s.pos));
    if (haveCenter) j.set("distanceM", round1(s.dist));
    j.set("modelKey", hex(s.model)).set("modelJoaat", Json()).set("model", hex(s.model));
    j.set("ref", entStr(s.ref)).set("handle", entStr(s.ref)).set("id", ledgerIdOf(s.ref)).set("refStatus", "existing");
    return j;
}

Json simPoolStats(size_t n) {
    return Json::object().set("available", true).set("simulated", true).set("live", double(n)).set("capacity", double(n));
}

bool playerPosition(Vec3& out) {
    Ent me{};
    if (!callEnt(nat::kPlayerPedId, nullptr, 0, &me) || !me.valid()) return false;
    const uint64_t a3[3] = {me.a, me.b, 0};
    return callVec3(nat::kGetEntityCoords, a3, 3, &out);
}

// ---- Suspicion ------------------------------------------------------------------------------
struct SuspRaw {
    uint64_t entry;
    uint32_t poolHandle;
    float distance, rawLevel, smoothedLevel, publishedDistance, publishedLevel;
    uint8_t flags91, flags92;
};

enum SuspStage : int {
    kSuspStart = 0,
    kSuspNoPlayer,     // the local player pointer is null
    kSuspNotPed,       // it does not point at a ped
    kSuspNoTracker,    // no player component or no tracker on it
    kSuspLocking,      // about to take the tracker lock
    kSuspLocked,       // inside the lock
    kSuspWalked,       // entries copied
};

struct SuspWalk {
    uint64_t player, comp, tracker;
    uint32_t playerId, count, copied;
    unsigned fault;
    int stage;
};

uint64_t sehResolvePed(uint64_t base, uint64_t a, uint64_t b) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try {
        return reinterpret_cast<uint64_t(__fastcall*)(const void*)>(base + kResolvePedRva)(ref);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return 0;
    }
}

// Read-only. The tracker's own reentrant lock (+0x80) is held only while the entries are copied out, and is given
// back in __finally whatever happens in between. Plain data only in this frame.
void sehSuspicionWalk(uint64_t base, SuspWalk* w, SuspRaw* out, uint32_t maxOut) {
    const auto acquire = reinterpret_cast<void(__fastcall*)(void*)>(base + kLockAcquireRva);
    const auto release = reinterpret_cast<void(__fastcall*)(void*)>(base + kLockReleaseRva);
    const auto componentOf = reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(base + kPlayerComponentRva);
    volatile bool locked = false;
    uint64_t lock = 0;
    __try {
        __try {
            w->stage = kSuspNoPlayer;
            if (!readMem(base + kLocalPlayerRva, &w->player, 8) || !w->player) __leave;
            w->stage = kSuspNotPed;
            uint8_t type = 0;
            if (!readMem(w->player + kEntTypeOff, &type, 1) || type != kPeds.type ||
                !readMem(w->player + kEntIdOff, &w->playerId, 4))
                __leave;
            w->stage = kSuspNoTracker;
            w->comp = componentOf(w->playerId);
            if (!w->comp || !readMem(w->comp + kCompTrackerOff, &w->tracker, 8) || !w->tracker ||
                !readable(w->tracker, 0xF0))
                __leave;
            w->stage = kSuspLocking;
            lock = w->tracker + kTrackerLockOff;
            acquire(reinterpret_cast<void*>(lock));
            locked = true;
            w->stage = kSuspLocked;
            uint64_t entries = 0;
            uint16_t count = 0;
            if (!readMem(w->tracker + kTrackerEntriesOff, &entries, 8) || !readMem(w->tracker + kTrackerCountOff, &count, 2))
                __leave;
            w->count = count;
            for (uint32_t i = 0; i < count && w->copied < maxOut; ++i) {
                uint64_t e = 0;
                uint8_t raw[0x78];  // entry +0x20 .. +0x98
                if (!entries || !readMem(entries + uint64_t(i) * 8, &e, 8) || !e || !readMem(e + 0x20, raw, sizeof raw)) continue;
                SuspRaw* s = &out[w->copied++];
                s->entry = e;
                std::memcpy(&s->poolHandle, raw + 0x00, 4);          // +0x20
                std::memcpy(&s->distance, raw + 0x0C, 4);            // +0x2C
                std::memcpy(&s->rawLevel, raw + 0x18, 4);            // +0x38
                std::memcpy(&s->smoothedLevel, raw + 0x1C, 4);       // +0x3C
                std::memcpy(&s->publishedDistance, raw + 0x24, 4);   // +0x44
                std::memcpy(&s->publishedLevel, raw + 0x28, 4);      // +0x48
                s->flags91 = raw[0x71];                              // +0x91
                s->flags92 = raw[0x72];                              // +0x92
            }
            w->stage = kSuspWalked;
        } __finally {
            if (locked) release(reinterpret_cast<void*>(lock));
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        const unsigned code = static_cast<unsigned>(GetExceptionCode());
        w->fault = code ? code : 1u;
    }
}

const char* suspStageReason(const SuspWalk& w) {
    if (w.fault) return "the tracker walk faulted and was abandoned (its lock was given back)";
    switch (w.stage) {
    case kSuspNoPlayer: return "there is no local player ped yet";
    case kSuspNotPed: return "the local player pointer does not hold a ped";
    case kSuspNoTracker: return "the local player has no suspicion tracker";
    case kSuspLocked: return "the tracker's entry list could not be read";
    default: return "the tracker walk did not finish";
    }
}

bool resolvePoolHandle(const PoolHdr& h, uint32_t handle, uint64_t& entOut) {
    const uint32_t slot = handle & kSlotMask;
    if (!h.ok || slot == kSlotMask || slot >= h.capacity) return false;
    uint32_t info = 0;
    if (!readMem(h.info + uint64_t(slot) * 4, &info, 4)) return false;
    if ((h.liveMask & ~info) != 0) return false;                             // the slot is free now
    if ((info & kInfoGenMask) != (handle & kHandleGenMask)) return false;    // the slot was reused
    entOut = h.items + uint64_t(slot) * h.stride;
    return true;
}

bool slotOfPed(const PoolHdr& h, uint64_t ped, uint32_t& slotOut) {
    if (!h.ok || ped < h.items) return false;
    const uint64_t off = ped - h.items;
    if (off % h.stride != 0 || off / h.stride >= h.capacity) return false;
    slotOut = uint32_t(off / h.stride);
    return true;
}

Json finiteOrNull(float v) { return std::isfinite(v) ? Json(double(v)) : Json(); }

Json suspEntryJson(const SuspRaw& s, const PoolHdr& pedPool, bool poolsOk, const uint64_t base) {
    Json j = Json::object();
    j.set("poolHandle", hex32(s.poolHandle))
        .set("distance", finiteOrNull(s.distance))
        .set("rawLevel", finiteOrNull(s.rawLevel))
        .set("smoothedLevel", finiteOrNull(s.smoothedLevel))
        .set("publishedLevel", finiteOrNull(s.publishedLevel))
        .set("publishedDistance", finiteOrNull(s.publishedDistance))
        .set("flags91", hex32(s.flags91))
        .set("flags92", hex32(s.flags92))
        .set("suspicious", std::isfinite(s.publishedLevel) && s.publishedLevel > 0.0f)
        // The native answers 1.0 outright for these two; flags92 bit 1 selects the piecewise "meter" remap.
        .set("forcedFull", (s.flags91 & 0x40) != 0 || (s.flags92 & 0x20) != 0)
        .set("meterRemap", (s.flags92 & 0x02) != 0);
    uint64_t ped = 0;
    uint8_t head[kEntHeadBytes];
    if (!resolvePoolHandle(pedPool, s.poolHandle, ped) || !readMem(ped, head, sizeof head) || head[kEntTypeOff] != kPeds.type)
        return j.set("pedResolved", false);
    j.set("pedResolved", true).set("ptr", hex(ped));
    Vec3 pos{};
    if (decodePos(head, pos)) j.set("pos", posJson(pos));
    uint64_t modelInfo = 0;
    uint8_t m[12] = {};
    std::memcpy(&modelInfo, head + kEntModelInfoOff, 8);
    if (modelInfo && readMem(modelInfo + kModelKeyOff, m, sizeof m)) {
        uint64_t key = 0;
        uint32_t nameJoaat = 0;
        std::memcpy(&key, m, 8);
        std::memcpy(&nameJoaat, m + (kModelJoaatOff - kModelKeyOff), 4);
        j.set("modelKey", hex(key)).set("modelJoaat", hex32(nameJoaat));
    }
    // A reference is looked up only (mode 0): inspecting suspicion never takes a slot of the reference pool.
    uint64_t ref[2] = {0, 0};
    if (!poolsOk || g_refFaulted) return j.set("ref", Json());
    if (const unsigned fault = sehEntityToRef(base, ped, 0, ref)) {
        g_refFaulted = true;
        g_refFaultCode = fault;
        return j.set("ref", Json());
    }
    const Ent en{ref[0], ref[1]};
    if (!en.valid() || !entityExists(en)) return j.set("ref", Json());
    j.set("ref", entStr(en)).set("id", ledgerIdOf(en));
    if (hasNative(kNatSuspicionLevelOfPed)) {
        const uint64_t a2[2] = {en.a, en.b};
        float level = 0;
        if (callFloat(kNatSuspicionLevelOfPed, a2, 2, &level)) j.set("nativeLevel", finiteOrNull(level));
    }
    return j;
}

// _ARE_ANY_PEDS_SUSPICIOUS_OF_PLAYER takes the player index, as every game script passes GET_PLAYER_INDEX().
bool anySuspiciousNative(bool& out) {
    if (!hasNative(kNatAnyPedsSuspicious) || !hasNative(nat::kGetPlayerIndex)) return false;
    int64_t player = 0;
    if (!callInt(nat::kGetPlayerIndex, nullptr, 0, &player)) return false;
    const uint64_t a1[1] = {uint64_t(uint32_t(player))};
    return callBool(kNatAnyPedsSuspicious, a1, 1, &out);
}

}  // namespace

// ---- Availability ---------------------------------------------------------------------------
bool poolsAvailable(std::string* why) {
    if (simAdapter()) return true;  // emulated from the ledger and the nearby lists
    return realPoolsReady(why);
}

bool suspicionAvailable(std::string* why) {
    if (simAdapter()) {
        if (why) *why = "the simulator has no suspicion tracker";
        return false;
    }
    return realSuspicionReady(why);
}

// ---- pools.walk -----------------------------------------------------------------------------
Json opPoolsWalk(const Json& req, std::string& err) {
    const std::string kinds = req.str("kinds", "all");
    if (kinds != "all" && kinds != "peds" && kinds != "vehicles" && kinds != "objects") {
        err = "pools.walk: \"kinds\" must be \"all\", \"peds\", \"vehicles\" or \"objects\"";
        return {};
    }
    WalkOptions o;
    o.peds = kinds == "all" || kinds == "peds";
    o.vehicles = kinds == "all" || kinds == "vehicles";
    o.objects = kinds == "all" || kinds == "objects";
    // Every default and clamp is reported in query; radius 0 (or less) means no limit.
    const double radiusAsked = req.num("radius", 250.0), limitAsked = req.num("limit", 128.0);
    o.radius = radiusAsked <= 0 ? 0.0f : float(std::min(100000.0, radiusAsked));
    o.limit = size_t(std::max(1.0, std::min(2048.0, limitAsked)));
    o.minDistance = float(std::max(0.0, req.num("minDistance", 0.0)));
    o.createRefs = req.boolean("createRefs", true);
    if (const Json* m = req.get("models")) {
        std::vector<std::string> names;
        if (m->isStr()) names.push_back(m->s);
        else if (m->isArr()) for (const Json& n : m->a) if (n.isStr()) names.push_back(n.s); else { err = "pools.walk: \"models\" must be model names or 0x keys"; return {}; }
        else { err = "pools.walk: \"models\" must be a name or a list of names"; return {}; }
        for (const std::string& n : names) {
            o.modelKeys.insert(modelKey(n));
            o.modelJoaats.insert(joaat(lowerStr(n).c_str()));
        }
    }
    for (const char* key : {"alive", "mission"}) {
        const Json* v = req.get(key);
        if (!v || v->isNull()) continue;
        if (v->t != Json::Bool) { err = std::string("pools.walk: \"") + key + "\" must be true or false"; return {}; }
        (std::string(key) == "alive" ? o.alive : o.mission) = v->b ? 1 : 0;
    }
    if (o.radius > 0.0f && o.minDistance >= o.radius) { err = "pools.walk: \"minDistance\" must be below \"radius\""; return {}; }
    Json defaults = Json::array(), clamped = Json::array();
    if (!req.has("radius")) defaults.push("radius 250");
    if (!req.has("limit")) defaults.push("limit 128 per kind");
    if (radiusAsked > 0 && double(o.radius) != radiusAsked) clamped.push("radius " + std::to_string(int(radiusAsked)) + " -> " + std::to_string(int(o.radius)));
    if (double(o.limit) != limitAsked) clamped.push("limit " + std::to_string(int(limitAsked)) + " -> " + std::to_string(o.limit));
    if (req.has("center")) {
        if (!parseReqVec3(req, "center", o.center, err)) return {};
        o.haveCenter = true;
    } else {
        o.haveCenter = playerPosition(o.center);
    }
    std::vector<std::string> warnings;
    if (!o.haveCenter && o.radius > 0.0f) warnings.push_back("no player position and no \"center\": the radius was not applied");

    if (!clamped.a.empty()) warnings.push_back("limits were clamped: see query.clamped");
    Json query = Json::object();
    query.set("kinds", kinds).set("limit", double(o.limit)).set("createRefs", o.createRefs);
    if (o.haveCenter) query.set("center", posJson(o.center));
    if (o.radius > 0.0f) query.set("radius", o.radius);
    else query.set("radius", Json());
    query.set("asked", Json::object()
                           .set("radius", req.has("radius") ? Json(radiusAsked) : Json())
                           .set("limit", req.has("limit") ? Json(limitAsked) : Json()))
        .set("minDistance", o.minDistance > 0 ? Json(double(o.minDistance)) : Json())
        .set("models", o.modelKeys.empty() ? Json() : Json(double(o.modelKeys.size())))
        .set("alive", o.alive < 0 ? Json() : Json(o.alive == 1))
        .set("mission", o.mission < 0 ? Json() : Json(o.mission == 1))
        .set("defaults", std::move(defaults))
        .set("clamped", std::move(clamped))
        .set("units", "metres, 3D distance from center; limit is per kind, nearest first");
    const bool clampedAny = !query.get("clamped")->a.empty();

    if (simAdapter()) {
        std::vector<SimEnt> peds, vehicles, objects;
        simCollect(o, peds, vehicles, objects);
        Json pArr = Json::array(), vArr = Json::array(), oArr = Json::array();
        for (const SimEnt& s : peds) pArr.push(simEntJson("ped", s, o.haveCenter));
        for (const SimEnt& s : vehicles) vArr.push(simEntJson("vehicle", s, o.haveCenter));
        for (const SimEnt& s : objects) oArr.push(simEntJson("object", s, o.haveCenter));
        Json stats = Json::object()
                         .set("pedPool", simPoolStats(peds.size()))
                         .set("vehiclePool", simPoolStats(vehicles.size()))
                         .set("objectPool", simPoolStats(objects.size()))
                         .set("refPool", Json::object().set("available", false).set("simulated", true).set("live", 0).set("capacity", 0).set("free", 0));
        Json counts = Json::object().set("peds", double(peds.size())).set("vehicles", double(vehicles.size())).set("objects", double(objects.size()));
        const bool simTruncated = simMatched[0] > peds.size() || simMatched[1] > vehicles.size() || simMatched[2] > objects.size();
        Json matchedJ = Json::object().set("peds", double(simMatched[0])).set("vehicles", double(simMatched[1])).set("objects", double(simMatched[2]));
        if (simTruncated) warnings.push_back("more entities matched than limit: the nearest are returned (counts.matched says how many)");
        warnings.push_back("simulator: no engine pools; entities come from the player, the ledger and the nearby lists");
        return envelope("verified", "engine.pools", "pools",
                        Json::object()
                            .set("peds", std::move(pArr))
                            .set("vehicles", std::move(vArr))
                            .set("objects", std::move(oArr))
                            .set("counts", std::move(counts))
                            .set("matched", std::move(matchedJ))
                            .set("filteredOut", double(simFilteredOut))
                            .set("unknownState", double(simUnknown))
                            .set("truncated", simTruncated)
                            .set("complete", !simTruncated && !clampedAny && simUnknown == 0)
                            .set("query", std::move(query))
                            .set("stats", std::move(stats)),
                        Json::object().set("method", "sim-ledger-nearby"), std::move(warnings));
    }

    std::string why;
    if (!realPoolsReady(&why)) return envelope("unsupported", "engine.pools", "pools", {}, {}, {}, why);

    WalkResult w;
    runWalk(o, w);

    struct Row { const PoolKind* k; const KindResult* r; };
    const Row rows[] = {{&kPeds, &w.peds}, {&kVehicles, &w.vehicles}, {&kObjects, &w.objects}};
    Json lists[3] = {Json::array(), Json::array(), Json::array()};
    Json counts = Json::object(), matchedJ = Json::object(), liveJ = Json::object();
    uint32_t unknownAll = 0;
    bool truncated = false, anyWalked = false, anyBad = false;
    uint32_t withheld = 0;
    for (size_t i = 0; i < 3; ++i) {
        const KindResult& r = *rows[i].r;
        for (const RawEnt& e : r.ents) lists[i].push(entJsonOf(*rows[i].k, e, o.haveCenter, w.localPlayer));
        counts.set(rows[i].k->listKey, double(r.ents.size()));
        matchedJ.set(rows[i].k->listKey, double(r.matched - r.filteredOut - (rows[i].r->unknownState)));
        liveJ.set(rows[i].k->listKey, r.hdr.ok ? Json(double(r.hdr.live)) : Json());
        unknownAll += r.unknownState;
        truncated = truncated || r.matched - r.filteredOut - r.unknownState > r.ents.size();
        anyWalked = anyWalked || r.walked;
        withheld += r.refsWithheld;
        if (r.wanted && !r.walked) {
            anyBad = true;
            warnings.push_back(std::string(rows[i].k->statKey) + " was not walked: " + r.hdr.bad);
        }
    }
    if (withheld) warnings.push_back(std::to_string(withheld) + " entities have no script reference: the reference pool is at its reserve (refStatus says which)");
    if (g_refFaulted) warnings.push_back("entity -> reference conversion is disabled after an engine fault this session (" + hex32(g_refFaultCode) + ")");

    Json value = Json::object()
                     .set("peds", std::move(lists[0]))
                     .set("vehicles", std::move(lists[1]))
                     .set("objects", std::move(lists[2]))
                     .set("counts", std::move(counts))
                     .set("matched", std::move(matchedJ))
                     .set("live", std::move(liveJ))
                     .set("truncated", truncated)
                     .set("complete", !truncated && !clampedAny && !anyBad && unknownAll == 0 && withheld == 0)
                     .set("query", std::move(query))
                     .set("stats", statsJson(w));
    if (truncated) warnings.push_back("more entities matched than limit: the nearest are returned (matched says how many)");
    if (unknownAll) warnings.push_back(std::to_string(unknownAll) + " entities were not evaluated against alive / mission (no script reference, or beyond the nearest 4 x limit + 64 evaluated)");
    warnings.push_back("isPlayer marks only the local player: remote players of a multiplayer mod are not in the engine's player slots and look like any other ped");
    if (!anyWalked) return envelope("unavailable", "engine.pools", "pools", std::move(value), {}, std::move(warnings), "no entity pool could be walked");
    return envelope(anyBad ? "partial" : "verified", "engine.pools", "pools", std::move(value),
                    Json::object().set("method", "pool-walk").set("build", double(b1794606036::kBuild)).set("refs", "lookup-then-create-under-reserve"),
                    std::move(warnings));
}

bool collectPoolEntities(bool wantPeds, bool wantVehs, bool wantObjs, Vec3 origin, float radius, size_t maxPerKind,
                         std::vector<Ent>& outRefs, Json& statsOut) {
    WalkOptions o;
    o.peds = wantPeds;
    o.vehicles = wantVehs;
    o.objects = wantObjs;
    o.haveCenter = true;
    o.center = origin;
    o.radius = radius;
    o.limit = std::max<size_t>(1, std::min<size_t>(2048, maxPerKind));
    o.createRefs = true;

    if (simAdapter()) {
        std::vector<SimEnt> peds, vehicles, objects;
        simCollect(o, peds, vehicles, objects);
        for (const std::vector<SimEnt>* list : {&peds, &vehicles, &objects})
            for (const SimEnt& s : *list) outRefs.push_back(s.ref);
        statsOut = Json::object()
                       .set("available", true)
                       .set("simulated", true)
                       .set("pedPool", simPoolStats(peds.size()))
                       .set("vehiclePool", simPoolStats(vehicles.size()))
                       .set("objectPool", simPoolStats(objects.size()));
        return true;
    }

    std::string why;
    if (!realPoolsReady(&why)) {
        statsOut = Json::object().set("available", false).set("reason", why);
        return false;
    }
    WalkResult w;
    runWalk(o, w);
    uint32_t withoutRef = 0;
    bool anyWalked = false, complete = true;
    for (const KindResult* r : {&w.peds, &w.vehicles, &w.objects}) {
        anyWalked = anyWalked || r->walked;
        complete = complete && (!r->wanted || r->walked) && r->matched <= r->ents.size();
        for (const RawEnt& e : r->ents) {
            if (e.refA || e.refB) outRefs.push_back(Ent{e.refA, e.refB});
            else ++withoutRef;
        }
    }
    statsOut = statsJson(w);
    statsOut.set("available", anyWalked).set("withoutRef", withoutRef).set("complete", complete && withoutRef == 0);
    if (!anyWalked) statsOut.set("reason", "no entity pool could be walked");
    return anyWalked;
}

// ---- ped.suspicion --------------------------------------------------------------------------
Json opPedSuspicion(const Json& req, std::string& err) {
    const bool hasPed = req.has("ped") || req.has("entity");
    const bool wantAll = !hasPed || req.boolean("all", false);
    const size_t limit = size_t(std::max(1.0, std::min(double(kMaxSuspicionEntries), req.num("limit", 64.0))));

    Ent ped{};
    if (hasPed && !parseReqEnt(req, "ped", ped, err)) return {};
    const std::string target = hasPed ? ledgerIdOf(ped) : std::string("suspicion");
    if (hasPed && !entityExists(ped)) return envelope("failed", "engine.suspicion", target, {}, {}, {}, "ped does not exist");

    Json value = Json::object();
    std::vector<std::string> warnings;

    bool levelOk = false;
    Json pedJson = Json::object();
    if (hasPed) {
        pedJson.set("ped", entStr(ped)).set("id", ledgerIdOf(ped));
        if (hasNative(kNatSuspicionLevelOfPed)) {
            const uint64_t a2[2] = {ped.a, ped.b};
            float level = 0;
            unsigned fault = 0;
            levelOk = callFloat(kNatSuspicionLevelOfPed, a2, 2, &level, &fault);
            if (levelOk) pedJson.set("level", finiteOrNull(level));
            else warnings.push_back("_GET_SUSPICION_LEVEL_OF_PED faulted (" + hex32(fault) + ")");
        } else {
            warnings.push_back("_GET_SUSPICION_LEVEL_OF_PED is absent in this build");
        }
    }

    bool any = false;
    const bool anyOk = anySuspiciousNative(any);
    value.set("anySuspicious", anyOk ? Json(any) : Json());

    if (simAdapter()) {
        if (hasPed) value.set("ped", pedJson.set("tracked", false));
        if (wantAll) value.set("tracked", Json::array()).set("trackedCount", 0).set("suspiciousCount", 0);
        value.set("tracker", Json::object().set("available", false).set("reason", "the simulator has no suspicion tracker"));
        warnings.push_back("simulator: suspicion is not modelled, every level reads 0");
        return envelope("verified", "engine.suspicion", target, std::move(value), Json::object().set("method", "sim-suspicion"), std::move(warnings));
    }

    std::string why;
    const bool trackerReady = realSuspicionReady(&why);
    SuspWalk w{};
    std::vector<SuspRaw> raw;
    if (trackerReady) {
        raw.resize(kMaxSuspicionEntries);
        sehSuspicionWalk(gameBaseAddr(), &w, raw.data(), kMaxSuspicionEntries);
        raw.resize(w.copied);
        if (w.fault) evidenceRecord("suspicion:tracker_walk", "faulted", "tracker walk faulted (" + hex32(w.fault) + ") at stage " + std::to_string(w.stage));
    }
    const bool walked = trackerReady && !w.fault && w.stage == kSuspWalked;

    Json tracker = Json::object();
    tracker.set("available", walked);
    if (walked) tracker.set("ptr", hex(w.tracker)).set("entryCount", w.count).set("read", w.copied);
    else if (!trackerReady) tracker.set("reason", why);
    else {
        tracker.set("reason", suspStageReason(w));
        if (w.fault) tracker.set("faultCode", hex32(w.fault));
    }

    if (walked) {
        std::string poolWhy;
        const bool poolsOk = realPoolsReady(&poolWhy);
        const PoolHdr pedPool = readPoolHdr(kPedPoolRva, kPeds.stride, true);
        const uint64_t base = gameBaseAddr();
        if (!pedPool.ok) warnings.push_back(std::string("tracked peds could not be resolved through the ped pool: ") + pedPool.bad);

        if (hasPed) {
            // The ped's own entry: its pool slot, then the entry whose handle names that slot and generation.
            const uint64_t pedPtr = sehResolvePed(base, ped.a, ped.b);
            uint32_t slot = 0;
            const SuspRaw* mine = nullptr;
            if (pedPtr && slotOfPed(pedPool, pedPtr, slot)) {
                for (const SuspRaw& s : raw) {
                    uint64_t at = 0;
                    if ((s.poolHandle & kSlotMask) == slot && resolvePoolHandle(pedPool, s.poolHandle, at) && at == pedPtr) {
                        mine = &s;
                        break;
                    }
                }
            }
            pedJson.set("tracked", mine != nullptr);
            if (mine) pedJson.set("entry", suspEntryJson(*mine, pedPool, poolsOk, base));
            else if (!pedPtr) pedJson.set("trackedReason", "the handle does not resolve to a ped");
        }

        if (wantAll) {
            std::stable_sort(raw.begin(), raw.end(), [](const SuspRaw& a, const SuspRaw& b) {
                const float la = std::isfinite(a.publishedLevel) ? a.publishedLevel : -1.0f;
                const float lb = std::isfinite(b.publishedLevel) ? b.publishedLevel : -1.0f;
                return la > lb;
            });
            Json list = Json::array();
            uint32_t suspicious = 0;
            for (const SuspRaw& s : raw) {
                if (std::isfinite(s.publishedLevel) && s.publishedLevel > 0.0f) ++suspicious;
                if (list.a.size() < limit) list.push(suspEntryJson(s, pedPool, poolsOk, base));
            }
            value.set("tracked", std::move(list)).set("trackedCount", double(raw.size())).set("suspiciousCount", suspicious);
            if (raw.size() > limit) value.set("truncated", true);
            if (w.count > w.copied) warnings.push_back("the tracker holds more entries than were read (" + std::to_string(w.count) + ")");
        }
    } else if (hasPed) {
        pedJson.set("tracked", Json());
    }
    if (hasPed) value.set("ped", std::move(pedJson));
    value.set("tracker", std::move(tracker));

    // What this answer rests on: the native for one ped, the tracker walk for the list.
    const bool primaryOk = hasPed && !wantAll ? levelOk : walked;
    const bool secondaryOk = hasPed ? (levelOk || walked) : anyOk;
    Json verification = Json::object().set("method", walked ? "suspicion-tracker-walk" : "natives-only").set("readOnly", true);
    if (primaryOk && (!hasPed || levelOk) && (walked || !wantAll)) {
        if (!walked) warnings.push_back(std::string("the tracker entry was not checked: ") + (trackerReady ? suspStageReason(w) : why.c_str()));
        return envelope("verified", "engine.suspicion", target, std::move(value), std::move(verification), std::move(warnings));
    }
    if (secondaryOk) {
        return envelope("partial", "engine.suspicion", target, std::move(value), std::move(verification), std::move(warnings),
                        walked ? "the ped's level could not be read from the native" : (trackerReady ? std::string(suspStageReason(w)) : why));
    }
    return envelope("unavailable", "engine.suspicion", target, std::move(value), {}, std::move(warnings),
                    trackerReady ? std::string(suspStageReason(w)) : why);
}

// ---- stealth.set ----------------------------------------------------------------------------
Json opStealthSet(const Json& req, std::string& err) {
    const bool reset = req.boolean("reset", false);
    const Json* lv = req.get("level");
    if (!reset && (!lv || !lv->isNum() || !std::isfinite(lv->n))) {
        err = "stealth.set: \"level\" (a whole number 0..30) is required, or reset: true";
        return {};
    }
    const double asked = reset ? 0.0 : std::floor(lv->n);
    const int level = int(std::max(0.0, std::min(double(kMaxStealthLevel), asked)));
    std::vector<std::string> warnings;
    if (double(level) != asked) warnings.push_back("level clamped to " + std::to_string(level) + " (allowed 0.." + std::to_string(kMaxStealthLevel) + "; 31 and above break the engine's divisor)");

    if (!hasNative(kNatSetFlowStealthLevel)) return envelope("unsupported", "engine.stealth", "stealth", {}, {}, {}, "_SET_FLOW_STEALTH_LEVEL is absent in this build");

    Json value = Json::object();
    value.set("requested", asked).set("level", level).set("perceptionDivisor", double(1u << level));
    const uint64_t a1[1] = {uint64_t(uint32_t(level))};

    if (simAdapter()) {
        unsigned fault = 0;
        if (!callVoid(kNatSetFlowStealthLevel, a1, 1, &fault)) return envelope("failed", "engine.stealth", "stealth", std::move(value), {}, {}, "_SET_FLOW_STEALTH_LEVEL faulted (" + hex32(fault) + ")");
        warnings.push_back("simulator: perception is not modelled, so there is nothing to read back");
        return envelope("dispatched", "engine.stealth", "stealth", std::move(value), Json::object().set("method", "sim-native"), std::move(warnings));
    }

    std::string why;
    if (!checkBuild1794606036(&why)) return envelope("unsupported", "engine.stealth", "stealth", {}, {}, {}, why);
    const bool handlerOk = checkGroup(g_stealthGroup, &kStealthSig, 1, &why);
    const uint64_t byteAt = gameBaseAddr() + kStealthByteRva;

    uint8_t before = 0;
    const bool hadBefore = handlerOk && readMem(byteAt, &before, 1);
    if (hadBefore) value.set("previous", int(before));

    unsigned fault = 0;
    if (!callVoid(kNatSetFlowStealthLevel, a1, 1, &fault)) return envelope("failed", "engine.stealth", "stealth", std::move(value), {}, {}, "_SET_FLOW_STEALTH_LEVEL faulted (" + hex32(fault) + ")");

    warnings.push_back("the native's name is a low-confidence guess; what it does is read from the image: one perception term is divided by 1 << level");
    if (level != 0) warnings.push_back("the level stays until it is set again: set it back to 0 (reset: true) when done");

    uint8_t after = 0;
    if (!handlerOk || !readMem(byteAt, &after, 1)) {
        warnings.push_back("the engine's stealth byte was not read back: " + (handlerOk ? std::string("it is not readable") : why));
        return envelope("dispatched", "engine.stealth", "stealth", std::move(value), Json::object().set("method", "_SET_FLOW_STEALTH_LEVEL"), std::move(warnings));
    }
    value.set("readback", int(after));
    if (int(after) != level) {
        return envelope("failed", "engine.stealth", "stealth", std::move(value), Json::object().set("method", "stealth-byte-readback"), std::move(warnings),
                        "the engine's stealth byte reads " + std::to_string(int(after)) + " after the call, not " + std::to_string(level));
    }
    return envelope("verified", "engine.stealth", "stealth", std::move(value),
                    Json::object().set("method", "stealth-byte-readback").set("rva", hex(kStealthByteRva)), std::move(warnings));
}

}  // namespace ks
