// auteur-capture: pictures, video and sound of a game's window from outside the game.
//
// One long-lived process, started by mcp/capture.mjs on first use and reused. It reads one JSON request per line on
// stdin and writes one JSON answer per line on stdout ({ id, ok, ... }); requests run side by side, so a clip can
// record while stills are taken. It ends when stdin closes, finishing any clip first so the file plays.
//
// Pictures come from Windows Graphics Capture: the desktop compositor hands over a copy of what the window shows. With
// "tap": true they are the game's own frames, which its Auteur addon shares (tap.cpp): those are there too when Windows
// has no picture of the window (a monitor that is off, a locked session, a minimised window).
// Sound comes from WASAPI process loopback: what the game's process plays, nothing else on the machine. None of it
// runs code in the game.
// A capture stays warm after first use, so a still is a copy of the latest frame, not a new capture.
//
// Commands: ping, windows, still, file, burst, sheet, clipStart, clipStop, clipStatus, clipSheet, sound, track, probe,
// filmStart, filmStatus, filmStop, filmVideo, filmCompare, filmJumps, filmPops, filmTints, filmBlend (film.inl). Times are milliseconds
// of QueryPerformanceCounter (clockMs), the clock Node's process.hrtime also reads.
#include "common.h"
#include "cut.h"
#include "grab.h"
#include "hudtext.h"
#include "media.h"

#include <timeapi.h>
#include <deque>
#include <functional>
#include <thread>

#include <algorithm>
#include <winrt/Windows.Foundation.h>

static const char* kVersion = "2";

// ---- output ---------------------------------------------------------------------------------------------------

static std::mutex g_out;
static void send(const std::string& line) {
    std::lock_guard<std::mutex> l(g_out);
    static HANDLE h = GetStdHandle(STD_OUTPUT_HANDLE);
    std::string s = line + "\n";
    DWORD w = 0;
    WriteFile(h, s.data(), DWORD(s.size()), &w, nullptr);
}

struct Fail { std::string why; };

