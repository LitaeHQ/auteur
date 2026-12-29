// Auteur - the description of a build read at run time, for a game that is newer than this addon. The porting tool writes it
// beside ViceHook.dll (Auteur.build-<timestamp>.txt) from the exe of the game that is installed, in the words of a
// where_<timestamp>.h, so no compiler is needed. builds.cpp includes this once, inside its own namespace.
//
// What has to be true for it to be trusted, because a wrong address can end the game:
//   - It is whole: a sum over all of it stands in its last line. One line that is not understood, a name twice, an address
//     outside its part of the image, and the whole file is refused, with the line.
//   - It was made for this addon: a sum over needs.h, which says what each name means, is the same.
//   - It was made from this game: the timestamp, the size of the image, the end of the code, and then the game itself. The
//     bytes the file has for every routine are compared with the memory; when fewer than nine in ten stand there, none is used.
//   - Each thing is confirmed again before its part is switched on: a routine by its bytes, and a piece of data, which has
//     none, by an instruction of the game that names it (SEEN).
//   - A part that is on for the first time is on trial (trial.h): when the game ends right after, it stays off.
// A build the addon was made with never reads a file.
#pragma once

constexpr const char* kFileMagic = "AUTEUR BUILD FILE 1";

uint64_t sumOf(const char* p, size_t n, uint64_t h = 0xCBF29CE484222325ull) {  // FNV-1a
    for (size_t i = 0; i < n; ++i) h = (h ^ uint8_t(p[i])) * 0x100000001B3ull;
    return h;
}

// needs.h as text, a line for each of its entries: tools/port/builds.mjs makes the same (needsSum).
#define ADDRESS(id, kind, skip, what) "ADDRESS " #id " " #kind " " #skip " " what "\n",
#define FIELD(id, from, what) "FIELD " #id " " from " " what "\n",
#define FEATURE(id, whole, what) "FEATURE " #id " " #whole " " what "\n",
#define NEED(feature, id) "NEED " #feature " " #id "\n",
#define READS(feature, id) "READS " #feature " " #id "\n",
#define MAY(feature, id) "MAY " #feature " " #id "\n",
#define HOOK(id, count, registers, from, to) "HOOK " #id " " #count " " registers " " #from " " #to "\n",
constexpr const char* kNeedsLines[] = {
#include "engine/builds/needs.h"
};
#undef ADDRESS
#undef FIELD
#undef FEATURE
#undef NEED
#undef READS
#undef MAY
#undef HOOK
uint64_t needsSum() {
    static const uint64_t sum = [] {
        uint64_t h = 0xCBF29CE484222325ull;
        for (const char* s : kNeedsLines) h = sumOf(s, std::strlen(s), h);
        return h;
    }();
    return sum;
}

