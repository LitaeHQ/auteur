// Auteur - the table of pieces of a texture store (.ttpf) as the game holds it in memory, and what an order of plain bytes is.
// Read from the game's own code for it (store_read, build 1794606036); tools/tests/native/image.cpp has the test.
#pragma once
#include <cstddef>
#include <cstdint>

namespace ks::store {

// A piece: bits 0-23 its place in the file in 256 bytes, 26-29 how it is packed (0: not), 30-51 where it begins in the unpacked
// store in 4096 bytes, 52-63 how many bytes at the end of its place in the file are not its own. The last one only ends the one before.
struct File { void* file; uint64_t size; uint64_t unknown[2]; const uint64_t* pieces; uint32_t count; };
static_assert(offsetof(File, pieces) == 0x20 && offsetof(File, count) == 0x28);
struct Piece { uint64_t at; uint32_t size; uint64_t offset; uint32_t stored; };

inline uint64_t begins(uint64_t e) { return (e >> 30 & 0x3FFFFF) << 12; }
inline Piece piece(const uint64_t* e) {
    const uint64_t at = begins(e[0]);
    const uint32_t size = uint32_t(begins(e[1]) - at);
    const bool packed = (e[0] >> 26 & 0xF) != 0;
    return {at, size, uint32_t(e[0]) << 8, packed ? ((uint32_t(e[1]) - uint32_t(e[0])) << 8) - uint32_t(e[0] >> 52) : size};
}
// Every piece that lies whole in this stretch, in its order.
template <class Do> void each(const File& f, uint64_t from, uint64_t size, Do what) {
    if (!f.pieces || f.count < 2) return;
    uint32_t low = 0, high = f.count - 1;
    while (low < high) { const uint32_t mid = (low + high) / 2; if (begins(f.pieces[mid]) < from) low = mid + 1; else high = mid; }
    for (uint32_t i = low; i + 1 < f.count; ++i) {
        const Piece p = piece(f.pieces + i);
        if (p.at + p.size > from + size) return;
        what(p);
    }
}

// How an order's piece is packed, one number of a kind the file has: its bytes in the file, its bytes unpacked, and how far the next
// piece in the file is. Kinds 2, 3 and 4 differ in where the numbers stand; the two highest say how it is packed (3) or not.
struct Packed { uint32_t stored = 0, size = 0, next = 0, counts = 0; };  // counts: what the game adds for where the next goes
inline Packed packed(uint64_t d, uint8_t kind) {
    uint32_t over = 0, how = 0;
    Packed p;
    if (kind == 2) { over = d >> 58 & 0xF; p.next = d >> 28 & 0xFFFFFF0; p.size = uint32_t(d) << 4 & 0xFFFFFF0; how = d >> 62 & 3; }
    else if (kind == 3) { const uint32_t less = d >> 16 & 0xFFFF; over = less & 0xF; p.next = 0x10000 - less + over; p.size = 0x10000 - uint32_t(d & 0xFFFF); how = d >> 60 & 3; }
    else if (kind == 4) { over = d >> 52 & 0xF; p.next = d >> 24 & 0xFFFFFF0; p.size = d & 0xFFFFFFF; how = d >> 56 & 3; }
    else return p;
    p.stored = p.next - over;
    p.counts = p.size;
    if (how != 3) p.size = p.stored;
    return p;
}
// An order of bytes as they are, for store_order: kind 2 holds the size in 16 bytes from bit 32, what is too much from bit 58.
constexpr size_t kFromMemory = 0xC;  // in the orders: not 0 when they read from memory
constexpr uint8_t kPlainKind = 2;
constexpr uint32_t kPlainMost = 0xFFFFFF0;
constexpr uint64_t plain(uint32_t size) { const uint64_t up = (uint64_t(size) + 15) >> 4; return up << 32 | (up * 16 - size) << 58; }

}  // namespace ks::store
