// Auteur - Weapon grants through VI_GIVE_ITEM_TO_PED_ASYNC, and ammo that is read back.
//
// The grant is the game's own inventory transaction (build 1794606036), the sequence Kerosene proved in game
// (build/kerosene/src/spawn.cpp giveItemRaw, weapons.cpp give, research/weapons/NOTES.md), run as an async
// operation over frames. Two crashes of the game happened while grants were in flight (feedback 25e2d15d-65), so this
// file restores every wait and check of that sequence and adds the ones a frame-stepped operation needs:
//   - the script program and its task token are looked up right before the native, in the frame that calls it
//     (Kerosene does both in one fiber step; the program can change between frames);
//   - only task status 5 is success; another status >= 5 is the game refusing that attempt;
//   - a task is never released while it runs, and its pin holder lives in the process heap until the game finishes
//     it: an operation that ends, is cancelled or loses its client hands the pin to a keeper that releases it later.
//     (The old code reset the holder for the fallback retry, and freed it with the operation.);
//   - no second give is sent while an earlier task of the same grant is still pinned;
//   - one grant per ped at a time: later grants to that ped wait in the "queued" phase;
//   - after the weapon lands and is equipped the grant waits for the equip to settle (the current weapon is the new
//     one, the weapon object is in hand, the ped isn't reloading) before it answers and frees the ped. The equip
//     animation is what Kerosene's notes say plays for about a second after a give; a grant sent into it was the
//     moment of the first crash;
//   - a grant that landed waits for the inventory to settle before ammo, equip, or the answer: the carried set (read
//     over the weapon list the caller passes as "watch") must hold still, and after a swap the weapon it replaced must
//     be gone. The third crash, reproduced in game on 2026-12-15, came from a grant sent 14 ms after one that swapped;
//   - every frame step names itself in the crash marker (op, phase, target), so a crash names the grant and phase.
#include "engine/weapons.h"
#include "engine/builds/b1794606036.h"

#include <intrin.h>
#include <algorithm>
#include <cstring>
#include <list>
#include <map>
#include <memory>

