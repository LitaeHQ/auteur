#include "media.h"

#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <audiopolicy.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mmdeviceapi.h>
#include <propvarutil.h>
#include <winrt/base.h>

#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <memory>
#include <mutex>
#include <thread>

// ---- sound ----------------------------------------------------------------------------------------------------

namespace {
// Agile (C++/WinRT's default): Windows calls it back on a thread of its own.
struct Activated : winrt::implements<Activated, IActivateAudioInterfaceCompletionHandler> {
    HANDLE done = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    HRESULT hr = E_FAIL;
    winrt::com_ptr<IAudioClient> client;
    ~Activated() { CloseHandle(done); }
    HRESULT STDMETHODCALLTYPE ActivateCompleted(IActivateAudioInterfaceAsyncOperation* op) override {
        HRESULT res = E_FAIL;
        winrt::com_ptr<::IUnknown> unk;
        hr = op->GetActivateResult(&res, unk.put());
        if (SUCCEEDED(hr)) hr = res;
        if (SUCCEEDED(hr)) client = unk.as<IAudioClient>();
        SetEvent(done);
        return S_OK;
    }
};
}  // namespace

bool AudioCap::start(DWORD pid, Sink sink, std::string& why) {
    sink_ = std::move(sink);
    AUDIOCLIENT_ACTIVATION_PARAMS p{};
    p.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    p.ProcessLoopbackParams.TargetProcessId = pid;
    p.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
    PROPVARIANT pv{};
    pv.vt = VT_BLOB;
    pv.blob.cbSize = sizeof p;
    pv.blob.pBlobData = reinterpret_cast<BYTE*>(&p);
    auto handler = winrt::make_self<Activated>();
    winrt::com_ptr<IActivateAudioInterfaceAsyncOperation> op;
    HRESULT hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient), &pv, handler.get(), op.put());
    if (FAILED(hr)) { why = "process loopback is not available (it needs Windows 10 2004 or later): " + hresultText(hr); return false; }
    if (WaitForSingleObject(handler->done, 3000) != WAIT_OBJECT_0) { why = "process loopback did not answer"; return false; }
    if (FAILED(handler->hr)) { why = "process loopback refused: " + hresultText(handler->hr); return false; }
    auto client = handler->client;
    WAVEFORMATEX wf{};
    wf.wFormatTag = WAVE_FORMAT_PCM;
    wf.nChannels = kChannels;
    wf.nSamplesPerSec = kRate;
    wf.wBitsPerSample = 16;
    wf.nBlockAlign = kChannels * 2;
    wf.nAvgBytesPerSec = kRate * wf.nBlockAlign;
    hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED,
                            AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
                            2000000, 0, &wf, nullptr);
    if (FAILED(hr)) { why = "the sound capture did not start: " + hresultText(hr); return false; }
    ev_ = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    client->SetEventHandle(ev_);
    winrt::com_ptr<IAudioCaptureClient> cap;
    hr = client->GetService(IID_PPV_ARGS(cap.put()));
    if (FAILED(hr)) { why = "no capture service: " + hresultText(hr); return false; }
    hr = client->Start();
    if (FAILED(hr)) { why = "the sound capture did not start: " + hresultText(hr); return false; }
    client_ = client.detach();
    capture_ = cap.detach();
    stop_ = false;
    th_ = std::thread([this] {
        CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        auto* c = static_cast<IAudioCaptureClient*>(capture_);
        while (!stop_) {
            WaitForSingleObject(ev_, 50);
            UINT32 n = 0;
            while (SUCCEEDED(c->GetNextPacketSize(&n)) && n) {
                BYTE* data = nullptr;
                UINT32 frames = 0;
                DWORD flags = 0;
                UINT64 pos = 0, qpc = 0;
                if (FAILED(c->GetBuffer(&data, &frames, &flags, &pos, &qpc))) break;
                const bool silent = (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0;
                // Without a time for the packet, it is taken to have just ended.
                const int64_t t = qpc ? int64_t(qpc) : qpcNow100ns() - int64_t(frames) * 10000000 / kRate;
                ++packets;
                lastPacketAt = qpcNow100ns();
                if (sink_) sink_(reinterpret_cast<const int16_t*>(data), frames, t, silent);
                c->ReleaseBuffer(frames);
            }
            if (sink_) sink_(nullptr, 0, 0, true);  // a tick: lets the timeline pad while nothing plays
        }
        CoUninitialize();
    });
    return true;
}

