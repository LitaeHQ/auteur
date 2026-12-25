// Tries addon/src/engine/clone_table.h against a plain map: random entries put in, replaced and taken out, in tables small
// enough that groups overflow into the next. After each step every key must be found with its value, and no other.
// Build and run: cl /nologo /std:c++17 /EHsc /O2 clone-table.cpp && clone-table.exe
#include "../../addon/src/engine/clone_table.h"
#include <cstdio>
#include <random>
#include <unordered_map>
#include <vector>
using namespace ks::clonetable;
int main() {
    std::mt19937_64 r(20261224);
    long steps = 0, overflowed = 0;
    for (uint32_t groups : {1u, 2u, 4u, 16u, 64u}) for (int round = 0; round < 40; ++round) {
        std::vector<Group> mem(groups);
        for (auto& g : mem) { std::memset(&g, 0, sizeof g); std::memset(g.tag, 0x80, 16); }
        Head h{groups, 0, mem.data()};
        std::unordered_map<uint64_t, uint64_t> plain;
        std::vector<uint64_t> keys;
        for (uint32_t i = 0; i < groups * 20; ++i) keys.push_back(0x25000000000ull + (r() % 100000) * 0x150);
        for (int i = 0; i < 1500; ++i, ++steps) {
            const uint64_t k = keys[r() % keys.size()], v = r() | 1;
            if (r() % 100 < 55) {
                uint64_t old = 0;
                const bool known = plain.count(k) != 0, full = isFull(h), ok = put(h, k, v, &old);
                if (ok != (known || !full) || old != (known ? plain[k] : 0)) return std::printf("put is wrong\n"), 1;
                if (ok) plain[k] = v;
            } else {
                if (plain.count(k) && take(h, k, plain[k] ^ 2)) return std::printf("took the entry of somebody else\n"), 1;
                const uint64_t got = take(h, k);
                if (got != (plain.count(k) ? plain[k] : 0)) return std::printf("take is wrong\n"), 1;
                plain.erase(k);
            }
            if (h.count != plain.size()) return std::printf("count is wrong\n"), 1;
            for (uint64_t q : keys) { const Place p = find(h, q); if (!!p.group != (plain.count(q) != 0) || (p.group && p.group->at[p.slot].value != plain[q])) return std::printf("a key is lost, or there without having been put in\n"), 1; }
            for (uint32_t g = 0; g < groups; ++g) {
                for (int s = used(mem[g]); s < 16; ++s) if (!(mem[g].tag[s] & 0x80)) return std::printf("a group has a gap\n"), 1;
                for (int s = 0; s < used(mem[g]); ++s) { overflowed += homeOf(mem[g].at[s].key, groups - 1) != g; if (mem[g].tag[s] != (hashOf(mem[g].at[s].key) & 0x7F)) return std::printf("a tag is wrong\n"), 1; }
            }
        }
    }
    std::printf("%ld steps, %ld times an entry lay outside its home group: all as in a plain map\n", steps, overflowed);
    return overflowed ? 0 : 1;
}
