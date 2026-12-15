#pragma once
// Auteur - Weapon grants and ammo, read back from the game.
#include "runtime/runtime.h"

namespace ks {

bool weaponsAvailable(std::string* why = nullptr);

// { ped?: handle (default player), weapon: hash|"0x..."|name, count?: 1, equip?: true, fillAmmo?: true,
//   fit?: "auto"|"keep"|"swap"|"swapRemove"|"store", queueMs?: 10000, watch?: [weapon hashes], async?: false }
// watch: the weapons to read the carried set over (the language passes the game's weapon list). With it, a grant
// waits until the inventory has settled (after a swap: until the replaced weapon is gone) before ammo, equip and the
// answer; without it, a swap is followed by a fixed wait that the answer names.
// One grant per ped at a time: a second grant to the same ped waits behind the first (up to queueMs) and is refused
// with the reason after that. The answer reads back what it promises: carried, ammo (type, before, after, max) and
// the current weapon, after the equip has settled.
Json opPedGiveWeapon(const Json& req, int connId, uint64_t connGen, std::string& err);

}  // namespace ks
