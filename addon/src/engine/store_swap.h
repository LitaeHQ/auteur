// Auteur - a picture of one's own handed over where the game reads a piece of a texture store, under Tequila's native engine.
#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace ks {
bool storeSwapReady(std::string* why);  // puts the hook in at the first call
// The piece at this place of a store file, so many bytes there, is read as these bytes from now on. 0: too large.
int storeSwapAdd(uint64_t offset, uint32_t stored, std::vector<char> bytes);
void storeSwapRemove(int id);
int storeSwapReads(int id);
}  // namespace ks
