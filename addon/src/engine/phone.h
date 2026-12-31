// Auteur - What is on the player's phone and not the game's own must not get into a save. While it is there the saves wait,
// without an end of their own: only putting the phone back ends it (phone.cpp). hostsdk.cpp, which says every hold to ViceHook,
// asks here, because ViceHook knows one holder and the last word counts.
#pragma once
#include <cstdint>
#include <string>

namespace ks {

// Longer than any session: ViceHook goes on holding with this addon gone, too.
constexpr unsigned long kHoldForGood = 0x7FFFFFFF;

// Whether something of ours is on the phone, or could not be taken off it.
bool phoneUnsaved(std::string* why = nullptr);
// The addon is about to go: the phone is put back now if the game's script can be reached; what is left, the next addon in this
// process does before it lets the saves go.
void phonePutBack();
// hostsdk.cpp: says to ViceHook what holds the saves now, or that nothing does. False: they cannot be held.
bool savesHoldSay();

// The simulator's phone, for tools/tests/phone-hold.test.mjs: it stays when the addon goes, as the game's does.
struct SimPhone {
    static constexpr int kCells = 64;
    uint32_t cells[kCells] = {};  // {key, flags} of 32 messages
    uint32_t order[8] = {};
    int script = 1;      // 0: the story's script cannot be reached
    int autosaving = 0;  // 1: the game is writing its save
    int call = 0;        // 1: a call is on
    uint32_t handle = 0;
};

}  // namespace ks
