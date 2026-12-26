// Auteur - The game's own sound for the capture helper, before Windows' volume mixer.
//
// Windows' process loopback hears a program's mixed streams after the mixer: a game its user turned down to 1% is
// recorded 40 dB too quiet. Here the samples are copied where the process hands them to Windows: in
// IAudioRenderClient (XAudio2, which plays ViceHook's sounds) and in the spatial sound stream (the game's own mix, one
// channel or object at a time, brought to stereo by where each one is). The volume of the user is not touched.
//
// The functions are found through objects of our own, which play nothing, and hooked by ViceHook on the first request. They
// lie in the copy of the addon's file that stays in the game (ownoutput.h), as does all of this but the operation itself: a
// thread of the game can be in one of them when the addon is unloaded. So they are not taken out; they only pass on.
// What it costs: a check of the clock per audio block while nobody records. The audio thread takes one short lock, never
// allocates and never waits for a reader.
//
// Whose memory it is: a buffer of the game's is good from GetBuffer to the end of its pass, on a stream that lives. So a
// buffer is noted only inside a pass this tap saw begin, and the note goes with the first thing that ends the pass: its
// end, the next beginning on that stream or that thread, the last release of the stream, or that of the object (whose block
// is copied out just before). A pass that was under way when the addon or a recording came is not read. An object is asked
// nothing after the call it came with, and nothing of it is remembered once it is released. Every copy is guarded besides.
// What cannot be kept is counted.
//
// A silent game (AUTEUR_SILENT=on, for a test game beside somebody who uses the computer): the hooks go in when the addon is
// loaded, before the game plays anything, and what the game hands over is played as silence. Recordings are not changed by
// it: the samples are copied first. Windows' mixer is left alone, because it remembers a program's volume for its next start.
#include "../soundtap.h"
#include "../ownoutput.h"
#include "runtime/runtime.h"

#include <audioclient.h>
#include <mmdeviceapi.h>
#include <spatialaudioclient.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <mutex>

#pragma comment(lib, "ole32.lib")

