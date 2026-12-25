// A stand-in game around the addon's own sound output (addon/src/engine/ownoutput*.cpp): it makes the calls the game's code
// makes, in its order, looks for an output every 100 ms while it has none, and mixes a tone. XAudio2 is Windows' own.
// Windows' answer about outputs is made here too ("nothing", or an output that only counts who asks), so that this computer's
// own outputs play no part and nothing can be heard. Built and run by tools/tests/ownoutput.test.mjs, one case a run.
#include "soundtap.h"

#include <windows.h>
#include <MinHook.h>
#include <audioclient.h>
#include <mmdeviceapi.h>
#include <spatialaudioclient.h>
#include <xaudio2.h>

#include <atomic>
#include <cmath>
#include <cstdio>
#include <string>
#include <thread>
#include <vector>
#pragma comment(lib, "ole32.lib")

// ---- Windows, as far as outputs go: none, or the one of ownoutput_windows.cpp ------------------------------------------
std::atomic<bool> realOutput{false};
std::atomic<int> slowMs{0}, asking{0};
thread_local std::atomic<int>* counts = nullptr;  // where a thread of the test's own counts itself while Windows keeps it waiting
void keepWaiting() {
    if (const int ms = slowMs) { auto& n = counts ? *counts : asking; ++n; Sleep(ms); --n; }
}
HMODULE win = nullptr;
template <class F> F winFn(const char* name) { return reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(win, name))); }
struct NoList : IMMDeviceCollection {
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID, void** o) override { *o = this; return S_OK; }
    ULONG STDMETHODCALLTYPE AddRef() override { return 2; }
    ULONG STDMETHODCALLTYPE Release() override { return 1; }
    HRESULT STDMETHODCALLTYPE GetCount(UINT* n) override { *n = 0; return S_OK; }
    HRESULT STDMETHODCALLTYPE Item(UINT, IMMDevice** d) override { *d = nullptr; return E_INVALIDARG; }
} noList;
constexpr HRESULT kNone = HRESULT_FROM_WIN32(ERROR_NOT_FOUND);
HRESULT STDMETHODCALLTYPE winDefault(void*, EDataFlow, ERole, IMMDevice** d) {
    keepWaiting();
    *d = realOutput ? winFn<IMMDevice* (*)()>("winDevice")() : nullptr;
    return *d ? S_OK : kNone;
}
HRESULT STDMETHODCALLTYPE winList(void*, EDataFlow, DWORD, IMMDeviceCollection** c) {
    keepWaiting();
    *c = realOutput ? winFn<IMMDeviceCollection* (*)()>("winDevices")() : nullptr;
    if (!*c) *c = &noList;
    return S_OK;
}
HRESULT STDMETHODCALLTYPE winById(void* self, LPCWSTR id, IMMDevice** d) {
    if (!wcscmp(id, winFn<const wchar_t* (*)()>("winId")())) return winDefault(self, eRender, eConsole, d);
    *d = nullptr;
    return kNone;
}
HRESULT STDAPICALLTYPE winOpen(LPCWSTR, REFIID what, PROPVARIANT*, IActivateAudioInterfaceCompletionHandler* tell, IActivateAudioInterfaceAsyncOperation** out) {
    return realOutput ? winFn<HRESULT (*)(REFIID, IActivateAudioInterfaceCompletionHandler*, IActivateAudioInterfaceAsyncOperation**)>("winActivate")(what, tell, out) : kNone;
}
void plug(bool in) {
    if (in) winFn<void (*)(bool)>("winPlug")(true), realOutput = true;
    else realOutput = false, winFn<void (*)(bool)>("winPlug")(false);
}
uint64_t realPasses() { return winFn<uint64_t (*)()>("winPasses")(); }
void standInWindows() {
    win = LoadLibraryW(L"windows.dll");
    IMMDeviceEnumerator* e = nullptr;
    CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&e));
    void **vt = *reinterpret_cast<void***>(e), *was;
    MH_Initialize();
    MH_CreateHook(vt[4], reinterpret_cast<void*>(&winDefault), &was);
    MH_CreateHook(vt[3], reinterpret_cast<void*>(&winList), &was);
    MH_CreateHook(vt[5], reinterpret_cast<void*>(&winById), &was);
    MH_CreateHook(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"mmdevapi.dll"), "ActivateAudioInterfaceAsync")), reinterpret_cast<void*>(&winOpen), &was);
    MH_EnableHook(MH_ALL_HOOKS);
    e->Release();
}

