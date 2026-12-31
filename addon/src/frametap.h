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
// Filming frame by frame (engine/film.cpp and capture/film.inl): the addon says which film frame stands in the game from
// which game frame to which, the helper which ones it has the picture of. Each field has one writer, so nobody waits for a lock.
// Every game frame is presented once, so the number of a present and the game's frame count keep their distance. How far
// apart they are is measured before a take: the camera cuts, and the helper sees in which present each cut shows.
// With frame generation on there are more presents than game frames (`per`), and not evenly many. Then flipAt, since and until
// are no game frames but how many presents there had been in them.
constexpr int kFilmSlots = 8;
constexpr int64_t kFilmStands = int64_t(1) << 60;
struct FilmSlot {
    volatile int64_t seq;     // written last; 0 while the rest is being written. In slot seq % kFilmSlots
    volatile int32_t frame;   // the film frame
    volatile int32_t settle;  // game frames to let pass before the picture; -1: until it stands still
    volatile int64_t since;   // the game frame in which all of it was read back
    volatile int64_t until;   // the game frame in which the next one was set; kFilmStands until then
    volatile uint32_t flags;  // bit 0: all of it was read back from the game
    volatile float offM, offDeg;  // the farthest that anything read back was from what was asked
    volatile int32_t ticks;   // game frames from the first order to the read-back
    volatile int64_t doneSeq; // the helper's: the seq that `result` is about
    volatile int32_t result;  // the helper's: 1 the picture is taken, 2 none came in time
};
enum FilmPhase { kFilmNone, kFilmMeasures, kFilmFilms, kFilmOver };
struct FilmDesk {
    volatile int64_t take;    // the number of the take; 0: none
    volatile int32_t phase;   // FilmPhase
    volatile int32_t round;   // up by one each time it is measured
    volatile int64_t first;   // the first seq after that
    volatile int32_t flip;    // measuring: the number of the cut the camera made
    volatile int64_t flipAt;  // measuring: the game frame in which it was asked for
    volatile int64_t reader;  // from here on the helper's: the take it follows
    volatile int32_t measured;  // the round it has the numbers of
    volatile int32_t settle;  // what it found is enough from one frame to the next; -1: not known yet
    volatile int32_t slack;   // game frames a state has to stand longer, because not every picture is equally late
    volatile int32_t busy;    // it cannot keep up with packing: leave the frame standing
    FilmSlot slot[kFilmSlots];
    volatile int32_t per;     // presents to a game frame, rounded up; 0 (an older addon) and 1: as many as frames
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
    volatile int64_t present[kTapSlots];  // which present the frame in each slot was, counted from the first
    FilmDesk film;
};
// Asks for frames until then (never less long than was asked for before).
inline void tapWant(TapHeader& h, int64_t until) {
    const int64_t now = h.wantedUntil;
    if (until > now) h.wantedUntil = until;
}
// Names: L"Local\\AuteurTap-<pid>" for this block, with "-event" for the event set at each new frame and
// "-<generation>-<slot>" for a texture.
