#include "grab.h"

#include <dwmapi.h>
#include <dxgi1_6.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <winrt/Windows.Graphics.DirectX.h>
#include <winrt/Windows.Graphics.h>

#include <algorithm>

namespace wgc = winrt::Windows::Graphics::Capture;
namespace wdx = winrt::Windows::Graphics::DirectX;
namespace wd3 = winrt::Windows::Graphics::DirectX::Direct3D11;

// ---- windows --------------------------------------------------------------------------------------------------

std::string className(HWND h) {
    wchar_t c[128] = {};
    GetClassNameW(h, c, 128);
    return narrow(c);
}

namespace {
bool isOwnKind(HWND h) {
    const std::string c = className(h);
    return c == "ConsoleWindowClass" || c == "ViceHookOverlay" || c == "PseudoConsoleWindow";
}

// Above the window but hiding nothing: the desktop and taskbar, click-through windows (overlays), tool windows
// (notifications) and cloaked ones. The same rule ViceHook's overlay uses to decide the game is in plain view.
bool passOver(HWND h) {
    const std::string c = className(h);
    if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
    const LONG_PTR ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
    if (ex & (WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW)) return true;
    DWORD cloaked = 0;
    return SUCCEEDED(DwmGetWindowAttribute(h, DWMWA_CLOAKED, &cloaked, sizeof cloaked)) && cloaked;
}

RECT seenRect(HWND h) {
    RECT r{};
    if (FAILED(DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof r))) GetWindowRect(h, &r);
    return r;
}
}  // namespace

std::string WinState::json() const {
    JOut o;
    char hx[32];
    snprintf(hx, sizeof hx, "0x%llX", (unsigned long long)(uintptr_t)hwnd);
    o.add("hwnd", std::string(hx)).add("exists", exists).add("minimized", minimized).add("foreground", foreground)
        .add("occluded", occluded).add("cloaked", cloaked).add("visible", visible)
        .add("width", int(client.right - client.left)).add("height", int(client.bottom - client.top));
    if (!coveredBy.empty()) o.add("coveredBy", coveredBy);
    return o.done();
}

WinState windowState(HWND h) {
    WinState s;
    s.hwnd = h;
    s.exists = h && IsWindow(h);
    if (!s.exists) return s;
    s.visible = IsWindowVisible(h) != 0;
    s.minimized = IsIconic(h) != 0;
    DWORD cl = 0;
    s.cloaked = SUCCEEDED(DwmGetWindowAttribute(h, DWMWA_CLOAKED, &cl, sizeof cl)) && cl;
    HWND fg = GetForegroundWindow();
    s.foreground = fg && (fg == h || GetAncestor(fg, GA_ROOTOWNER) == h);
    RECT cr{};
    GetClientRect(h, &cr);
    POINT a{0, 0}, b{cr.right, cr.bottom};
    ClientToScreen(h, &a);
    ClientToScreen(h, &b);
    s.client = {a.x, a.y, b.x, b.y};
    if (s.minimized || !s.visible) return s;
    DWORD pid = 0;
    GetWindowThreadProcessId(h, &pid);
    int seen = 0;
    for (HWND w = GetTopWindow(nullptr); w && w != h && seen < 4096; w = GetWindow(w, GW_HWNDNEXT), ++seen) {
        if (!IsWindowVisible(w) || IsIconic(w)) continue;
        DWORD p = 0;
        GetWindowThreadProcessId(w, &p);
        if (p == pid || p == GetCurrentProcessId() || passOver(w)) continue;
        RECT r = seenRect(w), both{};
        if (IntersectRect(&both, &r, &s.client)) { s.occluded = true; s.coveredBy = className(w); break; }
    }
    return s;
}

