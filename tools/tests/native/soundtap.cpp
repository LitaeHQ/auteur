// The real detours of addon/src/engine/soundtap.cpp, driven with made-up streams and objects: no game, no sound device,
// nothing is played. Built and run by tools/tests/soundtap.test.mjs, one case a run: a case that crashes says so by its
// exit code. What the game lets go of is really given back to Windows here, so that touching it cannot go unnoticed.
#include "engine/soundtap.cpp"
#if __has_include("ownoutput.h")
#include "ownoutput.h"
#endif

#include <cstdio>
#include <cstring>

namespace ks {
Json envelope(const std::string&, const std::string&, const std::string&, Json, Json, std::vector<std::string>, const std::string&) { return Json(); }
OpModule::OpModule(const char*, bool (*)(std::string*), std::initializer_list<OpInfo>, OpHooks) {}
const SimAdapterV1* simAdapter() { return nullptr; }
#if __has_include("ownoutput.h")  // an output of the game's own: ownoutput.test.mjs
#if defined(SOUNDTAP_COPY)
bool askSound(const char*, const Json&, Json&, std::string&) { return false; }
Json outputAnswer(bool, bool) { return Json::object().set("from", "windows"); }
#else
OutputNow outputNow(bool) { return {"windows", "", true}; }
#endif
#if defined(SOUNDTAP_COPY)
AskWindows::AskWindows() : was(false) {}
#else
AskWindows::AskWindows() {}
#endif
AskWindows::~AskWindows() {}
#endif
}  // namespace ks
using namespace ks;

namespace {
BYTE* page() { return static_cast<BYTE*>(VirtualAlloc(nullptr, 4096, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE)); }
HRESULT STDMETHODCALLTYPE typeOf(void*, AudioObjectType* t) { *t = AudioObjectType_FrontLeft; return S_OK; }
HRESULT STDMETHODCALLTYPE none() { return S_OK; }
void* table[16];
struct Fake { void** v; BYTE* data; };
HRESULT STDMETHODCALLTYPE objectBuffer(void* self, BYTE** d, UINT32* n) { *d = static_cast<Fake*>(self)->data; *n = 480 * 4; return S_OK; }
HRESULT STDMETHODCALLTYPE endOk(void*) { return S_OK; }
#if defined(SOUNDTAP_PASSES)
HRESULT STDMETHODCALLTYPE beginOk(void*, UINT32* d, UINT32* n) { *d = 0; *n = 480; return S_OK; }
ULONG left = 0;  // what the game's Release answers: 0 is the last reference
ULONG STDMETHODCALLTYPE released(void*) { return left; }
void begin(void* stream) { UINT32 d, n; onBegin(stream, &d, &n); }
void release(void* what) { onRelease<0>(what); }
#else  // older code hears of neither
void begin(void*) {}
void release(void*) {}
#endif
DWORD toldFlags = 0;
float toldVolume = 1;
HRESULT STDMETHODCALLTYPE releaseOk(void*, UINT32, DWORD f) { toldFlags = f; return S_OK; }
HRESULT STDMETHODCALLTYPE volumeOk(void*, float v) { toldVolume = v; return S_OK; }
float* mixed;
HRESULT STDMETHODCALLTYPE mixedBuffer(void*, UINT32, BYTE** d) { *d = reinterpret_cast<BYTE*>(mixed); return S_OK; }
Fake* make() {
    auto* f = reinterpret_cast<Fake*>(page());
    f->v = table;
    f->data = page();
    for (int i = 0; i < 480; ++i) reinterpret_cast<float*>(f->data)[i] = 0.5f;
    return f;
}
void letGo(Fake* f) { release(f); VirtualFree(f->data, 0, MEM_RELEASE); VirtualFree(f, 0, MEM_RELEASE); }
void record(bool on) { g_head->wantedUntil = on ? clock100ns() + 600000000 : 0; }
int64_t kept(void* owner) { for (auto& s : g_head->stream) if (s.owner == uint64_t(owner)) return s.written; return 0; }
void play(void* client) { BYTE* d; onGetBuffer(client, 480, &d); onReleaseBuffer(client, 480, 0); }
void* client(int i) { return reinterpret_cast<void*>(uint64_t(i) * 0x1000); }
int fail(const char* why) { printf("FAILED: %s\n", why); return 1; }
}  // namespace

