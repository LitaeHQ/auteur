// The game's sound, shared between the addon (which writes: engine/soundtap.cpp) and the capture helper (which reads:
// capture/soundtap.cpp). Both sides are built from this file; a change to it raises kSoundTapVersion.
//
// Each stream the process hands to Windows has a ring of its own: stereo, 32-bit float, before Windows' volume mixer.
#pragma once
#include <cstdint>

constexpr uint32_t kSoundTapMagic = 0x444E5341;  // "ASND"
constexpr uint32_t kSoundTapVersion = 3;
constexpr int kSoundStreams = 4, kSoundRing = 1 << 17;  // frames in a ring: 2.7 s at 48 kHz

// Why a block of sound (about 10 ms of one stream) is not in the rings: more streams at once than there are rings, samples
// of a layout that is not the device's, a block longer than any the tap takes, an object whose pass was never finished or
// that found no place.
enum SoundTapLost { kLostStream, kLostLayout, kLostLong, kLostObject, kLostKinds };

struct SoundTapStream {
    volatile int64_t written;        // frames written since the stream appeared; frame n is at n % kSoundRing
    volatile int64_t seq;            // odd while atFrame and at are being changed
    int64_t atFrame, at;             // frame `atFrame` was handed over at `at` (QueryPerformanceCounter, 100 ns units)
    volatile uint64_t owner;         // tells two streams of one kind apart; 0: a free place. Read it before `written`
    uint32_t rate, kind;             // kind 1: a mixed stream (XAudio2), 2: spatial sound (the game's own)
    uint32_t blocks, reserved;       // blocks taken
    float peak;
    float data[size_t(kSoundRing) * 2];
};
struct SoundTapHeader {
    uint32_t magic, version, pid, streams;
    volatile int64_t wantedUntil;    // sound is copied until then (same clock); a reader moves it on
    volatile int64_t lost[kLostKinds];  // blocks left out since the addon was loaded, by reason
    volatile int64_t late;           // passes of 10 ms the game came too late for, at an output of its own: never mixed
    SoundTapStream stream[kSoundStreams];
};
// Name: L"Local\\AuteurSound-<pid>".