static void sleepUntil(int64_t t) {
    static thread_local HANDLE timer = CreateWaitableTimerExW(nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
    const int64_t wait = t - qpcNow100ns();
    if (wait <= 0) return;
    if (timer) {
        LARGE_INTEGER due;
        due.QuadPart = -wait;
        SetWaitableTimer(timer, &due, 0, nullptr, nullptr, FALSE);
        WaitForSingleObject(timer, INFINITE);
    } else Sleep(DWORD(wait / 10000));
}

static std::string hwndText(HWND h) {
    char b[32];
    snprintf(b, sizeof b, "0x%llX", (unsigned long long)(uintptr_t)h);
    return b;
}

static double round1(double v) { return std::round(v * 10) / 10; }

// ---- the target -----------------------------------------------------------------------------------------------

struct Target {
    HWND hwnd = nullptr;
    DWORD pid = 0;
    bool tap = false;  // the game's own frames, not its window's
};

static Target target(const JVal& q) {
    Target t;
    if (auto v = q.get("hwnd")) {
        if (v->kind == JVal::Num) t.hwnd = reinterpret_cast<HWND>(uintptr_t(v->n));
        else if (v->kind == JVal::Str) t.hwnd = reinterpret_cast<HWND>(uintptr_t(strtoull(v->s.c_str(), nullptr, 0)));
        if (t.hwnd) GetWindowThreadProcessId(t.hwnd, &t.pid);
        if (!t.hwnd || !IsWindow(t.hwnd)) throw Fail{"the window " + hwndText(t.hwnd) + " does not exist"};
        return t;
    }
    t.pid = DWORD(q.num("pid", 0));
    if (!t.pid) throw Fail{"say which window: pid (the game's process) or hwnd"};
    t.hwnd = mainWindowOf(t.pid);
    t.tap = q.flag("tap", false);
    if (!t.hwnd && !t.tap) throw Fail{"process " + std::to_string(t.pid) + " has no visible window"};
    return t;
}

// ---- one picture of the window --------------------------------------------------------------------------------

struct ComposeOpts {
    int maxW = 1280, maxH = 0;
    int boxW = 0, boxH = 0;   // a fixed output size (a clip): the picture is fitted and centred in it
    bool clientOnly = true;   // cut away the title bar and borders
    bool overlay = true;
    float sdrWhite = 0;       // nits of SDR white in the game's own HDR frames; 0: kSdrWhite
    bool keepHdr = false;     // keep the HDR values of the picture too, when its frame has them
    bool allowLevels = true;  // let the GPU halve the frame first when the picture is much smaller than it
};

struct Overlays {
    bool requested = false;
    DWORD pid = 0;
    std::vector<std::shared_ptr<Cap>> caps;
    std::vector<std::string> notes;
};

// The overlay windows of the process that are shown now, captured too (ViceHook draws game.hud and game.notify text
// into a layered, click-through, topmost window of the game's process, which is not part of the game's own window).
static Overlays overlaysFor(const Target& t, bool wanted, bool waitFirst) {
    Overlays o;
    o.requested = wanted;
    if (!wanted || !t.pid) return o;
    o.pid = t.pid;
    for (HWND h : overlaysOf(t.pid, t.hwnd)) {
        std::string why;
        auto c = capFor(h, false, why);
        if (!c) { o.notes.push_back(className(h) + " " + hwndText(h) + ": " + why); continue; }
        if (waitFirst && !c->frames()) c->waitFrame(0, 600);
        o.caps.push_back(c);
    }
    return o;
}

// What the game's own HDR frames are turned into an SDR picture by: they say nits, not where white is. 203 is what BT.2408
// gives for a white page under HDR; 1000 is the brightest the game draws unless its settings say otherwise. Both are fixed,
// so that two pictures can be compared.
constexpr float kSdrWhite = 203, kHdrPeak = 1000;

struct Composed {
    Image img;
    Raw raw;  // only its metadata is kept (px is released)
    int srcW = 0, srcH = 0;
    RECT bars{};              // what was cut away of black bars around the game's picture, in the frame's pixels
    bool toneMapped = false;  // the frame was HDR
    float white = 0, mapped = 0;  // nits: SDR white, and what became the brightest of the picture
    Nits nits;
    ImageF hdr;                // the picture with its HDR values (keepHdr)
    int overlaysIncluded = 0;
    bool hudDrawnHere = false;  // game.hud text this helper drew into the picture, because ViceHook hides its own
    std::vector<std::string> overlayDetail, notes;
};

// The game draws 16:9. In a window of another shape it puts its picture in the middle, with black bars above and below or at the
// sides: those are not the picture, and a place on the screen that is worked out from the camera would be off by them. Only bars
// that are black are cut away; a panel drawn over a corner of one does not count.
static bool barsAround(const Raw& raw, int cx, int cy, int cw, int ch, int& bx, int& by) {
    bx = by = 0;
    const double shape = 16.0 / 9.0, is = double(cw) / ch;
    if (std::abs(is / shape - 1) < 0.01) return false;
    if (is < shape) by = (ch - int(std::lround(cw / shape))) / 2;
    else bx = (cw - int(std::lround(ch * shape))) / 2;
    if (bx < 2 && by < 2) return false;
    int seen = 0, black = 0;
    const auto look = [&](int x, int y) {
        const uint8_t* row = raw.px.data() + size_t(cy + y) * raw.stride;
        bool dark = true;
        if (raw.half) { const auto* v = reinterpret_cast<const uint16_t*>(row) + size_t(cx + x) * 4; for (int i = 0; i < 3; ++i) dark &= (v[i] & 0x8000) || v[i] < 0x1C00; }  // under 0.004
        else if (raw.pq) { const uint32_t v = reinterpret_cast<const uint32_t*>(row)[cx + x]; for (int i = 0; i < 3; ++i) dark &= (v >> (10 * i) & 1023) < 64; }
        else { const uint8_t* v = row + size_t(cx + x) * 4; dark = v[0] <= 3 && v[1] <= 3 && v[2] <= 3; }
        ++seen, black += dark;
    };
    // Up to a pixel before the edge, which is mixed with the picture when the frame was read halved.
    for (int i = 0; i < 64; ++i) for (int k = 0; k < 6; ++k) {
        if (by) { const int x = (cw - 1) * i / 63, y = (by - 2) * k / 5; look(x, y); look(x, ch - 1 - y); }
        else { const int y = (ch - 1) * i / 63, x = (bx - 2) * k / 5; look(x, y); look(cw - 1 - x, y); }
    }
    return black >= seen * 85 / 100;
}

static bool compose(Cap& game, HWND hwnd, const Overlays& ovs, const ComposeOpts& o, const Display& disp, Composed& out, std::string& why,
                    Raw* given = nullptr) {  // given: a frame that was read already, whole
    // The output size is worked out from the frame's full size first, so the GPU can be asked to halve the frame
    // as often as it can without going below it.
    int fw0 = 0, fh0 = 0;
    game.size(fw0, fh0);
    int want = 0;
    if (fw0 > 0 && fh0 > 0 && o.allowLevels) {
        int pw, ph;
        if (o.boxW) fitSize(fw0, fh0, o.boxW, o.boxH, pw, ph);
        else fitSize(fw0, fh0, o.maxW, o.maxH, pw, ph);
        while ((fw0 >> (want + 1)) >= pw && (fh0 >> (want + 1)) >= ph && want < 4) ++want;
    }
    Raw raw;
    if (given) raw = std::move(*given);
    else if (!game.read(raw, why, want)) return false;
    // The client area inside the frame (in the frame's full-size pixels).
    std::string note;
    const bool whole = game.isTap();  // the game's own frame has no borders to cut away
    const POINT org = whole ? POINT{0, 0} : frameOrigin(hwnd, raw.fullW, raw.fullH, &note);
    if (!note.empty() && !IsIconic(hwnd)) out.notes.push_back(note);  // a minimised window's rectangle is not its picture's
    RECT cr{};
    GetClientRect(hwnd, &cr);
    POINT ca{0, 0};
    ClientToScreen(hwnd, &ca);
    int fx = 0, fy = 0, fcw = raw.fullW, fch = raw.fullH;
    if (!whole && o.clientOnly && !IsIconic(hwnd) && cr.right > 0 && cr.bottom > 0) {
        fx = std::clamp<int>(ca.x - org.x, 0, raw.fullW - 1);
        fy = std::clamp<int>(ca.y - org.y, 0, raw.fullH - 1);
        fcw = std::min<int>(cr.right, raw.fullW - fx);
        fch = std::min<int>(cr.bottom, raw.fullH - fy);
        if (fcw <= 0 || fch <= 0) fx = fy = 0, fcw = raw.fullW, fch = raw.fullH;
    }
    if (o.clientOnly) {
        int bx = 0, by = 0;
        // In a halved frame only the pixels that are wholly inside: one on the edge is mixed with the window's border.
        const int l = raw.level, up = (1 << l) - 1, x0 = (fx + up) >> l, y0 = (fy + up) >> l;
        const int w0 = std::min((fx + fcw) >> l, raw.w) - x0, h0 = std::min((fy + fch) >> l, raw.h) - y0;
        if (w0 > 8 && h0 > 8 && barsAround(raw, x0, y0, w0, h0, bx, by)) {
            // From the full size, not from the halved one: to the pixel.
            const int w = by ? fcw : int(std::lround(fch * 16.0 / 9.0)), h = by ? int(std::lround(fcw * 9.0 / 16.0)) : fch;
            const int left = (fcw - w) / 2, top = (fch - h) / 2;
            out.bars = {left, top, fcw - w - left, fch - h - top};
            fx += left, fy += top, fcw = w, fch = h;
        }
    }
    out.srcW = fcw;
    out.srcH = fch;
    // The same rectangle in the pixels that were read (a reduced level divides everything by 2^level).
    const int L = raw.level;
    // Rounded up, so a border pixel halved into the first column is left out.
    int cx = std::min(raw.w - 1, (fx + (1 << L) - 1) >> L), cy = std::min(raw.h - 1, (fy + (1 << L) - 1) >> L);
    int cw = std::max(1, std::min(fcw >> L, raw.w - cx)), ch = std::max(1, std::min(fch >> L, raw.h - cy));
    int ow, oh;
    if (o.boxW) fitSize(fcw, fch, o.boxW, o.boxH, ow, oh), ow = std::min(ow, o.boxW), oh = std::min(oh, o.boxH);
    else fitSize(fcw, fch, o.maxW, o.maxH, ow, oh);
    // A box bigger than the window (a clip of a window made smaller): the picture is scaled up into it.
    if (o.boxW && ow < o.boxW && oh < o.boxH) {
        const double s = std::min(double(o.boxW) / fcw, double(o.boxH) / fch);
        ow = std::min(o.boxW, int(fcw * s)), oh = std::min(o.boxH, int(fch * s));
    }
    Image pic;
    if (raw.guessed) out.notes.push_back(std::string("the frame has 10 bits a colour and nobody saw its colour space being set (a game started with AUTEUR_HDR_FRAMES=on is watched): it is read as ") + (raw.pq ? "HDR10, because the screen is in HDR mode" : "SDR, because the screen is not in HDR mode"));
    if (raw.half || raw.pq) {
        ImageF f;
        out.white = whole ? (o.sdrWhite > 0 ? o.sdrWhite : kSdrWhite) : disp.sdrWhite;
        out.mapped = whole ? kHdrPeak : disp.peak;
        out.nits = (raw.pq ? measurePq10 : measureHalf)(raw.px.data(), raw.stride, cx, cy, cw, ch, out.white);
        (raw.pq ? scalePq10 : scaleHalf)(raw.px.data(), raw.stride, cx, cy, cw, ch, f, ow, oh);
        toneMap(f, pic, out.white, out.mapped);
        out.toneMapped = true;
        if (o.keepHdr) out.hdr = std::move(f);
    } else if (ow <= cw) {
        scaleBGRA(raw.px.data(), raw.stride, cx, cy, cw, ch, pic, ow, oh);
    } else {
        // Up-scaling (only into a clip's box): nearest neighbour is enough for that rare case.
        pic.alloc(ow, oh);
        for (int y = 0; y < oh; ++y)
            for (int x = 0; x < ow; ++x) {
                const uint8_t* s = raw.px.data() + size_t(cy + y * ch / oh) * raw.stride + size_t(cx + x * cw / ow) * 4;
                uint8_t* d = pic.row(y) + size_t(x) * 4;
                d[0] = s[0]; d[1] = s[1]; d[2] = s[2]; d[3] = 255;
            }
    }
    // Where the picture is on screen, to lay the overlays over it: the captured area, or for the game's own frame the part
    // of the client area it is shown in (fitted and centred: a 16:9 picture in a 16:10 window has bars).
    RECT at{org.x + fx, org.y + fy, org.x + fx + fcw, org.y + fy + fch};
    if (whole) {
        const double s = cr.right > 0 && cr.bottom > 0 ? std::min(double(cr.right) / fcw, double(cr.bottom) / fch) : 1;
        const int w = std::max(1, int(std::lround(fcw * s))), h = std::max(1, int(std::lround(fch * s)));
        at.left = ca.x + (cr.right - w) / 2, at.top = ca.y + (cr.bottom - h) / 2, at.right = at.left + w, at.bottom = at.top + h;
    }
    const double sx = double(ow) / (at.right - at.left), sy = double(oh) / (at.bottom - at.top);
    // Overlays, scaled by the same factor and laid where they are on screen relative to that.
    for (auto& oc : ovs.caps) {
        Raw orw;
        std::string ow2;
        if (!oc->read(orw, ow2, L) || orw.half) { out.overlayDetail.push_back(className(oc->hwnd()) + ": " + (ow2.empty() ? "unreadable" : ow2)); continue; }
        const POINT oo = frameOrigin(oc->hwnd(), orw.fullW, orw.fullH, nullptr);
        // The part of the overlay over the captured area, in screen pixels.
        const int ax = std::max<int>(oo.x, at.left), ay = std::max<int>(oo.y, at.top);
        const int bx = std::min<int>(oo.x + orw.fullW, at.right), by = std::min<int>(oo.y + orw.fullH, at.bottom);
        if (bx <= ax || by <= ay) { out.overlayDetail.push_back(className(oc->hwnd()) + ": not over the window"); continue; }
        const int dx = int(std::lround((ax - at.left) * sx)), dy = int(std::lround((ay - at.top) * sy));
        const int dw = std::max(1, int(std::lround((bx - ax) * sx))), dh = std::max(1, int(std::lround((by - ay) * sy)));
        Image ovl;
        // The overlay was read at the game frame's reduced level too: its rectangle is divided the same way.
        const int Lo = orw.level, sx0 = (ax - oo.x) >> Lo, sy0 = (ay - oo.y) >> Lo;
        const int sw0 = std::max(1, std::min((bx - ax) >> Lo, orw.w - sx0)), sh0 = std::max(1, std::min((by - ay) >> Lo, orw.h - sy0));
        scaleBGRA(orw.px.data(), orw.stride, sx0, sy0, sw0, sh0, ovl, dw, dh, true);
        compositeOver(pic, ovl.px.data(), ovl.w * 4, ovl.w, ovl.h, dx, dy);
        ++out.overlaysIncluded;
        const double age = ms100ns(qpcNow100ns() - orw.t);
        out.overlayDetail.push_back(className(oc->hwnd()) + " " + hwndText(oc->hwnd()) + ": included (its picture is " + std::to_string(int(age)) + " ms old)");
    }
    // Covered or minimised, the game has no overlay window: what the script shows is drawn in here instead (hudtext.cpp).
    if (ovs.requested && !out.overlaysIncluded) {
        const bool shown = !IsIconic(hwnd) && cr.right > 0 && cr.bottom > 0;
        const HudText t = shown ? drawHudText(pic, ovs.pid, float((ca.x - at.left) * sx), float((ca.y - at.top) * sy), float(cr.right * sx), float(cr.bottom * sy), cr.right, cr.bottom)
                                : drawHudText(pic, ovs.pid, 0, 0, float(ow), float(oh), fcw, fch);
        if (t.drawn) {
            ++out.overlaysIncluded;
            out.hudDrawnHere = true;
            out.overlayDetail.push_back("game.hud: " + std::to_string(t.texts) + " texts and " + std::to_string(t.bars) + " bars drawn into the picture by the capture helper (as they were " + std::to_string(t.ageMs) + " ms ago)" +
                                        (t.leftOut ? ", " + std::to_string(t.leftOut) + " more did not fit in the list" : ""));
        } else if (!t.why.empty()) out.overlayDetail.push_back("game.hud: " + t.why);
    }
    if (o.boxW) {
        out.img.alloc(o.boxW, o.boxH);
        for (size_t i = 3; i < out.img.px.size(); i += 4) out.img.px[i] = 255;
        blit(out.img, pic, (o.boxW - pic.w) / 2, (o.boxH - pic.h) / 2);
    } else out.img = std::move(pic);
    raw.px.clear();
    raw.px.shrink_to_fit();
    out.raw = std::move(raw);
    return true;
}

static std::string overlayJson(const Overlays& ovs, const Composed& c) {
    JOut o;
    o.add("requested", ovs.requested).add("included", c.overlaysIncluded > 0);
    std::string list = "[";
    for (size_t i = 0; i < c.overlayDetail.size(); ++i) list += (i ? "," : "") + jstr(c.overlayDetail[i]);
    for (size_t i = 0; i < ovs.notes.size(); ++i) list += (list.size() > 1 ? "," : "") + jstr(ovs.notes[i]);
    o.raw("detail", list + "]");
    if (c.hudDrawnHere) o.add("drawnBy", "capture helper").add("note", "ViceHook hides its overlay while the game is covered or minimised: the player sees this text once the game is in view again");
    else if (ovs.requested && ovs.caps.empty() && ovs.notes.empty())
        o.add("note", "no overlay window of the process is shown (ViceHook hides its overlay while nothing is drawn)");
    if (!ovs.requested) o.add("note", "left out on request (overlay: false)");
    return o.done();
}

// A warm capture of the window with at least one frame, or the reason there is none.
struct Prepared {
    Target t;
    WinState st;
    Display disp;
    std::shared_ptr<Cap> cap;
    bool wasWarm = false;
    double warmupMs = 0;
};

static Prepared prepare(const JVal& q) {
    Prepared p;
    p.t = target(q);
    p.st = windowState(p.t.hwnd);
    if (p.t.tap) {
        std::string why;
        const int64_t t0 = qpcNow100ns();
        p.cap = tapFor(p.t.pid, why);
        if (!p.cap) throw Fail{why};
        if (p.t.hwnd) p.disp = displayOf(p.t.hwnd);
        p.cap->hdrScreen = p.disp.hdr || q.str("hdr") == "force";
        // Left alone for a while no frames come: one of now is waited for, never an old one given.
        p.wasWarm = p.cap->lastFrameTime() > t0 - 500000;
        // The first time a device on the game's card is made as well, which takes seconds on a busy computer.
        if (!p.wasWarm && !p.cap->waitFrameAfter(t0 - 500000, p.cap->frames() ? 2500 : 8000)) throw Fail{"no frame came from the game within " + std::to_string((qpcNow100ns() - t0) / 10000000) + " s: " + p.cap->tapWhy()};
        p.warmupMs = ms100ns(qpcNow100ns() - t0);
        return p;
    }
    p.disp = displayOf(p.t.hwnd);
    const std::string hdrOpt = q.str("hdr", "auto");
    const bool fp16 = hdrOpt == "force" || (hdrOpt != "off" && p.disp.hdr);
    std::string why;
    const int64_t t0 = qpcNow100ns();
    p.cap = capFor(p.t.hwnd, fp16, why);
    if (!p.cap) throw Fail{why};
    p.wasWarm = p.cap->frames() > 0;
    if (!p.wasWarm && !p.cap->waitFrame(0, 2500)) {
        if (p.st.minimized) throw Fail{"the window is minimised and Windows hands over no picture of a minimised window: restore it (the window state is in this answer)"};
        throw Fail{"no picture arrived from the window within 2.5 s" + std::string(p.st.cloaked ? " (it is cloaked: on another virtual desktop or suspended)" : "")};
    }
    p.warmupMs = ms100ns(qpcNow100ns() - t0);
    return p;
}

static void addCommon(JOut& o, const Prepared& p, const Composed& c, const std::string* extra = nullptr) {
    const int64_t now = qpcNow100ns();
    JOut f;
    f.add("index", c.raw.index).add("clockMs", round1(ms100ns(c.raw.t))).add("ageMs", round1(ms100ns(now - c.raw.t)));
    o.raw("frame", f.done());
    o.raw("window", p.st.json());
    JOut h;
    // display: the screen is an HDR one. frames: this frame came with HDR values. The one does not follow from the other.
    h.add("display", p.disp.hdr).add("frames", c.toneMapped).add("toneMapped", c.toneMapped);
    if (c.toneMapped) {
        char above[24];  // a lamp far away is a few pixels in a million
        snprintf(above, sizeof above, "%.9f", c.nits.above);
        h.add("sdrWhiteNits", round1(c.white)).add("peakNits", round1(c.nits.peak)).raw("aboveWhite", above).add("mappedToNits", round1(c.mapped));
        h.add("format", c.raw.pq ? "HDR10: 10 bits a colour, PQ, BT.2020" : "scRGB: 16-bit float");
        h.add("how", "SDR white to 1.0, highlights above 80% folded into the rest with extended Reinhard up to mappedToNits, sRGB curve");
    } else if (p.disp.hdr) h.add("sdrWhiteNits", round1(p.disp.sdrWhite));
    if (extra) h.raw("kept", *extra);
    o.raw("hdr", h.done());
    o.add("sourceWidth", c.srcW).add("sourceHeight", c.srcH).add("warm", p.wasWarm).add("source", p.t.tap ? "game" : "window");
    if (c.bars.left || c.bars.top || c.bars.right || c.bars.bottom) {
        JOut b;
        b.add("left", int(c.bars.left)).add("top", int(c.bars.top)).add("right", int(c.bars.right)).add("bottom", int(c.bars.bottom));
        o.raw("bars", b.done());
    }
    if (!p.wasWarm) o.add("warmupMs", round1(p.warmupMs));
    if (!p.cap->borderNote.empty() && p.cap->borderNote != "no border") o.add("border", p.cap->borderNote);
    std::vector<std::string> notes = c.notes;
    if (p.st.minimized && !p.t.tap) notes.push_back("the window is minimised: this is the last picture it showed before that (frame.ageMs says how old)");
    if (notes.size()) {
        std::string a = "[";
        for (size_t i = 0; i < notes.size(); ++i) a += (i ? "," : "") + jstr(notes[i]);
        o.raw("notes", a + "]");
    }
}

static ComposeOpts composeOpts(const JVal& q, int defW) {
    ComposeOpts c;
    c.maxW = std::clamp(int(q.num("maxWidth", defW)), 16, 7680);
    c.maxH = std::clamp(int(q.num("maxHeight", 0)), 0, 4320);
    c.clientOnly = q.str("area", "client") != "window";
    c.overlay = q.flag("overlay", true);
    c.sdrWhite = float(std::clamp(q.num("sdrWhite", 0), 0.0, 1000.0));
    return c;
}

static void deliver(JOut& o, const Image& img, const JVal& q, const std::string& outKey, double* encodeMs) {
    const bool png = q.str("format", "jpeg") == "png";
    const int quality = int(q.num("quality", 85));
    std::vector<uint8_t> bytes;
    std::string why;
    const int64_t t = qpcNow100ns();
    if (!encodeImage(img, png, quality, bytes, why)) throw Fail{why};
    if (encodeMs) *encodeMs = ms100ns(qpcNow100ns() - t);
    o.add("mimeType", png ? "image/png" : "image/jpeg").add("width", img.w).add("height", img.h).add("bytes", uint64_t(bytes.size()));
    const std::string out = q.str(outKey.c_str());
    if (!out.empty()) {
        if (!writeFile(widen(out), bytes, why)) throw Fail{why};
        o.add("path", out);
    } else o.add("data", base64(bytes.data(), bytes.size()));
}

// ---- commands -------------------------------------------------------------------------------------------------

// Nothing but black: what Windows hands over for a window of a disconnected or locked session.
static bool allBlack(const Image& img) {
    for (int y = 0; y < img.h; y += 4) {
        const uint8_t* p = img.row(y);
        for (int x = 0; x < img.w; x += 4)
            if (p[x * 4] > 3 || p[x * 4 + 1] > 3 || p[x * 4 + 2] > 3) return false;
    }
    return true;
}

// A picture from a file (the game's own frame, as the addon saved it), brought to the size and format of a still.
static void cmdFile(const JVal& q, JOut& o) {
    const int64_t t0 = qpcNow100ns();
    Image full, img;
    std::string why;
    if (!decodeImage(widen(q.str("path")), full, why)) throw Fail{why};
    int w = 0, h = 0;
    fitSize(full.w, full.h, int(q.num("maxWidth", 1280)), int(q.num("maxHeight", 100000)), w, h);
    scaleBGRA(full.px.data(), full.w * 4, 0, 0, full.w, full.h, img, w, h);
    deliver(o, img, q, "out", nullptr);
    o.add("sourceWidth", full.w).add("sourceHeight", full.h).add("black", allBlack(img)).add("ms", round1(ms100ns(qpcNow100ns() - t0)));
}

#include "film.inl"

static void cmdStill(const JVal& q, JOut& o) {
    const int64_t t0 = qpcNow100ns();
    Prepared p = prepare(q);
    const bool draws = p.t.tap || !p.st.minimized;  // a minimised window gets no new picture
    if (q.flag("fresh", false) && draws && !p.cap->waitFrameAfter(t0, int(q.num("waitMs", 250))))
        o.add("freshNote", "no new frame arrived within the wait: the window's picture did not change (a paused or static scene), so the latest one is used");
    // settleFrames: wait for that many new frames first (after a camera cut, the game shows the new view a frame or
    // two later, and the compositor hands that frame over a little after that).
    const int settle = std::clamp(int(q.num("settleFrames", 0)), 0, 30);
    int settled = 0;
    for (const int64_t until = qpcNow100ns() + int64_t(q.num("settleMaxMs", 500)) * 10000; settled < settle && draws;) {
        const int left = int((until - qpcNow100ns()) / 10000);
        if (left <= 0 || !p.cap->waitFrame(p.cap->frames(), left)) break;
        ++settled;
    }
    if (settle) o.add("settledFrames", settled);
    ComposeOpts co = composeOpts(q, 1280);
    const std::string hdrOut = q.str("hdrOut");  // a file for the picture's HDR values
    co.keepHdr = !hdrOut.empty();
    Overlays ovs = overlaysFor(p.t, co.overlay, true);
    const int64_t t1 = qpcNow100ns();
    Composed c;
    std::string why;
    if (!compose(*p.cap, p.t.hwnd, ovs, co, p.disp, c, why)) throw Fail{why};
    const int64_t t2 = qpcNow100ns();
    double enc = 0;
    deliver(o, c.img, q, "out", &enc);
    std::string kept;
    if (!hdrOut.empty()) {
        JOut k;
        std::vector<uint8_t> bytes;
        if (!c.toneMapped) k.add("saved", false).add("why", "the frame is an SDR one: there is nothing above SDR white in it to keep");
        else {
            if (!encodeHdrPng(c.hdr, bytes, why) || !writeFile(widen(hdrOut), bytes, why)) throw Fail{why};
            k.add("saved", true).add("path", hdrOut).add("width", c.hdr.w).add("height", c.hdr.h).add("bytes", uint64_t(bytes.size()))
                .add("as", "PNG, 16 bits a colour, PQ over BT.2020 (cICP 9/16/0/1), without the overlay");
        }
        kept = k.done();
    }
    addCommon(o, p, c, kept.empty() ? nullptr : &kept);
    if (allBlack(c.img)) o.add("black", true);
    o.raw("overlay", overlayJson(ovs, c));
    JOut steps;
    steps.add("prepareMs", round1(ms100ns(t1 - t0))).add("readAndScaleMs", round1(ms100ns(t2 - t1))).add("encodeMs", round1(enc));
    o.raw("steps", steps.done());
    o.add("ms", round1(ms100ns(qpcNow100ns() - t0)));
}

struct SeriesFrame {
    Composed c;
    int i = 0;
    double offsetMs = 0, lateMs = 0;
    bool repeated = false;
};

// n frames at a fixed interval (0: every new frame the window shows). Each frame is composed as it is taken;
// encoding happens after, so a short interval is not held up by it.
static std::vector<SeriesFrame> series(Prepared& p, const Overlays& ovs, const ComposeOpts& co, int n, int intervalMs, double& spanMs) {
    std::vector<SeriesFrame> out;
    out.reserve(n);
    const int64_t t0 = qpcNow100ns();
    uint64_t prev = 0;
    for (int i = 0; i < n; ++i) {
        const int64_t want = t0 + int64_t(i) * intervalMs * 10000;
        if (intervalMs > 0) sleepUntil(want);
        else if (i) p.cap->waitFrame(prev, 1000);
        SeriesFrame f;
        f.i = i;
        std::string why;
        if (!compose(*p.cap, p.t.hwnd, ovs, co, p.disp, f.c, why)) throw Fail{"frame " + std::to_string(i + 1) + ": " + why};
        const int64_t now = qpcNow100ns();
        f.offsetMs = ms100ns(now - t0);
        f.lateMs = intervalMs > 0 ? std::max(0.0, ms100ns(now - want)) : 0;
        f.repeated = i > 0 && f.c.raw.index == prev;
        prev = f.c.raw.index;
        out.push_back(std::move(f));
    }
    spanMs = ms100ns(qpcNow100ns() - t0);
    return out;
}

static std::string seriesStats(const std::vector<SeriesFrame>& fs, int intervalMs, double spanMs) {
    int repeated = 0;
    double maxLate = 0;
    std::vector<double> gaps;
    for (size_t i = 0; i < fs.size(); ++i) {
        repeated += fs[i].repeated;
        maxLate = std::max(maxLate, fs[i].lateMs);
        if (i) gaps.push_back(ms100ns(fs[i].c.raw.t - fs[i - 1].c.raw.t));
    }
    double mean = 0;
    for (double g : gaps) mean += g;
    if (!gaps.empty()) mean /= gaps.size();
    JOut o;
    o.add("frames", int(fs.size())).add("intervalMs", intervalMs).add("spanMs", round1(spanMs)).add("repeated", repeated)
        .add("maxLateMs", round1(maxLate)).add("meanFrameGapMs", round1(mean));
    if (repeated) o.add("repeatedNote", "a repeated frame is one the window had not replaced yet when it was taken (the game drew no new frame in between)");
    return o.done();
}

static void cmdBurst(const JVal& q, JOut& o) {
    const int64_t t0 = qpcNow100ns();
    Prepared p = prepare(q);
    const int n = std::clamp(int(q.num("count", 6)), 1, 240);
    const int interval = std::clamp(int(q.num("intervalMs", 250)), 0, 60000);
    const ComposeOpts co = composeOpts(q, 960);
    Overlays ovs = overlaysFor(p.t, co.overlay, true);
    double span = 0;
    auto fs = series(p, ovs, co, n, interval, span);
    const std::string dir = q.str("outDir"), prefix = q.str("prefix", "burst");
    const bool png = q.str("format", "jpeg") == "png";
    std::string arr = "[";
    for (auto& f : fs) {
        JOut e;
        e.add("i", f.i).add("index", f.c.raw.index).add("clockMs", round1(ms100ns(f.c.raw.t))).add("offsetMs", round1(f.offsetMs))
            .add("repeated", f.repeated);
        if (interval > 0) e.add("lateMs", round1(f.lateMs));
        JVal fq = q;
        char name[64];
        snprintf(name, sizeof name, "%s-%03d.%s", prefix.c_str(), f.i + 1, png ? "png" : "jpg");
        if (!dir.empty()) { fq.o["out"].kind = JVal::Str; fq.o["out"].s = dir + "\\" + name; }
        else fq.o.erase("out");
        deliver(e, f.c.img, fq, "out", nullptr);
        arr += (f.i ? "," : "") + e.done();
    }
    o.raw("frames", arr + "]");
    o.raw("stats", seriesStats(fs, interval, span));
    if (!fs.empty()) { addCommon(o, p, fs.back().c); o.raw("overlay", overlayJson(ovs, fs.back().c)); }
    o.add("ms", round1(ms100ns(qpcNow100ns() - t0)));
}

// Tiles laid out in a grid, each with its number and time under it.
static Image makeSheet(const std::vector<Image>& tiles, const std::vector<std::wstring>& labels, int cols) {
    int tw = 0, th = 0;
    for (auto& t : tiles) tw = std::max(tw, t.w), th = std::max(th, t.h);
    const int rows = int((tiles.size() + cols - 1) / cols), gap = 4;
    Image s;
    s.alloc(cols * tw + (cols + 1) * gap, rows * th + (rows + 1) * gap);
    for (size_t i = 0; i < s.px.size(); i += 4) s.px[i] = s.px[i + 1] = s.px[i + 2] = 24, s.px[i + 3] = 255;
    for (size_t i = 0; i < tiles.size(); ++i) {
        const int x = gap + int(i % cols) * (tw + gap), y = gap + int(i / cols) * (th + gap);
        blit(s, tiles[i], x + (tw - tiles[i].w) / 2, y + (th - tiles[i].h) / 2);
        if (i < labels.size()) drawLabel(s, x + 4, y + 4, std::clamp(th / 12, 11, 22), labels[i]);
    }
    return s;
}

static int sheetColumns(const JVal& q, int n) {
    int cols = int(q.num("columns", 0));
    if (cols <= 0) cols = int(std::ceil(std::sqrt(double(n))));
    return std::clamp(cols, 1, n);
}

static void cmdSheet(const JVal& q, JOut& o) {
    const int64_t t0 = qpcNow100ns();
    Prepared p = prepare(q);
    const int n = std::clamp(int(q.num("count", 12)), 1, 64);
    const int interval = std::clamp(int(q.num("intervalMs", 250)), 0, 60000);
    const int cols = sheetColumns(q, n);
    const int width = std::clamp(int(q.num("width", 1600)), 160, 4096);
    ComposeOpts co = composeOpts(q, width);
    co.maxW = std::max(32, (width - (cols + 1) * 4) / cols);
    co.maxH = 0;
    Overlays ovs = overlaysFor(p.t, co.overlay, true);
    double span = 0;
    auto fs = series(p, ovs, co, n, interval, span);
    std::vector<Image> tiles;
    std::vector<std::wstring> labels;
    std::string arr = "[";
    for (auto& f : fs) {
        wchar_t l[64];
        swprintf(l, 64, L"%d  +%.2f s%s", f.i + 1, ms100ns(f.c.raw.t - fs[0].c.raw.t) / 1000.0, f.repeated ? L"  (same frame)" : L"");
        labels.push_back(l);
        JOut e;
        e.add("i", f.i).add("index", f.c.raw.index).add("clockMs", round1(ms100ns(f.c.raw.t))).add("offsetMs", round1(f.offsetMs)).add("repeated", f.repeated);
        arr += (f.i ? "," : "") + e.done();
        tiles.push_back(std::move(f.c.img));
    }
    Image sheet = makeSheet(tiles, labels, cols);
    deliver(o, sheet, q, "out", nullptr);
    o.add("columns", cols).add("rows", int((n + cols - 1) / cols));
    o.raw("frames", arr + "]");
    o.raw("stats", seriesStats(fs, interval, span));
    if (!fs.empty()) { addCommon(o, p, fs.back().c); o.raw("overlay", overlayJson(ovs, fs.back().c)); }
    o.add("ms", round1(ms100ns(qpcNow100ns() - t0)));
}

// ---- clips ----------------------------------------------------------------------------------------------------

struct Clip {
    int id = 0;
    Target t;
    Display disp;
    std::wstring path;
    std::string pathU8;
    int fps = 30, W = 0, H = 0;
    int64_t maxMs = 60000, maxFrames = 0;
    uint64_t maxBytes = 0;
    bool overlay = true;
    std::shared_ptr<Cap> cap;
    Mp4Writer mp4;
    AudioCap audio;
    AudioTimeline tl;
    bool audioOn = false;
    std::atomic<bool> audioReady{false};
    std::string audioNote;
    std::thread th;
    std::atomic<bool> stop{false}, running{false};
    std::string stopReason;
    int64_t start = 0, end = 0;
    uint64_t written = 0, repeated = 0, dropped = 0, minimizedFrames = 0, writeErrors = 0, overlayFrames = 0;
    std::string lastError;
    bool resized = false;
    int srcW = 0, srcH = 0;
    std::mutex tlLock;
    std::string result;  // the final answer once stopped
    std::once_flag finished;
};

static std::mutex g_clipsLock;
static std::map<int, std::shared_ptr<Clip>> g_clips;
static int g_nextClip = 1;

static void recordLoop(Clip* c) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_ABOVE_NORMAL);
    const int64_t period = 10000000 / c->fps;
    ComposeOpts co;
    co.boxW = c->W;
    co.boxH = c->H;
    co.overlay = c->overlay;
    Overlays ovs = overlaysFor(c->t, c->overlay, false);
    int64_t nextCheck = c->start;
    uint64_t prev = 0;
    bool minimized = false;
    int64_t k = 0;
    for (;; ++k) {
        int64_t due = c->start + k * period;
        sleepUntil(due);
        if (c->stop) { c->stopReason = c->stopReason.empty() ? "stopped" : c->stopReason; break; }
        int64_t now = qpcNow100ns();
        if (now - due > period) {  // behind: the ticks that passed are dropped, not squeezed in
            const int64_t skip = (now - due) / period;
            c->dropped += uint64_t(skip);
            k += skip;
            due = c->start + k * period;
        }
        if (c->maxFrames && k >= c->maxFrames) { c->stopReason = "has all its frames"; break; }
        if (k * period >= c->maxMs * 10000) { c->stopReason = "reached its maximum duration"; break; }
        if (now >= nextCheck) {
            nextCheck = now + 10000000;
            if (c->t.tap ? c->cap->closedByWindow() : !IsWindow(c->t.hwnd)) { c->stopReason = c->t.tap ? "the game ended" : "the window closed"; break; }
            minimized = !c->t.tap && IsIconic(c->t.hwnd) != 0;
            if (c->maxBytes) {
                WIN32_FILE_ATTRIBUTE_DATA fa{};
                if (GetFileAttributesExW(c->mp4.file().c_str(), GetFileExInfoStandard, &fa) &&
                    ((uint64_t(fa.nFileSizeHigh) << 32) | fa.nFileSizeLow) >= c->maxBytes) { c->stopReason = "reached its size cap"; break; }
            }
            ovs = overlaysFor(c->t, c->overlay, false);  // ViceHook shows and hides its overlay as text comes and goes
        }
        Composed cp;
        std::string why;
        if (!compose(*c->cap, c->t.hwnd, ovs, co, c->disp, cp, why)) { ++c->writeErrors; c->lastError = why; continue; }
        if (c->srcW && (cp.srcW != c->srcW || cp.srcH != c->srcH)) c->resized = true;
        c->srcW = cp.srcW, c->srcH = cp.srcH;
        if (k && cp.raw.index == prev) ++c->repeated;
        prev = cp.raw.index;
        if (minimized) ++c->minimizedFrames;
        if (cp.overlaysIncluded) ++c->overlayFrames;
        if (!c->mp4.video(cp.img, k * period, period, why)) { ++c->writeErrors; c->lastError = why; continue; }
        ++c->written;
    }
    c->end = c->start + k * period;
    c->running = false;
    CoUninitialize();
}

