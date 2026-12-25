// The game's frames, shared between the addon (which writes: engine/frametap.cpp) and the capture helper (which
// reads: capture/tap.cpp). Both sides are built from this file; a change to it raises kTapVersion.
//
// The pixels stay on the graphics card: the addon copies the game's picture into one of a few textures the helper's
// own device has open too. This block of shared memory says which one is the newest and when it was presented.
#pragma once
#include <cstdint>

constexpr uint32_t kTapMagic = 0x50415441;  // "ATAP"
constexpr uint32_t kTapVersion = 1;
constexpr int kTapSlots = 4;

struct TapSlot {
    volatile int64_t frame;  // the number of the frame in it; -1 while the addon writes into it
    int64_t at;              // when it was presented (QueryPerformanceCounter as 100 ns units)
};
struct TapHeader {
    uint32_t magic, version, pid, slots;
    volatile uint32_t generation;         // up by one when the textures are made again (another size or format)
    uint32_t width, height, format;       // of the textures: the game's back buffer's (a DXGI_FORMAT)
    uint32_t adapterLow;                  // the graphics card they are on (its LUID)
    int32_t adapterHigh;
    volatile int64_t wantedUntil;         // frames are copied until then (same clock); a reader moves it on
    volatile int64_t latest;              // the newest finished frame's number, 0 for none; it is in slot latest % slots
    volatile int64_t missed;              // frames that were not copied because the card was still at an older one
    TapSlot slot[kTapSlots];
    char error[160];                      // why no frames come, when they don't
    // Added at the end: an older addon leaves it 0 and an older reader does not look, so the version stays.
    volatile uint32_t space;              // the frames' colour space, a DXGI_COLOR_SPACE_TYPE plus 1; 0: not seen being set
};
// Asks for frames until then (never less long than was asked for before).
inline void tapWant(TapHeader& h, int64_t until) {
    const int64_t now = h.wantedUntil;
    if (until > now) h.wantedUntil = until;
}
// Names: L"Local\\AuteurTap-<pid>" for this block, with "-event" for the event set at each new frame and
// "-<generation>-<slot>" for a texture.