namespace ks {
namespace {

int64_t clock100ns() {
    static LARGE_INTEGER f = [] { LARGE_INTEGER v; QueryPerformanceFrequency(&v); return v; }();
    LARGE_INTEGER c;
    QueryPerformanceCounter(&c);
    return c.QuadPart / f.QuadPart * 10000000 + c.QuadPart % f.QuadPart * 10000000 / f.QuadPart;
}
template <class T> void drop(T*& p) { if (p) p->Release(); p = nullptr; }
FARPROC hostFn(const char* name) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    return vh ? GetProcAddress(vh, name) : nullptr;
}

HANDLE g_map = nullptr;
SoundTapHeader* g_head = nullptr;
SRWLOCK g_lock = SRWLOCK_INIT;
std::mutex g_sourceLock;  // hooking and the format: a recording that starts, and the watch for outputs

WAVEFORMATEXTENSIBLE g_mix{};  // the device's format, which shared streams of XAudio2 have
bool g_mixFloat = false;

struct Pending { void* who; const BYTE* data; UINT32 frames; int64_t seen; };
Pending g_render[8]{};
constexpr int kObjects = 160;
struct Pass;
// One the game is filling (pass and data set), or only what it said about its place and volume.
struct Object { void* who; Pass* pass; const BYTE* data; UINT32 bytes; float volume, x, y, z; int64_t seen; AudioObjectType type; };
Object g_object[kObjects]{};
// Between BeginUpdatingAudioObjects and its end, on one thread. `early`: the blocks of objects released meanwhile.
struct Pass { void* stream; DWORD thread; UINT32 frames; float early[2 * 4096]; };
Pass g_pass[8]{};
std::atomic<bool> g_known{false};  // something of the game's has been noted: its going has to be noticed
float g_raw[4096 * 8];
float g_block[2 * 4096];

using GetBufferFn = HRESULT(STDMETHODCALLTYPE*)(void*, UINT32, BYTE**);
using ReleaseBufferFn = HRESULT(STDMETHODCALLTYPE*)(void*, UINT32, DWORD);
using ObjBufferFn = HRESULT(STDMETHODCALLTYPE*)(void*, BYTE**, UINT32*);
using ObjPositionFn = HRESULT(STDMETHODCALLTYPE*)(void*, float, float, float);
using ObjVolumeFn = HRESULT(STDMETHODCALLTYPE*)(void*, float);
using EndFn = HRESULT(STDMETHODCALLTYPE*)(void*);
using BeginFn = HRESULT(STDMETHODCALLTYPE*)(void*, UINT32*, UINT32*);
using ReleaseFn = ULONG(STDMETHODCALLTYPE*)(void*);
GetBufferFn o_getBuffer = nullptr;
ReleaseBufferFn o_releaseBuffer = nullptr;
ObjBufferFn o_objBuffer = nullptr;
ObjPositionFn o_objPosition = nullptr;
ObjVolumeFn o_objVolume = nullptr;
EndFn o_end = nullptr;
BeginFn o_begin = nullptr;
ReleaseFn o_release[3]{};  // of an object, a spatial stream, a mixed stream

// A buffer that is not there after all costs its block, never the audio thread. It should not happen: the count is told.
LONG g_faults = 0;
bool copyOut(const void* from, size_t bytes, void* to) {
    __try { memcpy(to, from, bytes); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { InterlockedIncrement(&g_faults); return false; }
}

std::atomic<bool> g_silent{false};  // nobody at the computer hears the game

bool wanted() { return g_head && clock100ns() < g_head->wantedUntil; }

// Under g_lock: a block that is not kept is counted, for the recording to say so.
void lose(SoundTapLost why) { g_head->lost[why] = g_head->lost[why] + 1; }

// Under g_lock: frames of stereo, 4096 at most, go into the ring of their stream.
void put(uint64_t owner, uint32_t kind, uint32_t rate, const float* lr, uint32_t frames) {
    SoundTapStream* s = nullptr;
    for (auto& k : g_head->stream) if (k.owner == owner && k.kind == kind) s = &k;
    if (!s) {
        // A free ring, or that of the stream that has been still for longest: a playing one hands over a block every 10 ms,
        // so after a fifth of a second it is over (another output device, a stream made anew) and a reader has all of it.
        for (auto& k : g_head->stream) {
            if (!k.owner) { s = &k; break; }
            if (clock100ns() - k.at > 2000000 && (!s || k.at < s->at)) s = &k;
        }
        if (!s) return lose(kLostStream);
        s->owner = 0;
        MemoryBarrier();
        s->written = 0;
        s->kind = kind;
        s->blocks = 0;
        s->peak = 0;
        MemoryBarrier();
        s->owner = owner;
    }
    s->rate = rate;
    const int64_t at = s->written;
    for (uint32_t i = 0; i < frames; ++i) {
        const size_t k = size_t((at + i) % kSoundRing) * 2;
        s->data[k] = lr[i * 2];
        s->data[k + 1] = lr[i * 2 + 1];
        const float v = std::fmax(std::fabs(lr[i * 2]), std::fabs(lr[i * 2 + 1]));
        if (v > s->peak) s->peak = v;
    }
    InterlockedIncrement64(&s->seq);
    s->atFrame = at;
    s->at = clock100ns();
    InterlockedIncrement64(&s->seq);
    ++s->blocks;
    InterlockedExchange64(&s->written, at + frames);
}

HRESULT STDMETHODCALLTYPE onGetBuffer(void* self, UINT32 frames, BYTE** data) {
    const HRESULT hr = o_getBuffer(self, frames, data);
    const bool want = wanted();
    if (want || g_known) {
        AcquireSRWLockExclusive(&g_lock);
        Pending* p = nullptr;
        for (auto& k : g_render) if (k.who == self) p = &k;
        if (want && SUCCEEDED(hr) && data && *data) {
            if (!p) {  // the place of the client that was heard longest ago
                p = &g_render[0];
                for (auto& k : g_render) if (k.seen < p->seen) p = &k;
                if (p->data) lose(kLostStream);
            }
            *p = {self, *data, frames, clock100ns()};
            g_known = true;
        } else if (p) p->data = nullptr;  // not noted: an older one must not be taken for it
        ReleaseSRWLockExclusive(&g_lock);
    }
    return hr;
}
// Under g_lock: the block of a mixed stream that is being given back.
void takeMixed(const Pending& p, UINT32 frames, bool silent) {
    const UINT32 ch = g_mix.Format.nChannels;
    if (frames > 4096) return lose(kLostLong);
    if (!g_mixFloat || ch < 1 || ch > 8 || frames > p.frames) return lose(kLostLayout);
    if (silent) memset(g_raw, 0, sizeof(float) * frames * ch);
    else if (!copyOut(p.data, sizeof(float) * frames * ch, g_raw)) return lose(kLostObject);
    for (UINT32 i = 0; i < frames; ++i) {
        const float l = g_raw[i * ch], r = g_raw[i * ch + (ch > 1 ? 1 : 0)];
        // Samples of another layout read as numbers no sound has.
        if (!(std::fabs(l) < 16 && std::fabs(r) < 16)) return lose(kLostLayout);
        g_block[i * 2] = l;
        g_block[i * 2 + 1] = r;
    }
    put(uint64_t(p.who), 1, g_mix.Format.nSamplesPerSec, g_block, frames);
}
HRESULT STDMETHODCALLTYPE onReleaseBuffer(void* self, UINT32 frames, DWORD flags) {
    const bool want = wanted();
    if (want || g_known) {
        AcquireSRWLockExclusive(&g_lock);
        for (auto& p : g_render) {
            if (p.who != self) continue;
            if (want && p.data && frames) takeMixed(p, frames, (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0);
            p.data = nullptr;
        }
        ReleaseSRWLockExclusive(&g_lock);
    }
    return o_releaseBuffer(self, frames, g_silent && frames ? flags | AUDCLNT_BUFFERFLAGS_SILENT : flags);
}

// Under g_lock: an object's samples are laid over those of its pass.
void mixIn(Pass& p, const Object& o, const float* f) {
    float l, r;
    soundSides(o.type, o.x, o.y, o.z, l, r);
    const UINT32 frames = o.bytes / 4;
    if (frames > p.frames) {
        memset(p.early + size_t(p.frames) * 2, 0, sizeof(float) * 2 * (frames - p.frames));
        p.frames = frames;
    }
    for (UINT32 i = 0; i < frames; ++i) {
        const float v = std::fabs(f[i]) < 16 ? f[i] * o.volume : 0;
        p.early[i * 2] += v * l;
        p.early[i * 2 + 1] += v * r;
    }
}
// Under g_lock: the pass is over, however that came about. Every note made in it goes. True when there was something in it.
bool forget(Pass& p) {
    bool had = p.frames != 0;
    for (auto& o : g_object) if (o.pass == &p) { had = true; o.pass = nullptr; o.data = nullptr; }
    p.stream = nullptr;
    p.thread = 0;
    p.frames = 0;
    return had;
}

HRESULT STDMETHODCALLTYPE onBegin(void* self, UINT32* dynamic, UINT32* frames) {
    const DWORD me = GetCurrentThreadId();
    const bool want = wanted();
    if (want || g_known) {
        AcquireSRWLockExclusive(&g_lock);
        // What this stream or this thread began before and never ended is over.
        for (auto& p : g_pass) if (p.stream && (p.stream == self || p.thread == me) && forget(p) && want) lose(kLostObject);
        ReleaseSRWLockExclusive(&g_lock);
    }
    const HRESULT hr = o_begin(self, dynamic, frames);
    if (SUCCEEDED(hr) && want) {
        AcquireSRWLockExclusive(&g_lock);
        Pass* p = nullptr;
        for (auto& k : g_pass) if (!k.stream) { p = &k; break; }
        if (p) p->stream = self, p->thread = me, p->frames = 0;
        else lose(kLostStream);
        g_known = true;
        ReleaseSRWLockExclusive(&g_lock);
    }
    return hr;
}
Object* objectOf(void* who, int64_t now) {
    Object* oldest = &g_object[0];
    for (auto& o : g_object) {
        if (o.who == who) { o.seen = now; return &o; }
        if (o.seen < oldest->seen) oldest = &o;
    }
    if (oldest->data) lose(kLostObject);
    *oldest = {who, nullptr, nullptr, 0, 1, 0, 0, 0, now, AudioObjectType_None};
    g_known = true;
    return oldest;
}
HRESULT STDMETHODCALLTYPE onObjBuffer(void* self, BYTE** data, UINT32* bytes) {
    const HRESULT hr = o_objBuffer(self, data, bytes);
    if (g_silent && SUCCEEDED(hr) && o_objVolume) o_objVolume(self, 0);  // in every pass: whoever set it to what, and when
    if (SUCCEEDED(hr) && data && *data && bytes && wanted()) {
        AudioObjectType t = AudioObjectType_None;  // asked now: at the end of the pass the object may be gone
        if (FAILED(static_cast<ISpatialAudioObjectBase*>(self)->GetAudioObjectType(&t))) t = AudioObjectType_None;
        AcquireSRWLockExclusive(&g_lock);
        Pass* p = nullptr;
        for (auto& k : g_pass) if (k.stream && k.thread == GetCurrentThreadId()) p = &k;
        if (p && *bytes / 4 > 4096) lose(kLostLong);
        else if (p) {
            Object* o = objectOf(self, clock100ns());
            o->pass = p;
            o->data = *data;
            o->bytes = *bytes;
            o->type = t;
        }
        ReleaseSRWLockExclusive(&g_lock);
    }
    return hr;
}
HRESULT STDMETHODCALLTYPE onObjPosition(void* self, float x, float y, float z) {
    if (wanted()) {
        AcquireSRWLockExclusive(&g_lock);
        Object* o = objectOf(self, clock100ns());
        o->x = x; o->y = y; o->z = z;
        ReleaseSRWLockExclusive(&g_lock);
    }
    return o_objPosition(self, x, y, z);
}
HRESULT STDMETHODCALLTYPE onObjVolume(void* self, float v) {
    if (wanted()) {
        AcquireSRWLockExclusive(&g_lock);
        objectOf(self, clock100ns())->volume = v;
        ReleaseSRWLockExclusive(&g_lock);
    }
    return o_objVolume(self, g_silent ? 0 : v);
}
HRESULT STDMETHODCALLTYPE onEnd(void* self) {
    const bool want = wanted();
    if (want || g_known) {
        AcquireSRWLockExclusive(&g_lock);
        for (auto& p : g_pass) {
            if (p.stream != self) continue;
            if (want) {
                for (auto& o : g_object) {
                    if (o.pass != &p) continue;
                    if (copyOut(o.data, o.bytes, g_raw)) mixIn(p, o, g_raw);
                    else lose(kLostObject);
                }
                if (p.frames) put(uint64_t(self), 2, 48000, p.early, p.frames);  // spatial sound is 48 kHz, 32-bit float, one channel an object
            }
            forget(p);
        }
        ReleaseSRWLockExclusive(&g_lock);
    }
    return o_end(self);
}
// IUnknown::Release of the three kinds, which may be one function or three (N: which one of them this is in front of).
template <int N>
ULONG STDMETHODCALLTYPE onRelease(void* self) {
    if (!g_known) return o_release[N](self);
    // The last block of a sound is often filled and its object released before the pass ends. Whether this is the last
    // reference is only known afterwards, when the buffer may be gone: so its samples are copied first.
    float last[4096];
    Object was{};
    AcquireSRWLockExclusive(&g_lock);
    for (auto& o : g_object) if (o.who == self && o.data) { if (copyOut(o.data, o.bytes, last)) was = o; }
    ReleaseSRWLockExclusive(&g_lock);
    const ULONG refs = o_release[N](self);
    if (refs) return refs;
    AcquireSRWLockExclusive(&g_lock);
    for (auto& o : g_object) {
        if (o.who != self) continue;
        if (o.pass && was.pass == o.pass && was.data == o.data) mixIn(*o.pass, was, last);
        else if (o.pass && wanted()) lose(kLostObject);
        o = Object{};
    }
    for (auto& p : g_pass) if (p.stream == self && forget(p) && wanted()) lose(kLostObject);
    for (auto& r : g_render) if (r.who == self) r = Pending{};
    ReleaseSRWLockExclusive(&g_lock);
    return refs;
}

// The addresses of the functions, from objects made here. Nothing is played: the plain stream is never started, the
// spatial one runs for one pass without samples.
struct Found { void *getBuffer = nullptr, *releaseBuffer = nullptr, *objBuffer = nullptr, *objPosition = nullptr, *objVolume = nullptr, *end = nullptr, *begin = nullptr, *release[3]{}; std::string plain, spatial; };
std::string hr16(const char* what, HRESULT hr) { char b[96]; snprintf(b, sizeof b, "%s: 0x%08lX", what, static_cast<unsigned long>(hr)); return b; }
void find(Found& f, bool formatOnly) {
    AskWindows asking;  // the functions to hook are Windows' own, not those of an output of ours
    const HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    IMMDeviceEnumerator* e = nullptr;
    IMMDevice* d = nullptr;
    HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&e));
    if (SUCCEEDED(hr)) hr = e->GetDefaultAudioEndpoint(eRender, eConsole, &d);
    if (FAILED(hr)) f.plain = f.spatial = hr16("no sound output", hr);
    else {
        IAudioClient* c = nullptr;
        IAudioRenderClient* rc = nullptr;
        WAVEFORMATEX* wf = nullptr;
        hr = d->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(&c));
        if (SUCCEEDED(hr)) hr = c->GetMixFormat(&wf);
        if (SUCCEEDED(hr)) {
            // Another output has another layout, and the functions are the same.
            AcquireSRWLockExclusive(&g_lock);
            memset(&g_mix, 0, sizeof g_mix);
            memcpy(&g_mix, wf, std::min<size_t>(sizeof g_mix, sizeof(WAVEFORMATEX) + wf->cbSize));
            g_mixFloat = wf->wBitsPerSample == 32 && (wf->wFormatTag == WAVE_FORMAT_IEEE_FLOAT || (wf->wFormatTag == WAVE_FORMAT_EXTENSIBLE && g_mix.SubFormat.Data1 == WAVE_FORMAT_IEEE_FLOAT));
            ReleaseSRWLockExclusive(&g_lock);
        }
        if (SUCCEEDED(hr) && formatOnly) {
            CoTaskMemFree(wf);
            drop(c);
            drop(d);
            drop(e);
            if (SUCCEEDED(com)) CoUninitialize();
            return;
        }
        if (SUCCEEDED(hr)) {
            hr = c->Initialize(AUDCLNT_SHAREMODE_SHARED, 0, 1000000, 0, wf, nullptr);
        }
        if (SUCCEEDED(hr)) hr = c->GetService(IID_PPV_ARGS(&rc));
        if (SUCCEEDED(hr)) {
            void** vt = *reinterpret_cast<void***>(rc);
            f.getBuffer = vt[3];
            f.releaseBuffer = vt[4];
            f.release[2] = vt[2];
        } else f.plain = hr16("the plain stream", hr);
        if (wf) CoTaskMemFree(wf);
        drop(rc);
        drop(c);

        ISpatialAudioClient* sc = nullptr;
        ISpatialAudioObjectRenderStream* st = nullptr;
        ISpatialAudioObject* o = nullptr;
        WAVEFORMATEX mono{WAVE_FORMAT_IEEE_FLOAT, 1, 48000, 192000, 4, 32, 0};
        HANDLE ev = CreateEventW(nullptr, FALSE, FALSE, nullptr);
        hr = d->Activate(__uuidof(ISpatialAudioClient), CLSCTX_INPROC_SERVER, nullptr, reinterpret_cast<void**>(&sc));
        if (SUCCEEDED(hr)) {
            SpatialAudioObjectRenderStreamActivationParams p{&mono, AudioObjectType(AudioObjectType_FrontLeft | AudioObjectType_FrontRight), 0, 0, AudioCategory_GameEffects, ev, nullptr};
            PROPVARIANT v{};
            v.vt = VT_BLOB;
            v.blob.cbSize = sizeof p;
            v.blob.pBlobData = reinterpret_cast<BYTE*>(&p);
            hr = sc->ActivateSpatialAudioStream(&v, IID_PPV_ARGS(&st));
        }
        if (SUCCEEDED(hr)) hr = st->Start();
        if (SUCCEEDED(hr)) {
            WaitForSingleObject(ev, 200);
            UINT32 dyn = 0, frames = 0;
            hr = st->BeginUpdatingAudioObjects(&dyn, &frames);
            if (SUCCEEDED(hr)) hr = st->ActivateSpatialAudioObject(AudioObjectType_FrontLeft, &o);
            if (SUCCEEDED(hr)) {
                void **so = *reinterpret_cast<void***>(o), **ss = *reinterpret_cast<void***>(st);
                f.objBuffer = so[3];
                f.objPosition = so[7];
                f.objVolume = so[8];
                f.end = ss[9];
                f.begin = ss[8];
                f.release[0] = so[2];
                f.release[1] = ss[2];
            }
            st->EndUpdatingAudioObjects();
            st->Stop();
        }
        if (FAILED(hr)) f.spatial = hr16("the spatial stream", hr);
        drop(o);
        drop(st);
        drop(sc);
        if (ev) CloseHandle(ev);
    }
    drop(d);
    drop(e);
    if (SUCCEEDED(com)) CoUninitialize();
}

