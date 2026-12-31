// Auteur - The game's own frames for the capture helper, as fast as the game draws them.
//
// A picture of the window needs a window Windows can see: a monitor that is off, a locked or disconnected session and
// a minimised game give black or nothing. The game draws all the same. Through ViceHook's present callback this module
// copies its picture, on the graphics card, into textures the capture helper has open (frametap.h), so stills, bursts,
// sheets and clips work the same there, without a file in between.
//
// What it costs the game: one texture copy a frame while someone reads, nothing otherwise. The presenting thread never
// waits: a frame the card is not ready for is left out. The helper keeps the copying going by moving `wantedUntil` on;
// a minute after the last reader the callback is taken out again and the textures are let go. There is no thread of
// our own to stop when the addon unloads: a finished copy is noticed at the next present or the next script frame.
#include "../frametap.h"
#include "engine/hdrframes.h"
#include "runtime/runtime.h"

#include <d3d12.h>

#include <algorithm>
#include <atomic>
#include <mutex>
#include <vector>

namespace ks {
namespace {

int64_t clock100ns() {
    static LARGE_INTEGER f = [] { LARGE_INTEGER v; QueryPerformanceFrequency(&v); return v; }();
    LARGE_INTEGER c;
    QueryPerformanceCounter(&c);
    return c.QuadPart / f.QuadPart * 10000000 + c.QuadPart % f.QuadPart * 10000000 / f.QuadPart;
}
template <class T> void drop(T*& p) { if (p) p->Release(); p = nullptr; }

struct Slot {
    ID3D12Resource* tex = nullptr;
    HANDLE shared = nullptr;  // keeps the texture's name alive
    ID3D12CommandAllocator* alloc = nullptr;
    uint64_t fence = 0;       // done when the fence reaches this
    int64_t frame = 0, at = 0, present = 0;
    bool pending = false;
};

std::mutex g_lock;  // the textures and lists: the presenting thread and the script thread
HANDLE g_map = nullptr, g_event = nullptr;
TapHeader* g_head = nullptr;
int g_callback = 0;
ID3D12Device* g_dev = nullptr;
ID3D12Fence* g_fence = nullptr;
ID3D12GraphicsCommandList* g_list = nullptr;
Slot g_slot[kTapSlots];
uint64_t g_fenceNext = 1;
int64_t g_frames = 0;
std::atomic<int64_t> g_presents{0};  // all of them, also those nobody copied

// How the game runs, for whoever is about to record it: when it presented and when it worked out a frame, the last ones of each.
// More presents than frames are pictures the game never worked out (frame generation).
struct Beats {
    static constexpr int kKept = 512;
    std::atomic<int64_t> at[kKept]{};
    std::atomic<int64_t> count{0};
    void beat(int64_t now) { const int64_t n = count; at[n % kKept] = now; count = n + 1; }
    // Those since then, oldest first.
    std::vector<int64_t> since(int64_t from) const {
        std::vector<int64_t> out;
        for (int64_t n = count, i = std::max<int64_t>(0, n - kKept + 8); i < n; ++i) if (const int64_t t = at[i % kKept]; t >= from) out.push_back(t);
        return out;
    }
};
Beats g_presentBeats, g_frameBeats;  // written by the presenting and by the script thread alone
int64_t g_beatsFrom = 0;             // when the presents began to be seen

using RegisterFn = decltype(&::presentRegister);
using UnregisterFn = decltype(&::presentUnregister);
using SeenFn = decltype(&::presentSeen);
FARPROC hostFn(const char* name) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    return vh ? GetProcAddress(vh, name) : nullptr;
}

std::wstring tapName(const std::wstring& tail = L"") { return L"Local\\AuteurTap-" + std::to_wstring(GetCurrentProcessId()) + tail; }
void say(const char* why) { if (g_head) snprintf(g_head->error, sizeof g_head->error, "%s", why); }

// Finished copies become the reader's, oldest first.
void publish() {
    if (!g_fence || !g_head) return;
    const uint64_t done = g_fence->GetCompletedValue();
    for (;;) {
        Slot* s = nullptr;
        for (Slot& k : g_slot) if (k.pending && k.fence <= done && (!s || k.frame < s->frame)) s = &k;
        if (!s) return;
        s->pending = false;
        TapSlot& out = g_head->slot[s->frame % kTapSlots];
        out.at = s->at;
        g_head->present[s->frame % kTapSlots] = s->present;
        MemoryBarrier();
        out.frame = s->frame;
        InterlockedExchange64(reinterpret_cast<volatile LONG64*>(&g_head->latest), s->frame);
        if (g_event) SetEvent(g_event);
    }
}

void letGo() {
    // The card may still be at the last copy: its textures and list go when it is done.
    if (g_fence) for (int i = 0; i < 500 && g_fence->GetCompletedValue() + 1 < g_fenceNext; ++i) Sleep(1);
    for (Slot& s : g_slot) {
        drop(s.tex);
        drop(s.alloc);
        if (s.shared) CloseHandle(s.shared);
        s = Slot{};
    }
    drop(g_list);
    drop(g_fence);
    drop(g_dev);
    g_fenceNext = 1;
}

bool make(ID3D12Device* dev, const D3D12_RESOURCE_DESC& like) {
    letGo();
    g_head->latest = 0;
    for (TapSlot& s : g_head->slot) s.frame = -1;
    const uint32_t generation = g_head->generation + 1;
    D3D12_RESOURCE_DESC d{};
    d.Dimension = D3D12_RESOURCE_DIMENSION_TEXTURE2D;
    d.Width = like.Width;
    d.Height = like.Height;
    d.DepthOrArraySize = 1;
    d.MipLevels = 1;
    d.Format = like.Format;
    d.SampleDesc = {1, 0};
    d.Layout = D3D12_TEXTURE_LAYOUT_UNKNOWN;
    d.Flags = D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET | D3D12_RESOURCE_FLAG_ALLOW_SIMULTANEOUS_ACCESS;
    D3D12_HEAP_PROPERTIES heap{};
    heap.Type = D3D12_HEAP_TYPE_DEFAULT;
    g_dev = dev;
    g_dev->AddRef();
    bool ok = SUCCEEDED(dev->CreateFence(0, D3D12_FENCE_FLAG_NONE, IID_PPV_ARGS(&g_fence)));
    for (int i = 0; ok && i < kTapSlots; ++i) {
        ok = SUCCEEDED(dev->CreateCommittedResource(&heap, D3D12_HEAP_FLAG_SHARED, &d, D3D12_RESOURCE_STATE_COMMON, nullptr, IID_PPV_ARGS(&g_slot[i].tex))) &&
             SUCCEEDED(dev->CreateSharedHandle(g_slot[i].tex, nullptr, GENERIC_ALL,
                                               tapName(L"-" + std::to_wstring(generation) + L"-" + std::to_wstring(i)).c_str(), &g_slot[i].shared)) &&
             SUCCEEDED(dev->CreateCommandAllocator(D3D12_COMMAND_LIST_TYPE_DIRECT, IID_PPV_ARGS(&g_slot[i].alloc)));
    }
    ok = ok && SUCCEEDED(dev->CreateCommandList(0, D3D12_COMMAND_LIST_TYPE_DIRECT, g_slot[0].alloc, nullptr, IID_PPV_ARGS(&g_list))) && SUCCEEDED(g_list->Close());
    if (!ok) {
        letGo();
        say("the graphics card gave no textures to share the game's frames through");
        return false;
    }
    const LUID card = dev->GetAdapterLuid();
    g_head->adapterLow = card.LowPart;
    g_head->adapterHigh = card.HighPart;
    g_head->width = uint32_t(like.Width);
    g_head->height = like.Height;
    g_head->format = uint32_t(like.Format);
    g_head->error[0] = 0;
    MemoryBarrier();
    g_head->generation = generation;
    return true;
}

// On the thread that presents, before the frame goes out. ViceHook's command list is not ours to close, and the copy
// has to be on its way now: a list of our own goes on the same queue.
void onPresent(const VhPresent* p, void*) {
    const int64_t present = ++g_presents, now = clock100ns();
    g_presentBeats.beat(now);
    if (!g_head) return;
    if (now > g_head->wantedUntil) return;
    std::unique_lock<std::mutex> lock(g_lock, std::try_to_lock);
    if (!lock || !g_head) return;
    publish();
    auto* dev = static_cast<ID3D12Device*>(p->device);
    auto* queue = static_cast<ID3D12CommandQueue*>(p->queue);
    auto* back = static_cast<ID3D12Resource*>(p->backBuffer);
    if (!dev || !queue || !back) return;
    const D3D12_RESOURCE_DESC d = back->GetDesc();
    if (!g_list || g_dev != dev || g_head->width != d.Width || g_head->height != d.Height || g_head->format != uint32_t(d.Format)) {
        static int64_t failedAt = 0;
        if (failedAt && now - failedAt < 20000000) return;  // not every frame again
        failedAt = make(dev, d) ? 0 : now;
        if (failedAt) return;
    }
    g_head->space = hdrFramesSpace(p->swapChain);  // the reader cannot tell HDR10 from ten bits of SDR by the format
    const int64_t frame = g_frames + 1;
    Slot& s = g_slot[frame % kTapSlots];
    if (s.pending || g_fence->GetCompletedValue() < s.fence) { ++g_head->missed; return; }
    g_head->slot[frame % kTapSlots].frame = -1;
    if (FAILED(s.alloc->Reset()) || FAILED(g_list->Reset(s.alloc, nullptr))) return say("the graphics device takes no more work");
    D3D12_RESOURCE_BARRIER b{};
    b.Transition = {back, 0, D3D12_RESOURCE_STATE_PRESENT, D3D12_RESOURCE_STATE_COPY_SOURCE};
    g_list->ResourceBarrier(1, &b);
    g_list->CopyResource(s.tex, back);
    std::swap(b.Transition.StateBefore, b.Transition.StateAfter);
    g_list->ResourceBarrier(1, &b);
    if (FAILED(g_list->Close())) return say("the copy of the frame could not be recorded");
    ID3D12CommandList* l = g_list;
    queue->ExecuteCommandLists(1, &l);
    s.fence = g_fenceNext++;
    queue->Signal(g_fence, s.fence);
    s.frame = g_frames = frame;
    s.at = now;
    s.present = present;
    s.pending = true;
}

void stopTap() {
    if (g_callback) {
        if (auto f = reinterpret_cast<UnregisterFn>(reinterpret_cast<void*>(hostFn("presentUnregister")))) f(g_callback);
        g_callback = 0;
    }
    std::lock_guard<std::mutex> lock(g_lock);
    letGo();
    if (g_head) g_head->latest = 0;
}

// The last second: how many frames the game worked out, how many it presented, and how evenly.
Json paceOf() {
    const int64_t now = clock100ns(), from = std::max<int64_t>(g_beatsFrom, now - 10000000);
    const std::vector<int64_t> f = g_frameBeats.since(from), p = g_presentBeats.since(from);
    Json v = Json::object().set("seconds", double(now - from) / 1e7).set("frames", double(f.size())).set("presents", double(p.size()));
    if (f.size() < 2) return v;
    std::vector<int64_t> gaps;
    for (size_t i = 1; i < f.size(); ++i) gaps.push_back(f[i] - f[i - 1]);
    std::sort(gaps.begin(), gaps.end());
    return v.set("frameMs", double(gaps[gaps.size() / 2]) / 1e4).set("longestMs", double(gaps.back()) / 1e4);
}

bool available(std::string* why) {
    if (simAdapter()) return true;
    if (hostFn("presentRegister")) return true;
    if (why) *why = "this ViceHook has no present callback (0.14.0 or newer has it)";
    return false;
}

// { ms?: 10000 }: frames are copied for that long, and on while a reader reads.
Json opTap(const Json& req, int, uint64_t, std::string& err) {
    if (simAdapter()) return envelope("unsupported", "engine.frametap", "", {}, {}, {}, "the simulator draws nothing");
    const double ms = req.num("ms", 10000);
    if (!(ms >= 100 && ms <= 600000)) { err = "frame.tap: ms is 100 to 600000"; return {}; }
    if (!g_head) {
        g_map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(TapHeader), tapName().c_str());
        g_head = g_map ? static_cast<TapHeader*>(MapViewOfFile(g_map, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(TapHeader))) : nullptr;
        if (!g_head) {
            if (g_map) CloseHandle(g_map);
            g_map = nullptr;
            return envelope("failed", "engine.frametap", "", {}, {}, {}, "no shared memory for the frames");
        }
        // A helper that still has the block of an earlier addon in this process goes on with it: the numbers only go up.
        if (g_head->magic != kTapMagic || g_head->version != kTapVersion) memset(g_head, 0, sizeof *g_head);
        g_head->magic = kTapMagic;
        g_head->version = kTapVersion;
        g_head->pid = GetCurrentProcessId();
        g_head->slots = kTapSlots;
        g_head->latest = 0;
        g_event = CreateEventW(nullptr, FALSE, FALSE, tapName(L"-event").c_str());
    }
    tapWant(*g_head, clock100ns() + int64_t(ms * 10000));
    if (!g_callback) {
        g_callback = reinterpret_cast<RegisterFn>(reinterpret_cast<void*>(hostFn("presentRegister")))(onPresent, nullptr);
        if (!g_callback) return envelope("failed", "engine.frametap", "", {}, {}, {}, "ViceHook could not hook the game's presenting (ViceHook.log says why)");
        g_beatsFrom = clock100ns();
    }
    const auto seen = reinterpret_cast<SeenFn>(reinterpret_cast<void*>(hostFn("presentSeen")));
    return envelope("dispatched", "engine.frametap", "",
                    Json::object().set("pid", double(GetCurrentProcessId())).set("framesSeen", seen ? Json(seen() != 0) : Json()).set("latest", double(g_head->latest))
                        .set("width", double(g_head->width)).set("height", double(g_head->height)).set("format", double(g_head->format))
                        .set("colourSpace", g_head->space ? Json(double(g_head->space) - 1) : Json())
                        .set("pace", paceOf()).set("missed", double(g_head->missed)).set("error", g_head->error[0] ? Json(std::string(g_head->error)) : Json()));
}