namespace ks {
namespace {

constexpr uint64_t kPinRva = 0x0381A110ull;
constexpr uint64_t kUnpinRva = 0x0205D410ull;
constexpr uint64_t kTaskTypeHash = 0xB160382E3F59FF92ull;  // the vehicle create-task type; the give reports through it

constexpr uint8_t kSigPin[16] = {
    0x41, 0x57, 0x41, 0x56, 0x41, 0x54, 0x56, 0x57,
    0x53, 0x48, 0x83, 0xEC, 0x38, 0x48, 0x89, 0xD7
};
constexpr uint8_t kSigUnpin[16] = {
    0x41, 0x57, 0x41, 0x56, 0x41, 0x54, 0x56, 0x57,
    0x53, 0x48, 0x83, 0xEC, 0x28, 0x83, 0x39, 0x00
};

constexpr uint64_t kNatGiveItemAsync     = 0xF6B90B9A3B4F8493ull;  // VI_GIVE_ITEM_TO_PED_ASYNC
constexpr uint64_t kNatIsCarryingWeapon  = 0x2BD74AAD0D65E791ull;  // IS_PED_CARRYING_WEAPON
constexpr uint64_t kNatHasPedGotWeapon   = 0x770BD74372134FD0ull;  // HAS_PED_GOT_WEAPON
constexpr uint64_t kNatSetCurrentWeapon  = 0xAB6883F352096D4Dull;  // SET_CURRENT_PED_WEAPON
constexpr uint64_t kNatGetCurrentWeapon  = 0x465FE2ABC5781BB4ull;  // GET_CURRENT_PED_WEAPON
constexpr uint64_t kNatGetWeaponObject   = 0x650F4A03C4C6F56Cull;  // GET_CURRENT_PED_WEAPON_ENTITY_INDEX
constexpr uint64_t kNatIsPedReloading    = 0x739BA6AEDB4EFF39ull;  // IS_PED_RELOADING
constexpr uint64_t kNatInteriorOfEntity  = 0xA89B909E4BE89767ull;  // GET_INTERIOR_FROM_ENTITY
constexpr uint64_t kNatIsPedSwimming     = 0xED6A4B3D621CD89Cull;  // IS_PED_SWIMMING
constexpr uint64_t kNatWeaponGroup       = 0xAE6600DA1235EB35ull;  // GET_WEAPONTYPE_GROUP
constexpr uint64_t kNatIsWeaponValid     = 0xA30CCB4C6C838EE9ull;  // IS_WEAPON_VALID
constexpr uint64_t kNatGetAmmoType       = 0xCD94608B80152C74ull;  // GET_PED_AMMO_TYPE_FROM_WEAPON
constexpr uint64_t kNatGetMaxAmmo        = 0x85DF36CC23E9EDD3ull;  // GET_MAX_AMMO
constexpr uint64_t kNatGetAmmoByType     = 0xAA86B93EC62DDFCEull;  // GET_PED_AMMO_BY_TYPE
constexpr uint64_t kNatSetAmmoByType     = 0xEE189281A02E1E0Full;  // SET_PED_AMMO_BY_TYPE
constexpr uint64_t kNatInventoryOfPed    = 0x5C09919CEC2DCB5Dull;  // _INVENTORY_GET_INVENTORY_ID_FROM_PED
constexpr uint64_t kNatInventoryCount    = 0x0368842118780FA2ull;  // _INVENTORY_GET_INVENTORY_ITEM_COUNT_WITH_ITEMID

constexpr uint64_t kGiveReasonDefault = 0xE4DF46D5ull << 32;  // joaat("default")
// The give's last cell (Kerosene's notes): low half 0 equips where there is room, 1 is the pickup selector, 2 skips
// the room check and doesn't equip; high half is what happens with no room (0 refuse, 1 drop, 2 remove).
enum class Fit : uint64_t {
    Keep       = 0ull,
    Swap       = 1ull | (1ull << 32),
    SwapRemove = 1ull | (2ull << 32),
    Store      = 2ull,
};
const char* fitName(Fit f) {
    switch (f) {
    case Fit::Keep: return "keep";
    case Fit::Swap: return "swap";
    case Fit::SwapRemove: return "swapRemove";
    case Fit::Store: return "store";
    }
    return "?";
}

// Frame budgets, Kerosene's where it has one.
constexpr int kTaskFrames = 90;       // kGiveFrames: "an item give reports back within a few frames"
constexpr int kHasFrames = 30;        // giveOne: up to 30 frames for the weapon to be the ped's
constexpr int kCarriedFrames = 30;    // give: up to 30 more for it to be on the body
constexpr int kNoRoomFrames = 10;     // ordinary peds have no protagonist inventory transition
constexpr int kSettleFrames = 90;     // the equip has this long to show settled signals
constexpr double kEquipResendMs = 160; // between equip requests while the hand shows another weapon (10 frames at 60 fps)
constexpr double kEquipGiveUpMs = 600; // after the first equip request: a draw that takes shows by then (in game 13-21 ms;
                                       // the simulator's draw 350 ms); timed, not counted in frames, so a fast or slow
                                       // frame rate can't end the wait before a draw lands
constexpr int kEquipSends = 3;        // equip requests at most: an accepted one shows in the hand within 1-2 frames
constexpr int kSettleStable = 6;      // frames in a row the signals must agree
constexpr double kSettleFallbackMs = 1000;  // the equip animation's length per Kerosene's notes: the last resort
constexpr double kQueueDefaultMs = 10000;
constexpr int kInvFrames = 150;       // the carried set has this long to settle after a give
constexpr int kSwapStable = 30;       // after a swap it must hold still this many frames (half a second)
constexpr double kInvFallbackMs = 1500;  // the last resort when no settled inventory was seen, or nothing can be watched
constexpr size_t kMaxWatch = 512;

uint32_t parseWeaponHash(const Json& v) {
    if (v.isNum()) return static_cast<uint32_t>(static_cast<int64_t>(v.n));
    if (v.isStr()) {
        if (v.s.size() > 2 && v.s[0] == '0' && (v.s[1] == 'x' || v.s[1] == 'X')) {
            uint64_t x = 0;
            if (parseCell(v.s, x)) return static_cast<uint32_t>(x);
        }
        return joaat(v.s.c_str());
    }
    return 0;
}

uint64_t readTlsBlock(int slot) {
    uint64_t blk = 0;
    __try {
        blk = *reinterpret_cast<const uint64_t*>(__readgsqword(0x58) + uint64_t(slot) * 8);
    } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
    return blk;
}

uint64_t findScriptProgram(int* slotOut) {
    const uint64_t base = gameBaseAddr();
    const uint64_t imgEnd = base + b1794606036::kImageSize;
    static int cachedSlot = -1;

    auto trySlot = [&](int slot) -> uint64_t {
        const uint64_t blk = readTlsBlock(slot);
        if (!blk || !readable(blk + 0x1478, 8)) return 0;
        uint64_t ctx = 0, vt = 0, f4 = 0;
        if (!readMem(blk + 0x1478, &ctx, 8) || !ctx || !readMem(ctx, &vt, 8) || vt < base || vt >= imgEnd ||
            !readMem(vt + 0x20, &f4, 8) || f4 < base || f4 >= imgEnd)
            return 0;
        uint64_t prog = 0;
        __try {
            prog = reinterpret_cast<uint64_t (*)(uint64_t)>(f4)(ctx);
        } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
        uint32_t count = 0;
        uint64_t tab = 0;
        if (!prog || !readMem(prog + 0x144, &count, 4) || !count || count > 64 ||
            !readMem(prog + 0x148, &tab, 8) || !readable(tab, 24))
            return 0;
        return prog;
    };

    if (cachedSlot >= 0) {
        if (uint64_t p = trySlot(cachedSlot)) {
            if (slotOut) *slotOut = cachedSlot;
            return p;
        }
    }
    for (int s = 0; s < 128; ++s) {
        if (uint64_t p = trySlot(s)) {
            cachedSlot = s;
            if (slotOut) *slotOut = s;
            return p;
        }
    }
    return 0;
}

// The task records are read 1024 at a time, as Kerosene does: one guarded read per record (a VirtualQuery each) cost
// 3.2 s in game when the program was not the cached one. Tokens are kept per program, because the program found on
// the game's TLS slot is not always the same from one frame to the next.
uint32_t findTypeToken(uint64_t prog, uint64_t typeHash) {
    static std::map<std::pair<uint64_t, uint64_t>, uint32_t> cache;
    if (auto it = cache.find({prog, typeHash}); it != cache.end()) return it->second;
    if (cache.size() > 64) cache.clear();
    static std::vector<uint8_t> blk;

    uint32_t count = 0;
    uint64_t tab = 0;
    if (!readMem(prog + 0x144, &count, 4) || !readMem(prog + 0x148, &tab, 8)) return 0;
    for (uint32_t i = 0; i < count && i < 64; ++i) {
        uint64_t entry[3] = {};
        if (!readMem(tab + uint64_t(i) * 24, entry, sizeof entry)) break;
        const uint64_t mod = entry[0];
        const uint32_t firstTok = static_cast<uint32_t>(entry[2] & 0xFFFFFFFFull);
        const uint32_t endTok = static_cast<uint32_t>(entry[2] >> 32);
        uint64_t recs = 0;
        if (!mod || !readMem(mod + 0x30, &recs, 8) || !recs || endTok <= firstTok || endTok - firstTok > 200000)
            continue;
        bool stop = false;
        for (uint32_t first = firstTok; first < endTok && !stop; first += 1024) {
            const uint32_t n = std::min<uint32_t>(1024, endTok - first);
            blk.resize(size_t(n) * 136);
            if (!readMem(recs + uint64_t(first - firstTok) * 136, blk.data(), blk.size())) { stop = true; break; }
            for (uint32_t t = 0; t < n; ++t) {
                uint64_t idHash = 0;
                std::memcpy(&idHash, blk.data() + size_t(t) * 136 + 0x10, 8);
                if (idHash == typeHash) {
                    cache[{prog, typeHash}] = first + t;
                    return first + t;
                }
            }
        }
    }
    return 0;
}

uint64_t resolveStrongHandle(int tlsSlot, uint32_t handle) {
    if (tlsSlot < 0 || !handle) return 0;
    const uint64_t blk = readTlsBlock(tlsSlot);
    uint64_t heap = 0, slots = 0;
    uint32_t stride = 0;
    if (!blk || !readMem(blk + 0x1470, &heap, 8) || !heap ||
        !readMem(heap + 0x1610, &slots, 8) || !slots ||
        !readMem(heap + 0x161C, &stride, 4) || !stride)
        return 0;
    uint64_t val = 0;
    if (!readMem(slots + uint64_t((handle >> 4) & 0xFFFFFFu) * stride, &val, 8)) return 0;
    return val & 0x00FFFFFFFFFFFFFFull;
}

bool sehPin(uint64_t base, uint64_t* holder, uint64_t taskPtr) {
    __try {
        reinterpret_cast<void (*)(void*, void*)>(base + kPinRva)(holder, reinterpret_cast<void*>(taskPtr));
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return false;
    }
}

void sehUnpin(uint64_t base, uint64_t* holder) {
    __try {
        reinterpret_cast<void (*)(void*, void*)>(base + kUnpinRva)(holder, nullptr);
    } __except (EXCEPTION_EXECUTE_HANDLER) {}
}

// ---- Pins: a task the game is running, held until the game finishes it ---------------------------------------------
// The holder is the engine's strong-handle record. It lives in the process heap, not in an operation's state, so it
// outlives the operation (and this DLL's own heap) for as long as the game may still look at it.
struct Pin {
    uint64_t* holder = nullptr;
    uint32_t handle = 0;
    int tlsSlot = -1;
    uint64_t base = 0;
    Ent ped;
    std::string label;      // "op-12 ped.giveWeapon 0x...": who sent it
    bool orphan = false;    // its operation is gone; the keeper releases it once the game is done
    double sinceMs = 0;
};
std::list<Pin> g_pins;  // a list: addresses never move

// The task's status (0..4 running, 5 done, above 5 refused); -1 when it can't be read this frame.
int pinStatus(const Pin& p) {
    if (!p.handle) return -1;
    const uint64_t at = resolveStrongHandle(p.tlsSlot, p.handle);
    uint64_t q2 = 0;
    if (!at || !readable(at, 0x40) || !readMem(at + 16, &q2, 8)) return -1;
    return int((q2 >> 16) & 0xFF);
}

// Releases a finished task and forgets the pin. Never called for a running one.
void pinRelease(std::list<Pin>::iterator it) {
    sehUnpin(it->base, it->holder);
    HeapFree(GetProcessHeap(), 0, it->holder);
    g_pins.erase(it);
}

// A task still pinned for this ped keeps later grants to it waiting for up to kPinBlockMs after it was sent; past
// that it stays pinned (it is never released while it runs) but no longer blocks, and the grant says so.
constexpr double kPinBlockMs = 30000;
const Pin* pedRunningPin(Ent ped) {
    for (const Pin& p : g_pins)
        if (p.ped == ped) return &p;
    return nullptr;
}

void pinKeeperTick(double) {
    for (auto it = g_pins.begin(); it != g_pins.end();) {
        auto cur = it++;
        if (!cur->orphan) continue;
        if (pinStatus(*cur) >= 5) pinRelease(cur);
    }
}

// ---- One grant per ped -----------------------------------------------------------------------------------------------
struct Claim {
    std::string opId;     // the grant that holds the ped; empty when free
    std::string phase;
    double freeAtMs = 0;  // a grant cancelled mid-equip leaves the ped busy until then
};
std::map<Ent, Claim> g_claims;

std::string leaseKey(const std::string& target) { return "inventory:" + target; }

// ---- Reads ---------------------------------------------------------------------------------------------------------
bool isCarrying(Ent ped, uint32_t w) {
    bool v = false;
    uint64_t a[3] = {ped.a, ped.b, uint64_t(w)};
    return hasNative(kNatIsCarryingWeapon) && callBool(kNatIsCarryingWeapon, a, 3, &v) && v;
}

// The ped's at all: carried, "got", or in the character's inventory (Kerosene's has(); the inventory read was lost
// in the port, and a weapon landed with fit "store" is only there).
bool hasWeapon(Ent ped, uint32_t w) {
    if (isCarrying(ped, w)) return true;
    bool v = false;
    uint64_t a[5] = {ped.a, ped.b, uint64_t(w), 0, 0};
    if (hasNative(kNatHasPedGotWeapon) && callBool(kNatHasPedGotWeapon, a, 5, &v) && v) return true;
    if (hasNative(kNatInventoryOfPed) && hasNative(kNatInventoryCount)) {
        int64_t inv = 0, n = 0;
        uint64_t pa[2] = {ped.a, ped.b};
        if (callInt(kNatInventoryOfPed, pa, 2, &inv) && inv != 0 && inv != -1) {
            uint64_t ca[3] = {uint64_t(uint32_t(inv)), uint64_t(w), 0};
            if (callInt(kNatInventoryCount, ca, 3, &n) && n > 0) return true;
        }
    }
    return false;
}

// The weapon in the ped's hands; false when the native is missing or faulted.
bool currentWeapon(Ent ped, uint32_t* out) {
    if (!hasNative(kNatGetCurrentWeapon)) return false;
    alignas(16) uint64_t buf[2] = {};
    uint64_t a[5] = {ped.a, ped.b, reinterpret_cast<uint64_t>(buf), 0, 0};
    uint64_t r[16] = {};
    if (rawCall(kNatGetCurrentWeapon, a, 5, r) != 0) return false;
    *out = uint32_t(buf[0] & 0xFFFFFFFFull);
    return true;
}

bool weaponObjectInHand(Ent ped, bool* known) {
    *known = false;
    if (!hasNative(kNatGetWeaponObject)) return false;
    Ent obj{};
    uint64_t a[3] = {ped.a, ped.b, 0};
    if (!callEnt(kNatGetWeaponObject, a, 3, &obj)) return false;
    *known = true;
    return obj.valid();
}

bool isReloading(Ent ped) {
    bool v = false;
    uint64_t a[2] = {ped.a, ped.b};
    return hasNative(kNatIsPedReloading) && callBool(kNatIsPedReloading, a, 2, &v) && v;
}

// "throwable", "melee", "gun", or "unknown" (the game's weapon group). Throwables have no object in hand while
// equipped in the way guns do, and their ammo is the count carried.
std::string weaponKind(uint32_t w, uint32_t* groupOut) {
    *groupOut = 0;
    int64_t g = 0;
    uint64_t a[1] = {uint64_t(w)};
    if (!hasNative(kNatWeaponGroup) || !callInt(kNatWeaponGroup, a, 1, &g) || !g) return "unknown";
    *groupOut = uint32_t(g);
    if (uint32_t(g) == joaat("GROUP_THROWN")) return "throwable";
    if (uint32_t(g) == joaat("GROUP_MELEE")) return "melee";
    return "gun";
}

// Which of the body's fixed places a weapon takes (Kerosene's notes: 2 long guns, 2 handguns, 1 melee, 1 throwable),
// by the game's weapon group: 1 long gun, 2 handgun, 0 anything else (melee, throwables and tools are not counted).
// Seated in a vehicle (IS_PED_IN_ANY_VEHICLE). A seated player draws no long gun and the game was seen adding nothing
// to full long-gun places then (2026-12-15, the player in a crane and other vehicles), so the grant reads this first.
bool seatedInVehicle(Ent ped) {
    const uint64_t a[5] = {ped.a, ped.b, 0, 0, 0};
    bool v = false;
    return hasNative(b1794606036::nat::kIsPedInAnyVehicle) && callBool(b1794606036::nat::kIsPedInAnyVehicle, a, 5, &v) && v;
}

int bodyPlace(uint32_t w) {
    int64_t g = 0;
    uint64_t a[1] = {uint64_t(w)};
    if (!hasNative(kNatWeaponGroup) || !callInt(kNatWeaponGroup, a, 1, &g) || !g) return 0;
    const uint32_t grp = uint32_t(g);
    if (grp == joaat("GROUP_PISTOL") || grp == joaat("GROUP_REVOLVER")) return 2;
    for (const char* n : {"GROUP_SMG", "GROUP_RIFLE", "GROUP_REPEATER", "GROUP_MG", "GROUP_SHOTGUN", "GROUP_SNIPER", "GROUP_HEAVY"})
        if (grp == joaat(n)) return 1;
    return 0;
}

// ---- Ammo, told ----------------------------------------------------------------------------------------------------
struct AmmoRec {
    bool requested = true;
    uint32_t type = 0;
    int before = -1, after = -1;
    int max = -1;          // -1: the game did not report one
    int set = -1;          // what was written; -1: nothing
    std::string skipped;   // why nothing was written
    std::string note;
    bool applicable = true;  // false: this weapon has no ammo type (melee)
};

bool readAmmo(Ent ped, uint32_t type, int* out) {
    if (!hasNative(kNatGetAmmoByType) || !type) return false;
    int64_t v = 0;
    uint64_t a[3] = {ped.a, ped.b, uint64_t(type)};
    if (!callInt(kNatGetAmmoByType, a, 3, &v)) return false;
    *out = int(v);
    return true;
}

// Reads the type, the count and the maximum, and writes the maximum when asked. The count after is read in a later
// frame (ammoReadBack).
AmmoRec ammoWrite(Ent ped, uint32_t w, bool fill) {
    AmmoRec r;
    r.requested = fill;
    if (!hasNative(kNatGetAmmoType)) { r.skipped = "GET_PED_AMMO_TYPE_FROM_WEAPON is not in this build"; return r; }
    int64_t t = 0;
    uint64_t a3[3] = {ped.a, ped.b, uint64_t(w)};
    if (!callInt(kNatGetAmmoType, a3, 3, &t)) { r.skipped = "GET_PED_AMMO_TYPE_FROM_WEAPON faulted"; return r; }
    if (!t) {
        r.applicable = false;
        // The game answers no ammo type both for weapons without ammo and for a weapon the ped does not have.
        r.skipped = hasWeapon(ped, w) ? "the game reports no ammo type for this weapon (melee weapons and tools have none)"
                                      : "the ped does not have this weapon, so the game reports no ammo type for it";
        return r;
    }
    r.type = uint32_t(t);
    if (!readAmmo(ped, r.type, &r.before)) r.note = "GET_PED_AMMO_BY_TYPE did not answer";
    if (hasNative(kNatGetMaxAmmo)) {
        alignas(16) uint64_t mxBuf[2] = {};
        uint64_t ma[4] = {ped.a, ped.b, reinterpret_cast<uint64_t>(mxBuf), uint64_t(w)};
        uint64_t res[16] = {};
        if (rawCall(kNatGetMaxAmmo, ma, 4, res) == 0 && (res[0] & 0xFFFFFFFFull) != 0) {
            const int mx = int(int32_t(mxBuf[0] & 0xFFFFFFFFull));
            if (mx > 0) r.max = mx;
        }
    }
    if (!fill) { r.skipped = "not asked (fillAmmo: false)"; return r; }
    if (!hasNative(kNatSetAmmoByType)) { r.skipped = "SET_PED_AMMO_BY_TYPE is not in this build"; return r; }
    if (r.max > 0 && r.before >= r.max) { r.skipped = "already full"; return r; }
    // With no maximum from the game a large count is written and the answer says so; the count read back shows
    // whether the game kept it or capped it.
    r.set = r.max > 0 ? r.max : 9999;
    uint64_t sa[5] = {ped.a, ped.b, uint64_t(r.type), uint64_t(uint32_t(r.set)), 0};
    if (!callVoid(kNatSetAmmoByType, sa, 5)) { r.skipped = "SET_PED_AMMO_BY_TYPE faulted"; r.set = -1; }
    return r;
}

void ammoReadBack(Ent ped, AmmoRec& r) {
    if (!r.type) return;
    if (!readAmmo(ped, r.type, &r.after)) r.note = "GET_PED_AMMO_BY_TYPE did not answer after the write";
}

// True when what was promised about ammo is confirmed: full (or not applicable, or not asked).
bool ammoConfirmed(const AmmoRec& r) {
    if (!r.requested || !r.applicable) return true;
    if (r.skipped == "already full") return r.after >= 0 ? (r.max <= 0 || r.after >= r.max) : r.before >= r.max;
    if (r.set < 0 || r.after < 0) return false;
    return r.max > 0 ? r.after >= r.max : r.after == r.set;
}

Json ammoJson(const AmmoRec& r) {
    Json j = Json::object();
    if (r.type) j.set("type", hex32(r.type));
    if (r.before >= 0) j.set("before", r.before);
    if (r.after >= 0) j.set("after", r.after);
    else if (r.before >= 0 && r.set < 0) j.set("after", r.before);
    if (r.max > 0) j.set("max", r.max);
    else if (r.applicable && r.type) j.set("max", "unknown");
    if (r.set >= 0) j.set("set", r.set);
    j.set("filled", r.applicable && r.requested && ammoConfirmed(r));
    if (!r.skipped.empty()) j.set("skipped", r.skipped);
    if (r.max <= 0 && r.set >= 0) {
        j.set("note", "the game reported no maximum for this weapon, so " + std::to_string(r.set) + " was written" +
                          (r.after >= 0 && r.after != r.set ? "; it holds " + std::to_string(r.after) + " (its own cap)" : ""));
    } else if (!r.note.empty()) {
        j.set("note", r.note);
    }
    if (r.type) j.set("readBy", "GET_PED_AMMO_BY_TYPE");
    return j;
}

// SET_CURRENT_PED_WEAPON(ped, weapon, equipNow, 0, false, false, 4): the last argument is the 4 the game's own scripts
// always pass. In game (2026-12-15) a request is sometimes dropped (about one in five, typically the first after the
// ped was unarmed), so the settle phase sends it again until the hand shows the weapon.
void equipNow(Ent ped, uint32_t w) {
    if (!hasNative(kNatSetCurrentWeapon)) return;
    uint64_t ea[8] = {ped.a, ped.b, uint64_t(w), 1, 0, 0, 0, 4};
    callVoid(kNatSetCurrentWeapon, ea, 8);
}

// ---- The grant -----------------------------------------------------------------------------------------------------
enum class Ph { Queued, Issue, Task, Land, InvSettle, InvWait, Ammo, AmmoRead, Equip, Settle, SettleWait };
const char* phName(Ph p) {
    switch (p) {
    case Ph::Queued: return "queued";
    case Ph::Issue: return "issue";
    case Ph::Task: return "task";
    case Ph::Land: return "land";
    case Ph::InvSettle: return "inventory-settle";
    case Ph::InvWait: return "inventory-wait";
    case Ph::Ammo: return "ammo";
    case Ph::AmmoRead: return "ammo-read";
    case Ph::Equip: return "equip";
    case Ph::Settle: return "settle";
    case Ph::SettleWait: return "settle-wait";
    }
    return "?";
}

struct Grant {
    Ent ped;
    std::string target;   // ledger id
    std::string marker;   // "<ledger id> <weapon>", for the crash marker
    uint32_t w = 0;
    std::string kind;
    uint32_t group = 0;
    int count = 1;
    bool equip = true, fill = true, autoSwap = true;
    Fit fit = Fit::Keep;
    int connId = -1;
    uint64_t connGen = 0;
    double queueMs = kQueueDefaultMs;
    Ph ph = Ph::Queued;
    std::string lastPhase = "queued";
    int frames = 0;
    double startMs = 0, phaseMs = 0;
    bool claimed = false, alreadyCarried = false, swapped = false;
    int issued = 0;
    std::list<Pin>::iterator pin;
    bool hasPin = false;
    int lastStatus = -1;          // the last task's status as read
    bool taskStillRunning = false;  // left pinned after kTaskFrames
    bool taskUnobservable = false;
    std::vector<std::string> warnings;
    AmmoRec ammo;
    bool ammoDone = false;
    uint32_t current = 0;
    bool currentKnown = false;
    std::string settleBy;
    int settleFrames = 0, stable = 0;
    uint32_t lastCurrent = 0;
    double settleWaitUntil = 0;
    // The inventory around the give: the weapons watched, what was carried before, and how it settled.
    std::vector<uint32_t> watch, before, setLast, removed, added;
    int setStable = 0, invFrames = 0;
    std::string invBy;
    double invWaitUntil = 0;
    int equipSends = 0;
    double firstEquipMs = 0, lastEquipMs = 0;
    int handSteady = 0;
    std::string notDrawn;  // why the equip did not take, when it didn't
    bool equipBlocked = false;
    bool limited = false;  // the ped's inventory has carry limits (the player)
    bool seated = false;   // seated in a vehicle when last read
    int place = 0;         // bodyPlace: 1 long gun, 2 handgun, 0 other
    double phaseSince = 0;
    std::vector<std::pair<std::string, double>> phaseLog;  // how long each phase took, in order
    bool done = false;
};

// Which of the watched weapons (and the one given) the ped carries, sorted.
std::vector<uint32_t> carriedSet(const Grant& g) {
    std::vector<uint32_t> out;
    bool self = false;
    for (uint32_t h : g.watch) {
        if (h == g.w) self = true;
        if (isCarrying(g.ped, h)) out.push_back(h);
    }
    if (!self && isCarrying(g.ped, g.w)) out.push_back(g.w);
    std::sort(out.begin(), out.end());
    return out;
}

void diffInventory(Grant& g, const std::vector<uint32_t>& now) {
    g.removed.clear();
    g.added.clear();
    for (uint32_t h : g.before)
        if (!std::binary_search(now.begin(), now.end(), h)) g.removed.push_back(h);
    for (uint32_t h : now)
        if (!std::binary_search(g.before.begin(), g.before.end(), h)) g.added.push_back(h);
}

void setPhase(Grant& g, Ph p) {
    g.phaseLog.emplace_back(g.lastPhase, nowMs() - g.phaseSince);
    g.phaseSince = nowMs();
    g.ph = p;
    g.lastPhase = phName(p);
    g.frames = 0;
    g.phaseMs = nowMs();
    auto it = g_claims.find(g.ped);
    if (g.claimed && it != g_claims.end()) it->second.phase = g.lastPhase;
}

// The pin passes to the keeper; the ped's claim ends. Called once, whatever ends the grant.
void releaseGrant(Grant& g, const std::string& opId, bool midEquip) {
    if (g.done) return;
    g.done = true;
    if (g.hasPin) {
        if (pinStatus(*g.pin) >= 5) pinRelease(g.pin);
        else g.pin->orphan = true;
        g.hasPin = false;
    }
    if (g.claimed) {
        auto it = g_claims.find(g.ped);
        if (it != g_claims.end() && it->second.opId == opId) {
            it->second.opId.clear();
            it->second.phase.clear();
            it->second.freeAtMs = nowMs() + (midEquip ? kSettleFallbackMs : 0);
        }
        leaseRelease(leaseKey(g.target), g.connId);
        g.claimed = false;
    }
    clearMarkerContext();
}

// Whether the ped is free for this grant, and if not, why.
bool pedFree(Grant& g, const std::string& opId, std::string* why) {
    if (const Pin* p = pedRunningPin(g.ped)) {
        const std::string what = "an earlier grant's task to this ped is still running in the game (" + p->label + ", " +
                                 std::to_string(int((nowMs() - p->sinceMs) / 1000)) + " s)";
        if (nowMs() - p->sinceMs < kPinBlockMs) {
            *why = what;
            return false;
        }
        if (g.warnings.empty() || g.warnings.back() != what) g.warnings.push_back(what + "; it stays pinned, and this grant went ahead");
    }
    auto it = g_claims.find(g.ped);
    if (it == g_claims.end()) return true;
    if (!it->second.opId.empty() && it->second.opId != opId) {
        *why = "grant " + it->second.opId + " to this ped is in phase \"" + it->second.phase + "\"";
        return false;
    }
    if (it->second.opId.empty() && nowMs() < it->second.freeAtMs) {
        *why = "the last grant to this ped was cancelled during its equip; waiting for it to settle";
        return false;
    }
    return true;
}

Json grantValue(const Grant& g, bool carried, bool has) {
    Json task = Json::object().set("issued", g.issued).set("fit", fitName(g.fit));
    if (g.lastStatus >= 0) task.set("status", g.lastStatus);
    if (g.taskStillRunning) task.set("stillRunning", true);
    if (g.taskUnobservable) task.set("observed", false);
    Json v = Json::object()
                 .set("weapon", hex32(g.w))
                 .set("kind", g.kind)
                 .set("carried", carried)
                 .set("has", has)
                 .set("alreadyCarried", g.alreadyCarried)
                 .set("seated", g.seated)
                 .set("equipped", g.currentKnown && g.current == g.w)
                 .set("current", g.currentKnown ? Json(hex32(g.current)) : Json("unknown"))
                 .set("swapped", g.swapped)
                 .set("ammo", ammoJson(g.ammo))
                 .set("elapsedMs", std::floor(nowMs() - g.startMs));
    if (g.group) v.set("group", hex32(g.group));
    Json ph = Json::array();
    for (const auto& [name, ms] : g.phaseLog) ph.push(Json::object().set("phase", name).set("ms", std::floor(ms)));
    ph.push(Json::object().set("phase", g.lastPhase).set("ms", std::floor(nowMs() - g.phaseSince)));
    v.set("phases", std::move(ph));
    if (g.equipSends) v.set("equipRequests", g.equipSends);
    if (!g.alreadyCarried) v.set("task", std::move(task));
    if (!g.settleBy.empty()) v.set("settle", Json::object().set("by", g.settleBy).set("frames", g.settleFrames));
    if (!g.invBy.empty()) {
        Json rem = Json::array(), add = Json::array();
        Json kept = Json::array();
        for (uint32_t h : g.removed) {
            rem.push(hex32(h));
            if (hasWeapon(g.ped, h)) kept.push(hex32(h));  // off the body but still the ped's (stored)
        }
        for (uint32_t h : g.added) add.push(hex32(h));
        v.set("inventory", Json::object()
                               .set("watched", int(g.watch.size()))
                               .set("removed", std::move(rem))
                               .set("removedStillOwned", std::move(kept))
                               .set("added", std::move(add))
                               .set("settledBy", g.invBy)
                               .set("frames", g.invFrames));
    }
    return v;
}

bool finishGrant(AsyncOp& self, Grant& g, const char* state, const std::string& reason, bool carried, bool has,
                 std::vector<std::string> unconfirmed = {}) {
    Json value = grantValue(g, carried, has);
    Json ver = Json::object()
                   .set("method", g.alreadyCarried ? "IS_PED_CARRYING_WEAPON" : "VI_GIVE_ITEM_TO_PED_ASYNC")
                   .set("readback", "IS_PED_CARRYING_WEAPON, HAS_PED_GOT_WEAPON, inventory count, GET_PED_AMMO_BY_TYPE, GET_CURRENT_PED_WEAPON")
                   .set("phase", g.lastPhase);
    if (!unconfirmed.empty()) {
        Json u = Json::array();
        for (const std::string& s : unconfirmed) u.push(s);
        ver.set("unconfirmed", std::move(u));
    }
    const bool midEquip = g.ph == Ph::Settle || g.ph == Ph::SettleWait || g.ph == Ph::Equip || g.ph == Ph::InvSettle ||
                          g.ph == Ph::InvWait || g.ph == Ph::Ammo || g.ph == Ph::AmmoRead;
    releaseGrant(g, self.id, std::string(state) == "failed" && midEquip);
    return finishOperation(self, envelope(state, "engine.weapons", g.target, std::move(value), std::move(ver), g.warnings, reason));
}

// Ends the grant from the settled state: verified only when every promise was read back.
bool finishLanded(AsyncOp& self, Grant& g) {
    const bool carried = isCarrying(g.ped, g.w);
    const bool has = carried || hasWeapon(g.ped, g.w);
    std::vector<std::string> un;
    if (!has) return finishGrant(self, g, "failed", "the weapon is no longer the ped's", carried, has);
    if (g.fit != Fit::Store && !carried) un.push_back("carried (it is in the inventory, not on the body)");
    if (!ammoConfirmed(g.ammo)) un.push_back("ammo (" + (g.ammo.skipped.empty() ? std::string("count read back below what was set") : g.ammo.skipped) + ")");
    if (g.equip && carried && !(g.currentKnown && g.current == g.w))
        un.push_back(!g.notDrawn.empty() ? "equipped: " + g.notDrawn
                     : g.currentKnown ? "equipped (the current weapon is " + hex32(g.current) + ")" : "equipped (GET_CURRENT_PED_WEAPON did not answer)");
    const char* state = un.empty() ? "verified" : "partial";  // decided before `un` is moved into the call
    return finishGrant(self, g, state, "", carried, has, std::move(un));
}

// Sends the give and pins its task. Program and token are found here, in the frame that calls the native.
// On failure `state` is the envelope state that fits: unsupported (can't be done here at all), unavailable (not right
// now) or failed (it was tried).
bool issue(Grant& g, const std::string& opId, std::string& why, const char*& state) {
    state = "unsupported";
    if (simAdapter()) { why = "the simulator does not model the inventory grant (the game's own routine, called by address)"; return false; }
    if (!weaponsAvailable(&why)) return false;
    state = "unavailable";
    int tlsSlot = -1;
    const uint64_t prog = findScriptProgram(&tlsSlot);
    if (!prog) { why = "no active script program on the game's TLS slots"; return false; }
    const uint32_t token = findTypeToken(prog, kTaskTypeHash);
    if (!token) { why = "the calling script program has no task type token (0xB160382E3F59FF92)"; return false; }
    state = "failed";
    const uint64_t c3 = uint64_t(uint32_t(g.count)) | (0xFFFFFFFFull << 32);
    const uint64_t args[10] = {g.ped.a, g.ped.b, 0ull, 0ull, uint64_t(g.w), c3, kGiveReasonDefault, uint64_t(g.fit), 0ull, uint64_t(token)};
    uint64_t out[16] = {};
    if (rawCall(kNatGiveItemAsync, args, 10, out) != 0) { why = "VI_GIVE_ITEM_TO_PED_ASYNC faulted"; return false; }
    ++g.issued;
    const uint64_t taskPtr = out[0];
    if (!taskPtr || !readable(taskPtr, 0x40)) { why = "VI_GIVE_ITEM_TO_PED_ASYNC returned no task"; return false; }
    uint64_t* holder = static_cast<uint64_t*>(HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, 4 * sizeof(uint64_t)));
    if (!holder) { why = "no memory for the task's pin"; return false; }
    Pin p;
    p.holder = holder;
    p.tlsSlot = tlsSlot;
    p.base = gameBaseAddr();
    p.ped = g.ped;
    p.label = opId + " ped.giveWeapon " + hex32(g.w) + " (" + fitName(g.fit) + ")";
    p.sinceMs = nowMs();
    if (!sehPin(p.base, holder, taskPtr)) {
        HeapFree(GetProcessHeap(), 0, holder);
        why = "pinning the give task faulted";
        return false;
    }
    p.handle = uint32_t(holder[0]);
    if (!p.handle) {
        // Kerosene goes on without a pin here and lets the inventory say whether it landed; so does this.
        HeapFree(GetProcessHeap(), 0, holder);
        g.taskUnobservable = true;
        g.warnings.push_back("the pin gave no handle, so the give task could not be watched; the inventory was read instead");
        return true;
    }
    g_pins.push_back(std::move(p));
    g.pin = std::prev(g_pins.end());
    g.hasPin = true;
    return true;
}

bool stepGrant(AsyncOp& self, Grant& g) {
    setMarkerContext("ped.giveWeapon", phName(g.ph), g.marker.c_str());
    ++g.frames;
    if (!entityExists(g.ped)) {
        return finishGrant(self, g, "failed", std::string("the ped disappeared during the grant (phase ") + phName(g.ph) + ")", false, false);
    }
    switch (g.ph) {
    case Ph::Queued: {
        std::string why;
        if (!pedFree(g, self.id, &why)) {
            if (nowMs() - g.startMs < g.queueMs) return false;
            return finishGrant(self, g, "refused", "another grant to this ped did not finish within " + std::to_string(int(g.queueMs)) +
                                                     " ms: " + why + ". Grants to one ped run one at a time; ask again when it is done.", false, false);
        }
        std::string conflict;
        if (!leaseAcquire(leaseKey(g.target), g.connId, g.connGen, "ped.giveWeapon " + self.id, conflict)) {
            if (nowMs() - g.startMs < g.queueMs) return false;
            return finishGrant(self, g, "refused", conflict, false, false);
        }
        g_claims[g.ped] = Claim{self.id, "queued", 0};
        g.claimed = true;
        if (nowMs() - g.startMs > 50) g.warnings.push_back("waited " + std::to_string(int(nowMs() - g.startMs)) + " ms for an earlier grant to this ped");
        g.kind = weaponKind(g.w, &g.group);
        // Only protagonist and mission inventories have carry limits (Kerosene's notes, RVA 0x4FD5EE0); seen in game
        // 2026-12-15: an ordinary ped carried three long guns, and a swap forced on it removed nothing.
        {
            bool player = false;
            uint64_t pa[2] = {g.ped.a, g.ped.b};
            g.limited = callBool(b1794606036::nat::kIsPedAPlayer, pa, 2, &player) && player;
        }
        g.seated = seatedInVehicle(g.ped);
        g.place = bodyPlace(g.w);
        if (isCarrying(g.ped, g.w)) {
            g.alreadyCarried = true;
            setPhase(g, Ph::Ammo);
            return false;
        }
        if (!g.watch.empty()) g.before = carriedSet(g);
        // Kerosene's order and timing are kept: Keep first, then SwapRemove once kHasFrames have passed with nothing
        // added. In game (2026-12-15, the player with two long guns) the Keep give finished (status 5) and added nothing;
        // a swap sent ~10 frames after it failed every time, one sent after the 30 frames landed (AdB FRA, AdB PD-90).
        setPhase(g, Ph::Issue);
        return false;
    }
    case Ph::Issue: {
        std::string why;
        const char* state = "failed";
        if (!issue(g, self.id, why, state)) {
            if (g.swapped) {
                state = "failed";
                why = "the first give did not put the weapon on the body, and the retry with fit swapRemove failed: " + why;
            }
            const bool carried = isCarrying(g.ped, g.w);
            return finishGrant(self, g, state, why, carried, carried || hasWeapon(g.ped, g.w));
        }
        setPhase(g, g.hasPin ? Ph::Task : Ph::Land);
        return false;
    }
    case Ph::Task: {
        const int st = pinStatus(*g.pin);
        if (st >= 0) g.lastStatus = st;
        if (st == 5) {
            pinRelease(g.pin);
            g.hasPin = false;
            setPhase(g, Ph::Land);
            return false;
        }
        if (st > 5) {
            // The game ended the task without success. It is finished, so it may be released (Kerosene does too).
            pinRelease(g.pin);
            g.hasPin = false;
            g.warnings.push_back("the game ended give #" + std::to_string(g.issued) + " (" + fitName(g.fit) + ") with status " + std::to_string(st) + ", not 5");
            setPhase(g, Ph::Land);
            return false;
        }
        if (g.frames < kTaskFrames) return false;
        // Still running: it stays pinned (releasing a running task corrupted the heap in ViceHook's tests), and no other
        // give goes out while it is.
        g.taskStillRunning = true;
        g.warnings.push_back("the give task was still running after " + std::to_string(kTaskFrames) + " frames; it stays pinned until the game finishes it");
        setPhase(g, Ph::Land);
        return false;
    }
    case Ph::Land: {
        const bool carried = isCarrying(g.ped, g.w);
        const bool has = carried || hasWeapon(g.ped, g.w);
        const int budget = g.fit == Fit::Store ? kHasFrames : kHasFrames + kCarriedFrames;
        const bool landed = carried || (g.fit == Fit::Store && has);
        // Once the game has finished the task (status 5), a weapon that fits is on the body within a frame or two (in game
        // 2026-12-15); one that is the ped's but not on the body after kNoRoomFrames had no room, so the swap goes now
        // instead of after Kerosene's 60-frame budget (which cost 1-3 s per full-slot grant).
        const bool taskDone = g.lastStatus == 5 && !g.taskStillRunning;
        // A completed task can precede the player's inventory commit. Even if ownership
        // arrived early, give the player the same 30 frames as the no-ownership path.
        const int roomFrames = g.limited ? kHasFrames : kNoRoomFrames;
        const bool noRoom = taskDone && has && !carried && g.frames >= roomFrames && g.fit == Fit::Keep && g.autoSwap;
        if (!landed && !noRoom && !(g.frames >= kHasFrames && !has) && g.frames < budget) return false;
        if (!landed && g.autoSwap && g.fit == Fit::Keep) {
            g.seated = seatedInVehicle(g.ped);
            if (g.seated) {
                return finishGrant(self, g, "failed",
                                   std::string("not given: the ped's places for this kind of weapon are full, and a swap is not tried while it is seated in a vehicle") +
                                       " (in game 2026-12-15 every swap tried while the player was seated added nothing); grant it again on foot",
                                   false, has);
            }
            if (g.taskStillRunning || (g.hasPin && pinStatus(*g.pin) < 5)) {
                g.warnings.push_back("not retried with fit swapRemove: the first give task is still running");
            } else {
                // No room on the body: the game replaces one of that kind and takes it off the body. Not settled in game
                // (2026-12-15): some swaps into full long-gun places add nothing with any fit (AdB M350; at times every
                // long gun); the answer then fails with the task status and fits tried.
                g.fit = Fit::SwapRemove;
                g.swapped = true;
                setPhase(g, Ph::Issue);
                return false;
            }
        }
        if (!has) {
            const std::string why = g.taskStillRunning ? "the give task was still running and the weapon had not arrived; not retried while it runs"
                                  : g.lastStatus > 5 ? "the game refused the give (task status " + std::to_string(g.lastStatus) + ")"
                                                     : "the game did not add the weapon to the ped's inventory";
            return finishGrant(self, g, g.taskStillRunning ? "timed_out" : "failed", why, carried, has);
        }
        if (g.watch.empty() && g.swapped) {
            // Nothing to watch the removal with: the last resort is a fixed wait, and the answer says so.
            g.invBy = "fixed-wait";
            g.warnings.push_back("the give swapped a weapon out and no weapon list was given to watch the removal with; held the ped " +
                                 std::to_string(int(kInvFallbackMs)) + " ms before going on");
            g.invWaitUntil = nowMs() + kInvFallbackMs;
            setPhase(g, Ph::InvWait);
            return false;
        }
        setPhase(g, g.watch.empty() ? Ph::Ammo : Ph::InvSettle);
        return false;
    }
    case Ph::InvSettle: {
        // Settled: the carried set has held still (longer after a swap), it holds the new weapon, and after a swap a
        // weapon carried before is gone (the game's removal has happened, not just been queued).
        ++g.invFrames;
        const std::vector<uint32_t> now = carriedSet(g);
        g.setStable = now == g.setLast ? g.setStable + 1 : 1;
        g.setLast = now;
        bool removalSeen = true;
        if (g.swapped && g.limited) {
            removalSeen = false;
            for (uint32_t h : g.before)
                if (h != g.w && !std::binary_search(now.begin(), now.end(), h)) removalSeen = true;
        }
        const bool holdsIt = std::binary_search(now.begin(), now.end(), g.w) || g.fit == Fit::Store;
        if (removalSeen && holdsIt && g.setStable >= (g.swapped ? kSwapStable : kSettleStable)) {
            diffInventory(g, now);
            g.invBy = g.swapped && g.limited ? "removal-seen+carried-set-stable" : "carried-set-stable";
            setPhase(g, Ph::Ammo);
            return false;
        }
        if (g.frames < kInvFrames) return false;
        diffInventory(g, now);
        g.invBy = "fixed-wait";
        g.warnings.push_back(std::string("the inventory showed no settled state in ") + std::to_string(kInvFrames) + " frames" +
                             (g.swapped && !removalSeen ? " (no watched weapon was removed by the swap)" : "") + "; held the ped a further " +
                             std::to_string(int(kInvFallbackMs)) + " ms");
        g.invWaitUntil = nowMs() + kInvFallbackMs;
        setPhase(g, Ph::InvWait);
        return false;
    }
    case Ph::InvWait: {
        if (nowMs() < g.invWaitUntil) return false;
        if (!g.watch.empty()) diffInventory(g, carriedSet(g));
        setPhase(g, Ph::Ammo);
        return false;
    }
    case Ph::Ammo: {
        g.ammo = ammoWrite(g.ped, g.w, g.fill);
        setPhase(g, Ph::AmmoRead);
        return false;
    }
    case Ph::AmmoRead: {
        ammoReadBack(g.ped, g.ammo);
        g.ammoDone = true;
        setPhase(g, Ph::Equip);
        return false;
    }
    case Ph::Equip: {
        // In water the game refuses every equip (seen in game 2026-12-15: a swimming ped kept unarmed through every
        // request), so none is sent and the answer says why.
        bool swimming = false;
        uint64_t sw[2] = {g.ped.a, g.ped.b};
        if (g.equip && hasNative(kNatIsPedSwimming) && callBool(kNatIsPedSwimming, sw, 2, &swimming) && swimming) {
            g.notDrawn = "the ped is swimming, and the game does not let a weapon be drawn in water; it is carried and can be drawn on land";
            g.equipBlocked = true;
        }
        g.seated = seatedInVehicle(g.ped);
        if (g.equip && !g.equipBlocked && g.seated && g.place == 1) {
            g.notDrawn = std::string("carried; not drawn because the ") + (g.limited ? "player" : "ped") +
                         " is seated in a vehicle, where a long gun can't be drawn; it can be drawn on foot";
            g.equipBlocked = true;
        }
        if (g.equip && !g.equipBlocked && isCarrying(g.ped, g.w)) {
            uint32_t cur = 0;
            if (!(currentWeapon(g.ped, &cur) && cur == g.w)) { equipNow(g.ped, g.w); ++g.equipSends; g.firstEquipMs = g.lastEquipMs = nowMs(); }
        }
        g.lastCurrent = 0;
        g.stable = 0;
        setPhase(g, Ph::Settle);
        return false;
    }
    case Ph::Settle: {
        // Settled: the current weapon has held for kSettleStable frames, is the one asked for when equipping, the weapon
        // object is in hand (guns and melee; a throwable has none to wait for) and the ped isn't reloading.
        ++g.settleFrames;
        uint32_t cur = 0;
        g.currentKnown = currentWeapon(g.ped, &cur);
        g.current = cur;
        bool objKnown = false;
        const bool obj = weaponObjectInHand(g.ped, &objKnown);
        const bool wantsThis = g.equip && !g.equipBlocked && isCarrying(g.ped, g.w);
        bool ok = g.currentKnown && !isReloading(g.ped);
        if (wantsThis) ok = ok && cur == g.w && (g.kind == "throwable" || !objKnown || obj);
        if (!g.watch.empty() && !g.alreadyCarried) {
            const std::vector<uint32_t> now = carriedSet(g);
            if (now != g.setLast) ok = false;
            g.setLast = now;
        }
        // A dropped equip request is sent again (see equipNow).
        if (wantsThis && g.currentKnown && cur != g.w && g.equipSends < kEquipSends && nowMs() - g.lastEquipMs >= kEquipResendMs) {
            equipNow(g.ped, g.w);
            if (!g.equipSends) g.firstEquipMs = nowMs();
            ++g.equipSends;
            g.lastEquipMs = nowMs();
        }
        g.handSteady = g.currentKnown && cur == g.lastCurrent ? g.handSteady + 1 : 0;
        g.stable = ok && cur == g.lastCurrent ? g.stable + 1 : (ok ? 1 : 0);
        g.lastCurrent = cur;
        if (g.stable >= kSettleStable) {
            g.settleBy = !g.currentKnown ? "none" : (wantsThis && objKnown && g.kind != "throwable") ? "current-weapon+weapon-object" : "current-weapon";
            return finishLanded(self, g);
        }
        if (g.currentKnown && g.handSteady >= kSettleStable && (!wantsThis || (g.equipSends >= kEquipSends && nowMs() - g.firstEquipMs >= kEquipGiveUpMs))) {
            // The hand reads steady, just not the weapon asked for: nothing is mid-animation, so there is nothing to
            // wait out. The answer says what is in hand.
            g.settleBy = "current-weapon-steady";
            if (wantsThis) {
                int64_t interior = 0;
                uint64_t ia[2] = {g.ped.a, g.ped.b};
                const bool inside = hasNative(kNatInteriorOfEntity) && callInt(kNatInteriorOfEntity, ia, 2, &interior) && interior != 0;
                g.notDrawn = "the game ignored " + std::to_string(g.equipSends) + " equip requests and kept " + hex32(cur) + " in hand" +
                             (g.seated ? std::string(" (the ped is seated in a vehicle)") : std::string()) +
                             (inside ? " (the ped is inside interior " + std::to_string(interior) + ", where the game may not allow drawing weapons)" : "") +
                             (g.limited ? "; the weapon is carried and can be drawn from the weapon wheel"
                                        : "; the weapon is carried; the game appears to choose an AI ped's weapon itself (in game 2026-12-15 it ignored SET_CURRENT_PED_WEAPON for ambient peds)");
            }
            return finishLanded(self, g);
        }
        if (g.frames < kSettleFrames) return false;
        g.settleBy = "fixed-wait";
        g.warnings.push_back("the equip showed no settled signals in " + std::to_string(kSettleFrames) + " frames; held the ped a further " +
                             std::to_string(int(kSettleFallbackMs)) + " ms (the equip animation's length) before answering");
        g.settleWaitUntil = nowMs() + kSettleFallbackMs;
        setPhase(g, Ph::SettleWait);
        return false;
    }
    case Ph::SettleWait: {
        if (nowMs() < g.settleWaitUntil) return false;
        uint32_t cur = 0;
        g.currentKnown = currentWeapon(g.ped, &cur);
        g.current = cur;
        return finishLanded(self, g);
    }
    }
    return false;
}

// ---- ped.ammo: a ped's ammo for a weapon, read from the game -------------------------------------------------------
Json opPedAmmo(const Json& req, int, uint64_t, std::string& err) {
    Ent ped{};
    if (req.has("ped")) {
        if (!parseReqEnt(req, "ped", ped, err)) return {};
    } else if (!callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &ped) || !ped.valid()) {
        err = "ped.ammo: player ped unavailable";
        return {};
    }
    const std::string target = ledgerIdOf(ped);
    if (!entityExists(ped)) return envelope("failed", "engine.weapons", target, {}, {}, {}, "ped does not exist");
    const Json* wv = req.get("weapon");
    if (!wv) { err = "ped.ammo: \"weapon\" (hash or name) required"; return {}; }
    const uint32_t w = parseWeaponHash(*wv);
    if (!w) { err = "ped.ammo: invalid weapon hash"; return {}; }
    if (!hasNative(kNatGetAmmoType) || !hasNative(kNatGetAmmoByType))
        return envelope("unsupported", "engine.weapons", target, {}, {}, {}, "the ammo natives are not in this build");
    AmmoRec r = ammoWrite(ped, w, false);
    uint32_t cur = 0;
    const bool curKnown = currentWeapon(ped, &cur);
    uint32_t group = 0;
    Json v = Json::object()
                 .set("weapon", hex32(w))
                 .set("kind", weaponKind(w, &group))
                 .set("carried", isCarrying(ped, w))
                 .set("has", hasWeapon(ped, w))
                 .set("current", curKnown ? Json(hex32(cur)) : Json("unknown"))
                 .set("equipped", curKnown && cur == w);
    if (r.type) v.set("type", hex32(r.type));
    if (r.before >= 0) v.set("count", r.before);
    if (r.max > 0) v.set("max", r.max);
    else if (r.type) v.set("max", "unknown");
    if (!r.applicable) v.set("note", r.skipped);
    if (r.type && r.before < 0) return envelope("failed", "engine.weapons", target, std::move(v), {}, {}, "GET_PED_AMMO_BY_TYPE did not answer");
    return envelope("verified", "engine.weapons", target, std::move(v), Json::object().set("method", "GET_PED_AMMO_BY_TYPE"));
}

