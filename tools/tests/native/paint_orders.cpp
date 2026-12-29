// What tools/tests/paint-orders.test.mjs runs: the bookkeeping of paint.cpp on its own.
#include "engine/paint_orders.h"
#include <cstdio>
#include <cstring>
#include <memory>
using namespace ks;

static int fails = 0;
static void is(bool ok, const char* what) { if (!ok) { ++fails; std::printf("not so: %s\n", what); } }

int main(int argc, char** argv) {
    const char* t = argc > 1 ? argv[1] : "";
    auto p = std::make_unique<Passes>();
    Passes::Pass out;
    int blockA = 0, blockB = 0;
    if (!std::strcmp(t, "twice")) {
        // The same car twice in one frame, the same block: the last jobs to end write last, so both ends count.
        p->begin(&blockA, 7, 0x1000, 125);
        p->begin(&blockA, 7, 0x1000, 125);
        is(p->done(&blockA, out) && out.ecs == 7 && out.entries == 0x1000 && out.count == 125, "the first end gives the car");
        is(p->done(&blockA, out) && out.ecs == 7, "the second end gives it too");
        is(!p->done(&blockA, out), "and then nothing is left");
    } else if (!std::strcmp(t, "apart")) {
        p->begin(&blockA, 7, 0x1000, 125);
        p->begin(&blockB, 8, 0x2000, 90);
        is(p->done(&blockB, out) && out.ecs == 8 && out.count == 90, "the second car first");
        is(p->done(&blockA, out) && out.ecs == 7 && out.count == 125, "then the first");
    } else if (!std::strcmp(t, "again")) {
        // A block is used again a few frames later, by another car.
        p->begin(&blockA, 7, 0x1000, 125); p->done(&blockA, out);
        p->begin(&blockA, 9, 0x1000, 60);
        is(p->done(&blockA, out) && out.ecs == 9 && out.count == 60, "the new car, not the old");
        is(!p->done(&blockA, out), "once");
    } else if (!std::strcmp(t, "unseen")) {
        is(!p->done(&blockA, out) && !p->done(nullptr, out), "jobs that were not seen to start give nothing");
    } else if (!std::strcmp(t, "full")) {
        static char many[Passes::kMost + 1];
        for (int i = 0; i < Passes::kMost; ++i) is(p->begin(&many[i], 1, 1, 1), "there is room");
        is(!p->begin(&many[Passes::kMost], 1, 1, 1), "one too many is refused, not written over another");
        is(p->begin(&many[3], 2, 1, 1), "one that is there still counts");
    } else if (!std::strcmp(t, "left")) {
        const uint32_t red = 0xFF0000A8u, blue = 0xFF9A0101u;
        is(holdsOld(red, red, blue), "the old paint counts");
        is(!holdsOld(blue, red, blue), "the new colour does not");
        is(!holdsOld(red, red, red), "nor when both are the same colour");
        is(!holdsOld(red, red, red + 1), "or one apart, as the rounding goes");
        is(!holdsOld(0, 0, blue), "an empty place never does");
        is(near1(0x646464, 0x656365) && !near1(0x646464, 0x646664) && !near1(0x646464, 0x646462) && !near1(0x646464, 0x666464), "one apart is the same colour, two in any channel is not");
    } else if (!std::strcmp(t, "orders")) {
        is(orderEnd(false, 1000, 0, 1000 + kOrderLeaseMs - 1, -1) == OrderEnd::none, "an order has its time");
        is(orderEnd(false, 1000, 0, 1000 + kOrderLeaseMs + 1, -1) == OrderEnd::unconfirmed, "and lapses after it");
        is(orderEnd(true, 1000, 0xA, 1e9, 0xA) == OrderEnd::none, "a kept one lasts while its paint is in the slot");
        is(orderEnd(true, 1000, 0xA, 2000, 0xB) == OrderEnd::repainted, "and ends with another paint");
        is(orderEnd(true, 1000, 0xA, 2000, 0) == OrderEnd::repainted, "or with none");
        is(orderEnd(true, 1000, 0xA, 2000, -1) == OrderEnd::none, "a slot that cannot be read ends nothing");
    } else { std::printf("no such test\n"); return 2; }
    return fails ? 1 : 0;
}
