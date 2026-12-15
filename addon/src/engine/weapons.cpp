// Auteur - Standalone Direct Weapon & Inventory Item Giving via VI_GIVE_ITEM_TO_PED_ASYNC.
// Adapts the upstream build-1794606036 inventory transaction sequence (MIT) into an async
// Protocol 4 engine operation that works for the player or any ped.
#include "engine/weapons.h"
#include "engine/builds/b1794606036.h"

#include <intrin.h>
#include <algorithm>
#include <cstring>
#include <memory>

namespace ks {
namespace {

constexpr uint64_t kPinRva = 0x0381A110ull;
constexpr uint64_t kUnpinRva = 0x0205D410ull;
constexpr uint64_t kTaskTypeHash = 0xB160382E3F59FF92ull;

constexpr uint8_t kSigPin[16] = {
    0x41, 0x57, 0x41, 0x56, 0x41, 0x54, 0x56, 0x57,
    0x53, 0x48, 0x83, 0xEC, 0x38, 0x48, 0x89, 0xD7
};
constexpr uint8_t kSigUnpin[16] = {
    0x41, 0x57, 0x41, 0x56, 0x41, 0x54, 0x56, 0x57,
    0x53, 0x48, 0x83, 0xEC, 0x28, 0x83, 0x39, 0x00
};

// Native IDs (verified in natives.json for GTA VI build 1794606036)
constexpr uint64_t kNatGiveItemAsync     = 0xF6B90B9A3B4F8493ull;  // VI_GIVE_ITEM_TO_PED_ASYNC
constexpr uint64_t kNatIsCarryingWeapon  = 0x2BD74AAD0D65E791ull;  // IS_PED_CARRYING_WEAPON
constexpr uint64_t kNatHasPedGotWeapon   = 0x770BD74372134FD0ull;  // HAS_PED_GOT_WEAPON
constexpr uint64_t kNatSetCurrentWeapon  = 0xAB6883F352096D4Dull;  // SET_CURRENT_PED_WEAPON
constexpr uint64_t kNatGetAmmoType       = 0xCD94608B80152C74ull;  // GET_PED_AMMO_TYPE_FROM_WEAPON
constexpr uint64_t kNatGetMaxAmmo        = 0x85DF36CC23E9EDD3ull;  // GET_MAX_AMMO
constexpr uint64_t kNatSetAmmoByType     = 0xEE189281A02E1E0Full;  // SET_PED_AMMO_BY_TYPE

constexpr uint64_t kGiveReasonDefault = 0xE4DF46D5ull << 32;  // joaat("default")
enum class Fit : uint64_t {
    Keep       = 0ull,
    Swap       = 1ull | (1ull << 32),
    SwapRemove = 1ull | (2ull << 32),
    Store      = 2ull,
};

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

uint32_t findTypeToken(uint64_t prog, uint64_t typeHash) {
    static uint64_t cProg = 0, cHash = 0;
    static uint32_t cTok = 0;
    if (prog == cProg && typeHash == cHash && cTok) return cTok;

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
        for (uint32_t cur = firstTok; cur < endTok; ++cur) {
            uint64_t idHash = 0;
            if (!readMem(recs + uint64_t(cur - firstTok) * 136 + 0x10, &idHash, 8)) break;
            if (idHash == typeHash) {
                cProg = prog;
                cHash = typeHash;
                cTok = cur;
                return cur;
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

bool sehPin(uint64_t base, uint64_t holder[4], uint64_t taskPtr) {
    __try {
        reinterpret_cast<void (*)(void*, void*)>(base + kPinRva)(holder, reinterpret_cast<void*>(taskPtr));
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return false;
    }
}

void sehUnpin(uint64_t base, uint64_t holder[4]) {
    __try {
        reinterpret_cast<void (*)(void*, void*)>(base + kUnpinRva)(holder, nullptr);
    } __except (EXCEPTION_EXECUTE_HANDLER) {}
}

bool isCarrying(Ent ped, uint32_t w) {
    bool v = false;
    uint64_t a[3] = {ped.a, ped.b, uint64_t(w)};
    if (hasNative(kNatIsCarryingWeapon) && callBool(kNatIsCarryingWeapon, a, 3, &v) && v) return true;
    return false;
}

bool hasWeapon(Ent ped, uint32_t w) {
    if (isCarrying(ped, w)) return true;
    bool v = false;
    uint64_t a[5] = {ped.a, ped.b, uint64_t(w), 0, 0};
    if (hasNative(kNatHasPedGotWeapon) && callBool(kNatHasPedGotWeapon, a, 5, &v) && v) return true;
    return false;
}

void fillWeaponAmmo(Ent ped, uint32_t w) {
    if (!hasNative(kNatGetAmmoType) || !hasNative(kNatSetAmmoByType)) return;
    int64_t ammoType = 0;
    uint64_t a3[3] = {ped.a, ped.b, uint64_t(w)};
    if (!callInt(kNatGetAmmoType, a3, 3, &ammoType) || !ammoType) return;
    int32_t mx = 0;
    if (hasNative(kNatGetMaxAmmo)) {
        alignas(16) uint64_t mxBuf[2] = {};
        uint64_t ma[4] = {ped.a, ped.b, reinterpret_cast<uint64_t>(mxBuf), uint64_t(w)};
        uint64_t r[16] = {};
        if (rawCall(kNatGetMaxAmmo, ma, 4, r) == 0) mx = static_cast<int32_t>(mxBuf[0] & 0xFFFFFFFFull);
    }
    if (mx <= 0) mx = 9999;
    uint64_t sa[5] = {ped.a, ped.b, uint64_t(uint32_t(ammoType)), uint64_t(uint32_t(mx)), 0};
    callVoid(kNatSetAmmoByType, sa, 5);
}

void equipWeaponNow(Ent ped, uint32_t w) {
    if (!hasNative(kNatSetCurrentWeapon)) return;
    uint64_t ea[8] = {ped.a, ped.b, uint64_t(w), 1, 0, 0, 0, 0};
    callVoid(kNatSetCurrentWeapon, ea, 8);
}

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

    const int count = int(std::max(1.0, std::min(999.0, req.num("count", 1.0))));
    const bool equip = req.boolean("equip", true);
    const bool doAmmo = req.boolean("fillAmmo", true);
    const std::string fitStr = lowerStr(req.str("fit", "auto"));

    // Simulator path: verify immediately (or delegate gracefully)
    if (simAdapter()) {
        return envelope("unsupported", "engine.weapons", ledgerIdOf(ped),
                        Json::object().set("weapon", hex32(wHash)).set("simulated", true), {}, {},
                        "the simulator does not model the inventory");
    }

    std::string why;
    if (!weaponsAvailable(&why)) {
        return envelope("unsupported", "engine.weapons", ledgerIdOf(ped),
                        Json::object().set("weapon", hex32(wHash)), {}, {}, why);
    }

    // Already carried? Just top up ammo and equip immediately!
    if (isCarrying(ped, wHash)) {
        if (doAmmo) fillWeaponAmmo(ped, wHash);
        if (equip) equipWeaponNow(ped, wHash);
        return envelope("verified", "engine.weapons", ledgerIdOf(ped),
                        Json::object().set("weapon", hex32(wHash)).set("carried", true).set("alreadyCarried", true).set("equipped", equip),
                        Json::object().set("method", "IS_PED_CARRYING_WEAPON"));
    }

    int tlsSlot = -1;
    const uint64_t prog = findScriptProgram(&tlsSlot);
    if (!prog) {
        return envelope("unavailable", "engine.weapons", ledgerIdOf(ped), {}, {}, {},
                        "no active script program on TLS slots");
    }
    const uint32_t token = findTypeToken(prog, kTaskTypeHash);
    if (!token) {
        return envelope("unavailable", "engine.weapons", ledgerIdOf(ped), {}, {}, {},
                        "calling script program has no task type token (0xB160382E3F59FF92)");
    }

    struct GiveState {
        Ent ped;
        uint32_t wHash = 0;
        int count = 1;
        bool equip = true;
        bool doAmmo = true;
        bool autoFallbackSwap = true;
        Fit curFit = Fit::Keep;
        int tlsSlot = -1;
        uint32_t token = 0;
        uint64_t base = 0;
        int phase = 0;  // 0=kickoff, 1=wait task, 2=wait carried
        uint64_t holder[4] = {};
        uint32_t pinHandle = 0;
        int frames = 0;
        double startMs = 0;
    };

    auto st = std::make_shared<GiveState>();
    st->ped = ped;
    st->wHash = wHash;
    st->count = count;
    st->equip = equip;
    st->doAmmo = doAmmo;
    st->tlsSlot = tlsSlot;
    st->token = token;
    st->base = gameBaseAddr();
    st->startMs = nowMs();

    if (fitStr == "keep") { st->curFit = Fit::Keep; st->autoFallbackSwap = false; }
    else if (fitStr == "swap") { st->curFit = Fit::Swap; st->autoFallbackSwap = false; }
    else if (fitStr == "swapremove") { st->curFit = Fit::SwapRemove; st->autoFallbackSwap = false; }
    else if (fitStr == "store") { st->curFit = Fit::Store; st->autoFallbackSwap = false; }
    else { st->curFit = Fit::Keep; st->autoFallbackSwap = true; }

    auto kickGive = [](GiveState& s, std::string& kErr) -> bool {
        const uint64_t c3 = uint64_t(uint32_t(s.count)) | (0xFFFFFFFFull << 32);
        const uint64_t args[10] = {
            s.ped.a, s.ped.b,
            0ull, 0ull, uint64_t(s.wHash), c3, kGiveReasonDefault, uint64_t(s.curFit),
            0ull, uint64_t(s.token)
        };
        uint64_t out[16] = {};
        const unsigned fault = rawCall(kNatGiveItemAsync, args, 10, out);
        if (fault != 0) { kErr = "VI_GIVE_ITEM_TO_PED_ASYNC faulted"; return false; }
        const uint64_t taskPtr = out[0];
        if (!taskPtr || !readable(taskPtr, 0x40)) { kErr = "VI_GIVE_ITEM_TO_PED_ASYNC returned no task"; return false; }
        std::memset(s.holder, 0, sizeof(s.holder));
        if (!sehPin(s.base, s.holder, taskPtr)) { kErr = "gc_pin failed on weapon task"; return false; }
        s.pinHandle = static_cast<uint32_t>(s.holder[0]);
        s.frames = 0;
        return true;
    };

    AsyncOp aop;
    aop.op = "ped.giveWeapon";
    aop.provider = "engine.weapons";
    aop.target = ledgerIdOf(ped);
    aop.connId = connId;
    aop.connGen = connGen;
    aop.cleanup = [st](AsyncOp&) {
        // NEVER unpin an unfinished task (corrupts GC heap per upstream notes).
        // Only unpin if status >= 5.
        if (st->pinHandle) {
            uint64_t at = resolveStrongHandle(st->tlsSlot, st->pinHandle);
            uint64_t q2 = 0;
            if (at && readMem(at + 16, &q2, 8) && ((q2 >> 16) & 0xFF) >= 5) {
                sehUnpin(st->base, st->holder);
                st->pinHandle = 0;
            }
        }
    };
    aop.step = [st, kickGive](AsyncOp& self, double) -> bool {
        if (!entityExists(st->ped)) {
            self.state = "failed";
            self.result = envelope("failed", "engine.weapons", self.target, {}, {}, {}, "ped disappeared during weapon give");
            return true;
        }
        if (st->phase == 0) {
            std::string kErr;
            if (!kickGive(*st, kErr)) {
                self.state = "failed";
                self.result = envelope("failed", "engine.weapons", self.target,
                                       Json::object().set("weapon", hex32(st->wHash)), {}, {}, kErr);
                return true;
            }
            st->phase = 1;
            return false;
        }
        if (st->phase == 1) {
            ++st->frames;
            uint32_t status = 0;
            if (st->pinHandle) {
                const uint64_t at = resolveStrongHandle(st->tlsSlot, st->pinHandle);
                uint64_t q2 = 0;
                if (at && readMem(at + 16, &q2, 8)) status = uint32_t((q2 >> 16) & 0xFF);
            } else {
                status = 5;
            }
            if (status >= 5) {
                if (st->pinHandle) {
                    sehUnpin(st->base, st->holder);
                    st->pinHandle = 0;
                }
                st->phase = 2;
                st->frames = 0;
                return false;
            }
            if (st->frames >= 90) {
                // Leave unfinished task pinned for heap safety and check inventory anyway.
                st->phase = 2;
                st->frames = 0;
            }
            return false;
        }
        // Phase 2: wait up to 30 frames for weapon to appear as carried/owned
        ++st->frames;
        const bool carr = isCarrying(st->ped, st->wHash);
        const bool got = carr || hasWeapon(st->ped, st->wHash);
        if (carr || (st->curFit == Fit::Store && got) || st->frames >= 30) {
            // If Keep didn't land on body (inventory slots full: 2 long guns / 2 handguns / 1 melee), retry with SwapRemove!
            if (!carr && st->autoFallbackSwap && st->curFit == Fit::Keep) {
                st->curFit = Fit::SwapRemove;
                st->autoFallbackSwap = false;
                st->phase = 0;
                return false;
            }
            if (got) {
                if (st->doAmmo) fillWeaponAmmo(st->ped, st->wHash);
                if (st->equip && carr) equipWeaponNow(st->ped, st->wHash);
            }
            const bool ok = got;
            self.state = ok ? "verified" : "failed";
            self.result = envelope(ok ? "verified" : "failed", "engine.weapons", self.target,
                                   Json::object()
                                       .set("weapon", hex32(st->wHash))
                                       .set("carried", carr)
                                       .set("has", got)
                                       .set("equipped", st->equip && carr)
                                       .set("swapped", st->curFit == Fit::SwapRemove)
                                       .set("elapsedMs", std::floor(nowMs() - st->startMs)),
                                   Json::object().set("method", "VI_GIVE_ITEM_TO_PED_ASYNC"),
                                   {}, ok ? "" : "game did not add weapon to ped inventory");
            return true;
        }
        return false;
    };

    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.weapons", ledgerIdOf(ped), Json::object().set("operationId", opId));
    }
    return Json::object().set("_asyncOpId", opId);
}

}  // namespace ks
