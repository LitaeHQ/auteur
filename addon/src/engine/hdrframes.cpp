// Auteur - HDR frames of the game's, on a computer whose screen is not an HDR one.
//
// With `hdr = on` the game draws HDR10 only when Windows says at the start that its screen is in HDR mode
// (IDXGIOutput6::GetDesc1); otherwise it draws SDR until it is started again. Windows itself takes an HDR10 picture on any
// screen and brings it down to what that can show. So one answer is all that is missing, and when the game is started with
// AUTEUR_HDR_FRAMES=on it gets that answer here, in its own process and nowhere else: no setting of Windows is touched, and
// a screen that is in HDR mode answers for itself.
//
// The second hook only listens: a swap chain does not tell which colour space it was given, and ten bits a colour alone do
// not say HDR. SetColorSpace1 notes it on the swap chain itself, where it outlives a reload of this addon.
//
// Without the variable nothing of this is done: no hook, no thread, no question to DXGI, until a client asks (frame.hdr).
//
// There is no thread of our own. ViceHook calls ViceHookOnLoad once this DLL is loaded, seconds before the game asks about
// its screen, and the unload handler before it takes a plugin's hooks and its code away; on a reload both on the same
// thread. So no hook can go in after the addon went.
#include "engine/hdrframes.h"
#include "runtime/runtime.h"

#include <d3d11.h>
#include <dxgi1_6.h>

#include <atomic>

namespace ks {
namespace {

// {6C1F6E0B-2E0F-4B0E-9B0A-4155544F4844}
const GUID kSpaceNote = {0x6c1f6e0b, 0x2e0f, 0x4b0e, {0x9b, 0x0a, 0x41, 0x55, 0x54, 0x4f, 0x48, 0x44}};

using DescFn = HRESULT(STDMETHODCALLTYPE*)(IDXGIOutput6*, DXGI_OUTPUT_DESC1*);
using SpaceFn = HRESULT(STDMETHODCALLTYPE*)(IDXGISwapChain3*, DXGI_COLOR_SPACE_TYPE);
DescFn o_desc = nullptr;
SpaceFn o_space = nullptr;
int g_descHook = 0, g_spaceHook = 0;
std::atomic<int> g_inside{0};
struct Inside { Inside() { ++g_inside; } ~Inside() { --g_inside; } };
bool g_wanted = false;  // AUTEUR_HDR_FRAMES
std::atomic<int> g_asked{0}, g_answered{0}, g_sets{0};
std::atomic<long> g_lastSpace{-1}, g_lastResult{0};  // as set while this addon watched
std::atomic<uint32_t> g_seen{0};                      // as noted on the swap chain of the last frame that was shared
char g_why[160] = "";

HRESULT STDMETHODCALLTYPE onDesc(IDXGIOutput6* self, DXGI_OUTPUT_DESC1* d) {
    Inside in;
    const HRESULT hr = o_desc(self, d);
    ++g_asked;
    if (FAILED(hr) || !d || d->ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020) return hr;
    ++g_answered;
    d->ColorSpace = DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020;
    d->BitsPerColor = 10;
    d->MinLuminance = 0.005f;  // an ordinary HDR screen, and the brightest the game draws by itself
    d->MaxLuminance = 1000;
    d->MaxFullFrameLuminance = 600;
    return hr;
}
HRESULT STDMETHODCALLTYPE onSpace(IDXGISwapChain3* self, DXGI_COLOR_SPACE_TYPE space) {
    Inside in;
    const HRESULT hr = o_space(self, space);
    ++g_sets;
    g_lastSpace = long(space);
    g_lastResult = hr;
    if (SUCCEEDED(hr)) {
        const uint32_t note = uint32_t(space) + 1;
        self->SetPrivateData(kSpaceNote, sizeof note, &note);
    }
    return hr;
}

FARPROC hostFn(const char* name) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    return vh ? GetProcAddress(vh, name) : nullptr;
}
// By name and not linked: the addon asks for nothing of DXGI in a game that has no use for this.
template <class F> F winFn(const wchar_t* dll, const char* name) {
    HMODULE m = LoadLibraryExW(dll, nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    return m ? reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(m, name))) : nullptr;
}
HRESULT factory(REFIID what, void** out) {
    static const auto make = winFn<decltype(&::CreateDXGIFactory1)>(L"dxgi.dll", "CreateDXGIFactory1");
    return make ? make(what, out) : E_NOINTERFACE;
}
template <class T> void drop(T*& p) { if (p) p->Release(); p = nullptr; }

