// The rules of engine/story_lock.h and engine/story_order.h without a game. Built and run by tools/check/check-story-lock.mjs.
#include <cstdio>
#include "engine/story_lock.h"
#include "engine/story_order.h"
using ks::StoryLock;
using ks::flowBegan;
using ks::OrderSlot;
using Fate = ks::OrderSlot::Fate;
static int fails = 0;
static void expect(const char* what, bool ok) { std::printf("%s  %s\n", ok ? "PASS" : "FAIL", what); fails += !ok; }
static bool looks(StoryLock& l, uint64_t mark, uint64_t runner, bool free, double from, double to) { for (double t = from; t <= to; t += 2000) if (l.look(mark, runner, free, t)) return true; return false; }
int main() {
    { StoryLock l; expect("control: an untouched story holds nothing", !l.on() && !looks(l, 1, 9, true, 0, 1e6)); }
    { StoryLock l; l.touch(1, 9, "pass", 0); expect("a changed story holds the saves for hours", !looks(l, 2, 9, true, 0, 4e7) && l.on());
      expect("the same nodes again without a loaded save do not end it", !looks(l, 1, 9, true, 4e7, 5e7) && l.on());
      expect("a loaded save in which the story is further does not end it", !looks(l, 3, 8, true, 5e7, 6e7) && l.on());
      expect("not while a mission runs", !looks(l, 1, 8, false, 6e7, 7e7) && l.on());
      expect("the save loaded again ends it", looks(l, 1, 8, true, 7e7, 7e7 + 1e4) && !l.on()); }
    { StoryLock l; l.touch(1, 9, "pass", 0); expect("a change that has not come about yet holds", !looks(l, 1, 9, true, 0, 58000) && l.on());
      expect("one that never came about lets go", looks(l, 1, 9, true, 60000, 70000)); }
    { StoryLock l; l.touch(1, 9, "pass", 0); looks(l, 2, 9, true, 0, 9000); l.touch(2, 9, "jump", 10000);
      expect("after a second change the first one's nodes are still the way back", !looks(l, 2, 9, true, 10000, 1e6) && looks(l, 1, 7, true, 1e6, 1.1e6)); }
    { StoryLock l; l.touch(0, 0, "pass", 0); expect("nodes that could not be read before: it never ends by itself", !looks(l, 1, 8, true, 0, 1e7) && l.on());
      l.keep(); expect("keeping it ends it", !l.on()); }
    { StoryLock l; l.touch(1, 9, "pass", 0); expect("a story that can't be read now ends nothing", !looks(l, 0, 0, true, 0, 1e6) && l.on()); }
    { StoryLock l; const int a = l.touch(1, 9, "flow pass", 0); expect("control: during a mission a change holds the saves, also when the mission is finished", !looks(l, 1, 9, false, 0, 6e5) && !looks(l, 2, 9, true, 6e5, 1e7) && l.on());
      l.undo(a); expect("a refused one is undone, whatever the player did to the story since", !l.on()); }
    { StoryLock l; const int a = l.touch(1, 9, "pass", 0), b = l.touch(2, 9, "refused", 1000); l.undo(b); expect("undoing a refused change leaves the one before it", l.on() && l.changes.back().by == "pass" && !looks(l, 2, 9, true, 1000, 1e6));
      l.undo(b); l.undo(99); expect("undoing it twice, or one that is not there, does nothing", l.on()); l.undo(a); expect("and the last one ends it", !l.on()); }
    { StoryLock l; const int a = l.touch(1, 9, "waits", 0), b = l.touch(1, 9, "newer", 1000); l.undo(a); expect("an older order that ran out does not end a newer change's hold", l.on()); l.undo(b); expect("nor does it come back when that one is undone", !l.on()); }
    { StoryLock l; l.touch(1, 9, "arm", 1e12); expect("an armed node is waited for", !looks(l, 1, 9, true, 0, 1e7) && l.on()); }
    // What ViceHook prints, from its source.
    expect("refused under a mission: nothing began", !flowBegan("runner 0x1 state 0x2 active nodes 323\nthe runner is paused (a mission is probably in progress): refused, nothing done"));
    expect("a node that is not active, a usage line, nothing armed: nothing began", !flowBegan("node 0x1 is not active") && !flowBegan("flow pass NODE [CODE]   (CODE 0..4: completed or option1 .. option5)") && !flowBegan("no node armed"));
    expect("a pass that answers with an error although the story took it began", flowBegan("calling the result handler 0x14823C with code 0 (port 0x362E5B2F)\nthe handler returned.\nnot sent: Discovery bit and stats-bus messages (the content name hash is unknown)"));
    expect("so did a pass that broke off, a jump that failed after StopFlow, a posted event and an armed node", flowBegan("calling the result handler 0x14823C with code 0 (port 0x1)\nfaulted: how far it got is unknown") && flowBegan("StopFlow\nJump: faulted; StartFlow called, IsRunning true") && flowBegan("PostNodeEvent faulted 0xC0000005") && flowBegan("posted {node 0x1, kind 0, port 0x2}: applies on the runner's next tick") && flowBegan("armed: 0x1  (each is passed on the first frame it is active)"));
    // Orders to the mission's thread. The numbers are milliseconds.
    { OrderSlot o; const auto a = o.give(0, 8000, 6000); expect("an order that is to wait 8 s is not due before, and is due after the limit of 6 s", !o.due(7999) && o.due(8000) && o.due(13999) && !o.due(14000));
      expect("while it waits there is no room for another", !o.vacant(9000) && o.look(a, false) == Fate::waits); }
    { OrderSlot o; StoryLock l; const int c = l.touch(1, 9, "story.pass", 0); const auto a = o.give(0, 0, 6000); o.begin(); expect("nor while it is called, not even after its time", !o.vacant(9000)); o.end();
      expect("nor when it is done and its operation has not seen it", !o.vacant(9000));
      const Fate f = o.look(a, true); if (f != Fate::done) l.undo(c);
      expect("a finished order is told as done, and its hold on the saves stays", f == Fate::done && l.on()); expect("then there is room", o.vacant(9000)); }
    { OrderSlot o; o.give(0, 0, 6000); o.begin(); o.end(); expect("done, but its client left: it counts as carried out", !o.leave(1)); expect("and does not stand in the way of the next", o.vacant(10)); }
    { OrderSlot o; o.give(0, 0, 6000); o.begin(); expect("its client left while it was called: it counts as carried out", !o.leave(1)); expect("no room until it is over", !o.vacant(10)); o.end(); expect("and then there is", o.vacant(11)); }
    { OrderSlot o; const auto a = o.give(0, 2000, 6000); expect("its client left before it ran: never carried out", o.leave(a) && !o.due(3000) && o.vacant(10)); }
    { OrderSlot o; const auto a = o.give(0, 0, 6000); expect("run out in a pause: a new one takes its place", o.vacant(6000)); const auto b = o.give(6000, 0, 6000);
      expect("the older one learns that it was not carried out, and leaves the newer one alone", o.look(a, true) == Fate::superseded && o.leave(a) && o.due(6001) && o.look(b, false) == Fate::waits); }
    { OrderSlot o; const auto a = o.give(0, 0, 0); expect("no time to run in: never due, and it runs out", !o.due(0) && o.look(a, true) == Fate::timedOut && o.vacant(1)); }
    std::printf(fails ? "FAILED %d\n" : "all passed\n", fails);
    return fails ? 1 : 0;
}
