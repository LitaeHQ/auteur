// Auteur - the builds of the game there is a description of, and what each part of Auteur can do on the one that runs.
#include "engine/engine.h"
#include "engine/image.h"
#include "runtime/runtime.h"

#include <array>
#include <atomic>
#include <map>
#include <mutex>

namespace ks {
namespace {

constexpr size_t kAddresses = size_t(Addr::count), kFields = size_t(Fld::count), kParts = size_t(GamePart::count);

struct Spot { uint64_t rva = kNowhere; const char* bytes = ""; };  // bytes: "48 8B ?? ..", ?? is not compared
struct Known {
    uint32_t stamp = 0;
    uint64_t imageSize = 0, codeEnd = 0;
    std::array<Spot, kAddresses> at;
    std::array<uint32_t, kFields> field;
    std::array<const char*, kParts> layout;  // same, moved, unknown, unchecked, checked; null for a part that needs none
    Known() { field.fill(kNoField); layout.fill(nullptr); }
};
using Maker = const Known* (*)();
std::map<uint32_t, Maker>& all() { static std::map<uint32_t, Maker> m; return m; }
bool list(uint32_t stamp, Maker make) { all()[stamp] = make; return true; }

#include "engine/builds/all.h"

// ---- needs.h as tables -----------------------------------------------------------------------
struct Named { const char* id; const char* what; };
struct PartInfo { const char* id; bool whole; const char* what; };
struct Link { GamePart part; uint16_t id; };
constexpr bool whole = true, part = false, byhand = false;

#define ADDRESS(id, kind, skip, what) {#id, what},
#define FIELD(id, from, what)
#define FEATURE(id, whole, what)
#define NEED(feature, id)
#define READS(feature, id)
#define MAY(feature, id)
constexpr Named kAddressInfo[] = {
#include "engine/builds/needs.h"
};
#undef ADDRESS
#undef FIELD
#define ADDRESS(id, kind, skip, what)
#define FIELD(id, from, what) {#id, what},
constexpr Named kFieldInfo[] = {
#include "engine/builds/needs.h"
};
#undef FIELD
#undef FEATURE
#define FIELD(id, from, what)
#define FEATURE(id, whole, what) {#id, whole, what},
constexpr PartInfo kPartInfo[] = {
#include "engine/builds/needs.h"
};
#undef FEATURE
#undef NEED
#define FEATURE(id, whole, what)
#define NEED(feature, id) {GamePart::feature, uint16_t(Addr::id)},
constexpr Link kNeeds[] = {
#include "engine/builds/needs.h"
};
#undef NEED
#undef READS
#define NEED(feature, id)
#define READS(feature, id) {GamePart::feature, uint16_t(Fld::id)},
constexpr Link kReads[] = {
#include "engine/builds/needs.h"
};
#undef ADDRESS
#undef FIELD
#undef FEATURE
#undef NEED
#undef READS
#undef MAY
static_assert(std::size(kAddressInfo) == kAddresses && std::size(kFieldInfo) == kFields && std::size(kPartInfo) == kParts, "needs.h");

// ---- The build that runs ----------------------------------------------------------------------
struct Now {
    bool read = false;            // the exe's header could be read
    uint32_t stamp = 0;
    uint64_t imageSize = 0;
    const Known* known = nullptr;
    std::string why;
};
Now look() {
    Now n;
    const uint64_t base = gameBaseAddr();
    uint32_t pe = 0, size = 0;
    if (!base || !readMem(base + 0x3C, &pe, 4) || pe < 0x40 || pe > 0x1000 || !readMem(base + pe + 8, &n.stamp, 4) || !readMem(base + pe + 0x18 + 0x38, &size, 4)) {
        n.why = "the game's image is not readable (build " + std::to_string(gameBuild()) + ")";
        return n;
    }
    n.read = true;
    n.imageSize = size;
    // ViceHook can be told to take the game for another build (pretend_build in its settings): then this is one we do not know.
    if (gameBuild() && gameBuild() != n.stamp) n.stamp = gameBuild();
    const auto it = all().find(n.stamp);
    if (it == all().end()) {
        n.why = "Auteur has no description of build " + std::to_string(n.stamp) + " of the game, so what works through the game's own code is off; what goes by native number works. tools/data/port-build.mjs makes the description (docs/new-build.md)";
        return n;
    }
    const Known* k = it->second();
    if (k->imageSize != size && !image::onlyAddedTo(base, k->imageSize, k->codeEnd, readMem)) {
        n.why = "the game says it is build " + std::to_string(n.stamp) + ", but its image is " + hex(size) + " bytes and not " + hex(k->imageSize);
        return n;
    }
    n.known = k;
    return n;
}
const Now& now() {
    static std::mutex lock;
    static std::atomic<const Now*> kept{nullptr};
    if (const Now* n = kept.load(std::memory_order_acquire)) return *n;
    std::lock_guard<std::mutex> hold(lock);
    if (const Now* n = kept.load(std::memory_order_acquire)) return *n;
    static Now n;
    n = look();
    if (n.read || simAdapter()) kept.store(&n, std::memory_order_release);  // an image that is not there yet is looked for again
    return n;
}

// Do the bytes of the description stand at this address, moved by shift? 1 yes, 0 no, -1 there are none to compare (data).
int compare(Addr a, int64_t shift);

int digit(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; }

}  // namespace

bool checkBuild(std::string* why) {
    const Now& n = now();
    if (!n.known && why) *why = n.why;
    return n.known != nullptr;
}
uint64_t whereIs(Addr a) { const Known* k = now().known; return k && a < Addr::count ? k->at[size_t(a)].rva : kNowhere; }
uint32_t offsetIn(Fld f) { const Known* k = now().known; return k && f < Fld::count ? k->field[size_t(f)] : kNoField; }
uint64_t imageBytes() { return now().imageSize; }
bool imageHasMore() { const Known* k = now().known; return k && now().imageSize > k->imageSize; }
uint64_t codeEnd() { const Known* k = now().known; return k ? k->codeEnd : 0; }

bool fits(AdrOf a) { return compare(a.id, 0) != 0; }

namespace {
int compare(Addr a, int64_t shift) {
    const Known* k = now().known;
    if (!k || k->at[size_t(a)].rva == kNowhere) return 0;
    const char* s = k->at[size_t(a)].bytes;
    uint8_t want[64] = {}, here[64] = {};
    bool open[64] = {};
    size_t n = 0;
    for (; *s && n < 64; ++n) {
        while (*s == ' ') ++s;
        if (!s[0] || !s[1]) break;
        if (s[0] == '?') open[n] = true;
        else want[n] = uint8_t(digit(s[0]) << 4 | digit(s[1]));
        s += 2;
    }
    if (!n) return -1;
    if (!readMem(gameBaseAddr() + k->at[size_t(a)].rva + uint64_t(shift), here, n)) return 0;
    for (size_t i = 0; i < n; ++i) if (!open[i] && want[i] != here[i]) return 0;
    return 1;
}
}  // namespace

bool buildKnows(GamePart p, std::string* why) {
    if (!checkBuild(why)) return false;
    const Known& k = *now().known;
    std::string lacks;
    const auto miss = [&](const Named& n) { lacks += (lacks.empty() ? "" : ", ") + std::string(n.id) + " (" + n.what + ")"; };
    for (const Link& l : kNeeds) if (l.part == p && k.at[l.id].rva == kNowhere) miss(kAddressInfo[l.id]);
    for (const Link& l : kReads) if (l.part == p && k.field[l.id] == kNoField) miss(kFieldInfo[l.id]);
    const PartInfo& info = kPartInfo[size_t(p)];
    const std::string layout = k.layout[size_t(p)] ? k.layout[size_t(p)] : "unknown";
    if (lacks.empty() && !info.whole && layout != "same" && layout != "checked")
        lacks = layout == "moved" ? "its structures have changed" : layout == "unchecked" ? "it has numbers from the game's scripts that nobody has checked there" : "nothing shows that its structures are the same";
    else if (!lacks.empty()) lacks = "not found: " + lacks;
    if (lacks.empty()) return true;
    if (why) *why = std::string(info.what) + ": not on build " + std::to_string(k.stamp) + " (" + lacks + ")";
    return false;
}

bool buildHas(GamePart p, std::string* why) {
    struct State { int8_t is = 0; std::string why; };  // 0: not looked at yet
    static State states[kParts];
    static std::mutex lock;
    std::lock_guard<std::mutex> hold(lock);
    State& s = states[size_t(p)];
    if (!s.is) {
        if (!now().read) { if (why) *why = now().why; return false; }
        s.is = buildKnows(p, &s.why) ? 1 : -1;
        if (s.is > 0) for (const Link& l : kNeeds) if (l.part == p && !fits(AdrOf{Addr(l.id)})) {
            s.is = -1;
            s.why = std::string(kPartInfo[size_t(p)].what) + ": the game's code for " + kAddressInfo[l.id].id + " (" + kAddressInfo[l.id].what + ") at " + hex(whereIs(Addr(l.id))) + " is not what build " + std::to_string(now().stamp) + " has there; another mod may have changed it";
            break;
        }
    }
    if (s.is < 0 && why) *why = s.why;
    return s.is > 0;
}

namespace {

// Does the jump, the call or the address that stands here lead out of the game's image? The game's own never do: it is a hook.
bool leadsOut(Addr a) {
    uint8_t b[7] = {};
    const uint64_t at = gameBaseAddr() + whereIs(a);
    if (!readMem(at, b, sizeof b)) return false;
    const int n = b[0] == 0xE9 || b[0] == 0xE8 ? 5 : b[0] == 0x48 && b[1] == 0x8D && b[2] == 0x0D ? 7 : 0;
    if (!n) return b[0] == 0xFF && b[1] == 0x25;  // a jump through an address beside it
    int32_t to = 0;
    memcpy(&to, b + n - 4, 4);
    const uint64_t target = at + n + int64_t(to);
    return target < gameBaseAddr() || target >= gameBaseAddr() + imageBytes();
}

// { shift? } -> which build this is, whether it is known, and part by part what works and why the rest does not. code: of the
// routines in the description, how many stand in the game's memory now byte for byte; changed: those that do not, and hooked
// when what stands there leads out of the game (Auteur's own hooks do); hooked: how many of them. shift moves every comparison by so many bytes: then none may fit, or the comparison shows nothing.
Json opBuildParts(const Json& req, int, uint64_t, std::string&) {
    const Now& n = now();
    const int64_t shift = int64_t(req.num("shift", 0));
    const bool sim = simAdapter() != nullptr && gameBuild() == 1;  // told to be another build, it answers as that would
    Json parts = Json::array(), builds = Json::array();
    int on = 0;
    for (size_t i = 0; i < kParts; ++i) {
        std::string why;
        const bool ok = !sim && buildKnows(GamePart(i), &why);
        on += ok;
        Json p = Json::object().set("part", kPartInfo[i].id).set("what", kPartInfo[i].what).set("on", ok);
        if (!ok) p.set("why", sim ? std::string("the simulator has none of the game's code") : why);
        parts.push(std::move(p));
    }
    for (const auto& b : all()) builds.push(double(b.first));
    Json v = Json::object().set("build", double(sim ? gameBuild() : n.stamp)).set("known", n.known != nullptr).set("described", std::move(builds)).set("on", on).set("of", double(kParts)).set("parts", std::move(parts));
    if (n.known) {
        int routines = 0, same = 0, hooked = 0;
        Json changed = Json::array();
        for (size_t i = 0; i < kAddresses; ++i) {
            const int c = n.known->at[i].rva == kNowhere ? -1 : compare(Addr(i), shift);
            if (c < 0) continue;
            ++routines;
            // The layer that runs the game writes calls of its own over loads from gs:, which the description leaves open: no hook.
            const bool out = !c && leadsOut(Addr(i));
            hooked += out;
            if (c) ++same; else if (!shift) changed.push(Json::object().set("name", kAddressInfo[i].id).set("what", kAddressInfo[i].what).set("hooked", out));
        }
        v.set("code", Json::object().set("routines", routines).set("same", same).set("hooked", hooked).set("changed", std::move(changed)));
    }
    if (!n.known) v.set("why", sim ? std::string("the simulator is not a build of the game") : n.why);
    return envelope("verified", "engine.builds", "build:" + std::to_string(sim ? gameBuild() : n.stamp), std::move(v), Json::object().set("method", "the timestamp in the game's own header, and the descriptions this addon was made with"));
}

bool always(std::string*) { return true; }
const OpModule kModule{"engine.builds", always, {
    {"build.parts", opBuildParts, "shift?: bytes, to see the comparison fail", "reads the game's header and compares the described routines with its memory; a part is on when every address and field it needs is in the description of this build", false},
}};

}  // namespace
}  // namespace ks
