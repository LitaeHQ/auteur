// Auteur - A sound output that swallows everything: what the game and XAudio2 get in place of an output Windows lacks.
//
// This runs in the copy of the addon's file that stays in the game (ownoutput.h) and is never unloaded: whoever got
// one of these objects may call it for as long as the process lives. Windows is told nothing of it and no other program
// sees it.
//
// It keeps real time: every 10 ms each running stream may hand over 480 frames more and has its event set, as a sound card
// at 48 kHz would. The samples go to the addon's tap, which copies them while somebody records.
#include "../ownoutput.h"
#include "json.h"

#include <audioclient.h>

#include <algorithm>
#include <atomic>
#include <new>

#pragma comment(lib, "ole32.lib")

namespace {

constexpr UINT32 kRate = 48000, kPass = 480, kMaxChannels = 8;

SRWLOCK g_lock = SRWLOCK_INIT;      // the list of streams and their counters; never held while calling anyone
std::atomic<bool> g_on{false}, g_real{false};
std::atomic<uint64_t> g_passes{0}, g_late{0}, g_spatialPasses{0}, g_mixedBlocks{0}, g_invalidated{0};
HANDLE g_ask = nullptr;  // set: look for a real output now

void give(const void* owner, uint32_t kind, const float* stereo, uint32_t frames) {
    if (g_on && frames) ks::soundTapTake(uint64_t(owner), kind, kRate, stereo, frames);
}

// One counter for whatever interfaces an object has; it goes with the last reference.
class Counted {
public:
    virtual ~Counted() = default;
    ULONG up() { return ++refs_; }
    ULONG down() {
        const ULONG n = --refs_;
        if (!n) delete this;
        return n;
    }
private:
    std::atomic<ULONG> refs_{1};
};
#define COUNTED \
    ULONG STDMETHODCALLTYPE AddRef() override { return up(); } \
    ULONG STDMETHODCALLTYPE Release() override { return down(); }
template <class T> HRESULT hand(T* p, void** out) {
    p->AddRef();
    *out = p;
    return S_OK;
}
// A new object as the interface T, or out of memory.
template <class T, class C> HRESULT fresh(C* made, T** out) {
    *out = made;
    return made ? S_OK : E_OUTOFMEMORY;
}

// ---- the clock: one thread for all streams -----------------------------------------------------------------------------
struct Stream {
    HANDLE event = nullptr;          // a handle of our own to the event of whoever plays
    bool running = false;            // under g_lock
    std::atomic<bool> gone{false};   // the output was taken away: every call says so from now on
    Stream* next = nullptr;
    const bool spatial;
    explicit Stream(bool s) : spatial(s) {}
    virtual void pass() = 0;         // under g_lock: 10 ms went by
    virtual ~Stream() { if (event) CloseHandle(event); }
    bool setEvent(HANDLE theirs) {
        HANDLE mine = nullptr;
        if (!theirs || !DuplicateHandle(GetCurrentProcess(), theirs, GetCurrentProcess(), &mine, 0, FALSE, DUPLICATE_SAME_ACCESS)) return false;
        AcquireSRWLockExclusive(&g_lock);
        std::swap(event, mine);
        ReleaseSRWLockExclusive(&g_lock);
        if (mine) CloseHandle(mine);
        return true;
    }
    void run(bool on) {
        AcquireSRWLockExclusive(&g_lock);
        running = on;
        ReleaseSRWLockExclusive(&g_lock);
    }
};
Stream* g_streams = nullptr;
bool g_clock = false;

DWORD WINAPI clockThread(void*) {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
    HANDLE timer = CreateWaitableTimerExW(nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
    LARGE_INTEGER f, now;
    QueryPerformanceFrequency(&f);
    QueryPerformanceCounter(&now);
    const int64_t step = f.QuadPart / 100;
    for (int64_t due = now.QuadPart + step;; due += step) {
        uint64_t slept = 0, missed = 0;
        QueryPerformanceCounter(&now);
        if (now.QuadPart < due) {
            LARGE_INTEGER wait;
            wait.QuadPart = -std::max<int64_t>(1, (due - now.QuadPart) * 10000000 / f.QuadPart);
            if (timer && SetWaitableTimer(timer, &wait, 0, nullptr, nullptr, FALSE)) WaitForSingleObject(timer, 100);
            else Sleep(DWORD(-wait.QuadPart / 10000));
        } else if (now.QuadPart - due > 10 * step) {  // over 100 ms behind (the computer slept): that time is lost, not caught up
            slept = uint64_t((now.QuadPart - due) / step);
            due += int64_t(slept) * step;
        }
        AcquireSRWLockExclusive(&g_lock);
        g_passes += 1 + slept;
        for (Stream* s = g_streams; s; s = s->next) {
            if (!s->running) continue;
            if (!s->gone) s->pass();
            // The game waits for this event and takes it by waiting. Still set: it did not come to the pass before this one,
            // which it will never make, however busy the computer was.
            if (s->spatial && !s->gone) missed += slept + (s->event && WaitForSingleObject(s->event, 0) == WAIT_OBJECT_0 ? 1 : 0);
            if (s->event) SetEvent(s->event);  // also when it is gone: whoever waits hears of it at the next call
        }
        g_late += missed;
        ReleaseSRWLockExclusive(&g_lock);
        if (missed) ks::soundTapLate(missed);
    }
}
void enter(Stream* s) {
    AcquireSRWLockExclusive(&g_lock);
    s->next = g_streams;
    g_streams = s;
    if (!g_clock) if (HANDLE t = CreateThread(nullptr, 0, clockThread, nullptr, 0, nullptr)) CloseHandle(t), g_clock = true;
    ReleaseSRWLockExclusive(&g_lock);
}
void leave(Stream* s) {
    AcquireSRWLockExclusive(&g_lock);
    for (Stream** p = &g_streams; *p; p = &(*p)->next) if (*p == s) { *p = s->next; break; }
    ReleaseSRWLockExclusive(&g_lock);
}
void takeAway(bool mixedToo) {
    AcquireSRWLockExclusive(&g_lock);
    for (Stream* s = g_streams; s; s = s->next) if (!s->gone && (s->spatial || mixedToo)) s->gone = true, ++g_invalidated;
    ReleaseSRWLockExclusive(&g_lock);
}

// ---- spatial sound: the game's own mix, one object a channel -----------------------------------------------------------
class SpatialStream;
class SpatialObject final : public ISpatialAudioObject, public Counted {
public:
    SpatialObject(SpatialStream* s, AudioObjectType t);
    ~SpatialObject() override;
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(ISpatialAudioObjectBase) || id == __uuidof(ISpatialAudioObject)) return hand(static_cast<ISpatialAudioObject*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE GetBuffer(BYTE** data, UINT32* bytes) override;
    HRESULT STDMETHODCALLTYPE SetEndOfStream(UINT32) override { ended = true; return S_OK; }
    HRESULT STDMETHODCALLTYPE IsActive(BOOL* active) override;
    HRESULT STDMETHODCALLTYPE GetAudioObjectType(AudioObjectType* t) override {
        if (!t) return E_POINTER;
        *t = type;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE SetPosition(float px, float py, float pz) override { x = px; y = py; z = pz; return S_OK; }
    HRESULT STDMETHODCALLTYPE SetVolume(float v) override { volume = v; return S_OK; }

    SpatialStream* const stream;
    SpatialObject* next = nullptr;
    const AudioObjectType type;
    bool filled = false, ended = false, over = false;
    float volume = 1, x = 0, y = 0, z = 0;
    float data[kPass]{};
};

class SpatialStream final : public ISpatialAudioObjectRenderStream, public Counted, public Stream {
public:
    SpatialStream() : Stream(true) { enter(this); }
    ~SpatialStream() override { leave(this); }
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(ISpatialAudioObjectRenderStreamBase) || id == __uuidof(ISpatialAudioObjectRenderStream)) return hand(static_cast<ISpatialAudioObjectRenderStream*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE GetAvailableDynamicObjectCount(UINT32* n) override {
        if (!n) return E_POINTER;
        *n = 0;
        return said();
    }
    HRESULT STDMETHODCALLTYPE GetService(REFIID, void** out) override {
        if (out) *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE Start() override { run(true); return said(); }
    HRESULT STDMETHODCALLTYPE Stop() override { run(false); return said(); }
    HRESULT STDMETHODCALLTYPE Reset() override { return said(); }
    HRESULT STDMETHODCALLTYPE BeginUpdatingAudioObjects(UINT32* dynamic, UINT32* frames) override {
        if (!dynamic || !frames) return E_POINTER;
        *dynamic = 0;
        *frames = 0;
        if (gone) return AUDCLNT_E_DEVICE_INVALIDATED;
        AcquireSRWLockExclusive(&own);
        memset(mix, 0, sizeof mix);
        for (SpatialObject* o = objects; o; o = o->next) o->filled = false;
        open = true;
        ReleaseSRWLockExclusive(&own);
        *frames = kPass;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE EndUpdatingAudioObjects() override {
        if (gone) return AUDCLNT_E_DEVICE_INVALIDATED;
        float done[2 * kPass];
        AcquireSRWLockExclusive(&own);
        const bool was = open;
        open = false;
        for (SpatialObject* o = objects; o; o = o->next) {
            if (was && o->filled) lay(*o);
            if (o->ended) o->over = true;
        }
        memcpy(done, mix, sizeof done);
        ReleaseSRWLockExclusive(&own);
        if (!was) return S_OK;
        ++g_spatialPasses;
        give(static_cast<Stream*>(this), 2, done, kPass);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE ActivateSpatialAudioObject(AudioObjectType type, ISpatialAudioObject** out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (gone) return AUDCLNT_E_DEVICE_INVALIDATED;
        if (type == AudioObjectType_Dynamic) return SPTLAUDCLNT_E_NO_MORE_OBJECTS;
        return fresh(new (std::nothrow) SpatialObject(this, type), out);
    }
    HRESULT said() const { return gone ? AUDCLNT_E_DEVICE_INVALIDATED : S_OK; }
    void pass() override {}
    void lay(SpatialObject& o) {  // under own: an object's samples over those of the pass
        float l, r;
        soundSides(o.type, o.x, o.y, o.z, l, r);
        for (UINT32 i = 0; i < kPass; ++i) {
            const float v = std::fabs(o.data[i]) < 16 ? o.data[i] * o.volume : 0;
            mix[i * 2] += v * l;
            mix[i * 2 + 1] += v * r;
        }
        o.filled = false;
    }
    SRWLOCK own = SRWLOCK_INIT;  // the objects and the mix
    SpatialObject* objects = nullptr;
    bool open = false;
    float mix[2 * kPass]{};
};

SpatialObject::SpatialObject(SpatialStream* s, AudioObjectType t) : stream(s), type(t) {
    stream->AddRef();  // an object may outlive the last pointer to its stream
    AcquireSRWLockExclusive(&stream->own);
    next = stream->objects;
    stream->objects = this;
    ReleaseSRWLockExclusive(&stream->own);
}
SpatialObject::~SpatialObject() {
    AcquireSRWLockExclusive(&stream->own);
    if (filled && stream->open) stream->lay(*this);  // let go inside its pass: its last block still sounds
    for (SpatialObject** p = &stream->objects; *p; p = &(*p)->next) if (*p == this) { *p = next; break; }
    ReleaseSRWLockExclusive(&stream->own);
    stream->Release();
}
HRESULT SpatialObject::GetBuffer(BYTE** out, UINT32* bytes) {
    if (!out || !bytes) return E_POINTER;
    *out = nullptr;
    *bytes = 0;
    if (stream->gone) return AUDCLNT_E_DEVICE_INVALIDATED;
    if (over) return SPTLAUDCLNT_E_RESOURCES_INVALIDATED;
    if (!stream->open) return SPTLAUDCLNT_E_OUT_OF_ORDER;
    memset(data, 0, sizeof data);
    filled = true;
    *out = reinterpret_cast<BYTE*>(data);
    *bytes = sizeof data;
    return S_OK;
}
HRESULT SpatialObject::IsActive(BOOL* active) {
    if (!active) return E_POINTER;
    *active = !over && !stream->gone;
    return S_OK;
}

bool isFloat(const WAVEFORMATEX* f) {
    return f->wBitsPerSample == 32 && (f->wFormatTag == WAVE_FORMAT_IEEE_FLOAT ||
        (f->wFormatTag == WAVE_FORMAT_EXTENSIBLE && f->cbSize >= 22 && reinterpret_cast<const WAVEFORMATEXTENSIBLE*>(f)->SubFormat.Data1 == WAVE_FORMAT_IEEE_FLOAT));
}
WAVEFORMATEX g_mono{WAVE_FORMAT_IEEE_FLOAT, 1, kRate, kRate * 4, 4, 32, 0};
bool monoFloat(const WAVEFORMATEX* f) { return f && f->nChannels == 1 && f->nSamplesPerSec == kRate && isFloat(f); }

class Formats final : public IAudioFormatEnumerator, public Counted {
public:
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(IAudioFormatEnumerator)) return hand(static_cast<IAudioFormatEnumerator*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE GetCount(UINT32* n) override {
        if (!n) return E_POINTER;
        *n = 1;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetFormat(UINT32 i, WAVEFORMATEX** f) override {
        if (!f) return E_POINTER;
        *f = i ? nullptr : &g_mono;
        return i ? E_INVALIDARG : S_OK;
    }
};

class SpatialClient final : public ISpatialAudioClient, public Counted {
public:
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(ISpatialAudioClient)) return hand(static_cast<ISpatialAudioClient*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    // Where a channel stands: a metre away, x to the right, y up, z behind the listener.
    HRESULT STDMETHODCALLTYPE GetStaticObjectPosition(AudioObjectType t, float* x, float* y, float* z) override {
        if (!x || !y || !z) return E_POINTER;
        struct At { AudioObjectType t; float deg, up; };
        static const At k[] = {
            {AudioObjectType_FrontLeft, -30, 0}, {AudioObjectType_FrontRight, 30, 0}, {AudioObjectType_FrontCenter, 0, 0}, {AudioObjectType_LowFrequency, 0, -0.5f},
            {AudioObjectType_SideLeft, -90, 0}, {AudioObjectType_SideRight, 90, 0}, {AudioObjectType_BackLeft, -150, 0}, {AudioObjectType_BackRight, 150, 0}, {AudioObjectType_BackCenter, 180, 0},
            {AudioObjectType_TopFrontLeft, -45, 0.7071f}, {AudioObjectType_TopFrontRight, 45, 0.7071f}, {AudioObjectType_TopBackLeft, -135, 0.7071f}, {AudioObjectType_TopBackRight, 135, 0.7071f},
            {AudioObjectType_BottomFrontLeft, -45, -0.7071f}, {AudioObjectType_BottomFrontRight, 45, -0.7071f}, {AudioObjectType_BottomBackLeft, -135, -0.7071f}, {AudioObjectType_BottomBackRight, 135, -0.7071f}};
        for (const auto& a : k) {
            if (a.t != t) continue;
            const float flat = std::sqrt(1 - a.up * a.up), rad = a.deg * 3.14159265f / 180;
            *x = std::sin(rad) * flat;
            *y = a.up;
            *z = -std::cos(rad) * flat;
            return S_OK;
        }
        *x = *y = *z = 0;
        return E_INVALIDARG;
    }
    HRESULT STDMETHODCALLTYPE GetNativeStaticObjectTypeMask(AudioObjectType* m) override {
        if (!m) return E_POINTER;
        *m = AudioObjectType(AudioObjectType_FrontLeft | AudioObjectType_FrontRight);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetMaxDynamicObjectCount(UINT32* n) override {
        if (!n) return E_POINTER;
        *n = 0;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetSupportedAudioObjectFormatEnumerator(IAudioFormatEnumerator** e) override { return e ? fresh(new (std::nothrow) Formats, e) : E_POINTER; }
    HRESULT STDMETHODCALLTYPE GetMaxFrameCount(const WAVEFORMATEX* f, UINT32* n) override {
        if (!n) return E_POINTER;
        *n = kPass;
        return IsAudioObjectFormatSupported(f);
    }
    HRESULT STDMETHODCALLTYPE IsAudioObjectFormatSupported(const WAVEFORMATEX* f) override { return monoFloat(f) ? S_OK : AUDCLNT_E_UNSUPPORTED_FORMAT; }
    HRESULT STDMETHODCALLTYPE IsSpatialAudioStreamAvailable(REFIID id, const PROPVARIANT*) override { return id == __uuidof(ISpatialAudioObjectRenderStream) ? S_OK : SPTLAUDCLNT_E_STREAM_NOT_AVAILABLE; }
    HRESULT STDMETHODCALLTYPE ActivateSpatialAudioStream(const PROPVARIANT* v, REFIID id, void** out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (!v || v->vt != VT_BLOB || v->blob.cbSize < sizeof(SpatialAudioObjectRenderStreamActivationParams) || !v->blob.pBlobData) return E_INVALIDARG;
        if (id != __uuidof(ISpatialAudioObjectRenderStream)) return E_NOINTERFACE;
        SpatialAudioObjectRenderStreamActivationParams p;
        memcpy(&p, v->blob.pBlobData, sizeof p);
        if (!monoFloat(p.ObjectFormat)) return AUDCLNT_E_UNSUPPORTED_FORMAT;
        if (!g_on || g_real) return AUDCLNT_E_DEVICE_INVALIDATED;
        auto* s = new (std::nothrow) SpatialStream;
        if (!s) return E_OUTOFMEMORY;
        if (!s->setEvent(p.EventHandle)) {
            s->Release();
            return E_INVALIDARG;
        }
        *out = static_cast<ISpatialAudioObjectRenderStream*>(s);
        return S_OK;
    }
};

// ---- a mixed stream: XAudio2's -----------------------------------------------------------------------------------------
class Mixed final : public IAudioClient3, public Counted, public Stream {
public:
    Mixed() : Stream(false) { enter(this); }
    ~Mixed() override {
        leave(this);
        delete[] buffer;
    }
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(IAudioClient) || id == __uuidof(IAudioClient2) || id == __uuidof(IAudioClient3)) return hand(static_cast<IAudioClient3*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    static bool takes(const WAVEFORMATEX* f) { return f && f->nSamplesPerSec == kRate && f->nChannels >= 1 && f->nChannels <= kMaxChannels && f->nBlockAlign == f->nChannels * 4 && isFloat(f); }
    HRESULT STDMETHODCALLTYPE Initialize(AUDCLNT_SHAREMODE mode, DWORD flags, REFERENCE_TIME length, REFERENCE_TIME, const WAVEFORMATEX* f, LPCGUID) override {
        if (gone) return AUDCLNT_E_DEVICE_INVALIDATED;
        if (buffer) return AUDCLNT_E_ALREADY_INITIALIZED;
        if (mode != AUDCLNT_SHAREMODE_SHARED) return AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED;
        if (!takes(f)) return AUDCLNT_E_UNSUPPORTED_FORMAT;
        channels = f->nChannels;
        // Two passes at least, two seconds at most, in whole passes.
        const int64_t frames = std::min<int64_t>(std::max<int64_t>(length, 0), 20000000) * kRate / 10000000;
        size = UINT32((std::max<int64_t>(frames, kPass * 2) + kPass - 1) / kPass * kPass);
        events = (flags & AUDCLNT_STREAMFLAGS_EVENTCALLBACK) != 0;
        buffer = new (std::nothrow) float[size_t(size) * channels]();
        return buffer ? S_OK : E_OUTOFMEMORY;
    }
    HRESULT STDMETHODCALLTYPE GetBufferSize(UINT32* n) override {
        if (!n) return E_POINTER;
        *n = size;
        return said();
    }
    HRESULT STDMETHODCALLTYPE GetStreamLatency(REFERENCE_TIME* t) override {
        if (!t) return E_POINTER;
        *t = 0;
        return said();
    }
    HRESULT STDMETHODCALLTYPE GetCurrentPadding(UINT32* n) override {
        if (!n) return E_POINTER;
        AcquireSRWLockShared(&g_lock);
        *n = queued;
        ReleaseSRWLockShared(&g_lock);
        return said();
    }
    HRESULT STDMETHODCALLTYPE IsFormatSupported(AUDCLNT_SHAREMODE mode, const WAVEFORMATEX* f, WAVEFORMATEX** close) override {
        if (close) *close = nullptr;
        if (mode != AUDCLNT_SHAREMODE_SHARED) return AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED;
        if (takes(f)) return S_OK;
        return close && SUCCEEDED(GetMixFormat(close)) ? S_FALSE : AUDCLNT_E_UNSUPPORTED_FORMAT;
    }
    HRESULT STDMETHODCALLTYPE GetMixFormat(WAVEFORMATEX** f) override {
        if (!f) return E_POINTER;
        auto* m = static_cast<WAVEFORMATEXTENSIBLE*>(CoTaskMemAlloc(sizeof(WAVEFORMATEXTENSIBLE)));
        *f = reinterpret_cast<WAVEFORMATEX*>(m);
        if (!m) return E_OUTOFMEMORY;
        m->Format = {WAVE_FORMAT_EXTENSIBLE, 2, kRate, kRate * 8, 8, 32, 22};
        m->Samples.wValidBitsPerSample = 32;
        m->dwChannelMask = SPEAKER_FRONT_LEFT | SPEAKER_FRONT_RIGHT;
        m->SubFormat = {WAVE_FORMAT_IEEE_FLOAT, 0, 0x10, {0x80, 0, 0, 0xAA, 0, 0x38, 0x9B, 0x71}};
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetDevicePeriod(REFERENCE_TIME* usual, REFERENCE_TIME* least) override {
        if (usual) *usual = 100000;
        if (least) *least = 100000;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Start() override {
        const HRESULT hr = said();
        if (FAILED(hr)) return hr;
        if (events && !event) return AUDCLNT_E_EVENTHANDLE_NOT_SET;
        run(true);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Stop() override { run(false); return said(); }
    HRESULT STDMETHODCALLTYPE Reset() override {
        AcquireSRWLockExclusive(&g_lock);
        queued = 0;
        played = 0;
        ReleaseSRWLockExclusive(&g_lock);
        return said();
    }
    HRESULT STDMETHODCALLTYPE SetEventHandle(HANDLE h) override { return !events ? AUDCLNT_E_EVENTHANDLE_NOT_EXPECTED : setEvent(h) ? S_OK : E_INVALIDARG; }
    HRESULT STDMETHODCALLTYPE GetService(REFIID id, void** out) override;
    HRESULT STDMETHODCALLTYPE IsOffloadCapable(AUDIO_STREAM_CATEGORY, BOOL* yes) override {
        if (!yes) return E_POINTER;
        *yes = FALSE;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE SetClientProperties(const AudioClientProperties*) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE GetBufferSizeLimits(const WAVEFORMATEX*, BOOL, REFERENCE_TIME*, REFERENCE_TIME*) override { return AUDCLNT_E_OFFLOAD_MODE_ONLY; }
    HRESULT STDMETHODCALLTYPE GetSharedModeEnginePeriod(const WAVEFORMATEX* f, UINT32* usual, UINT32* unit, UINT32* least, UINT32* most) override {
        if (!usual || !unit || !least || !most) return E_POINTER;
        *usual = *unit = *least = *most = kPass;
        return takes(f) ? S_OK : AUDCLNT_E_UNSUPPORTED_FORMAT;
    }
    HRESULT STDMETHODCALLTYPE GetCurrentSharedModeEnginePeriod(WAVEFORMATEX** f, UINT32* n) override {
        if (!n) return E_POINTER;
        *n = kPass;
        return GetMixFormat(f);
    }
    HRESULT STDMETHODCALLTYPE InitializeSharedAudioStream(DWORD flags, UINT32, const WAVEFORMATEX* f, LPCGUID session) override { return Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 0, 0, f, session); }

    HRESULT said() const { return gone ? AUDCLNT_E_DEVICE_INVALIDATED : buffer ? S_OK : AUDCLNT_E_NOT_INITIALIZED; }
    void pass() override {
        const UINT32 n = std::min(queued, kPass);
        queued -= n;
        played += n;
    }
    float* buffer = nullptr;
    UINT32 channels = 0, size = 0, queued = 0, lent = 0;
    uint64_t played = 0;
    bool events = false;
};

class MixedService final : public IAudioRenderClient, public IAudioClock, public Counted {
public:
    explicit MixedService(Mixed* c) : client(c) { client->AddRef(); }
    ~MixedService() override { client->Release(); }
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(IAudioRenderClient)) return hand(static_cast<IAudioRenderClient*>(this), out);
        if (id == __uuidof(IAudioClock)) return hand(static_cast<IAudioClock*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE GetBuffer(UINT32 frames, BYTE** data) override {
        if (!data) return E_POINTER;
        *data = nullptr;
        if (client->gone) return AUDCLNT_E_DEVICE_INVALIDATED;
        if (client->lent) return AUDCLNT_E_OUT_OF_ORDER;
        AcquireSRWLockShared(&g_lock);
        const UINT32 room = client->size - client->queued;
        ReleaseSRWLockShared(&g_lock);
        if (frames > room) return AUDCLNT_E_BUFFER_TOO_LARGE;
        client->lent = frames;
        *data = reinterpret_cast<BYTE*>(client->buffer);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE ReleaseBuffer(UINT32 frames, DWORD flags) override {
        const UINT32 lent = client->lent;
        client->lent = 0;
        if (client->gone) return AUDCLNT_E_DEVICE_INVALIDATED;
        if (!frames) return S_OK;
        if (!lent) return AUDCLNT_E_OUT_OF_ORDER;
        if (frames > lent) return AUDCLNT_E_INVALID_SIZE;
        AcquireSRWLockExclusive(&g_lock);
        client->queued += frames;
        ReleaseSRWLockExclusive(&g_lock);
        ++g_mixedBlocks;
        const UINT32 ch = client->channels;
        const bool silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0;
        float lr[2 * kPass];
        for (UINT32 at = 0; at < frames; at += kPass) {
            const UINT32 n = std::min(kPass, frames - at);
            for (UINT32 i = 0; i < n; ++i) {
                const float* f = client->buffer + size_t(at + i) * ch;
                lr[i * 2] = silent ? 0 : f[0];
                lr[i * 2 + 1] = silent ? 0 : f[ch > 1 ? 1 : 0];
            }
            give(static_cast<Stream*>(client), 1, lr, n);
        }
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetFrequency(UINT64* f) override {
        if (!f) return E_POINTER;
        *f = kRate;
        return client->said();
    }
    HRESULT STDMETHODCALLTYPE GetPosition(UINT64* position, UINT64* at) override {
        if (!position) return E_POINTER;
        AcquireSRWLockShared(&g_lock);
        *position = client->played;
        ReleaseSRWLockShared(&g_lock);
        if (at) {
            LARGE_INTEGER c, f;
            QueryPerformanceCounter(&c);
            QueryPerformanceFrequency(&f);
            *at = UINT64(c.QuadPart / f.QuadPart * 10000000 + c.QuadPart % f.QuadPart * 10000000 / f.QuadPart);
        }
        return client->said();
    }
    HRESULT STDMETHODCALLTYPE GetCharacteristics(DWORD* c) override {
        if (!c) return E_POINTER;
        *c = 0;
        return S_OK;
    }
    Mixed* const client;
};
HRESULT Mixed::GetService(REFIID id, void** out) {
    if (!out) return E_POINTER;
    *out = nullptr;
    HRESULT hr = said();
    if (FAILED(hr)) return hr;
    auto* s = new (std::nothrow) MixedService(this);
    if (!s) return E_OUTOFMEMORY;
    hr = s->QueryInterface(id, out);
    s->down();
    return hr;
}

// ---- the output, and the list with only it -----------------------------------------------------------------------------
constexpr PROPERTYKEY kFormFactor{{0x1da5d803, 0xd492, 0x4edd, {0x8c, 0x23, 0xe0, 0xc0, 0xff, 0xee, 0x7f, 0x0e}}, 0};      // PKEY_AudioEndpoint_FormFactor
constexpr PROPERTYKEY kFriendlyName{{0xa45c254e, 0xdf1c, 0x4efd, {0x80, 0x20, 0x67, 0xd1, 0x46, 0xa8, 0x50, 0xe0}}, 14};  // PKEY_Device_FriendlyName
bool same(REFPROPERTYKEY a, REFPROPERTYKEY b) { return a.pid == b.pid && a.fmtid == b.fmtid; }
class Properties final : public IPropertyStore, public Counted {
public:
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(IPropertyStore)) return hand(static_cast<IPropertyStore*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE GetCount(DWORD* n) override {
        if (!n) return E_POINTER;
        *n = 0;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetAt(DWORD, PROPERTYKEY*) override { return E_INVALIDARG; }
    HRESULT STDMETHODCALLTYPE GetValue(REFPROPERTYKEY key, PROPVARIANT* v) override {
        if (!v) return E_POINTER;
        PropVariantInit(v);  // a property without a value is VT_EMPTY, not an error
        if (same(key, kFormFactor)) v->vt = VT_UI4, v->ulVal = Speakers;
        else if (same(key, kFriendlyName)) {
            static const wchar_t name[] = L"Auteur (no output)";
            if (!(v->pwszVal = static_cast<LPWSTR>(CoTaskMemAlloc(sizeof name)))) return E_OUTOFMEMORY;
            memcpy(v->pwszVal, name, sizeof name);
            v->vt = VT_LPWSTR;
        }
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE SetValue(REFPROPERTYKEY, REFPROPVARIANT) override { return E_ACCESSDENIED; }
    HRESULT STDMETHODCALLTYPE Commit() override { return S_OK; }
};

class Device final : public IMMDevice, public IMMEndpoint, public Counted {
public:
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(IMMDevice)) return hand(static_cast<IMMDevice*>(this), out);
        if (id == __uuidof(IMMEndpoint)) return hand(static_cast<IMMEndpoint*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE Activate(REFIID id, DWORD, PROPVARIANT*, void** out) override {
        if (!out) return E_POINTER;
        *out = nullptr;
        if (!g_on || g_real) return AUDCLNT_E_DEVICE_INVALIDATED;
        if (id == __uuidof(ISpatialAudioClient)) return fresh(new (std::nothrow) SpatialClient, reinterpret_cast<ISpatialAudioClient**>(out));
        if (id == __uuidof(IAudioClient) || id == __uuidof(IAudioClient2) || id == __uuidof(IAudioClient3)) return fresh(new (std::nothrow) Mixed, reinterpret_cast<IAudioClient3**>(out));
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE OpenPropertyStore(DWORD, IPropertyStore** p) override { return p ? fresh(new (std::nothrow) Properties, p) : E_POINTER; }
    HRESULT STDMETHODCALLTYPE GetId(LPWSTR* id) override {
        if (!id) return E_POINTER;
        if (!(*id = static_cast<LPWSTR>(CoTaskMemAlloc(sizeof kOwnOutputId)))) return E_OUTOFMEMORY;
        memcpy(*id, kOwnOutputId, sizeof kOwnOutputId);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetState(DWORD* s) override {
        if (!s) return E_POINTER;
        *s = DEVICE_STATE_ACTIVE;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetDataFlow(EDataFlow* f) override {
        if (!f) return E_POINTER;
        *f = eRender;
        return S_OK;
    }
};
class Devices final : public IMMDeviceCollection, public Counted {
public:
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(IMMDeviceCollection)) return hand(static_cast<IMMDeviceCollection*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE GetCount(UINT* n) override {
        if (!n) return E_POINTER;
        *n = 1;
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Item(UINT i, IMMDevice** d) override {
        if (!d) return E_POINTER;
        *d = nullptr;
        return i ? E_INVALIDARG : fresh(new (std::nothrow) Device, d);
    }
};

// XAudio2 opens "whatever the output is" and hears on another thread that it is open: here from a thread of the copy.
class Opening final : public IActivateAudioInterfaceAsyncOperation, public Counted {
public:
    Opening(REFIID what, IActivateAudioInterfaceCompletionHandler* tell) : what_(what), tell_(tell) { tell_->AddRef(); }
    ~Opening() override {
        if (made_) made_->Release();
        tell_->Release();
    }
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(IAgileObject) || id == __uuidof(IActivateAudioInterfaceAsyncOperation)) return hand(static_cast<IActivateAudioInterfaceAsyncOperation*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE GetActivateResult(HRESULT* result, IUnknown** made) override {
        if (!result || !made) return E_POINTER;
        *result = result_;
        *made = made_;
        if (made_) made_->AddRef();
        return S_OK;
    }
    static DWORD WINAPI open(void* self) {
        auto* o = static_cast<Opening*>(self);
        CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        Device d;
        o->result_ = d.Activate(o->what_, CLSCTX_ALL, nullptr, reinterpret_cast<void**>(&o->made_));
        o->tell_->ActivateCompleted(o);
        o->Release();
        CoUninitialize();
        return 0;
    }
private:
    const IID what_;
    IActivateAudioInterfaceCompletionHandler* const tell_;
    HRESULT result_ = E_PENDING;
    IUnknown* made_ = nullptr;
};

// ---- the watch for a real output ---------------------------------------------------------------------------------------
class Notices final : public IMMNotificationClient, public Counted {
public:
    COUNTED
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
        if (!out) return E_POINTER;
        if (id == __uuidof(IUnknown) || id == __uuidof(IMMNotificationClient)) return hand(static_cast<IMMNotificationClient*>(this), out);
        *out = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT look() {
        SetEvent(g_ask);
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE OnDeviceStateChanged(LPCWSTR, DWORD) override { return look(); }
    HRESULT STDMETHODCALLTYPE OnDeviceAdded(LPCWSTR) override { return look(); }
    HRESULT STDMETHODCALLTYPE OnDeviceRemoved(LPCWSTR) override { return look(); }
    HRESULT STDMETHODCALLTYPE OnDefaultDeviceChanged(EDataFlow, ERole, LPCWSTR) override { return look(); }
    HRESULT STDMETHODCALLTYPE OnPropertyValueChanged(LPCWSTR, const PROPERTYKEY) override { return S_OK; }
};
// Hears of outputs that come and go, and takes a recording that is running along: to the real one, or to ours.
DWORD WINAPI watchThread(void*) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    ks::AskWindows asking;
    IMMDeviceEnumerator* e = nullptr;
    static Notices notices;
    for (;;) {
        if (!e && SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&e)))) e->RegisterEndpointNotificationCallback(&notices);
        IMMDevice* d = nullptr;
        const HRESULT hr = e ? e->GetDefaultAudioEndpoint(eRender, eConsole, &d) : E_FAIL;
        if (d) d->Release();
        const bool none = hr == HRESULT_FROM_WIN32(ERROR_NOT_FOUND);
        if ((ks::tapWanted() || ks::silenceAsked()) && SUCCEEDED(hr)) ks::tapSource();  // first the hooks, then the game may go there
        if (ks::tapWanted()) {
            std::string why;
            if (none && !g_on) ks::outputGive(why);
        }
        if (SUCCEEDED(hr) || none) ks::ownReal(SUCCEEDED(hr));
        WaitForSingleObject(g_ask, 2000);  // a notice from Windows, or simply two seconds
    }
}

}  // namespace

namespace ks {

IMMDevice* ownDevice() { return g_on && !g_real ? new (std::nothrow) Device : nullptr; }
IMMDeviceCollection* ownDevices() { return g_on && !g_real ? new (std::nothrow) Devices : nullptr; }

HRESULT ownActivate(REFIID what, IActivateAudioInterfaceCompletionHandler* tell, IActivateAudioInterfaceAsyncOperation** out) {
    if (!tell || !out) return E_POINTER;
    *out = nullptr;
    auto* o = new (std::nothrow) Opening(what, tell);
    if (!o) return E_OUTOFMEMORY;
    o->AddRef();  // the thread's
    HANDLE t = CreateThread(nullptr, 0, &Opening::open, o, 0, nullptr);
    if (!t) {
        o->Release();
        o->Release();
        return E_OUTOFMEMORY;
    }
    CloseHandle(t);
    *out = o;
    return S_OK;
}

void ownSet(bool on) {
    g_on = on;
    if (!on) takeAway(false);  // XAudio2 does not come back from that: its stream runs on, unheard
}
void ownReal(bool real) {
    g_real = real;
    if (real) takeAway(true);  // what plays goes to the real one from now on
}

bool ownWatch() {
    static SRWLOCK once = SRWLOCK_INIT;
    static bool runs = false;
    AcquireSRWLockExclusive(&once);
    if (!runs) {
        g_ask = CreateEventW(nullptr, FALSE, FALSE, nullptr);
        if (HANDLE t = CreateThread(nullptr, 0, watchThread, nullptr, 0, nullptr)) CloseHandle(t), runs = true;
    }
    ReleaseSRWLockExclusive(&once);
    return runs;
}

OwnOutputState ownState() {
    OwnOutputState s{};
    s.on = g_on;
    s.real = g_real;
    AcquireSRWLockShared(&g_lock);
    for (Stream* k = g_streams; k; k = k->next) if (k->running && !k->gone) ++(k->spatial ? s.spatial : s.mixed);
    ReleaseSRWLockShared(&g_lock);
    s.passes = g_passes;
    s.late = g_late;
    s.spatialPasses = g_spatialPasses;
    s.mixedBlocks = g_mixedBlocks;
    s.invalidated = g_invalidated;
    return s;
}

}  // namespace ks
