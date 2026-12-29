// Auteur - Textures made from pixels of one's own (materials.cpp), for who puts them somewhere else than in a material's slot.
#pragma once
#include "json.h"

#include <cstdint>
#include <string>

namespace ks {

// The part of a texture that a shader takes, from { file, width, height, levels, format }; 0 with why (the game made none)
// or err (the request is wrong). The same pixels again are the same texture, and it stays as long as the game runs.
uint64_t madePicture(const Json& spec, std::string& why, std::string& err);

// The number the graphics card knows a texture by, and the other way the name it has in the game's stores. holder is what
// the game keeps a texture in: its picture is at +0x28, its name behind +0x30. 0 when it cannot be read.
uint32_t textureNumber(uint64_t texture);
uint64_t holderTexture(uint64_t holder);
uint64_t holderName(uint64_t holder);

}  // namespace ks