HWND mainWindowOf(DWORD pid) {
    struct Best { DWORD pid; HWND h; LONGLONG area; } best{pid, nullptr, 0};
    EnumWindows([](HWND h, LPARAM l) -> BOOL {
        auto* b = reinterpret_cast<Best*>(l);
        DWORD p = 0;
        GetWindowThreadProcessId(h, &p);
        if (p != b->pid || !IsWindowVisible(h) || isOwnKind(h)) return TRUE;
        if (GetWindowLongPtrW(h, GWL_EXSTYLE) & WS_EX_LAYERED) return TRUE;
        RECT r{};
        if (IsIconic(h)) {
            WINDOWPLACEMENT wp{sizeof wp};
            GetWindowPlacement(h, &wp);
            r = wp.rcNormalPosition;
        } else GetClientRect(h, &r);
        const LONGLONG area = LONGLONG(r.right - r.left) * (r.bottom - r.top);
        if (area > b->area) { b->area = area; b->h = h; }
        return TRUE;
    }, reinterpret_cast<LPARAM>(&best));
    return best.h;
}

std::vector<HWND> overlaysOf(DWORD pid, HWND main) {
    struct Ctx { DWORD pid; HWND main; std::vector<HWND> vice, other; } c{pid, main, {}, {}};
    EnumWindows([](HWND h, LPARAM l) -> BOOL {
        auto* c = reinterpret_cast<Ctx*>(l);
        DWORD p = 0;
        GetWindowThreadProcessId(h, &p);
        if (p != c->pid || h == c->main || !IsWindowVisible(h) || IsIconic(h)) return TRUE;
        if (!(GetWindowLongPtrW(h, GWL_EXSTYLE) & WS_EX_LAYERED)) return TRUE;
        (className(h) == "ViceHookOverlay" ? c->vice : c->other).push_back(h);
        return TRUE;
    }, reinterpret_cast<LPARAM>(&c));
    c.vice.insert(c.vice.end(), c.other.begin(), c.other.end());
    return c.vice;
}

Display displayOf(HWND h) {
    Display d;
    HMONITOR mon = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
    winrt::com_ptr<IDXGIFactory1> f;
    if (FAILED(CreateDXGIFactory1(IID_PPV_ARGS(f.put())))) return d;
    winrt::com_ptr<IDXGIAdapter1> ad;
    for (UINT i = 0; f->EnumAdapters1(i, ad.put()) != DXGI_ERROR_NOT_FOUND; ++i, ad = nullptr) {
        winrt::com_ptr<IDXGIOutput> out;
        for (UINT j = 0; ad->EnumOutputs(j, out.put()) != DXGI_ERROR_NOT_FOUND; ++j, out = nullptr) {
            auto o6 = out.try_as<IDXGIOutput6>();
            DXGI_OUTPUT_DESC1 desc{};
            if (!o6 || FAILED(o6->GetDesc1(&desc)) || desc.Monitor != mon) continue;
            d.hdr = desc.ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020;
            d.peak = desc.MaxLuminance > 0 ? desc.MaxLuminance : 1000.f;
            // The SDR white level the user set for this display (Settings > HDR), through the display configuration.
            MONITORINFOEXW mi{};
            mi.cbSize = sizeof mi;
            GetMonitorInfoW(mon, &mi);
            UINT32 np = 0, nm = 0;
            if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &np, &nm) == ERROR_SUCCESS) {
                std::vector<DISPLAYCONFIG_PATH_INFO> paths(np);
                std::vector<DISPLAYCONFIG_MODE_INFO> modes(nm);
                if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &np, paths.data(), &nm, modes.data(), nullptr) == ERROR_SUCCESS) {
                    for (UINT32 k = 0; k < np; ++k) {
                        DISPLAYCONFIG_SOURCE_DEVICE_NAME src{};
                        src.header = {DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, sizeof src, paths[k].sourceInfo.adapterId, paths[k].sourceInfo.id};
                        if (DisplayConfigGetDeviceInfo(&src.header) != ERROR_SUCCESS || wcscmp(src.viewGdiDeviceName, mi.szDevice)) continue;
                        DISPLAYCONFIG_SDR_WHITE_LEVEL wl{};
                        wl.header = {DISPLAYCONFIG_DEVICE_INFO_GET_SDR_WHITE_LEVEL, sizeof wl, paths[k].targetInfo.adapterId, paths[k].targetInfo.id};
                        if (DisplayConfigGetDeviceInfo(&wl.header) == ERROR_SUCCESS && wl.SDRWhiteLevel) d.sdrWhite = wl.SDRWhiteLevel / 1000.f * 80.f;
                    }
                }
            }
            if (!d.hdr) d.sdrWhite = 80, d.peak = 80;
            return d;
        }
    }
    return d;
}

