// Auteur - which build of the game this is, and where things are in it. The code names an address (adr::door_pool) and a
// field of a structure (fld::door_flags); the number comes from the description of the build that runs, chosen once by the
// timestamp in the exe's header. needs.h names them all, where_<timestamp>.h holds the numbers of one build, and
// tools/data/port-build.mjs writes that file for another: docs/new-build.md.
//
// On a build without a description, or for something that was not found in it, an address is kNowhere: no memory can be
// there, so a check of it fails and a read of it is refused. A part of Auteur asks buildHas() before it uses any of them.
#pragma once
#include <cstdint>
#include <string>

struct Json;

namespace ks {

#define FEATURE(id, whole, what)
#define NEED(feature, id)
#define READS(feature, id)
#define MAY(feature, id)
#define HOOK(id, count, registers, from, to)
#define FIELD(id, from, what)
#define ADDRESS(id, kind, skip, what) id,
enum class Addr : uint16_t {
#include "engine/builds/needs.h"
    count };
#undef ADDRESS
#undef FIELD
#define ADDRESS(id, kind, skip, what)
#define FIELD(id, from, what) id,
enum class Fld : uint16_t {
#include "engine/builds/needs.h"
    count };
#undef FIELD
#undef FEATURE
#define FIELD(id, from, what)
#define FEATURE(id, whole, what) id,
enum class GamePart : uint16_t {
#include "engine/builds/needs.h"
    count };
#undef FEATURE

constexpr uint64_t kNowhere = 1ull << 62;       // added to any base this is no address at all
constexpr uint32_t kNoField = 0x7FFFFFF0u;

uint64_t whereIs(Addr a);    // from the image's start
uint32_t offsetIn(Fld f);
uint64_t imageBytes();    // the size of the image in memory, from its own header
bool imageHasMore();      // the known game with sections behind it: Tequila's native engine (engine/image.h)
uint64_t codeEnd();       // where its .text ends, 0 when the build is not known

struct AdrOf {
    Addr id;
    operator uint64_t() const { return whereIs(id); }
};
struct FldOf {
    Fld id;
    operator uint32_t() const { return offsetIn(id); }
    bool known() const { return offsetIn(id) != kNoField; }
};
struct ImageSize { operator uint64_t() const { return imageBytes(); } };

namespace adr {
#undef ADDRESS
#define FEATURE(id, whole, what)
#define ADDRESS(id, kind, skip, what) constexpr AdrOf id{Addr::id};
#include "engine/builds/needs.h"
#undef ADDRESS
#define ADDRESS(id, kind, skip, what)
}  // namespace adr
namespace fld {
#undef FIELD
#define FIELD(id, from, what) constexpr FldOf id{Fld::id};
#include "engine/builds/needs.h"
}  // namespace fld
#undef FIELD
#undef ADDRESS
#undef FEATURE
#undef NEED
#undef READS
#undef MAY
#undef HOOK

// Is this a build there is a description of? why: the timestamp, and what that means.
bool checkBuild(std::string* why = nullptr);
// The bytes the description has for this address stand there now.
bool fits(AdrOf a);
// Has this build everything a part of Auteur needs: every address and field it reads? why: what is missing.
bool buildKnows(GamePart p, std::string* why = nullptr);
// The same, and the code at each of them is what the description says. Looked at once; a part that patches the code itself
// asks buildKnows() and compares what it is about to change.
bool buildHas(GamePart p, std::string* why = nullptr);
// A part whose numbers no search in the exe can confirm (byhand in needs.h) shows itself that they hold in the game that runs:
// 1 they do, -1 they do not, 0 it cannot be seen yet. Asked where the description of the build says "unchecked".
using PartProof = int (*)(std::string* why);
bool provePart(GamePart p, PartProof f);

}  // namespace ks
