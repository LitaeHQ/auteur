// The text of game.hud, drawn into a picture of a game whose overlay window ViceHook hides (hudtext.cpp).
#pragma once
#include "common.h"

struct HudText {
    bool drawn = false;
    int texts = 0, bars = 0, leftOut = 0;
    int64_t ageMs = 0;
    std::string why;  // when it should have been drawn and could not
};
// left, top, width and height: where the game window's client area lies in the picture; clientW, clientH: its size.
HudText drawHudText(Image& pic, DWORD pid, float left, float top, float width, float height, int clientW, int clientH);