void AudioCap::stop() {
    if (th_.joinable()) {
        stop_ = true;
        th_.join();
    }
    if (client_) { static_cast<IAudioClient*>(client_)->Stop(); static_cast<IAudioClient*>(client_)->Release(); client_ = nullptr; }
    if (capture_) { static_cast<IAudioCaptureClient*>(capture_)->Release(); capture_ = nullptr; }
    if (ev_) { CloseHandle(ev_); ev_ = nullptr; }
}

void AudioTimeline::pad(uint64_t frames) {
    static const std::vector<int16_t> zeros(kRate / 10 * kChannels, 0);
    while (frames) {
        const uint32_t n = uint32_t(std::min<uint64_t>(frames, kRate / 10));
        if (out) out(zeros.data(), n, written);
        written += n;
        padded += n;
        frames -= n;
    }
}

void AudioTimeline::padTo(int64_t qpc) {
    if (qpc <= start) return;
    const uint64_t want = uint64_t((qpc - start) * kRate / 10000000);
    if (want > written) pad(want - written);
}

void AudioTimeline::packet(const int16_t* d, uint32_t n, int64_t qpc, bool silent) {
    if (!d || !n) return;
    const int64_t at = (qpc - start) * kRate / 10000000;  // where this packet belongs, in frames from the start
    if (at + int64_t(n) <= 0) return;                     // all of it before the start
    int64_t skip = 0;
    if (at < int64_t(written)) skip = int64_t(written) - at;  // overlaps what is written (or starts before the start)
    else if (at > int64_t(written) + kRate / 100) pad(uint64_t(at) - written);  // a gap of more than 10 ms
    if (skip >= int64_t(n)) { if (at >= 0) trimmed += n; return; }
    if (at >= 0) trimmed += uint64_t(skip);
    const uint32_t keep = n - uint32_t(skip);
    std::vector<int16_t> zero;
    const int16_t* src = d + skip * kChannels;
    if (silent) { zero.assign(size_t(keep) * kChannels, 0); src = zero.data(); }
    else {
        for (uint32_t i = 0; i < keep * kChannels; ++i) {
            const int v = std::abs(int(src[i]));
            peak = std::max(peak, v);
            sumsq += double(src[i]) * src[i];
        }
    }
    if (out) out(src, keep, written);
    written += keep;
    heard += keep;
}

std::string AudioTimeline::json() const {
    auto db = [](double v) { return v > 0 ? 20 * std::log10(v / 32768.0) : -120.0; };
    const double rms = written ? std::sqrt(sumsq / (double(written) * kChannels)) : 0;
    JOut o;
    // "present" means the process made a sound louder than -50 dBFS at some point: a quiet scene is not an error.
    const bool present = peak > 0 && db(peak) > -50;
    o.add("present", present).add("silent", !present).add("peakDb", std::round(db(peak) * 10) / 10).add("rmsDb", std::round(db(rms) * 10) / 10)
        .add("writtenMs", written * 1000.0 / kRate).add("fromProcessMs", heard * 1000.0 / kRate).add("silenceFilledMs", padded * 1000.0 / kRate)
        .add("lateTrimmedMs", trimmed * 1000.0 / kRate);
    return o.done();
}

// ---- Media Foundation -----------------------------------------------------------------------------------------

bool mfInit(std::string& why) {
    static HRESULT hr = MFStartup(MF_VERSION, MFSTARTUP_FULL);
    if (FAILED(hr)) { why = "Media Foundation did not start (an N edition of Windows without the Media Feature Pack?): " + hresultText(hr); return false; }
    return true;
}

Mp4Writer::~Mp4Writer() {
    if (w_) static_cast<IMFSinkWriter*>(w_)->Release();
}

// One try to start an encoder, with everything it touches: a try that never comes back keeps its own.
struct Mp4Writer::Start {
    std::wstring path;
    int W = 0, H = 0, fps = 30, bitrate = 0;
    bool audio = false, hw = false;
    IMFSinkWriter* w = nullptr;
    DWORD v = 0, a = 0;
    std::string why;
    std::mutex lock;
    std::condition_variable cv;
    bool done = false, left = false;
};
static std::atomic<int> g_standing{0};
bool encoderStands() { return g_standing > 0; }

