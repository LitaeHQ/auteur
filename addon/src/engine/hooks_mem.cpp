// Auteur - In-process VM Native Wiretap Hook, Direct Native Call (with lock-depth repair),
// and Guarded Memory/Pattern Workbench (GTA VI build 1794606036).
#include "engine/hooks_mem.h"
#include "engine/builds/b1794606036.h"

#include <tlhelp32.h>
#include <intrin.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <map>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace ks {
namespace {

// Where they are is in the description of the build (engine/builds). The bytes below are the ones the stubs run a copy of,
// so on any build they have to be exactly these.
constexpr uint64_t kRvaTextStart     = 0x00001000ull;
struct TextEnd { operator uint64_t() const { return codeEnd(); } };
constexpr TextEnd kRvaTextEnd{};
constexpr AdrOf kRvaNativeLock    = adr::native_lock;
constexpr AdrOf kRvaLockRelease   = adr::lock_release;
constexpr AdrOf kRvaVmCallWindow  = adr::vm_native_call;
struct AfterWindow { operator uint64_t() const { return whereIs(Addr::vm_native_call) + 14; } };
constexpr AfterWindow kRvaVmCallResume{};

constexpr uint8_t kSigVmCallWindow[14] = {
    0x48, 0x8D, 0x8C, 0x24, 0xA8, 0x00, 0x00, 0x00,
    0xC5, 0xF8, 0x77, 0x41, 0xFF, 0xD7
};
constexpr uint8_t kSigLockRelease[16] = {
    0x48, 0x8B, 0x01, 0xFF, 0x49, 0x10, 0x75, 0x2A,
    0x49, 0xB8, 0x00, 0x00, 0x00, 0x00, 0xFF, 0xFF
};

struct NativeContext {
    uint64_t* args;
    uint64_t* ret;
    int32_t argc;
    int32_t retc;
};
using NativeHandler = void (*)(NativeContext*);

// ---- Static .pdata native handler table ------------------------------------------------------
constexpr uint32_t kHashTableSize = 16384;
constexpr uint32_t kHashTableMask = kHashTableSize - 1;
constexpr uint32_t kMaxNativeSlots = 8192;

constexpr uint32_t kFlagLog          = 1u << 0;
constexpr uint32_t kFlagInspectObj   = 1u << 1;
constexpr uint32_t kFlagOverrideRet  = 1u << 2;
constexpr uint32_t kFlagBlockCall    = 1u << 3;

struct RvaBucket {
    uint32_t rva = 0;        // 0 = empty
    uint32_t slotIdx = 0;
    uint64_t nativeId = 0;
};

struct NativeSlotMeta {
    uint64_t nativeId = 0;
    uint32_t rva = 0;
};

RvaBucket g_rvaTable[kHashTableSize];
NativeSlotMeta g_slots[kMaxNativeSlots];
std::atomic<uint32_t> g_watchFlags[kMaxNativeSlots];
std::atomic<uint64_t> g_overrideVal[kMaxNativeSlots];
std::atomic<uint64_t> g_hitCount[kMaxNativeSlots];
uint32_t g_slotCount = 0;
std::unordered_map<uint64_t, uint32_t> g_idToSlot;
std::unordered_map<uint32_t, uint32_t> g_rvaToSlot;

bool g_scanned = false;
bool g_scanOk = false;
std::string g_scanWhy;

uint64_t g_cachedBase = 0;
std::atomic<int> g_tlsSlot{-1};
std::atomic<bool> g_watchAll{false};
// Methods watch: log every engine method call that goes through the VM's method invoker (RVA 0x03DE2250) into the
// method ring below. Off by default; the invoker detour is installed on the first watch and removed on unwatch.
std::atomic<bool> g_watchMethods{false};
std::atomic<bool> g_watchAllInspect{false};
std::atomic<bool> g_vmHookInstalled{false};
std::atomic<bool> g_sessionPoisoned{false};
constexpr uint64_t kStubMagic = 0x4155544555523031ull;  // "AUTEUR01"
std::atomic<uint64_t> g_totalObserved{0};
std::atomic<uint64_t> g_totalDropped{0};
std::atomic<int> g_inCallback{0};
uint8_t* g_stubPage = nullptr;
bool g_patchApplied = false;

// ---- Lock-free event ring (8,192 events, zero deduplication) --------------------------------
constexpr uint64_t kRingCap = 8192;
constexpr uint64_t kRingMask = kRingCap - 1;

struct HookEvent {
    std::atomic<uint64_t> readySeq{0};  // 0 = writing, seq+1 = valid
    uint64_t seq = 0;
    double tMs = 0;
    uint64_t nativeId = 0;
    uint32_t handlerRva = 0;
    uint32_t threadId = 0;
    uint32_t scriptHash = 0;
    uint32_t argc = 0;
    uint32_t retc = 0;
    uint32_t flags = 0;
    uint64_t args[16] = {};
    uint64_t ret[4] = {};
    uint8_t objArgIdx = 0xFF;
    uint64_t objPtr = 0;
    uint64_t objTypeHash = 0;
    uint32_t objNameJoaat = 0;
    uint16_t objSize = 0;
    uint16_t objDumpLen = 0;
    uint8_t objDump[128] = {};
};

HookEvent g_ring[kRingCap];
std::atomic<uint64_t> g_ringSeq{0};
double g_hookStartMs = 0;

// Simulator watch state (mirrors live watch tables cleanly under --sim)
struct SimWatch {
    bool active = false;
    bool watchAll = false;
    bool inspectObjects = false;
    std::map<uint64_t, uint32_t> flags;
    std::map<uint64_t, uint64_t> overrides;
};
SimWatch g_simWatch;

// What one hook.watch armed, until when, and which part of the ring is its own. A watch whose time is up is disarmed on
// the next frame: one that a script forgot would otherwise go on recording, at a cost to every native call, for as long
// as the game runs. The last 16 that ended stay here, so their events can still be read by name.
struct Watch {
    std::string name;
    double startMs = 0, endMs = 0;       // nowMs() clock; endMs 0: until it is stopped
    bool running = true, all = false, methods = false;
    struct Native { uint64_t id = 0; uint32_t slot = 0; bool on = true; };
    std::vector<Native> natives;         // off once hook.unwatch named it: its events up to then stay readable
    uint64_t firstSeq = 0, lastSeq = 0;  // the ring's sequence when it began and when it ended
    int conn = -1;                       // whose it is: only that client ends it, and it ends when that client leaves
    uint64_t gen = 0;
    bool of(int c, uint64_t g) const { return conn == c && gen == g; }
};
std::vector<Watch> g_watches;
// Where each client's own reading begins after its hook.clear: the rings are shared, so nothing is taken from the others.
struct Cleared { uint64_t natives = 0, methods = 0; };
std::map<std::pair<int, uint64_t>, Cleared> g_cleared;
uint32_t g_watchNo = 0;

// ---- Helpers --------------------------------------------------------------------------------
inline uint32_t hashRva(uint32_t rva) {
    uint32_t x = rva;
    x ^= x >> 16;
    x *= 0x7FEB352Du;
    x ^= x >> 15;
    x *= 0x846CA68Bu;
    x ^= x >> 16;
    return x & kHashTableMask;
}

inline const RvaBucket* lookupRvaLockFree(uint32_t rva) {
    if (!rva) return nullptr;
    uint32_t idx = hashRva(rva);
    for (uint32_t probe = 0; probe < 64; ++probe) {
        const RvaBucket& b = g_rvaTable[(idx + probe) & kHashTableMask];
        if (b.rva == 0) return nullptr;
        if (b.rva == rva) return &b;
    }
    return nullptr;
}

bool parseU64Field(const Json& v, uint64_t& out) {
    if (v.isNum()) {
        if (v.n < 0) out = static_cast<uint64_t>(static_cast<int64_t>(v.n));
        else out = static_cast<uint64_t>(v.n);
        return true;
    }
    if (v.isStr()) return parseCell(v.s, out);
    return false;
}

std::string bytesToHex(const uint8_t* p, size_t n) {
    static constexpr char kHex[] = "0123456789ABCDEF";
    std::string out;
    out.reserve(n * 2);
    for (size_t i = 0; i < n; ++i) {
        out.push_back(kHex[p[i] >> 4]);
        out.push_back(kHex[p[i] & 0xF]);
    }
    return out;
}

bool hexToBytes(const std::string& s, std::vector<uint8_t>& out) {
    out.clear();
    std::string clean;
    for (char c : s) {
        if (c == ' ' || c == '\t' || c == '\r' || c == '\n') continue;
        clean.push_back(c);
    }
    if (clean.size() >= 2 && clean[0] == '0' && (clean[1] == 'x' || clean[1] == 'X'))
        clean = clean.substr(2);
    if (clean.empty() || (clean.size() & 1)) return false;
    auto nib = [](char c) -> int {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    };
    for (size_t i = 0; i < clean.size(); i += 2) {
        const int hi = nib(clean[i]), lo = nib(clean[i + 1]);
        if (hi < 0 || lo < 0) return false;
        out.push_back(uint8_t((hi << 4) | lo));
    }
    return true;
}

// Discover game TLS slot on the current thread (same validated check as scripts_anim_scene.cpp).
uint8_t* findGameTlsBlock(int* slotOut = nullptr) {
    if (simAdapter()) return nullptr;
    const uint64_t base = gameBaseAddr();
    const uint64_t imgEnd = base + b1794606036::kImageSize;
    auto checkSlot = [&](int slot) -> uint8_t* {
        uint64_t blk = 0;
        __try {
            blk = *reinterpret_cast<const uint64_t*>(__readgsqword(0x58) + uint64_t(slot) * 8);
        } __except (EXCEPTION_EXECUTE_HANDLER) { return nullptr; }
        if (!blk || !readable(blk + 0x1478, 8)) return nullptr;
        uint64_t ctx = 0, vt = 0, f4 = 0;
        if (!readMem(blk + 0x1478, &ctx, 8) || !ctx || !readMem(ctx, &vt, 8) || vt < base || vt >= imgEnd ||
            !readMem(vt + 0x20, &f4, 8) || f4 < base || f4 >= imgEnd)
            return nullptr;
        return reinterpret_cast<uint8_t*>(blk);
    };

    const int cached = g_tlsSlot.load(std::memory_order_relaxed);
    if (cached >= 0 && cached < 64) {
        if (uint8_t* b = checkSlot(cached)) {
            if (slotOut) *slotOut = cached;
            return b;
        }
    }
    for (int s = 0; s < 64; ++s) {
        if (uint8_t* b = checkSlot(s)) {
            g_tlsSlot.store(s, std::memory_order_release);
            if (slotOut) *slotOut = s;
            return b;
        }
    }
    return nullptr;
}

// Static .pdata scan matching ViceHook's proven native handler signature (NEVER calls handlers).
bool ensureNativeScan(std::string* why = nullptr) {
    if (g_scanned) {
        if (!g_scanOk && why) *why = g_scanWhy;
        return g_scanOk;
    }
    g_scanned = true;
    if (simAdapter()) {
        g_scanOk = true;
        return true;
    }
    if (!checkBuild1794606036(&g_scanWhy)) {
        if (why) *why = g_scanWhy;
        return false;
    }
    const uint64_t base = gameBaseAddr();
    g_cachedBase = base;

    uint32_t peOff = 0;
    if (!readMem(base + 0x3C, &peOff, 4) || peOff < 0x40 || peOff > 0x1000) {
        g_scanWhy = "invalid PE header offset";
        if (why) *why = g_scanWhy;
        return false;
    }
    // OptionalHeader DataDirectory[IMAGE_DIRECTORY_ENTRY_EXCEPTION (3)]
    // PE32+: Signature(4) + FileHeader(20) + OptionalHeader(0x70) + 3*8 = peOff + 0xA0
    uint32_t pdataRva = 0, pdataSize = 0;
    if (!readMem(base + peOff + 0xA0, &pdataRva, 4) || !readMem(base + peOff + 0xA4, &pdataSize, 4) ||
        !pdataRva || pdataSize < 12) {
        g_scanWhy = ".pdata exception directory missing";
        if (why) *why = g_scanWhy;
        return false;
    }

    struct RuntimeFn { uint32_t begin; uint32_t end; uint32_t unwind; };
    const size_t fnCount = std::min<size_t>(pdataSize / sizeof(RuntimeFn), 500000);
    std::vector<RuntimeFn> fns(fnCount);
    if (!readMem(base + pdataRva, fns.data(), fnCount * sizeof(RuntimeFn))) {
        g_scanWhy = "failed to read .pdata table";
        if (why) *why = g_scanWhy;
        return false;
    }

    std::unordered_map<uint64_t, uint32_t> idCount;
    std::vector<std::pair<uint64_t, uint32_t>> found;
    found.reserve(7200);

    for (const auto& fn : fns) {
        if (fn.begin < kRvaTextStart || fn.end > kRvaTextEnd || fn.end <= fn.begin) continue;
        const uint32_t len = std::min<uint32_t>(fn.end - fn.begin, 0x60u);
        if (len < 16) continue;
        const uint8_t* p = reinterpret_cast<const uint8_t*>(base + fn.begin);

        // Find `83 79 10 00` (cmp dword ptr [rcx+10h], 0) within first 0x50 bytes
        uint32_t cmpPos = 0xFFFFFFFFu;
        const uint32_t searchEnd = std::min<uint32_t>(len, 0x50u);
        for (uint32_t i = 0; i + 6 <= searchEnd; ++i) {
            if (p[i] == 0x83 && p[i + 1] == 0x79 && p[i + 2] == 0x10 && p[i + 3] == 0x00) {
                cmpPos = i;
                break;
            }
        }
        if (cmpPos == 0xFFFFFFFFu) continue;

        // Follow short `78 rel8` or near `0F 88 rel32` (js cold) within 16 bytes after cmp
        uint64_t coldRva = 0;
        const uint32_t jsLimit = std::min<uint32_t>(len, cmpPos + 20u);
        for (uint32_t i = cmpPos + 4; i + 2 <= jsLimit; ++i) {
            if (p[i] == 0x78) {
                const int8_t rel = static_cast<int8_t>(p[i + 1]);
                coldRva = uint64_t(int64_t(fn.begin + i + 2) + rel);
                break;
            }
            if (i + 6 <= jsLimit && p[i] == 0x0F && p[i + 1] == 0x88) {
                int32_t rel = 0;
                std::memcpy(&rel, p + i + 2, 4);
                coldRva = uint64_t(int64_t(fn.begin + i + 6) + rel);
                break;
            }
        }
        if (coldRva < fn.begin || coldRva + 14 > fn.end) continue;

        // Extract `mov r64, imm64` (`48|49 B8..BF <imm64>`) within 14 bytes of cold target
        const uint8_t* c = reinterpret_cast<const uint8_t*>(base + coldRva);
        const uint32_t coldAvail = std::min<uint32_t>(uint32_t(fn.end - coldRva), 24u);
        uint64_t natId = 0;
        bool gotId = false;
        for (uint32_t i = 0; i + 10 <= coldAvail && i < 14; ++i) {
            if ((c[i] == 0x48 || c[i] == 0x49) && (c[i + 1] >= 0xB8 && c[i + 1] <= 0xBF)) {
                std::memcpy(&natId, c + i + 2, 8);
                if (natId != 0) { gotId = true; break; }
            }
        }
        if (!gotId) continue;
        idCount[natId]++;
        found.push_back({natId, fn.begin});
    }

    std::memset(g_rvaTable, 0, sizeof(g_rvaTable));
    g_slotCount = 0;
    g_idToSlot.clear();
    g_rvaToSlot.clear();

    for (const auto& kv : found) {
        if (idCount[kv.first] != 1) continue;  // drop duplicates just like ViceHook
        if (g_slotCount >= kMaxNativeSlots) break;
        const uint32_t slot = g_slotCount++;
        g_slots[slot] = NativeSlotMeta{kv.first, kv.second};
        g_watchFlags[slot].store(0, std::memory_order_relaxed);
        g_overrideVal[slot].store(0, std::memory_order_relaxed);
        g_hitCount[slot].store(0, std::memory_order_relaxed);
        g_idToSlot[kv.first] = slot;
        g_rvaToSlot[kv.second] = slot;

        uint32_t idx = hashRva(kv.second);
        for (uint32_t probe = 0; probe < kHashTableSize; ++probe) {
            RvaBucket& b = g_rvaTable[(idx + probe) & kHashTableMask];
            if (b.rva == 0) {
                b.rva = kv.second;
                b.slotIdx = slot;
                b.nativeId = kv.first;
                break;
            }
        }
    }

    if (g_slotCount < 1000) {
        g_scanWhy = "native handler scan found only " + std::to_string(g_slotCount) + " handlers (expected ~6820)";
        if (why) *why = g_scanWhy;
        return false;
    }
    findGameTlsBlock();
    g_scanOk = true;
    return true;
}

// ---- VM Wiretap Hook Callbacks (HOT PATH: lock-free, allocation-free) -----------------------
struct PendingVmCall {
    bool active = false;
    uint32_t slotIdx = 0;
    uint32_t flags = 0;
    uint64_t nativeId = 0;
    uint32_t handlerRva = 0;
    uint32_t threadId = 0;
    uint32_t scriptHash = 0;
    uint32_t argc = 0;
    uint32_t retc = 0;
    uint64_t args[16] = {};
    uint8_t objArgIdx = 0xFF;
    uint64_t objPtr = 0;
    uint64_t objTypeHash = 0;
    uint32_t objNameJoaat = 0;
    uint16_t objSize = 0;
    uint16_t objDumpLen = 0;
    uint8_t objDump[128] = {};
};
thread_local PendingVmCall tl_pending;

void noopNativeHandler(NativeContext* /*ctx*/) {}

// Best-effort fast caller identity from cached TLS slot (no VirtualQuery on hot path).
inline void readCallerFast(uint32_t& threadIdOut, uint32_t& scriptHashOut) {
    threadIdOut = 0;
    scriptHashOut = 0;
    const int slot = g_tlsSlot.load(std::memory_order_relaxed);
    if (slot < 0 || slot >= 64) return;
    __try {
        const uint64_t blk = *reinterpret_cast<const uint64_t*>(__readgsqword(0x58) + uint64_t(slot) * 8);
        if (blk < 0x10000ull || blk > 0x7FFFFFFEFFFFull) return;
        const uint64_t vmThread = *reinterpret_cast<const uint64_t*>(blk + 0x1478);
        if (vmThread < 0x10000ull || vmThread > 0x7FFFFFFEFFFFull) return;
        const uint64_t inst = *reinterpret_cast<const uint64_t*>(vmThread + 0x08);
        if (inst < 0x10000ull || inst > 0x7FFFFFFEFFFFull) return;
        scriptHashOut = *reinterpret_cast<const uint32_t*>(inst + 0x2B8);
        threadIdOut = *reinterpret_cast<const uint32_t*>(inst + 0x348);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        threadIdOut = 0;
        scriptHashOut = 0;
    }
}

inline void tryInspectManagedArg(const NativeContext* ctx, PendingVmCall& p) {
    p.objArgIdx = 0xFF;
    p.objPtr = 0;
    p.objDumpLen = 0;
    if (!ctx || !ctx->args || ctx->argc <= 0) return;
    const uint32_t n = std::min<uint32_t>(uint32_t(ctx->argc), 16u);
    __try {
        for (uint32_t i = 0; i < n; ++i) {
            const uint64_t v = ctx->args[i];
            // Managed heap pointers are 8-byte aligned user-space addresses outside small ints/hashes.
            if (v < 0x100000000ull || v > 0x7FFFFFFEFFFFull || (v & 7ull) != 0) continue;
            const uint64_t rec = *reinterpret_cast<const uint64_t*>(v);
            if (rec < 0x100000000ull || rec > 0x7FFFFFFEFFFFull || (rec & 7ull) != 0) continue;
            const uint64_t idHash = *reinterpret_cast<const uint64_t*>(rec + 0x10);
            const uint32_t nameJ = *reinterpret_cast<const uint32_t*>(rec + 0x18);
            const uint16_t instSz = *reinterpret_cast<const uint16_t*>(rec + 0x70);
            if (!idHash || instSz > 4096) continue;
            p.objArgIdx = uint8_t(i);
            p.objPtr = v;
            p.objTypeHash = idHash;
            p.objNameJoaat = nameJ;
            p.objSize = instSz;
            const uint16_t dumpN = static_cast<uint16_t>(std::min<uint32_t>(uint32_t(instSz) + 8u, 128u));
            std::memcpy(p.objDump, reinterpret_cast<const void*>(v), dumpN);
            p.objDumpLen = dumpN;
            return;
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        p.objArgIdx = 0xFF;
        p.objDumpLen = 0;
    }
}

NativeHandler vmPreHook(NativeContext* ctx, NativeHandler handler) {
    g_inCallback.fetch_add(1, std::memory_order_acq_rel);
    NativeHandler ret = handler;
    tl_pending.active = false;
    if (ctx && handler && ctx->argc >= 0) {
        const uint64_t addr = reinterpret_cast<uint64_t>(handler);
        if (addr > g_cachedBase && addr < g_cachedBase + b1794606036::kImageSize) {
            const uint32_t rva = static_cast<uint32_t>(addr - g_cachedBase);
            const RvaBucket* b = lookupRvaLockFree(rva);
            const bool all = g_watchAll.load(std::memory_order_relaxed);
            uint32_t flags = b ? g_watchFlags[b->slotIdx].load(std::memory_order_relaxed) : 0;
            if (all || flags != 0) {
                if (b) g_hitCount[b->slotIdx].fetch_add(1, std::memory_order_relaxed);
                if (all) {
                    flags |= kFlagLog;
                    if (g_watchAllInspect.load(std::memory_order_relaxed)) flags |= kFlagInspectObj;
                }

                tl_pending.active = true;
                tl_pending.slotIdx = b ? b->slotIdx : 0xFFFFFFFFu;
                tl_pending.flags = flags;
                tl_pending.nativeId = b ? b->nativeId : 0;
                tl_pending.handlerRva = rva;
                tl_pending.argc = uint32_t(std::max<int32_t>(0, ctx->argc));
                tl_pending.retc = uint32_t(std::max<int32_t>(0, ctx->retc));

                if (flags & kFlagLog) {
                    readCallerFast(tl_pending.threadId, tl_pending.scriptHash);
                    const uint32_t nCopy = std::min<uint32_t>(tl_pending.argc, 16u);
                    if (nCopy && ctx->args) {
                        __try {
                            std::memcpy(tl_pending.args, ctx->args, nCopy * sizeof(uint64_t));
                        } __except (EXCEPTION_EXECUTE_HANDLER) {}
                    }
                    if (flags & kFlagInspectObj) tryInspectManagedArg(ctx, tl_pending);
                    else { tl_pending.objArgIdx = 0xFF; tl_pending.objDumpLen = 0; }
                }

                if (flags & kFlagBlockCall) ret = &noopNativeHandler;
            }
        }
    }
    g_inCallback.fetch_sub(1, std::memory_order_release);
    return ret;
}

void vmPostHook(NativeContext* ctx, NativeHandler /*handler*/) {
    g_inCallback.fetch_add(1, std::memory_order_acq_rel);
    if (tl_pending.active) {
        const uint32_t flags = tl_pending.flags;
        const uint32_t slotIdx = tl_pending.slotIdx;

        if ((flags & (kFlagOverrideRet | kFlagBlockCall)) && slotIdx < g_slotCount && ctx && ctx->ret && ctx->retc > 0) {
            if (flags & kFlagOverrideRet) {
                __try {
                    ctx->ret[0] = g_overrideVal[slotIdx].load(std::memory_order_relaxed);
                } __except (EXCEPTION_EXECUTE_HANDLER) {}
            }
        }

        if (flags & kFlagLog) {
            const uint64_t seq = g_ringSeq.fetch_add(1, std::memory_order_acq_rel);
            HookEvent& ev = g_ring[seq & kRingMask];
            ev.readySeq.store(0, std::memory_order_release);
            ev.seq = seq + 1;
            ev.tMs = nowMs() - g_hookStartMs;
            ev.nativeId = tl_pending.nativeId;
            ev.handlerRva = tl_pending.handlerRva;
            ev.threadId = tl_pending.threadId;
            ev.scriptHash = tl_pending.scriptHash;
            ev.argc = tl_pending.argc;
            ev.retc = tl_pending.retc;
            ev.flags = flags;
            const uint32_t na = std::min<uint32_t>(tl_pending.argc, 16u);
            if (na) std::memcpy(ev.args, tl_pending.args, na * sizeof(uint64_t));
            const uint32_t nr = std::min<uint32_t>(tl_pending.retc, 4u);
            if (nr && ctx && ctx->ret) {
                __try {
                    std::memcpy(ev.ret, ctx->ret, nr * sizeof(uint64_t));
                } __except (EXCEPTION_EXECUTE_HANDLER) {
                    std::memset(ev.ret, 0, nr * sizeof(uint64_t));
                }
            }
            ev.objArgIdx = tl_pending.objArgIdx;
            ev.objPtr = tl_pending.objPtr;
            ev.objTypeHash = tl_pending.objTypeHash;
            ev.objNameJoaat = tl_pending.objNameJoaat;
            ev.objSize = tl_pending.objSize;
            ev.objDumpLen = tl_pending.objDumpLen;
            if (tl_pending.objDumpLen) std::memcpy(ev.objDump, tl_pending.objDump, tl_pending.objDumpLen);
            ev.readySeq.store(seq + 1, std::memory_order_release);
            g_totalObserved.fetch_add(1, std::memory_order_relaxed);
        }

        tl_pending.active = false;
    }
    g_inCallback.fetch_sub(1, std::memory_order_release);
}

inline std::string hexRvaStr(uint64_t addr) {
    char b[24];
    std::snprintf(b, sizeof b, "%llX", (unsigned long long)(addr - gameBaseAddr()));
    return b;
}

// ---- Safe N-byte code patch install / remove (with thread freeze & RIP check) ---------------
bool patchBytesSafely(uint64_t targetAddr, const uint8_t* expected, const uint8_t* replacement, size_t n,
                      std::string& err) {
    const DWORD pid = GetCurrentProcessId();
    const DWORD selfTid = GetCurrentThreadId();

    for (int attempt = 0; attempt < 10; ++attempt) {
        std::vector<HANDLE> suspended;
        HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if (snap == INVALID_HANDLE_VALUE) { err = "CreateToolhelp32Snapshot failed"; return false; }

        THREADENTRY32 te{};
        te.dwSize = sizeof(te);
        bool ripCollision = false;
        if (Thread32First(snap, &te)) {
            do {
                if (te.th32OwnerProcessID != pid || te.th32ThreadID == selfTid) continue;
                HANDLE th = OpenThread(THREAD_SUSPEND_RESUME | THREAD_GET_CONTEXT, FALSE, te.th32ThreadID);
                if (!th) continue;
                if (SuspendThread(th) != DWORD(-1)) {
                    suspended.push_back(th);
                    CONTEXT ctx{};
                    ctx.ContextFlags = CONTEXT_CONTROL;
                    if (GetThreadContext(th, &ctx)) {
                        if (ctx.Rip >= targetAddr && ctx.Rip < targetAddr + n) ripCollision = true;
                    }
                } else {
                    CloseHandle(th);
                }
            } while (Thread32Next(snap, &te));
        }
        CloseHandle(snap);

        auto resumeAll = [&]() {
            for (HANDLE th : suspended) {
                ResumeThread(th);
                CloseHandle(th);
            }
            suspended.clear();
        };

        if (ripCollision) {
            resumeAll();
            Sleep(2);
            continue;
        }

        if (std::memcmp(reinterpret_cast<const void*>(targetAddr), expected, n) != 0) {
            resumeAll();
            err = "code bytes at RVA 0x" + hexRvaStr(targetAddr) + " did not match the expected " + std::to_string(n) + "-byte signature";
            return false;
        }

        DWORD oldProt = 0;
        if (!VirtualProtect(reinterpret_cast<void*>(targetAddr), n, PAGE_EXECUTE_READWRITE, &oldProt)) {
            resumeAll();
            err = "VirtualProtect failed at RVA 0x" + hexRvaStr(targetAddr);
            return false;
        }
        std::memcpy(reinterpret_cast<void*>(targetAddr), replacement, n);
        FlushInstructionCache(GetCurrentProcess(), reinterpret_cast<const void*>(targetAddr), n);
        DWORD ig = 0;
        VirtualProtect(reinterpret_cast<void*>(targetAddr), n, oldProt, &ig);
        resumeAll();
        return true;
    }
    err = "could not freeze threads cleanly outside the patched bytes after 10 attempts";
    return false;
}

bool detectExistingStub(uint64_t base, uint8_t** stubOut) {
    uint8_t cur[14] = {};
    if (!readMem(base + kRvaVmCallWindow, cur, 14)) return false;
    if (cur[0] != 0xFF || cur[1] != 0x25 || cur[2] != 0 || cur[3] != 0 || cur[4] != 0 || cur[5] != 0)
        return false;
    uint64_t addr = 0;
    std::memcpy(&addr, cur + 6, 8);
    uint64_t magic = 0;
    if (!readMem(addr + 0x70, &magic, 8) || magic != kStubMagic) return false;
    if (stubOut) *stubOut = reinterpret_cast<uint8_t*>(addr);
    return true;
}

bool ensureVmHookInstalled(std::string& err) {
    if (simAdapter()) { g_vmHookInstalled.store(true); return true; }
    if (g_vmHookInstalled.load(std::memory_order_acquire)) return true;
    if (!ensureNativeScan(&err)) return false;

    const uint64_t base = gameBaseAddr();
    // Re-attach seamlessly to an existing Auteur permanent stub page after hot-reload (no SuspendThread needed!).
    uint8_t* existing = nullptr;
    if (detectExistingStub(base, &existing)) {
        g_stubPage = existing;
        const uint64_t pPre = reinterpret_cast<uint64_t>(&vmPreHook);
        const uint64_t pPost = reinterpret_cast<uint64_t>(&vmPostHook);
        InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_stubPage + 0x40), static_cast<LONG64>(pPre));
        InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_stubPage + 0x48), static_cast<LONG64>(pPost));
        g_hookStartMs = nowMs();
        g_patchApplied = true;
        g_vmHookInstalled.store(true, std::memory_order_release);
        return true;
    }

    if (!checkSig(kRvaVmCallWindow, kSigVmCallWindow, sizeof(kSigVmCallWindow))) {
        err = "VM native call window at " + hex(kRvaVmCallWindow) + " failed 14-byte signature verification";
        return false;
    }

    if (!g_stubPage) {
        g_stubPage = static_cast<uint8_t*>(VirtualAlloc(nullptr, 4096, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE));
        if (!g_stubPage) { err = "VirtualAlloc failed for VM hook stub"; return false; }
        std::memset(g_stubPage, 0xCC, 4096);

        // Verified x64 trampoline:
        // 0x00: lea rcx, [rsp+0A8h]     (8 bytes)
        // 0x08: vzeroupper              (3 bytes)
        // 0x0B: mov rdx, r15            (3 bytes)
        // 0x0E: call qword [rip+0x2C]   (6 bytes -> 0x40: pPre)
        // 0x14: lea rcx, [rsp+0A8h]     (8 bytes)
        // 0x1C: call rax                (2 bytes)
        // 0x1E: lea rcx, [rsp+0A8h]     (8 bytes)
        // 0x26: mov rdx, r15            (3 bytes)
        // 0x29: call qword [rip+0x19]   (6 bytes -> 0x48: pPost)
        // 0x2F: jmp  qword [rip+0x1B]   (6 bytes -> 0x50: base + 0x03DE7511)
        // 0x60: mov rax, rdx; ret       (4 bytes -> permanent pass-through pre-hook for safe DLL unload!)
        // 0x68: ret                     (1 byte  -> permanent pass-through post-hook for safe DLL unload!)
        // 0x70: kStubMagic              (8 bytes -> "AUTEUR01" for hot-reload re-attachment)
        const uint8_t code[] = {
            0x48, 0x8D, 0x8C, 0x24, 0xA8, 0x00, 0x00, 0x00,
            0xC5, 0xF8, 0x77,
            0x4C, 0x89, 0xFA,
            0xFF, 0x15, 0x2C, 0x00, 0x00, 0x00,
            0x48, 0x8D, 0x8C, 0x24, 0xA8, 0x00, 0x00, 0x00,
            0xFF, 0xD0,
            0x48, 0x8D, 0x8C, 0x24, 0xA8, 0x00, 0x00, 0x00,
            0x4C, 0x89, 0xFA,
            0xFF, 0x15, 0x19, 0x00, 0x00, 0x00,
            0xFF, 0x25, 0x1B, 0x00, 0x00, 0x00
        };
        const uint8_t passthroughPre[] = { 0x48, 0x89, 0xD0, 0xC3 };  // mov rax, rdx; ret
        const uint8_t passthroughPost[] = { 0xC3 };                    // ret
        std::memcpy(g_stubPage, code, sizeof(code));
        std::memcpy(g_stubPage + 0x60, passthroughPre, sizeof(passthroughPre));
        std::memcpy(g_stubPage + 0x68, passthroughPost, sizeof(passthroughPost));
        const uint64_t magic = kStubMagic;
        std::memcpy(g_stubPage + 0x70, &magic, 8);

        const uint64_t pPre  = reinterpret_cast<uint64_t>(&vmPreHook);
        const uint64_t pPost = reinterpret_cast<uint64_t>(&vmPostHook);
        const uint64_t pBack = base + kRvaVmCallResume;
        std::memcpy(g_stubPage + 0x40, &pPre, 8);
        std::memcpy(g_stubPage + 0x48, &pPost, 8);
        std::memcpy(g_stubPage + 0x50, &pBack, 8);
        FlushInstructionCache(GetCurrentProcess(), g_stubPage, 128);
    }

    uint8_t jmp14[14] = {0xFF, 0x25, 0x00, 0x00, 0x00, 0x00};
    const uint64_t stubAddr = reinterpret_cast<uint64_t>(g_stubPage);
    std::memcpy(jmp14 + 6, &stubAddr, 8);

    if (!patchBytesSafely(base + kRvaVmCallWindow, kSigVmCallWindow, jmp14, sizeof(jmp14), err)) return false;
    g_hookStartMs = nowMs();
    g_patchApplied = true;
    g_vmHookInstalled.store(true, std::memory_order_release);
    return true;
}