void tick(double) {
    if (!g_callback || !g_head) return;
    g_frameBeats.beat(clock100ns());
    {
        std::unique_lock<std::mutex> lock(g_lock, std::try_to_lock);
        if (lock) publish();
    }
    if (clock100ns() > g_head->wantedUntil + 600000000) stopTap();
}

void shutdown() {
    stopTap();
    if (g_head) UnmapViewOfFile(g_head);
    if (g_map) CloseHandle(g_map);
    if (g_event) CloseHandle(g_event);
    g_head = nullptr;
    g_map = g_event = nullptr;
}

const OpModule kTap{"engine.frametap", available, {
    {"frame.tap", opTap, "ms?: 10000 (100..600000)", "none: the capture helper sees the frames arrive", false},
}, {tick, nullptr, shutdown}};

}  // namespace

// For filming frame by frame (film.cpp): the block both sides see, and how often the game has presented.
FilmDesk* tapFilmDesk() { return g_head ? &g_head->film : nullptr; }
int64_t tapPresents() { return g_presents; }
// How many pictures the game showed to each frame it worked out, in the last second: 1, or more with frame generation.
int tapPicturesPerFrame() {
    const int64_t from = std::max<int64_t>(g_beatsFrom, clock100ns() - 10000000);
    const size_t f = g_frameBeats.since(from).size(), p = g_presentBeats.since(from).size();
    return f < 10 || p * 10 < f * 13 ? 1 : int((p * 10 + f * 7) / (f * 10));  // 1.3 is 2
}
}  // namespace ks
