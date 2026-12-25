// What game.hud drew, for the capture helper (hudlist.cpp).
#pragma once
#include <cstdint>

namespace ks {
void hudDrawn(bool isText, const char* text, float x, float y, float w, float h, uint32_t rgba, int align);
void hudFrameBegins();  // once a frame, before anything draws: what the last frame drew is handed on
}  // namespace ks
