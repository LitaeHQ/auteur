// Stand-ins for tools/tests/hdrframes.test.mjs, around the real addon/src/engine/hdrframes.cpp. Built three times:
//   VICEHOOK  a ViceHook.dll that keeps upstream/vicehook/src/core.cpp's order: a plugin is loaded, then its ViceHookOnLoad
//             is called; on a reload its unload handlers run, its hooks are dropped, and the DLL is let go
//   ADDON     the addon: what hdrframes.cpp needs of the runtime, and the pipe server, the reload on request and the
//             DllMain of addon/src/auteur.cpp, which the test cuts out of that file (pipes.inc)
//   neither   the game: it asks Windows about its screen, with the addon coming and going. DXGI is loaded only by it.
#include <windows.h>
#if defined VICEHOOK
#include <MinHook.h>
#include <atomic>
#include <mutex>
#include <vector>
#define OUT extern "C" __declspec(dllexport)
struct Hook { int id; HMODULE m; void* t; };
std::recursive_mutex g_l;
std::vector<Hook> g_hooks;
std::vector<std::pair<HMODULE, void (*)()>> g_unload;
int g_next = 1;
// Windows answers a hooked call only after this long (-1: when the test says so, however slow the computer is): `original` leads through here. (Slow inside the call, so past the hook's trampoline.)
std::atomic<int> g_slowMs{0}, g_waiting{0};
using Fn = HRESULT(STDMETHODCALLTYPE*)(void*, void*);
Fn g_real[2];
template <int N> HRESULT STDMETHODCALLTYPE slow(void* a, void* b) { const HRESULT hr = g_real[N](a, b); if (g_slowMs) { ++g_waiting; if (g_slowMs > 0) Sleep(g_slowMs); else while (g_slowMs) Sleep(5); --g_waiting; } return hr; }
OUT int hookInstall(HMODULE m, void* t, void* d, void** o, const void*, int) {
    std::lock_guard<std::recursive_mutex> k(g_l);
    MH_Initialize();
    for (auto& h : g_hooks) if (h.t == t) return 0;
    void* real = nullptr;
    if (g_hooks.size() > 1 || MH_CreateHook(t, d, &real) != MH_OK) return 0;
    const size_t n = g_hooks.size();
    g_real[n] = reinterpret_cast<Fn>(real);
    *o = reinterpret_cast<void*>(n ? &slow<1> : &slow<0>);
    if (MH_EnableHook(t) != MH_OK) return 0;
    g_hooks.push_back({g_next++, m, t});
    return g_hooks.back().id;
}
static void out(size_t i) { MH_DisableHook(g_hooks[i].t); g_hooks.erase(g_hooks.begin() + i); }
OUT BOOL hookRemove(int id) {
    std::lock_guard<std::recursive_mutex> k(g_l);
    for (size_t i = 0; i < g_hooks.size(); ++i) if (g_hooks[i].id == id) { MH_RemoveHook(g_hooks[i].t); out(i); return TRUE; }
    return FALSE;
}
OUT void unloadHandlerRegister(HMODULE m, void (*f)()) { g_unload.push_back({m, f}); }
std::atomic<bool> g_asked{false};
std::atomic<int> g_pipes{0}, g_badCloses{0};
OUT void requestPluginReload() { g_asked = true; }
OUT bool reloadAsked() { return g_asked.exchange(false); }
OUT void countPipe(int n, int bad) { g_pipes += n; g_badCloses += bad; }
OUT int pipesOpen() { return g_badCloses ? -1 : g_pipes.load(); }
OUT int hooks() { std::lock_guard<std::recursive_mutex> k(g_l); return int(g_hooks.size()); }
OUT void slowly(int ms) { g_slowMs = ms; }
OUT int waiting() { return g_waiting; }
OUT HMODULE load(const wchar_t* path) {
    HMODULE m = LoadLibraryW(path);
    if (m) if (auto f = GetProcAddress(m, "ViceHookOnLoad")) reinterpret_cast<void (*)()>(f)();
    return m;
}
OUT void unload(HMODULE m) {
    for (size_t i = 0; i < g_unload.size();) if (g_unload[i].first == m) { auto f = g_unload[i].second; g_unload.erase(g_unload.begin() + i); f(); } else ++i;
    { std::lock_guard<std::recursive_mutex> k(g_l); for (size_t i = 0; i < g_hooks.size();) if (g_hooks[i].m == m) { MH_RemoveHook(g_hooks[i].t); out(i); } else ++i; }
    FreeLibrary(m);
}
#elif defined ADDON
#include "engine/hdrframes.h"
#include "runtime/runtime.h"
namespace ks {
Json envelope(const std::string&, const std::string&, const std::string&, Json value, Json, std::vector<std::string>, const std::string&) { return value; }
static void (*g_shutdown)() = nullptr;
OpModule::OpModule(const char*, bool (*)(std::string*), std::initializer_list<OpInfo>, OpHooks h) { g_shutdown = h.shutdown; }
const SimAdapterV1* simAdapter() { return nullptr; }
void soundSilentStart() {}
}
#ifdef BEFORE  // as it was: a thread from DllMain
BOOL APIENTRY DllMain(HMODULE m, DWORD r, LPVOID) { if (r == DLL_PROCESS_ATTACH) ks::hdrFramesStart(m); return TRUE; }
#else
#include <algorithm>
#include <deque>
#include <string>
namespace ks {
void runtimeOnClientDisconnect(int, uint64_t) {}
void runtimeShutdown() { if (g_shutdown) g_shutdown(); }
static bool soundCopy(HMODULE) { return false; }
}
static void count(int n, int bad) { reinterpret_cast<void (*)(int, int)>(GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), "countPipe"))(n, bad); }
template <class... A> static HANDLE openCounted(A... a) { HANDLE h = CreateNamedPipeW(a...); if (h != INVALID_HANDLE_VALUE) count(1, 0); return h; }
// The pause gives a client that heard its pipe go the time to come back before the next one is closed.
static BOOL closeCounted(HANDLE h) { const BOOL ok = CloseHandle(h); count(-1, !ok); Sleep(30); return ok; }
struct Told { uint64_t seq; double wallMs; };
static std::deque<Told> g_notices;
static uint64_t g_noticeSeq = 0;
static double wallNowMs() { return 0; }
static bool g_reload = false, g_runtimeStarted = true, g_keysWatched = false;
static HMODULE g_module = nullptr;
static HANDLE g_journal = INVALID_HANDLE_VALUE;
static void endAllJobs() {}
static void markerClose() {}
#define CreateNamedPipeW openCounted
#define CloseHandle closeCounted
#define scriptRegister(...) ((void)0)
#define scriptUnregister(...) ((void)0)
#define keyboardHandlerUnregister(...) ((void)0)
#include "pipes.inc"
// One frame of the script: every line is answered with the name of this DLL.
extern "C" __declspec(dllexport) void tick() {
    char name[MAX_PATH] = "";
    GetModuleFileNameA(g_module, name, MAX_PATH);
    for (Conn& c : g_conns) {
        pollConn(c);
        for (size_t nl; c.connected && (nl = c.in.find('\n', c.inPos)) != std::string::npos; c.inPos = nl + 1) {
            if (c.in.compare(c.inPos, 6, "reload") == 0) { g_reload = true; c.out += "reloading\n"; }
            else c.out += std::string(strrchr(name, '\\') + 1) + "\n";
        }
        flushConn(c);
    }
    onReload();
}
#endif
#else
#include <dxgi1_6.h>
#include <tlhelp32.h>
#include <atomic>
#include <cstdio>
#include <string>
#include <thread>
static int threads() {
    HANDLE s = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
    THREADENTRY32 e{sizeof e};
    int n = 0;
    for (BOOL ok = Thread32First(s, &e); ok; ok = Thread32Next(s, &e)) n += e.th32OwnerProcessID == GetCurrentProcessId();
    CloseHandle(s);
    return n;
}
static int space() {  // of the first screen, -1 without one
    static const auto make = reinterpret_cast<HRESULT(WINAPI*)(REFIID, void**)>(GetProcAddress(LoadLibraryW(L"dxgi.dll"), "CreateDXGIFactory1"));
    IDXGIFactory1* f = nullptr;
    IDXGIAdapter1* a = nullptr;
    make(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&f));
    int got = -1;
    for (UINT i = 0; got < 0 && f->EnumAdapters1(i, &a) == S_OK; ++i) {
        IDXGIOutput* o = nullptr;
        if (a->EnumOutputs(0, &o) == S_OK) {
            IDXGIOutput6* o6 = nullptr;
            DXGI_OUTPUT_DESC1 d{};
            if (SUCCEEDED(o->QueryInterface(__uuidof(IDXGIOutput6), reinterpret_cast<void**>(&o6))) && SUCCEEDED(o6->GetDesc1(&d))) got = int(d.ColorSpace);
            if (o6) o6->Release();
            o->Release();
        }
        a->Release();
    }
    f->Release();
    return got;
}
// A client, on a thread of its own: like the bridge it writes a line and waits for the answer.
static std::wstring g_pipe;
static HANDLE enter() { return CreateFileW(g_pipe.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, 0, nullptr); }
static bool say(HANDLE h, const char* s) { DWORD n = 0; return WriteFile(h, s, DWORD(strlen(s)), &n, nullptr); }
static std::string hear(HANDLE h) {  // a line; empty: the pipe is gone
    std::string s;
    char c = 0;
    for (DWORD n = 0; ReadFile(h, &c, 1, &n, nullptr) && n == 1;) { if (c == '\n') return s; s += c; }
    return {};
}
template <class F> static bool within(int ms, F f) {
    for (const uint64_t until = GetTickCount64() + ms; !f(); Sleep(2)) if (GetTickCount64() > until) return false;
    return true;
}
#define NEED(x) do { if (!(x)) { printf("not so (line %d): %s\n", __LINE__, #x); return 1; } } while (0)
int main(int, char** v) {
    setvbuf(stdout, nullptr, _IONBF, 0);
    const std::string what = v[1];
    if (what != "off") SetEnvironmentVariableW(L"AUTEUR_HDR_FRAMES", L"on");
    HMODULE vh = LoadLibraryW(L"ViceHook.dll");
    const auto hooks = reinterpret_cast<int (*)()>(GetProcAddress(vh, "hooks"));
    const auto load = reinterpret_cast<HMODULE (*)(const wchar_t*)>(GetProcAddress(vh, "load"));
    const auto unload = reinterpret_cast<void (*)(HMODULE)>(GetProcAddress(vh, "unload"));
    const auto slowly = reinterpret_cast<void (*)(int)>(GetProcAddress(vh, "slowly"));
    const auto waiting = reinterpret_cast<int (*)()>(GetProcAddress(vh, "waiting"));
    const auto gone = [] { return !GetModuleHandleW(L"addon.dll"); };
    if (what == "off") {
        const int before = threads();
        HMODULE m = load(L"addon.dll");
        for (int i = 0; i < 20; ++i) { NEED(threads() <= before); NEED(!hooks() && !GetModuleHandleW(L"dxgi.dll") && !GetModuleHandleW(L"d3d11.dll")); Sleep(50); }
        unload(m);
        NEED(gone());
        return 0;
    }
    const int real = space();
    if (real < 0) return printf("no screen here\n"), 77;
    if (what == "early") {
        // An addon that is taken away the moment it is loaded, and one that had time: the same must be left, nothing.
        for (int i = 0; i < 6; ++i) {
            HMODULE m = load(L"addon.dll");
            Sleep(i * 40);
            unload(m);
            for (int k = 0; k < 500 && !gone(); ++k) Sleep(10);
            NEED(gone());
            NEED(hooks() == 0);
            NEED(space() == real);
        }
    } else if (what == "answers") {
        for (int i = 0; i < 3; ++i) {
            HMODULE m = load(L"addon.dll");
            NEED(hooks() == 2);
            NEED(space() == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020);
            unload(m);
            NEED(gone() && hooks() == 0 && space() == real);
        }
    } else if (what == "slow" || what == "stuck") {
        // The addon goes while Windows still answers a hooked call: after one second, or not before the unload gave up waiting.
        HMODULE m = load(L"addon.dll");
        slowly(what == "slow" ? 1000 : -1);
        int got = -2;
        std::thread game([&] { got = space(); });
        for (int i = 0; i < 3000 && !waiting(); ++i) Sleep(5);
        const bool inside = waiting() > 0;
        unload(m);
        const bool went = gone();
        slowly(0);
        game.join();
        NEED(inside);
        NEED(went == (what == "slow"));  // the one whose code is still needed stays
        NEED(got == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020);
        NEED(hooks() == 0 && space() == real);
    } else if (what == "clients" || what == "asked") {
        // The addon goes while Windows takes 3 s or more to answer, longer than the unload waits, so its DLL stays. One client is
        // connected, another comes meanwhile. "asked": the first one asked for the reload, and reads the answer late.
        const bool ask = what == "asked";
        g_pipe = L"\\\\.\\pipe\\auteur-test-" + std::to_wstring(GetCurrentProcessId());
        SetEnvironmentVariableW(L"AUTEUR_PIPE", g_pipe.c_str());
        const auto reloadAsked = reinterpret_cast<bool (*)()>(GetProcAddress(vh, "reloadAsked"));
        const auto pipesOpen = reinterpret_cast<int (*)()>(GetProcAddress(vh, "pipesOpen"));
        static std::string first, answer, second;
        static std::atomic<int> step{0};
        static std::atomic<uint64_t> lost{0};
        static std::atomic<bool> go{false}, met{false};
        HMODULE m = load(L"addon.dll");
        auto tick = reinterpret_cast<void (*)()>(GetProcAddress(m, "tick"));
        tick();
        std::thread([ask] {
            HANDLE h = enter();
            say(h, "hello\n");
            first = hear(h);
            step = 1;
            while (!go) Sleep(1);
            if (ask) { say(h, "reload\n"); Sleep(400); answer = hear(h); }
            hear(h);
            lost = GetTickCount64();
            Sleep(INFINITE);  // it never closes its end
        }).detach();
        NEED(within(5000, [&] { tick(); return step == 1; }));
        NEED(first == "addon.dll");
        slowly(-1);
        static int got = -2;
        std::thread game([&] { got = space(); });
        game.detach();
        NEED(within(15000, [&] { return waiting() > 0; }));
        std::thread([] {
            while (!lost) Sleep(1);
            while (second.empty()) {
                HANDLE h = enter();
                if (h == INVALID_HANDLE_VALUE) { Sleep(5); continue; }
                say(h, "hello\n");
                second = hear(h);
                if (second.empty()) second = "nobody";
            }
            met = true;
        }).detach();
        go = true;
        if (ask) NEED(within(5000, [&] { tick(); return reloadAsked(); }));
        else Sleep(50);
        const uint64_t called = GetTickCount64();
        unload(m);
        const uint64_t after = GetTickCount64();
        NEED(!gone());  // its DLL stayed: this is the case that is meant
        NEED(within(1000, [&] { return lost != 0; }));
        if (ask) NEED(answer == "reloading");
        printf("the unload took %d ms, the client heard of it %d ms before that ended\n", int(after - called), int(int64_t(after - lost)));
        if (!ask) NEED(int64_t(after - lost) >= 1000);  // at once, not after the wait
        NEED(!met && pipesOpen() == 0);
        HMODULE m2 = load(L"addon2.dll");
        tick = reinterpret_cast<void (*)()>(GetProcAddress(m2, "tick"));
        NEED(within(5000, [&] { tick(); return met.load(); }));
        NEED(second == "addon2.dll");
        NEED(got == -2);  // Windows still has not answered
        while (GetTickCount64() - called < 3000) Sleep(5);
        slowly(0);
        NEED(within(10000, [&] { return got != -2; }));
        NEED(got == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020);
        unload(m2);
        NEED(!GetModuleHandleW(L"addon2.dll") && hooks() == 0 && space() == real);
        NEED(pipesOpen() == 0);  // each closed once: the handler and DLL_PROCESS_DETACH both ran for this one
    } else return printf("no such case\n"), 2;
    return 0;
}
#endif