POINT frameOrigin(HWND h, int fw, int fh, std::string* note) {
    RECT eb{}, wr{};
    const bool haveEb = SUCCEEDED(DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &eb, sizeof eb));
    GetWindowRect(h, &wr);
    if (haveEb && eb.right - eb.left == fw && eb.bottom - eb.top == fh) return {eb.left, eb.top};
    if (wr.right - wr.left == fw && wr.bottom - wr.top == fh) return {wr.left, wr.top};
    // The window changed size between the frame and now: the frame is laid where the visible frame is, and the crop
    // is clamped to what the frame holds.
    if (note) *note = "the window's size changed while it was captured; the crop is approximate for this frame";
    return haveEb ? POINT{eb.left, eb.top} : POINT{wr.left, wr.top};
}

// ---- the device -----------------------------------------------------------------------------------------------

namespace {
std::shared_ptr<Gpu> g_gpu;  // the one Windows Graphics Capture hands its frames to
wd3::IDirect3DDevice g_rtDev{nullptr};
}  // namespace

std::string g_initTimes;  // how long each step of captureInit took (ping reports it)

bool captureInit(std::string& why) {
    static std::mutex once;
    std::lock_guard<std::mutex> l(once);
    if (g_gpu && !g_gpu->lost()) return true;
    g_gpu = nullptr;
    g_initTimes.clear();
    auto gpu = std::make_shared<Gpu>();
    int64_t t = qpcNow100ns();
    auto lap = [&](const char* what) { const int64_t n = qpcNow100ns(); g_initTimes += std::string(what) + " " + std::to_string(int((n - t) / 10000)) + " ms; "; t = n; };
    const bool supported = wgc::GraphicsCaptureSession::IsSupported();
    lap("supported");
    if (!supported) { why = "Windows Graphics Capture is not supported on this Windows"; return false; }
    D3D_FEATURE_LEVEL fl;
    HRESULT hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0,
                                   D3D11_SDK_VERSION, gpu->dev.put(), &fl, gpu->ctx.put());
    if (FAILED(hr)) hr = D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT, nullptr, 0,
                                           D3D11_SDK_VERSION, gpu->dev.put(), &fl, gpu->ctx.put());
    if (FAILED(hr)) { why = "no D3D11 device: " + hresultText(hr); return false; }
    lap("device");
    if (auto mt = gpu->dev.try_as<ID3D10Multithread>()) mt->SetMultithreadProtected(TRUE);
    winrt::com_ptr<::IInspectable> insp;
    hr = CreateDirect3D11DeviceFromDXGIDevice(gpu->dev.as<IDXGIDevice>().get(), insp.put());
    if (FAILED(hr)) { why = "no WinRT device: " + hresultText(hr); return false; }
    g_rtDev = insp.as<wd3::IDirect3DDevice>();
    g_gpu = gpu;
    lap("winrt device");
    // Without this, Windows draws a yellow border round a captured window for as long as it is captured. Granted
    // without a prompt to a desktop program; refused on Windows versions before the API existed (the border stays).
    try {
        wgc::GraphicsCaptureAccess::RequestAccessAsync(wgc::GraphicsCaptureAccessKind::Borderless).get();
    } catch (...) {
    }
    lap("borderless access");
    return true;
}

