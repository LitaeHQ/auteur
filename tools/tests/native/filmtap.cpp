// A game with or without frame generation, for the real capture helper to film (tools/tests/film-made-pictures.test.mjs):
// `filmtap <per> <states>`. It works out 60 frames a second and shows each three frames later; with per > 1 the pictures in
// between are mixed from two frames, as frame generation makes them. The side of the addon (engine/film.cpp) is played in its
// order: six cuts to be measured by, then one state after the other, each left standing until the helper has its picture.
// State n is a grey of 40 + 60 * (n % 3) in the left half of the picture; a mixed picture has another grey.
#define NOMINMAX
#include "../../../addon/src/frametap.h"

#include <windows.h>
#include <d3d11_1.h>
#include <dxgi1_2.h>

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <string>
#include <vector>

static int64_t now() {
    LARGE_INTEGER f, c;
    QueryPerformanceFrequency(&f);
    QueryPerformanceCounter(&c);
    return c.QuadPart / f.QuadPart * 10000000 + c.QuadPart % f.QuadPart * 10000000 / f.QuadPart;
}

constexpr UINT W = 320, H = 180;
constexpr int kLag = 3, kCuts = 6, kCutHolds = 16;

int main(int argc, char** argv) {
    if (argc < 3) return 2;
    const int per = atoi(argv[1]), states = atoi(argv[2]);
    ID3D11Device* dev = nullptr;
    ID3D11DeviceContext* ctx = nullptr;
    if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0, nullptr, 0, D3D11_SDK_VERSION, &dev, nullptr, &ctx))) return 4;
    IDXGIDevice* dx = nullptr;
    IDXGIAdapter* card = nullptr;
    DXGI_ADAPTER_DESC ad{};
    dev->QueryInterface(&dx);
    dx->GetAdapter(&card);
    card->GetDesc(&ad);
    const std::wstring name = L"Local\\AuteurTap-" + std::to_wstring(GetCurrentProcessId());
    HANDLE map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(TapHeader), name.c_str());
    auto* head = static_cast<TapHeader*>(MapViewOfFile(map, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(TapHeader)));
    HANDLE event = CreateEventW(nullptr, FALSE, FALSE, (name + L"-event").c_str());
    ID3D11Texture2D* tex[kTapSlots]{};
    for (int i = 0; i < kTapSlots; ++i) {
        D3D11_TEXTURE2D_DESC d{W, H, 1, 1, DXGI_FORMAT_R8G8B8A8_UNORM, {1, 0}, D3D11_USAGE_DEFAULT, D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET, 0,
                               D3D11_RESOURCE_MISC_SHARED | D3D11_RESOURCE_MISC_SHARED_NTHANDLE};
        IDXGIResource1* res = nullptr;
        HANDLE shared = nullptr;
        if (FAILED(dev->CreateTexture2D(&d, nullptr, &tex[i])) || FAILED(tex[i]->QueryInterface(&res)) ||
            FAILED(res->CreateSharedHandle(nullptr, DXGI_SHARED_RESOURCE_READ | DXGI_SHARED_RESOURCE_WRITE, (name + L"-1-" + std::to_wstring(i)).c_str(), &shared))) return 5;
    }
    head->magic = kTapMagic, head->version = kTapVersion, head->pid = GetCurrentProcessId(), head->slots = kTapSlots;
    head->width = W, head->height = H, head->format = DXGI_FORMAT_R8G8B8A8_UNORM;
    head->adapterLow = ad.AdapterLuid.LowPart, head->adapterHigh = ad.AdapterLuid.HighPart;
    head->generation = 1;
    FilmDesk& d = head->film;
    d.settle = -1;
    printf("%lu\n", GetCurrentProcessId());
    fflush(stdout);

    int64_t presents = 0, made = 0;
    std::vector<uint32_t> px(W * H);
    const auto show = [&](float grey) {  // one present
        const int64_t n = ++presents, at = now();
        for (UINT y = 0; y < H; ++y) for (UINT x = 0; x < W; ++x) { const uint32_t v = x < W / 2 ? uint32_t(grey + 0.5f) : (x * 7 + y * 13) % 200; px[y * W + x] = 0xFF000000u | v << 16 | v << 8 | v; }
        TapSlot& s = head->slot[n % kTapSlots];
        s.frame = -1;
        ctx->UpdateSubresource(tex[n % kTapSlots], 0, nullptr, px.data(), W * 4, 0);
        ctx->Flush();
        Sleep(1);
        s.at = at;
        head->present[n % kTapSlots] = n;
        MemoryBarrier();
        s.frame = n;
        head->latest = n;
        SetEvent(event);
    };
    const auto greyOf = [](int state) { return 40.f + 60.f * float(state % 3); };

    std::deque<float> pipeline(kLag, 40.f);
    float before = 40, grey = 40;
    int cut = 0, state = -1;
    int64_t seq = 0, cutAt = 0, since = 0, countNow = 0, countBefore = 0;
    bool offered = false, films = false;
    const auto mark = [&](int64_t frame, int64_t f) { return per == 1 ? f : f >= frame ? countNow : countBefore; };
    d.take = 7;
    d.per = per;
    d.phase = kFilmMeasures;
    d.round = 1;
    MemoryBarrier();
    for (int64_t frame = 1; frame < 60 * 40; ++frame) {
        const int64_t began = now();
        countBefore = countNow, countNow = presents;
        // ---- what engine/film.cpp does in a frame of the script
        if (d.reader == d.take && !films) {
            if (!cut || frame - cutAt >= kCutHolds) {
                if (++cut > kCuts) { if (cut == kCuts + 1) { d.first = 1; d.phase = kFilmFilms; } }
                else { grey = cut % 2 ? 220.f : 40.f; cutAt = frame; d.flipAt = mark(frame, frame); MemoryBarrier(); d.flip = cut; }
            }
            if (d.measured == 1) films = true;
        }
        if (films) {
            FilmSlot& mine = d.slot[seq % kFilmSlots];
            if (state < 0 || (offered && mine.doneSeq == seq)) {
                if (state >= 0) mine.until = mark(frame, frame);
                if (++state >= states) { d.phase = kFilmOver; Sleep(300); break; }
                grey = greyOf(state), since = frame, offered = false;
            } else if (!offered && frame > since) {
                FilmSlot& s = d.slot[++seq % kFilmSlots];
                s.seq = 0;
                MemoryBarrier();
                s.frame = state, s.settle = d.settle, s.since = mark(frame, frame - 1), s.until = kFilmStands, s.flags = 1, s.result = 0;
                MemoryBarrier();
                s.seq = seq;
                offered = true;
            }
        }
        // ---- and what the card shows meanwhile
        pipeline.push_back(grey);
        const float shown = pipeline.front();
        pipeline.pop_front();
        for (int i = 1; i <= per; ++i) {
            show(before + (shown - before) * float(i) / float(per));
            while (now() - began < 166666 * i / per) Sleep(1);
        }
        before = shown;
    }
    printf("%d states\n", state);
    fflush(stdout);
    while (getchar() != EOF) {}
    ExitProcess(0);
}
