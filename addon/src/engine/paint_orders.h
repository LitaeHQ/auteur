// Auteur - the bookkeeping of paint.cpp that asks nothing of the game: how long an order for a colour of one's own
// lasts, which of a car's coats still hold the old paint, and which car's jobs are done. tools/tests/paint-orders.test.mjs
// compiles it alone.
#pragma once
#include <cstdint>
#include <cstdlib>

namespace ks {

// Within 1 a channel: the palette's own rounding to 8 bits is not known. Colours are 0x??BBGGRR.
inline bool near1(uint32_t a, uint32_t b) {
    for (int s = 0; s < 24; s += 8) if (std::abs(int(a >> s & 255) - int(b >> s & 255)) > 1) return false;
    return true;
}
// Whether a place still holds the paint the colour was to replace. When both are the same colour nothing is left over.
inline bool holdsOld(uint32_t held, uint32_t over, uint32_t rgb) { return held && near1(held, over) && !near1(held, rgb); }

// An order counts for good only once whoever gave it says that it took. A script that ends in between, or a client that
// is killed, never says so, and the car must not change colour long after.
constexpr double kOrderLeaseMs = 15000;
enum class OrderEnd { none, unconfirmed, repainted };
// itemNow: the paint item in the car's slot, below 0 when it cannot be read.
inline OrderEnd orderEnd(bool kept, double orderedAt, uint32_t itemKept, double now, int64_t itemNow) {
    if (!kept) return now - orderedAt > kOrderLeaseMs ? OrderEnd::unconfirmed : OrderEnd::none;
    // Something else painted the car since (a preset, a garage, a script of the game): the colour is no longer on it.
    return itemNow >= 0 && uint32_t(itemNow) != itemKept ? OrderEnd::repainted : OrderEnd::none;
}

// The jobs that work out a car's paint, by the block they were started with. One car can come round twice in a frame and
// is given the same block and the same entries again, so the colour is due each time jobs of the block end: the last to
// end may have written over what was given after the first.
struct Passes {
    struct Pass { const void* block = nullptr; uint32_t ecs = 0; uint64_t entries = 0; int count = 0, running = 0; };
    static constexpr int kMost = 256;  // more than one frame's blocks
    Pass of[kMost];
    bool begin(const void* block, uint32_t ecs, uint64_t entries, int count) {
        Pass* place = nullptr;
        for (Pass& p : of) {
            if (p.block == block) { place = &p; break; }
            if (!p.block && !place) place = &p;
        }
        if (!block || !place) return false;
        const int running = place->block == block ? place->running : 0;
        *place = {block, ecs, entries, count, running + 1};
        return true;
    }
    // Jobs of a block ended: what they were for, or false when they were not seen to start.
    bool done(const void* block, Pass& out) {
        for (Pass& p : of) {
            if (!block || p.block != block) continue;
            out = p;
            if (--p.running <= 0) p = Pass{};
            return true;
        }
        return false;
    }
};

}  // namespace ks