// ---- Engine method invoker detour (RVA 0x03DE2250) and its own event ring --------------------
// uint32_t invoke(void* vmCtx, uint32_t token, uint64_t* args, uint64_t* ret, int32_t argcOverride) runs every engine
// type method the VM calls. Bit 30 of the token picks how it is resolved: set, the descriptor is
// (*(base+0x098C4848))[token & 0x3FFFFFFF] (+0x00 name hash, +0x14 result cells, +0x15 argument cells, +0x20
// handler); clear, a 0x20-byte record at [(base+0x0ABC3CB0) + ((token>>16)&0x3FFF)*0x88 + 0x28] + (token&0xFFFF)*0x20
// (same +0x14/+0x15 cells, no name). The first 17 bytes (push r14/rsi/rdi/rbp/rbx; sub rsp,40h; mov ebp,[rsp+90h])
// hold no rip-relative operand, so they run verbatim from a trampoline. The detour jumps to a permanent stub page
// that calls methodPreHook with the five arguments and then jumps to the trampoline: no frame of ours is on the
// stack while the method runs, so unloading the addon never leaves a return address into freed code.
constexpr AdrOf kRvaMethodInvoker   = adr::method_invoker;
struct AfterHead { operator uint64_t() const { return whereIs(Addr::method_invoker) + 17; } };
constexpr AfterHead kRvaMethodResume{};
constexpr AdrOf kRvaMethodDescTable = adr::method_table;
constexpr AdrOf kRvaMethodRecTable  = adr::method_records;
constexpr AdrOf kRvaInvokerResolve  = adr::method_invoker_resolve;
constexpr AdrOf kRvaInvokerDispatch = adr::method_invoker_dispatch;
constexpr uint8_t kSigMethodInvoker[17] = {0x41, 0x56, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC,
                                           0x40, 0x8B, 0xAC, 0x24, 0x90, 0x00, 0x00, 0x00};
