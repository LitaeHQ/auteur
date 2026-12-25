// Auteur - Guarded engine primitives, PE build/signature validation, and ViceHook native gateway.
#include "engine/engine.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <iterator>

// Provided by auteur.cpp so existing marker & journal stay unified across all translation units.
extern unsigned ksRawCallNative(uint64_t id, const uint64_t* cells, size_t n, uint64_t* out16, bool unsafe);
extern bool ksIsNativeRefused(uint64_t id);
extern void ksSetMarkerMeta(const char* op, const char* phase, const char* target);
extern void ksJournalLine(const char* mark, uint64_t seq, const std::string& text);
extern void ksSetMarkerFlight(const char* text);

namespace ks {

double realMs() {
    static LARGE_INTEGER freq = [] {
        LARGE_INTEGER f{};
        QueryPerformanceFrequency(&f);
        return f;
    }();
    LARGE_INTEGER c{};
    QueryPerformanceCounter(&c);
    return double(c.QuadPart) * 1000.0 / double(freq.QuadPart);
}
namespace { std::atomic<double> g_stoodStillMs{0}; }
double nowMs() { return realMs() - g_stoodStillMs.load(std::memory_order_relaxed); }
void clockSkip(double ms) { if (ms > 0) g_stoodStillMs = g_stoodStillMs + ms; }

std::string hex(uint64_t v) {
    char b[24];
    snprintf(b, sizeof b, "0x%llX", static_cast<unsigned long long>(v));
    return b;
}

std::string hex32(uint32_t v) {
    char b[16];
    snprintf(b, sizeof b, "0x%08X", static_cast<unsigned>(v));
    return b;
}

bool parseCell(const std::string& s, uint64_t& out) {
    if (s.empty()) return false;
    char* end = nullptr;
    const bool isHex = s.size() > 2 && s[0] == '0' && (s[1] == 'x' || s[1] == 'X');
    if (s[0] == '-') out = uint64_t(strtoll(s.c_str(), &end, 10));
    else out = strtoull(s.c_str(), &end, isHex ? 16 : 10);
    return end != s.c_str() && *end == 0;
}

bool parseEntStr(const std::string& s, Ent& out) {
    const size_t col = s.find(':');
    if (col == std::string::npos) return false;
    uint64_t a = 0, b = 0;
    if (!parseCell(s.substr(0, col), a) || !parseCell(s.substr(col + 1), b)) return false;
    out = Ent{a, b};
    return out.valid();
}

std::string entStr(Ent e) { return hex(e.a) + ":" + hex(e.b); }

Json entJson(Ent e) {
    Json arr = Json::array();
    arr.push(hex(e.a)).push(hex(e.b));
    return arr;
}

std::string lowerStr(std::string s) {
    for (char& c : s)
        if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
    return s;
}

uint32_t joaat(const char* s) {
    uint32_t h = 0;
    for (; s && *s; ++s) {
        unsigned char c = static_cast<unsigned char>(*s);
        if (c >= 'A' && c <= 'Z') c = static_cast<unsigned char>(c - 'A' + 'a');
        h += c;
        h += (h << 10);
        h ^= (h >> 6);
    }
    h += (h << 3);
    h ^= (h >> 11);
    h += (h << 15);
    return h;
}

static inline uint64_t rotl64(uint64_t x, int r) { return (x << r) | (x >> (64 - r)); }
static inline uint64_t fmix64(uint64_t k) {
    k ^= k >> 33;
    k *= 0xff51afd7ed558ccdULL;
    k ^= k >> 33;
    k *= 0xc4ceb9fe1a85ec53ULL;
    k ^= k >> 33;
    return k;
}

uint64_t modelKey(const std::string& name) {
    if (name.size() > 2 && name[0] == '0' && (name[1] == 'x' || name[1] == 'X')) {
        uint64_t v = 0;
        if (parseCell(name, v)) return v;
    }
    const std::string s = lowerStr(name);
    const uint8_t* data = reinterpret_cast<const uint8_t*>(s.data());
    const size_t len = s.size();
    const size_t nblocks = len / 16;
    uint64_t h1 = 0, h2 = 0;
    const uint64_t c1 = 0x87c37b91114253d5ULL, c2 = 0x4cf5ad432745937fULL;
    for (size_t i = 0; i < nblocks; ++i) {
        uint64_t k1 = 0, k2 = 0;
        std::memcpy(&k1, data + i * 16, 8);
        std::memcpy(&k2, data + i * 16 + 8, 8);
        k1 *= c1; k1 = rotl64(k1, 31); k1 *= c2; h1 ^= k1;
        h1 = rotl64(h1, 27); h1 += h2; h1 = h1 * 5 + 0x52dce729;
        k2 *= c2; k2 = rotl64(k2, 33); k2 *= c1; h2 ^= k2;
        h2 = rotl64(h2, 31); h2 += h1; h2 = h2 * 5 + 0x38495ab5;
    }
    const uint8_t* tail = data + nblocks * 16;
    uint64_t k1 = 0, k2 = 0;
    switch (len & 15) {
    case 15: k2 ^= uint64_t(tail[14]) << 48; [[fallthrough]];
    case 14: k2 ^= uint64_t(tail[13]) << 40; [[fallthrough]];
    case 13: k2 ^= uint64_t(tail[12]) << 32; [[fallthrough]];
    case 12: k2 ^= uint64_t(tail[11]) << 24; [[fallthrough]];
    case 11: k2 ^= uint64_t(tail[10]) << 16; [[fallthrough]];
    case 10: k2 ^= uint64_t(tail[9]) << 8; [[fallthrough]];
    case 9:  k2 ^= uint64_t(tail[8]);
             k2 *= c2; k2 = rotl64(k2, 33); k2 *= c1; h2 ^= k2; [[fallthrough]];
    case 8:  k1 ^= uint64_t(tail[7]) << 56; [[fallthrough]];
    case 7:  k1 ^= uint64_t(tail[6]) << 48; [[fallthrough]];
    case 6:  k1 ^= uint64_t(tail[5]) << 40; [[fallthrough]];
    case 5:  k1 ^= uint64_t(tail[4]) << 32; [[fallthrough]];
    case 4:  k1 ^= uint64_t(tail[3]) << 24; [[fallthrough]];
    case 3:  k1 ^= uint64_t(tail[2]) << 16; [[fallthrough]];
    case 2:  k1 ^= uint64_t(tail[1]) << 8; [[fallthrough]];
    case 1:  k1 ^= uint64_t(tail[0]);
             k1 *= c1; k1 = rotl64(k1, 31); k1 *= c2; h1 ^= k1; break;
    default: break;
    }
    h1 ^= len;
    h2 ^= len;
    h1 += h2;
    h2 += h1;
    h1 = fmix64(h1);
    h2 = fmix64(h2);
    h1 += h2;
    return h1;
}

void setMarkerContext(const char* op, const char* phase, const char* target) {
    ksSetMarkerMeta(op, phase, target);
}
void clearMarkerContext() { ksSetMarkerMeta("", "", ""); }
void setMarkerFlight(const std::string& text) { ksSetMarkerFlight(text.c_str()); }
void journalWrite(const char* mark, uint64_t seq, const std::string& text) { ksJournalLine(mark, seq, text); }

uint32_t gameBuild() { return getGameVersion(); }

uint64_t gameBaseAddr() { return reinterpret_cast<uint64_t>(getGameBase()); }

// The regions of memory found readable, kept from one read to the next. Asking Windows about one address takes 1 to 3 ms
// inside the game, and it used to be asked before every read: a look at the hundred people around the player held the game
// for 0.2 s. One answer covers every address of its region. A large region is asked about again after a minute (the game
// does not give its heaps back), a small one after a few seconds. What changes in between is still safe: every read is
// guarded, and one that faults forgets all regions, so the next asks again. Kerosene's metaped.cpp came to the same
// answer (MIT). One set per thread, so no lock.
struct KnownRegions {
    struct { uint64_t lo, hi, until; } r[128];
    int n, last;
};
thread_local KnownRegions t_known;
std::atomic<uint32_t> g_regionQueries{0};
std::atomic<uint64_t> g_regionNs{0};

bool queryRegion(uint64_t at, uint64_t& lo, uint64_t& hi, uint64_t* allocation) {
    LARGE_INTEGER a{}, b{}, f{};
    QueryPerformanceCounter(&a);
    MEMORY_BASIC_INFORMATION mi{};
    const bool answered = VirtualQuery(reinterpret_cast<const void*>(at), &mi, sizeof(mi)) != 0;
    QueryPerformanceCounter(&b);
    QueryPerformanceFrequency(&f);
    g_regionQueries.fetch_add(1, std::memory_order_relaxed);
    g_regionNs.fetch_add(uint64_t(double(b.QuadPart - a.QuadPart) * 1e9 / double(f.QuadPart)), std::memory_order_relaxed);
    if (!answered || mi.State != MEM_COMMIT || (mi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) || !(mi.Protect & 0xEE)) return false;
    lo = reinterpret_cast<uint64_t>(mi.BaseAddress);
    hi = lo + mi.RegionSize;
    if (allocation) *allocation = reinterpret_cast<uint64_t>(mi.AllocationBase);
    return true;
}

// The end of the readable region that holds the address, or 0.
uint64_t readableEnd(uint64_t at) {
    KnownRegions& k = t_known;
    const uint64_t now = GetTickCount64();
    if (k.last < k.n && at >= k.r[k.last].lo && at < k.r[k.last].hi && now < k.r[k.last].until) return k.r[k.last].hi;
    for (int i = 0; i < k.n; ++i) {
        if (at < k.r[i].lo || at >= k.r[i].hi) continue;
        if (now < k.r[i].until) { k.last = i; return k.r[i].hi; }
        k.r[i] = k.r[--k.n];
        --i;
    }
    uint64_t lo = 0, hi = 0, allocation = 0;
    if (!queryRegion(at, lo, hi, &allocation)) return 0;
    const bool large = hi - lo >= (1ull << 20);
    // An answer starts at the page asked about. For a large region its beginning is asked too: the next address is as
    // likely to lie before this one.
    if (uint64_t first = 0, end = 0; large && allocation && allocation < lo && queryRegion(allocation, first, end, nullptr) && end >= hi) lo = first;
    for (int i = 0; i < k.n; ++i)
        if (k.r[i].lo >= lo && k.r[i].hi <= hi) { k.r[i] = k.r[--k.n]; --i; }
    int slot = k.n;
    if (k.n < int(std::size(k.r))) ++k.n;
    else for (int i = slot = 0; i < k.n; ++i) if (k.r[i].until < k.r[slot].until) slot = i;
    k.r[slot].lo = lo;
    k.r[slot].hi = hi;
    k.r[slot].until = now + (large ? 60000 : 5000);
    k.last = slot;
    return hi;
}

bool readable(uint64_t p, size_t n) {
    if (!n || p < 0x10000ull || p > 0x7FFFFFFEFFFFull || p + n < p) return false;
    for (uint64_t at = p; at < p + n;) {
        const uint64_t end = readableEnd(at);
        if (!end) return false;
        at = end;
    }
    return true;
}

bool readMem(uint64_t p, void* out, size_t n) {
    if (!readable(p, n)) return false;
    __try {
        std::memcpy(out, reinterpret_cast<const void*>(p), n);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        t_known.n = 0;
        return false;
    }
}

Json regionStats() {
    return Json::object().set("queries", double(g_regionQueries.load(std::memory_order_relaxed)))
        .set("ms", std::round(double(g_regionNs.load(std::memory_order_relaxed)) / 1e4) / 100);
}

bool checkSig(uint64_t rva, const uint8_t* sig, size_t len) {
    const uint64_t base = gameBaseAddr();
    if (!base || !sig || !len || len > 64) return false;
    uint8_t buf[64] = {};
    return readMem(base + rva, buf, len) && std::memcmp(buf, sig, len) == 0;
}

unsigned rawCall(uint64_t id, const uint64_t* cells, size_t n, uint64_t (&out16)[16], bool unsafe) {
    return ksRawCallNative(id, cells, n, out16, unsafe);
}
bool isNativeRefused(uint64_t id) { return ksIsNativeRefused(id); }

bool hasNative(uint64_t id) { return nativeExists(id) != FALSE; }

bool callBool(uint64_t id, const uint64_t* cells, size_t n, bool* out, unsigned* fault) {
    uint64_t r[16] = {};
    const unsigned code = rawCall(id, cells, n, r);
    if (fault) *fault = code;
    if (code) return false;
    if (out) *out = (r[0] & 0xFFFFFFFFull) != 0;
    return true;
}

bool callInt(uint64_t id, const uint64_t* cells, size_t n, int64_t* out, unsigned* fault) {
    uint64_t r[16] = {};
    const unsigned code = rawCall(id, cells, n, r);
    if (fault) *fault = code;
    if (code) return false;
    if (out) *out = static_cast<int64_t>(static_cast<int32_t>(r[0] & 0xFFFFFFFFull));
    return true;
}

bool callFloat(uint64_t id, const uint64_t* cells, size_t n, float* out, unsigned* fault) {
    uint64_t r[16] = {};
    const unsigned code = rawCall(id, cells, n, r);
    if (fault) *fault = code;
    if (code) return false;
    if (out) *out = cellF(r[0]);
    return true;
}

bool callEnt(uint64_t id, const uint64_t* cells, size_t n, Ent* out, unsigned* fault) {
    uint64_t r[16] = {};
    const unsigned code = rawCall(id, cells, n, r);
    if (fault) *fault = code;
    if (code) return false;
    if (out) *out = Ent{r[0], r[1]};
    return true;
}

bool callVec3(uint64_t id, const uint64_t* cells, size_t n, Vec3* out, unsigned* fault) {
    uint64_t r[16] = {};
    const unsigned code = rawCall(id, cells, n, r);
    if (fault) *fault = code;
    if (code) return false;
    if (out) *out = unpackVec3(r[0], r[1]);
    return true;
}

bool callVoid(uint64_t id, const uint64_t* cells, size_t n, unsigned* fault) {
    uint64_t r[16] = {};
    const unsigned code = rawCall(id, cells, n, r);
    if (fault) *fault = code;
    return code == 0;
}

const SimAdapterV1* simAdapter() {
    static bool checked = false;
    static const SimAdapterV1* adapter = nullptr;
    if (!checked) {
        checked = true;
        if (HMODULE vh = GetModuleHandleW(L"ViceHook.dll")) {
            using GetSimFn = const SimAdapterV1* (*)();
            if (auto fn = reinterpret_cast<GetSimFn>(reinterpret_cast<void*>(GetProcAddress(vh, "auteurSimAdapter")))) {
                const SimAdapterV1* a = fn();
                if (a && a->version == 1) adapter = a;
            }
        }
    }
    return adapter;
}

}  // namespace ks
