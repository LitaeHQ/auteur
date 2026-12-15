#pragma once
// Auteur - Direct Weapon & Inventory Item Giving.
#include "runtime/runtime.h"

namespace ks {

bool weaponsAvailable(std::string* why = nullptr);

// { ped?: handle (default player), weapon: hash|"0x..."|name, count?: 1, equip?: true, fillAmmo?: true, fit?: "auto"|"keep"|"swap"|"swapRemove"|"store", async?: false }
Json opPedGiveWeapon(const Json& req, int connId, uint64_t connGen, std::string& err);

}  // namespace ks