constexpr uint8_t kSigInvokerDispatch[2] = {0xFF, 0x10};                   // call qword [rax] (the handler)
constexpr uint64_t kMethodStubMagic = 0x4155544555523032ull;               // "AUTEUR02"
// Stub page layout.
constexpr size_t kMsStub = 0x00, kMsTramp = 0x80, kMsPassPre = 0xC0, kMsPrePtr = 0xD0, kMsTrampPtr = 0xD8,
                 kMsMagic = 0xE0;

constexpr uint64_t kMethodRingCap = 8192;
constexpr uint64_t kMethodRingMask = kMethodRingCap - 1;
struct MethodEvent {
    std::atomic<uint64_t> readySeq{0};  // 0 = writing, seq+1 = valid
    double tMs = 0;
    uint32_t token = 0;
    uint32_t nameHash = 0;    // bit-30 tokens only (descriptor +0x00), else 0
    uint32_t handlerRva = 0;  // bit-30 tokens only (descriptor +0x20 - base), else 0
    uint32_t threadId = 0;
    uint32_t scriptHash = 0;
    int32_t argc = -1;        // effective argument cells (override, else the descriptor/record's), -1 unreadable
    int32_t retc = -1;
    uint64_t args[4] = {};
};
MethodEvent g_methodRing[kMethodRingCap];
std::atomic<uint64_t> g_methodSeq{0};
// The census: every call of the window counted by (calling script, method token), so a busy window that laps the
// ring (the game makes tens of thousands of method calls a second) still reports exact totals. Open addressing,
// lock-free: a slot's key is claimed once with a compare-exchange and never changes until the next watch clears it.
constexpr uint64_t kMethodCensusCap = 4096;
struct MethodCount {
    std::atomic<uint64_t> key{0};  // (scriptHash << 32 | token) + 1; 0 = free
    std::atomic<uint64_t> count{0};
    std::atomic<uint32_t> nameHash{0}, ownerType{0};
    std::atomic<int32_t> argc{-1}, retc{-1};
};
MethodCount g_methodCensus[kMethodCensusCap];
std::atomic<uint64_t> g_methodCalls{0}, g_methodCensusOverflow{0}, g_methodRingSkipped{0};
// What the ring keeps (the census counts everything): a calling script and/or a method name hash, 0 = any.
std::atomic<uint32_t> g_methodRingScript{0}, g_methodRingName{0};

void resetMethodCensus() {
    for (auto& c : g_methodCensus) {
        c.key.store(0, std::memory_order_relaxed);
        c.count.store(0, std::memory_order_relaxed);
        c.nameHash.store(0, std::memory_order_relaxed);
        c.ownerType.store(0, std::memory_order_relaxed);
        c.argc.store(-1, std::memory_order_relaxed);
        c.retc.store(-1, std::memory_order_relaxed);
    }
    g_methodCalls.store(0, std::memory_order_release);
    g_methodCensusOverflow.store(0, std::memory_order_release);
    g_methodRingSkipped.store(0, std::memory_order_release);
}

inline void countMethodCall(uint32_t scriptHash, uint32_t token, uint32_t nameHash, uint32_t ownerType, int32_t argc, int32_t retc) {
    g_methodCalls.fetch_add(1, std::memory_order_relaxed);
    const uint64_t key = ((uint64_t(scriptHash) << 32) | token) + 1;
    uint64_t h = key * 0x9E3779B97F4A7C15ull;
    for (uint64_t probe = 0; probe < 64; ++probe) {
        MethodCount& c = g_methodCensus[(h >> 20) & (kMethodCensusCap - 1)];
        uint64_t cur = c.key.load(std::memory_order_acquire);
        if (cur == 0) {
            if (c.key.compare_exchange_strong(cur, key, std::memory_order_acq_rel)) {
                c.nameHash.store(nameHash, std::memory_order_relaxed);
                c.ownerType.store(ownerType, std::memory_order_relaxed);
                c.argc.store(argc, std::memory_order_relaxed);
                c.retc.store(retc, std::memory_order_relaxed);
                cur = key;
            }
        }
        if (cur == key) { c.count.fetch_add(1, std::memory_order_relaxed); return; }
        h += 0x100000ull;
    }
    g_methodCensusOverflow.fetch_add(1, std::memory_order_relaxed);
}
std::atomic<int> g_methodInFlight{0};
std::atomic<bool> g_methodHookInstalled{false};
uint8_t* g_methodPage = nullptr;
double g_methodStartMs = 0;

void __fastcall methodPreHook(void* /*vm*/, uint32_t token, uint64_t* args, uint64_t* /*ret*/, int32_t argcOv) {
    if (!g_watchMethods.load(std::memory_order_relaxed)) return;  // disabled cost: this one load
    g_methodInFlight.fetch_add(1, std::memory_order_acq_rel);
    const uint64_t base = gameBaseAddr();
    uint32_t nameHash = 0, handlerRva = 0, ownerType = 0;
    int32_t argc = -1, retc = -1;
    uint64_t cells[4] = {};
    __try {
        const uint8_t* rec = nullptr;
        if (token & 0x40000000u) {
            const uint64_t tbl = *reinterpret_cast<const uint64_t*>(base + kRvaMethodDescTable);
            if (tbl) rec = *reinterpret_cast<const uint8_t* const*>(tbl + uint64_t(token & 0x3FFFFFFFu) * 8);
            if (rec) {
                nameHash = *reinterpret_cast<const uint32_t*>(rec);
                ownerType = *reinterpret_cast<const uint32_t*>(rec + 0x1C);
                const uint64_t h = *reinterpret_cast<const uint64_t*>(rec + 0x20);
                if (h > base && h < base + b1794606036::kImageSize) handlerRva = uint32_t(h - base);
            }
        } else {
            const uint64_t chunk = *reinterpret_cast<const uint64_t*>(
                base + kRvaMethodRecTable + uint64_t((token >> 16) & 0x3FFFu) * 0x88 + 0x28);
            if (chunk) rec = reinterpret_cast<const uint8_t*>(chunk + uint64_t(token & 0xFFFFu) * 0x20);
        }
        if (rec) {
            retc = rec[0x14];
            argc = argcOv == -1 ? int32_t(rec[0x15]) : argcOv;
        } else if (argcOv != -1) {
            argc = argcOv;
        }
        const int32_t n = std::min<int32_t>(argc, 4);
        for (int32_t i = 0; i < n && args; ++i) cells[i] = args[i];
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        if (argc < 0 && argcOv != -1) argc = argcOv;
    }
    uint32_t tid = 0, sh = 0;
    readCallerFast(tid, sh);
    countMethodCall(sh, token, nameHash, ownerType, argc, retc);
    const uint32_t wantScript = g_methodRingScript.load(std::memory_order_relaxed);
    const uint32_t wantName = g_methodRingName.load(std::memory_order_relaxed);
    if ((wantScript && wantScript != sh) || (wantName && wantName != nameHash)) {
        g_methodRingSkipped.fetch_add(1, std::memory_order_relaxed);
        g_methodInFlight.fetch_sub(1, std::memory_order_release);
        return;
    }
    const uint64_t seq = g_methodSeq.fetch_add(1, std::memory_order_acq_rel);
    MethodEvent& ev = g_methodRing[seq & kMethodRingMask];
    ev.readySeq.store(0, std::memory_order_release);
    ev.tMs = nowMs() - g_methodStartMs;
    ev.token = token;
    ev.nameHash = nameHash;
    ev.handlerRva = handlerRva;
    ev.threadId = tid;
    ev.scriptHash = sh;
    ev.argc = argc;
    ev.retc = retc;
    std::memcpy(ev.args, cells, sizeof cells);
    ev.readySeq.store(seq + 1, std::memory_order_release);
    g_methodInFlight.fetch_sub(1, std::memory_order_release);
}

