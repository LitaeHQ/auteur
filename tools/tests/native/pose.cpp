// The part of the early pose that has no game in it (addon/src/engine/posetable.h), on made-up values. pose.test.mjs runs it.
#include "engine/posetable.h"

#include <cstdio>
#include <limits>

using namespace ks::pose;
static int failed = 0;
static void ok(bool good, const char* what) {
    std::printf("%s %s\n", good ? "ok" : "FAILED", what);
    failed += !good;
}
static bool near4(const float* a, float x, float y, float z, float w) {
    return std::fabs(a[0] - x) < 1e-5f && std::fabs(a[1] - y) < 1e-5f && std::fabs(a[2] - z) < 1e-5f && std::fabs(a[3] - w) < 1e-5f;
}

int main() {
    // Two bones. The first has all three values, the place of its rotation with the mark on it; the second shares its
    // position with the first, has a rotation of its own and no scale.
    const uint16_t table[2 * kTableStride] = {4, 0x8000 | 0, 8, 0, 0, 0, 4, 12, 0x7FFF, 0, 0, 1};
    const float record[12] = {0, 0, 0.70710678f, 0.70710678f, 1, 2, 3, 0, 1, 1, 1, 0};
    alignas(16) float values[16] = {0, 0, 0, 1, 0.1f, 0.2f, 0.3f, 0, 1, 1, 1, 0, 0, 0, 0, 1};

    ok(placeOf(table, 0, kRot) == 0 && placeOf(table, 0, kMove) == 4 && placeOf(table, 0, kScale) == 8, "a bone's three places are read, without the mark");
    ok(own(table, 2, 0, kRot) && own(table, 2, 0, kScale) && own(table, 2, 1, kRot), "a value one bone has is its own");
    ok(!own(table, 2, 0, kMove) && !own(table, 2, 1, kMove), "a value two bones share is not");
    ok(!own(table, 2, 1, kScale), "no place is no value");

    Bone b;
    b.index = 0, b.parts = kRot | kXform;
    const float deg[3] = {0, 0, 90};
    turn(deg, b.q);
    ok(near4(b.q, 0, 0, 0.70710678f, 0.70710678f), "90 degrees about Z");
    ok(needs(b) == kRot, "a move of nothing and a scale of 1 need no value");
    b.move[1] = 0.5f, b.scale[0] = 2;
    ok(needs(b) == (kRot | kMove | kScale), "a move and a scale do");

    for (int part : {kRot, kMove, kScale}) write(values, table, record, b, part);
    ok(near4(values, 0, 0, 0.70710678f, 0.70710678f) && near4(values + 4, 0.1f, 0.7f, 0.3f, 0) && near4(values + 8, 2, 1, 1, 0), "turned, moved and scaled");
    ok(near4(values + 12, 0, 0, 0, 1), "and the other bone is as it was");
    for (int part : {kRot, kMove, kScale}) write(values, table, record, b, part);
    ok(near4(values, 0, 0, 0.70710678f, 0.70710678f) && near4(values + 4, 0.1f, 0.7f, 0.3f, 0) && near4(values + 8, 2, 1, 1, 0), "values the game did not make again: the pose does not add up");
    const float half[3] = {0, 0, 45};
    turn(half, b.q);
    write(values, table, record, b, kRot);
    ok(near4(values, 0, 0, 0.38268343f, 0.92387953f), "and another pose starts from what the animation gave");
    values[0] = 1, values[1] = values[2] = values[3] = 0;
    turn(deg, b.q);
    write(values, table, record, b, kRot);
    ok(near4(values, 0.70710678f, -0.70710678f, 0, 0), "a new frame's value is taken as it comes, and turned about the bone's own axis");

    // The game hands a pose on twice a frame. The first time it begins with the last frame's result, moved to another place,
    // rounded, and for some people a little changed; the second time with a new value.
    const uint16_t moved[kTableStride] = {4, 12, 8, 0, 0, 0};
    const float three[3] = {0, -3, 0};
    Bone c;
    c.index = 0, c.parts = kRot;
    turn(three, c.q);
    values[0] = values[1] = values[2] = 0, values[3] = 1;
    write(values, table, record, c, kRot);
    float once[4];
    std::memcpy(once, values, sizeof once);
    for (int i = 0; i < 4; ++i) values[12 + i] = once[i] + (i == 1 ? 3e-5f : 0);
    write(values, moved, record, c, kRot);
    ok(near4(values + 12, once[0], once[1], once[2], once[3]), "our own value, rounded and at another place, is not turned twice");
    for (int i = 0; i < 4; ++i) values[i] = -once[i] - (i == 0 ? 0.002f : 0);
    write(values, table, record, c, kRot);
    ok(near4(values, once[0], once[1], once[2], once[3]), "nor with its signs turned and a little changed");
    values[0] = values[2] = 0, values[1] = 0.0005f, values[3] = 1;
    const float small[3] = {0, 0.1f, 0};
    turn(small, c.q);
    write(values, table, record, c, kRot);
    ok(std::fabs(values[1] - 0.0005f - c.q[1]) < 1e-5f, "a new value is turned, however small the turn and near the last");

    std::memset(values, 0xFF, 16);
    ok(unset(values) && !unset(values + 4), "all ones is not animated");
    write(values, table, record, b, kRot);
    ok(near4(values, 0, 0, 1, 0), "then the bone's own record is what is turned");
    return failed;
}
