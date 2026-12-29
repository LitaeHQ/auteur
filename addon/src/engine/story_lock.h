// Auteur - A story that a client changed must not get into the save by itself. From the change on the game's saves wait,
// whoever's hold ends and whichever client leaves, until one of three things:
//   - the story is as it was: its save was loaded again, or the change never came about;
//   - somebody says the change is to be kept (saves.hold with keepStory);
//   - the game is closed. Reloading the addon does not end it: the process remembers it (story.cpp).
// The rule alone, without the game, so that tools/check/check-story-lock.mjs can try it offline.
#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace ks {

// Whether a line for ViceHook's flow command did anything, told by what it printed: every check comes before the first
// step, and each step prints its line. Its success says less: a pass of a mission outside the main chain answers with an
// error although the story took it, and one that broke off halfway does too (upstream/vicehook/src/flow.cpp).
inline bool flowBegan(const std::string& printed) {
    for (const char* step : {"calling the result handler", "StopFlow", "StartFlow", "PostNodeEvent", "posted {node", "armed:"})
        if (printed.find(step) != std::string::npos) return true;
    return false;
}

struct StoryLock {
    struct Change { int id; std::string by; double at; };
    std::vector<Change> changes;  // what holds the saves: a change that was refused is taken out again, the others stay
    int lastId = 0;
    uint64_t base = 0;    // the mark of all the story's nodes before the first change; 0: they could not be read then
    uint64_t runner = 0;  // the story's runner then: after a save is loaded it is another object
    bool differed = false;
    int same = 0;

    static constexpr double kNothingCameMs = 60000;  // a jump arrives in 6 s, a pass in less: later than this it did not take
    static constexpr int kLooks = 3;

    bool on() const { return !changes.empty(); }
    int touch(uint64_t mark, uint64_t runnerNow, const std::string& what, double at) {
        if (!on()) base = mark, runner = runnerNow, differed = false;  // a second change keeps the first one's way back
        same = 0;
        if (changes.size() >= 32) changes.erase(changes.begin() + 1);
        changes.push_back({++lastId, what, at});
        return lastId;
    }
    // That change was refused, or never carried out. What the player did to the story meanwhile is not held for it.
    void undo(int id) {
        for (size_t i = 0; i < changes.size(); ++i) if (changes[i].id == id) { changes.erase(changes.begin() + ptrdiff_t(i)); return; }
    }
    // Now and then, with what the story shows. `free`: it ticks, no mission holds it. True when the lock went off.
    bool look(uint64_t mark, uint64_t runnerNow, bool free, double now) {
        if (!on() || !mark || !base) return false;
        if (mark != base) { differed = true, same = 0; return false; }
        double last = changes[0].at;
        for (const Change& c : changes) if (c.at > last) last = c.at;
        // The same nodes again under the same runner is no loaded save: a result or a statistic can still be the changed one.
        const bool back = free && (differed ? runnerNow != runner : now - last >= kNothingCameMs);
        if (!back) { same = 0; return false; }
        if (++same < kLooks) return false;
        changes.clear();
        return true;
    }
    void keep() { changes.clear(); }
};

// Script thread. Called before anything that changes the story; when the game's saves can't be made to wait, the change
// must not be made. `inMs`: the change itself comes that much later.
// Gives the change's number for storyUnchanged, 0 when it must not be made.
int storyWillChange(const std::string& what, double inMs = 0);
// That change was refused or never carried out: the saves no longer wait for it. Another change's hold stays.
void storyUnchanged(int change);
// Whether the saves wait for a changed story, by which change, and for how long already.
bool storyUnsaved(std::string* by = nullptr, double* forMs = nullptr);
// The change is to be kept: the saves go on.
void storyKept();
// Every frame: looks now and then whether the story is as it was.
void storyLockFrame();

}  // namespace ks