void buildDetour17(uint8_t out[17], uint64_t target) {
    std::memset(out, 0xCC, 17);
    out[0] = 0xFF; out[1] = 0x25;
    std::memset(out + 2, 0, 4);
    std::memcpy(out + 6, &target, 8);
}

bool ensureMethodHookInstalled(std::string& err) {
    if (simAdapter()) { err = "the simulator has no engine method invoker"; return false; }
    if (g_methodHookInstalled.load(std::memory_order_acquire)) return true;
    if (!buildKnows(GamePart::method_watch, &err)) return false;
    const uint64_t base = gameBaseAddr();
    if (!base) { err = "game image base unknown"; return false; }
    const uint64_t target = base + kRvaMethodInvoker;
    const uint64_t pPre = reinterpret_cast<uint64_t>(&methodPreHook);

    // Re-attach to a detour a previous load of the addon left in place (shutdown keeps it, passing through).
    uint8_t cur[17] = {};
    if (readMem(target, cur, 17) && cur[0] == 0xFF && cur[1] == 0x25 && !cur[2] && !cur[3] && !cur[4] && !cur[5]) {
        uint64_t page = 0, magic = 0;
        std::memcpy(&page, cur + 6, 8);
        if (readMem(page + kMsMagic, &magic, 8) && magic == kMethodStubMagic) {
            g_methodPage = reinterpret_cast<uint8_t*>(page);
            g_methodStartMs = nowMs();
            InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_methodPage + kMsPrePtr), LONG64(pPre));
            g_methodHookInstalled.store(true, std::memory_order_release);
            return true;
        }
        err = "the method invoker at RVA " + hex(kRvaMethodInvoker) + " is already patched by something else";
        return false;
    }
    if (!checkSig(kRvaMethodInvoker, kSigMethodInvoker, sizeof kSigMethodInvoker) ||
        !fits(kRvaInvokerResolve) ||
        !checkSig(kRvaInvokerDispatch, kSigInvokerDispatch, sizeof kSigInvokerDispatch)) {
        err = "the engine method invoker at RVA " + hex(kRvaMethodInvoker) + " is not the code the hook was written for";
        return false;
    }

    if (!g_methodPage) {
        // Never freed: threads may sit in the stub or trampoline at any time after the detour is removed.
        uint8_t* pg = static_cast<uint8_t*>(VirtualAlloc(nullptr, 4096, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE));
        if (!pg) { err = "VirtualAlloc failed for the method invoker stub"; return false; }
        std::memset(pg, 0xCC, 4096);
        // 0x00 push rcx; push rdx; push r8; push r9; sub rsp,38h      (rsp 16-aligned for the call)
        // 0x0A mov eax,[rsp+80h]; mov [rsp+20h],eax                    (5th argument: argcOverride)
        // 0x15 call qword [rip+0B5h]  -> 0xD0 pre hook (or 0xC0 ret)
        // 0x1B add rsp,38h; pop r9; pop r8; pop rdx; pop rcx
        // 0x25 jmp qword [rip+0ADh]   -> 0xD8 trampoline (0x80)
        const uint8_t stub[] = {
            0x51, 0x52, 0x41, 0x50, 0x41, 0x51, 0x48, 0x83, 0xEC, 0x38,
            0x8B, 0x84, 0x24, 0x80, 0x00, 0x00, 0x00,
            0x89, 0x44, 0x24, 0x20,
            0xFF, 0x15, 0xB5, 0x00, 0x00, 0x00,
            0x48, 0x83, 0xC4, 0x38, 0x41, 0x59, 0x41, 0x58, 0x5A, 0x59,
            0xFF, 0x25, 0xAD, 0x00, 0x00, 0x00};
        static_assert(sizeof(stub) == 0x2B, "method stub layout");
        std::memcpy(pg + kMsStub, stub, sizeof stub);
        // Trampoline: the 17 original bytes, then jmp qword [rip+0] -> base + 0x03DE2261.
        std::memcpy(pg + kMsTramp, kSigMethodInvoker, 17);
        uint8_t back[14] = {0xFF, 0x25, 0x00, 0x00, 0x00, 0x00};
        const uint64_t resume = base + kRvaMethodResume;
        std::memcpy(back + 6, &resume, 8);
        std::memcpy(pg + kMsTramp + 17, back, sizeof back);
        pg[kMsPassPre] = 0xC3;  // ret: the pre hook after shutdown or uninstall
        const uint64_t tramp = reinterpret_cast<uint64_t>(pg + kMsTramp);
        std::memcpy(pg + kMsPrePtr, &pPre, 8);
        std::memcpy(pg + kMsTrampPtr, &tramp, 8);
        const uint64_t magic = kMethodStubMagic;
        std::memcpy(pg + kMsMagic, &magic, 8);
        FlushInstructionCache(GetCurrentProcess(), pg, 256);
        g_methodPage = pg;
    } else {
        InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_methodPage + kMsPrePtr), LONG64(pPre));
    }

    uint8_t detour[17];
    buildDetour17(detour, reinterpret_cast<uint64_t>(g_methodPage + kMsStub));
    if (!patchBytesSafely(target, kSigMethodInvoker, detour, sizeof detour, err)) return false;
    g_methodStartMs = nowMs();
    g_methodHookInstalled.store(true, std::memory_order_release);
    return true;
}

void drainMethodHook() {
    for (int i = 0; i < 100000 && g_methodInFlight.load(std::memory_order_acquire) > 0; ++i) _mm_pause();
}

// Stop logging and put the invoker's original bytes back (unwatch). The stub page stays allocated.
bool removeMethodHook(std::string& err) {
    g_watchMethods.store(false, std::memory_order_release);
    if (simAdapter() || !g_methodPage || !g_methodHookInstalled.load(std::memory_order_acquire)) return true;
    InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_methodPage + kMsPrePtr),
                          LONG64(reinterpret_cast<uint64_t>(g_methodPage + kMsPassPre)));
    drainMethodHook();
    uint8_t detour[17];
    buildDetour17(detour, reinterpret_cast<uint64_t>(g_methodPage + kMsStub));
    if (!patchBytesSafely(gameBaseAddr() + kRvaMethodInvoker, detour, kSigMethodInvoker, sizeof detour, err)) {
        // The detour stays, passing straight through; the next watch re-attaches to it.
        return false;
    }
    g_methodHookInstalled.store(false, std::memory_order_release);
    return true;
}

void endWatch(Watch& w) {
    if (!w.running) return;
    w.running = false;
    w.lastSeq = g_ringSeq.load(std::memory_order_acquire);
    bool allStays = false, methodsStay = false;
    std::unordered_set<uint64_t> stays;  // natives another running watch still records
    for (const Watch& o : g_watches) {
        if (&o == &w || !o.running) continue;
        allStays |= o.all;
        methodsStay |= o.methods;
        for (const auto& n : o.natives) if (n.on) stays.insert(n.id);
    }
    if (w.all && !allStays) {
        if (simAdapter()) g_simWatch.watchAll = false;
        else g_watchAll.store(false, std::memory_order_release);
    }
    for (const auto& n : w.natives) {
        if (!n.on || stays.count(n.id)) continue;
        if (simAdapter()) g_simWatch.flags[n.id] &= ~(kFlagLog | kFlagInspectObj);
        else g_watchFlags[n.slot].fetch_and(~(kFlagLog | kFlagInspectObj), std::memory_order_acq_rel);
    }
    std::string why;
    if (w.methods && !methodsStay) removeMethodHook(why);
}

// The running watch of that name, or the last one that had it.
Watch* findWatch(const std::string& name) {
    Watch* found = nullptr;
    for (Watch& w : g_watches)
        if (w.name == name && (!found || w.running || !found->running)) found = &w;
    return found;
}
bool readForce(const Json& req, const char* op, bool& force, std::string& err) {
    const Json* f = req.get("force");
    if (f && f->t != Json::Bool) { err = std::string(op) + ": force is true or false"; return false; }
    force = f && f->b;
    return true;
}

void addWatch(Watch w) {
    size_t ended = std::count_if(g_watches.begin(), g_watches.end(), [](const Watch& o) { return !o.running; });
    for (auto it = g_watches.begin(); ended > 16 && it != g_watches.end();) {
        if (it->running) { ++it; continue; }
        it = g_watches.erase(it);
        --ended;
    }
    g_watches.push_back(std::move(w));
}

Json watchJson(const Watch& w) {
    Json j = Json::object().set("name", w.name).set("running", w.running).set("owner", runtimeWho(w.conn, w.gen));
    if (w.all) j.set("all", true);
    if (w.methods) j.set("methods", true);
    if (!w.natives.empty()) j.set("natives", double(w.natives.size()));
    if (w.running && w.endMs > 0) j.set("leftMs", std::floor(std::max(0.0, w.endMs - nowMs())));
    return j;
}

bool resolveSlotFromJson(const Json& item, uint32_t& slotOut, uint64_t& idOut, uint32_t& rvaOut) {
    uint64_t v = 0;
    if (item.isObj()) {
        if (const Json* idv = item.get("id")) {
            if (!parseU64Field(*idv, v) || v == 0) return false;
        } else if (const Json* rvav = item.get("rva")) {
            if (!parseU64Field(*rvav, v) || v == 0) return false;
        } else {
            return false;
        }
    } else if (!parseU64Field(item, v) || v == 0) {
        return false;
    }
    if (simAdapter()) {
        idOut = v;
        rvaOut = uint32_t(v & 0xFFFFFFFFu);
        slotOut = 0;
        return true;
    }
    auto it = g_idToSlot.find(v);
    if (it != g_idToSlot.end()) {
        slotOut = it->second;
        idOut = g_slots[slotOut].nativeId;
        rvaOut = g_slots[slotOut].rva;
        return true;
    }
    if (v < b1794606036::kImageSize) {
        auto rit = g_rvaToSlot.find(uint32_t(v));
        if (rit != g_rvaToSlot.end()) {
            slotOut = rit->second;
            idOut = g_slots[slotOut].nativeId;
            rvaOut = g_slots[slotOut].rva;
            return true;
        }
    }
    return false;
}

// ---- Direct Native Call with Lock-Depth Restore ---------------------------------------------
struct DirectCallResult {
    uint32_t fault = 0;
    uint64_t faultRip = 0;
    uint32_t lockLeak = 0;
};

uint32_t readNativeLockDepth(uint64_t base, uint8_t* tls) {
    if (!tls) return 0;
    uint32_t owner = 0, depth = 0, tidx = 0;
    if (!readMem(base + kRvaNativeLock + 4, &owner, 4) ||
        !readMem(base + kRvaNativeLock + 0x10, &depth, 4) ||
        !readMem(reinterpret_cast<uint64_t>(tls) + 0x1454, &tidx, 4))
        return 0;
    return owner == tidx ? depth : 0;
}

DirectCallResult execDirectNative(NativeHandler h, NativeContext* c, uint64_t base, uint8_t* tls, bool canReleaseLock) {
    DirectCallResult r{};
    const uint32_t before = readNativeLockDepth(base, tls);
    __try {
        h(c);
    } __except (
        r.faultRip = reinterpret_cast<uint64_t>(GetExceptionInformation()->ExceptionRecord->ExceptionAddress),
        r.fault = GetExceptionCode(),
        EXCEPTION_EXECUTE_HANDLER
    ) {
        if (canReleaseLock && tls) {
            using ReleaseFn = void (*)(void*);
            auto rel = reinterpret_cast<ReleaseFn>(base + kRvaLockRelease);
            void* lockObj = reinterpret_cast<void*>(base + kRvaNativeLock);
            for (uint32_t d = readNativeLockDepth(base, tls); d > before && r.lockLeak < 32; --d, ++r.lockLeak) {
                __try { rel(lockObj); } __except (EXCEPTION_EXECUTE_HANDLER) { break; }
            }
        }
    }
    return r;
}

// ---- Pattern parser for mem.scan ------------------------------------------------------------
bool parsePattern(const std::string& pat, std::vector<uint8_t>& bytes, std::vector<uint8_t>& mask) {
    bytes.clear();
    mask.clear();
    size_t i = 0;
    while (i < pat.size()) {
        while (i < pat.size() && (pat[i] == ' ' || pat[i] == '\t' || pat[i] == ',')) ++i;
        if (i >= pat.size()) break;
        size_t j = i;
        while (j < pat.size() && pat[j] != ' ' && pat[j] != '\t' && pat[j] != ',') ++j;
        const std::string tok = pat.substr(i, j - i);
        i = j;
        if (tok == "?" || tok == "??") {
            bytes.push_back(0);
            mask.push_back(0);
        } else if (tok.size() == 2) {
            std::vector<uint8_t> b;
            if (!hexToBytes(tok, b) || b.size() != 1) return false;
            bytes.push_back(b[0]);
            mask.push_back(1);
        } else {
            return false;
        }
    }
    return !bytes.empty();
}

}  // namespace

// ---- Public API -----------------------------------------------------------------------------
bool hooksMemAvailable(std::string* why) {
    if (simAdapter()) return true;
    if (!buildKnows(GamePart::native_watch, why)) return false;
    const uint64_t base = gameBaseAddr();
    if (!checkSig(kRvaVmCallWindow, kSigVmCallWindow, sizeof(kSigVmCallWindow)) &&
        !g_patchApplied && !detectExistingStub(base, nullptr)) {
        if (why) *why = "VM native call window signature mismatch";
        return false;
    }
    return true;
}