static std::string finishClip(Clip& c);

// A clip that ended by itself (its maximum duration, its size cap, the window closed) is finished at once, so its
// file plays even if nobody asks for it; clipStop then hands over that answer.
static void finishLater(int id) {
    std::shared_ptr<Clip> c;
    {
        std::lock_guard<std::mutex> l(g_clipsLock);
        auto it = g_clips.find(id);
        if (it != g_clips.end()) c = it->second;
    }
    if (c) std::thread([c] { CoInitializeEx(nullptr, COINIT_MULTITHREADED); finishClip(*c); CoUninitialize(); }).detach();
}

static std::string finishClipOnce(Clip& c);
static std::string finishClip(Clip& c) {
    std::call_once(c.finished, [&] { c.result = finishClipOnce(c); });
    return c.result;
}

static std::string finishClipOnce(Clip& c) {
    c.stop = true;
    if (c.th.joinable()) c.th.join();
    if (c.audioOn) {
        c.audio.stop();
        std::lock_guard<std::mutex> l(c.tlLock);
        c.tl.padTo(c.end);  // the sound runs as long as the picture
    }
    std::string why;
    const bool fin = c.mp4.finish(why);
    c.cap.reset();
    JOut o;
    o.add("clip", c.id).add("path", c.pathU8).add("stopped", c.stopReason);
    if (!fin) o.add("finishError", why);
    WIN32_FILE_ATTRIBUTE_DATA fa{};
    if (GetFileAttributesExW(c.path.c_str(), GetFileExInfoStandard, &fa)) o.add("bytes", (uint64_t(fa.nFileSizeHigh) << 32) | fa.nFileSizeLow);
    o.add("width", c.W).add("height", c.H).add("fps", c.fps).add("durationMs", round1(ms100ns(c.end - c.start)))
        .add("startClockMs", round1(ms100ns(c.start))).add("endClockMs", round1(ms100ns(c.end)));
    JOut fr;
    fr.add("written", c.written).add("dropped", c.dropped).add("repeated", c.repeated).add("minimized", c.minimizedFrames)
        .add("withOverlay", c.overlayFrames).add("errors", c.writeErrors);
    if (!c.lastError.empty()) fr.add("lastError", c.lastError);
    o.raw("frames", fr.done());
    o.add("resized", c.resized).add("encoder", c.mp4.encoder).add("bitrate", c.mp4.bitrate);
    if (c.audioOn) { o.add("soundFrom", c.audio.tapped ? "game" : "windows"); if (!c.audio.lost.empty()) o.add("soundLost", c.audio.lost); o.raw("sound", c.tl.json()); o.raw("outputs", soundOutputs(c.t.pid).json()); }
    else o.add("sound", "none: " + c.audioNote);
    // What the file holds, read back from it.
    Probe pr = probeFile(c.path);
    o.raw("file", pr.json());
    return o.done();
}

