// Auteur - the builds of the game there is a description of, and what each part of Auteur can do on the one that runs.
#include "engine/engine.h"
#include "engine/image.h"
#include "runtime/runtime.h"

#include <windows.h>

#include <array>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <deque>
#include <map>
#include <mutex>
#include <vector>

namespace ks {
namespace {

constexpr size_t kAddresses = size_t(Addr::count), kFields = size_t(Fld::count), kParts = size_t(GamePart::count);

struct Spot { uint64_t rva = kNowhere; const char* bytes = ""; };  // bytes: "48 8B ?? ..", ?? is not compared
struct Known {
    uint32_t stamp = 0;
    uint64_t imageSize = 0, codeEnd = 0;
    std::array<Spot, kAddresses> at;
    std::array<uint32_t, kFields> field;
    std::array<std::vector<Spot>, kAddresses> seen;  // data: instructions that name it, in a description read at run time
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
#define HOOK(id, count, registers, from, to)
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
#undef HOOK
static_assert(std::size(kAddressInfo) == kAddresses && std::size(kFieldInfo) == kFields && std::size(kPartInfo) == kParts, "needs.h");

#include "engine/builds/from_file.h"
#include "engine/builds/trial.h"

// ---- The build that runs ----------------------------------------------------------------------
struct Now {
    bool read = false;            // the exe's header could be read
    uint32_t stamp = 0;
    uint64_t imageSize = 0;
    const Known* known = nullptr;
    std::string why;
    bool file = false;            // known from the file beside ViceHook.dll, not from this addon
    bool withheld = false;        // this addon has a description and was told not to use it
    std::string fileWhy;          // why such a file was refused; "" when there is none
    uint64_t fileSum = 0;
};
Trials g_trials;
std::wstring fileOf(uint32_t stamp) { return modsFolder() + L"Auteur.build-" + std::to_wstring(stamp) + L".txt"; }
int compareSpot(const Spot& s, int64_t shift);
// Told to take this build for one it does not know (build.withhold): the way after an update, tried on the build there is.
// It is a variable of the process, so it outlasts a reload of the addon and ends with the game.
constexpr const char* kWithhold = "AUTEUR_WITHHOLD_BUILD";
bool withheld() { char t[8]; return GetEnvironmentVariableA(kWithhold, t, sizeof t) > 0; }

// The description beside ViceHook.dll, when it is there and may be trusted (from_file.h says what that takes).
const Known* fromFile(Now* n, uint64_t base) {
    static Known k;
    static std::deque<std::string> bytes;
    std::string text;
    if (GetFileAttributesW(fileOf(n->stamp).c_str()) == INVALID_FILE_ATTRIBUTES) return nullptr;
    if (!readAll(fileOf(n->stamp), &text, 1 << 20)) { n->fileWhy = "it cannot be read"; return nullptr; }
    k = Known();
    bytes.clear();
    n->fileWhy = readDescription(text, n->stamp, &k, &bytes, &n->fileSum);
    if (n->fileWhy.empty() && k.imageSize != n->imageSize && !image::onlyAddedTo(base, k.imageSize, k.codeEnd, readMem)) n->fileWhy = "it was made from an exe of " + hex(k.imageSize) + " bytes, and this one has " + hex(n->imageSize);
    if (n->fileWhy.empty()) {
        int routines = 0, stand = 0;
        for (size_t i = 0; i < kAddresses; ++i) if (!isData(i) && k.at[i].rva != kNowhere) { ++routines; stand += compareSpot(k.at[i], 0) == 1; }
        if (stand * 10 < routines * 9 || !routines) n->fileWhy = "only " + std::to_string(stand) + " of its " + std::to_string(routines) + " routines stand in this game";
    }
    return n->fileWhy.empty() ? &k : nullptr;
}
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
    n.withheld = it != all().end() && withheld();
    if (it == all().end() || n.withheld) {
        if (const Known* k = fromFile(&n, base)) { n.known = k; n.file = true; g_trials.open(modsFolder() + L"Auteur.tried-" + std::to_wstring(n.stamp) + L".txt", n.fileSum); return n; }
        n.why = simAdapter() ? "the simulator has none of the game's own code to call: only the game can show this" : "Auteur has no description of build " + std::to_string(n.stamp) + " of the game, so what works through the game's own code is off; what goes by native number works. " +
                (n.fileWhy.empty() ? "" : "The one found for it is not used: " + n.fileWhy + ". ") + "await game.adapt() makes the description from the game itself (docs/new-build.md)";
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
    if (!now().file || !isData(size_t(a))) return compareSpot(k->at[size_t(a)], shift);
    // Data has no bytes to compare. An instruction of the game that names it stands for them.
    for (const Spot& s : k->seen[size_t(a)]) {
        int length = 0, open = 0;
        comparedIn(s.bytes, &length);
        for (const char* p = s.bytes; *p != '?'; p += 3) ++open;
        int32_t away = 0;
        if (compareSpot(s, shift) == 1 && readMem(gameBaseAddr() + s.rva + uint64_t(shift) + open, &away, 4) && s.rva + uint64_t(shift) + length + int64_t(away) == k->at[size_t(a)].rva) return 1;
    }
    return 0;
}
int compareSpot(const Spot& spot, int64_t shift) {
    const char* s = spot.bytes;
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
    if (!readMem(gameBaseAddr() + spot.rva + uint64_t(shift), here, n)) return 0;
    for (size_t i = 0; i < n; ++i) if (!open[i] && want[i] != here[i]) return 0;
    return 1;
}
}  // namespace

namespace {
std::array<PartProof, kParts> g_proofs{};
// later: it is not on now, and may be when it is asked again.
bool knows(GamePart p, std::string* why, bool* later = nullptr) {
    if (!checkBuild(why)) return false;
    const Known& k = *now().known;
    std::string lacks;
    const auto miss = [&](const Named& n) { lacks += (lacks.empty() ? "" : ", ") + std::string(n.id) + " (" + n.what + ")"; };
    for (const Link& l : kNeeds) if (l.part == p && k.at[l.id].rva == kNowhere) miss(kAddressInfo[l.id]);
    for (const Link& l : kReads) if (l.part == p && k.field[l.id] == kNoField) miss(kFieldInfo[l.id]);
    const PartInfo& info = kPartInfo[size_t(p)];
    const std::string layout = k.layout[size_t(p)] ? k.layout[size_t(p)] : "unknown";
    if (lacks.empty() && layout == "unchecked" && g_proofs[size_t(p)]) {
        std::string shown;
        const int is = g_proofs[size_t(p)](&shown);
        if (is > 0) return true;
        if (why) *why = std::string(info.what) + ": " + (is ? "not on build " + std::to_string(k.stamp) + " (" : "not yet (") + shown + ")";
        if (!is && later) *later = true;
        return false;
    }
    if (lacks.empty() && !info.whole && layout != "same" && layout != "checked")
        lacks = layout == "moved" ? "its structures have changed" : layout == "unchecked" ? "it has numbers from the game's scripts that nobody has checked there" : "nothing shows that its structures are the same";
    else if (!lacks.empty()) lacks = "not found: " + lacks;
    if (lacks.empty()) return true;
    if (why) *why = std::string(info.what) + ": not on build " + std::to_string(k.stamp) + " (" + lacks + ")";
    return false;
}
std::mutex g_trialLock;
}  // namespace
bool provePart(GamePart p, PartProof f) { g_proofs[size_t(p)] = f; return true; }
bool buildKnows(GamePart p, std::string* why) {
    if (!knows(p, why)) return false;
    std::string off;
    std::lock_guard<std::mutex> hold(g_trialLock);
    if (g_trials.enter(size_t(p), &off)) return true;
    if (why) *why = std::string(kPartInfo[size_t(p)].what) + ": " + off;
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
        bool later = false;
        s.is = knows(p, &s.why, &later) ? 1 : -1;
        if (later) { s.is = 0; if (why) *why = s.why; return false; }
        if (s.is > 0) for (const Link& l : kNeeds) if (l.part == p && !fits(AdrOf{Addr(l.id)})) {
            s.is = -1;
            s.why = std::string(kPartInfo[size_t(p)].what) + ": the game's code for " + kAddressInfo[l.id].id + " (" + kAddressInfo[l.id].what + ") at " + hex(whereIs(Addr(l.id))) + " is not what build " + std::to_string(now().stamp) + " has there; another mod may have changed it";
            break;
        }
        if (s.is > 0 && !buildKnows(p, &s.why)) s.is = -1;  // from a file: on trial the first time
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
        const bool ok = !sim && knows(GamePart(i), &why) && !(g_trials.word(i) && !std::strcmp(g_trials.word(i), "off") && (why = std::string(kPartInfo[i].what) + ": the game ended right after this part was first used with the addresses found for this build; game.adapt({ retry: true }) tries it again", true));
        on += ok;
        Json p = Json::object().set("part", kPartInfo[i].id).set("what", kPartInfo[i].what).set("on", ok);
        if (ok && g_trials.word(i)) p.set("trial", g_trials.word(i));
        if (!ok) p.set("why", sim ? std::string("the simulator has none of the game's code") : why);
        parts.push(std::move(p));
    }
    for (const auto& b : all()) builds.push(double(b.first));
    Json v = Json::object().set("build", double(sim ? gameBuild() : n.stamp)).set("known", n.known != nullptr).set("described", std::move(builds)).set("on", on).set("of", double(kParts)).set("parts", std::move(parts));
    if (n.known) {
        int routines = 0, same = 0, hooked = 0;
        Json changed = Json::array();
        for (size_t i = 0; i < kAddresses; ++i) {
            const int c = n.known->at[i].rva == kNowhere || isData(i) ? -1 : compare(Addr(i), shift);
            if (c < 0) continue;
            ++routines;
            // The layer that runs the game writes calls of its own over loads from gs:, which the description leaves open: no hook.
            const bool out = !c && leadsOut(Addr(i));
            hooked += out;
            if (c) ++same; else if (!shift) changed.push(Json::object().set("name", kAddressInfo[i].id).set("what", kAddressInfo[i].what).set("hooked", out));
        }
        v.set("code", Json::object().set("routines", routines).set("same", same).set("hooked", hooked).set("changed", std::move(changed)));
    }
    v.set("from", !n.known ? Json() : Json(n.file ? "file" : "addon")).set("needs", hex(needsSum())).set("withheld", n.withheld);
    if (!n.fileWhy.empty()) v.set("refused", n.fileWhy);
    if (!n.known) v.set("why", sim ? std::string("the simulator is not a build of the game") : n.why);
    return envelope("verified", "engine.builds", "build:" + std::to_string(sim ? gameBuild() : n.stamp), std::move(v), Json::object().set("method", "the timestamp in the game's own header, and the descriptions this addon was made with"));
}

// { on } -> from the next reload on, the description this addon was made with is not used, as if the game were newer.
Json opWithhold(const Json& req, int, uint64_t, std::string&) {
    const bool on = req.boolean("on", true);
    SetEnvironmentVariableA(kWithhold, on ? "1" : nullptr);
    return envelope("verified", "engine.builds", "withhold", Json::object().set("withheld", withheld()), Json::object().set("method", "read back; it ends with this run of the game"));
}
Json opRetry(const Json&, int, uint64_t, std::string&) {
    now();
    std::lock_guard<std::mutex> hold(g_trialLock);
    return envelope("verified", "engine.builds", "retry", Json::object().set("again", g_trials.retry()), Json::object().set("method", "the parts set aside are tried again when the addon is loaded anew"));
}
void trialTick(double) { if (g_trials.on()) { std::lock_guard<std::mutex> hold(g_trialLock); g_trials.tick(); } }
void trialEnd() { std::lock_guard<std::mutex> hold(g_trialLock); g_trials.leave(); }

bool always(std::string*) { return true; }
const OpModule kModule{"engine.builds", always, {
    {"build.withhold", opWithhold, "on?: true", "from the next reload on the description this addon was made with is not used, to try the way after an update; it ends with the game"},
    {"build.retry", opRetry, "", "parts that were set aside because the game ended right after their first use may be tried again"},
    {"build.parts", opBuildParts, "shift?: bytes, to see the comparison fail", "reads the game's header and compares the described routines with its memory; a part is on when every address and field it needs is in the description of this build", false},
}, {trialTick, nullptr, trialEnd}};

}  // namespace
}  // namespace ks