void hooksMemTick() {
    // Ring is lock-free and read on demand; keep TLS slot primed on the script fiber.
    if (!simAdapter() && g_tlsSlot.load(std::memory_order_relaxed) < 0 && g_scanned && g_scanOk) {
        findGameTlsBlock();
    }
    for (Watch& w : g_watches)
        if (w.running && w.endMs > 0 && nowMs() >= w.endMs) endWatch(w);
}

void hooksReleaseForConn(int connId, uint64_t connGen) {
    for (Watch& w : g_watches) if (w.of(connId, connGen)) endWatch(w);
    g_cleared.erase({connId, connGen});
}

void hooksMemShutdown() {
    // Safe to call inside DllMain(DLL_PROCESS_DETACH): zero SuspendThread, zero loader-lock hazards.
    // Atomically redirect permanent stub pointers to in-stub pass-through routines and drain in-flight calls.
    g_watchAll.store(false, std::memory_order_release);
    g_watchMethods.store(false, std::memory_order_release);
    for (uint32_t i = 0; i < g_slotCount; ++i) {
        g_watchFlags[i].store(0, std::memory_order_relaxed);
    }
    if (!simAdapter() && g_methodPage) {
        // Method invoker detour: point the stub's pre hook at its in-page ret and leave the detour in place (it
        // passes straight through to the trampoline); the next load re-attaches via kMethodStubMagic.
        InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_methodPage + kMsPrePtr),
                              LONG64(reinterpret_cast<uint64_t>(g_methodPage + kMsPassPre)));
        g_methodHookInstalled.store(false, std::memory_order_release);
        drainMethodHook();
    }
    if (!simAdapter() && g_stubPage) {
        const uint64_t passPre = reinterpret_cast<uint64_t>(g_stubPage + 0x60);
        const uint64_t passPost = reinterpret_cast<uint64_t>(g_stubPage + 0x68);
        InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_stubPage + 0x40), static_cast<LONG64>(passPre));
        InterlockedExchange64(reinterpret_cast<volatile LONG64*>(g_stubPage + 0x48), static_cast<LONG64>(passPost));
        g_vmHookInstalled.store(false, std::memory_order_release);
        for (int i = 0; i < 100000 && g_inCallback.load(std::memory_order_acquire) > 0; ++i) {
            _mm_pause();
        }
        // Intentionally never VirtualFree(g_stubPage); next hot-reload re-attaches via kStubMagic!
    }
}

unsigned callEngineHandlerGuarded(uint64_t handlerAddr, uint64_t* args, int argc, uint64_t* ret, int retc,
                                  uint64_t* faultRip, uint32_t* lockLeak) {
    if (simAdapter()) return 1;
    const uint64_t base = gameBaseAddr();
    if (!base || handlerAddr < base + kRvaTextStart || handlerAddr >= base + kRvaTextEnd) return 1;
    if (g_sessionPoisoned.load(std::memory_order_acquire)) return 1;
    uint8_t* tls = findGameTlsBlock();
    if (!tls) return 1;
    const bool canReleaseLock = checkSig(kRvaLockRelease, kSigLockRelease, sizeof(kSigLockRelease));
    NativeContext ctx{};
    ctx.args = argc > 0 ? args : nullptr;
    ctx.ret = retc > 0 ? ret : nullptr;
    ctx.argc = argc;
    ctx.retc = retc;
    const DirectCallResult r = execDirectNative(reinterpret_cast<NativeHandler>(handlerAddr), &ctx, base, tls, canReleaseLock);
    if (r.fault == STATUS_STACK_OVERFLOW || r.fault == STATUS_GUARD_PAGE_VIOLATION) g_sessionPoisoned.store(true, std::memory_order_release);
    if (faultRip) *faultRip = r.faultRip;
    if (lockLeak) *lockLeak = r.lockLeak;
    return r.fault;
}

Json opHookStatus(const Json& /*req*/, std::string& /*err*/) {
    std::string why;
    const bool avail = hooksMemAvailable(&why);
    int activeWatches = 0, activeOverrides = 0;
    if (simAdapter()) {
        for (const auto& kv : g_simWatch.flags) {
            if (kv.second & kFlagLog) ++activeWatches;
            if (kv.second & (kFlagOverrideRet | kFlagBlockCall)) ++activeOverrides;
        }
    } else {
        for (uint32_t i = 0; i < g_slotCount; ++i) {
            const uint32_t f = g_watchFlags[i].load(std::memory_order_relaxed);
            if (f & kFlagLog) ++activeWatches;
            if (f & (kFlagOverrideRet | kFlagBlockCall)) ++activeOverrides;
        }
    }
    Json v = Json::object()
                 .set("available", avail)
                 .set("installed", simAdapter() ? g_simWatch.active : g_vmHookInstalled.load(std::memory_order_acquire))
                 .set("scannedHandlers", double(g_slotCount))
                 .set("tlsSlot", g_tlsSlot.load(std::memory_order_relaxed))
                 .set("watchAll", simAdapter() ? g_simWatch.watchAll : g_watchAll.load(std::memory_order_relaxed))
                 .set("activeWatches", activeWatches)
                 .set("activeOverrides", activeOverrides)
                 .set("ringSeq", double(g_ringSeq.load(std::memory_order_acquire)))
                 .set("ringCapacity", double(kRingCap))
                 .set("totalObserved", double(g_totalObserved.load(std::memory_order_relaxed)))
                 .set("watchMethods", g_watchMethods.load(std::memory_order_relaxed))
                 .set("methodHookInstalled", g_methodHookInstalled.load(std::memory_order_acquire))
                 .set("methodSeq", double(g_methodSeq.load(std::memory_order_acquire)))
                 .set("methodRingCapacity", double(kMethodRingCap))
                 .set("poisoned", g_sessionPoisoned.load(std::memory_order_relaxed));
    return envelope(avail ? "verified" : "unsupported", "engine.hooks", "hooks", std::move(v),
                    Json::object().set("method", "vm-dispatch-hook"), {}, why);
}

Json opHookWatch(const Json& req, int connId, uint64_t connGen, std::string& err) {
    bool force = false;
    if (!readForce(req, "hook.watch", force, err)) return {};
    if (const Watch* w = findWatch(req.str("name")); w && w->running && !w->of(connId, connGen) && !force) {
        const std::string who = runtimeWho(w->conn, w->gen);
        return envelope("refused", "engine.hooks", "watch", Json::object().set("name", w->name).set("owner", who), {}, {},
                        "a watch \"" + w->name + "\" of " + who + " is running, and the same name would end it: take another name, or force: true");
    }
    const bool all = req.boolean("all", false);
    const bool methods = req.boolean("methods", false);
    const bool inspectObjects = req.boolean("inspectObjects", false);
    const Json* list = req.get("natives");
    const bool needVm = all || (list && list->isArr() && !list->a.empty());
    if (!needVm && !methods) {
        err = "hook.watch: provide \"natives\": [\"0x...\", ...], \"all\": true or \"methods\": true";
        return {};
    }
    if ((needVm || simAdapter()) && !ensureVmHookInstalled(err)) {
        const std::string why = err; err.clear();
        return envelope("unsupported", "engine.hooks", "watch", {}, {}, {}, why);
    }
    Watch w;
    w.conn = connId;
    w.gen = connGen;
    w.name = req.str("name");
    if (w.name.empty()) w.name = "watch-" + std::to_string(++g_watchNo);
    w.startMs = nowMs();
    if (const double forMs = req.num("for_ms", 0.0); forMs > 0) w.endMs = w.startMs + std::min(600000.0, forMs);
    w.firstSeq = g_ringSeq.load(std::memory_order_acquire);
    w.all = all;
    // The same name again: the earlier one ends here, so a script that runs twice does not leave two.
    if (Watch* before = findWatch(w.name)) endWatch(*before);

    if (simAdapter()) {
        g_simWatch.active = true;
        if (all) { g_simWatch.watchAll = true; g_simWatch.inspectObjects = inspectObjects; }
        Json armed = Json::array();
        if (list && list->isArr()) {
            for (const auto& item : list->a) {
                uint32_t sl = 0, rv = 0; uint64_t id = 0;
                if (resolveSlotFromJson(item, sl, id, rv) && id) {
                    g_simWatch.flags[id] |= kFlagLog | (inspectObjects ? kFlagInspectObj : 0);
                    w.natives.push_back({id, 0u});
                    armed.push(hex(id));
                }
            }
        }
        w.methods = methods;
        Json named = watchJson(w);
        addWatch(std::move(w));
        return envelope("verified", "engine.hooks", "watch",
                        named.set("installed", true).set("watchAll", g_simWatch.watchAll).set("armed", std::move(armed)),
                        Json::object().set("method", "sim-vm-hook"));
    }

    Json armed = Json::array();
    std::vector<std::string> warnings;
    if (methods) {
        std::string why;
        if (!needVm) ensureNativeScan(&why);  // best effort: the scan finds the TLS slot that names the caller
        why.clear();
        if (!ensureMethodHookInstalled(why)) {
            if (!needVm) return envelope("unsupported", "engine.hooks", "watch", {}, {}, {}, why);
            warnings.push_back("methods: " + why);
        } else {
            // A new window starts a new census; ringScript / ringName narrow what the ring keeps, never the census.
            uint64_t rs = 0, rn = 0;
            if (const Json* v = req.get("ringScript")) parseU64Field(*v, rs);
            if (const Json* v = req.get("ringName")) parseU64Field(*v, rn);
            g_methodRingScript.store(uint32_t(rs), std::memory_order_release);
            g_methodRingName.store(uint32_t(rn), std::memory_order_release);
            if (!g_watchMethods.load(std::memory_order_acquire)) resetMethodCensus();
            g_watchMethods.store(true, std::memory_order_release);
            w.methods = true;
        }
    }
    if (all) {
        g_watchAllInspect.store(inspectObjects, std::memory_order_release);
        g_watchAll.store(true, std::memory_order_release);
    }
    if (list && list->isArr()) {
        for (const auto& item : list->a) {
            uint32_t slot = 0, rva = 0;
            uint64_t id = 0;
            if (!resolveSlotFromJson(item, slot, id, rva)) {
                warnings.push_back("unrecognized native id/rva in watch list: " + item.dump());
                continue;
            }
            const uint32_t add = kFlagLog | (inspectObjects ? kFlagInspectObj : 0);
            g_watchFlags[slot].fetch_or(add, std::memory_order_acq_rel);
            w.natives.push_back({id, slot});
            armed.push(Json::object().set("id", hex(id)).set("rva", hex32(rva)));
        }
    }
    Json named = watchJson(w);
    addWatch(std::move(w));
    return envelope("verified", "engine.hooks", "watch",
                    named
                        .set("installed", g_vmHookInstalled.load(std::memory_order_acquire) ||
                                              g_methodHookInstalled.load(std::memory_order_acquire))
                        .set("watchAll", g_watchAll.load(std::memory_order_relaxed))
                        .set("watchMethods", g_watchMethods.load(std::memory_order_relaxed))
                        .set("methodHookInstalled", g_methodHookInstalled.load(std::memory_order_acquire))
                        .set("methodSeq", double(g_methodSeq.load(std::memory_order_acquire)))
                        .set("inspectObjects", inspectObjects)
                        .set("armed", std::move(armed))
                        .set("ringSeq", double(g_ringSeq.load(std::memory_order_acquire))),
                    Json::object().set("method", "vm-dispatch-hook"), std::move(warnings));
}

// The watches that run now, for the answer to a name that is none of them.
std::string runningWatches() {
    std::string out;
    for (const Watch& w : g_watches) if (w.running) out += (out.empty() ? "" : ", ") + ("\"" + w.name + "\" of " + runtimeWho(w.conn, w.gen));
    return out.empty() ? "no watch is running" : "running now: " + out;
}