static void cmdClipStart(const JVal& q, JOut& o) {
    Prepared p = prepare(q);
    auto c = std::make_shared<Clip>();
    c->t = p.t;
    c->disp = p.disp;
    c->cap = p.cap;
    c->pathU8 = q.str("out");
    if (c->pathU8.empty()) throw Fail{"out: the .mp4 file to write"};
    c->path = widen(c->pathU8);
    c->fps = std::clamp(int(q.num("fps", 30)), 1, 60);
    c->maxMs = int64_t(std::clamp(q.num("maxSeconds", 60), 1.0, 1800.0) * 1000);
    c->maxBytes = uint64_t(std::max(0.0, q.num("maxMB", 0)) * 1024 * 1024);
    c->overlay = q.flag("overlay", true);
    // The size is fixed for the whole clip (a video stream has one size): the window's now, fitted in maxWidth, in
    // even numbers with the width a multiple of 16 (what H.264 encoders take without padding).
    WinState st = windowState(p.t.hwnd);
    int cw = st.client.right - st.client.left, ch = st.client.bottom - st.client.top;
    if (p.t.tap) p.cap->size(cw, ch);
    if (cw <= 0 || ch <= 0) { Raw r; std::string w; if (p.cap->read(r, w)) cw = r.w, ch = r.h; }
    if (cw <= 0 || ch <= 0) throw Fail{"the window has no size"};
    int ow, oh;
    fitSize(cw, ch, std::clamp(int(q.num("maxWidth", 1280)), 160, 3840), 0, ow, oh);
    c->W = std::max(16, ow / 16 * 16);
    c->H = std::max(16, oh / 2 * 2);
    // The sound is asked for first: whether it can be had decides whether the MP4 gets a sound stream. Packets are
    // let through only once the clip has started.
    std::string why;
    if (q.flag("audio", true)) {
        Clip* cp = c.get();
        c->tl.out = [cp](const int16_t* d, uint32_t n, uint64_t at) { std::string w; cp->mp4.audio(d, n, at, w); };
        const AudioCap::Sink sink = [cp](const int16_t* d, uint32_t n, int64_t qpc, bool silent) {
            if (!cp->audioReady) return;
            std::lock_guard<std::mutex> l(cp->tlLock);
            // Packets reach here some tens of ms after they played; half a second back is surely complete, so
            // up to there a time without packets (the process played nothing) is written as silence.
            if (!d) cp->tl.padTo(qpcNow100ns() - 5000000);
            else cp->tl.packet(d, n, qpc, silent);
        };
        std::string noTap;
        c->audioOn = (q.flag("soundTap", false) && c->audio.startTap(p.t.pid, sink, noTap)) || c->audio.start(p.t.pid, sink, c->audioNote);
        if (!noTap.empty()) o.add("soundTapWhy", noTap);
    } else c->audioNote = "not asked for (audio: false)";
    if (!c->mp4.open(c->path, c->W, c->H, c->fps, c->audioOn, why)) { c->audio.stop(); throw Fail{why}; }
    // leadMs: it begins a moment from now, so that what it shows can be told to begin with it (startClockMs says when).
    c->maxFrames = int64_t(std::clamp(q.num("frames", 0), 0.0, 200000.0));
    c->start = qpcNow100ns() + int64_t(std::clamp(q.num("leadMs", 0), 0.0, 5000.0) * 10000);
    c->tl.start = c->start;
    c->audioReady = true;
    // A size cap is also a duration cap at the stream's bitrate (the real file size is checked each second too).
    if (c->maxBytes && c->mp4.bitrate) {
        const double bps = (c->mp4.bitrate + (c->audioOn ? 192000.0 : 0)) / 8;
        c->maxMs = std::min<int64_t>(c->maxMs, int64_t(c->maxBytes / bps * 1000 * 0.95));
    }
    {
        std::lock_guard<std::mutex> l(g_clipsLock);
        c->id = g_nextClip++;
        g_clips[c->id] = c;
    }
    c->running = true;
    c->th = std::thread([cp = c.get()] {
        recordLoop(cp);
        if (!cp->stop) finishLater(cp->id);
    });
    o.add("clip", c->id).add("path", c->pathU8).add("width", c->W).add("height", c->H).add("fps", c->fps)
        .add("maxMs", c->maxMs).add("startClockMs", round1(ms100ns(c->start))).add("encoder", c->mp4.encoder).add("bitrate", c->mp4.bitrate)
        .add("sound", c->audioOn ? std::string(c->audio.tapped ? "recording the sound the game hands to Windows, before the volume mixer" : "recording the process's sound (process loopback)") : "none: " + c->audioNote).add("source", p.t.tap ? "game" : "window");
    o.raw("window", p.st.json());
    if (!p.cap->borderNote.empty() && p.cap->borderNote != "no border") o.add("border", p.cap->borderNote);
}