// What the game keeps of it: the mute goes on when it sees no output at all, and off only when it began without one.
struct Kept { struct Manager { uint8_t pad[64]; std::atomic<uint8_t> muted; } * manager; std::atomic<uint8_t> beganSilent; } kept;
Kept::Manager manager{};
struct Told { uint8_t* base; uint64_t at[3]; } told{reinterpret_cast<uint8_t*>(&kept), {offsetof(Kept, manager), offsetof(Kept, beganSilent), offsetof(Kept::Manager, muted)}};
extern "C" __declspec(dllexport) const Told* whereSoundIs() { return &told; }

// ---- the game ----------------------------------------------------------------------------------------------------------
struct Game {
    std::atomic<bool> quit{false}, playing{false}, chance{false}, lazy{false};
    std::atomic<int> starts{0}, passes{0}, errors{0}, late{0};
    std::thread thread;
    void run() {
        CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        while (!quit) { once(); playing = false; Sleep(100); }
        CoUninitialize();
    }
    // One output from its beginning to the first error, as at title+0x43aea20, +0x1e7f580 and +0x43ae310.
    void once() {
        IMMDeviceEnumerator* e = nullptr; IMMDeviceCollection* all = nullptr; IMMDevice* d = nullptr; UINT n = 0;
        ISpatialAudioClient* c = nullptr; ISpatialAudioObjectRenderStream* s = nullptr; HANDLE ev = CreateEventW(nullptr, FALSE, FALSE, nullptr);
        std::vector<ISpatialAudioObject*> o(2, nullptr);
        const AudioObjectType side[2] = {AudioObjectType_FrontLeft, AudioObjectType_FrontRight};
        const auto open = [&] {
            if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&e)))) return false;
            if (FAILED(e->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &all)) || FAILED(all->GetCount(&n))) return false;
            if (!n) return manager.muted = 1, false;
            if (FAILED(e->GetDefaultAudioEndpoint(eRender, eConsole, &d))) return false;
            LPWSTR id = nullptr; if (SUCCEEDED(d->GetId(&id))) CoTaskMemFree(id);
            IAudioClient* m = nullptr; if (SUCCEEDED(d->Activate(__uuidof(IAudioClient), 1, nullptr, reinterpret_cast<void**>(&m)))) { WAVEFORMATEX* f = nullptr; m->GetMixFormat(&f); CoTaskMemFree(f); m->Release(); }
            if (FAILED(d->Activate(__uuidof(ISpatialAudioClient), 1, nullptr, reinterpret_cast<void**>(&c)))) return false;
            IAudioFormatEnumerator* fe = nullptr; UINT32 fn = 0; WAVEFORMATEX* f = nullptr;
            if (FAILED(c->GetSupportedAudioObjectFormatEnumerator(&fe)) || FAILED(fe->GetCount(&fn)) || !fn || FAILED(fe->GetFormat(0, &f)) || FAILED(c->IsAudioObjectFormatSupported(f))) return false;
            for (int k = 1; k <= 17; ++k) { float x, y, z; c->GetStaticObjectPosition(AudioObjectType(1 << k), &x, &y, &z); }
            SpatialAudioObjectRenderStreamActivationParams p{f, AudioObjectType(side[0] | side[1]), 0, 0, AudioCategory_GameEffects, ev, nullptr};
            PROPVARIANT v{}; v.vt = VT_BLOB; v.blob.cbSize = sizeof p; v.blob.pBlobData = reinterpret_cast<BYTE*>(&p);
            return c->ActivateSpatialAudioStream(&v, __uuidof(ISpatialAudioObjectRenderStream), reinterpret_cast<void**>(&s)) == S_OK && SUCCEEDED(s->Start());
        };
        if (open()) {
            ++starts;
            if (kept.beganSilent) manager.muted = 0, kept.beganSilent = 0;
            playing = true;
            double at = 0;
            for (bool bad = false; !bad && !quit;) {
                if (WaitForSingleObject(ev, 101) != WAIT_OBJECT_0) { if (++late > 4) break; continue; }
                UINT32 dyn, frames;
                if (FAILED(s->BeginUpdatingAudioObjects(&dyn, &frames))) { ++errors; break; }
                for (int k = 0; k < 2; ++k) {
                    if (!o[k] && FAILED(s->ActivateSpatialAudioObject(side[k], &o[k]))) { bad = true; break; }
                    BYTE* b; UINT32 z;
                    if (FAILED(o[k]->GetBuffer(&b, &z))) { bad = true; break; }
                    for (UINT32 i = 0; i < z / 4; ++i) reinterpret_cast<float*>(b)[i] = k || manager.muted ? 0.0f : float(0.25 * std::sin(6.283185307 * 440 * (at + i) / 48000));
                    if (chance && rand() % 5 == 0) { o[k]->SetEndOfStream(z / 4); o[k]->Release(); o[k] = nullptr; }  // let go in its pass
                }
                at += frames;
                if (lazy && passes % 10 == 0) Sleep(45);  // held up, as on a computer with no processor to spare
                if (FAILED(s->EndUpdatingAudioObjects())) bad = true;
                if (bad) ++errors;
                ++passes;
            }
            s->Stop();
        }
        // The stream first and its objects after it, or the other way round.
        if (rand() % 2) { for (auto*& x : o) if (x) x->Release(), x = nullptr; }
        if (s) s->Release();
        for (auto* x : o) if (x) x->Release();
        if (c) c->Release();
        if (d) d->Release();
        if (all) all->Release();
        if (e) e->Release();
        CloseHandle(ev);
    }
    void begin() { thread = std::thread([this] { run(); }); }
    void end() { quit = true; thread.join(); }
};