void Mp4Writer::start(Start& s) {
    const int W = s.W, H = s.H, fps = s.fps;
    std::string& why = s.why;
    winrt::com_ptr<IMFAttributes> attrs;
    MFCreateAttributes(attrs.put(), 4);
    attrs->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, s.hw ? TRUE : FALSE);
    attrs->SetUINT32(MF_SINK_WRITER_DISABLE_THROTTLING, TRUE);
    attrs->SetGUID(MF_TRANSCODE_CONTAINERTYPE, MFTranscodeContainerType_MPEG4);
    winrt::com_ptr<IMFSinkWriter> w;
    HRESULT hr = MFCreateSinkWriterFromURL(s.path.c_str(), nullptr, attrs.get(), w.put());
    if (FAILED(hr)) { why = "cannot create " + narrow(s.path) + ": " + hresultText(hr); return; }
    // About 0.1 bit per pixel per frame: clean enough for a person to judge a scene, a few MB a minute at 720p.
    s.bitrate = s.bitrate ? s.bitrate : std::clamp(int(double(W) * H * fps * 0.1), 1500000, 20000000);
    winrt::com_ptr<IMFMediaType> vo, vi, ao, ai;
    MFCreateMediaType(vo.put());
    vo->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    vo->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_H264);
    vo->SetUINT32(MF_MT_AVG_BITRATE, s.bitrate);
    vo->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    MFSetAttributeSize(vo.get(), MF_MT_FRAME_SIZE, W, H);
    MFSetAttributeRatio(vo.get(), MF_MT_FRAME_RATE, fps, 1);
    MFSetAttributeRatio(vo.get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
    hr = w->AddStream(vo.get(), &s.v);
    MFCreateMediaType(vi.put());
    vi->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    vi->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_RGB32);
    vi->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    vi->SetUINT32(MF_MT_DEFAULT_STRIDE, UINT32(W * 4));  // top-down rows
    MFSetAttributeSize(vi.get(), MF_MT_FRAME_SIZE, W, H);
    MFSetAttributeRatio(vi.get(), MF_MT_FRAME_RATE, fps, 1);
    MFSetAttributeRatio(vi.get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
    if (SUCCEEDED(hr)) hr = w->SetInputMediaType(s.v, vi.get(), nullptr);
    if (FAILED(hr)) { why = "H.264 video: " + hresultText(hr); return; }
    if (s.audio) {
        MFCreateMediaType(ao.put());
        ao->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
        ao->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_AAC);
        ao->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16);
        ao->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, kRate);
        ao->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, kChannels);
        ao->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 24000);  // 192 kbit/s
        hr = w->AddStream(ao.get(), &s.a);
        MFCreateMediaType(ai.put());
        ai->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
        ai->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
        ai->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16);
        ai->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, kRate);
        ai->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, kChannels);
        ai->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT, kChannels * 2);
        ai->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, kRate * kChannels * 2);
        if (SUCCEEDED(hr)) hr = w->SetInputMediaType(s.a, ai.get(), nullptr);
        if (FAILED(hr)) { why = "AAC sound: " + hresultText(hr); return; }
    }
    hr = w->BeginWriting();
    if (FAILED(hr)) { why = "the MP4 writer did not start: " + hresultText(hr); return; }
    s.w = w.detach();
}

bool Mp4Writer::take(Start& s, std::string& why) {
    if (!s.w) { why = s.why; return false; }
    w_ = s.w, v_ = s.v, a_ = s.a, bitrate = s.bitrate, at_ = s.path;
    encoder = s.hw ? "hardware or software H.264 (Windows' choice)" : "software H.264";
    return true;
}