static void cmdClipStop(const JVal& q, JOut& o) {
    std::shared_ptr<Clip> c;
    {
        std::lock_guard<std::mutex> l(g_clipsLock);
        int id = int(q.num("clip", 0));
        if (!id && !g_clips.empty()) id = g_clips.rbegin()->first;
        auto it = g_clips.find(id);
        if (it == g_clips.end()) throw Fail{"no clip " + std::to_string(id) + " is recording"};
        c = it->second;
        g_clips.erase(it);
    }
    if (q.str("reason").size()) c->stopReason = q.str("reason");
    const std::string r = finishClip(*c);
    o.raw("result", r);
}

// The contact sheet of a clip, decoded from the file: if it is there, the clip plays.
static void cmdClipSheet(const JVal& q, JOut& o) {
    const std::string path = q.str("path");
    if (path.empty() || q.str("out").empty()) throw Fail{"path (the clip) and out (the picture to write)"};
    std::vector<Image> tiles;
    std::vector<double> at;
    std::string why;
    const int n = std::clamp(int(q.num("sheetFrames", 9)), 1, 36);
    const int cols = sheetColumns(q, n);
    const int width = std::clamp(int(q.num("sheetWidth", 1280)), 160, 4096);
    if (!decodeFrames(widen(path), n, std::max(32, (width - (cols + 1) * 4) / cols), tiles, at, why)) throw Fail{why};
    std::vector<std::wstring> labels;
    for (size_t i = 0; i < at.size(); ++i) { wchar_t l[48]; swprintf(l, 48, L"%d  %.2f s", int(i + 1), at[i] / 1000); labels.push_back(l); }
    Image sheet = makeSheet(tiles, labels, sheetColumns(q, int(tiles.size())));
    deliver(o, sheet, q, "out", nullptr);
    o.add("decodedFrames", int(tiles.size())).add("from", "decoded from the clip file");
    std::string a = "[";
    for (size_t i = 0; i < at.size(); ++i) a += (i ? "," : "") + jnum(round1(at[i]));
    o.raw("atMs", a + "]");
}