struct Cap::Impl {
    wd3::IDirect3DDevice dev{nullptr};  // the one the pool was made on: a later capture may have another
    wgc::GraphicsCaptureItem item{nullptr};
    wgc::Direct3D11CaptureFramePool pool{nullptr};
    wgc::GraphicsCaptureSession session{nullptr};
    winrt::event_token arrived{}, closed{};
    winrt::Windows::Graphics::SizeInt32 size{};
    wdx::DirectXPixelFormat fmt{};
};

std::shared_ptr<Cap> Cap::open(HWND h, bool hdr, std::string& why) {
    if (!captureInit(why)) return nullptr;
    auto c = std::shared_ptr<Cap>(new Cap());
    c->hwnd_ = h;
    c->hdr_ = hdr;
    c->gpu_ = g_gpu;
    c->impl_ = std::make_unique<Impl>();
    auto& I = *c->impl_;
    try {
        auto interop = winrt::get_activation_factory<wgc::GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
        winrt::check_hresult(interop->CreateForWindow(h, winrt::guid_of<wgc::GraphicsCaptureItem>(), winrt::put_abi(I.item)));
        I.fmt = hdr ? wdx::DirectXPixelFormat::R16G16B16A16Float : wdx::DirectXPixelFormat::B8G8R8A8UIntNormalized;
        I.size = I.item.Size();
        I.dev = g_rtDev;
        I.pool = wgc::Direct3D11CaptureFramePool::CreateFreeThreaded(I.dev, I.fmt, 2, I.size);
        I.session = I.pool.CreateCaptureSession(I.item);
        std::weak_ptr<Cap> weak = c;
        I.arrived = I.pool.FrameArrived([weak](auto&&, auto&&) { if (auto s = weak.lock()) s->onFrame(); });
        I.closed = I.item.Closed([weak](auto&&, auto&&) {
            if (auto s = weak.lock()) { s->gone_ = true; s->cv_.notify_all(); }
        });
        try { I.session.IsCursorCaptureEnabled(false); } catch (...) {}
        try {
            I.session.IsBorderRequired(false);
            c->borderNote = "no border";
        } catch (...) {
            c->borderNote = "Windows draws a yellow border round the window while it is captured (this Windows cannot turn it off)";
        }
        I.session.StartCapture();
    } catch (winrt::hresult_error const& e) {
        why = "Windows Graphics Capture refused the window: " + hresultText(e.code()) + " " + narrow(std::wstring(e.message()));
        return nullptr;
    }
    c->lastUse = qpcNow100ns();
    return c;
}

// Copies a frame that belongs to someone else into the texture of ours that read() reads.
void Cap::keepLatest(ID3D11Texture2D* tex, const D3D11_TEXTURE2D_DESC& d, int w, int h, int64_t t, int64_t number) {
    std::lock_guard<std::mutex> cl(gpu_->lock);
    std::lock_guard<std::mutex> l(m_);
    D3D11_TEXTURE2D_DESC have{};
    if (latest_) latest_->GetDesc(&have);
    if (!latest_ || lw_ != w || lh_ != h || have.Format != d.Format) {
        D3D11_TEXTURE2D_DESC n = d;
        n.Width = w;
        n.Height = h;
        n.MipLevels = 1;
        n.ArraySize = 1;
        n.Usage = D3D11_USAGE_DEFAULT;
        n.BindFlags = 0;
        n.CPUAccessFlags = 0;
        n.MiscFlags = 0;
        latest_ = nullptr;
        if (SUCCEEDED(gpu_->dev->CreateTexture2D(&n, nullptr, latest_.put()))) lw_ = w, lh_ = h;
    }
    if (!latest_) return;
    D3D11_BOX box{0, 0, 0, UINT(w), UINT(h), 1};
    gpu_->ctx->CopySubresourceRegion(latest_.get(), 0, 0, 0, 0, tex, 0, &box);
    ++frames_;
    frameT_ = t;
    number_ = number;
}