std::vector<int> g_hooks;
Json g_how;
void hook(const char* name, void* target, void* detour, void** original) {
    using InstallFn = int (*)(HMODULE, void*, void*, void**, const void*, int);
    auto f = reinterpret_cast<InstallFn>(reinterpret_cast<void*>(hostFn("hookInstall")));
    HMODULE me = nullptr;
    GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, reinterpret_cast<LPCWSTR>(&onEnd), &me);
    const int id = target && f ? f(me, target, detour, original, nullptr, 0) : 0;
    if (id) g_hooks.push_back(id);
    g_how.set(name, id ? "hooked" : target ? "refused" : "not found");
}

bool available(std::string* why) {
    if (simAdapter() || hostFn("hookInstall")) return true;
    if (why) *why = "this ViceHook makes no hooks for plugins (0.12.0 or newer does)";
    return false;
}

// { ms?: 10000 }: the sound is copied for that long, and on while a reader reads.
Json opSoundTap(const Json& req, int, uint64_t, std::string& err) {
    if (simAdapter()) return envelope("unsupported", "engine.soundtap", "", {}, {}, {}, "the simulator plays nothing");
    const double ms = req.num("ms", 10000);
    if (!(ms >= 100 && ms <= 600000)) { err = "sound.tap: ms is 100 to 600000"; return {}; }
    Json v;
    std::string why;
    if (!askSound("tap", Json::object().set("ms", ms), v, why)) return envelope("failed", "engine.soundtap", "", {}, {}, {}, why);
    why = v.str("failed");
    return envelope(why.empty() ? "dispatched" : "failed", "engine.soundtap", "", std::move(v), {}, {}, why);
}

