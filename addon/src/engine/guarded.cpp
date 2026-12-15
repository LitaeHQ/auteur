// Auteur - Guarded engine primitives, PE build/signature validation, and ViceHook native gateway.
#include "engine/engine.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cstdio>
#include <cstdlib>

// Provided by auteur.cpp so existing marker & journal stay unified across all translation units.
extern unsigned ksRawCallNative(uint64_t id, const uint64_t* cells, size_t n, uint64_t* out16, bool unsafe);
extern bool ksIsNativeRefused(uint64_t id);
extern void ksSetMarkerMeta(const char* op, const char* phase, const char* target);
extern void ksJournalLine(const char* mark, uint64_t seq, const std::string& text);
extern void ksSetMarkerFlight(const char* text);

namespace ks {

double nowMs() {
    static LARGE_INTEGER freq = [] {
        LARGE_INTEGER f{};
        QueryPerformanceFrequency(&f);
        return f;
    }();
    LARGE_INTEGER c{};
    QueryPerformanceCounter(&c);
    return double(c.QuadPart) * 1000.0 / double(freq.QuadPart);
}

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

bool readable(uint64_t p, size_t n) {
    if (!n || p < 0x10000ull || p > 0x7FFFFFFEFFFFull || p + n < p) return false;
    MEMORY_BASIC_INFORMATION mi{};
    for (uint64_t q = p & ~0xFFFull; q < p + n; q += 0x1000) {
        if (!VirtualQuery(reinterpret_cast<const void*>(q), &mi, sizeof(mi))) return false;
        if (mi.State != MEM_COMMIT) return false;
        if (mi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) return false;
        if (!(mi.Protect & 0xEE)) return false;
    }
    return true;
}

bool readMem(uint64_t p, void* out, size_t n) {
    if (!readable(p, n)) return false;
    __try {
        std::memcpy(out, reinterpret_cast<const void*>(p), n);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return false;
    }
}

bool checkSig(uint64_t rva, const uint8_t* sig, size_t len) {
    const uint64_t base = gameBaseAddr();
    if (!base || !sig || !len || len > 64) return false;
    uint8_t buf[64] = {};
    return readMem(base + rva, buf, len) && std::memcmp(buf, sig, len) == 0;
}

bool checkBuild1794606036(std::string* why) {
    static int cached = 0;  // 0 unchecked, 1 ok, -1 bad
    static std::string cachedWhy;
    if (cached != 0) {
        if (cached < 0 && why) *why = cachedWhy;
        return cached > 0;
    }
    const uint64_t base = gameBaseAddr();
    uint32_t pe = 0, stamp = 0, imgSize = 0;
    if (!base || !readMem(base + 0x3C, &pe, 4) || pe < 0x40 || pe > 0x1000 ||
        !readMem(base + pe + 8, &stamp, 4) || !readMem(base + pe + 0x18 + 0x38, &imgSize, 4)) {
        cached = -1;
        cachedWhy = "game PE image not readable (build " + std::to_string(gameBuild()) + ")";
        if (why) *why = cachedWhy;
        return false;
    }
    if (stamp != b1794606036::kBuild || imgSize != b1794606036::kImageSize) {
        cached = -1;
        cachedWhy = "requires GTA VI build 1794606036 (image 0x0B06D000), found build " + std::to_string(stamp);
        if (why) *why = cachedWhy;
        return false;
    }
    cached = 1;
    return true;
}

unsigned rawCall(uint64_t id, const uint64_t* cells, size_t n, uint64_t* out16, bool unsafe) {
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