bool Mp4Writer::open(const std::wstring& path, int w, int h, int fps, bool audio, std::string& why) {
    if (!mfInit(why)) return false;
    W = w;
    H = h;
    audio_ = audio;
    path_ = path;
    std::string first;
    const auto given = [&](Start& s, bool hw) { s.path = hw ? path + L".part" : path, s.W = w, s.H = h, s.fps = fps, s.bitrate = askBitrate, s.audio = audio, s.hw = hw; };
    // The card's encoder now and then never comes back from its start (seen after two that did, on a busy computer). It is
    // waited for a while, under a name of its own; then the software one takes over. While one stands no other is tried.
    if (encoderStands()) first = "an encoder of the graphics card stands still";
    else {
        static const bool stuck = GetEnvironmentVariableW(L"AUTEUR_ENCODER_STANDS", nullptr, 0) > 0;  // for its test
        auto s = std::make_shared<Start>();
        given(*s, true);
        std::thread([s] {
            const HRESULT co = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
            if (stuck) Sleep(INFINITE);
            start(*s);
            bool left;
            { std::lock_guard<std::mutex> l(s->lock); s->done = true; left = s->left; }
            s->cv.notify_all();
            if (left) {  // it came back after all, and nobody wants it any more
                if (s->w) s->w->Release();
                DeleteFileW(s->path.c_str());
                --g_standing;
            }
            if (SUCCEEDED(co)) CoUninitialize();
        }).detach();
        std::unique_lock<std::mutex> l(s->lock);
        if (s->cv.wait_for(l, std::chrono::seconds(8), [&] { return s->done; })) {
            if (take(*s, first)) return true;
            DeleteFileW(s->path.c_str());
        } else {
            s->left = true;
            ++g_standing;
            first = "the encoder of the graphics card did not start within 8 s";
        }
    }
    // Some hardware encoders refuse RGB input through the sink writer; the software one takes it.
    Start soft;
    given(soft, false);
    start(soft);
    if (take(soft, why)) { encoder += " (" + first + ")"; return true; }
    why = first + "; without hardware: " + why;
    return false;
}

bool Mp4Writer::video(const Image& f, int64_t t, int64_t dur, std::string& why) {
    winrt::com_ptr<IMFMediaBuffer> buf;
    const DWORD n = DWORD(W) * H * 4;
    HRESULT hr = MFCreateMemoryBuffer(n, buf.put());
    BYTE* p = nullptr;
    if (SUCCEEDED(hr)) hr = buf->Lock(&p, nullptr, nullptr);
    if (FAILED(hr)) { why = "no buffer: " + hresultText(hr); return false; }
    memcpy(p, f.px.data(), n);
    buf->Unlock();
    buf->SetCurrentLength(n);
    winrt::com_ptr<IMFSample> s;
    MFCreateSample(s.put());
    s->AddBuffer(buf.get());
    s->SetSampleTime(t);
    s->SetSampleDuration(dur);
    std::lock_guard<std::mutex> l(m_);
    hr = static_cast<IMFSinkWriter*>(w_)->WriteSample(v_, s.get());
    if (FAILED(hr)) { why = "writing a frame failed: " + hresultText(hr); return false; }
    return true;
}

bool Mp4Writer::audio(const int16_t* d, uint32_t frames, uint64_t at, std::string& why) {
    if (!audio_ || !w_) return true;
    winrt::com_ptr<IMFMediaBuffer> buf;
    const DWORD n = frames * kChannels * 2;
    HRESULT hr = MFCreateMemoryBuffer(n, buf.put());
    BYTE* p = nullptr;
    if (SUCCEEDED(hr)) hr = buf->Lock(&p, nullptr, nullptr);
    if (FAILED(hr)) { why = "no buffer: " + hresultText(hr); return false; }
    memcpy(p, d, n);
    buf->Unlock();
    buf->SetCurrentLength(n);
    winrt::com_ptr<IMFSample> s;
    MFCreateSample(s.put());
    s->AddBuffer(buf.get());
    s->SetSampleTime(int64_t(at) * 10000000 / kRate);
    s->SetSampleDuration(int64_t(frames) * 10000000 / kRate);
    std::lock_guard<std::mutex> l(m_);
    hr = static_cast<IMFSinkWriter*>(w_)->WriteSample(a_, s.get());
    if (FAILED(hr)) { why = "writing sound failed: " + hresultText(hr); return false; }
    return true;
}

bool Mp4Writer::finish(std::string& why) {
    std::lock_guard<std::mutex> l(m_);
    if (!w_) return true;
    HRESULT hr = static_cast<IMFSinkWriter*>(w_)->Finalize();
    static_cast<IMFSinkWriter*>(w_)->Release();
    w_ = nullptr;
    if (FAILED(hr)) { why = "finishing the MP4 failed: " + hresultText(hr); return false; }
    if (at_ != path_ && !MoveFileExW(at_.c_str(), path_.c_str(), MOVEFILE_REPLACE_EXISTING)) { why = "the film is in " + narrow(at_) + " and could not be given its name (error " + std::to_string(GetLastError()) + ")"; return false; }
    return true;
}