// Whether a screen is in HDR mode, as Windows says; and the function that says so.
bool screenIsHdr(IDXGIFactory1* f, void** getDesc) {
    bool hdr = false;
    IDXGIAdapter1* a = nullptr;
    for (UINT i = 0; f->EnumAdapters1(i, &a) == S_OK; ++i) {
        IDXGIOutput* o = nullptr;
        for (UINT j = 0; a->EnumOutputs(j, &o) == S_OK; ++j) {
            IDXGIOutput6* o6 = nullptr;
            DXGI_OUTPUT_DESC1 d{};
            if (SUCCEEDED(o->QueryInterface(IID_PPV_ARGS(&o6)))) {
                if (getDesc) *getDesc = (*reinterpret_cast<void***>(o6))[27];
                const HRESULT hr = o_desc ? o_desc(o6, &d) : o6->GetDesc1(&d);
                hdr |= SUCCEEDED(hr) && d.ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020;
            }
            drop(o6);
            drop(o);
        }
        drop(a);
    }
    return hdr;
}

// SetColorSpace1, from a swap chain of our own that has no window and draws nothing, on Windows' software device.
void* setSpaceAddress() {
    void* at = nullptr;
    ID3D11Device* dev = nullptr;
    IDXGIFactory2* f = nullptr;
    IDXGISwapChain1* s = nullptr;
    IDXGISwapChain3* s3 = nullptr;
    DXGI_SWAP_CHAIN_DESC1 d{};
    d.Width = d.Height = 16;
    d.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    d.SampleDesc = {1, 0};
    d.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
    d.BufferCount = 2;
    d.SwapEffect = DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL;
    const auto device = winFn<PFN_D3D11_CREATE_DEVICE>(L"d3d11.dll", "D3D11CreateDevice");
    if (device && SUCCEEDED(device(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION, &dev, nullptr, nullptr)) &&
        SUCCEEDED(factory(IID_PPV_ARGS(&f))) && SUCCEEDED(f->CreateSwapChainForComposition(dev, &d, nullptr, &s)) &&
        SUCCEEDED(s->QueryInterface(IID_PPV_ARGS(&s3)))) at = (*reinterpret_cast<void***>(s3))[38];
    drop(s3);
    drop(s);
    drop(f);
    drop(dev);
    return at;
}
bool inDxgi(void* f) {
    HMODULE m = nullptr;
    return f && GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, static_cast<LPCWSTR>(f), &m) && m == GetModuleHandleW(L"dxgi.dll");
}

HMODULE self() {
    HMODULE me = nullptr;
    GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, reinterpret_cast<LPCWSTR>(&onDesc), &me);
    return me;
}

// Before the addon's code goes: the hooks are taken out, and whoever is still in one is let through.
void stop() {
    using RemoveFn = BOOL (*)(int);
    const auto f = reinterpret_cast<RemoveFn>(reinterpret_cast<void*>(hostFn("hookRemove")));
    if (!f || !(g_descHook || g_spaceHook)) return;
    if (g_descHook) f(g_descHook);
    if (g_spaceHook) f(g_spaceHook);
    g_descHook = g_spaceHook = 0;
    Sleep(30);  // for a thread at the first or last instructions of a detour, where it is not counted
    for (const uint64_t until = GetTickCount64() + 2000; g_inside && GetTickCount64() < until;) Sleep(1);  // the game stands still meanwhile
    if (!g_inside) { Sleep(10); return; }
    // Windows does not answer that thread. It must find our code when it comes back: this DLL then stays until the game ends.
    HMODULE kept = nullptr;
    GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN, reinterpret_cast<LPCWSTR>(&onDesc), &kept);
}