static void cmdClipStatus(const JVal&, JOut& o) {
    std::lock_guard<std::mutex> l(g_clipsLock);
    std::string a = "[";
    bool first = true;
    for (auto& [id, c] : g_clips) {
        JOut e;
        e.add("clip", id).add("path", c->pathU8).add("running", bool(c->running)).add("elapsedMs", round1(ms100ns(qpcNow100ns() - c->start)))
            .add("written", c->written).add("dropped", c->dropped).add("maxMs", c->maxMs);
        if (!c->running) e.add("stopped", c->stopReason);
        a += (first ? "" : ",") + e.done();
        first = false;
    }
    o.raw("clips", a + "]");
}

// ---- sound alone ----------------------------------------------------------------------------------------------

static void cmdSound(const JVal& q, JOut& o) {
    DWORD pid = DWORD(q.num("pid", 0));
    if (!pid) { Target t = target(q); pid = t.pid; }
    const std::string out = q.str("out");
    if (out.empty()) throw Fail{"out: the .wav file to write"};
    const double secs = std::clamp(q.num("seconds", 5), 0.1, 300.0);
    AudioCap a;
    AudioTimeline tl;
    std::vector<int16_t> pcm;
    std::mutex m;
    tl.out = [&](const int16_t* d, uint32_t n, uint64_t) { pcm.insert(pcm.end(), d, d + size_t(n) * kChannels); };
    std::string why;
    std::atomic<bool> ready{false};
    const AudioCap::Sink sink = [&](const int16_t* d, uint32_t n, int64_t qpc, bool silent) {
        if (!ready) return;
        std::lock_guard<std::mutex> l(m);
        if (d) tl.packet(d, n, qpc, silent);
    };
    std::string noTap;
    if (!(q.flag("soundTap", false) && a.startTap(pid, sink, noTap)) && !a.start(pid, sink, why)) throw Fail{why};
    if (!noTap.empty()) o.add("soundTapWhy", noTap);
    o.add("from", a.tapped ? "game" : "windows");
    tl.start = qpcNow100ns();  // the time it took to get at the sound is not part of the recording
    ready = true;
    const int64_t end = tl.start + int64_t(secs * 10000000);
    sleepUntil(end + 1500000);  // a little longer, so the last packets (they arrive late) are in
    a.stop();
    tl.padTo(end);
    if (pcm.size() > size_t(secs * kRate) * kChannels) pcm.resize(size_t(secs * kRate) * kChannels);
    o.add("ms", round1(pcm.size() / double(kChannels) * 1000 / kRate));
    if (!writeWav(widen(out), pcm, why)) throw Fail{why};
    o.add("path", out).add("seconds", secs).add("startClockMs", round1(ms100ns(tl.start))).add("packets", a.packets);
    o.raw("sound", tl.json());
    if (!a.lost.empty()) o.add("soundLost", a.lost);
    o.raw("outputs", soundOutputs(pid).json());
    o.add("format", "WAV, 16-bit PCM, 48 kHz stereo");
}