void Cap::onFrame() {
    auto& I = *impl_;
    wgc::Direct3D11CaptureFrame frame{nullptr};
    try { frame = I.pool.TryGetNextFrame(); } catch (...) { return; }
    if (!frame) return;
    const auto cs = frame.ContentSize();
    const int64_t t = frame.SystemRelativeTime().count();
    winrt::com_ptr<ID3D11Texture2D> tex;
    try {
        auto access = frame.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
        access->GetInterface(IID_PPV_ARGS(tex.put()));
    } catch (...) { frame.Close(); return; }
    D3D11_TEXTURE2D_DESC d{};
    tex->GetDesc(&d);
    const int w = std::min<int>(cs.Width, d.Width), h = std::min<int>(cs.Height, d.Height);
    if (w > 0 && h > 0) keepLatest(tex.get(), d, w, h, t);
    frame.Close();
    cv_.notify_all();
    // A window that changed size: the pool is made again at the new size (the frame above was cut to its content).
    if (cs.Width != I.size.Width || cs.Height != I.size.Height) {
        I.size = cs;
        try { I.pool.Recreate(I.dev, I.fmt, 2, cs); } catch (...) {}
    }
}

bool Cap::lost() {
    std::lock_guard<std::mutex> l(m_);
    return gpu_ && gpu_->lost();
}

void Cap::dropDevice() {
    std::lock_guard<std::mutex> l(m_);
    if (gpu_) gpu_->dropped = true;
}

bool Cap::waitFrame(uint64_t after, int timeoutMs) {
    std::unique_lock<std::mutex> l(m_);
    return cv_.wait_for(l, std::chrono::milliseconds(timeoutMs), [&] { return frames_ > after || gone_; }) && frames_ > after;
}

bool Cap::waitFrameAfter(int64_t t, int timeoutMs) {
    std::unique_lock<std::mutex> l(m_);
    return cv_.wait_for(l, std::chrono::milliseconds(timeoutMs), [&] { return (frames_ && frameT_ > t) || gone_; }) && frames_ && frameT_ > t;
}

