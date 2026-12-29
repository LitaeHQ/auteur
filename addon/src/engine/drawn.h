// Auteur - How much room is left in the game's store for the lists of what it draws.
#pragma once

#include <algorithm>

namespace ks {

// The game keeps those lists in one store of 25,000 places and ends itself when a list finds no room in it. Around the
// player some 1,000 to 12,000 are in use.
constexpr int kDrawnRoomLow = 2500;

// The free places now; -1 when that is not known: another build, or the game was changing the store while it was read.
int drawnRoom();

// The same with the longest run of free places next to each other (a list needs its places in one run) and how many runs
// there are. room is -1 when nothing could be read; the simulator knows only room, and says it is one run.
struct DrawnState { int room = -1, largest = -1, ranges = 0; };
DrawnState drawnState();

// The level over time, a reading a frame. The game moves the free ranges about while others read them, and one caught
// half-way looks nearly full: only the best of the last five readings counts.
struct DrawnWatch {
    static constexpr int kOf = 5;
    int last[kOf] = {}, seen = 0;
    int start = -1, now = -1, low = -1;  // -1: not five readings yet
    void add(int room) {
        if (room < 0) return;
        last[seen++ % kOf] = room;
        if (seen < kOf) return;
        now = *std::max_element(last, last + kOf);
        if (start < 0) start = now;
        low = low < 0 ? now : std::min(low, now);
    }
};

}  // namespace ks
