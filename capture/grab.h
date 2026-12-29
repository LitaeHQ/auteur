// Windows Graphics Capture of one window, kept warm, and what a window looks like from outside (minimised, covered,
// in front). Nothing here runs in the captured process or touches its graphics device: the desktop compositor hands
// over a copy of what the window shows, into a D3D11 device of this helper's own.
// The other source is the game's own frames (tap.cpp): what it draws, when Windows has no picture of its window.
#pragma once
#include "common.h"

#include <atomic>
#include <condition_variable>
#include <d3d11.h>
#include <thread>
#include <winrt/base.h>

struct WinState {
    HWND hwnd = nullptr;
    bool exists = false, visible = false, minimized = false, foreground = false, occluded = false, cloaked = false;
    std::string coveredBy;  // class name of the first window of another program found over it
    RECT client{};          // the client area on screen, physical pixels
    std::string json() const;
};
WinState windowState(HWND h);
// The window to capture for a process: its biggest visible top-level window that is not layered (ViceHook's overlay
// is layered) and not a console. A minimised window still counts (by its restored size), so it can be reported.
HWND mainWindowOf(DWORD pid);
// Layered windows of the process that are shown (ViceHook's overlay, class ViceHookOverlay, first).
std::vector<HWND> overlaysOf(DWORD pid, HWND main);
std::string className(HWND h);

// What the monitor under a window is like: HDR (BT.2100 PQ) or not, its SDR white level and peak, in nits.
struct Display { bool hdr = false; float sdrWhite = 80, peak = 80; };
Display displayOf(HWND h);

// Pixels read back from a capture, as they came (before crop and scale).
struct Raw {
    std::vector<uint8_t> px;
    int w = 0, h = 0, stride = 0;
    int fullW = 0, fullH = 0;  // the frame's size; w and h are smaller when a reduced level was read
    int level = 0;             // 0: the frame itself; n: the GPU halved it n times (a box filter) before reading
    bool half = false;       // FP16 RGBA (HDR) instead of BGRA8
    bool pq = false;         // R10G10B10A2 as the game presented it: HDR10, PQ over BT.2020
    bool guessed = false;    // 10 bits a colour in a colour space nobody saw being set: HDR10 on a screen in HDR mode, else SDR
    uint64_t index = 0;      // which frame of this capture (1 = the first)
    int64_t number = 0;      // the game's own frames: which of its presents this was
    int64_t t = 0;           // the compositor's timestamp of the frame (QPC, 100 ns)
};

// A graphics device of this helper's own; its context is used from frame callbacks and request threads.
struct Gpu {
    winrt::com_ptr<ID3D11Device> dev;
    winrt::com_ptr<ID3D11DeviceContext> ctx;
    std::mutex lock;
    std::atomic<bool> dropped{false};  // a test says: as if the driver had taken it away
    // The driver takes a device away when it resets the graphics card (another program's fault is enough). It never comes
    // back: whatever was made on it has to be made again on a new one.
    bool lost() { return dropped || FAILED(dev->GetDeviceRemovedReason()); }
};

class Cap : public std::enable_shared_from_this<Cap> {
public:
    // The game's own frames, which its Auteur addon shares (addon/src/frametap.h). They come while this is in use.
    static std::shared_ptr<Cap> openTap(DWORD pid, std::string& why);
    bool isTap() const { return tap_ != nullptr; }
    std::string tapWhy();     // why no frame comes, when none does
    // A capture of a window; hdr asks for FP16 frames (needed to keep an HDR picture's range).
    static std::shared_ptr<Cap> open(HWND h, bool hdr, std::string& why);
    ~Cap();
    void close();
    // Waits until a frame newer than `after` (frame index) has arrived, or timeoutMs passes. True when one has.
    bool waitFrame(uint64_t after, int timeoutMs);
    // Waits for a frame stamped after time t (QPC 100 ns).
    bool waitFrameAfter(int64_t t, int timeoutMs);
    // Reads the latest frame. level > 0 lets the GPU halve it that many times first (mipmaps), so a 4K frame wanted
    // at 1280 wide is read back at 1920 and not 3840: a quarter of the bytes, and of the work left for the CPU.
    // rough: only to compare frames with each other; an HDR one is halved too.
    bool read(Raw& out, std::string& why, int level = 0, bool rough = false);
    struct FilmDesk* filmDesk();  // the block of filming frame by frame; null for a window
    void size(int& w, int& h) { std::lock_guard<std::mutex> l(m_); w = lw_; h = lh_; }
    uint64_t frames() { std::lock_guard<std::mutex> l(m_); return frames_; }
    int64_t lastFrameTime() { std::lock_guard<std::mutex> l(m_); return frameT_; }
    bool closedByWindow() const { return gone_; }
    bool lost();  // its graphics device is gone: capFor and tapFor make a new capture
    void dropDevice();  // for a test of that
    HWND hwnd() const { return hwnd_; }
    bool hdr() const { return hdr_; }
    std::string borderNote;   // whether the yellow capture border could be turned off
    std::atomic<int64_t> lastUse{0};
    std::atomic<bool> hdrScreen{false};  // the game's own frames: its window is on a screen in HDR mode

private:
    struct Impl;
    std::shared_ptr<Impl> impl_;
    struct Tap;
    std::shared_ptr<Tap> tap_;
    std::shared_ptr<Gpu> gpu_;
    void tapLoop();
    void closeTap();
    void tapTake();
    void keepLatest(ID3D11Texture2D* tex, const D3D11_TEXTURE2D_DESC& d, int w, int h, int64_t t, int64_t number = 0);
    HWND hwnd_ = nullptr;
    bool hdr_ = false;
    std::atomic<bool> gone_{false};
    std::mutex m_;
    std::condition_variable cv_;
    winrt::com_ptr<ID3D11Texture2D> latest_, staging_, stagingRough_, mips_;
    winrt::com_ptr<ID3D11ShaderResourceView> mipsView_;
    int lw_ = 0, lh_ = 0;
    uint64_t frames_ = 0;
    int64_t frameT_ = 0, number_ = 0;
    uint32_t space_ = 0;  // the game's own frames: their colour space, as in TapHeader
    void onFrame();
    friend struct CapAccess;
};

bool captureInit(std::string& why);
extern std::string g_initTimes;
// One warm capture per window, shared; idle ones are closed after a while.
std::shared_ptr<Cap> capFor(HWND h, bool hdr, std::string& why);
std::shared_ptr<Cap> tapFor(DWORD pid, std::string& why);  // the same for a game's own frames
void closeIdleCaps(int64_t idle100ns);
void closeAllCaps();
int dropLostCaps();        // lets go of every capture whose graphics device is lost; how many those were
int dropDevicesForTest();  // as if the driver had just reset the graphics card

// Where a window's capture frame sits on screen: Windows Graphics Capture hands over the window's visible frame
// (DWM's extended frame bounds); what is not the client area is cut away from that.
POINT frameOrigin(HWND h, int frameW, int frameH, std::string* note);