std::string Probe::json() const {
    JOut o;
    o.add("ok", ok);
    if (!why.empty()) o.add("why", why);
    o.add("durationMs", std::round(durationMs)).add("videoFrames", videoFrames).add("width", width).add("height", height)
        .add("hasAudio", hasAudio).add("audioMs", std::round(audioMs));
    return o.done();
}

Probe probeFile(const std::wstring& path) {
    Probe p;
    if (!mfInit(p.why)) return p;
    winrt::com_ptr<IMFSourceReader> r;
    HRESULT hr = MFCreateSourceReaderFromURL(path.c_str(), nullptr, r.put());
    if (FAILED(hr)) { p.why = "the file does not open as media: " + hresultText(hr); return p; }
    PROPVARIANT v;
    PropVariantInit(&v);
    if (SUCCEEDED(r->GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE, MF_PD_DURATION, &v))) p.durationMs = v.uhVal.QuadPart / 10000.0;
    PropVariantClear(&v);
    winrt::com_ptr<IMFMediaType> vt;
    if (SUCCEEDED(r->GetNativeMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, vt.put()))) {
        UINT32 w = 0, h = 0;
        MFGetAttributeSize(vt.get(), MF_MT_FRAME_SIZE, &w, &h);
        p.width = w;
        p.height = h;
    }
    winrt::com_ptr<IMFMediaType> at;
    p.hasAudio = SUCCEEDED(r->GetNativeMediaType(MF_SOURCE_READER_FIRST_AUDIO_STREAM, 0, at.put()));
    // Count the compressed samples of each stream (no decoding: this reads the file's structure end to end).
    r->SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS, TRUE);
    DWORD vIndex = ~0u, aIndex = ~0u;
    for (DWORD i = 0;; ++i) {
        winrt::com_ptr<IMFMediaType> t;
        if (FAILED(r->GetNativeMediaType(i, 0, t.put()))) break;
        GUID major{};
        t->GetGUID(MF_MT_MAJOR_TYPE, &major);
        if (major == MFMediaType_Video && vIndex == ~0u) vIndex = i;
        if (major == MFMediaType_Audio && aIndex == ~0u) aIndex = i;
    }
    for (int guard = 0; guard < 1000000; ++guard) {
        DWORD idx = 0, flags = 0;
        LONGLONG ts = 0;
        winrt::com_ptr<IMFSample> s;
        if (FAILED(r->ReadSample(MF_SOURCE_READER_ANY_STREAM, 0, &idx, &flags, &ts, s.put()))) break;
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM) {
            r->SetStreamSelection(idx, FALSE);
            BOOL any = FALSE;
            for (DWORD i : {vIndex, aIndex}) { BOOL sel = FALSE; if (i != ~0u && SUCCEEDED(r->GetStreamSelection(i, &sel)) && sel) any = TRUE; }
            if (!any) break;
            continue;
        }
        if (!s) continue;
        if (idx == vIndex) ++p.videoFrames;
        if (idx == aIndex) {
            ++p.audioSamples;
            LONGLONG d = 0;
            s->GetSampleDuration(&d);
            p.audioMs = std::max(p.audioMs, (ts + d) / 10000.0);
        }
    }
    p.ok = p.videoFrames > 0 || p.audioSamples > 0;
    if (!p.ok) p.why = "the file holds no samples";
    return p;
}