std::wstring modsFolder() {  // where ViceHook.dll is; the program's own folder where there is none (tools/port/harness.cpp)
    wchar_t path[MAX_PATH * 2];
    if (!GetModuleFileNameW(GetModuleHandleW(L"ViceHook.dll"), path, DWORD(std::size(path)))) return {};
    const std::wstring p = path;
    const size_t slash = p.find_last_of(L"\\/");
    return slash == std::wstring::npos ? std::wstring() : p.substr(0, slash + 1);
}
bool readAll(const std::wstring& file, std::string* out, size_t most) {
    out->clear();
    HANDLE f = CreateFileW(file.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER size{};
    DWORD got = 0;
    const bool ok = GetFileSizeEx(f, &size) && uint64_t(size.QuadPart) <= most;
    if (ok) out->resize(size_t(size.QuadPart));
    const bool all = ok && (out->empty() || (ReadFile(f, &(*out)[0], DWORD(out->size()), &got, nullptr) && got == out->size()));
    CloseHandle(f);
    return all;
}

// The number of the name in a table of names, -1 when it is not there.
template <size_t N, class T> int numberOf(const T (&table)[N], const char* id) {
    for (size_t i = 0; i < N; ++i) if (!std::strcmp(table[i].id, id)) return int(i);
    return -1;
}
constexpr const char* kKinds[] = {
#define ADDRESS(id, kind, skip, what) #kind,
#define FIELD(id, from, what)
#define FEATURE(id, whole, what)
#define NEED(feature, id)
#define READS(feature, id)
#define MAY(feature, id)
#define HOOK(id, count, registers, from, to)
#include "engine/builds/needs.h"
#undef ADDRESS
#undef FIELD
#undef FEATURE
#undef NEED
#undef READS
#undef MAY
#undef HOOK
};
bool isData(size_t a) { return kKinds[a][0] == 'd'; }

// "48 8B ??": pairs with one blank between them, 64 at the most. How many are compared, or -1.
int comparedIn(const char* s, int* length = nullptr) {
    int n = 0, fixed = 0;
    if (*s) for (;; ++s) {
        const bool open = s[0] == '?' && s[1] == '?';
        if (!open && (!std::strchr("0123456789ABCDEF", s[0]) || !s[0] || !std::strchr("0123456789ABCDEF", s[1]) || !s[1])) return -1;
        ++n; fixed += !open; s += 2;
        if (!*s) break;
        if (*s != ' ') return -1;
    }
    if (length) *length = n;
    return n > 64 ? -1 : fixed;
}

// Reads the text into k. The answer is "" or why it is refused.
std::string readDescription(const std::string& text, uint32_t stamp, Known* k, std::deque<std::string>* bytes, uint64_t* sum) {
    const size_t last = text.rfind("\nEND 0x");
    unsigned long long said = 0, needs = 0;
    int used = 0;
    if (text.compare(0, std::strlen(kFileMagic) + 1, std::string(kFileMagic) + "\n")) return "it is not a file of this kind, or of another version of it";
    if (last == std::string::npos || std::sscanf(text.c_str() + last + 1, "END 0x%16llx%n", &said, &used) != 1 || text.compare(last + 1 + used, std::string::npos, "\n")) return "its end is missing";
    if (sumOf(text.data(), last + 1) != said) return "it was changed or damaged after it was written: its sum is not right";
    *sum = said;
    bool haveNeeds = false, haveBuild = false;
    std::array<bool, kAddresses> at{};
    std::array<bool, kFields> field{};
    int line = 1;
    for (size_t p = std::strlen(kFileMagic) + 1; p < last + 1; ++line) {
        const size_t e = text.find('\n', p);
        const std::string s = text.substr(p, e - p);
        p = e + 1;
        const auto broken = [&](const char* what) { return "line " + std::to_string(line + 1) + " (" + s.substr(0, 60) + "): " + what; };
        if (s.empty() || !s.compare(0, 2, "//")) continue;
        char id[64] = {}, b[200] = {}, state[16] = {};
        unsigned long long rva = 0, end = 0, size = 0;
        unsigned value = 0, other = 0;
        const auto whole = [&](int n, int want) { return n == want && used == int(s.size()); };
        used = 0;
        if (whole(std::sscanf(s.c_str(), "NEEDS 0x%16llx%n", &needs, &used), 1)) {
            if (needs != needsSum()) return "it was made for another version of Auteur";
            haveNeeds = true;
            continue;
        }
        if (whole(std::sscanf(s.c_str(), "BUILD(%10uu, 0x%8llX, 0x%8llX)%n", &other, &size, &end, &used), 3)) {
            if (haveBuild || other != stamp) return broken("not the build of the game that runs");
            if (!end || end >= size || size > 0x40000000) return broken("no image is like that");
            k->imageSize = size; k->codeEnd = end; haveBuild = true;
            continue;
        }
        if (!haveBuild || !haveNeeds) return broken("before it says which build it is for, and which Auteur");
        const bool bare = s.size() > 4 && !s.compare(s.size() - 3, 3, "\"\")");  // a scan does not take an empty text
        const bool seen = !s.compare(0, 5, "SEEN(");
        if (seen || !s.compare(0, 3, "AT(")) {
            const std::string form = std::string(seen ? "SEEN" : "AT") + (bare ? "(%63[a-z0-9_], 0x%8llX, \"\")%n" : "(%63[a-z0-9_], 0x%8llX, \"%191[0-9A-F? ]\")%n");
            const int n = bare ? std::sscanf(s.c_str(), form.c_str(), id, &rva, &used) : std::sscanf(s.c_str(), form.c_str(), id, &rva, b, &used), a = numberOf(kAddressInfo, id);
            if (!whole(n, bare ? 2 : 3) || a < 0) return broken("not understood");
            int length = 0;
            const int fixed = comparedIn(b, &length);
            if (seen) {
                // An instruction with the address in it, the four bytes that are left open.
                const char* open = std::strstr(b, "?? ?? ?? ??");
                if (!isData(a) || fixed < 2 || length < 6 || length > 15 || length - fixed != 4 || !open || rva + length > k->codeEnd) return broken("no instruction that names a piece of data");
                bytes->push_back(b);
                k->seen[a].push_back({rva, bytes->back().c_str()});
                continue;
            }
            if (at[a]) return broken("there twice");
            at[a] = true;
            if (isData(a) ? !bare || rva < k->codeEnd || rva >= k->imageSize : fixed < 5 || rva < 0x1000 || rva + length > k->codeEnd) return broken("not where such a thing can be");
            bytes->push_back(b);
            k->at[a] = {rva, bytes->back().c_str()};
            continue;
        }
        if (whole(std::sscanf(s.c_str(), "OFFSET(%63[a-z0-9_], 0x%8X, %15[a-z])%n", id, &value, state, &used), 3)) {
            const int f = numberOf(kFieldInfo, id);
            if (f < 0 || field[f] || value > 0x100000) return broken("no field, or there twice");
            field[f] = true;
            k->field[f] = value;
            continue;
        }
        used = 0;
        if (whole(std::sscanf(s.c_str(), "LAYOUT(%63[a-z0-9_], %15[a-z])%n", id, state, &used), 2)) {
            const int f = numberOf(kPartInfo, id);
            if (f < 0 || k->layout[f]) return broken("no part, or there twice");
            const char* known = nullptr;
            for (const char* w : {"same", "moved", "unknown", "unchecked"}) if (!std::strcmp(w, state)) known = w;  // "checked" is said by a person, in the addon
            if (!known) return broken("no such word");
            k->layout[f] = known;
            continue;
        }
        return broken("not understood");
    }
    if (!haveBuild || !haveNeeds) return "it does not say which build it is for";
    k->stamp = stamp;
    return "";
}