const OpModule kSoundTap{"engine.soundtap", available, {
    {"sound.tap", opSoundTap, "ms?: 10000 (100..600000)", "none: the capture helper hears the samples arrive", false},
}};

}  // namespace

// ---- in the copy, for the other files -------------------------------------------------------------------------------------

bool tapWanted() { return wanted(); }
bool silenceAsked() { return g_silent; }
bool silenceHolds() {
    std::lock_guard<std::mutex> lock(g_sourceLock);
    return g_silent && g_how.isObj() && g_how.str("releaseBuffer") == "hooked" && g_how.str("objectBuffer") == "hooked" && g_how.str("objectVolume") == "hooked";
}
Json silenceAnswer() {
    g_silent = true;
    if (outputAnswer(false, false).str("from") == "windows") tapSource();  // else the watch does it when there is an output
    return Json::object().set("silent", silenceHolds());
}

void tapSource() {
    std::lock_guard<std::mutex> lock(g_sourceLock);
    Found f;
    find(f, !g_hooks.empty());
    if (!g_hooks.empty()) return;
    g_how = Json::object();
    hook("getBuffer", f.getBuffer, reinterpret_cast<void*>(&onGetBuffer), reinterpret_cast<void**>(&o_getBuffer));
    hook("releaseBuffer", f.releaseBuffer, reinterpret_cast<void*>(&onReleaseBuffer), reinterpret_cast<void**>(&o_releaseBuffer));
    hook("objectVolume", f.objVolume, reinterpret_cast<void*>(&onObjVolume), reinterpret_cast<void**>(&o_objVolume));
    hook("objectPosition", f.objPosition, reinterpret_cast<void*>(&onObjPosition), reinterpret_cast<void**>(&o_objPosition));
    hook("objectBuffer", f.objBuffer, reinterpret_cast<void*>(&onObjBuffer), reinterpret_cast<void**>(&o_objBuffer));
    hook("end", f.end, reinterpret_cast<void*>(&onEnd), reinterpret_cast<void**>(&o_end));
    hook("begin", f.begin, reinterpret_cast<void*>(&onBegin), reinterpret_cast<void**>(&o_begin));
    // One function can serve several kinds: then one hook hears them all.
    hook("releaseObject", f.release[0], reinterpret_cast<void*>(&onRelease<0>), reinterpret_cast<void**>(&o_release[0]));
    if (f.release[1] && f.release[1] == f.release[0]) g_how.set("releaseSpatial", "hooked");
    else hook("releaseSpatial", f.release[1], reinterpret_cast<void*>(&onRelease<1>), reinterpret_cast<void**>(&o_release[1]));
    if (f.release[2] && (f.release[2] == f.release[0] || f.release[2] == f.release[1])) g_how.set("releaseMixed", "hooked");
    else hook("releaseMixed", f.release[2], reinterpret_cast<void*>(&onRelease<2>), reinterpret_cast<void**>(&o_release[2]));
    if (!f.plain.empty()) g_how.set("plainWhy", f.plain);
    if (!f.spatial.empty()) g_how.set("spatialWhy", f.spatial);
}

