// auteur-testwin: a stand-in for the game's window, for capture\test.mjs. It paints a moving pattern 60 times a
// second, can play a quiet tone (so process loopback has something to hear) and can show a layered, click-through,
// topmost window over itself the way ViceHook shows its overlay. It reads commands on stdin: min, restore,
// resize W H, bars on|off (black above and below a 16:9 picture, as the game draws in a window of another shape), overlay on|off, quit; and prints "ready pid=... hwnd=... overlay=..." once it is up.
//
// Fixed marks for the checks: a blue block in the client area's top-left corner (rows run top-down in the
// picture), a green block in its bottom-left corner, a white bar that moves left to right once a second, and in the
// overlay an opaque magenta block at client (200, 40)-(360, 120).
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <mmsystem.h>

#include <cmath>
#include <cstdio>
#include <string>
#include <thread>
#include <vector>

static HWND g_main, g_overlay;
static bool g_overlayOn = false, g_bars = false;
static ULONGLONG g_t0;
static std::vector<char> g_wav;

static void paintOverlay() {
    if (!g_overlay) return;
    RECT cr;
    GetClientRect(g_main, &cr);
    POINT org{0, 0};
    ClientToScreen(g_main, &org);
    const int w = cr.right, h = cr.bottom;
    if (w <= 0 || h <= 0 || !g_overlayOn || IsIconic(g_main)) { ShowWindow(g_overlay, SW_HIDE); return; }
    BITMAPINFO bi{};
    bi.bmiHeader = {sizeof(BITMAPINFOHEADER), w, -h, 1, 32, BI_RGB};
    void* bits = nullptr;
    HDC screen = GetDC(nullptr), mem = CreateCompatibleDC(screen);
    HBITMAP dib = CreateDIBSection(mem, &bi, DIB_RGB_COLORS, &bits, nullptr, 0);
    HGDIOBJ old = SelectObject(mem, dib);
    auto* px = static_cast<uint32_t*>(bits);
    memset(px, 0, size_t(w) * h * 4);
    for (int y = 40; y < 120 && y < h; ++y)
        for (int x = 200; x < 360 && x < w; ++x) px[size_t(y) * w + x] = 0xFFFF00FF;  // opaque magenta (premultiplied)
    // A half-transparent band below it: premultiplied white at alpha 128.
    for (int y = 130; y < 150 && y < h; ++y)
        for (int x = 200; x < 360 && x < w; ++x) px[size_t(y) * w + x] = 0x80808080;
    POINT src{0, 0};
    SIZE size{w, h};
    BLENDFUNCTION bf{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
    UpdateLayeredWindow(g_overlay, screen, &org, &size, mem, &src, 0, &bf, ULW_ALPHA);
    SelectObject(mem, old);
    DeleteObject(dib);
    DeleteDC(mem);
    ReleaseDC(nullptr, screen);
    ShowWindow(g_overlay, SW_SHOWNOACTIVATE);
    SetWindowPos(g_overlay, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}

static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM wp, LPARAM lp) {
    switch (m) {
        case WM_TIMER: InvalidateRect(h, nullptr, FALSE); return 0;
        case WM_MOVE:
        case WM_SIZE: paintOverlay(); break;
        case WM_APP + 1: {  // a command from stdin
            auto* cmd = reinterpret_cast<std::string*>(lp);
            int a = 0, b = 0;
            if (*cmd == "min") ShowWindow(h, SW_MINIMIZE);
            else if (*cmd == "restore") ShowWindow(h, SW_RESTORE);
            else if (*cmd == "overlay on") { g_overlayOn = true; paintOverlay(); }
            else if (*cmd == "overlay off") { g_overlayOn = false; paintOverlay(); }
            else if (*cmd == "bars on") g_bars = true;
            else if (*cmd == "bars off") g_bars = false;
            else if (sscanf(cmd->c_str(), "resize %d %d", &a, &b) == 2) {
                RECT r{0, 0, a, b};
                AdjustWindowRect(&r, WS_OVERLAPPEDWINDOW, FALSE);
                SetWindowPos(h, nullptr, 0, 0, r.right - r.left, r.bottom - r.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
            } else if (*cmd == "quit") DestroyWindow(h);
            printf("done %s\n", cmd->c_str());
            fflush(stdout);
            delete cmd;
            return 0;
        }
        case WM_PAINT: {
            PAINTSTRUCT ps;
            HDC dc = BeginPaint(h, &ps);
            RECT cr;
            GetClientRect(h, &cr);
            const int w = cr.right, ht = cr.bottom;
            HDC mem = CreateCompatibleDC(dc);
            HBITMAP bmp = CreateCompatibleBitmap(dc, std::max(1, w), std::max(1, ht));
            HGDIOBJ old = SelectObject(mem, bmp);
            const double t = (GetTickCount64() - g_t0) / 1000.0;
            HBRUSH bg = CreateSolidBrush(RGB(60 + int(40 * std::sin(t)), 60, 90));
            FillRect(mem, &cr, bg);
            DeleteObject(bg);
            HBRUSH blue = CreateSolidBrush(RGB(0, 0, 255)), green = CreateSolidBrush(RGB(0, 255, 0)), white = CreateSolidBrush(RGB(255, 255, 255));
            RECT tl{0, 0, 80, 80}, bl{0, ht - 80, 80, ht};
            FillRect(mem, &tl, blue);
            FillRect(mem, &bl, green);
            const int x = int((t - std::floor(t)) * (w - 40));
            RECT bar{x, ht / 2 - 40, x + 40, ht / 2 + 40};
            FillRect(mem, &bar, white);
            DeleteObject(blue);
            DeleteObject(green);
            DeleteObject(white);
            if (g_bars) {
                const int bar_h = (ht - w * 9 / 16) / 2;
                RECT over{0, 0, w, bar_h}, under{0, ht - bar_h, w, ht};
                FillRect(mem, &over, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
                FillRect(mem, &under, static_cast<HBRUSH>(GetStockObject(BLACK_BRUSH)));
            }
            wchar_t text[64];
            swprintf(text, 64, L"t = %.2f s", t);
            SetBkMode(mem, TRANSPARENT);
            SetTextColor(mem, RGB(255, 255, 0));
            if (!g_bars) TextOutW(mem, 100, 10, text, int(wcslen(text)));
            BitBlt(dc, 0, 0, w, ht, mem, 0, 0, SRCCOPY);
            SelectObject(mem, old);
            DeleteObject(bmp);
            DeleteDC(mem);
            EndPaint(h, &ps);
            return 0;
        }
        case WM_DESTROY: PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(h, m, wp, lp);
}

static void makeTone(int hz, double amp, double secs) {
    const int rate = 48000, n = int(rate * secs);
    g_wav.resize(44 + size_t(n) * 4);
    auto u32 = [](char* p, uint32_t v) { memcpy(p, &v, 4); };
    auto u16 = [](char* p, uint16_t v) { memcpy(p, &v, 2); };
    char* b = g_wav.data();
    memcpy(b, "RIFF", 4); u32(b + 4, uint32_t(36 + n * 4)); memcpy(b + 8, "WAVEfmt ", 8); u32(b + 16, 16); u16(b + 20, 1); u16(b + 22, 2);
    u32(b + 24, rate); u32(b + 28, rate * 4); u16(b + 32, 4); u16(b + 34, 16); memcpy(b + 36, "data", 4); u32(b + 40, uint32_t(n * 4));
    auto* s = reinterpret_cast<int16_t*>(b + 44);
    for (int i = 0; i < n; ++i) s[i * 2] = s[i * 2 + 1] = int16_t(amp * 32767 * std::sin(2 * 3.14159265358979 * hz * i / rate));
}

int main(int argc, char** argv) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    int w = 960, h = 540, tone = 0, x = 80, y = 80;
    for (int i = 1; i < argc; ++i) {
        std::string a = argv[i];
        if (a == "--overlay") g_overlayOn = true;
        else if (a == "--tone" && i + 1 < argc) tone = atoi(argv[++i]);
        else if (a == "--size" && i + 1 < argc) sscanf(argv[++i], "%dx%d", &w, &h);
        else if (a == "--at" && i + 1 < argc) sscanf(argv[++i], "%d,%d", &x, &y);
    }
    g_t0 = GetTickCount64();
    HINSTANCE inst = GetModuleHandleW(nullptr);
    WNDCLASSW wc{};
    wc.lpfnWndProc = proc;
    wc.hInstance = inst;
    wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
    wc.lpszClassName = L"AuteurCaptureTest";
    RegisterClassW(&wc);
    WNDCLASSW oc{};
    oc.lpfnWndProc = DefWindowProcW;
    oc.hInstance = inst;
    oc.lpszClassName = L"AuteurCaptureTestOverlay";
    RegisterClassW(&oc);
    RECT r{0, 0, w, h};
    AdjustWindowRect(&r, WS_OVERLAPPEDWINDOW, FALSE);
    g_main = CreateWindowExW(0, L"AuteurCaptureTest", L"Auteur capture test", WS_OVERLAPPEDWINDOW, x, y, r.right - r.left, r.bottom - r.top,
                             nullptr, nullptr, inst, nullptr);
    // The same styles as ViceHook's overlay: layered, click-through, no activation, tool window, topmost, no owner.
    g_overlay = CreateWindowExW(WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST,
                                L"AuteurCaptureTestOverlay", L"overlay", WS_POPUP, 0, 0, 1, 1, nullptr, nullptr, inst, nullptr);
    ShowWindow(g_main, SW_SHOWNOACTIVATE);
    // Above the other windows (without taking the focus), so a second test window really covers the first.
    SetWindowPos(g_main, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    SetTimer(g_main, 1, 16, nullptr);
    paintOverlay();
    if (tone > 0) {
        makeTone(tone, 0.05, 1.0);  // quiet: about -26 dBFS
        PlaySoundA(g_wav.data(), nullptr, SND_MEMORY | SND_ASYNC | SND_LOOP | SND_NODEFAULT);
    }
    printf("ready pid=%lu hwnd=0x%llX overlay=0x%llX\n", GetCurrentProcessId(), (unsigned long long)(uintptr_t)g_main,
           (unsigned long long)(uintptr_t)g_overlay);
    fflush(stdout);
    std::thread([] {
        char line[256];
        while (fgets(line, sizeof line, stdin)) {
            std::string s = line;
            while (!s.empty() && (s.back() == '\n' || s.back() == '\r')) s.pop_back();
            PostMessageW(g_main, WM_APP + 1, 0, reinterpret_cast<LPARAM>(new std::string(s)));
        }
        PostMessageW(g_main, WM_APP + 1, 0, reinterpret_cast<LPARAM>(new std::string("quit")));
    }).detach();
    MSG msg;
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    PlaySoundA(nullptr, nullptr, 0);
    return 0;
}