Json opHookUnwatch(const Json& req, int connId, uint64_t connGen, std::string& err) {
    // Everything here ends only what this client began; what is of another client ends with force: true. And all of them
    // only when "all" says so: a name that got lost on the way must not do it.
    bool force = false;
    if (!readForce(req, "hook.unwatch", force, err)) return {};
    auto may = [&](const Watch& w) { return force || w.of(connId, connGen); };
    auto refuse = [&](const std::string& what, const Watch& w) {
        const std::string who = runtimeWho(w.conn, w.gen);
        return envelope("refused", "engine.hooks", "unwatch", Json::object().set("name", w.name).set("owner", who), {}, {}, what + " is of " + who + "; force: true ends it all the same");
    };
    const Json* given = req.get("name");
    if (given && (!given->isStr() || given->s.empty())) {
        err = "hook.unwatch: name is the name of a watch, not " + given->dump().substr(0, 80) + " (" + runningWatches() + "); \"all\": true ends every one of yours";
        return {};
    }
    // By the name the watch was given; "natives" beside it are what to stop when no watch has that name.
    if (const std::string name = req.str("name"); !name.empty()) {
        if (Watch* w = findWatch(name)) {
            const bool was = w->running;
            if (was && !may(*w)) return refuse("the watch \"" + w->name + "\"", *w);
            endWatch(*w);
            return envelope("verified", "engine.hooks", "unwatch",
                            watchJson(*w).set("cleared", was ? double(w->natives.size()) : 0.0).set("wasRunning", was));
        }
        if (!req.has("natives")) {
            err = "hook.unwatch: no watch is named \"" + name + "\" (" + runningWatches() + "; hook.list has those that ended too)";
            return {};
        }
    }
    const bool all = req.boolean("all", false);
    const bool methods = req.boolean("methods", false) || all;
    if (!all && !methods && !req.has("natives")) { err = "hook.unwatch: \"name\", \"natives\", \"methods\": true, or \"all\": true (" + runningWatches() + ")"; return {}; }
    if (const Json* list = req.get("natives"); list && !all) {
        uint32_t slot = 0, rva = 0; uint64_t id = 0;
        if (!list->isArr() || std::none_of(list->a.begin(), list->a.end(), [&](const Json& n) { return resolveSlotFromJson(n, slot, id, rva); })) {
            err = "hook.unwatch: natives is a list of native ids, and " + list->dump().substr(0, 80) + " names none";
            return {};
        }
    }
    int cleared = 0;
    std::vector<std::string> warnings;
    if (methods) {
        const Watch* others = nullptr;
        bool mine = false;
        for (Watch& w : g_watches) {
            if (!w.running || !w.methods) continue;
            if (may(w)) { w.methods = false; mine = true; }
            else others = &w;
        }
        if (others && !mine && !all && !req.has("natives")) return refuse("the watch \"" + others->name + "\" on methods", *others);
        std::string why;
        if (!others && !removeMethodHook(why)) warnings.push_back("method invoker detour left in place, passing through: " + why);
    }
    if (all) {
        const Watch* others = nullptr;
        for (Watch& w : g_watches) {
            if (may(w)) { cleared += w.running ? int(w.natives.size()) : 0; endWatch(w); }
            else if (w.running) others = &w;
        }
        // What an earlier load of this addon armed has no name here: it is cleared too, unless somebody still records.
        if (others) {
            warnings.push_back("still " + runningWatches());
        } else if (simAdapter()) {
            g_simWatch.watchAll = false;
            for (auto& kv : g_simWatch.flags) kv.second &= ~(kFlagLog | kFlagInspectObj);
        } else {
            g_watchAll.store(false, std::memory_order_release);
            for (uint32_t i = 0; i < g_slotCount; ++i)
                if (g_watchFlags[i].fetch_and(~(kFlagLog | kFlagInspectObj), std::memory_order_acq_rel) & kFlagLog) ++cleared;
        }
    } else if (const Json* list = req.get("natives"); list && list->isArr()) {
        const Watch* others = nullptr;  // somebody else's watch that records one of these too
        for (const auto& item : list->a) {
            uint32_t slot = 0, rva = 0; uint64_t id = 0;
            if (!resolveSlotFromJson(item, slot, id, rva)) { warnings.push_back("not a native of this build: " + item.dump().substr(0, 80)); continue; }
            bool stays = false, mine = false;
            for (Watch& w : g_watches) {
                if (!w.running) continue;
                for (auto& n : w.natives) {
                    if (n.id != id || !n.on) continue;
                    if (may(w)) { n.on = false; mine = true; }
                    else { stays = true; others = &w; }
                }
            }
            if (mine && stays) ++cleared;
            if (stays) continue;
            uint32_t& simFlags = g_simWatch.flags[id];
            const uint32_t prev = simAdapter() ? std::exchange(simFlags, simFlags & ~(kFlagLog | kFlagInspectObj))
                                               : g_watchFlags[slot].fetch_and(~(kFlagLog | kFlagInspectObj), std::memory_order_acq_rel);
            if (prev & kFlagLog) ++cleared;
        }
        if (others && !cleared) return refuse("the watch \"" + others->name + "\" on it", *others);
        if (others) warnings.push_back("still " + runningWatches());
    }
    // A watch with nothing left to record has ended.
    for (Watch& w : g_watches)
        if (w.running && !w.all && !w.methods && std::none_of(w.natives.begin(), w.natives.end(), [](const auto& n) { return n.on; })) endWatch(w);
    return envelope("verified", "engine.hooks", "unwatch",
                    Json::object()
                        .set("cleared", cleared)
                        .set("all", all)
                        .set("methodHookInstalled", g_methodHookInstalled.load(std::memory_order_acquire)),
                    {}, std::move(warnings));
}

Json opHookOverride(const Json& req, int /*connId*/, uint64_t /*connGen*/, std::string& err) {
    const Json* nv = req.get("native");
    if (!nv) { err = "hook.override: \"native\" id or rva required"; return {}; }
    const std::string mode = req.str("mode", "return");  // return | block | clear
    if (mode != "return" && mode != "block" && mode != "clear") {
        err = "hook.override: \"mode\" must be return, block, or clear";
        return {};
    }

    uint64_t valCell = 0;
    if (const Json* vv = req.get("value")) {
        if (vv->t == Json::Bool) valCell = vv->b ? 1ull : 0ull;
        else if (vv->isNum()) {
            const std::string vt = req.str("valueType", "int");
            if (vt == "float") valCell = fCell(float(vv->n));
            else valCell = static_cast<uint64_t>(static_cast<int64_t>(vv->n));
        } else if (vv->isStr()) {
            parseCell(vv->s, valCell);
        }
    }

    if (mode != "clear") {
        if (!ensureVmHookInstalled(err)) {
            const std::string why = err; err.clear();
            return envelope("unsupported", "engine.hooks", "override", {}, {}, {}, why);
        }
    }

    uint32_t slot = 0, rva = 0; uint64_t id = 0;
    if (!resolveSlotFromJson(*nv, slot, id, rva)) {
        err = "hook.override: unknown native id or rva";
        return {};
    }

    if (simAdapter()) {
        if (mode == "clear") {
            g_simWatch.flags[id] &= ~(kFlagOverrideRet | kFlagBlockCall);
            g_simWatch.overrides.erase(id);
        } else {
            g_simWatch.active = true;
            g_simWatch.overrides[id] = valCell;
            g_simWatch.flags[id] &= ~(kFlagOverrideRet | kFlagBlockCall);
            g_simWatch.flags[id] |= (mode == "block") ? (kFlagBlockCall | kFlagOverrideRet) : kFlagOverrideRet;
        }
        return envelope("verified", "engine.hooks", hex(id),
                        Json::object().set("native", hex(id)).set("mode", mode).set("value", hex(valCell)));
    }

    if (mode == "clear") {
        g_watchFlags[slot].fetch_and(~(kFlagOverrideRet | kFlagBlockCall), std::memory_order_acq_rel);
    } else {
        g_overrideVal[slot].store(valCell, std::memory_order_release);
        uint32_t cur = g_watchFlags[slot].load(std::memory_order_acquire);
        uint32_t next = (cur & ~(kFlagOverrideRet | kFlagBlockCall)) |
                        (mode == "block" ? (kFlagBlockCall | kFlagOverrideRet) : kFlagOverrideRet);
        g_watchFlags[slot].store(next, std::memory_order_release);
    }
    return envelope("verified", "engine.hooks", hex(id),
                    Json::object().set("native", hex(id)).set("rva", hex32(rva)).set("mode", mode).set("value", hex(valCell)),
                    Json::object().set("method", "vm-dispatch-override"));
}

// hook.events {methods:true}: the method invoker ring (see "Watching engine method calls" in docs/protocol.md).
// hook.events {methods:true, census:true}: every (script, method) pair of the last window with its exact count.
static Json methodCensus() {
    Json rows = Json::array();
    uint64_t sum = 0;
    for (const auto& c : g_methodCensus) {
        const uint64_t key = c.key.load(std::memory_order_acquire);
        if (!key) continue;
        const uint64_t n = c.count.load(std::memory_order_acquire);
        const uint32_t token = uint32_t((key - 1) & 0xFFFFFFFFull), script = uint32_t((key - 1) >> 32);
        const uint32_t nameHash = c.nameHash.load(std::memory_order_relaxed), owner = c.ownerType.load(std::memory_order_relaxed);
        sum += n;
        Json row = Json::object()
                       .set("token", hex32(token))
                       .set("tokenForm", (token & 0x40000000u) ? "descriptor" : "record")
                       .set("scriptHash", hex32(script))
                       .set("argc", int(c.argc.load(std::memory_order_relaxed)))
                       .set("retc", int(c.retc.load(std::memory_order_relaxed)))
                       .set("count", double(n));
        row.set("nameHash", nameHash ? Json(hex32(nameHash)) : Json());
        row.set("ownerType", owner ? Json(hex32(owner)) : Json());
        rows.push(std::move(row));
    }
    const int n = int(rows.a.size());
    return envelope("verified", "engine.hooks", "census",
                    Json::object()
                        .set("rows", std::move(rows))
                        .set("pairs", n)
                        .set("calls", double(g_methodCalls.load(std::memory_order_acquire)))
                        .set("counted", double(sum))
                        .set("uncounted", double(g_methodCensusOverflow.load(std::memory_order_acquire)))
                        .set("ringSkipped", double(g_methodRingSkipped.load(std::memory_order_acquire)))
                        .set("headSeq", double(g_methodSeq.load(std::memory_order_acquire)))
                        .set("watching", g_watchMethods.load(std::memory_order_relaxed))
                        .set("installed", g_methodHookInstalled.load(std::memory_order_acquire)),
                    Json::object().set("method", "method-invoker-census"));
}

static Json methodEvents(const Json& req, uint64_t since, size_t limit, uint64_t filterScript) {
    if (req.boolean("census", false)) return methodCensus();
    uint64_t filterToken = 0, filterHash = 0;
    if (const Json* ft = req.get("token")) parseU64Field(*ft, filterToken);
    if (const Json* fh = req.get("nameHash")) parseU64Field(*fh, filterHash);
    const uint64_t head = g_methodSeq.load(std::memory_order_acquire);
    const uint64_t oldest = head > kMethodRingCap ? (head - kMethodRingCap) : 0;
    uint64_t cur = std::max(since, oldest);
    Json events = Json::array();
    uint64_t nextSeq = cur;
    for (; cur < head && events.a.size() < limit; ++cur) {
        const MethodEvent& slot = g_methodRing[cur & kMethodRingMask];
        const uint64_t r1 = slot.readySeq.load(std::memory_order_acquire);
        if (r1 != cur + 1) continue;
        const double tMs = slot.tMs;
        const uint32_t token = slot.token, nameHash = slot.nameHash, handlerRva = slot.handlerRva;
        const uint32_t tid = slot.threadId, sh = slot.scriptHash;
        const int32_t argc = slot.argc, retc = slot.retc;
        uint64_t args[4];
        std::memcpy(args, slot.args, sizeof args);
        if (slot.readySeq.load(std::memory_order_acquire) != r1) continue;
        nextSeq = cur + 1;
        if (filterScript && uint64_t(sh) != filterScript) continue;
        if (filterToken && uint64_t(token) != filterToken) continue;
        if (filterHash && uint64_t(nameHash) != filterHash) continue;
        const bool descForm = (token & 0x40000000u) != 0;
        Json aArr = Json::array();
        for (int32_t i = 0; i < std::min<int32_t>(argc, 4); ++i) aArr.push(hex(args[i]));
        Json ev = Json::object()
                      .set("seq", double(cur + 1))
                      .set("tMs", std::floor(tMs))
                      .set("token", hex32(token))
                      .set("tokenForm", descForm ? "descriptor" : "record")
                      .set("argc", int(argc))
                      .set("retc", int(retc))
                      .set("threadId", double(tid))
                      .set("scriptHash", hex32(sh))
                      .set("args", std::move(aArr));
        ev.set("nameHash", descForm && nameHash ? Json(hex32(nameHash)) : Json());
        if (handlerRva) ev.set("rva", hex32(handlerRva));
        events.push(std::move(ev));
    }
    const int evCount = int(events.a.size());
    return envelope("verified", "engine.hooks", "events",
                    Json::object()
                        .set("events", std::move(events))
                        .set("count", evCount)
                        .set("headSeq", double(head))
                        .set("nextSeq", double(std::max(nextSeq, cur)))
                        .set("droppedBefore", double(oldest))
                        .set("methods", true)
                        .set("watching", g_watchMethods.load(std::memory_order_relaxed))
                        .set("installed", g_methodHookInstalled.load(std::memory_order_acquire)),
                    Json::object().set("method", "method-invoker-ring"));
}

Json opHookEvents(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const auto forgot = g_cleared.find({connId, connGen});
    const Cleared floor = forgot == g_cleared.end() ? Cleared{} : forgot->second;
    const uint64_t asked = uint64_t(std::max(0.0, req.num("since", 0.0)));
    const uint64_t since = std::max(asked, req.boolean("methods", false) ? floor.methods : req.str("name").empty() ? floor.natives : uint64_t(0));
    const size_t limit = size_t(std::max(1.0, std::min(1000.0, req.num("limit", 200.0))));
    uint64_t filterNative = 0;
    if (const Json* fn = req.get("native")) parseU64Field(*fn, filterNative);
    uint64_t filterScript = 0;
    if (const Json* fs = req.get("scriptHash")) parseU64Field(*fs, filterScript);
    if (req.boolean("methods", false)) return methodEvents(req, since, limit, filterScript);

    // By name: what that watch recorded, from its start to its end.
    const std::string name = req.str("name");
    const Watch* watch = nullptr;
    std::unordered_set<uint64_t> own;
    if (!name.empty()) {
        watch = findWatch(name);
        if (!watch) { err = "hook.events: no watch is named \"" + name + "\" (" + runningWatches() + "; hook.list has those that ended too)"; return {}; }
        if (!watch->all) for (const auto& n : watch->natives) own.insert(n.id);
    }

    const uint64_t ringHead = g_ringSeq.load(std::memory_order_acquire);
    const uint64_t oldest = ringHead > kRingCap ? (ringHead - kRingCap) : 0;
    const uint64_t head = watch && !watch->running ? std::min(ringHead, watch->lastSeq) : ringHead;
    uint64_t cur = std::max({since, oldest, watch ? watch->firstSeq : uint64_t(0)});

    Json events = Json::array();
    uint64_t nextSeq = cur;
    for (; cur < head && events.a.size() < limit; ++cur) {
        const HookEvent& slot = g_ring[cur & kRingMask];
        const uint64_t r1 = slot.readySeq.load(std::memory_order_acquire);
        if (r1 != cur + 1) continue;

        // Snapshot pod fields and verify no wraparound overwrote the slot during copy
        const uint64_t seq = slot.seq;
        const double tMs = slot.tMs;
        const uint64_t natId = slot.nativeId;
        const uint32_t rva = slot.handlerRva;
        const uint32_t tid = slot.threadId;
        const uint32_t sh = slot.scriptHash;
        const uint32_t evFlags = slot.flags;
        const uint32_t argc = std::min<uint32_t>(slot.argc, 16u);
        const uint32_t retc = std::min<uint32_t>(slot.retc, 4u);
        uint64_t args[16] = {};
        uint64_t ret[4] = {};
        if (argc) std::memcpy(args, slot.args, argc * sizeof(uint64_t));
        if (retc) std::memcpy(ret, slot.ret, retc * sizeof(uint64_t));
        const uint8_t objIdx = slot.objArgIdx;
        const uint64_t objPtr = slot.objPtr;
        const uint64_t objTypeHash = slot.objTypeHash;
        const uint32_t objNameJoaat = slot.objNameJoaat;
        const uint16_t objSize = slot.objSize;
        const uint16_t objDumpLen = std::min<uint16_t>(slot.objDumpLen, uint16_t(128));
        uint8_t objDump[128] = {};
        if (objDumpLen) std::memcpy(objDump, slot.objDump, objDumpLen);

        const uint64_t r2 = slot.readySeq.load(std::memory_order_acquire);
        if (r2 != r1) continue;
        nextSeq = cur + 1;

        if (filterNative && natId != filterNative && uint64_t(rva) != filterNative) continue;
        if (filterScript && uint64_t(sh) != filterScript) continue;
        if (watch && !watch->all && !own.count(natId)) continue;

        Json aArr = Json::array();
        for (uint32_t i = 0; i < argc; ++i) aArr.push(hex(args[i]));
        Json rArr = Json::array();
        for (uint32_t i = 0; i < retc; ++i) rArr.push(hex(ret[i]));

        Json ev = Json::object()
                      .set("seq", double(seq))
                      .set("tMs", std::floor(tMs))
                      .set("nativeId", hex(natId))
                      .set("rva", hex32(rva))
                      .set("threadId", double(tid))
                      .set("scriptHash", hex32(sh))
                      .set("argc", int(argc))
                      .set("retc", int(retc))
                      .set("args", std::move(aArr))
                      .set("ret", std::move(rArr));
        if (objIdx != 0xFF && objPtr) {
            ev.set("object", Json::object()
                                 .set("argIndex", int(objIdx))
                                 .set("ptr", hex(objPtr))
                                 .set("typeHash", hex(objTypeHash))
                                 .set("nameJoaat", hex32(objNameJoaat))
                                 .set("instanceSize", int(objSize))
                                 .set("hex", bytesToHex(objDump, objDumpLen)));
        }
        events.push(std::move(ev));
    }

    const int evCount = int(events.a.size());
    Json out = Json::object();
    if (watch) out.set("watch", watchJson(*watch));
    return envelope("verified", "engine.hooks", "events",
                    out
                        .set("events", std::move(events))
                        .set("count", evCount)
                        .set("headSeq", double(head))
                        .set("nextSeq", double(std::max(nextSeq, cur)))
                        .set("droppedBefore", double(oldest)),
                    Json::object().set("method", "lockfree-ring"));
}