int main(int argc, char** argv) {
    const std::string what = argc > 1 ? argv[1] : "";
    for (auto& p : table) p = reinterpret_cast<void*>(&none);
    table[6] = reinterpret_cast<void*>(&typeOf);
    o_objBuffer = objectBuffer; o_objVolume = volumeOk; o_end = endOk; o_getBuffer = mixedBuffer; o_releaseBuffer = releaseOk;
#if defined(SOUNDTAP_PASSES)
    o_begin = beginOk; o_release[0] = released;
#endif
    g_head = static_cast<SoundTapHeader*>(VirtualAlloc(nullptr, sizeof(SoundTapHeader), MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE));
    g_mix.Format.nChannels = 2; g_mix.Format.nSamplesPerSec = 48000; g_mixFloat = true;
    mixed = reinterpret_cast<float*>(page());
    BYTE* d;
    UINT32 n;
    int stream = 0, other = 0;
    record(true);

    if (what == "control") {  // an object let go after a pass that was recorded to its end, and what is recorded is right
        Fake *a = make(), *b = make();
        begin(&stream); onObjBuffer(a, &d, &n); onEnd(&stream);
        letGo(a);
        begin(&stream); onObjBuffer(b, &d, &n); onEnd(&stream);
        if (kept(&stream) != 960) return fail("two passes are 960 frames");
        for (auto& s : g_head->stream) if (s.owner == uint64_t(&stream) && (s.data[0] != 0.5f || s.data[1] != 0)) return fail("the front left channel goes left");
#if defined(SOUNDTAP_SILENT)
    } else if (what == "silent") {  // Windows is told to play nothing, recorded or not, and what is recorded is whole
        Fake* a = make();
        for (int i = 0; i < 480 * 2; ++i) mixed[i] = 0.25f;
        const auto pass = [&] { toldVolume = 1; begin(&stream); onObjBuffer(a, &d, &n); onEnd(&stream); };
        pass(); play(client(1));
        if (toldVolume != 1 || toldFlags) return fail("without it nothing is changed");
        g_silent = true;
        for (const bool on : {false, true}) {
            record(on); pass(); play(client(1));
            if (toldVolume != 0 || !(toldFlags & AUDCLNT_BUFFERFLAGS_SILENT)) return fail("Windows was handed sound");
            begin(&stream); onObjBuffer(a, &d, &n); toldVolume = 1; onObjVolume(a, 0.5f); onEnd(&stream);
            if (toldVolume != 0) return fail("the game's own volume went through");
        }
        if (kept(&stream) != 1440 || kept(client(1)) != 960) return fail("the recording lacks something");
        for (auto& s : g_head->stream) {
            if (s.owner == uint64_t(&stream) && (s.data[0] != 0.5f || s.data[480 * 2] != 0.5f || s.data[960 * 2] != 0.25f)) return fail("the recorded sound was changed");
            if (s.owner == uint64_t(client(1)) && (s.data[0] != 0.25f || s.data[480 * 2] != 0.25f)) return fail("the recorded mix was changed");
        }
#endif
    } else if (what == "ran-out") {  // the recording runs out inside a pass, the object goes, another recording starts
        Fake *a = make(), *b = make();
        begin(&stream); onObjBuffer(a, &d, &n);
        record(false); onEnd(&stream);
        letGo(a);
        record(true); begin(&stream); onObjBuffer(b, &d, &n); onEnd(&stream);
        if (kept(&stream) != 480) return fail("the pass after it is recorded");
    } else if (what == "abandoned") {  // a pass without an end: its stream went away, and a new one plays on another thread
        Fake *a = make(), *b = make();
        std::thread([&] { BYTE* e; UINT32 m; begin(&stream); onObjBuffer(a, &e, &m); }).join();
        VirtualFree(a->data, 0, MEM_RELEASE);
        begin(&other); onObjBuffer(b, &d, &n); onEnd(&other);
        if (kept(&other) != 480) return fail("the new stream is recorded");
    } else if (what == "same-thread") {  // the same, and the new stream plays on the same thread; nobody released the object
        Fake *a = make(), *b = make();
        begin(&stream); onObjBuffer(a, &d, &n);
        VirtualFree(a->data, 0, MEM_RELEASE);
        begin(&other); onObjBuffer(b, &d, &n); onEnd(&other);
        if (kept(&other) != 480) return fail("the new stream is recorded");
#if defined(SOUNDTAP_PASSES)
        if (g_head->lost[kLostObject] != 1) return fail("the pass that never ended is counted");
#endif
    } else if (what == "same-address") {  // the stream is destroyed in mid-pass and a new one stands at its address
        Fake *a = make(), *b = make();
        begin(&stream); onObjBuffer(a, &d, &n);
        release(&stream);
        VirtualFree(a->data, 0, MEM_RELEASE);
        onEnd(&stream);  // an end without a beginning: an error of the game's, and nothing to read
        begin(&stream); onObjBuffer(b, &d, &n); onEnd(&stream);
        if (kept(&stream) != 480) return fail("only the new stream's pass is recorded");
    } else if (what == "begun-twice") {  // a pass begun again without an end: the first buffers are gone
        Fake *a = make(), *b = make();
        begin(&stream); onObjBuffer(a, &d, &n);
        VirtualFree(a->data, 0, MEM_RELEASE);
        begin(&stream); onObjBuffer(b, &d, &n); onEnd(&stream);
        if (kept(&stream) != 480) return fail("the second one is recorded");
    } else if (what == "joined-inside") {  // the addon is loaded, or a recording starts, in the middle of a pass
        Fake* a = make();
        record(false); begin(&stream);
        record(true); onObjBuffer(a, &d, &n);
        VirtualFree(a->data, 0, MEM_RELEASE);
        onEnd(&stream);
        if (kept(&stream)) return fail("half a pass is no pass");
    } else if (what == "object-released") {  // the last block of a sound: filled, and the object released before the pass ends
        Fake *a = make(), *b = make();
        begin(&stream); onObjBuffer(a, &d, &n); onObjBuffer(b, &d, &n);
        letGo(a);
        onEnd(&stream);
        if (kept(&stream) != 480) return fail("the pass is recorded");
        for (auto& s : g_head->stream) if (s.owner == uint64_t(&stream) && s.data[0] != 1.0f) return fail("with the released object's last block in it");
    } else if (what == "address-again") {  // a new object at the address of one that is gone has not inherited its volume
        Fake* a = make();
        begin(&stream); onObjVolume(a, 0.1f); onObjBuffer(a, &d, &n); onEnd(&stream);
        release(a);
        begin(&stream); onObjBuffer(a, &d, &n); onEnd(&stream);
        for (auto& s : g_head->stream) if (s.owner == uint64_t(&stream) && s.data[480 * 2] != 0.5f) return fail("the new object plays at its own volume");
    } else if (what == "two-streams") {  // passes of two streams at once, each on a thread of its own, keep apart
        Fake *a = make(), *b = make();
        begin(&stream); onObjBuffer(a, &d, &n);
        std::thread([&] { BYTE* e; UINT32 m; begin(&other); onObjBuffer(b, &e, &m); onEnd(&other); }).join();
        onEnd(&stream);
        if (kept(&stream) != 480 || kept(&other) != 480) return fail("both are recorded");
        for (auto& s : g_head->stream) if (s.owner && s.data[0] != 0.5f) return fail("each with its own object only");
    } else if (what == "mixed-ran-out") {  // the same with a mixed stream, whose buffer goes
        onGetBuffer(client(1), 480, &d);
        record(false); onReleaseBuffer(client(1), 480, 0);
        float* old = mixed;
        mixed = reinterpret_cast<float*>(page());  // made first, so that it is not the same page again
        VirtualFree(old, 0, MEM_RELEASE);
        onGetBuffer(client(1), 480, &d);
        record(true); onReleaseBuffer(client(1), 480, 0);
    } else if (what == "streams-in-turn") {  // a device changed again and again: each time new streams, the old ones are over
        for (int i = 1; i <= 12; ++i) {
            for (int k = 0; k < 3; ++k) play(client(i));
            if (kept(client(i)) != 1440) return printf("stream %d of 12: ", i), fail("its samples are kept");
            Sleep(230);
        }
#if defined(SOUNDTAP_LOST)
        for (int64_t l : g_head->lost) if (l) return fail("nothing was lost, and nothing is said to be");
#endif
    } else if (what == "streams-at-once") {  // more than there are rings for: what plays on is kept, what is left out is counted
        for (int k = 0; k < 20; ++k) for (int i = 1; i <= kSoundStreams + 1; ++i) play(client(i));
        for (int i = 1; i <= kSoundStreams; ++i) if (kept(client(i)) != 9600) return fail("the first streams are whole");
#if defined(SOUNDTAP_LOST)
        if (g_head->lost[kLostStream] != 20) return fail("the 20 blocks of the stream without a ring are counted");
#else
        return fail("what is left out is not counted anywhere");
#endif
    } else return fail("no such case");
#if defined(SOUNDTAP_PASSES)
    // The guarded copy is a net under all this. Here it must never have been needed.
    if (g_faults) return fail("memory that was gone was read, and only the guard caught it");
#endif
    printf("ok\n");
    return 0;
}
