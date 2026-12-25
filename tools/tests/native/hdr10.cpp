// The capture helper's path for the game's own HDR10 frames (capture/common.cpp), fed with made-up frames whose nits are
// known: 10 bits a colour, PQ over BT.2020, as the game presents them. Built and run by tools/tests/hdr10.test.mjs, which
// has its own PQ arithmetic and gives the steps to draw: `hdr10 <in.raw> <w> <h> <white> <out.png>`, in.raw being w*h
// 32-bit pixels. Prints the measurement and then each pixel of the tone-mapped picture.
#include "common.h"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <objbase.h>

int main(int argc, char** argv) {
    if (argc < 6) return 2;
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    std::ifstream in(argv[1], std::ios::binary);
    const std::vector<char> px((std::istreambuf_iterator<char>(in)), {});
    const int w = atoi(argv[2]), h = atoi(argv[3]);
    const float white = float(atof(argv[4]));
    if (px.size() != size_t(w) * h * 4) return 3;
    const auto* src = reinterpret_cast<const uint8_t*>(px.data());
    const Nits n = measurePq10(src, w * 4, 0, 0, w, h, white);
    printf("%.4f %.6f\n", n.peak, n.above);
    ImageF f;
    Image out;
    scalePq10(src, w * 4, 0, 0, w, h, f, w, h);
    toneMap(f, out, white, 1000);
    std::vector<uint8_t> png;
    std::string why;
    if (!encodeHdrPng(f, png, why) || !writeFile(widen(argv[5]), png, why)) { fprintf(stderr, "%s", why.c_str()); return 4; }
    // Two pixels made into one: their light is averaged, not their steps.
    ImageF half;
    scalePq10(src, w * 4, 0, 0, w, h, half, w / 2, h);
    printf("%.4f\n", half.px[0] * 80);
    for (int i = 0; i < w * h; ++i) printf("%d %d %d\n", out.px[i * 4 + 2], out.px[i * 4 + 1], out.px[i * 4]);
}
