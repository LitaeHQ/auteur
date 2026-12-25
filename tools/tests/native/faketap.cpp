// A stand-in for the addon in the game: shares made-up frames the way addon/src/engine/frametap.cpp does, for the real
// capture helper to read (tools/tests/hdr-tap.test.mjs). `faketap <in.raw> <w> <h> <dxgi format> <space + 1>`: prints its
// process id when the frames are there, and shares the same picture 50 times a second until its input closes.
#define NOMINMAX
#include "../../../addon/src/frametap.h"

#include <windows.h>
#include <d3d11_1.h>
#include <dxgi1_2.h>

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <string>
#include <thread>
#include <vector>

static int64_t now() {
    LARGE_INTEGER f, c;
    QueryPerformanceFrequency(&f);
    QueryPerformanceCounter(&c);
    return c.QuadPart / f.QuadPart * 10000000 + c.QuadPart % f.QuadPart * 10000000 / f.QuadPart;
}

int main(int argc, char** argv) {
    if (argc < 6) return 2;
    std::ifstream in(argv[1], std::ios::binary);
    const std::vector<char> px((std::istreambuf_iterator<char>(in)), {});
    const UINT w = atoi(argv[2]), h = atoi(argv[3]), format = atoi(argv[4]), bytes = format == DXGI_FORMAT_R16G16B16A16_FLOAT ? 8 : 4;
    if (px.size() != size_t(w) * h * bytes) return 3;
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
    for (int i = 0; i < kTapSlots; ++i) {
        D3D11_TEXTURE2D_DESC d{w, h, 1, 1, DXGI_FORMAT(format), {1, 0}, D3D11_USAGE_DEFAULT, D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET, 0,
                               D3D11_RESOURCE_MISC_SHARED | D3D11_RESOURCE_MISC_SHARED_NTHANDLE};
        const D3D11_SUBRESOURCE_DATA first{px.data(), w * bytes, 0};
        ID3D11Texture2D* tex = nullptr;
        IDXGIResource1* res = nullptr;
        HANDLE shared = nullptr;
        if (FAILED(dev->CreateTexture2D(&d, &first, &tex)) || FAILED(tex->QueryInterface(&res)) ||
            FAILED(res->CreateSharedHandle(nullptr, DXGI_SHARED_RESOURCE_READ | DXGI_SHARED_RESOURCE_WRITE, (name + L"-1-" + std::to_wstring(i)).c_str(), &shared))) return 5;
    }
    ctx->Flush();
    head->magic = kTapMagic;
    head->version = kTapVersion;
    head->pid = GetCurrentProcessId();
    head->slots = kTapSlots;
    head->width = w, head->height = h, head->format = format, head->space = atoi(argv[5]);
    head->adapterLow = ad.AdapterLuid.LowPart, head->adapterHigh = ad.AdapterLuid.HighPart;
    head->generation = 1;
    std::thread([&] {
        for (int64_t n = 1;; ++n) {
            head->slot[n % kTapSlots].at = now();
            head->slot[n % kTapSlots].frame = n;
            head->latest = n;
            SetEvent(event);
            Sleep(20);
        }
    }).detach();
    Sleep(50);
    printf("%lu\n", GetCurrentProcessId());
    fflush(stdout);
    while (getchar() != EOF) {}
    ExitProcess(0);
}
