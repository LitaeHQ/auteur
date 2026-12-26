// Auteur - One order to the running mission's thread, and who may take its place. An order is given on the script thread
// and carried out by the mission's own thread, which looks at the clock itself: an order whose operation nobody steps any
// more (a pause, a client that left) cannot run late. What it did is read by the operation that gave it, a frame or a whole
// pause later: until then no other order may write over it, or a change that was made would be taken for one that was not
// and the saves let go for it (story_lock.h). The rule alone, without the game: tools/check/check-story-lock.mjs tries it.
#pragma once
#include <atomic>
#include <cstdint>

namespace ks {

struct OrderSlot {
    enum Stage { kNone, kWaiting, kCalling, kDone };
    enum class Fate { waits, superseded, done, timedOut };

    std::atomic<int> stage{kNone};
    std::atomic<uint64_t> notBefore{0}, notAfter{0};  // milliseconds of the wall clock, which any thread may read
    uint64_t serial = 0;
    bool owned = false;  // the operation that gave it still waits for what it did

    // ---- Script thread
    // Room for a new order? One that ran out is taken back, one that is done and that nobody waits for is forgotten.
    bool vacant(uint64_t now) {
        int s = stage.load(std::memory_order_acquire);
        if (s == kWaiting && now >= notAfter.load()) return withdraw();
        if (s == kDone && !owned) { stage = kNone; return true; }
        return s == kNone;
    }
    // Everything the other thread reads is written before this.
    uint64_t give(uint64_t now, uint64_t afterMs, uint64_t limitMs) {
        ++serial, owned = true;
        notBefore = now + afterMs;
        notAfter = now + afterMs + limitMs;  // the limit counts from the moment it may run, however late that is
        stage.store(kWaiting, std::memory_order_release);
        return serial;
    }
    // For the operation of order `mine`, in every frame. After `superseded` and `timedOut` it was never carried out.
    Fate look(uint64_t mine, bool timeUp) {
        if (serial != mine) return Fate::superseded;
        const int s = stage.load(std::memory_order_acquire);
        if (s == kDone) { stage = kNone; owned = false; return Fate::done; }
        if (s != kNone && (!timeUp || !withdraw())) return Fate::waits;  // or it is being called right now
        owned = false;
        return Fate::timedOut;
    }
    // The operation of order `mine` ends before it knew: true when the order was never carried out, and will not be.
    bool leave(uint64_t mine) {
        if (serial != mine) return true;
        owned = false;
        return withdraw() || stage.load() == kNone;
    }

    // ---- The mission's thread
    bool due(uint64_t now) const { return stage.load(std::memory_order_acquire) == kWaiting && now >= notBefore.load() && now < notAfter.load(); }
    bool begin() { int s = kWaiting; return stage.compare_exchange_strong(s, kCalling); }
    void end() { stage.store(kDone, std::memory_order_release); }

private:
    bool withdraw() { int s = kWaiting; return stage.compare_exchange_strong(s, kNone); }
};

}  // namespace ks
