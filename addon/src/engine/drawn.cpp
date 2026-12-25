// Auteur - How much room is left in the game's store for the lists of what it draws.
//
// Seen once, on 24 December 2026: the game ended at a check that a list had been given its place in this store, on arriving
// at a concourse of the airport. What had filled it is not known.
#include "engine/drawn.h"

#include "engine/builds/b1794606036.h"
#include "engine/engine.h"

#include <windows.h>

#include <vector>

namespace ks {

namespace {

constexpr uint32_t kPlaces = 25000;

// { u32 places in all; u64 the store; u64 its free ranges, each { u32 from, u32 places }; u16 how many ranges }
bool readRanges(uint64_t store, std::vector<uint32_t>& list) {
    uint64_t ranges = 0;
    uint32_t total = 0;
    uint16_t count = 0;
    if (!readMem(store, &total, 4) || !readMem(store + 0x10, &ranges, 8) || !readMem(store + 0x18, &count, 2)) return false;
    if (total != kPlaces || count > kPlaces / 2 || (count && !ranges)) return false;  // not what it was: no answer, not a wrong one
    list.assign(size_t(count) * 2, 0);
    return !count || readMem(ranges, list.data(), list.size() * 4);
}

}  // namespace

int drawnRoom() {
    // The simulator has no such store in memory: it says a number of its own.
    using SimFn = int (*)();
    static const SimFn sim = [] {
        const HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
        return vh ? reinterpret_cast<SimFn>(reinterpret_cast<void*>(GetProcAddress(vh, "auteurSimDrawnRoom"))) : nullptr;
    }();
    if (sim) return sim();
    if (!buildHas(GamePart::drawn_store)) return -1;
    uint64_t store = 0;
    if (!readMem(gameBaseAddr() + adr::drawn_store, &store, 8) || !store) return -1;
    // Read twice: other threads of the game change it meanwhile, and only two readings that agree are one.
    static std::vector<uint32_t> once, twice;
    if (!readRanges(store, once) || !readRanges(store, twice) || once != twice) return -1;
    uint64_t room = 0;
    for (size_t i = 0; i < once.size(); i += 2) {
        if (once[i] > kPlaces || once[i + 1] > kPlaces - once[i]) return -1;
        room += once[i + 1];
    }
    return room <= kPlaces ? int(room) : -1;
}

}  // namespace ks
