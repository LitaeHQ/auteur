// Auteur - HDR frames of the game's (hdrframes.cpp).
#pragma once
#include <windows.h>
#include <cstdint>

namespace ks {
uint32_t hdrFramesSpace(void* swapChain);  // the colour space set on it, a DXGI_COLOR_SPACE_TYPE plus 1; 0: not seen
}  // namespace ks