bool inventoryAvailable(std::string* why) {
    if (hasNative(kNatGetAmmoType) || simAdapter()) return true;
    if (why) *why = "the ammo natives are not in this build";
    return false;
}

static const OpModule kInventory{"engine.inventory", inventoryAvailable, {
    {"ped.ammo", opPedAmmo, "ped?: handle (default player); weapon: hash|\"0x...\"|name",
     "reads GET_PED_AMMO_TYPE_FROM_WEAPON, GET_PED_AMMO_BY_TYPE, GET_MAX_AMMO, IS_PED_CARRYING_WEAPON, GET_CURRENT_PED_WEAPON in one frame", false},
}, OpHooks{pinKeeperTick, nullptr, nullptr}};

}  // namespace

bool weaponsAvailable(std::string* why) {
    if (simAdapter()) return true;
    if (!checkBuild1794606036(why)) return false;
    if (!hasNative(kNatGiveItemAsync)) {
        if (why) *why = "VI_GIVE_ITEM_TO_PED_ASYNC native absent";
        return false;
    }
    if (!checkSig(kPinRva, kSigPin, sizeof(kSigPin)) || !checkSig(kUnpinRva, kSigUnpin, sizeof(kSigUnpin))) {
        if (why) *why = "GC pin/unpin signature mismatch";
        return false;
    }
    return true;
}

