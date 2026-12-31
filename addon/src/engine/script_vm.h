// Auteur - The game's script objects, for the modules that read them or call their functions: what an object is, which
// program made it, and where the objects lie. Reading alone; calling is story.cpp's and phone.cpp's.
#pragma once
#pragma warning(push)
#pragma warning(disable : 4458)
#include "engine/builds/b1794606036.h"
#include "runtime/runtime.h"
#pragma warning(pop)

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

namespace ks::vm {

// ---- ViceHook, looked up by name (an older one lacks some of these) ---------------------------
template <class F>
F hook(const char* name) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    return vh ? reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(vh, name))) : nullptr;
}
inline unsigned guardRaw(void (*f)(void*), void* p) {
    __try {
        f(p);
        return 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return GetExceptionCode();
    }
}
template <class F>
unsigned guarded(F&& f) {
    return guardRaw([](void* p) { (*static_cast<std::remove_reference_t<F>*>(p))(); }, &f);
}

// ---- Script objects ---------------------------------------------------------------------------
constexpr uint64_t kHeaderMask = 0x00FFFFFFFFFFFFFFull;  // object header: type record, high byte = the collector's bits
constexpr uint32_t kRecSize = 0x88, kRecIdentity = 0x10, kRecIndex = 0x1C, kRecProgram = 0x50;
constexpr uint32_t kProgHash = 0x10, kProgTypes = 0x30, kProgImportCount = 0x144, kProgImports = 0x148;
constexpr uint32_t kLib = 0x08D17348, kGamemodes = 0x17CA1D94;
constexpr AdrOf kYoungSpace = adr::young_space;  // game image: pointer to the 2 MB young space
constexpr uint32_t kTlsThread = 0x1478, kThreadRoot = 0x20, kThreadState = 0x10;

inline uint64_t q64(uint64_t p) { uint64_t v = 0; readMem(p, &v, 8); return v; }
inline uint32_t q32(uint64_t p) { uint32_t v = 0; readMem(p, &v, 4); return v; }
inline uint8_t q8(uint64_t p) { uint8_t v = 0; readMem(p, &v, 1); return v; }

inline uint64_t recordOf(uint64_t obj) { return q64(obj) & kHeaderMask; }
inline uint64_t typeRecord(uint64_t prog, uint32_t index) { const uint64_t t = q64(prog + kProgTypes); return t ? t + uint64_t(kRecSize) * index : 0; }
// Is this address an object: its header a type record that sits where its own program says?
inline bool isObject(uint64_t obj) {
    const uint64_t rec = obj > 0x10000 && !(obj & 7) ? recordOf(obj) : 0, prog = rec ? q64(rec + kRecProgram) : 0;
    return prog && typeRecord(prog, q32(rec + kRecIndex)) == rec;
}
inline uint32_t programOf(uint64_t obj) { return q32(q64(recordOf(obj) + kRecProgram) + kProgHash); }

// The script thread that runs on this OS thread, 0 for none (story.cpp).
uint64_t scriptThread();

// The program NAME among those PROG imports, 0 when it does not.
inline uint64_t importedBy(uint64_t prog, uint32_t name) {
    const uint64_t tab = q64(prog + kProgImports);
    for (uint32_t i = 0, n = std::min<uint32_t>(q32(prog + kProgImportCount), 512); tab && i < n; ++i)
        if (const uint64_t p = q64(tab + 24ull * i); p && q32(p + kProgHash) == name) return p;
    return 0;
}

// ---- The script heap --------------------------------------------------------------------------
// ViceHook says where the story's runner is; the allocation it lies in is the old space, where everything that lives
// longer than a moment ends up. Nothing found by a scan is kept without its header being looked at again.
struct Heap { uint64_t runner = 0, state = 0; std::string why; };
Heap storyRunner();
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

}  // namespace ks::vm