void start() {
    using InstallFn = int (*)(HMODULE, void*, void*, void**, const void*, int);
    using UnloadFn = void (*)(HMODULE, void (*)());
    const auto install = reinterpret_cast<InstallFn>(reinterpret_cast<void*>(hostFn("hookInstall")));
    const auto unload = reinterpret_cast<UnloadFn>(reinterpret_cast<void*>(hostFn("unloadHandlerRegister")));
    IDXGIFactory1* f = nullptr;
    void* desc = nullptr;
    if (!install || !unload) { strcpy_s(g_why, "this ViceHook makes no hooks for plugins, or does not say when it unloads one: a newer one does"); return; }
    if (FAILED(factory(IID_PPV_ARGS(&f)))) { strcpy_s(g_why, "Windows gave no list of screens"); return; }
    screenIsHdr(f, &desc);
    drop(f);
    unload(self(), stop);
    void* const set = setSpaceAddress();
    if (inDxgi(set)) g_spaceHook = install(self(), set, reinterpret_cast<void*>(&onSpace), reinterpret_cast<void**>(&o_space), nullptr, 0);
    if (!g_spaceHook) strcpy_s(g_why, "the game's colour space cannot be watched");
    if (inDxgi(desc)) g_descHook = install(self(), desc, reinterpret_cast<void*>(&onDesc), reinterpret_cast<void**>(&o_desc), nullptr, 0);
    if (!g_descHook) strcpy_s(g_why, "the question about the screen could not be hooked");
}

bool available(std::string* why) {
    if (simAdapter() || hostFn("hookInstall")) return true;
    if (why) *why = "this ViceHook makes no hooks for plugins (0.12.0 or newer does)";
    return false;
}

// What Windows says of the screens, what the game was told, and what it then did.
Json opHdr(const Json&, int, uint64_t, std::string&) {
    if (simAdapter()) return envelope("unsupported", "engine.hdrframes", "", {}, {}, {}, "the simulator draws nothing");
    IDXGIFactory1* f = nullptr;
    const bool known = SUCCEEDED(factory(IID_PPV_ARGS(&f)));
    const bool screen = known && screenIsHdr(f, nullptr);
    drop(f);
    // After a reload of the addon the game does not set it again: the note on its swap chain says it.
    const long space = g_lastSpace >= 0 || !g_seen ? g_lastSpace.load() : long(g_seen) - 1;
    Json v = Json::object().set("screen", known ? Json(screen) : Json()).set("wanted", g_wanted).set("answering", g_descHook != 0).set("watching", g_spaceHook != 0)
                 .set("asked", double(g_asked)).set("answered", double(g_answered)).set("colourSpacesSet", double(g_sets))
                 .set("lastColourSpace", double(space)).set("lastResult", double(g_lastResult));
    if (g_why[0]) v.set("why", std::string(g_why));
    return envelope("verified", "engine.hdrframes", "", std::move(v), Json::object().set("method", "Windows was asked about its screens now"));
}

const OpModule kHdr{"engine.hdrframes", available, {
    {"frame.hdr", opHdr, "", "Windows is asked about its screens", false},
}, {nullptr, nullptr, stop}};

}  // namespace

uint32_t hdrFramesSpace(void* swapChain) {
    uint32_t note = 0;
    UINT size = sizeof note;
    if (!swapChain || FAILED(static_cast<IDXGIObject*>(swapChain)->GetPrivateData(kSpaceNote, &size, &note)) || size != sizeof note) note = 0;
    g_seen = note;
    return note;
}

}  // namespace ks

namespace ks { void soundSilentStart(); }  // ownoutput.h

// ViceHook calls it when it has loaded this plugin, outside the loader lock.
extern "C" __declspec(dllexport) void ViceHookOnLoad() {
    wchar_t v[8] = L"";
    const DWORD n = GetEnvironmentVariableW(L"AUTEUR_HDR_FRAMES", v, 8);
    ks::g_wanted = n > 0 && n < 8 && (!_wcsicmp(v, L"on") || !wcscmp(v, L"1"));
    if (ks::g_wanted) ks::start();
    ks::soundSilentStart();
}
