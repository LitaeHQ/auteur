// The game's own frames: what it draws, whether or not Windows shows its window. The Auteur addon copies each frame,
// on the graphics card, into one of a few textures (addon/src/engine/frametap.cpp); here they are opened by name on a
// device of this helper's own and the newest is kept, as a frame of a window capture is. While a capture of them is in
// use the shared `wantedUntil` is moved on; left alone, the addon stops copying two seconds later.
#include "../addon/src/frametap.h"
#include "grab.h"

#include <d3d11_1.h>
#include <dxgi1_4.h>

#include <algorithm>

struct Cap::Tap {
    DWORD pid = 0;
    HANDLE map = nullptr, event = nullptr, process = nullptr;
    TapHeader* head = nullptr;
    winrt::com_ptr<ID3D11Texture2D> tex[kTapSlots];
    uint32_t generation = 0;
    int64_t seen = 0;
    std::atomic<bool> stop{false};
    std::thread thread;
    std::mutex whyLock;
    std::string why;
    ~Tap() {
        if (head) UnmapViewOfFile(head);
        for (HANDLE h : {map, event, process}) if (h) CloseHandle(h);
    }
};

static std::wstring tapName(DWORD pid, const std::wstring& tail = L"") { return L"Local\\AuteurTap-" + std::to_wstring(pid) + tail; }

// The textures live on the graphics card the game draws with, which need not be the one Windows gives first.
static std::shared_ptr<Gpu> gpuFor(LUID card, std::string& why) {
    static std::mutex once;
    static std::map<uint64_t, std::shared_ptr<Gpu>> known;
    std::lock_guard<std::mutex> l(once);
    auto& have = known[(uint64_t(uint32_t(card.HighPart)) << 32) | card.LowPart];
    if (have && !have->lost()) return have;
    winrt::com_ptr<IDXGIFactory4> f;
    winrt::com_ptr<IDXGIAdapter> ad;
    HRESULT hr = CreateDXGIFactory1(IID_PPV_ARGS(f.put()));
    if (SUCCEEDED(hr)) hr = f->EnumAdapterByLuid(card, IID_PPV_ARGS(ad.put()));
    auto gpu = std::make_shared<Gpu>();
    if (SUCCEEDED(hr)) hr = D3D11CreateDevice(ad.get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0, D3D11_SDK_VERSION, gpu->dev.put(), nullptr, gpu->ctx.put());
    if (FAILED(hr)) { why = "no device on the game's graphics card: " + hresultText(hr); return nullptr; }
    if (auto mt = gpu->dev.try_as<ID3D10Multithread>()) mt->SetMultithreadProtected(TRUE);
    return have = gpu;
}

std::shared_ptr<Cap> Cap::openTap(DWORD pid, std::string& why) {
    auto t = std::make_shared<Tap>();
    t->pid = pid;
    t->map = OpenFileMappingW(FILE_MAP_ALL_ACCESS, FALSE, tapName(pid).c_str());
    t->head = t->map ? static_cast<TapHeader*>(MapViewOfFile(t->map, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(TapHeader))) : nullptr;
    if (!t->head) { why = "the game does not share its frames (its Auteur addon does so when asked: frame.tap)"; return nullptr; }
    if (t->head->magic != kTapMagic || t->head->version != kTapVersion) { why = "the addon and the capture helper are of different versions: build both again"; return nullptr; }
    t->event = OpenEventW(SYNCHRONIZE, FALSE, tapName(pid, L"-event").c_str());
    t->process = OpenProcess(SYNCHRONIZE, FALSE, pid);
    auto c = std::shared_ptr<Cap>(new Cap());
    c->tap_ = t;
    c->borderNote = "no border";
    c->lastUse = qpcNow100ns();
    tapWant(*t->head, qpcNow100ns() + 20000000);
    Cap* raw = c.get();
    t->thread = std::thread([raw] { raw->tapLoop(); });
    return c;
}

void Cap::tapLoop() {
    Tap& T = *tap_;
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_ABOVE_NORMAL);
    int64_t frameAt = 0;
    while (!T.stop) {
        const int64_t now = qpcNow100ns();
        // In use: a request holds it, or one did a moment ago.
        const bool used = weak_from_this().use_count() > 1 || now - lastUse < 30000000;
        if (used) tapWant(*T.head, now + 20000000);
        if (T.event) WaitForSingleObject(T.event, used ? 4 : 50);
        else Sleep(used ? 2 : 50);
        if (T.process && now - frameAt > 5000000 && WaitForSingleObject(T.process, 0) == WAIT_OBJECT_0) {
            gone_ = true;
            cv_.notify_all();
            return;
        }
        if (T.head->latest && T.head->latest != T.seen) { tapTake(); frameAt = now; }
    }
}

void Cap::tapTake() {
    Tap& T = *tap_;
    auto fail = [&](const std::string& w) { std::lock_guard<std::mutex> l(T.whyLock); T.why = w; };
    if (T.head->generation != T.generation) {
        const uint32_t g = T.head->generation;
        std::string why;
        const LUID card{T.head->adapterLow, T.head->adapterHigh};
        auto gpu = gpuFor(card, why);
        if (!gpu) return fail(why);
        auto dev = gpu->dev.try_as<ID3D11Device1>();
        winrt::com_ptr<ID3D11Texture2D> tex[kTapSlots];
        for (int i = 0; dev && i < kTapSlots; ++i) {
            const HRESULT hr = dev->OpenSharedResourceByName(tapName(T.pid, L"-" + std::to_wstring(g) + L"-" + std::to_wstring(i)).c_str(), DXGI_SHARED_RESOURCE_READ, IID_PPV_ARGS(tex[i].put()));
            if (FAILED(hr)) return fail("the game's frame could not be opened: " + hresultText(hr));
        }
        if (!dev) return fail("this Windows opens no shared frames");
        std::lock_guard<std::mutex> l(m_);
        if (gpu_ != gpu) latest_ = nullptr, staging_ = nullptr, stagingRough_ = nullptr, mips_ = nullptr, mipsView_ = nullptr;
        gpu_ = gpu;
        for (int i = 0; i < kTapSlots; ++i) T.tex[i] = tex[i];
        T.generation = g;
    }
    for (int tries = 0; tries < 3; ++tries) {
        const int64_t n = T.head->latest;
        if (!n || n == T.seen) return;
        const TapSlot& s = T.head->slot[n % kTapSlots];
        const int64_t at = s.at;
        MemoryBarrier();
        if (s.frame != n) continue;
        D3D11_TEXTURE2D_DESC d{};
        T.tex[n % kTapSlots]->GetDesc(&d);
        { std::lock_guard<std::mutex> l(m_); space_ = T.head->space; }
        keepLatest(T.tex[n % kTapSlots].get(), d, int(d.Width), int(d.Height), at, T.head->present[n % kTapSlots]);
        T.seen = n;
        MemoryBarrier();
        // Written over while it was copied (this side was held up for three frames): the newer one is taken instead.
        if (s.frame == n) break;
    }
    cv_.notify_all();
}

std::string Cap::tapWhy() {
    if (!tap_) return "";
    std::lock_guard<std::mutex> l(tap_->whyLock);
    if (!tap_->why.empty()) return tap_->why;
    if (tap_->head->error[0]) return tap_->head->error;
    return "the game presents none (is it running?)";
}

FilmDesk* Cap::filmDesk() { return tap_ ? &tap_->head->film : nullptr; }

void Cap::closeTap() {
    if (!tap_->thread.joinable()) return;
    tap_->stop = true;
    tap_->thread.join();
}