// ---- XAudio2, as ViceHook uses it --------------------------------------------------------------------------------------
struct Player {
    IXAudio2* x = nullptr; IXAudio2MasteringVoice* m = nullptr; IXAudio2SourceVoice* v = nullptr; std::vector<float> pcm;
    HRESULT open() {
        const auto make = reinterpret_cast<HRESULT(WINAPI*)(IXAudio2**, UINT32, XAUDIO2_PROCESSOR)>(GetProcAddress(LoadLibraryW(L"xaudio2_9.dll"), "XAudio2Create"));
        if (HRESULT hr = make(&x, 0, XAUDIO2_DEFAULT_PROCESSOR); FAILED(hr)) return hr;
        const HRESULT hr = x->CreateMasteringVoice(&m);
        if (FAILED(hr)) x->Release(), x = nullptr;
        return hr;
    }
    HRESULT play(double hz) {
        if (!x) return printf("       no XAudio2\n"), E_FAIL;
        WAVEFORMATEX f{WAVE_FORMAT_IEEE_FLOAT, 2, 48000, 384000, 8, 32, 0};
        pcm.resize(96000);
        for (int i = 0; i < 48000; ++i) pcm[i * 2] = pcm[i * 2 + 1] = float(0.25 * std::sin(6.283185307 * hz * i / 48000));
        HRESULT hr = x->CreateSourceVoice(&v, &f);
        XAUDIO2_BUFFER b{}; b.AudioBytes = UINT32(pcm.size() * 4); b.pAudioData = reinterpret_cast<BYTE*>(pcm.data()); b.LoopCount = XAUDIO2_LOOP_INFINITE;
        if (SUCCEEDED(hr)) hr = v->SubmitSourceBuffer(&b);
        return SUCCEEDED(hr) ? v->Start(0) : hr;
    }
    uint64_t played() { XAUDIO2_VOICE_STATE s{}; if (v) v->GetState(&s, 0); return s.SamplesPlayed; }
};