bool decodeFrames(const std::wstring& path, int n, int maxW, std::vector<Image>& out, std::vector<double>& atMs, std::string& why) {
    if (!mfInit(why)) return false;
    winrt::com_ptr<IMFAttributes> a;
    MFCreateAttributes(a.put(), 1);
    a->SetUINT32(MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, TRUE);
    winrt::com_ptr<IMFSourceReader> r;
    HRESULT hr = MFCreateSourceReaderFromURL(path.c_str(), a.get(), r.put());
    if (FAILED(hr)) { why = "the clip does not open: " + hresultText(hr); return false; }
    r->SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS, FALSE);
    r->SetStreamSelection(MF_SOURCE_READER_FIRST_VIDEO_STREAM, TRUE);
    winrt::com_ptr<IMFMediaType> t;
    MFCreateMediaType(t.put());
    t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
    t->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_RGB32);
    hr = r->SetCurrentMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM, nullptr, t.get());
    if (FAILED(hr)) { why = "the clip's video does not decode to RGB: " + hresultText(hr); return false; }
    winrt::com_ptr<IMFMediaType> cur;
    r->GetCurrentMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM, cur.put());
    UINT32 w = 0, h = 0;
    MFGetAttributeSize(cur.get(), MF_MT_FRAME_SIZE, &w, &h);
    MFVideoArea ap{};
    if (SUCCEEDED(cur->GetBlob(MF_MT_MINIMUM_DISPLAY_APERTURE, reinterpret_cast<UINT8*>(&ap), sizeof ap, nullptr)) && ap.Area.cx > 0) {
        w = std::min<UINT32>(w, ap.Area.cx);
        h = std::min<UINT32>(h, ap.Area.cy);
    }
    PROPVARIANT v;
    PropVariantInit(&v);
    double dur = 0;
    if (SUCCEEDED(r->GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE, MF_PD_DURATION, &v))) dur = double(v.uhVal.QuadPart);
    PropVariantClear(&v);
    if (dur <= 0 || !w || !h) { why = "the clip has no duration or no picture size"; return false; }
    for (int i = 0; i < n; ++i) {
        const int64_t want = int64_t(dur * (i + 0.5) / n);
        PROPVARIANT pos;
        InitPropVariantFromInt64(want, &pos);
        r->SetCurrentPosition(GUID_NULL, pos);
        PropVariantClear(&pos);
        winrt::com_ptr<IMFSample> got;
        LONGLONG gotTs = 0;
        // After a seek the reader starts at the key frame before the position: read on to the wanted frame.
        for (int k = 0; k < 600; ++k) {
            DWORD idx = 0, flags = 0;
            LONGLONG ts = 0;
            winrt::com_ptr<IMFSample> s;
            if (FAILED(r->ReadSample(MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, &idx, &flags, &ts, s.put()))) break;
            if (s) { got = s; gotTs = ts; }
            if ((flags & MF_SOURCE_READERF_ENDOFSTREAM) || (s && ts + 1 >= want)) break;
        }
        if (!got) continue;
        winrt::com_ptr<IMFMediaBuffer> buf;
        got->ConvertToContiguousBuffer(buf.put());
        BYTE* p = nullptr;
        LONG pitch = 0;
        auto b2 = buf.try_as<IMF2DBuffer>();
        bool locked2d = b2 && SUCCEEDED(b2->Lock2D(&p, &pitch));
        DWORD len = 0;
        if (!locked2d) {
            if (FAILED(buf->Lock(&p, nullptr, &len))) continue;
            pitch = LONG(w * 4);
        }
        Image img;
        int ow, oh;
        fitSize(int(w), int(h), maxW, 0, ow, oh);
        // A negative pitch is a bottom-up picture: Lock2D's pointer is then the top row already.
        std::vector<uint8_t> top(size_t(w) * h * 4);
        for (UINT32 y = 0; y < h; ++y) memcpy(top.data() + size_t(y) * w * 4, p + ptrdiff_t(y) * pitch, size_t(w) * 4);
        if (locked2d) b2->Unlock2D(); else buf->Unlock();
        scaleBGRA(top.data(), int(w * 4), 0, 0, int(w), int(h), img, ow, oh);
        out.push_back(std::move(img));
        atMs.push_back(gotTs / 10000.0);
    }
    if (out.empty()) { why = "no frame of the clip decoded"; return false; }
    return true;
}

bool writeWav(const std::wstring& path, const std::vector<int16_t>& pcm, std::string& why) {
    std::vector<uint8_t> b(44 + pcm.size() * 2);
    auto u32 = [&](size_t at, uint32_t v) { memcpy(&b[at], &v, 4); };
    auto u16 = [&](size_t at, uint16_t v) { memcpy(&b[at], &v, 2); };
    memcpy(&b[0], "RIFF", 4);
    u32(4, uint32_t(36 + pcm.size() * 2));
    memcpy(&b[8], "WAVEfmt ", 8);
    u32(16, 16);
    u16(20, 1);
    u16(22, kChannels);
    u32(24, kRate);
    u32(28, kRate * kChannels * 2);
    u16(32, kChannels * 2);
    u16(34, 16);
    memcpy(&b[36], "data", 4);
    u32(40, uint32_t(pcm.size() * 2));
    if (!pcm.empty()) memcpy(&b[44], pcm.data(), pcm.size() * 2);
    return writeFile(path, b, why);
}

