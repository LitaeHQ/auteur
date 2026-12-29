// addon/src/engine/image.h on a program made here, and addon/src/engine/store_pieces.h on a table made here. tools/tests/image.test.mjs builds and runs it.
#include "engine/image.h"
#include "engine/store_pieces.h"

#include <cstdio>

namespace {
constexpr uint64_t kSize = 0x6000, kCodeEnd = 0x1234;
std::vector<uint8_t> g;
bool readIt(uint64_t at, void* to, size_t n) {
    const uint64_t from = at - 0x10000;
    if (at < 0x10000 || from + n > g.size()) return false;
    memcpy(to, &g[from], n);
    return true;
}
IMAGE_NT_HEADERS64* nt() { return reinterpret_cast<IMAGE_NT_HEADERS64*>(&g[0x80]); }
IMAGE_SECTION_HEADER* sec(int i) { return IMAGE_FIRST_SECTION(nt()) + i; }
void section(int i, const char* name, uint32_t at, uint32_t size) { strncpy_s(reinterpret_cast<char*>(sec(i)->Name), 8, name, 7); sec(i)->VirtualAddress = at; sec(i)->Misc.VirtualSize = size; }
// The game: code, constants, data. Then what the native engine adds.
void make() {
    g.assign(0x9000, 0);
    *reinterpret_cast<uint32_t*>(&g[0x3C]) = 0x80;
    nt()->FileHeader.NumberOfSections = 4;
    nt()->FileHeader.SizeOfOptionalHeader = sizeof(IMAGE_OPTIONAL_HEADER64);
    nt()->OptionalHeader.SizeOfImage = 0x9000;
    section(0, ".text", 0x1000, 0x234); section(1, ".rdata", 0x3000, 0x1800); section(2, ".data", 0x5000, 0x10); section(3, ".pcdata", 0x6000, 0x2100);
}
int bad = 0;
void is(const char* what, bool ok) { printf("%s  %s\n", ok ? "ok" : "NOT", what); bad += !ok; }
bool added() { return ks::image::onlyAddedTo(0x10000, kSize, kCodeEnd, readIt); }
}  // namespace

int main() {
    make(); is("sections behind the known image are taken for what they are", added());
    make(); nt()->OptionalHeader.SizeOfImage = uint32_t(kSize); is("an image of the known size is not an added one", !added());
    make(); nt()->OptionalHeader.SizeOfImage = uint32_t(kSize) - 0x1000; is("nor is a smaller one", !added());
    make(); sec(0)->Misc.VirtualSize += 16; is("code that ends somewhere else is another program", !added());
    make(); sec(2)->Misc.VirtualSize = 0x1800; is("a section that runs over the known end is too", !added());
    make(); sec(2)->VirtualAddress = 0x4800; is("and one that leaves a page open before it", !added());
    make(); sec(3)->VirtualAddress = 0x7000; is("and a first new section that does not start at the known end", !added());
    make(); nt()->FileHeader.NumberOfSections = 0; is("no sections: no", !added());
    make(); g.resize(0x100); is("a header that cannot be read: no", !added());
    // Three pieces: 0x3000 bytes packed into 0x1F0 at 0x500, 0x1000 as they are at 0x700, 0x2000 packed at 0x1700; then the end.
    using namespace ks::store;
    const auto entry = [](uint64_t place, uint64_t how, uint64_t begins, uint64_t over) { return place >> 8 | how << 26 | begins >> 12 << 30 | over << 52; };
    const uint64_t table[] = {entry(0x500, 9, 0, 0x10), entry(0x700, 0, 0x3000, 0), entry(0x1700, 1, 0x4000, 0), entry(0x2000, 0, 0x6000, 0)};
    File f{}; f.pieces = table; f.count = 4;
    const Piece a = piece(table), b = piece(table + 1);
    is("a packed piece: its place, its bytes there and its size", a.at == 0 && a.size == 0x3000 && a.offset == 0x500 && a.stored == 0x1F0);
    is("a piece as it is has as many bytes there", b.at == 0x3000 && b.size == 0x1000 && b.offset == 0x700 && b.stored == 0x1000);
    const auto of = [&](uint64_t from, uint64_t size) { std::vector<uint64_t> v; each(f, from, size, [&](const Piece& p) { v.push_back(p.at); }); return v; };
    is("all pieces of the whole store", of(0, 0x6000) == std::vector<uint64_t>{0, 0x3000, 0x4000});
    is("only those that lie whole in the stretch", of(0x1000, 0x3000) == std::vector<uint64_t>{0x3000} && of(0x3000, 0x2000) == std::vector<uint64_t>{0x3000});
    is("none past the end", of(0x6000, 0x1000).empty());
    const auto size = [](uint64_t d) { const Packed p = packed(d, kPlainKind); return p.stored == p.size ? p.size : 0; };
    is("an order of plain bytes says its size and that they are not packed", size(plain(16)) == 16 && size(plain(17)) == 17 && size(plain(65536)) == 65536 && size(plain(kPlainMost)) == kPlainMost && plain(4097) >> 62 == 0);
    const auto same = [](const Packed& p, uint32_t stored, uint32_t size, uint32_t next) { return p.stored == stored && p.size == size && p.next == next; };
    is("a packed order of kind 2", same(packed(3ull << 62 | 5ull << 58 | 0x20ull << 32 | 0x100, 2), 0x1FB, 0x1000, 0x200));
    is("of kind 3", same(packed(3ull << 60 | uint64_t(0x10000 - 0x1FB) << 16 | (0x10000 - 0x8000), 3), 0x1FB, 0x8000, 0x200));
    is("of kind 4", same(packed(3ull << 56 | 5ull << 52 | 0x20ull << 28 | 0x1234, 4), 0x1FB, 0x1234, 0x200));
    is("and of no kind there is", same(packed(~0ull, 1), 0, 0, 0));
    return bad ? 1 : 0;
}