// ---- the cases ---------------------------------------------------------------------------------------------------------
HMODULE addon = nullptr;
std::string ask(int what, int client = 1) {
    char out[900] = "";
    reinterpret_cast<void (*)(int, int, char*, int)>(reinterpret_cast<void*>(GetProcAddress(addon, "ask")))(what, client, out, sizeof out);
    return out;
}
void leaves(int client) { reinterpret_cast<void (*)(int)>(reinterpret_cast<void*>(GetProcAddress(addon, "leaves")))(client); }
double number(const std::string& answer, const char* key) { const size_t i = answer.find(std::string(" ") + key + "="); return i == std::string::npos ? -1 : atof(answer.c_str() + i + strlen(key) + 2); }
bool says(const std::string& answer, const char* words) { return answer.find(words) != std::string::npos; }
// A clock of the test's own beside what is measured, in passes of 10 ms.
double clock10() { LARGE_INTEGER f, c; QueryPerformanceFrequency(&f); QueryPerformanceCounter(&c); return double(c.QuadPart) / f.QuadPart * 100; }
bool load() { return (addon = LoadLibraryW(L"addon.dll")) != nullptr; }
template <class F> bool within(int ms, F f) { for (int i = 0; i < ms / 5; ++i) { if (f()) return true; Sleep(5); } return f(); }
const SoundTapHeader* rings() {
    static const SoundTapHeader* h = nullptr;
    if (!h) if (HANDLE m = OpenFileMappingW(FILE_MAP_READ, FALSE, (L"Local\\AuteurSound-" + std::to_wstring(GetCurrentProcessId())).c_str())) h = static_cast<const SoundTapHeader*>(MapViewOfFile(m, FILE_MAP_READ, 0, 0, sizeof(SoundTapHeader)));
    return h;
}
const SoundTapStream* ring(uint32_t kind) {
    const SoundTapStream* best = nullptr;
    if (rings()) for (auto& s : rings()->stream) if (s.owner && s.kind == kind && (!best || s.at > best->at)) best = &s;
    return best;
}
// How strong hz is in the last 0.4 s of a side, against all there is: 1 is a pure tone.
double purity(const SoundTapStream* s, int side, double hz, double* level) {
    if (!s) return *level = 0;
    const int n = 19200; const int64_t from = s->written - n; double re = 0, im = 0, all = 0;
    for (int i = 0; i < n; ++i) { const double v = s->data[size_t((from + i) % kSoundRing) * 2 + side], w = 6.283185307 * hz * i / 48000; re += v * std::cos(w); im += v * std::sin(w); all += v * v; }
    *level = std::sqrt(2 * all / n);
    return all > 0 ? 2 * (re * re + im * im) / n / all : 0;
}
// Are the samples of the game still arriving, with every pass it makes? An old ring keeps what it had.
// What the output says it did, beside the test's clock. An answer can take long on a full computer, and was true somewhere
// between the question and its arrival: so the clock is read on both sides, and what was counted has to fit between the two.
struct Pace { double made = 0, late = 0, least = 0, most = 0; bool fits() const { return made + late >= least - 3 && made + late <= most + 3; } };
Pace pace(int ms) {
    const double a0 = clock10(); const std::string a = ask(1); const double a1 = clock10();
    Sleep(ms);
    const double b0 = clock10(); const std::string b = ask(1); const double b1 = clock10();
    return {number(b, "made") - number(a, "made"), number(b, "late") - number(a, "late"), b0 - a1, b1 - a0};
}
template <class G> bool grows(G& g) {
    const auto* s = ring(2); const int64_t was = s ? s->written : 0; const int m = g.passes;
    return within(4000, [&] { return g.passes > m + 10; }) && s && s->written >= was + 10 * 480;
}
int failed = 0;
void check(bool ok, const char* what) { printf("%s  %s\n", ok ? "ok    " : "FAILED", what); failed += !ok; }