Json tapAnswer(double ms) {
    static std::mutex once;
    {
        std::lock_guard<std::mutex> lock(once);
        if (!g_head) {
            const std::wstring name = L"Local\\AuteurSound-" + std::to_wstring(GetCurrentProcessId());
            g_map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(SoundTapHeader), name.c_str());
            auto* head = g_map ? static_cast<SoundTapHeader*>(MapViewOfFile(g_map, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(SoundTapHeader))) : nullptr;
            if (!head) {
                if (g_map) CloseHandle(g_map);
                g_map = nullptr;
                return Json::object().set("failed", "no shared memory for the sound");
            }
            memset(head, 0, sizeof *head);
            head->version = kSoundTapVersion;
            head->pid = GetCurrentProcessId();
            head->streams = kSoundStreams;
            head->magic = kSoundTapMagic;
            MemoryBarrier();
            g_head = head;
        }
    }
    // Wanted from here on, so that the watch takes the recording along if the output changes this moment.
    const int64_t until = clock100ns() + int64_t(ms * 10000);
    if (until > g_head->wantedUntil) g_head->wantedUntil = until;
    Json output = outputAnswer(true, false);
    if (output.str("from") == "windows") tapSource();
    Json how;
    bool hooked;
    {
        std::lock_guard<std::mutex> lock(g_sourceLock);
        how = g_how;
        hooked = !g_hooks.empty();
    }
    if (!how.isObj()) how = Json::object();
    Json v = Json::object().set("pid", double(GetCurrentProcessId())).set("hooks", how);
    if (output.str("from") != "auteur" && !(output.str("from") == "windows" && hooked)) {
        const std::string why = output.str("from") == "windows" ? how.str("plainWhy") : output.str("why");
        return v.set("output", std::move(output)).set("failed", why.empty() ? "no sound function could be hooked" : why);
    }
    Json list = Json::array();
    for (auto& s : g_head->stream)
        if (s.owner) list.push(Json::object().set("kind", s.kind == 2 ? "spatial" : "mixed").set("rate", double(s.rate)).set("frames", double(s.written)).set("blocks", double(s.blocks)).set("peak", double(s.peak)));
    const auto lost = [](SoundTapLost why) { return double(g_head->lost[why]); };
    return v.set("output", std::move(output)).set("streams", std::move(list))
        .set("lost", Json::object().set("moreStreamsThanRings", lost(kLostStream)).set("otherLayout", lost(kLostLayout)).set("tooLong", lost(kLostLong)).set("unfinishedObjects", lost(kLostObject)))
        .set("faults", double(g_faults))
        .set("mixChannels", double(g_mix.Format.nChannels)).set("mixRate", double(g_mix.Format.nSamplesPerSec)).set("mixFloat", g_mixFloat);
}

void soundTapTake(uint64_t owner, uint32_t kind, uint32_t rate, const float* stereo, uint32_t frames) {
    if (frames > 4096) return;
    AcquireSRWLockExclusive(&g_lock);
    if (wanted()) put(owner, kind, rate, stereo, frames);
    ReleaseSRWLockExclusive(&g_lock);
}

void soundTapLate(uint64_t passes) { if (g_head) InterlockedAdd64(&g_head->late, int64_t(passes)); }

}  // namespace ks
