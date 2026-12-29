// Auteur - The whole story as a graph: every node, what kind it is, where each of its ways out leads, and the mission it holds.
//
// The game keeps the graph in a store of its own and its scripts walk it through natives (program shared, class
// 0x823BF808CED048C0): how many nodes there are, the one at an index, its kind, its ports and the nodes behind a port. The
// names of the ports (completed, fail, option1 ...) and the attribute a mission is kept under (ContentId) are the scripts' own.
// Reading only: nothing here can move the story. A slice is read per request, as the game waits meanwhile.
#include "engine/engine.h"
#include "runtime/runtime.h"

#include <algorithm>

namespace ks {
namespace {

constexpr const char* kProvider = "engine.story";
constexpr uint64_t kNatCount = 0x655434928AD8173Aull;      // _GET_GLOBAL_SETTINGS_LOCATION_COUNT() -> int
constexpr uint64_t kNatAt = 0x8C7E3B143C915291ull;         // _TRY_GET_LOCATION_AT_INDEX(index, int*) -> bool
constexpr uint64_t kNatKind = 0x1D3E605C8C266E8Full;       // _TRY_GET_LOCATION_TEMPLATE(node, u64*) -> bool
constexpr uint64_t kNatPorts = 0x62AEE2205EAFFC15ull;      // _GET_NUM_LOCATION_TRAITS(node) -> int
constexpr uint64_t kNatPortAt = 0x452DF102B925F743ull;     // _TRY_GET_LOCATION_TRAIT_AT_INDEX(node, index, int*) -> bool
constexpr uint64_t kNatLinks = 0x9385820775FF5704ull;      // _GET_NUM_LOCATION_LINKS_FROM(node, port) -> int
constexpr uint64_t kNatLinkAt = 0x45E7400267E0181Bull;     // _TRY_GET_LOCATION_LINK_FROM_AT_INDEX(node, port, index, int*) -> bool
constexpr uint64_t kNatEntry = 0xD55730B001DAFE90ull;      // _GET_GLOBAL_SETTINGS_SLOT_ID() -> int
constexpr uint64_t kNatAttrHash = 0x838FC95D5910AAFAull;   // _TRY_GET_LOCATION_ATTRIBUTE_HASH(node, key, int*) -> bool
constexpr uint64_t kNatAttrGuid = 0xE039897F40DCC014ull;   // the same for a GUID (class 0x823B...'s reader, Method_12)
constexpr uint64_t kNatFlag = 0xD0D3FDB70A5FEE95ull;       // _CONDITION_IS_ACTIVE(hash) -> bool
constexpr uint64_t kNatives[] = {kNatCount, kNatAt, kNatKind, kNatPorts, kNatPortAt, kNatLinks, kNatLinkAt, kNatEntry, kNatAttrHash, kNatAttrGuid, kNatFlag};

bool available(std::string* why) {
    for (const uint64_t id : kNatives) if (!hasNative(id)) { if (why) *why = "this game build has no native " + hex(id); return false; }
    return true;
}
uint32_t number(uint64_t id, std::initializer_list<uint64_t> args) {
    int64_t v = 0;
    return callInt(id, args.begin(), args.size(), &v) ? uint32_t(v) : 0;
}
// A native that says whether there is one, and writes it behind its last argument.
bool write(uint64_t id, std::initializer_list<uint64_t> args, uint64_t (&out)[4]) {
    uint64_t cells[8] = {};
    size_t n = 0;
    for (const uint64_t a : args) cells[n++] = a;
    out[0] = out[1] = out[2] = out[3] = 0;
    cells[n++] = reinterpret_cast<uint64_t>(out);
    bool yes = false;
    return callBool(id, cells, n, &yes) && yes;
}

Json opGraph(const Json& req, int, uint64_t, std::string& err) {
    std::string why;
    if (!available(&why)) return envelope("unsupported", kProvider, "story graph", {}, {}, {}, why);
    const uint32_t count = number(kNatCount, {});
    if (!count || count > 200000) return envelope("failed", kProvider, "story graph", {}, {}, {}, "the game has no story loaded yet: ask again");
    std::vector<uint32_t> keys;
    if (const Json* k = req.get("keys"); k && k->isArr())
        for (const Json& x : k->a) { uint64_t v = 0; if (!x.isStr() || !parseCell(x.s, v)) { err = "story.graph: keys are hashes such as 0x833D9A19"; return {}; } keys.push_back(uint32_t(v)); }
    const uint32_t from = uint32_t(std::clamp(req.num("from", 0), 0.0, double(count)));
    const double until = nowMs() + std::clamp(req.num("budgetMs", 8), 1.0, 30.0);
    const uint32_t contentId = joaat("ContentId");
    Json rows = Json::array();
    uint32_t i = from;
    for (; i < count && (i == from || nowMs() < until); ++i) {
        uint64_t w[4];
        if (!write(kNatAt, {i}, w)) continue;
        const uint32_t node = uint32_t(w[0]);
        Json row = Json::object().set("node", hex32(node));
        if (write(kNatKind, {node}, w)) row.set("kind", hex(w[0]));
        Json ports = Json::object();
        for (uint32_t p = 0, n = std::min<uint32_t>(number(kNatPorts, {node}), 32); p < n; ++p) {
            if (!write(kNatPortAt, {node, p}, w)) continue;
            const uint32_t port = uint32_t(w[0]);
            Json to = Json::array();
            for (uint32_t l = 0, m = std::min<uint32_t>(number(kNatLinks, {node, port}), 512); l < m; ++l)
                if (write(kNatLinkAt, {node, port, l}, w)) to.push(hex32(uint32_t(w[0])));
            ports.set(hex32(port).c_str(), std::move(to));
        }
        row.set("ports", std::move(ports));
        if (write(kNatAttrGuid, {node, contentId}, w) && (w[0] || w[1])) row.set("guid", hex(w[0]) + ":" + hex(w[1]));
        Json has = Json::object();
        bool any = false;
        for (const uint32_t key : keys) if (write(kNatAttrHash, {node, key}, w)) has.set(hex32(key).c_str(), hex32(uint32_t(w[0]))), any = true;
        if (any) row.set("has", std::move(has));
        rows.push(std::move(row));
    }
    return envelope("verified", kProvider, "story graph",
                    Json::object().set("count", double(count)).set("entry", hex32(number(kNatEntry, {}))).set("next", i < count ? Json(double(i)) : Json()).set("rows", std::move(rows)),
                    Json::object().set("method", "the game's own store of the story, through its natives"));
}
// Flags the story sets as it goes on, by hash ("flowchapter2complete").
Json opFlags(const Json& req, int, uint64_t, std::string& err) {
    std::string why;
    if (!available(&why)) return envelope("unsupported", kProvider, "story flags", {}, {}, {}, why);
    const Json* names = req.get("flags");
    if (!names || !names->isArr()) { err = "story.flags: flags is a list of hashes or names"; return {}; }
    Json out = Json::object();
    for (const Json& x : names->a) {
        uint64_t v = 0;
        if (!x.isStr()) continue;
        if (!parseCell(x.s, v)) v = joaat(x.s.c_str());
        const uint64_t a[1] = {v & 0xFFFFFFFF};
        bool on = false;
        out.set(x.s.c_str(), callBool(kNatFlag, a, 1, &on) ? Json(on) : Json());
    }
    return envelope("verified", kProvider, "story flags", Json::object().set("flags", std::move(out)), Json::object().set("method", "the game's own conditions"));
}

const OpModule kGraph{kProvider, available, {
    {"story.graph", opGraph, "from?: index, 0; budgetMs?: 1 to 30, 8; keys?: attribute hashes to read of each node", "the game's own store of the story"},
    {"story.flags", opFlags, "flags: hashes or names", "the game's own conditions"},
}, {nullptr, nullptr, nullptr}};

}  // namespace
}  // namespace ks
