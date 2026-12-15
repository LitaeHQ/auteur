// Windows Graphics Capture of one window, kept warm, and what a window looks like from outside (minimised, covered,
// in front). Nothing here runs in the captured process or touches its graphics device: the desktop compositor hands
// over a copy of what the window shows, into a D3D11 device of this helper's own.
#pragma once
#include "common.h"

#include <condition_variable>
#include <d3d11.h>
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
    uint64_t index = 0;      // which frame of this capture (1 = the first)
    int64_t t = 0;           // the compositor's timestamp of the frame (QPC, 100 ns)
};

class Cap {
public:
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
    bool read(Raw& out, std::string& why, int level = 0);
    void size(int& w, int& h) { std::lock_guard<std::mutex> l(m_); w = lw_; h = lh_; }
    uint64_t frames() { std::lock_guard<std::mutex> l(m_); return frames_; }
    int64_t lastFrameTime() { std::lock_guard<std::mutex> l(m_); return frameT_; }
    bool closedByWindow() const { return gone_; }
    HWND hwnd() const { return hwnd_; }
    bool hdr() const { return hdr_; }
    std::string borderNote;   // whether the yellow capture border could be turned off
    std::atomic<int64_t> lastUse{0};

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
    HWND hwnd_ = nullptr;
    bool hdr_ = false;
    std::atomic<bool> gone_{false};
    std::mutex m_;
    std::condition_variable cv_;
    winrt::com_ptr<ID3D11Texture2D> latest_, staging_, mips_;
    winrt::com_ptr<ID3D11ShaderResourceView> mipsView_;
    int lw_ = 0, lh_ = 0;
    uint64_t frames_ = 0;
    int64_t frameT_ = 0;
    void onFrame();
    friend struct CapAccess;
};

bool captureInit(std::string& why);
extern std::string g_initTimes;
// One warm capture per window, shared; idle ones are closed after a while.
std::shared_ptr<Cap> capFor(HWND h, bool hdr, std::string& why);
void closeIdleCaps(int64_t idle100ns);
void closeAllCaps();

// Where a window's capture frame sits on screen: Windows Graphics Capture hands over the window's visible frame
// (DWM's extended frame bounds); what is not the client area is cut away from that.
POINT frameOrigin(HWND h, int frameW, int frameH, std::string* note);
