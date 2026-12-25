// Auteur - What the game knows about a person and tells nobody: person.read.
//
// How someone walks ("stealth", "dazed"), how badly they limp, what they feel (which their whole body shows) and the
// marks on their skin and clothes (blood, bruises, mud) are set with natives that answer nothing, so whether one was
// taken could only be told from a picture. The walk and the limp stand in the person's variables, a hash table of numbers
// by name; the feelings in a list of 32 with the number of the one in force; every mark is in a list too, and the game has
// a function that says whether a mark belongs to a damage pack. Read in the natives' own code on build 1794606036.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cstring>

namespace ks {
namespace {

namespace pn = b1794606036::person;
namespace mp = b1794606036::metaped;

constexpr size_t kMostMarks = 256, kMostPacks = 128;
bool g_faulted = false;

bool available(std::string* why) {
    static int state = 0;
    static std::string reason;
    if (simAdapter()) return true;
    if (g_faulted) { if (why) *why = "reading a person's state faulted earlier in this session"; return false; }
    if (!state) {
        state = buildHas(GamePart::person, &reason) ? 1 : -1;
    }
    if (state < 0 && why) *why = reason;
    return state > 0;
}

// The slot of a variable: the table's hash (two rounds of a 64-bit mix), its group of 16 by the high bits, the slot by the
// low seven; a group with a slot never used (0x80) ends the search.
bool slotOf(const uint8_t* board, uint64_t key, uint32_t& value) {
    const uint32_t groups = *reinterpret_cast<const uint32_t*>(board + pn::kGroupCountOff);
    const uint8_t* const table = *reinterpret_cast<const uint8_t* const*>(board + pn::kGroupsOff);
    if (!table || !groups || (groups & (groups - 1)) || groups > 1u << 16) return false;
    constexpr uint64_t kMul = 0x9DDFEA08EB382D69ull;
    const uint64_t high = key >> 32;
    uint64_t h = ((0x651E95C4D06FBFB1ull + uint32_t(key)) ^ high) * kMul;
    h = (high ^ h ^ (h >> 47)) * kMul;
    h = (h ^ (h >> 47)) * kMul;
    const uint8_t mark = uint8_t(h & 0x7F);
    uint32_t at = uint32_t(h) >> 7;
    for (uint32_t n = 0; n < groups; ++n, ++at) {
        const uint8_t* const g = table + size_t(at & (groups - 1)) * 0x110;
        bool open = false;
        for (int i = 0; i < 16; ++i) {
            const uint8_t* const slot = g + 0x10 + i * 16;
            if (g[i] == mark && *reinterpret_cast<const uint64_t*>(slot) == key) { value = *reinterpret_cast<const uint32_t*>(slot + 8); return true; }
            open |= g[i] == 0x80;
        }
        if (open) return false;
    }
    return false;
}

struct State {
    bool ok = false, hasWalk = false, hasLimp = false;
    uint32_t walk = 0, feeling = 0;
    float limp = 0;
    int marks = -1;                 // -1: nothing can be drawn on this one
    uint8_t pack[kMostPacks] = {};  // per pack asked for: 0 not on them, 1 on them, 2 the game has none by that name
};
void sehState(uint64_t base, uint64_t a, uint64_t b, const uint32_t* packs, size_t n, State& s) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try {
        const uint64_t ped = reinterpret_cast<uint64_t(__fastcall*)(const void*)>(base + mp::kResolveRva)(ref);
        if (!ped) return;
        s.ok = true;
        if (const uint64_t store = reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(base + pn::kStoreRva)(*reinterpret_cast<const uint32_t*>(ped + mp::kEcsOff))) {
            const auto* board = reinterpret_cast<const uint8_t*>(store + pn::kBoardOff);
            uint32_t v = 0;
            if (slotOf(board, pn::kWalkVar, v)) { s.hasWalk = true; s.walk = v; }
            if (slotOf(board, pn::kLimpVar, v)) { s.hasLimp = true; std::memcpy(&s.limp, &v, 4); }
        }
        const uint64_t mind = reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(base + pn::kMindRva)(*reinterpret_cast<const uint32_t*>(ped + mp::kEcsOff));
        if (const uint64_t feelings = mind ? *reinterpret_cast<const uint64_t*>(mind + pn::kFeelingsOff) : 0) {
            const uint32_t now = *reinterpret_cast<const uint32_t*>(feelings + pn::kFeelingNowOff);
            for (int i = 0; now && now != 0xFFFFFFFFu && i < pn::kFeelings; ++i)
                if (const uint64_t one = feelings + i * pn::kFeelingSize; *reinterpret_cast<const uint32_t*>(one + pn::kFeelingIdOff) == now) { s.feeling = *reinterpret_cast<const uint32_t*>(one + pn::kFeelingNameOff); break; }
        }
        const uint64_t drawn = reinterpret_cast<uint64_t(__fastcall*)(uint64_t)>(base + pn::kDamageRva)(ped);
        if (drawn) s.marks = std::clamp(*reinterpret_cast<const int32_t*>(drawn + pn::kMarkCountOff), 0, int(kMostMarks));
        for (size_t i = 0; i < n; ++i) {
            const uint64_t pack = reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(base + pn::kPackRva)(packs[i]);
            if (!pack) { s.pack[i] = 2; continue; }
            for (int k = 0; k < s.marks && !s.pack[i]; ++k) {
                const uint64_t mark = reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(base + pn::kMarkRva)(reinterpret_cast<const uint16_t*>(drawn + pn::kMarkListOff)[k]);
                if (mark && reinterpret_cast<bool(__fastcall*)(uint64_t, uint64_t)>(base + pn::kPackHasRva)(pack, mark)) s.pack[i] = 1;
            }
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_faulted = true;
        s = {};
    }
}

// { entity, marks?: [damage pack: name or hash] }
Json opRead(const Json& req, int, uint64_t, std::string& err) {
    Ent e;
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) { err = "that entity is gone"; return {}; }
    if (entityKind(e) != "ped") { err = "that is not a ped"; return {}; }
    std::vector<uint32_t> packs;
    if (const Json* list = req.get("marks")) {
        if (!list->isArr() || list->a.size() > kMostPacks) { err = "person.read: marks is a list of at most 128 damage packs (names or hashes)"; return {}; }
        for (const Json& v : list->a) {
            uint64_t x = 0;
            if (v.isNum()) packs.push_back(uint32_t(int64_t(v.n)));
            else if (v.isStr() && !v.s.empty()) packs.push_back(parseCell(v.s, x) ? uint32_t(x) : joaat(v.s.c_str()));
            else { err = "person.read: a damage pack is a name or a hash"; return {}; }
        }
    }
    State s;
    if (simAdapter()) s.ok = true;
    else sehState(gameBaseAddr(), e.a, e.b, packs.data(), packs.size(), s);
    if (!s.ok) return envelope("failed", "engine.person", ledgerIdOf(e), {}, {}, {}, g_faulted ? "reading it faulted" : "that ped is not loaded");
    Json on = Json::array(), none = Json::array();
    for (size_t i = 0; i < packs.size(); ++i) {
        if (s.pack[i] == 1) on.push(hex32(packs[i]));
        if (s.pack[i] == 2) none.push(hex32(packs[i]));
    }
    Json v = Json::object().set("walk", s.hasWalk && s.walk ? Json(hex32(s.walk)) : Json()).set("limp", s.hasLimp ? Json(double(s.limp)) : Json()).set("feeling", s.feeling ? Json(hex32(s.feeling)) : Json()).set("markCount", s.marks < 0 ? Json() : Json(double(s.marks)));
    if (!packs.empty()) v.set("marks", on).set("unknown", none);
    return envelope(simAdapter() ? "partial" : "verified", "engine.person", ledgerIdOf(e), v, Json::object().set("method", simAdapter() ? "simulated: a simulated person has no state of this kind" : "the person's variables and the list of marks on them"));
}

const OpModule kPerson{"engine.person", available, {
    {"person.read", opRead, "entity: ped; marks?: [damage pack name or hash]", "the ped's variables and the marks on it"},
}};

}  // namespace
}  // namespace ks