Json opHookList(const Json& /*req*/, int connId, uint64_t connGen, std::string& /*err*/) {
    Json items = Json::array();
    if (simAdapter()) {
        for (const auto& kv : g_simWatch.flags) {
            if (!kv.second) continue;
            items.push(Json::object()
                           .set("nativeId", hex(kv.first))
                           .set("log", (kv.second & kFlagLog) != 0)
                           .set("inspectObjects", (kv.second & kFlagInspectObj) != 0)
                           .set("override", (kv.second & kFlagOverrideRet) != 0)
                           .set("block", (kv.second & kFlagBlockCall) != 0));
        }
    } else {
        for (uint32_t i = 0; i < g_slotCount; ++i) {
            const uint32_t f = g_watchFlags[i].load(std::memory_order_relaxed);
            if (!f) continue;
            items.push(Json::object()
                           .set("nativeId", hex(g_slots[i].nativeId))
                           .set("rva", hex32(g_slots[i].rva))
                           .set("log", (f & kFlagLog) != 0)
                           .set("inspectObjects", (f & kFlagInspectObj) != 0)
                           .set("override", (f & kFlagOverrideRet) != 0)
                           .set("block", (f & kFlagBlockCall) != 0)
                           .set("overrideValue", hex(g_overrideVal[i].load(std::memory_order_relaxed)))
                           .set("hits", double(g_hitCount[i].load(std::memory_order_relaxed))));
        }
    }
    const int hookCount = int(items.a.size());
    Json watches = Json::array();
    for (const Watch& w : g_watches) watches.push(watchJson(w).set("mine", w.of(connId, connGen)));
    return envelope("verified", "engine.hooks", "list",
                    Json::object()
                        .set("watches", std::move(watches))
                        .set("watchAll", simAdapter() ? g_simWatch.watchAll : g_watchAll.load(std::memory_order_relaxed))
                        .set("hooks", std::move(items))
                        .set("count", hookCount));
}

// Forgets what was recorded. The rings are shared by all clients: for one client its own reading begins anew here (and its
// watches that ended go), while the others still read everything. force: true empties the rings for everybody.
Json opHookClear(const Json& req, int connId, uint64_t connGen, std::string& err) {
    bool force = false;
    if (!readForce(req, "hook.clear", force, err)) return {};
    if (const Json* given = req.get("name")) {
        Watch* w = given->isStr() && !given->s.empty() ? findWatch(given->s) : nullptr;
        if (!w) { err = "hook.clear: no watch is named " + given->dump().substr(0, 80) + " (" + runningWatches() + "; hook.list has those that ended too)"; return {}; }
        if (!force && !w->of(connId, connGen)) {
            const std::string who = runtimeWho(w->conn, w->gen);
            return envelope("refused", "engine.hooks", "clear", Json::object().set("name", w->name).set("owner", who), {}, {},
                            "what the watch \"" + w->name + "\" recorded is of " + who + "; force: true forgets it all the same");
        }
        w->firstSeq = w->running ? g_ringSeq.load(std::memory_order_acquire) : w->lastSeq;
        return envelope("verified", "engine.hooks", "clear", Json::object().set("cleared", true).set("name", w->name));
    }
    if (!force) {
        const uint64_t head = g_ringSeq.load(std::memory_order_acquire);
        g_cleared[{connId, connGen}] = Cleared{head, g_methodSeq.load(std::memory_order_acquire)};
        g_watches.erase(std::remove_if(g_watches.begin(), g_watches.end(), [&](const Watch& w) { return !w.running && w.of(connId, connGen); }), g_watches.end());
        int mine = 0, others = 0;
        for (Watch& w : g_watches) {
            if (w.of(connId, connGen)) { w.firstSeq = head; ++mine; }
            else ++others;
        }
        return envelope("verified", "engine.hooks", "clear", Json::object().set("cleared", true).set("watches", mine).set("othersKept", others));
    }
    g_cleared.clear();
    for (uint64_t i = 0; i < kRingCap; ++i) g_ring[i].readySeq.store(0, std::memory_order_relaxed);
    g_ringSeq.store(0, std::memory_order_release);
    for (uint64_t i = 0; i < kMethodRingCap; ++i) g_methodRing[i].readySeq.store(0, std::memory_order_relaxed);
    g_methodSeq.store(0, std::memory_order_release);
    g_totalObserved.store(0, std::memory_order_relaxed);
    g_hookStartMs = nowMs();
    g_watches.erase(std::remove_if(g_watches.begin(), g_watches.end(), [](const Watch& w) { return !w.running; }), g_watches.end());
    for (Watch& w : g_watches) w.firstSeq = 0;
    return envelope("verified", "engine.hooks", "clear", Json::object().set("cleared", true));
}

// ---- Direct Native Call with Lock-Depth Repair ----------------------------------------------
Json opNativeCallDirect(const Json& req, std::string& err) {
    if (g_sessionPoisoned.load(std::memory_order_acquire)) {
        return envelope("refused", "engine.hooks", "native.callDirect", {}, {}, {},
                        "session poisoned by previous stack overflow or guard page fault; restart game");
    }

    uint64_t natId = 0, rvaArg = 0;
    const bool hasId = (req.has("nativeId") && parseU64Field(*req.get("nativeId"), natId)) ||
                       (req.has("native") && parseU64Field(*req.get("native"), natId));
    const bool hasRva = req.has("rva") && parseU64Field(*req.get("rva"), rvaArg);
    if (!hasId && !hasRva) {
        err = "native.callDirect: \"nativeId\" (64-bit native hash) or \"rva\" required";
        return {};
    }

    const Json* uv = req.get("unsafe");
    const bool unsafe = uv && uv->t == Json::Bool && uv->b;
    if (hasId && !unsafe && isNativeRefused(natId)) {
        return envelope("refused", "engine.hooks", hex(natId), {}, {}, {},
                        "native " + hex(natId) + " refused: see native.refusals or explicitly set unsafe:true on this call");
    }

    std::vector<uint64_t> args;
    if (const Json* a = req.get("args"); a && a->isArr()) {
        for (const auto& item : a->a) {
            uint64_t cell = 0;
            if (item.t == Json::Bool) cell = item.b ? 1ull : 0ull;
            else if (item.isNum()) cell = static_cast<uint64_t>(static_cast<int64_t>(item.n));
            else if (item.isStr()) parseCell(item.s, cell);
            args.push_back(cell);
        }
    }
    const int32_t retc = int32_t(std::max(0.0, std::min(16.0, req.num("retc", 4.0))));

    if (simAdapter()) {
        uint64_t out[16] = {};
        const unsigned code = rawCall(natId, args.data(), args.size(), out, unsafe);
        Json rArr = Json::array();
        for (int i = 0; i < retc; ++i) rArr.push(hex(out[i]));
        return envelope(code == 0 ? "verified" : "failed", "engine.hooks", hex(natId),
                        Json::object().set("ret", std::move(rArr)).set("fault", double(code)).set("lockLeak", 0).set("simulated", true),
                        Json::object().set("method", "sim-direct-native"));
    }

    if (!ensureNativeScan(&err)) {
        const std::string why = err; err.clear();
        return envelope("unsupported", "engine.hooks", hasId ? hex(natId) : hex(rvaArg), {}, {}, {}, why);
    }

    uint32_t rva = 0;
    if (hasId) {
        auto it = g_idToSlot.find(natId);
        if (it == g_idToSlot.end()) {
            return envelope("failed", "engine.hooks", hex(natId), {}, {}, {},
                            "native id not found in build 1794606036 .pdata scan");
        }
        rva = g_slots[it->second].rva;
    } else {
        if (rvaArg < kRvaTextStart || rvaArg >= kRvaTextEnd) {
            err = "native.callDirect: rva outside .text";
            return {};
        }
        rva = static_cast<uint32_t>(rvaArg);
        for (const auto& sl : g_slots) {
            if (sl.rva == rva) { natId = sl.nativeId; break; }
        }
        if (!unsafe && natId && isNativeRefused(natId)) {
            return envelope("refused", "engine.hooks", hex(natId), {}, {}, {},
                            "native " + hex(natId) + " refused: see native.refusals or explicitly set unsafe:true on this call");
        }
    }

    uint8_t* tls = findGameTlsBlock();
    if (!tls) {
        return envelope("unavailable", "engine.hooks", hex(natId ? natId : rva), {}, {}, {},
                        "no active game script TLS context on current fiber");
    }

    const uint64_t base = gameBaseAddr();
    const bool canReleaseLock = checkSig(kRvaLockRelease, kSigLockRelease, sizeof(kSigLockRelease));
    uint64_t retBuf[16] = {};
    NativeContext ctx{};
    ctx.args = args.empty() ? nullptr : args.data();
    ctx.ret = retc > 0 ? retBuf : nullptr;
    ctx.argc = int32_t(args.size());
    ctx.retc = retc;

    auto handler = reinterpret_cast<NativeHandler>(base + rva);
    const DirectCallResult res = execDirectNative(handler, &ctx, base, tls, canReleaseLock);

    if (res.fault != 0) {
        if (res.fault == STATUS_STACK_OVERFLOW || res.fault == STATUS_GUARD_PAGE_VIOLATION) {
            g_sessionPoisoned.store(true, std::memory_order_release);
        }
        const uint64_t faultRva = (res.faultRip >= base && res.faultRip < base + b1794606036::kImageSize)
                                      ? (res.faultRip - base)
                                      : 0;
        return envelope("failed", "engine.hooks", hex(natId ? natId : rva),
                        Json::object()
                            .set("handlerRva", hex32(rva))
                            .set("fault", hex32(res.fault))
                            .set("faultRip", hex(res.faultRip))
                            .set("faultRva", hex(faultRva))
                            .set("lockLeak", double(res.lockLeak))
                            .set("lockRepaired", canReleaseLock),
                        Json::object().set("method", "direct-native-seh"), {},
                        "native handler faulted with exception " + hex32(res.fault));
    }

    Json rArr = Json::array();
    for (int i = 0; i < retc; ++i) rArr.push(hex(retBuf[i]));
    return envelope("verified", "engine.hooks", hex(natId ? natId : rva),
                    Json::object()
                        .set("nativeId", hex(natId))
                        .set("handlerRva", hex32(rva))
                        .set("ret", std::move(rArr))
                        .set("retc", retc)
                        .set("fault", 0)
                        .set("lockLeak", 0),
                    Json::object().set("method", "direct-native-seh"));
}

// ---- Guarded Memory & Pattern Workbench -----------------------------------------------------
Json opMemBase(const Json& /*req*/, std::string& /*err*/) {
    const uint64_t base = gameBaseAddr();
    return envelope("verified", "engine.mem", "base",
                    Json::object()
                        .set("gameBase", hex(base))
                        .set("build", double(gameBuild()))
                        .set("imageSize", hex(b1794606036::kImageSize))
                        .set("simulated", simAdapter() != nullptr),
                    Json::object().set("method", "image-base"));
}

static bool parseAddrSpec(const Json& v, uint64_t base, uint64_t& addrOut) {
    if (v.isStr()) {
        std::string s = lowerStr(v.s);
        if (s.rfind("base+", 0) == 0 || s.rfind("image+", 0) == 0) {
            uint64_t rva = 0;
            const size_t plus = s.find('+');
            if (!base || !parseCell(s.substr(plus + 1), rva)) return false;
            addrOut = base + rva;
            return true;
        }
    }
    return parseU64Field(v, addrOut) && addrOut >= 0x10000ull;
}

static bool resolveMemAddr(const Json& req, uint64_t& addrOut, std::string& err) {
    const uint64_t base = gameBaseAddr();
    if (req.has("rva")) {
        uint64_t rva = 0;
        if (!parseU64Field(*req.get("rva"), rva)) { err = "invalid \"rva\""; return false; }
        if (!base) { err = "game base unavailable"; return false; }
        addrOut = base + rva;
        return true;
    }
    if (const Json* a = req.get("address"); a != nullptr) {
        if (!parseAddrSpec(*a, base, addrOut)) { err = "invalid \"address\""; return false; }
        return true;
    }
    if (const Json* a = req.get("addr"); a != nullptr) {
        if (!parseAddrSpec(*a, base, addrOut)) { err = "invalid \"addr\""; return false; }
        return true;
    }
    err = "provide \"address\", \"addr\", or \"rva\"";
    return false;
}

