// Auteur - what Tequila's native engine changes about the game's program. It adds sections of its own
// behind the game's; the game's own keep their places and their bytes.
// Read reads memory and says whether it could: ks::readMem in the game, the test's own in tools/tests/native/image.cpp.
#pragma once
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

#include <algorithm>
#include <cstdint>
#include <cstring>
#include <vector>

namespace ks::image {

struct Head { IMAGE_NT_HEADERS64 nt{}; std::vector<IMAGE_SECTION_HEADER> sections; uint64_t at = 0; };
template <class Read> bool head(uint64_t base, Read read, Head* h) {
    uint32_t pe = 0;
    if (!base || !read(base + 0x3C, &pe, 4) || pe < 0x40 || pe > 0x1000 || !read(base + pe, &h->nt, sizeof h->nt)) return false;
    const uint32_t n = h->nt.FileHeader.NumberOfSections;
    if (!n || n > 64) return false;
    h->at = base + pe;
    h->sections.resize(n);
    return read(h->at + offsetof(IMAGE_NT_HEADERS64, OptionalHeader) + h->nt.FileHeader.SizeOfOptionalHeader, h->sections.data(), n * sizeof(IMAGE_SECTION_HEADER));
}

// Is this larger image the known one, of size bytes, with sections added behind it? The code ends where it did, the last section
// inside the known size fills it to the end, and the next one starts right there. This says nothing about the bytes of a routine:
// those are compared before it is used, as always.
template <class Read> bool onlyAddedTo(uint64_t base, uint64_t size, uint64_t codeEnd, Read read) {
    Head h;
    if (!head(base, read, &h) || h.nt.OptionalHeader.SizeOfImage <= size) return false;
    constexpr uint64_t page = 0xFFF;
    uint64_t end = 0;
    bool code = false, added = false;
    for (const IMAGE_SECTION_HEADER& s : h.sections) {
        const uint64_t from = s.VirtualAddress, to = from + s.Misc.VirtualSize;
        if (from >= size) { added |= from == size; continue; }
        if (to > size) return false;
        code |= to == codeEnd;
        end = std::max(end, (to + page) & ~page);
    }
    return code && added && end == size;
}

}  // namespace ks::image