Json opPedGiveWeapon(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent ped{};
    if (req.has("ped")) {
        if (!parseReqEnt(req, "ped", ped, err)) return {};
    } else {
        if (!callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &ped) || !ped.valid()) {
            err = "ped.giveWeapon: player ped unavailable";
            return {};
        }
    }
    if (!entityExists(ped)) {
        return envelope("failed", "engine.weapons", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    }
    const Json* wv = req.get("weapon");
    if (!wv) wv = req.get("item");
    if (!wv) { err = "ped.giveWeapon: \"weapon\" (hash or name) required"; return {}; }
    const uint32_t wHash = parseWeaponHash(*wv);
    if (!wHash) { err = "ped.giveWeapon: invalid weapon hash"; return {}; }
    if (!simAdapter() && hasNative(kNatIsWeaponValid)) {
        bool valid = false;
        uint64_t a[1] = {uint64_t(wHash)};
        if (callBool(kNatIsWeaponValid, a, 1, &valid) && !valid)
            return envelope("refused", "engine.weapons", ledgerIdOf(ped), Json::object().set("weapon", hex32(wHash)), {}, {},
                            "IS_WEAPON_VALID says " + hex32(wHash) + " is not a weapon of this build");
    }

    auto g = std::make_shared<Grant>();
    g->ped = ped;
    g->target = ledgerIdOf(ped);
    g->w = wHash;
    g->marker = g->target + " " + hex32(wHash);
    g->count = int(std::max(1.0, std::min(999.0, req.num("count", 1.0))));
    g->equip = req.boolean("equip", true);
    g->fill = req.boolean("fillAmmo", true);
    g->connId = connId;
    g->connGen = connGen;
    g->queueMs = std::max(0.0, std::min(60000.0, req.num("queueMs", kQueueDefaultMs)));
    g->startMs = g->phaseMs = g->phaseSince = nowMs();
    if (const Json* wl = req.get("watch"); wl && wl->isArr()) {
        for (const Json& h : wl->a) {
            if (g->watch.size() >= kMaxWatch) break;
            if (const uint32_t x = parseWeaponHash(h)) g->watch.push_back(x);
        }
    }
    const std::string fitStr = lowerStr(req.str("fit", "auto"));
    if (fitStr == "keep") { g->fit = Fit::Keep; g->autoSwap = false; }
    else if (fitStr == "swap") { g->fit = Fit::Swap; g->autoSwap = false; }
    else if (fitStr == "swapremove") { g->fit = Fit::SwapRemove; g->autoSwap = false; }
    else if (fitStr == "store") { g->fit = Fit::Store; g->autoSwap = false; }
    else if (fitStr == "auto") { g->fit = Fit::Keep; g->autoSwap = true; }
    else { err = "ped.giveWeapon: fit is auto, keep, swap, swapRemove or store"; return {}; }

    AsyncOp aop;
    aop.op = "ped.giveWeapon";
    aop.provider = "engine.weapons";
    aop.target = g->target;
    aop.connId = connId;
    aop.connGen = connGen;
    aop.cleanup = [g](AsyncOp& self) {
        const bool midEquip = g->ph == Ph::Equip || g->ph == Ph::Settle || g->ph == Ph::SettleWait || g->ph == Ph::InvSettle ||
                              g->ph == Ph::InvWait || g->ph == Ph::Ammo || g->ph == Ph::AmmoRead;
        releaseGrant(*g, self.id, midEquip);
    };
    aop.step = [g](AsyncOp& self, double) -> bool { return stepGrant(self, *g); };

    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.weapons", g->target, Json::object().set("operationId", opId).set("weapon", hex32(wHash)));
    }
    return Json::object().set("_asyncOpId", opId);
}

}  // namespace ks