// The sound track of a finished clip as a WAV, decoded from the file.
static void cmdTrack(const JVal& q, JOut& o) {
    const std::string path = q.str("path"), out = q.str("out");
    if (path.empty() || out.empty()) throw Fail{"path (the clip) and out (the .wav file to write)"};
    std::vector<int16_t> pcm;
    std::string why;
    if (!decodeSound(widen(path), pcm, why) || !writeWav(widen(out), pcm, why)) throw Fail{why};
    o.add("path", out).add("ms", round1(pcm.size() / double(kChannels) * 1000 / kRate)).add("from", "decoded from the clip file");
}

static void cmdWindows(const JVal& q, JOut& o) {
    Target t = target(q);
    o.raw("window", windowState(t.hwnd).json());
    o.add("class", className(t.hwnd)).add("pid", int64_t(t.pid));
    std::string a = "[";
    bool first = true;
    for (HWND h : overlaysOf(t.pid, t.hwnd)) {
        JOut e;
        RECT r{};
        GetWindowRect(h, &r);
        e.add("hwnd", hwndText(h)).add("class", className(h)).add("x", int(r.left)).add("y", int(r.top)).add("width", int(r.right - r.left)).add("height", int(r.bottom - r.top));
        a += (first ? "" : ",") + e.done();
        first = false;
    }
    o.raw("overlays", a + "]");
    Display d = displayOf(t.hwnd);
    JOut h;
    h.add("hdr", d.hdr).add("sdrWhiteNits", round1(d.sdrWhite)).add("peakNits", round1(d.peak));
    o.raw("display", h.done());
    MEMORYSTATUSEX m{sizeof m};
    if (GlobalMemoryStatusEx(&m)) {  // commit: what programs can still ask for, with the page file. The game ends when that runs out, too
        JOut f;
        f.add("free", uint64_t(m.ullAvailPhys)).add("commit", uint64_t(m.ullAvailPageFile));
        o.raw("memory", f.done());
    }
}