int main(int argc, char** argv) {
    setvbuf(stdout, nullptr, _IONBF, 0);
    const std::string what = argc > 1 ? argv[1] : "";
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    standInWindows();
    LoadLibraryW(L"ViceHook.dll");
    if (!load()) return printf("the addon did not load: %lu\n", GetLastError()), 2;
    kept.manager = &manager;
    kept.beganSilent = 1;
    Game g;
    double level = 0;
    if (what == "plays") {
        g.begin(); Sleep(400);
        check(!g.starts, "without an output the game stays silent");
        printf("       asked: %s\n", ask(1).c_str());
        Sleep(300); check(!g.starts, "asking alone gives it none");
        printf("       tapped: %s\n", ask(0).c_str());
        check(within(1000, [&] { return g.playing.load(); }), "it plays within a second of the first recording");
        // However busy this computer is: each pass there was time for was either made by the game or is told as late.
        for (const bool lazy : {false, true}) {
            g.lazy = lazy; Sleep(200); const Pace p = pace(2500);
            printf("       %.1f to %.1f passes by the clock, %.0f made, %.0f late%s\n", p.least, p.most, p.made, p.late, lazy ? " (the game held up now and then)" : "");
            check(p.fits(), "made and late together are what the clock says"); if (lazy) check(p.late > 30, "and what it was held up for is told");
        }
        g.lazy = false;
        {   // One processor for the whole test, and eight threads that want all of it: a full computer, without filling this one.
            DWORD_PTR all, sys; GetProcessAffinityMask(GetCurrentProcess(), &all, &sys); SetProcessAffinityMask(GetCurrentProcess(), all & (~all + 1));
            std::atomic<bool> done{false}; std::vector<std::thread> burn; for (int k = 0; k < 8; ++k) burn.emplace_back([&done] { while (!done) YieldProcessor(); });
            Sleep(200); const Pace p = pace(2500);
            done = true; for (auto& k : burn) k.join(); SetProcessAffinityMask(GetCurrentProcess(), all);
            printf("       %.1f to %.1f passes by the clock, %.0f made, %.0f late (one processor, wanted by eight more)\n", p.least, p.most, p.made, p.late); check(p.fits(), "there too, made and late are what the clock says");
        }
        Sleep(200); check(rings()->late > 30, "the recorder can read it too"); check(!g.errors && g.starts == 1, "without an error"); Sleep(500);
        const auto* s = ring(2); check(s != nullptr, "its samples are in a ring");
        if (s) { const double p = purity(s, 0, 440, &level); printf("       left: 440 Hz is %.6f of it, level %.5f\n", p, level); check(p > 0.999 && std::fabs(level - 0.25) < 0.001, "unbroken and at their level"); purity(s, 1, 440, &level); check(level == 0, "the other side is silent"); }
        g.end();
    } else if (what == "files") {
        Player before; check(FAILED(before.open()), "XAudio2 has no output by itself");
        ask(0); Player p; const HRESULT hr = p.open(); printf("       CreateMasteringVoice %08lX\n", hr); check(SUCCEEDED(hr), "it gets ours");
        if (SUCCEEDED(hr)) { check(SUCCEEDED(p.play(1000)), "a sound starts"); Sleep(300); const uint64_t a = p.played(); const double ta = clock10(); Sleep(2000); const double made = double(p.played() - a) / 480, t = clock10() - ta; printf("       %.1f passes by the clock, %.1f played\n", t, made);
          check(made < t + 6, "and is never played faster than the clock"); check(made > t * 0.5, "nor does it stand still");
          const auto* s = ring(1); check(s != nullptr, "its samples are in a ring"); if (s) { const double q = purity(s, 0, 1000, &level); printf("       1000 Hz is %.6f of it, level %.5f\n", q, level); check(q > 0.999 && std::fabs(level - 0.25) < 0.002, "unbroken and at their level"); } }
    } else if (what == "comes" || what == "goes") {  // a headset is put on, or taken off, while one recording runs: nobody asks again
        const bool comes = what == "comes";
        if (!comes) plug(true);
        g.begin(); const std::string first = ask(0); printf("       recording begins: %s\n", first.c_str()); check(says(first, comes ? "from=auteur" : "from=windows"), "on the output there is");
        check(within(1500, [&] { return g.playing.load(); }), "the game plays"); Sleep(600); check(purity(ring(2), 0, 440, &level) > 0.999, "and is recorded");
        if (!comes) Sleep(3000);  // the watch has looked at the real one meanwhile
        Player p; if (comes) p.open(), p.play(1000);
        for (int turn = 0; turn < 2; ++turn) {
            const bool in = comes == !turn; const uint64_t r = realPasses(); const int n = g.starts; plug(in);
            check(within(4000, [&] { return g.starts > n; }) && within(4000, [&, m = g.passes.load()] { return g.passes > m + 50; }) && grows(g), in ? "a real output appears: the recording goes on with it" : "it goes away: the recording goes on with ours");
            check(purity(ring(2), 0, 440, &level) > 0.999 && std::fabs(level - 0.25) < 0.001, "with every sample, and not mute"); check((realPasses() > r + 40) == in, in ? "the game plays to the real one" : "the game plays to ours");
            // Ten seconds, in which the watch looks again several times: it stays with this output, and every pass arrives.
            const auto* k = ring(2); const uint64_t who = k->owner; const int64_t w = k->written; const int m = g.passes; Sleep(10000); const int made = g.passes - m;
            printf("       10 s later: begun anew %d times, %d passes, %.0f recorded\n", g.starts - n - 1, made, double(k->written - w) / 480);
            check(g.starts == n + 1 && k->owner == who && made > 100, "it stays there"); check(std::fabs(double(k->written - w) / 480 - made) < 4, "and all of it is recorded");
        }
        check(says(ask(1), comes ? "from=auteur" : "from=windows"), "and the answer names the output there is");
        if (comes) { const uint64_t a = p.played(); Player q; q.x = p.x; q.play(500); Sleep(300); check(p.played() == a && !q.played(), "XAudio2 does not come back from it, and says so"); }
        g.end();
    } else if (what == "slow") {  // Windows takes its time to answer while the addon is unloaded: the list of outputs, and a pass
        g.begin(); ask(0); check(within(1500, [&] { return g.playing.load(); }), "it plays"); // Three threads that surely stand in the addon's hooks, which called Windows and wait for it.
        std::atomic<int> inside{0}; std::vector<std::thread> three; slowMs = 5000;
        for (int k = 0; k < 3; ++k) three.emplace_back([&inside, k] {
            counts = &inside; CoInitializeEx(nullptr, COINIT_MULTITHREADED); IMMDeviceEnumerator* e = nullptr; IMMDevice* d = nullptr; IMMDeviceCollection* c = nullptr;
            if (SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&e)))) { if (k == 0) e->GetDefaultAudioEndpoint(eRender, eConsole, &d); else if (k == 1) e->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &c); else e->GetDevice(winFn<const wchar_t* (*)()>("winId")(), &d); }
            if (d) d->Release(); if (c) c->Release(); if (e) e->Release();
        });
        check(within(1000, [&] { return inside == 3; }), "three threads wait for Windows' answer, inside the hooks"); slowMs = 0;
        DWORD t = GetTickCount(); FreeLibrary(addon); printf("       unloaded in %lu ms, waiting now: %d\n", GetTickCount() - t, inside.load()); check(inside == 3 && !GetModuleHandleW(L"addon.dll"), "the addon is gone and the questions still open");
        for (auto& k : three) k.join(); check(true, "the answers came, and nothing broke");
        load(); plug(true); check(says(ask(0), "from=windows"), "loaded again, on a real output"); check(within(4000, [&] { const auto* k = ring(2); return k && g.playing && realPasses() > 20; }), "the game plays there"); winFn<void (*)(int)>("winSlow")(1500);
        check(within(3000, [&] { return winFn<int (*)()>("winStanding")() > 0; }), "a pass takes Windows long"); FreeLibrary(addon); check(winFn<int (*)()>("winStanding")() > 0, "the addon is gone in the middle of it"); winFn<void (*)(int)>("winSlow")(0); Sleep(1900);
        const int n = g.passes; Sleep(400); check(g.passes > n, "the game plays on"); load(); g.end();
    } else if (what == "nocopy") {  // the folder for temporary files cannot be written: nothing is known, which is not "no output"
        const auto now = [] { char out[600] = ""; reinterpret_cast<void (*)(char*, int)>(reinterpret_cast<void*>(GetProcAddress(addon, "now")))(out, sizeof out); return std::string(out); };
        wchar_t temp[MAX_PATH] = L""; GetTempPathW(MAX_PATH, temp); plug(true); SetEnvironmentVariableW(L"TMP", L"C:\\no such folder\\"); SetEnvironmentVariableW(L"TEMP", L"C:\\no such folder\\");
        std::string a = now(); printf("       speakers, no copy: %s\n", a.c_str()); check(says(a, "from=unknown") && says(a, "no copy of Auteur could be made"), "with speakers and no copy: not known, and why; sound.play goes on");
        a = ask(1); printf("       %s\n", a.c_str()); check(says(a, "failed") && says(a, "no copy of Auteur"), "sound.output says the same");
        SetEnvironmentVariableW(L"TMP", temp); SetEnvironmentVariableW(L"TEMP", temp); a = now(); check(says(a, "from=windows"), "the folder is back: the speakers are found");
        plug(false); ask(2); a = now(); printf("       none, and ours off: %s\n", a.c_str()); check(says(a, "from=none") && says(a, "no active sound output"), "Windows was asked and has none, and ours is off: only that is none");
    } else if (what == "older") {  // the addon is replaced by another build, and the copy of the first one is what goes on
        g.begin(); std::string a = ask(0); check(within(1500, [&] { return g.playing.load(); }), "it plays"); check(!says(a, "older="), "the copy is this addon's own: nothing to say");
        FreeLibrary(addon); load(); check(!says(ask(1), "older="), "loaded again, the same build: neither");
        FreeLibrary(addon); SetEnvironmentVariableA("SOUND_SOURCES", "second"); load(); a = ask(1); printf("       %s\n", a.c_str()); check(says(a, "older=") && says(a, "Restart the game"), "another build: the answer says that the game has to be restarted");
        a = ask(0); check(says(a, "older=") && says(a, "from=auteur") && within(1500, [&] { return g.playing.load(); }), "and it still records, with the old one");
        g.end();
    } else if (what == "owner") {  // own: false holds for everybody, so it belongs to the client that asked for it
        g.begin(); ask(0, 1); check(within(1500, [&] { return g.playing.load(); }), "it plays"); ask(2, 1); check(within(1500, [&] { return !g.playing; }), "client 1 turns it off");
        const std::string two = ask(3, 2); printf("       client 2 wants it on: %s\n", two.c_str()); check(says(two, "refused"), "client 2 cannot turn it on"); check(says(ask(2, 2), "refused"), "nor take the setting over"); check(says(ask(0, 2), "turned off"), "and a recording of theirs is told why there is none");
        leaves(2); check(says(ask(0, 2), "turned off"), "another one leaving changes nothing"); leaves(1); check(says(ask(0, 2), "from=auteur"), "client 1 leaves: it is given again"); check(within(1500, [&] { return g.playing.load(); }), "and the game plays");
        g.end();
    } else if (what == "off") {
        g.begin(); ask(0); within(1500, [&] { return g.playing.load(); }); Player p; p.open(); p.play(1000); Sleep(200);
        printf("       off: %s\n", ask(2).c_str()); check(within(500, [&] { return !g.playing; }), "turned off, the game's stream ends");
        const int n = g.starts; const int64_t w = ring(2)->written, x = ring(1)->written; Sleep(700); printf("       tapped: %s\n", ask(0).c_str()); Sleep(500);
        check(g.starts == n && ring(2)->written == w && ring(1)->written == x, "it gets no other, and nothing is recorded, of files either"); const uint64_t a = p.played(); Sleep(300); check(p.played() > a, "XAudio2 runs on");
        printf("       on: %s\n", ask(3).c_str()); check(within(1500, [&] { return g.playing.load(); }), "turned on, it plays again"); Sleep(300); check(ring(1)->written > x, "and files are recorded again"); Sleep(300); purity(ring(2), 0, 440, &level); check(level > 0.2, "the game is not mute"); g.end();
    } else if (what == "reload") {
        g.chance = true; g.begin(); ask(0); within(1500, [&] { return g.playing.load(); }); Player p; p.open(); p.play(1000);
        for (int i = 0; i < 12; ++i) {
            Sleep(20 + rand() % 130); if (!FreeLibrary(addon) || GetModuleHandleW(L"addon.dll")) { check(false, "the addon is out of the process"); break; }
            if (i % 3 == 0) { check(within(600, [&] { return !g.playing; }), "unloaded: the game has no output"); const uint64_t a = p.played(); Sleep(150); check(p.played() > a, "and XAudio2 plays on, into the copy"); }
            if (!load()) { check(false, "it loads again"); break; }
            const std::string s = ask(0); if (s.find("from=auteur") == std::string::npos) { printf("       %s\n", s.c_str()); check(false, "the output is there again"); }
            if (!within(1500, [&] { return g.playing.load(); })) check(false, "the game plays again");
        }
        Sleep(700); const auto *s = ring(2), *t = ring(1); check(s && t && purity(t, 0, 1000, &level) > 0.99, "after twelve reloads both are recorded"); purity(s, 0, 440, &level); check(level > 0.2, "and the game is not mute"); printf("       %d starts, %d passes, %d errors\n", g.starts.load(), g.passes.load(), g.errors.load()); g.end();
    } else if (what == "chance") {
        g.chance = true; g.begin(); ask(0); Player p; p.open(); p.play(700); srand(5);
        for (int i = 0; i < 60; ++i) { Sleep(rand() % 120); const int k = rand() % 6; if (k == 0) ask(2); else if (k == 1) ask(3); else if (k == 2) plug(!realOutput); else if (k == 3) { FreeLibrary(addon); load(); } else ask(0); }
        plug(false); ask(3); ask(0); check(within(4000, [&] { return g.playing.load(); }), "after sixty changes at random moments the game plays"); printf("       %d starts, %d passes, %d errors, %d late\n", g.starts.load(), g.passes.load(), g.errors.load(), g.late.load()); g.end();
    } else return printf("no such case\n"), 2;
    return failed ? 1 : 0;
}