static Json readTypedValue(uint64_t addr, const std::string& type, size_t sizeReq, std::string& why) {
    if (type == "u8") {
        uint8_t v = 0;
        if (!readMem(addr, &v, 1)) { why = "unreadable"; return {}; }
        return Json(double(v));
    }
    if (type == "i8") {
        int8_t v = 0;
        if (!readMem(addr, &v, 1)) { why = "unreadable"; return {}; }
        return Json(double(v));
    }
    if (type == "i16") {
        int16_t v = 0;
        if (!readMem(addr, &v, 2)) { why = "unreadable"; return {}; }
        return Json(double(v));
    }
    if (type == "u16") {
        uint16_t v = 0;
        if (!readMem(addr, &v, 2)) { why = "unreadable"; return {}; }
        return Json(double(v));
    }
    if (type == "u32") {
        uint32_t v = 0;
        if (!readMem(addr, &v, 4)) { why = "unreadable"; return {}; }
        return Json::object().set("dec", double(v)).set("hex", hex32(v));
    }
    if (type == "i32") {
        int32_t v = 0;
        if (!readMem(addr, &v, 4)) { why = "unreadable"; return {}; }
        return Json(double(v));
    }
    if (type == "u64" || type == "ptr") {
        uint64_t v = 0;
        if (!readMem(addr, &v, 8)) { why = "unreadable"; return {}; }
        return Json(hex(v));
    }
    if (type == "i64") {
        int64_t v = 0;
        if (!readMem(addr, &v, 8)) { why = "unreadable"; return {}; }
        return Json(hex(uint64_t(v)));
    }
    if (type == "f32") {
        float v = 0;
        if (!readMem(addr, &v, 4)) { why = "unreadable"; return {}; }
        return std::isfinite(v) ? Json(double(v)) : Json("NaN");
    }
    if (type == "f64") {
        double v = 0;
        if (!readMem(addr, &v, 8)) { why = "unreadable"; return {}; }
        return std::isfinite(v) ? Json(v) : Json("NaN");
    }
    if (type == "vec3") {
        float v[3] = {};
        if (!readMem(addr, v, 12)) { why = "unreadable"; return {}; }
        return Json::array().push(v[0]).push(v[1]).push(v[2]);
    }
    if (type == "cstr") {
        const size_t n = std::min<size_t>(std::max<size_t>(1, sizeReq), 512);
        std::vector<char> buf(n + 1, 0);
        if (!readMem(addr, buf.data(), n)) { why = "unreadable"; return {}; }
        return Json(std::string(buf.data()));
    }
    // default: bytes
    const size_t n = std::min<size_t>(std::max<size_t>(1, sizeReq), 4096);
    std::vector<uint8_t> buf(n);
    if (!readMem(addr, buf.data(), n)) { why = "unreadable"; return {}; }
    return Json(bytesToHex(buf.data(), n));
}

Json opMemRead(const Json& req, std::string& err) {
    if (simAdapter()) {
        return envelope("verified", "engine.mem", "sim",
                        Json::object().set("simulated", true).set("type", req.str("type", "u64")).set("data", "0x0"),
                        Json::object().set("method", "sim-mem-read"));
    }
    uint64_t addr = 0;
    if (!resolveMemAddr(req, addr, err)) return {};
    const std::string type = req.str("type", "bytes");
    const size_t sz = size_t(std::max(1.0, std::min(65536.0, req.num("size", 64.0))));
    std::string why;
    // count: that many values of the type, one after the other.
    static const std::map<std::string, size_t> kWide{{"u8", 1}, {"i8", 1}, {"u16", 2}, {"i16", 2}, {"u32", 4}, {"i32", 4}, {"u64", 8}, {"i64", 8}, {"ptr", 8}, {"f32", 4}, {"f64", 8}, {"vec3", 12}};
    const size_t count = size_t(std::max(1.0, std::min(4096.0, req.num("count", 1.0))));
    const auto wide = kWide.find(type);
    Json data;
    if (count > 1) {
        if (wide == kWide.end()) { err = "mem.read: count goes with a type of a fixed size, not with " + type; return {}; }
        data = Json::array();
        for (size_t i = 0; i < count && why.empty(); ++i) data.push(readTypedValue(addr + i * wide->second, type, sz, why));
    } else data = readTypedValue(addr, type, sz, why);
    if (!why.empty()) {
        return envelope("failed", "engine.mem", hex(addr), {}, {}, {}, "memory unreadable at " + hex(addr));
    }
    return envelope("verified", "engine.mem", hex(addr),
                    Json::object().set("addr", hex(addr)).set("type", type).set("data", std::move(data)),
                    Json::object().set("method", "seh-mem-read"));
}

static bool sehWriteBytes(void* dst, const void* src, size_t n) {
    __try {
        std::memcpy(dst, src, n);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return false;
    }
}

static size_t sehScanChunk(const uint8_t* p, size_t len, uint64_t rva, const uint8_t* needle, const uint8_t* mask,
                           size_t plen, uint64_t* outRvas, size_t maxOut) {
    size_t found = 0;
    const uint8_t first = needle[0];
    const bool firstWild = (mask[0] == 0);
    __try {
        for (size_t i = 0; i + plen <= len && found < maxOut; ++i) {
            if (!firstWild && p[i] != first) continue;
            bool hit = true;
            for (size_t k = 1; k < plen; ++k) {
                if (mask[k] && p[i + k] != needle[k]) { hit = false; break; }
            }
            if (hit) outRvas[found++] = rva + i;
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {}
    return found;
}

Json opMemWrite(const Json& req, std::string& err) {
    if (!req.boolean("confirm", false)) {
        return envelope("refused", "engine.mem", "write", {}, {}, {},
                        "mem.write requires explicit confirm: true");
    }
    if (simAdapter()) {
        return envelope("verified", "engine.mem", "sim",
                        Json::object().set("simulated", true).set("written", true));
    }
    uint64_t addr = 0;
    if (!resolveMemAddr(req, addr, err)) return {};

    const uint64_t base = gameBaseAddr();
    const bool inText = (addr >= base + kRvaTextStart && addr < base + kRvaTextEnd);
    if (inText && !req.boolean("allowCode", false)) {
        return envelope("refused", "engine.mem", hex(addr), {}, {}, {},
                        "refusing to write inside .text without allowCode: true");
    }

    const bool hasHex = req.has("hex") && req.get("hex")->isStr();
    const std::string type = hasHex ? "bytes" : req.str("type", "u32");
    const Json* vv = hasHex ? req.get("hex") : req.get("value");
    if (!vv) { err = "mem.write: \"value\" or \"hex\" required"; return {}; }

    std::vector<uint8_t> buf;
    if (type == "bytes") {
        if (!vv->isStr() || !hexToBytes(vv->s, buf)) { err = "mem.write: invalid hex bytes"; return {}; }
    } else if (type == "u8") {
        uint8_t v = uint8_t(vv->n); buf.assign(&v, &v + 1);
    } else if (type == "u16") {
        uint16_t v = uint16_t(vv->n); buf.resize(2); std::memcpy(buf.data(), &v, 2);
    } else if (type == "u32" || type == "i32") {
        uint64_t raw = 0; parseU64Field(*vv, raw);
        uint32_t v = uint32_t(raw); buf.resize(4); std::memcpy(buf.data(), &v, 4);
    } else if (type == "u64" || type == "i64") {
        uint64_t v = 0; parseU64Field(*vv, v); buf.resize(8); std::memcpy(buf.data(), &v, 8);
    } else if (type == "f32") {
        float v = float(vv->n); buf.resize(4); std::memcpy(buf.data(), &v, 4);
    } else if (type == "f64") {
        double v = vv->n; buf.resize(8); std::memcpy(buf.data(), &v, 8);
    } else {
        err = "mem.write: unsupported type \"" + type + "\"";
        return {};
    }
    if (buf.empty() || buf.size() > 256) { err = "mem.write: write size must be 1..256 bytes"; return {}; }
    if (!readable(addr, buf.size())) {
        return envelope("failed", "engine.mem", hex(addr), {}, {}, {}, "target address not committed/readable");
    }

    std::vector<uint8_t> before(buf.size());
    readMem(addr, before.data(), before.size());

    bool ok = false;
    DWORD oldProt = 0;
    const bool needProt = inText;
    if (!needProt || VirtualProtect(reinterpret_cast<void*>(addr), buf.size(), PAGE_EXECUTE_READWRITE, &oldProt)) {
        ok = sehWriteBytes(reinterpret_cast<void*>(addr), buf.data(), buf.size());
        if (needProt) {
            FlushInstructionCache(GetCurrentProcess(), reinterpret_cast<const void*>(addr), buf.size());
            DWORD ig = 0;
            VirtualProtect(reinterpret_cast<void*>(addr), buf.size(), oldProt, &ig);
        }
    }

    std::vector<uint8_t> after(buf.size());
    const bool rb = ok && readMem(addr, after.data(), after.size()) && after == buf;
    return envelope(rb ? "verified" : "failed", "engine.mem", hex(addr),
                    Json::object()
                        .set("addr", hex(addr))
                        .set("before", bytesToHex(before.data(), before.size()))
                        .set("after", bytesToHex(after.data(), after.size()))
                        .set("bytes", int(buf.size())),
                    Json::object().set("method", "mem-write-readback"), {},
                    rb ? "" : "write failed or readback mismatch");
}

Json opMemScan(const Json& req, std::string& err) {
    const std::string pat = req.str("pattern");
    std::vector<uint8_t> needle, mask;
    if (!parsePattern(pat, needle, mask)) {
        err = "mem.scan: invalid IDA pattern (e.g. \"48 8B 0D ? ? ? ?\")";
        return {};
    }
    const size_t limit = size_t(std::max(1.0, std::min(64.0, req.num("limit", 16.0))));
    if (simAdapter()) {
        return envelope("verified", "engine.mem", "scan",
                        Json::object().set("matches", Json::array()).set("count", 0).set("simulated", true));
    }

    const uint64_t base = gameBaseAddr();
    if (!base) return envelope("unavailable", "engine.mem", "scan", {}, {}, {}, "game base unavailable");
    uint64_t startRva = kRvaTextStart;
    if (req.has("startRva")) parseU64Field(*req.get("startRva"), startRva);
    else if (req.has("from")) {
        uint64_t fromAddr = 0;
        if (parseAddrSpec(*req.get("from"), base, fromAddr) && fromAddr >= base && fromAddr < base + b1794606036::kImageSize) {
            startRva = fromAddr - base;
        }
    }
    uint64_t scanSize = (kRvaTextEnd > startRva) ? (kRvaTextEnd - startRva) : 0;
    if (req.has("size")) {
        uint64_t reqSz = 0;
        if (parseU64Field(*req.get("size"), reqSz)) scanSize = std::min<uint64_t>(reqSz, b1794606036::kImageSize - startRva);
    }
    if (scanSize < needle.size()) {
        return envelope("verified", "engine.mem", "scan", Json::object().set("matches", Json::array()).set("count", 0));
    }

    Json matches = Json::array();
    const uint64_t endRva = startRva + scanSize;
    const size_t plen = needle.size();

    // Scan page-by-page safely with VirtualQuery + SEH
    uint64_t rva = startRva;
    uint64_t hitBuf[64] = {};
    while (rva + plen <= endRva && matches.a.size() < limit) {
        MEMORY_BASIC_INFORMATION mi{};
        if (!VirtualQuery(reinterpret_cast<const void*>(base + rva), &mi, sizeof(mi))) break;
        const uint64_t regionEnd = reinterpret_cast<uint64_t>(mi.BaseAddress) + mi.RegionSize;
        const uint64_t chunkEnd = std::min<uint64_t>(endRva, regionEnd > base ? (regionEnd - base) : rva);
        const bool okProt = (mi.State == MEM_COMMIT) && !(mi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) && (mi.Protect & 0xEE);
        if (okProt && chunkEnd >= rva + plen) {
            const uint8_t* p = reinterpret_cast<const uint8_t*>(base + rva);
            const size_t len = size_t(chunkEnd - rva);
            const size_t remain = std::min<size_t>(limit - matches.a.size(), 64);
            const size_t got = sehScanChunk(p, len, rva, needle.data(), mask.data(), plen, hitBuf, remain);
            for (size_t h = 0; h < got; ++h) {
                matches.push(Json::object().set("rva", hex(hitBuf[h])).set("addr", hex(base + hitBuf[h])));
            }
        }
        rva = std::max(rva + 0x1000, chunkEnd);
    }

    const int matchCount = int(matches.a.size());
    return envelope("verified", "engine.mem", "scan",
                    Json::object().set("pattern", pat).set("matches", std::move(matches)).set("count", matchCount),
                    Json::object().set("method", "ida-pattern-scan"));
}

Json opMemDeref(const Json& req, std::string& err) {
    if (simAdapter()) {
        return envelope("verified", "engine.mem", "deref",
                        Json::object().set("simulated", true).set("finalAddr", "0x0").set("data", "0x0"));
    }
    uint64_t cur = 0;
    if (!resolveMemAddr(req, cur, err)) return {};

    Json chain = Json::array();
    chain.push(hex(cur));
    if (const Json* offs = req.get("offsets"); offs && offs->isArr()) {
        for (size_t i = 0; i < offs->a.size(); ++i) {
            uint64_t ptr = 0;
            if (!readMem(cur, &ptr, 8) || ptr < 0x10000ull || ptr > 0x7FFFFFFEFFFFull) {
                return envelope("failed", "engine.mem", hex(cur),
                                Json::object().set("chain", std::move(chain)).set("stoppedAtStep", int(i)),
                                {}, {}, "null or unreadable pointer at chain step " + std::to_string(i));
            }
            int64_t off = 0;
            if (offs->a[i].isNum()) off = int64_t(offs->a[i].n);
            else if (offs->a[i].isStr()) { uint64_t u = 0; parseCell(offs->a[i].s, u); off = int64_t(u); }
            cur = uint64_t(int64_t(ptr) + off);
            chain.push(hex(cur));
        }
    }

    const std::string finalType = req.str("finalType", "u64");
    const size_t sz = size_t(std::max(1.0, std::min(1024.0, req.num("size", 32.0))));
    std::string why;
    Json data = readTypedValue(cur, finalType, sz, why);
    if (!why.empty()) {
        return envelope("failed", "engine.mem", hex(cur),
                        Json::object().set("chain", std::move(chain)).set("finalAddr", hex(cur)),
                        {}, {}, "final address unreadable");
    }
    return envelope("verified", "engine.mem", hex(cur),
                    Json::object()
                        .set("chain", std::move(chain))
                        .set("finalAddr", hex(cur))
                        .set("type", finalType)
                        .set("data", std::move(data)),
                    Json::object().set("method", "pointer-chain-deref"));
}

}  // namespace ks