static void cmdProbe(const JVal& q, JOut& o) {
    const std::string path = q.str("path");
    if (path.empty()) throw Fail{"path: the media file"};
    o.raw("file", probeFile(widen(path)).json());
}

// ---- main -----------------------------------------------------------------------------------------------------

static void handle(std::string line) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    JVal q;
    JOut o;
    double id = 0;
    if (!parseJson(line, q) || q.kind != JVal::Obj) {
        o.add("id", 0).add("ok", false).add("error", "a request is one JSON object on one line");
        send(o.done());
        return;
    }
    id = q.num("id", 0);
    const std::string cmd = q.str("cmd");
    o.add("id", id).add("ok", true).add("cmd", cmd);
    try {
        if (cmd == "ping") {
            std::string why;
            const bool ok = captureInit(why);
            o.add("version", kVersion).add("clockMs", round1(ms100ns(qpcNow100ns()))).add("graphicsCapture", ok).add("initSteps", g_initTimes);
            if (!ok) o.add("why", why);
        } else if (cmd == "still") {
            try { cmdStill(q, o); } catch (const Fail&) {
                // The driver took the graphics device away: on a new one the same picture is there a moment later.
                if (!dropLostCaps()) throw;
                o = JOut{};
                o.add("id", id).add("ok", true).add("cmd", cmd).add("newDevice", true);
                cmdStill(q, o);
            }
        } else if (cmd == "dropDevice" && GetEnvironmentVariableW(L"AUTEUR_CAPTURE_TEST", nullptr, 0)) o.add("dropped", dropDevicesForTest());
        else if (cmd == "file") cmdFile(q, o);
        else if (cmd == "burst") cmdBurst(q, o);
        else if (cmd == "sheet") cmdSheet(q, o);
        else if (cmd == "filmStart") cmdFilmStart(q, o);
        else if (cmd == "filmStatus") cmdFilmStatus(q, o);
        else if (cmd == "filmStop") cmdFilmStop(q, o);
        else if (cmd == "filmVideo") cmdFilmVideo(q, o);
        else if (cmd == "filmCompare") cmdFilmCompare(q, o);
        else if (cmd == "filmJumps") cmdFilmJumps(q, o);
        else if (cmd == "filmPops") cmdFilmPops(q, o);
        else if (cmd == "filmTints") cmdFilmTints(q, o);
        else if (cmd == "filmBlend") cmdFilmBlend(q, o);
        else if (cmd == "clipStart") cmdClipStart(q, o);
        else if (cmd == "clipStop") cmdClipStop(q, o);
        else if (cmd == "clipStatus") cmdClipStatus(q, o);
        else if (cmd == "clipSheet") cmdClipSheet(q, o);
        else if (cmd == "sound") cmdSound(q, o);
        else if (cmd == "track") cmdTrack(q, o);
        else if (cmd == "windows") cmdWindows(q, o);
        else if (cmd == "probe") cmdProbe(q, o);
        else throw Fail{"unknown command \"" + cmd + "\" (ping, windows, still, file, burst, sheet, clipStart, clipStop, clipStatus, clipSheet, sound, track, probe, filmStart, filmStatus, filmStop, filmVideo, filmCompare, filmJumps, filmBlend)"};
        o.add("doneClockMs", round1(ms100ns(qpcNow100ns())));
        send(o.done());
    } catch (const Fail& f) {
        JOut e;
        e.add("id", id).add("ok", false).add("cmd", cmd).add("error", f.why);
        send(e.done());
    } catch (winrt::hresult_error const& e) {
        JOut x;
        x.add("id", id).add("ok", false).add("cmd", cmd).add("error", hresultText(e.code()) + " " + narrow(std::wstring(e.message())));
        send(x.done());
    } catch (const std::exception& e) {
        JOut x;
        x.add("id", id).add("ok", false).add("cmd", cmd).add("error", std::string("internal error: ") + e.what());
        send(x.done());
    }
    CoUninitialize();
}

int main(int argc, char** argv) {
    if (argc > 1 && !strcmp(argv[1], "cut")) return cutMain();  // a process of its own that makes one film (cut.cpp)
    // Above normal: a picture asked for while the machine is busy (the game itself) is still taken on time.
    SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS);
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);  // physical pixels everywhere
    winrt::init_apartment(winrt::apartment_type::multi_threaded);
    timeBeginPeriod(1);
    std::thread([] {
        for (;;) {
            Sleep(10000);
            closeIdleCaps(int64_t(120) * 10000000);  // a capture unused for two minutes is let go
        }
    }).detach();
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    std::string buf;
    char chunk[4096];
    for (;;) {
        DWORD n = 0;
        if (!ReadFile(in, chunk, sizeof chunk, &n, nullptr) || n == 0) break;
        buf.append(chunk, n);
        size_t nl;
        while ((nl = buf.find('\n')) != std::string::npos) {
            std::string line = buf.substr(0, nl);
            buf.erase(0, nl + 1);
            if (!line.empty() && line.back() == '\r') line.pop_back();
            if (line.find_first_not_of(" \t") == std::string::npos) continue;
            std::thread(handle, std::move(line)).detach();
        }
    }
    // stdin closed (Node went away): clips are finished so their files play, then everything is let go.
    std::vector<std::shared_ptr<Clip>> left;
    {
        std::lock_guard<std::mutex> l(g_clipsLock);
        for (auto& [id, c] : g_clips) left.push_back(c);
        g_clips.clear();
    }
    for (auto& c : left) { c->stopReason = "the helper was closed"; finishClip(*c); }
    endFilms();
    closeAllCaps();
    timeEndPeriod(1);
    if (encoderStands()) TerminateProcess(GetCurrentProcess(), 0);  // leaving in order would wait for it
    ExitProcess(0);
}
