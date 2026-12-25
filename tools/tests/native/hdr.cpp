// The capture helper's real path for an HDR screen (capture/common.cpp: scaleHalf, then toneMap), fed with a made-up frame
// in the format Windows hands over there: 16-bit floats, 1.0 = 80 nits. No screen, no game. Built and run by
// tools/tests/hdr-capture.test.mjs, which reads the numbers printed here: one line for each patch of the frame.
#include "common.h"

#include <cstdio>
#include <cstring>
#include <vector>

static uint16_t half(float f) {  // positive normal numbers and 0, all this needs
    uint32_t b;
    memcpy(&b, &f, 4);
    const int e = int(b >> 23) - 112;
    return e <= 0 ? 0 : uint16_t(e << 10 | (b >> 13 & 0x3FF));
}

int main() {
    const float white = 200, peak = 1000;  // nits: the screen's SDR white and its brightest
    // Each patch in nits, red green blue.
    const float patches[][3] = {{0, 0, 0}, {2, 2, 2}, {20, 20, 20}, {50, 50, 50}, {100, 100, 100}, {150, 150, 150}, {200, 200, 200}, {400, 400, 400}, {700, 700, 700}, {1000, 1000, 1000}, {600, 300, 150}, {60, 30, 15}};
    const int n = int(sizeof patches / sizeof *patches), size = 8;
    std::vector<uint16_t> px(size_t(n) * size * size * 4);
    for (int y = 0; y < size; ++y)
        for (int x = 0; x < n * size; ++x) {
            uint16_t* p = px.data() + (size_t(y) * n * size + x) * 4;
            for (int c = 0; c < 3; ++c) p[c] = half(patches[x / size][c] / 80);
            p[3] = half(1);
        }
    ImageF f;
    Image out;
    scaleHalf(reinterpret_cast<uint8_t*>(px.data()), n * size * 8, 0, 0, n * size, size, f, n * 2, 2);
    toneMap(f, out, white, peak);
    for (int i = 0; i < n; ++i) {
        const uint8_t* p = out.row(1) + (i * 2 + 1) * 4;  // BGRA
        printf("%g %g %g %d %d %d\n", patches[i][0], patches[i][1], patches[i][2], p[2], p[1], p[0]);
    }
}