bool Cap::read(Raw& out, std::string& why, int level, bool rough) {
    lastUse = qpcNow100ns();
    std::lock_guard<std::mutex> cl(gpu_->lock);
    if (gpu_->lost()) { why = "the graphics device of this capture was lost"; return false; }
    ID3D11Device* dev = gpu_->dev.get();
    ID3D11DeviceContext* ctx = gpu_->ctx.get();
    winrt::com_ptr<ID3D11Texture2D> src;
    uint32_t space = 0;
    {
        std::lock_guard<std::mutex> l(m_);
        if (!latest_) { why = gone_ ? "the window is gone" : "no frame has arrived from the window yet"; return false; }
        src = latest_;
        out.index = frames_;
        out.t = frameT_;
        out.number = number_;
        space = space_;
        out.fullW = out.w = lw_;
        out.fullH = out.h = lh_;
    }
    D3D11_TEXTURE2D_DESC d{};
    src->GetDesc(&d);
    out.guessed = d.Format == DXGI_FORMAT_R10G10B10A2_UNORM && !space && tap_;
    out.pq = d.Format == DXGI_FORMAT_R10G10B10A2_UNORM && (space == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020 + 1 || (out.guessed && hdrScreen));
    // An HDR frame of the game's is read whole: its brightest pixels are measured, and halving PQ steps is not halving light.
    if (!rough && (out.pq || (tap_ && d.Format == DXGI_FORMAT_R16G16B16A16_FLOAT))) level = 0;
    while (level > 0 && ((int(d.Width) >> level) < 16 || (int(d.Height) >> level) < 16)) --level;
    ID3D11Texture2D* from = src.get();
    UINT sub = 0;
    if (level > 0) {
        D3D11_TEXTURE2D_DESC md{};
        if (mips_) mips_->GetDesc(&md);
        if (!mips_ || md.Width != d.Width || md.Height != d.Height || md.Format != d.Format || int(md.MipLevels) < level + 1) {
            D3D11_TEXTURE2D_DESC n = d;
            n.MipLevels = UINT(level + 1);
            n.Usage = D3D11_USAGE_DEFAULT;
            n.BindFlags = D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET;
            n.CPUAccessFlags = 0;
            n.MiscFlags = D3D11_RESOURCE_MISC_GENERATE_MIPS;
            mips_ = nullptr;
            mipsView_ = nullptr;
            if (FAILED(dev->CreateTexture2D(&n, nullptr, mips_.put())) || FAILED(dev->CreateShaderResourceView(mips_.get(), nullptr, mipsView_.put()))) {
                mips_ = nullptr;
                mipsView_ = nullptr;
                level = 0;  // this format cannot have mipmaps here: the frame is read whole
            }
        }
        if (level > 0) {
            ctx->CopySubresourceRegion(mips_.get(), 0, 0, 0, 0, src.get(), 0, nullptr);
            ctx->GenerateMips(mipsView_.get());
            from = mips_.get();
            sub = UINT(level);
            out.w = std::max(1, int(d.Width) >> level);
            out.h = std::max(1, int(d.Height) >> level);
        }
    }
    out.level = level;
    auto& stage = rough ? stagingRough_ : staging_;  // two sizes in turn: neither is made again for the other
    D3D11_TEXTURE2D_DESC sd{};
    if (stage) stage->GetDesc(&sd);
    if (!stage || int(sd.Width) != out.w || int(sd.Height) != out.h || sd.Format != d.Format) {
        D3D11_TEXTURE2D_DESC n = d;
        n.Width = out.w;
        n.Height = out.h;
        n.MipLevels = 1;
        n.Usage = D3D11_USAGE_STAGING;
        n.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        n.BindFlags = 0;
        n.MiscFlags = 0;
        stage = nullptr;
        HRESULT hr = dev->CreateTexture2D(&n, nullptr, stage.put());
        if (FAILED(hr)) { why = "no staging texture: " + hresultText(hr); return false; }
    }
    ctx->CopySubresourceRegion(stage.get(), 0, 0, 0, 0, from, sub, nullptr);
    D3D11_MAPPED_SUBRESOURCE m{};
    HRESULT hr = ctx->Map(stage.get(), 0, D3D11_MAP_READ, 0, &m);
    if (FAILED(hr)) { why = "reading the frame failed: " + hresultText(hr); return false; }
    out.half = d.Format == DXGI_FORMAT_R16G16B16A16_FLOAT;
    const int bpp = out.half ? 8 : 4;
    out.stride = out.w * bpp;
    out.px.resize(size_t(out.stride) * out.h);
    for (int y = 0; y < out.h; ++y) memcpy(out.px.data() + size_t(y) * out.stride, static_cast<uint8_t*>(m.pData) + size_t(y) * m.RowPitch, out.stride);
    ctx->Unmap(stage.get(), 0);
    // The game's own frames come as it draws them: 8 bits in the other order, or 10 bits a colour.
    if (out.pq) return true;
    if (d.Format == DXGI_FORMAT_R8G8B8A8_UNORM || d.Format == DXGI_FORMAT_R8G8B8A8_UNORM_SRGB || d.Format == DXGI_FORMAT_R10G10B10A2_UNORM) {
        const bool ten = d.Format == DXGI_FORMAT_R10G10B10A2_UNORM;
        auto* px = reinterpret_cast<uint32_t*>(out.px.data());
        for (size_t i = 0, n = size_t(out.w) * out.h; i < n; ++i) {
            const uint32_t v = px[i];
            px[i] = 0xFF000000u | (ten ? ((v >> 2) & 0xFF) << 16 | ((v >> 12) & 0xFF) << 8 | ((v >> 22) & 0xFF)
                                       : (v & 0xFF) << 16 | (v & 0xFF00) | ((v >> 16) & 0xFF));
        }
    }
    return true;
}