bool decodeSound(const std::wstring& path, std::vector<int16_t>& pcm, std::string& why) {
    if (!mfInit(why)) return false;
    winrt::com_ptr<IMFSourceReader> r;
    HRESULT hr = MFCreateSourceReaderFromURL(path.c_str(), nullptr, r.put());
    if (FAILED(hr)) { why = "the file does not open as media: " + hresultText(hr); return false; }
    const DWORD stream = DWORD(MF_SOURCE_READER_FIRST_AUDIO_STREAM);
    r->SetStreamSelection(DWORD(MF_SOURCE_READER_ALL_STREAMS), FALSE);
    if (FAILED(r->SetStreamSelection(stream, TRUE))) { why = "the file has no sound track"; return false; }
    winrt::com_ptr<IMFMediaType> t;
    MFCreateMediaType(t.put());
    t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
    t->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
    t->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16);
    t->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, kRate);
    t->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, kChannels);
    hr = r->SetCurrentMediaType(stream, nullptr, t.get());
    if (FAILED(hr)) { why = "the sound track does not decode to 48 kHz stereo: " + hresultText(hr); return false; }
    for (;;) {
        DWORD flags = 0;
        LONGLONG ts = 0;
        winrt::com_ptr<IMFSample> s;
        hr = r->ReadSample(stream, 0, nullptr, &flags, &ts, s.put());
        if (FAILED(hr)) { why = "the sound track stops decoding: " + hresultText(hr); return false; }
        if (s) {
            // Each sample goes where its time says: a gap in the track stays a gap.
            const size_t at = size_t(std::max<int64_t>(0, (ts * kRate + 5000000) / 10000000)) * kChannels;
            if (at > pcm.size() + kRate / 100 * kChannels) pcm.resize(at, 0);
            winrt::com_ptr<IMFMediaBuffer> b;
            BYTE* p = nullptr;
            DWORD n = 0;
            if (SUCCEEDED(s->ConvertToContiguousBuffer(b.put())) && SUCCEEDED(b->Lock(&p, nullptr, &n))) {
                pcm.insert(pcm.end(), reinterpret_cast<int16_t*>(p), reinterpret_cast<int16_t*>(p) + n / 2);
                b->Unlock();
            }
        }
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break;
        if (pcm.size() > size_t(kRate) * kChannels * 1800) { why = "longer than half an hour"; return false; }
    }
    if (pcm.empty()) { why = "the sound track holds no samples"; return false; }
    return true;
}

SoundOutputs soundOutputs(DWORD pid) {
    SoundOutputs out;
    winrt::com_ptr<IMMDeviceEnumerator> e;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(e.put())))) return out;
    winrt::com_ptr<IMMDeviceCollection> list;
    UINT n = 0;
    if (FAILED(e->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, list.put())) || FAILED(list->GetCount(&n))) return out;
    out.endpoints = int(n);
    for (UINT i = 0; i < n; ++i) {
        winrt::com_ptr<IMMDevice> d;
        winrt::com_ptr<IAudioSessionManager2> m;
        winrt::com_ptr<IAudioSessionEnumerator> se;
        int k = 0;
        if (FAILED(list->Item(i, d.put())) || FAILED(d->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr, m.put_void())) ||
            FAILED(m->GetSessionEnumerator(se.put())) || FAILED(se->GetCount(&k))) continue;
        for (int j = 0; j < k; ++j) {
            winrt::com_ptr<IAudioSessionControl> c;
            if (FAILED(se->GetSession(j, c.put()))) continue;
            auto c2 = c.try_as<IAudioSessionControl2>();
            DWORD owner = 0;
            if (!c2 || FAILED(c2->GetProcessId(&owner)) || owner != pid) continue;
            ++out.sessions;
            AudioSessionState st{};
            if (SUCCEEDED(c->GetState(&st)) && st == AudioSessionStateActive) out.active = true;
        }
    }
    return out;
}

std::string SoundOutputs::json() const {
    JOut o;
    o.add("endpoints", endpoints).add("sessions", sessions).add("active", active);
    return o.done();
}
