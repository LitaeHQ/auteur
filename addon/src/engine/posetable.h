// Auteur - a posed bone written into the values an animation gave (pose.cpp). No game call and no game address in here, so
// tools/tests/native/pose.cpp runs it on made-up values.
//
// The values of one person lie in one row of floats. A table says where each bone's are: 12 bytes a bone, of which the first
// three u16 are the places of its position, its rotation and its scale, counted in floats, with the top bit a mark. A value
// that is all ones says "not animated": the bone's own record has it (rotation, position and scale, 16 bytes each).
#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>
#include <initializer_list>

namespace ks::pose {

enum : int { kRot = 1, kMove = 2, kScale = 4, kXform = kMove | kScale };
constexpr int kTableStride = 6;    // u16s a bone
constexpr int kNoPlace = 0x7FFF;

struct Kept {                       // what stood in a value before we changed it, and what we made of it
    const float* at = nullptr;
    float was[4]{}, wrote[4]{};
};
struct Bone {
    int tag = 0, index = -1;        // the game's own number of the bone, -1 when this body has none
    int parts = 0;                  // what is asked for
    int early = 0;                  // what is written into the values; the rest is ViceHook's
    int able = 0;                   // what can be, as seen last
    float deg[3]{}, q[4]{0, 0, 0, 1}, move[3]{}, scale[3]{1, 1, 1};
    Kept kept[3];
};

// A times B: turned by B in A's own frame. Quaternions as x, y, z, w.
inline void mul(const float* a, const float* b, float* o) {
    const float r[4] = {a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
                        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]};
    std::memcpy(o, r, sizeof r);
}
// X, then Y, then Z, about the bone's own axes: as ViceHook's pedBoneRotationSet has it.
inline void turn(const float* deg, float* q) {
    const float k = 3.14159265f / 360.f;
    const float x[4] = {std::sin(deg[0] * k), 0, 0, std::cos(deg[0] * k)}, y[4] = {0, std::sin(deg[1] * k), 0, std::cos(deg[1] * k)},
                z[4] = {0, 0, std::sin(deg[2] * k), std::cos(deg[2] * k)};
    mul(x, y, q);
    mul(q, z, q);
}

inline int placeOf(const uint16_t* table, int bone, int part) {
    const uint16_t* row = table + size_t(bone) * kTableStride;
    return row[part == kRot ? 1 : part == kMove ? 0 : 2] & 0x7FFF;
}
// Has this bone a value of its own for PART? One that several bones share cannot be changed for one of them.
inline bool own(const uint16_t* table, int bones, int bone, int part) {
    const int at = placeOf(table, bone, part);
    if (at == kNoPlace) return false;
    for (int other = 0; other < bones; ++other)
        for (int p : {kRot, kMove, kScale})
            if ((other != bone || p != part) && placeOf(table, other, p) == at) return false;
    return true;
}
inline bool unset(const float* v) {
    uint32_t w[4];
    std::memcpy(w, v, sizeof w);
    return (w[0] & w[1] & w[2] & w[3]) == 0xFFFFFFFFu;
}

// The farthest two values are apart in any one number. A rotation is the same one with all its signs turned.
inline float gap(const float* a, const float* b, bool rot) {
    float plus = 0, minus = 0;
    for (int i = 0; i < (rot ? 4 : 3); ++i) plus = std::fmax(plus, std::fabs(a[i] - b[i])), minus = std::fmax(minus, std::fabs(a[i] + b[i]));
    return rot ? std::fmin(plus, minus) : plus;
}
// Is this the value we wrote? The game hands a person's pose on twice in a frame, and the first time it begins with the last
// frame's result: moved to another place, rounded, and for some people changed a little (0.002 at most was seen, where a new
// value was 0.02 away for a turn of 3 degrees). Turned once more, the arm stood twice as far for that moment, the game
// answered to it, and the person's own pose jumped. So neither the place nor the last bits say whose a value is, but which
// of the two it is near to: what we made of it, or what stood there before.
inline bool ours(const Kept& k, const float* v, bool rot) {
    if (!k.at || unset(v)) return false;
    const float off = gap(v, k.wrote, rot);
    return off <= (rot ? 4e-3f : 1e-3f) && off * 4 < gap(v, k.was, rot);
}
// Writes one part. record: the bone's own rotation, position and scale. The values are made anew for every frame, but where
// they were not, what we wrote is still there: it is made again from what stood there first, so a pose never adds up.
inline void write(float* values, const uint16_t* table, const float* record, Bone& b, int part) {
    const int n = part == kRot ? 0 : part == kMove ? 1 : 2;
    float* v = values + placeOf(table, b.index, part);
    Kept& k = b.kept[n];
    if (!ours(k, v, part == kRot)) std::memcpy(k.was, unset(v) ? record + n * 4 : v, sizeof k.was);
    float out[4];
    std::memcpy(out, k.was, sizeof out);
    if (part == kRot) mul(k.was, b.q, out);
    for (int i = 0; i < 3; ++i) {
        if (part == kMove) out[i] += b.move[i];
        if (part == kScale) out[i] *= b.scale[i];
    }
    std::memcpy(v, out, sizeof out);
    std::memcpy(k.wrote, out, sizeof out);
    k.at = v;
}
// What of a bone's pose needs a value: a move of nothing and a scale of 1 need none.
inline int needs(const Bone& b) {
    int n = b.parts & kRot;
    if (b.parts & kXform) {
        if (b.move[0] != 0 || b.move[1] != 0 || b.move[2] != 0) n |= kMove;
        if (b.scale[0] != 1 || b.scale[1] != 1 || b.scale[2] != 1) n |= kScale;
    }
    return n;
}

}  // namespace ks::pose