void Cap::close() {
    if (tap_) { closeTap(); return; }
    if (!impl_) return;
    auto& I = *impl_;
    try {
        if (I.pool) I.pool.FrameArrived(I.arrived);
        if (I.item) I.item.Closed(I.closed);
        if (I.session) I.session.Close();
        if (I.pool) I.pool.Close();
    } catch (...) {
    }
    I.session = nullptr;
    I.pool = nullptr;
    I.item = nullptr;
}

Cap::~Cap() { close(); }

namespace {
std::mutex g_capsLock;
std::map<std::pair<HWND, bool>, std::shared_ptr<Cap>> g_caps;
std::map<DWORD, std::shared_ptr<Cap>> g_taps;  // a game's own frames, by its process
}  // namespace

static bool useless(Cap& c) { return c.closedByWindow() || c.lost(); }

std::shared_ptr<Cap> capFor(HWND h, bool hdr, std::string& why) {
    std::lock_guard<std::mutex> l(g_capsLock);
    auto key = std::make_pair(h, hdr);
    auto it = g_caps.find(key);
    if (it != g_caps.end() && !useless(*it->second)) { it->second->lastUse = qpcNow100ns(); return it->second; }
    if (it != g_caps.end()) { it->second->close(); g_caps.erase(it); }
    // A window captured in the other pixel format (the display changed between SDR and HDR) is let go.
    auto other = g_caps.find(std::make_pair(h, !hdr));
    if (other != g_caps.end()) { other->second->close(); g_caps.erase(other); }
    auto c = Cap::open(h, hdr, why);
    if (c) g_caps[key] = c;
    return c;
}

std::shared_ptr<Cap> tapFor(DWORD pid, std::string& why) {
    std::lock_guard<std::mutex> l(g_capsLock);
    auto it = g_taps.find(pid);
    if (it != g_taps.end() && !useless(*it->second)) { it->second->lastUse = qpcNow100ns(); return it->second; }
    if (it != g_taps.end()) { it->second->close(); g_taps.erase(it); }
    auto c = Cap::openTap(pid, why);
    if (c) g_taps[pid] = c;
    return c;
}

void closeIdleCaps(int64_t idle) {
    std::lock_guard<std::mutex> l(g_capsLock);
    const int64_t now = qpcNow100ns();
    for (auto it = g_caps.begin(); it != g_caps.end();) {
        // A capture still held elsewhere (a clip recording) is in use whatever its time says.
        if ((now - it->second->lastUse > idle && it->second.use_count() == 1) || useless(*it->second)) {
            it->second->close();
            it = g_caps.erase(it);
        } else ++it;
    }
    for (auto it = g_taps.begin(); it != g_taps.end();) {
        if ((now - it->second->lastUse > idle && it->second.use_count() == 1) || useless(*it->second)) {
            it->second->close();
            it = g_taps.erase(it);
        } else ++it;
    }
}

void closeAllCaps() {
    std::lock_guard<std::mutex> l(g_capsLock);
    for (auto& [k, c] : g_caps) c->close();
    for (auto& [k, c] : g_taps) c->close();
    g_caps.clear();
    g_taps.clear();
}

// Lets go of every capture whose graphics device is lost; how many those were.
int dropLostCaps() {
    std::lock_guard<std::mutex> l(g_capsLock);
    int n = 0;
    for (auto it = g_caps.begin(); it != g_caps.end();) if (it->second->lost()) { it->second->close(); it = g_caps.erase(it); ++n; } else ++it;
    for (auto it = g_taps.begin(); it != g_taps.end();) if (it->second->lost()) { it->second->close(); it = g_taps.erase(it); ++n; } else ++it;
    return n;
}

int dropDevicesForTest() {
    std::lock_guard<std::mutex> l(g_capsLock);
    for (auto& [k, c] : g_caps) c->dropDevice();
    for (auto& [k, c] : g_taps) c->dropDevice();
    return int(g_caps.size() + g_taps.size());
}
