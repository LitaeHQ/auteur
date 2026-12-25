// The game's table of the shader groups that belong to one entity alone: fwDrawData* -> grmShaderGroup*.
// Its own functions are not enough. The one that adds leaves an old entry of the same address as it is, so an entity made
// where a deleted one was drawn with the deleted one's materials: a list of another length, and the game read past its end
// (24 December). The one that removes destroys the group at once, while the picture before may still be drawn with it. So
// entries are put in and taken out here, under the game's own lock, and the groups are destroyed later (materials.cpp).
// Nothing in this file calls the game; tools/tests/clone-table.cpp tries it against a plain map.
#pragma once
#include <cstdint>
#include <cstring>

namespace ks::clonetable {

// Sixteen entries, always packed from the front. A tag with its top bit set is a free place.
struct Group {
    uint8_t tag[16];
    struct { uint64_t key, value; } at[16];
};
static_assert(sizeof(Group) == 0x110, "the game's own layout");
// The game's three globals, one after the other; its lock follows them.
struct Head {
    uint32_t groups;  // a power of two, 0 before the first entry
    uint32_t count;
    Group* list;
};
static_assert(sizeof(Head) == 0x10, "the game's own layout");

inline uint32_t hashOf(uint64_t key) {
    uint64_t h = key ^ (key >> 33);
    h *= 0xff51afd7ed558ccdull;
    h ^= h >> 33;
    h *= 0xc4ceb9fe1a85ec53ull;
    return uint32_t(h ^ (h >> 33));
}
inline uint32_t homeOf(uint64_t key, uint32_t mask) { return (hashOf(key) >> 7) & mask; }
inline int used(const Group& g) { int n = 0; while (n < 16 && !(g.tag[n] & 0x80)) ++n; return n; }

struct Place { Group* group = nullptr; uint32_t number = 0; int slot = -1; };

// A key lies in its home group or, when that was full, in a group after it with only full ones between.
inline Place find(const Head& h, uint64_t key) {
    if (!h.groups || !h.list) return {};
    const uint32_t mask = h.groups - 1;
    for (uint32_t n = 0, g = homeOf(key, mask); n < h.groups; ++n, g = (g + 1) & mask) {
        const int m = used(h.list[g]);
        for (int i = 0; i < m; ++i) if (h.list[g].at[i].key == key) return {&h.list[g], g, i};
        if (m < 16) return {};
    }
    return {};
}

// The game makes its table larger at this many entries; one more is not put in before that.
inline bool isFull(const Head& h) { return !h.groups || !h.list || h.count >= uint32_t(uint64_t(h.groups) * 1392 / 100); }

// Puts a value in, over an old one of the same key (which comes back in *old). False: the table has to grow first.
inline bool put(Head& h, uint64_t key, uint64_t value, uint64_t* old) {
    *old = 0;
    if (const Place p = find(h, key); p.group) { *old = p.group->at[p.slot].value; p.group->at[p.slot].value = value; return true; }
    if (isFull(h)) return false;
    const uint32_t mask = h.groups - 1;
    for (uint32_t n = 0, g = homeOf(key, mask); n < h.groups; ++n, g = (g + 1) & mask) {
        const int m = used(h.list[g]);
        if (m == 16) continue;
        h.list[g].at[m].key = key;
        h.list[g].at[m].value = value;
        h.list[g].tag[m] = uint8_t(hashOf(key) & 0x7F);
        ++h.count;
        return true;
    }
    return false;
}

// Takes an entry out and gives its value, 0 when there is none. With `only` set, an entry of another value stays.
// A full group may have sent others on, so one of those is brought back into the hole, as the game does.
inline uint64_t take(Head& h, uint64_t key, uint64_t only = 0) {
    const Place p = find(h, key);
    if (!p.group || (only && p.group->at[p.slot].value != only)) return 0;
    const uint64_t value = p.group->at[p.slot].value;
    const uint32_t mask = h.groups - 1;
    auto move = [&](uint32_t from, int i, uint32_t to, int k) { h.list[to].tag[k] = h.list[from].tag[i]; h.list[to].at[k] = h.list[from].at[i]; };
    uint32_t hole = p.number;
    int slot = p.slot;
    for (;;) {
        const int m = used(h.list[hole]);
        if (slot != m - 1) { move(hole, m - 1, hole, slot); slot = m - 1; }
        if (m < 16) break;
        bool moved = false;
        uint32_t g = (hole + 1) & mask;
        for (uint32_t n = 1; n < h.groups && !moved; ++n, g = (g + 1) & mask) {
            const int k = used(h.list[g]);
            for (int i = 0; i < k; ++i) {
                const uint32_t home = homeOf(h.list[g].at[i].key, mask);
                if (((hole - home) & mask) > ((g - home) & mask)) continue;  // the hole lies before its home
                move(g, i, hole, slot);
                hole = g;
                slot = i;
                moved = true;
                break;
            }
            if (moved || k < 16) break;
        }
        if (!moved) break;
    }
    h.list[hole].tag[slot] = 0x80;
    --h.count;
    return value;
}

}  // namespace ks::clonetable
