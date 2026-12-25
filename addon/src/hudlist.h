// What Auteur writes on the screen, shared between the addon (which writes: engine/hudlist.cpp) and the capture helper
// (which reads: capture/hudtext.cpp). Both sides are built from this file; a change to it raises kHudVersion.
//
// ViceHook draws game.hud text into a window of its own that lies over the game, and hides that window while another
// program covers the game. A picture of a covered window then had no text in it. The helper draws the same list into
// the picture itself in that case, and says so.
#pragma once
#include <cstdint>

constexpr uint32_t kHudMagic = 0x44554841;  // "AHUD"
constexpr uint32_t kHudVersion = 1;
constexpr int kHudItems = 48;
constexpr int kHudText = 304;  // opDraw cuts a text at 300 bytes

struct HudItem {
    float x, y, w, h;   // fractions of the game's picture; for a text h is its size
    uint32_t rgba;      // 0xRRGGBBAA, as drawText and drawRect take it
    int32_t align;      // 0 from x on, 1 around x, 2 up to x
    int32_t isText;
    char text[kHudText];  // UTF-8
};
struct HudHeader {
    uint32_t magic, version, pid;
    volatile uint32_t seq;      // odd while the addon writes
    volatile int64_t at;        // when this list was drawn (QueryPerformanceCounter as 100 ns units)
    volatile int32_t inView;    // ViceHook shows its own window: the helper finds the text there
    volatile int32_t count;
    volatile int32_t leftOut;   // texts and bars of this frame that did not fit in the list
    HudItem item[kHudItems];
};
// Name: L"Local\\AuteurHud-<pid>".
