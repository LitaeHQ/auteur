// The cutting table: several clips, stills, sounds and titles become one MP4. The plan is worked out in the language
// (mcp/lang/cut_plan.mjs) and comes here with every length in frames and samples; here the pictures are read, laid over
// each other and written.
//
// It runs as a process of its own (auteur-capture.exe cut): below normal priority for a film of some length, because it works for minutes beside a
// game, and with a limit on its memory that Windows holds. Nothing of the film is kept: one frame goes through at a time.
//
// Pictures stay in NV12 (BT.709, 16 to 235), what the decoder gives and the encoder takes: a clip that needs no scaling
// comes through unchanged. A picture is shown for exactly the output frame whose time is nearest to its own, and sound
// is counted in samples from the same zero, so neither can drift from the other.
#include "cut.h"

#include <d2d1_1.h>
#include <codecapi.h>
#include <strmif.h>
#include <dwrite_1.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <propvarutil.h>
#include <psapi.h>
#include <wincodec.h>
#include <winrt/base.h>

#include <emmintrin.h>

#include <algorithm>
#include <array>
#include <condition_variable>
#include <deque>
#include <functional>
#include <thread>

namespace {

struct CutFail { std::string why; };
[[noreturn]] void failed(const std::string& why) { throw CutFail{why}; }
void must(HRESULT hr, const std::string& what) { if (FAILED(hr)) failed(what + ": " + hresultText(hr)); }
constexpr int64_t kSecond = 10000000;
double r1(double v) { return std::round(v * 10) / 10; }
double r2(double v) { return std::round(v * 100) / 100; }
double toDb(double v) { return v > 0 ? 20 * std::log10(v) : -120; }

// ---- work side by side ----------------------------------------------------------------------------------------

class Pool {
public:
    Pool() {
        const int n = std::clamp(int(std::thread::hardware_concurrency()) / 2, 1, 8);
        for (int i = 1; i < n; ++i) th_.emplace_back([this] { loop(); });
    }
    ~Pool() { { std::lock_guard<std::mutex> l(m_); over_ = true; } go_.notify_all(); for (auto& t : th_) t.join(); }
    int size() const { return int(th_.size()) + 1; }
    // f(from, to) over 0..n in parts that begin at a multiple of `step`.
    void rows(int n, int step, const std::function<void(int, int)>& f) {
        const int parts = std::min(size() * 2, std::max(1, n / std::max(step * 16, 1)));
        if (parts <= 1) { f(0, n); return; }
        std::unique_lock<std::mutex> l(m_);
        f_ = &f; n_ = n; step_ = step; parts_ = parts; next_ = 0; left_ = parts; ++round_;
        go_.notify_all();
        l.unlock();
        work();
        l.lock();
        done_.wait(l, [&] { return left_ == 0; });
        f_ = nullptr;
    }

private:
    std::vector<std::thread> th_;
    std::mutex m_;
    std::condition_variable go_, done_;
    const std::function<void(int, int)>* f_ = nullptr;
    int n_ = 0, step_ = 1, parts_ = 0, next_ = 0, left_ = 0;
    uint64_t round_ = 0;
    bool over_ = false;
    void work() {
        for (;;) {
            int i;
            const std::function<void(int, int)>* f;
            int a, b;
            {
                std::lock_guard<std::mutex> l(m_);
                if (!f_ || next_ >= parts_) return;
                i = next_++;
                f = f_;
                const auto edge = [&](int k) { return k >= parts_ ? n_ : int(int64_t(n_) * k / parts_ / step_) * step_; };
                a = edge(i), b = edge(i + 1);
            }
            if (b > a) (*f)(a, b);
            std::lock_guard<std::mutex> l(m_);
            if (--left_ == 0) done_.notify_all();
        }
    }
    void loop() {
        uint64_t seen = 0;
        for (;;) {
            {
                std::unique_lock<std::mutex> l(m_);
                go_.wait(l, [&] { return over_ || round_ != seen; });
                if (over_) return;
                seen = round_;
            }
            work();
        }
    }
};
Pool& pool() { static Pool p; return p; }

// ---- pictures -------------------------------------------------------------------------------------------------

// Where an NV12 picture lies: planes with a stride. The owner of the memory is held by `keep`.
struct Planes {
    const uint8_t *y = nullptr, *uv = nullptr;
    int stride = 0, w = 0, h = 0;
};
struct Canvas {
    int w = 0, h = 0;
    std::vector<uint8_t> px;
    void size(int W, int H) { if (w != W || h != H) { w = W; h = H; px.resize(size_t(W) * H * 3 / 2); } }
    uint8_t* y(int row) { return px.data() + size_t(row) * w; }
    uint8_t* uv(int row) { return px.data() + size_t(h + row) * w; }
};
struct Yuv { int y = 16, u = 128, v = 128; };
Yuv yuvOf(int r, int g, int b) {  // BT.709, 16 to 235
    return {int(std::lround(16 + 0.18259 * r + 0.61423 * g + 0.06201 * b)), int(std::lround(128 - 0.10064 * r - 0.33857 * g + 0.43922 * b)),
            int(std::lround(128 + 0.43922 * r - 0.39894 * g - 0.04027 * b))};
}
Yuv yuvOf(const JVal* c, Yuv other = {}) {
    if (!c || c->a.size() < 3) return other;
    return yuvOf(int(c->a[0].n), int(c->a[1].n), int(c->a[2].n));
}
void paint(Canvas& c, Yuv k) {
    pool().rows(c.h, 2, [&](int a, int b) {
        for (int y = a; y < b; ++y) memset(c.y(y), k.y, c.w);
        for (int y = a / 2; y < b / 2; ++y) { uint8_t* p = c.uv(y); for (int x = 0; x < c.w; x += 2) p[x] = uint8_t(k.u), p[x + 1] = uint8_t(k.v); }
    });
}

// The weights of one direction of a scaling: which pixels of the source make each of the target. Catmull-Rom, widened
// where the picture gets smaller, so fine lines do not flicker when a still is slowly zoomed.
struct Axis {
    int taps = 0;
    std::vector<int> at;
    std::vector<int16_t> w;  // taps per target pixel, sum 16384
    void make(int n, double first, double step, int len) {  // target pixel i has its middle at first + i * step in the source
        const double wide = std::max(1.0, step);
        const int full = int(std::ceil(4 * wide)) + 1;
        taps = std::min((full + 1) & ~1, std::max(2, (len + 1) & ~1));
        at.resize(n);
        w.assign(size_t(n) * taps, 0);
        std::vector<double> q(taps);
        for (int i = 0; i < n; ++i) {
            const double c = first + i * step;
            const int lo = int(std::floor(c - 2 * wide)) + 1;
            const int from = std::clamp(lo, 0, std::max(0, len - taps));
            std::fill(q.begin(), q.end(), 0.0);
            double sum = 0;
            for (int k = lo; k < lo + full; ++k) {
                const double d = std::fabs(k - c) / wide;
                const double v = d < 1 ? 1.5 * d * d * d - 2.5 * d * d + 1 : d < 2 ? -0.5 * d * d * d + 2.5 * d * d - 4 * d + 2 : 0;
                if (v == 0) continue;
                q[std::clamp(std::clamp(k, 0, len - 1) - from, 0, taps - 1)] += v;
                sum += v;
            }
            at[i] = from;
            int16_t* o = &w[size_t(i) * taps];
            int left = 16384, big = 0;
            for (int k = 0; k < taps; ++k) { o[k] = int16_t(std::lround(q[k] / sum * 16384)); left -= o[k]; if (o[k] > o[big]) big = k; }
            o[big] = int16_t(o[big] + left);
        }
    }
};
// One plane, `ch` values a pixel (1 for brightness, 2 for colour), into dst.
void scalePlane(const uint8_t* src, int stride, int srcW, int srcH, int ch, const Axis& ax, const Axis& ay, uint8_t* dst, int dstStride, int dw, int dh) {
    (void)srcW;
    pool().rows(dh, 1, [&](int a, int b) {
        const int s0 = ay.at[a], s1 = std::min(srcH, ay.at[b - 1] + ay.taps), n = dw * ch;
        std::vector<int16_t> mid(size_t(std::max(1, s1 - s0)) * n);
        for (int y = s0; y < s1; ++y) {
            const uint8_t* s = src + ptrdiff_t(y) * stride;
            int16_t* o = &mid[size_t(y - s0) * n];
            for (int x = 0; x < dw; ++x) {
                const int16_t* w = &ax.w[size_t(x) * ax.taps];
                const uint8_t* p = s + ptrdiff_t(ax.at[x]) * ch;
                const int taps = std::min(ax.taps, srcW - ax.at[x]);
                if (ch == 1) {
                    int v = 128;
                    for (int k = 0; k < taps; ++k) v += p[k] * w[k];
                    o[x] = int16_t(v >> 8);
                } else {
                    int u = 128, v = 128;
                    for (int k = 0; k < taps; ++k) u += p[2 * k] * w[k], v += p[2 * k + 1] * w[k];
                    o[2 * x] = int16_t(u >> 8), o[2 * x + 1] = int16_t(v >> 8);
                }
            }
        }
        std::vector<int16_t> none(n, 0);
        const __m128i half = _mm_set1_epi32(1 << 19);
        for (int y = a; y < b; ++y) {
            const int16_t* w = &ay.w[size_t(y) * ay.taps];
            uint8_t* o = dst + ptrdiff_t(y) * dstStride;
            const auto row = [&](int k) { const int at = ay.at[y] + k; return at < s1 ? &mid[size_t(at - s0) * n] : none.data(); };
            int x = 0;
            for (; x + 8 <= n; x += 8) {
                __m128i lo = half, hi = half;
                for (int k = 0; k < ay.taps; k += 2) {
                    const __m128i p = _mm_loadu_si128(reinterpret_cast<const __m128i*>(row(k) + x)), q = _mm_loadu_si128(reinterpret_cast<const __m128i*>(row(k + 1) + x));
                    const __m128i ww = _mm_set1_epi32(int(uint16_t(w[k])) | int(uint32_t(uint16_t(w[k + 1])) << 16));
                    lo = _mm_add_epi32(lo, _mm_madd_epi16(_mm_unpacklo_epi16(p, q), ww));
                    hi = _mm_add_epi32(hi, _mm_madd_epi16(_mm_unpackhi_epi16(p, q), ww));
                }
                const __m128i v = _mm_packs_epi32(_mm_srai_epi32(lo, 20), _mm_srai_epi32(hi, 20));
                _mm_storel_epi64(reinterpret_cast<__m128i*>(o + x), _mm_packus_epi16(v, v));
            }
            for (; x < n; ++x) {
                int v = 1 << 19;
                for (int k = 0; k < ay.taps; ++k) v += row(k)[x] * w[k];
                o[x] = uint8_t(std::clamp(v >> 20, 0, 255));
            }
        }
    });
}

// How a source's colours become BT.709 with 16 to 235: null when they are that already.
struct Recolour { bool on = false; double m[3][3]{}; double yOff = 16; };
Recolour recolour(bool m601, bool full) {
    Recolour r;
    r.on = m601 || full;
    const double ys = full ? 219.0 / 255 : 1, cs = full ? 224.0 / 255 : 1;
    r.yOff = full ? 0 : 16;
    // From BT.601 to BT.709, on brightness and colour difference with one scale.
    const double t[3][3] = {{1, -0.118188, -0.212685}, {0, 1.018640, 0.114618}, {0, 0.075049, 1.025327}};
    for (int i = 0; i < 3; ++i) for (int j = 0; j < 3; ++j) r.m[i][j] = (m601 ? t[i][j] : double(i == j)) * (j ? cs : ys);
    return r;
}
void applyRecolour(Canvas& c, int x0, int y0, int x1, int y1, const Recolour& r) {
    int k[3][3];
    for (int i = 0; i < 3; ++i) for (int j = 0; j < 3; ++j) k[i][j] = int(std::lround(r.m[i][j] * 65536));
    const int off = int(r.yOff);
    pool().rows((y1 - y0) / 2, 1, [&](int a, int b) {
        for (int j = a; j < b; ++j) {
            uint8_t *p = c.y(y0 + 2 * j), *q = c.y(y0 + 2 * j + 1), *t = c.uv(y0 / 2 + j);
            for (int x = x0; x < x1; x += 2) {
                const int u = t[x] - 128, v = t[x + 1] - 128, add = k[0][1] * u + k[0][2] * v + (16 << 16) + 32768;
                for (uint8_t* s : {p + x, p + x + 1, q + x, q + x + 1}) *s = uint8_t(std::clamp((k[0][0] * (*s - off) + add) >> 16, 0, 255));
                t[x] = uint8_t(std::clamp((k[1][1] * u + k[1][2] * v + (128 << 16) + 32768) >> 16, 0, 255));
                t[x + 1] = uint8_t(std::clamp((k[2][1] * u + k[2][2] * v + (128 << 16) + 32768) >> 16, 0, 255));
            }
        }
    });
}

// A change of colour, worked out in the language (cut_grade.mjs): what each of 33 x 33 x 33 colours becomes, in sixty-fourths of a
// level, brightness running fastest, then u, then v. Between them it is a straight line in each direction.
struct Lattice { static constexpr int N = 33; std::vector<int16_t> v; };
void applyLattice(Canvas& c, int x0, int y0, int x1, int y1, const Lattice& g) {
    pool().rows((y1 - y0) / 2, 1, [&](int a, int b) {
        for (int j = a; j < b; ++j) {
            uint8_t *p = c.y(y0 + 2 * j), *q = c.y(y0 + 2 * j + 1), *t = c.uv(y0 / 2 + j);
            for (int x = x0; x < x1; x += 2) {
                const int u = t[x], v = t[x + 1], iu = u >> 3, iv = v >> 3, fu = u & 7, fv = v & 7;
                const int16_t* col[4];
                for (int k = 0; k < 4; ++k) col[k] = &g.v[size_t(((iv + (k >> 1)) * Lattice::N + iu + (k & 1)) * Lattice::N) * 3];
                const int w[4] = {(8 - fu) * (8 - fv), fu * (8 - fv), (8 - fu) * fv, fu * fv};
                const auto at = [&](int y, int part) {  // of 64 * 8 * 64 parts
                    const int i = (y >> 3) * 3 + part, f = y & 7;
                    int s = 0;
                    for (int k = 0; k < 4; ++k) s += w[k] * (col[k][i] * (8 - f) + col[k][i + 3] * f);
                    return (s + 16384) >> 15;
                };
                uint8_t* luma[4] = {p + x, p + x + 1, q + x, q + x + 1};
                const int mean = (*luma[0] + *luma[1] + *luma[2] + *luma[3] + 2) >> 2;
                for (uint8_t* s : luma) *s = uint8_t(std::clamp(at(*s, 0), 16, 235));
                t[x] = uint8_t(std::clamp(at(mean, 1), 16, 240)), t[x + 1] = uint8_t(std::clamp(at(mean, 2), 16, 240));
            }
        }
    });
}

// What part of a picture is seen: scale and the point of it that lies in the middle of the film's frame.
struct Look { bool fill = false; double z0 = 1, z1 = 1, fx0 = 0.5, fy0 = 0.5, fx1 = 0.5, fy1 = 0.5; double crop[4] = {0, 0, 1, 1}; const Lattice* grade = nullptr; Yuv bar; };
// The part of a picture that is kept, on whole pixels of its colour.
Planes cropped(Planes s, const double* c) {
    const auto even = [](double v) { return int(std::lround(v / 2)) * 2; };
    const int x = std::clamp(even(s.w * c[0]), 0, s.w - 2), y = std::clamp(even(s.h * c[1]), 0, s.h - 2);
    const int w = std::clamp(even(s.w * c[2]), 2, s.w - x), h = std::clamp(even(s.h * c[3]), 2, s.h - y);
    return {s.y + ptrdiff_t(y) * s.stride + x, s.uv + ptrdiff_t(y / 2) * s.stride + x, s.stride, w, h};
}
// Lays a picture on the canvas. `shape` is how much wider a pixel of the source is than high.
void place(const Planes& whole, double shape, const Recolour& rc, const Look& k, double u, Canvas& c) {
    const Planes s = cropped(whole, k.crop);
    const double sw = s.w * shape, sh = s.h;
    const double in = std::min(c.w / sw, c.h / sh), over = std::max(c.w / sw, c.h / sh);
    // Bars nobody would take for bars (a window of 1366 x 768 in 16:9) are filled instead.
    const double fit = k.fill || over / in < 1.015 ? over : in;
    const double z = k.z0 * std::pow(k.z1 / k.z0, u), scale = fit * z;
    // The point looked at, held so that no edge comes in that need not.
    const auto middle = [&](double f, double len, double seen) { return seen >= len ? len / 2 : std::clamp(f * len, seen / 2, len - seen / 2); };
    const double cx = middle(k.fx0 + (k.fx1 - k.fx0) * u, sw, c.w / scale), cy = middle(k.fy0 + (k.fy1 - k.fy0) * u, sh, c.h / scale);
    const auto even = [](double v, int most) { return std::clamp(int(std::lround(v / 2)) * 2, 0, most); };
    const int x0 = even(c.w / 2.0 - cx * scale, c.w), x1 = even(c.w / 2.0 + (sw - cx) * scale, c.w);
    const int y0 = even(c.h / 2.0 - cy * scale, c.h), y1 = even(c.h / 2.0 + (sh - cy) * scale, c.h);
    if (x0 > 0 || y0 > 0 || x1 < c.w || y1 < c.h) paint(c, k.bar);
    if (x1 <= x0 || y1 <= y0) return;
    if (std::fabs(scale - 1) < 1e-9 && shape == 1) {
        const int sx = int(std::lround(x0 - c.w / 2.0 + cx)), sy = int(std::lround(y0 - c.h / 2.0 + cy));
        if (!(sx & 1) && !(sy & 1) && sx >= 0 && sy >= 0 && sx + x1 - x0 <= s.w && sy + y1 - y0 <= s.h) {
            for (int y = y0; y < y1; ++y) memcpy(c.y(y) + x0, s.y + ptrdiff_t(sy + y - y0) * s.stride + sx, x1 - x0);
            for (int y = y0 / 2; y < y1 / 2; ++y) memcpy(c.uv(y) + x0, s.uv + ptrdiff_t(sy / 2 + y - y0 / 2) * s.stride + sx, x1 - x0);
            if (rc.on) applyRecolour(c, x0, y0, x1, y1, rc);
            if (k.grade) applyLattice(c, x0, y0, x1, y1, *k.grade);
            return;
        }
    }
    const double stepX = 1 / (scale * shape), stepY = 1 / scale;
    const double firstX = (cx + (x0 + 0.5 - c.w / 2.0) / scale) / shape - 0.5, firstY = cy + (y0 + 0.5 - c.h / 2.0) / scale - 0.5;
    Axis ax, ay;
    ax.make(x1 - x0, firstX, stepX, s.w);
    ay.make(y1 - y0, firstY, stepY, s.h);
    scalePlane(s.y, s.stride, s.w, s.h, 1, ax, ay, c.y(y0) + x0, c.w, x1 - x0, y1 - y0);
    // Colour has half the pixels each way; in H.264 its points lie on the left one of each pair.
    ax.make((x1 - x0) / 2, (firstX + 0) / 2, stepX, s.w / 2);
    ay.make((y1 - y0) / 2, (firstY + 0.5 * stepY - 0.5) / 2, stepY, s.h / 2);
    scalePlane(s.uv, s.stride, s.w / 2, s.h / 2, 2, ax, ay, c.uv(y0 / 2) + x0, c.w, (x1 - x0) / 2, (y1 - y0) / 2);
    if (rc.on) applyRecolour(c, x0, y0, x1, y1, rc);
    if (k.grade) applyLattice(c, x0, y0, x1, y1, *k.grade);
}

// b over a, `t` of 256 parts of it.
void blend(Canvas& a, const Canvas& b, int t) {
    const int rows = a.h * 3 / 2;
    pool().rows(rows, 1, [&](int from, int to) {
        const __m128i zero = _mm_setzero_si128(), wb = _mm_set1_epi16(short(t)), wa = _mm_set1_epi16(short(256 - t)), half = _mm_set1_epi16(128);
        for (int y = from; y < to; ++y) {
            uint8_t* p = a.px.data() + size_t(y) * a.w;
            const uint8_t* q = b.px.data() + size_t(y) * a.w;
            int x = 0;
            for (; x + 16 <= a.w; x += 16) {
                const __m128i i = _mm_loadu_si128(reinterpret_cast<const __m128i*>(p + x)), j = _mm_loadu_si128(reinterpret_cast<const __m128i*>(q + x));
                const __m128i lo = _mm_srli_epi16(_mm_add_epi16(half, _mm_add_epi16(_mm_mullo_epi16(_mm_unpacklo_epi8(i, zero), wa), _mm_mullo_epi16(_mm_unpacklo_epi8(j, zero), wb))), 8);
                const __m128i hi = _mm_srli_epi16(_mm_add_epi16(half, _mm_add_epi16(_mm_mullo_epi16(_mm_unpackhi_epi8(i, zero), wa), _mm_mullo_epi16(_mm_unpackhi_epi8(j, zero), wb))), 8);
                _mm_storeu_si128(reinterpret_cast<__m128i*>(p + x), _mm_packus_epi16(lo, hi));
            }
            for (; x < a.w; ++x) p[x] = uint8_t((p[x] * (256 - t) + q[x] * t + 128) >> 8);
        }
    });
}
// Towards one colour: t 0 leaves the picture, 256 is only the colour.
void fadeTo(Canvas& a, Yuv k, int t) {
    if (t <= 0) return;
    pool().rows(a.h, 2, [&](int from, int to) {
        uint8_t ty[256], tu[256], tv[256];
        for (int i = 0; i < 256; ++i) ty[i] = uint8_t((i * (256 - t) + k.y * t + 128) >> 8), tu[i] = uint8_t((i * (256 - t) + k.u * t + 128) >> 8), tv[i] = uint8_t((i * (256 - t) + k.v * t + 128) >> 8);
        for (int y = from; y < to; ++y) { uint8_t* p = a.y(y); for (int x = 0; x < a.w; ++x) p[x] = ty[p[x]]; }
        for (int y = from / 2; y < to / 2; ++y) { uint8_t* p = a.uv(y); for (int x = 0; x < a.w; x += 2) p[x] = tu[p[x]], p[x + 1] = tv[p[x + 1]]; }
    });
}

std::vector<uint8_t> unbase64(const std::string& s) {
    std::vector<uint8_t> out;
    out.reserve(s.size() * 3 / 4);
    uint32_t v = 0;
    int bits = 0;
    for (char c : s) {
        const int k = c >= 'A' && c <= 'Z' ? c - 'A' : c >= 'a' && c <= 'z' ? c - 'a' + 26 : c >= '0' && c <= '9' ? c - '0' + 52 : c == '+' ? 62 : c == '/' ? 63 : -1;
        if (k < 0) continue;
        v = v << 6 | uint32_t(k), bits += 6;
        if (bits >= 8) bits -= 8, out.push_back(uint8_t(v >> bits));
    }
    return out;
}

// ---- a clip's pictures ----------------------------------------------------------------------------------------

struct Shape { int w = 0, h = 0, codedH = 0, stride = 0; double pixel = 1; bool m601 = false, full = false; int turn = 0; };
struct Frame {
    winrt::com_ptr<IMFSample> sample;
    Shape shape;
    int64_t at = 0;
};
using FramePtr = std::shared_ptr<Frame>;

Shape shapeOf(IMFMediaType* t) {
    Shape s;
    UINT32 w = 0, h = 0, a = 1, b = 1, v = 0;
    MFGetAttributeSize(t, MF_MT_FRAME_SIZE, &w, &h);
    s.w = w, s.h = h, s.codedH = h, s.stride = w;
    if (SUCCEEDED(t->GetUINT32(MF_MT_DEFAULT_STRIDE, &v)) && int(v) > 0) s.stride = int(v);
    MFVideoArea ap{};
    if (SUCCEEDED(t->GetBlob(MF_MT_MINIMUM_DISPLAY_APERTURE, reinterpret_cast<UINT8*>(&ap), sizeof ap, nullptr)) && ap.Area.cx > 0 && ap.Area.cy > 0) s.w = std::min<int>(w, ap.Area.cx), s.h = std::min<int>(h, ap.Area.cy);
    s.w &= ~1, s.h &= ~1;
    if (SUCCEEDED(MFGetAttributeRatio(t, MF_MT_PIXEL_ASPECT_RATIO, &a, &b)) && a && b) s.pixel = double(a) / b;
    // Said nowhere, small pictures are BT.601 and the others BT.709, as players take it.
    s.m601 = SUCCEEDED(t->GetUINT32(MF_MT_YUV_MATRIX, &v)) && v ? v == MFVideoTransferMatrix_BT601 : s.h < 720 && s.w < 1280;
    s.full = SUCCEEDED(t->GetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, &v)) && v == MFNominalRange_0_255;
    return s;
}

winrt::com_ptr<IMFSourceReader> openReader(const std::string& path, bool convert) {
    winrt::com_ptr<IMFAttributes> a;
    MFCreateAttributes(a.put(), 2);
    if (convert) a->SetUINT32(MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, TRUE);
    winrt::com_ptr<IMFSourceReader> r;
    must(MFCreateSourceReaderFromURL(widen(path).c_str(), a.get(), r.put()), path + " does not open as media");
    return r;
}
constexpr DWORD kVideo = DWORD(MF_SOURCE_READER_FIRST_VIDEO_STREAM), kAudio = DWORD(MF_SOURCE_READER_FIRST_AUDIO_STREAM), kAll = DWORD(MF_SOURCE_READER_ALL_STREAMS);
void seek(IMFSourceReader* r, int64_t at) {
    PROPVARIANT p;
    InitPropVariantFromInt64(std::max<int64_t>(0, at), &p);
    r->SetCurrentPosition(GUID_NULL, p);
    PropVariantClear(&p);
}
int turnOf(IMFSourceReader* r) {
    winrt::com_ptr<IMFMediaType> t;
    UINT32 v = 0;
    if (FAILED(r->GetNativeMediaType(kVideo, 0, t.put())) || FAILED(t->GetUINT32(MF_MT_VIDEO_ROTATION, &v))) return 0;
    return int(v) % 360;
}

// A clip's pictures in NV12: what the decoder gives by itself first; anything else is converted.
struct Pictures {
    winrt::com_ptr<IMFSourceReader> r;
    Shape shape;
    std::string path;
    explicit Pictures(const std::string& p) : path(p) {
        HRESULT hr = E_FAIL;
        for (bool convert : {false, true}) {
            r = openReader(path, convert);
            r->SetStreamSelection(kAll, FALSE);
            must(r->SetStreamSelection(kVideo, TRUE), path + " has no picture");
            winrt::com_ptr<IMFMediaType> t;
            MFCreateMediaType(t.put());
            t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
            t->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
            hr = r->SetCurrentMediaType(kVideo, nullptr, t.get());
            if (SUCCEEDED(hr)) break;
        }
        must(hr, path + ": Windows has no decoder for this video");
        turn_ = turnOf(r.get());
        look();
        // The decoder works on many pictures at once and holds them all, 440 MB for a clip at 4K: there it gives each as soon as
        // it is ready, which takes 80 MB and is still quicker than the film plays.
        winrt::com_ptr<ICodecAPI> codec;
        if (shape.w * shape.h > 3000000 && SUCCEEDED(r->GetServiceForStream(kVideo, GUID_NULL, IID_PPV_ARGS(codec.put())))) {
            VARIANT v;
            VariantInit(&v);
            v.vt = VT_UI4, v.ulVal = 1;
            codec->SetValue(&CODECAPI_AVLowLatencyMode, &v);
        }
    }
    // The next picture; none at the end.
    FramePtr next() {
        while (!over_) {
            DWORD flags = 0;
            LONGLONG ts = 0;
            winrt::com_ptr<IMFSample> smp;
            const HRESULT hr = r->ReadSample(kVideo, 0, nullptr, &flags, &ts, smp.put());
            if (FAILED(hr)) failed(path + " stops decoding: " + hresultText(hr));
            if (flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED) look();
            if (flags & MF_SOURCE_READERF_ENDOFSTREAM) over_ = true;
            if (!smp) continue;
            auto f = std::make_shared<Frame>();
            f->sample = smp, f->shape = shape, f->at = ts;
            return f;
        }
        return nullptr;
    }
    void to(int64_t at) { seek(r.get(), at); over_ = false; }

private:
    int turn_ = 0;
    bool over_ = false;
    void look() { winrt::com_ptr<IMFMediaType> t; must(r->GetCurrentMediaType(kVideo, t.put()), path); shape = shapeOf(t.get()); shape.turn = turn_; }
};

// Reads a clip from one moment on, a few frames ahead, on a thread of its own.
class VideoSrc {
public:
    VideoSrc(std::string path, double from, int ahead) : path_(std::move(path)), from_(int64_t(from * kSecond)), ahead_(ahead) { th_ = std::thread([this] { run(); }); }
    ~VideoSrc() {
        { std::lock_guard<std::mutex> l(m_); stop_ = true; }
        room_.notify_all();
        th_.join();
    }
    // The picture nearest to a moment of the clip. Asked for with moments that never go back.
    FramePtr at(int64_t t) {
        if (!cur_) { cur_ = take(); if (!cur_) failed(path_ + ": there is no picture at " + std::to_string(r2(double(t) / kSecond)) + " s"); next_ = take(); }
        // Half way between two pictures the earlier one is kept; half a millisecond is for times rounded in the file.
        while (next_ && t > (cur_->at + next_->at) / 2 + 5000) { cur_ = next_; next_ = take(); }
        return cur_;
    }

private:
    std::string path_, why_;
    int64_t from_;
    int ahead_;
    std::thread th_;
    std::mutex m_;
    std::condition_variable room_, there_;
    std::deque<FramePtr> q_;
    bool stop_ = false, over_ = false;
    FramePtr cur_, next_;

    FramePtr take() {
        std::unique_lock<std::mutex> l(m_);
        there_.wait(l, [&] { return over_ || !q_.empty(); });
        if (q_.empty()) { if (!why_.empty()) failed(why_); return nullptr; }
        FramePtr f = q_.front();
        q_.pop_front();
        room_.notify_all();
        return f;
    }
    void run() {
        CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        try { read(); } catch (const CutFail& f) { std::lock_guard<std::mutex> l(m_); why_ = f.why; } catch (const std::exception& e) { std::lock_guard<std::mutex> l(m_); why_ = path_ + ": " + e.what(); }
        { std::lock_guard<std::mutex> l(m_); over_ = true; }
        there_.notify_all();
        CoUninitialize();
    }
    void read() {
        Pictures p(path_);
        if (from_ > kSecond / 2) p.to(from_ - kSecond / 10);
        FramePtr before;  // the last one ahead of the moment asked for: it may be the nearest, and at the end the only one
        bool begun = false;
        while (FramePtr f = p.next()) {
            if (!begun && f->at < from_) { before = f; continue; }
            if (!begun && before) { push(before); before = nullptr; }
            begun = true;
            if (!push(f)) return;
        }
        if (before) push(before);
    }
    bool push(const FramePtr& f) {
        std::unique_lock<std::mutex> l(m_);
        room_.wait(l, [&] { return stop_ || int(q_.size()) < ahead_; });
        if (stop_) return false;
        q_.push_back(f);
        there_.notify_all();
        return true;
    }
};

// The planes of a decoded frame while it is held; a phone's video that lies on its side is turned into `turned`.
class Held {
public:
    Held(const Frame& f, Canvas& turned) {
        must(f.sample->ConvertToContiguousBuffer(buf_.put()), "a decoded picture");
        b2_ = buf_.try_as<IMF2DBuffer>();
        BYTE* p = nullptr;
        LONG pitch = 0;
        if (b2_ && SUCCEEDED(b2_->Lock2D(&p, &pitch))) two_ = true;
        else { DWORD n = 0; must(buf_->Lock(&p, nullptr, &n), "a decoded picture"); pitch = f.shape.stride; }
        const Shape& s = f.shape;
        planes = {p, p + ptrdiff_t(pitch) * s.codedH, int(pitch), s.w, s.h};
        if (s.turn != 90 && s.turn != 180 && s.turn != 270) return;
        const bool side = s.turn != 180;
        turned.size(side ? s.h : s.w, side ? s.w : s.h);
        const Planes q = planes;
        const auto from = [&](int x, int y, int w, int h, int& sx, int& sy) {  // where a pixel of the upright picture was
            if (s.turn == 90) sx = y, sy = h - 1 - x; else if (s.turn == 270) sx = w - 1 - y, sy = x; else sx = w - 1 - x, sy = h - 1 - y;
        };
        pool().rows(turned.h, 2, [&](int a, int b) {
            int sx, sy;
            for (int y = a; y < b; ++y) for (int x = 0; x < turned.w; ++x) { from(x, y, s.w, s.h, sx, sy); turned.y(y)[x] = q.y[ptrdiff_t(sy) * q.stride + sx]; }
            for (int y = a / 2; y < b / 2; ++y) for (int x = 0; x < turned.w / 2; ++x) { from(x, y, s.w / 2, s.h / 2, sx, sy); memcpy(turned.uv(y) + 2 * x, q.uv + ptrdiff_t(sy) * q.stride + 2 * sx, 2); }
        });
        planes = {turned.y(0), turned.uv(0), turned.w, turned.w, turned.h};
    }
    ~Held() { if (two_) b2_->Unlock2D(); else if (buf_) buf_->Unlock(); }
    Planes planes;

private:
    winrt::com_ptr<IMFMediaBuffer> buf_;
    winrt::com_ptr<IMF2DBuffer> b2_;
    bool two_ = false;
};

// ---- stills and titles ----------------------------------------------------------------------------------------

winrt::com_ptr<IWICImagingFactory> wicFactory() {
    winrt::com_ptr<IWICImagingFactory> f;
    must(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(f.put())), "Windows' picture reader");
    return f;
}
void imageSize(const std::string& path, UINT& w, UINT& h) {
    auto wic = wicFactory();
    winrt::com_ptr<IWICBitmapDecoder> d;
    winrt::com_ptr<IWICBitmapFrameDecode> f;
    must(wic->CreateDecoderFromFilename(widen(path).c_str(), nullptr, GENERIC_READ, WICDecodeMetadataCacheOnDemand, d.put()), path + " does not open as a picture");
    must(d->GetFrame(0, f.put()), path);
    must(f->GetSize(&w, &h), path);
}
// A picture file, no larger than it can be seen in the film, see-through parts on black.
void loadStill(const std::string& path, int W, int H, double zoom, Canvas& out) {
    auto wic = wicFactory();
    winrt::com_ptr<IWICBitmapDecoder> d;
    winrt::com_ptr<IWICBitmapFrameDecode> f;
    must(wic->CreateDecoderFromFilename(widen(path).c_str(), nullptr, GENERIC_READ, WICDecodeMetadataCacheOnDemand, d.put()), path + " does not open as a picture");
    must(d->GetFrame(0, f.put()), path);
    UINT w = 0, h = 0;
    must(f->GetSize(&w, &h), path);
    const double most = std::max(double(W) / w, double(H) / h) * std::clamp(zoom, 1.0, 2.0);
    winrt::com_ptr<IWICBitmapSource> src = f;
    if (most < 1) {
        w = std::max(2u, UINT(std::lround(w * most))), h = std::max(2u, UINT(std::lround(h * most)));
        winrt::com_ptr<IWICBitmapScaler> s;
        must(wic->CreateBitmapScaler(s.put()), path);
        must(s->Initialize(f.get(), w, h, WICBitmapInterpolationModeFant), path);
        src = s;
    }
    winrt::com_ptr<IWICFormatConverter> c;
    must(wic->CreateFormatConverter(c.put()), path);
    must(c->Initialize(src.get(), GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone, nullptr, 0, WICBitmapPaletteTypeCustom), path + ": this kind of picture");
    // An odd last row or column is repeated: NV12 has only even sizes.
    const int ew = int(w + 1) & ~1, eh = int(h + 1) & ~1;
    out.size(ew, eh);
    std::vector<uint8_t> two(size_t(ew) * 4 * 2);
    for (int y = 0; y < eh; y += 2) {
        for (int k = 0; k < 2; ++k) {
            const WICRect r{0, std::min(y + k, int(h) - 1), int(w), 1};
            uint8_t* row = &two[size_t(k) * ew * 4];
            must(c->CopyPixels(&r, w * 4, w * 4, row), path);
            if (ew > int(w)) memcpy(row + size_t(w) * 4, row + size_t(w - 1) * 4, 4);
        }
        uint8_t* uv = out.uv(y / 2);
        for (int x = 0; x < ew; x += 2) {
            int R = 0, G = 0, B = 0;
            for (int k = 0; k < 2; ++k) for (int i = 0; i < 2; ++i) {
                const uint8_t* p = &two[(size_t(k) * ew + x + i) * 4];
                out.y(y + k)[x + i] = uint8_t(std::lround(16 + 0.18259 * p[2] + 0.61423 * p[1] + 0.06201 * p[0]));
                R += p[2], G += p[1], B += p[0];
            }
            uv[x] = uint8_t(std::lround(128 + (-0.10064 * R - 0.33857 * G + 0.43922 * B) / 4));
            uv[x + 1] = uint8_t(std::lround(128 + (0.43922 * R - 0.39894 * G - 0.04027 * B) / 4));
        }
    }
}

struct Title {
    int from = 0, to = 0, in = 0, out = 0;  // frames
    int x = 0, y = 0, w = 0, h = 0;
    bool roll = false;
    std::vector<uint8_t> a;    // how much of it covers, a pixel
    std::vector<int16_t> yuv;  // times what it covers, 0 to 255 (16 and 128 included)
    std::vector<int> box;      // of the letters, in the film's pixels: x, y, w, h
    std::string font;
    int lines = 0;
    std::vector<uint8_t> bgra;  // only where it becomes a file: colour and cover, not multiplied
};
winrt::com_ptr<IDWriteFactory> writeFactory() {
    winrt::com_ptr<IDWriteFactory> f;
    must(DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory), reinterpret_cast<::IUnknown**>(f.put())), "DirectWrite");
    return f;
}
std::vector<std::string> fontNames() {
    winrt::com_ptr<IDWriteFontCollection> c;
    must(writeFactory()->GetSystemFontCollection(c.put()), "the fonts of this computer");
    std::vector<std::string> out;
    for (UINT32 i = 0; i < c->GetFontFamilyCount(); ++i) {
        winrt::com_ptr<IDWriteFontFamily> f;
        winrt::com_ptr<IDWriteLocalizedStrings> n;
        if (FAILED(c->GetFontFamily(i, f.put())) || FAILED(f->GetFamilyNames(n.put()))) continue;
        UINT32 at = 0;
        BOOL has = FALSE;
        n->FindLocaleName(L"en-us", &at, &has);
        if (!has) at = 0;
        wchar_t s[128]{};
        if (SUCCEEDED(n->GetString(at, s, 128))) out.push_back(narrow(s));
    }
    return out;
}
void boxBlur(std::vector<float>& p, int w, int h, int r) {
    if (r < 1) return;
    std::vector<float> t(size_t(std::max(w, h)));
    const auto line = [&](float* s, int n, int step) {
        double sum = 0;
        for (int i = -r; i <= r; ++i) sum += i >= 0 && i < n ? s[i * step] : 0;
        for (int i = 0; i < n; ++i) {
            t[i] = float(sum / (2 * r + 1));
            sum += (i + r + 1 < n ? s[(i + r + 1) * step] : 0) - (i - r >= 0 ? s[(i - r) * step] : 0);
        }
        for (int i = 0; i < n; ++i) s[i * step] = t[i];
    };
    for (int k = 0; k < 2; ++k) {
        for (int y = 0; y < h; ++y) line(&p[size_t(y) * w], w, 1);
        for (int x = 0; x < w; ++x) line(&p[x], h, w);
    }
}
Title makeTitle(const JVal& q, int W, int H, bool file = false) {
    Title t;
    t.from = int(q.num("from", 0)), t.to = int(q.num("to", 0)), t.in = int(q.num("fadeIn", 0)), t.out = int(q.num("fadeOut", 0));
    t.roll = q.flag("roll", false);
    const std::wstring text = widen(q.str("text")), font = widen(q.str("font", "Segoe UI"));
    const double size = q.num("size", H / 14.0);
    auto dw = writeFactory();
    winrt::com_ptr<IDWriteFontCollection> fonts;
    must(dw->GetSystemFontCollection(fonts.put()), "the fonts of this computer");
    UINT32 idx = 0;
    BOOL has = FALSE;
    fonts->FindFamilyName(font.c_str(), &idx, &has);
    if (!has) failed("the font \"" + narrow(font) + "\" is not installed");
    t.font = narrow(font);
    winrt::com_ptr<IDWriteTextFormat> fmt;
    must(dw->CreateTextFormat(font.c_str(), nullptr, DWRITE_FONT_WEIGHT(int(q.num("weight", 600))), q.flag("italic", false) ? DWRITE_FONT_STYLE_ITALIC : DWRITE_FONT_STYLE_NORMAL,
                              DWRITE_FONT_STRETCH_NORMAL, float(size), L"", fmt.put()), "the text of a title");
    const std::string align = q.str("align", "center");
    fmt->SetTextAlignment(align == "left" ? DWRITE_TEXT_ALIGNMENT_LEADING : align == "right" ? DWRITE_TEXT_ALIGNMENT_TRAILING : DWRITE_TEXT_ALIGNMENT_CENTER);
    const float room = float(q.num("width", W * 0.84));
    winrt::com_ptr<IDWriteTextLayout> lay;
    must(dw->CreateTextLayout(text.c_str(), UINT32(text.size()), fmt.get(), room, float(H) * 8, lay.put()), "the text of a title");
    if (const double sp = q.num("spacing", 0); sp != 0) if (auto l1 = lay.try_as<IDWriteTextLayout1>()) l1->SetCharacterSpacing(0, float(sp), 0, DWRITE_TEXT_RANGE{0, UINT32(text.size())});
    DWRITE_TEXT_METRICS m{};
    must(lay->GetMetrics(&m), "the text of a title");
    t.lines = int(m.lineCount);
    const double shadow = q.num("shadow", 1);
    const JVal* back = q.get("back");
    const bool boxed = back && back->a.size() >= 4;
    const int pad = int(std::ceil(size * (boxed ? 0.45 : 0.35)));
    t.w = int(std::ceil(m.widthIncludingTrailingWhitespace)) + 2 * pad;
    t.h = int(std::ceil(m.height)) + 2 * pad;
    if (size_t(t.w) * t.h > size_t(W) * H * 6) failed("a title is too long: \"" + q.str("text").substr(0, 60) + "\"");
    const double left = q.num("x", (W - room) / 2), at = q.num("y", H / 2.0);  // y: of the top, the middle or the foot of the text
    const std::string hold = q.str("hold", "middle");
    t.x = int(std::lround(left + m.left)) - pad;
    t.y = int(std::lround(hold == "top" ? at : hold == "bottom" ? at - m.height : at - m.height / 2)) - pad;
    t.box = {t.x + pad, t.y + pad, t.w - 2 * pad, t.h - 2 * pad};

    auto wic = wicFactory();
    winrt::com_ptr<IWICBitmap> bmp;
    must(wic->CreateBitmap(t.w, t.h, GUID_WICPixelFormat32bppPBGRA, WICBitmapCacheOnLoad, bmp.put()), "a title");
    winrt::com_ptr<ID2D1Factory> d2;
    must(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, __uuidof(ID2D1Factory), nullptr, d2.put_void()), "Direct2D");
    winrt::com_ptr<ID2D1RenderTarget> rt;
    must(d2->CreateWicBitmapRenderTarget(bmp.get(), D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_SOFTWARE, D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96), rt.put()), "a title");
    const JVal* col = q.get("color");
    const auto part = [&](size_t i, double d) { return float((col && col->a.size() > i ? col->a[i].n : d) / 255); };
    winrt::com_ptr<ID2D1SolidColorBrush> brush;
    rt->CreateSolidColorBrush(D2D1::ColorF(part(0, 255), part(1, 255), part(2, 255), 1), brush.put());
    rt->SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
    rt->BeginDraw();
    rt->Clear(D2D1::ColorF(0, 0, 0, 0));
    rt->DrawTextLayout(D2D1::Point2F(pad - m.left, float(pad)), lay.get(), brush.get(), D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT);
    must(rt->EndDraw(), "a title");
    std::vector<uint8_t> px(size_t(t.w) * t.h * 4);
    must(bmp->CopyPixels(nullptr, t.w * 4, UINT(px.size()), px.data()), "a title");
    // Under the letters a soft dark edge, so they are read on a bright sky as well as at night.
    std::vector<float> dark(size_t(t.w) * t.h, 0);
    if (shadow > 0 && !boxed) {
        for (size_t i = 0; i < dark.size(); ++i) dark[i] = px[i * 4 + 3] / 255.0f;
        boxBlur(dark, t.w, t.h, std::max(1, int(size / 16)));
        for (float& v : dark) v = float(std::min(0.8, v * 1.5 * shadow));
    } else if (boxed) for (float& v : dark) v = float(back->a[3].n / 255);
    t.a.resize(dark.size());
    t.yuv.resize(dark.size() * 3);
    if (file) t.bgra.resize(dark.size() * 4);
    const double br = boxed ? back->a[0].n : 0, bg = boxed ? back->a[1].n : 0, bb = boxed ? back->a[2].n : 0;
    for (size_t i = 0; i < dark.size(); ++i) {
        const double ta = px[i * 4 + 3] / 255.0, under = dark[i] * (1 - ta), a = ta + under;
        const double r = px[i * 4 + 2] + br * under, g = px[i * 4 + 1] + bg * under, b = px[i * 4] + bb * under;
        t.a[i] = uint8_t(std::lround(a * 255));
        if (file && a > 0) { const double part[4] = {b / a, g / a, r / a, a * 255}; for (int k = 0; k < 4; ++k) t.bgra[i * 4 + k] = uint8_t(std::clamp(std::lround(part[k]), 0l, 255l)); }
        t.yuv[i * 3] = int16_t(std::lround(16 * a + 0.18259 * r + 0.61423 * g + 0.06201 * b));
        t.yuv[i * 3 + 1] = int16_t(std::lround(128 * a - 0.10064 * r - 0.33857 * g + 0.43922 * b));
        t.yuv[i * 3 + 2] = int16_t(std::lround(128 * a + 0.43922 * r - 0.39894 * g - 0.04027 * b));
    }
    return t;
}
void drawTitle(Canvas& c, const Title& t, int frame) {
    if (frame < t.from || frame >= t.to) return;
    double k = 1;
    if (t.in > 0) k = std::min(k, (frame - t.from + 1.0) / (t.in + 1));
    if (t.out > 0) k = std::min(k, (t.to - frame) / (t.out + 1.0));
    const int op = int(std::lround(k * 256));
    int ty = t.y;
    if (t.roll) ty = int(std::lround(c.h + (double(-t.h) - c.h) * (frame - t.from) / std::max(1, t.to - t.from - 1)));
    const int x0 = std::max(0, t.x), x1 = std::min(c.w, t.x + t.w), y0 = std::max(0, ty), y1 = std::min(c.h, ty + t.h);
    if (x1 <= x0 || y1 <= y0) return;
    const auto at = [&](int x, int y) { return size_t(y - ty) * t.w + (x - t.x); };
    pool().rows((y1 + 1) / 2 - y0 / 2, 1, [&](int a, int b) {
        for (int j = y0 / 2 + a; j < y0 / 2 + b; ++j) {
            for (int y = std::max(y0, 2 * j); y < std::min(y1, 2 * j + 2); ++y) {
                uint8_t* p = c.y(y);
                for (int x = x0; x < x1; ++x) { const size_t i = at(x, y); if (t.a[i]) p[x] = uint8_t(std::clamp((p[x] * (65280 - t.a[i] * op) / 255 + t.yuv[i * 3] * op + 128) >> 8, 0, 255)); }
            }
            uint8_t* q = c.uv(j);
            for (int cx = x0 / 2; cx < (x1 + 1) / 2; ++cx) {
                int sa = 0, su = 0, sv = 0;
                for (int y = 2 * j; y < 2 * j + 2; ++y) for (int x = 2 * cx; x < 2 * cx + 2; ++x) if (x >= x0 && x < x1 && y >= y0 && y < y1) { const size_t i = at(x, y); sa += t.a[i], su += t.yuv[i * 3 + 1], sv += t.yuv[i * 3 + 2]; }
                if (!sa) continue;
                q[2 * cx] = uint8_t(std::clamp((q[2 * cx] * (261120 - sa * op) / 255 + su * op + 512) >> 10, 0, 255));
                q[2 * cx + 1] = uint8_t(std::clamp((q[2 * cx + 1] * (261120 - sa * op) / 255 + sv * op + 512) >> 10, 0, 255));
            }
        }
    });
}

// ---- sound ----------------------------------------------------------------------------------------------------

// The sound of a file from one moment on, 48 kHz stereo.
class SoundSrc {
public:
    SoundSrc(const std::string& path, double from) : path_(path) {
        r_ = openReader(path, false);
        r_->SetStreamSelection(kAll, FALSE);
        must(r_->SetStreamSelection(kAudio, TRUE), path + " has no sound");
        winrt::com_ptr<IMFMediaType> t;
        MFCreateMediaType(t.put());
        t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
        t->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
        t->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16);
        t->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, kRate);
        t->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, kChannels);
        must(r_->SetCurrentMediaType(kAudio, nullptr, t.get()), path + ": its sound does not decode to 48 kHz stereo");
        pos_ = std::max<int64_t>(0, std::llround(from * kRate));
        // An MP3 is asked for a moment and answers with a guess: only files that know their times are not read from the start.
        std::string ext = path.substr(std::min(path.size(), path.rfind('.') == std::string::npos ? path.size() : path.rfind('.')));
        for (char& c : ext) c = char(tolower(c));
        if (from > 3 && (ext == ".mp4" || ext == ".m4a" || ext == ".mov" || ext == ".m4v" || ext == ".wav")) seek(r_.get(), int64_t((from - 1) * kSecond));
    }
    // The next n sample pairs; silence where the file has none. Answers how many came from the file.
    int read(float* out, int n) {
        int got = 0;
        while (n > 0) {
            if (at_ >= buf_.size() && !fill()) { std::fill(out, out + size_t(n) * 2, 0.0f); pos_ += n; return got; }
            const int k = int(std::min<size_t>(n, (buf_.size() - at_) / 2));
            for (int i = 0; i < k * 2; ++i) out[i] = buf_[at_ + i] / 32768.0f;
            at_ += size_t(k) * 2, out += size_t(k) * 2, n -= k, pos_ += k, got += k;
        }
        return got;
    }
    bool over() const { return over_ && at_ >= buf_.size(); }

private:
    std::string path_;
    winrt::com_ptr<IMFSourceReader> r_;
    std::vector<int16_t> buf_;
    size_t at_ = 0;
    int64_t pos_ = 0, next_ = -1;
    bool over_ = false;
    bool fill() {
        buf_.clear(), at_ = 0;
        while (!over_ && buf_.empty()) {
            DWORD flags = 0;
            LONGLONG ts = 0;
            winrt::com_ptr<IMFSample> s;
            const HRESULT hr = r_->ReadSample(kAudio, 0, nullptr, &flags, &ts, s.put());
            if (FAILED(hr)) failed(path_ + ": its sound stops decoding: " + hresultText(hr));
            if (flags & MF_SOURCE_READERF_ENDOFSTREAM) over_ = true;
            if (!s) continue;
            winrt::com_ptr<IMFMediaBuffer> b;
            BYTE* p = nullptr;
            DWORD n = 0;
            if (FAILED(s->ConvertToContiguousBuffer(b.put())) || FAILED(b->Lock(&p, nullptr, &n))) continue;
            const int64_t frames = n / 4;
            int64_t at = (ts * kRate + kSecond / 2) / kSecond;
            // Times are rounded: only a real gap in the track is one.
            if (next_ >= 0 && std::llabs(at - next_) < kRate / 100) at = next_;
            next_ = at + frames;
            const int64_t skip = std::clamp<int64_t>(pos_ - at, 0, frames);
            if (skip < frames) {
                if (at > pos_) buf_.assign(size_t(std::min<int64_t>(at - pos_, kRate * 60)) * 2, 0);
                buf_.insert(buf_.end(), reinterpret_cast<int16_t*>(p) + skip * 2, reinterpret_cast<int16_t*>(p) + frames * 2);
            }
            b->Unlock();
        }
        return !buf_.empty();
    }
};

// Loudness as broadcasters measure it (ITU-R BS.1770): what is heard, with the quiet stretches left out.
class Meter {
public:
    void add(const float* p, int n) {
        for (int i = 0; i < n; ++i) {
            for (int c = 0; c < 2; ++c) {
                double x = p[i * 2 + c];
                peak = std::max(peak, std::fabs(x));
                for (int k = 0; k < 2; ++k) { double* z = z_[c][k]; const double* q = kQ[k]; const double y = q[0] * x + z[0]; z[0] = q[1] * x - q[3] * y + z[1]; z[1] = q[2] * x - q[4] * y; x = y; }
                sum_ += x * x;
            }
            if (++in_ == kRate / 10) { hops_.push_back(sum_ / in_); sum_ = 0, in_ = 0; }
        }
    }
    // -120 when nothing was loud enough to count.
    double lufs() const {
        std::vector<double> b;
        for (size_t i = 3; i < hops_.size(); ++i) b.push_back((hops_[i - 3] + hops_[i - 2] + hops_[i - 1] + hops_[i]) / 4);
        if (b.empty() && !hops_.empty()) { double s = 0; for (double v : hops_) s += v; b.push_back(s / hops_.size()); }
        const auto gated = [&](double least) { double s = 0; int n = 0; for (double v : b) if (v > least) s += v, ++n; return n ? s / n : 0.0; };
        const double all = gated(std::pow(10, (-70 + 0.691) / 10));
        const double v = all > 0 ? gated(std::max(all * 0.1, std::pow(10, (-70 + 0.691) / 10))) : 0;
        return v > 0 ? -0.691 + 10 * std::log10(v) : -120;
    }
    double peak = 0;

private:
    static constexpr double kQ[2][5] = {{1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585}, {1, -2, 1, -1.99004745483398, 0.99007225036621}};
    double z_[2][2][2]{};
    std::vector<double> hops_;
    double sum_ = 0;
    int in_ = 0;
};

struct Track {
    std::string name, file;
    double from = 0, speed = 1, gain = 1, target = 0, measured = 0;
    bool aim = false, clip = false, duck = false, power = false;
    int64_t at = 0, n = 0, in = 0, out = 0;
    std::unique_ptr<SoundSrc> src;
    std::vector<float> win;  // for another speed: the stretch of the file round where it is read
    double pos = 0;
    int64_t winAt = 0;
};
struct Duck { int64_t from, to; double gain; };
constexpr int kDuckIn = kRate * 3 / 10, kDuckOut = kRate * 7 / 10;

class Mixer {
public:
    std::vector<Track> tracks;
    std::vector<Duck> ducks;
    bool clipsOnly = false;
    void rewind() { for (Track& t : tracks) t.src.reset(), t.win.clear(); at_ = 0; }
    int64_t at() const { return at_; }
    void mix(float* out, int n) {
        std::fill(out, out + size_t(n) * 2, 0.0f);
        for (Track& t : tracks) {
            if (clipsOnly && !t.clip) continue;
            const int64_t a = std::max(at_, t.at), b = std::min(at_ + n, t.at + t.n);
            if (b <= a) { if (at_ >= t.at + t.n) t.src.reset(), t.win.clear(); continue; }
            one(t, a, int(b - a), out + (a - at_) * 2);
        }
        at_ += n;
    }
    // Adds k sample pairs of one track, from sample a of the film on, as they are heard in the mix.
    void one(Track& t, int64_t a, int k, float* o) {
        part_.resize(size_t(k) * 2);
        pull(t, a - t.at, part_.data(), k);
        for (int i = 0; i < k; ++i) {
            const int64_t in = a + i - t.at, left = t.n - 1 - in;
            double g = t.gain;
            if (in < t.in) g *= curve((in + 0.5) / t.in, t.power);
            if (left < t.out) g *= curve((left + 0.5) / t.out, t.power);
            if (t.duck) g *= ducked(a + i);
            o[i * 2] += float(part_[size_t(i) * 2] * g), o[i * 2 + 1] += float(part_[size_t(i) * 2 + 1] * g);
        }
    }

private:
    int64_t at_ = 0;
    std::vector<float> part_;
    static double curve(double u, bool power) { return power ? std::sin(u * 1.5707963) : u; }
    double ducked(int64_t s) const {
        double g = 1;
        for (const Duck& d : ducks) {
            if (s < d.from - kDuckIn || s > d.to + kDuckOut) continue;
            double u = s < d.from ? 1 - double(d.from - s) / kDuckIn : s > d.to ? 1 - double(s - d.to) / kDuckOut : 1;
            u = u * u * (3 - 2 * u);
            g = std::min(g, 1 + (d.gain - 1) * u);
        }
        return g;
    }
    static void pull(Track& t, int64_t in, float* out, int n) {
        const bool plain = t.speed == 1;
        if (!t.src) {
            const double from = t.from + double(in) / kRate * t.speed;
            t.src = std::make_unique<SoundSrc>(t.file, from);
            t.win.clear();
            const double exact = from * kRate;
            t.winAt = std::llround(exact), t.pos = exact;
        }
        if (plain) { t.src->read(out, n); return; }
        for (int i = 0; i < n; ++i, t.pos += t.speed) {
            const int64_t p = int64_t(std::floor(t.pos));
            while (t.winAt + int64_t(t.win.size() / 2) < p + 3) {
                const size_t had = t.win.size();
                t.win.resize(had + 2048);
                t.src->read(&t.win[had], 1024);
            }
            if (p - t.winAt > 8192) { const size_t cut = size_t(p - t.winAt - 8) * 2; t.win.erase(t.win.begin(), t.win.begin() + cut); t.winAt += cut / 2; }
            const double f = t.pos - p;
            for (int c = 0; c < 2; ++c) {
                const auto s = [&](int64_t k) { const int64_t q = std::max<int64_t>(0, k - t.winAt); return double(t.win[size_t(q) * 2 + c]); };
                const double a = s(p - 1), b = s(p), d = s(p + 1), e = s(p + 2);
                out[i * 2 + c] = float(b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a))));
            }
        }
    }
};

// Keeps the sum of all sounds below full scale: it sees a peak 5 ms before it comes and is down in time.
class Limiter {
public:
    static constexpr int kAhead = kRate / 200;
    Limiter(Mixer& m, double gain, double ceiling) : m_(m), gain_(gain), top_(ceiling) { line_.resize(kAhead * 2); raw(line_.data(), kAhead); for (int i = 0; i < kAhead; ++i) need(i, &line_[size_t(i) * 2]); }
    double least = 1;
    static constexpr int kStep = 16;
    std::vector<float>* trace = nullptr;  // how far it was down, at every kStep-th sample
    void read(float* out, int n) {
        next_.resize(size_t(n) * 2);
        raw(next_.data(), n);
        for (int i = 0; i < n; ++i) {
            const int64_t t = at_++;
            need(t + kAhead, &next_[size_t(i) * 2]);
            while (!min_.empty() && min_.front().first < t) min_.pop_front();
            const double want = min_.empty() ? 1 : min_.front().second;
            g_ = want < g_ ? std::max(want, g_ - std::max(slope_, (g_ - want) / 60)) : std::min(want, g_ + 1.0 / (kRate * 0.15));
            const size_t k = size_t(t % kAhead) * 2;
            for (int c = 0; c < 2; ++c) { out[i * 2 + c] = float(std::clamp(line_[k + c] * g_, -top_, top_)); line_[k + c] = next_[size_t(i) * 2 + c]; }
            least = std::min(least, g_);
            if (trace && t % kStep == 0) trace->push_back(float(g_));
        }
    }

private:
    Mixer& m_;
    double gain_, top_, g_ = 1, slope_ = 0;
    int64_t at_ = 0;
    std::vector<float> line_, next_;
    std::deque<std::pair<int64_t, double>> min_;
    void raw(float* p, int n) { m_.mix(p, n); for (int i = 0; i < n * 2; ++i) p[i] = float(p[i] * gain_); }
    void need(int64_t at, const float* s) {
        const double pk = std::max(std::fabs(s[0]), std::fabs(s[1])), g = pk > top_ ? top_ / pk : 1;
        while (!min_.empty() && min_.back().second >= g) min_.pop_back();
        min_.push_back({at, g});
    }
};

// ---- writing --------------------------------------------------------------------------------------------------

class Writer {
public:
    std::string encoder;
    bool hardware = false;
    int bitrate = 0;
    int keyEvery = 0;  // frames from one whole picture to the next; 0: two seconds
    void open(const std::string& path, int w, int h, int num, int den, bool sound, double megabits, bool brief) {
        W = w, H = h;
        bitrate = int(std::clamp(megabits > 0 ? megabits * 1e6 : double(w) * h * num / den * 0.2, 1e6, 120e6));
        std::string first;
        // The hardware takes a second or more to begin with, ten on a busy computer: a few seconds of film are written by then.
        for (bool hw : {!brief, brief}) {
            try { start(path, num, den, sound, hw); return; } catch (const CutFail& f) { w_ = nullptr; if (first.empty()) first = f.why; else failed(first + "; with the other encoder: " + f.why); }
            DeleteFileW(widen(path).c_str());
        }
    }
    void video(const Canvas& c, int64_t at, int64_t dur) {
        winrt::com_ptr<IMFMediaBuffer> b;
        const DWORD n = DWORD(c.px.size());
        must(MFCreateMemoryBuffer(n, b.put()), "no memory for a picture");
        BYTE* p = nullptr;
        must(b->Lock(&p, nullptr, nullptr), "a picture");
        memcpy(p, c.px.data(), n);
        b->Unlock();
        b->SetCurrentLength(n);
        write(v_, b.get(), at, dur);
        // A frame waits until the encoder has room, so frames never pile up in memory.
        MF_SINK_WRITER_STATISTICS st{sizeof st};
        // How many an encoder keeps for looking ahead is its own affair (Windows' own: 19): where nothing comes out, it gets one more.
        uint64_t done = 0;
        for (int64_t since = qpcNow100ns(); SUCCEEDED(w_->GetStatistics(v_, &st)) && int64_t(st.qwNumSamplesReceived - st.qwNumSamplesProcessed) > room_; Sleep(1)) {
            if (st.qwNumSamplesProcessed != done) done = st.qwNumSamplesProcessed, since = qpcNow100ns();
            else if (qpcNow100ns() - since > (room_ < 24 ? kSecond / 50 : 60 * kSecond)) { if (room_ >= 40) failed("the encoder takes no more pictures"); ++room_; break; }
        }
    }
    void audio(const int16_t* d, int frames, int64_t at) {
        winrt::com_ptr<IMFMediaBuffer> b;
        const DWORD n = DWORD(frames) * 4;
        must(MFCreateMemoryBuffer(n, b.put()), "no memory for sound");
        BYTE* p = nullptr;
        must(b->Lock(&p, nullptr, nullptr), "sound");
        memcpy(p, d, n);
        b->Unlock();
        b->SetCurrentLength(n);
        write(a_, b.get(), at * kSecond / kRate, (at + frames) * kSecond / kRate - at * kSecond / kRate);
    }
    void finish() { must(w_->Finalize(), "finishing the film"); w_ = nullptr; }

private:
    int room_ = 4;
    winrt::com_ptr<IMFSinkWriter> w_;
    DWORD v_ = 0, a_ = 0;
    int W = 0, H = 0;
    void write(DWORD stream, IMFMediaBuffer* b, int64_t at, int64_t dur) {
        winrt::com_ptr<IMFSample> s;
        MFCreateSample(s.put());
        s->AddBuffer(b);
        s->SetSampleTime(at);
        s->SetSampleDuration(dur);
        must(w_->WriteSample(stream, s.get()), "writing the film");
    }
    static winrt::com_ptr<IMFMediaType> picture(const GUID& sub, int w, int h, int num, int den) {
        winrt::com_ptr<IMFMediaType> t;
        MFCreateMediaType(t.put());
        t->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
        t->SetGUID(MF_MT_SUBTYPE, sub);
        t->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
        MFSetAttributeSize(t.get(), MF_MT_FRAME_SIZE, w, h);
        MFSetAttributeRatio(t.get(), MF_MT_FRAME_RATE, num, den);
        MFSetAttributeRatio(t.get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
        t->SetUINT32(MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709);
        t->SetUINT32(MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709);
        t->SetUINT32(MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_709);
        t->SetUINT32(MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235);
        return t;
    }
    void start(const std::string& path, int num, int den, bool sound, bool hw) {
        winrt::com_ptr<IMFAttributes> a;
        MFCreateAttributes(a.put(), 5);
        a->SetUINT32(MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, hw);
        // Its own throttling sleeps for much longer than the encoder needs: video() waits by the count of frames instead.
        a->SetUINT32(MF_SINK_WRITER_DISABLE_THROTTLING, TRUE);
        a->SetGUID(MF_TRANSCODE_CONTAINERTYPE, MFTranscodeContainerType_MPEG4);
        must(MFCreateSinkWriterFromURL(widen(path).c_str(), nullptr, a.get(), w_.put()), "cannot create " + path);
        auto vo = picture(MFVideoFormat_H264, W, H, num, den), vi = picture(MFVideoFormat_NV12, W, H, num, den);
        vo->SetUINT32(MF_MT_AVG_BITRATE, bitrate);
        vo->SetUINT32(MF_MT_MPEG2_PROFILE, 100);  // High
        vo->SetUINT32(MF_MT_MAX_KEYFRAME_SPACING, UINT32(keyEvery > 0 ? keyEvery : std::max(1, 2 * num / den)));  // a player jumps to within two seconds
        vi->SetUINT32(MF_MT_DEFAULT_STRIDE, W);
        must(w_->AddStream(vo.get(), &v_), "H.264 video");
        // No pictures out of their order: Windows writes their delay into the times of the file, and the picture comes a frame
        // after its sound.
        winrt::com_ptr<IMFAttributes> how;
        MFCreateAttributes(how.put(), 1);
        how->SetUINT32(CODECAPI_AVEncMPVDefaultBPictureCount, 0);
        if (FAILED(w_->SetInputMediaType(v_, vi.get(), how.get()))) must(w_->SetInputMediaType(v_, vi.get(), nullptr), "H.264 video");
        if (sound) {
            winrt::com_ptr<IMFMediaType> ao, ai;
            for (auto* t : {&ao, &ai}) {
                MFCreateMediaType(t->put());
                (*t)->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
                (*t)->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16);
                (*t)->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, kRate);
                (*t)->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, kChannels);
            }
            ao->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_AAC);
            ao->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 24000);  // 192 kbit/s
            ai->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_PCM);
            ai->SetUINT32(MF_MT_AUDIO_BLOCK_ALIGNMENT, 4);
            ai->SetUINT32(MF_MT_AUDIO_AVG_BYTES_PER_SECOND, kRate * 4);
            must(w_->AddStream(ao.get(), &a_), "AAC sound");
            must(w_->SetInputMediaType(a_, ai.get(), nullptr), "AAC sound");
        }
        must(w_->BeginWriting(), "the MP4 writer did not start");
        hardware = false;
        encoder = "Windows' software H.264";
        winrt::com_ptr<IMFTransform> tr;
        for (DWORD i = 0; SUCCEEDED(w_->GetServiceForStream(v_, GUID_NULL, IID_PPV_ARGS(tr.put()))) && i < 1; ++i) {
            winrt::com_ptr<IMFAttributes> ta;
            if (FAILED(tr->GetAttributes(ta.put())) || !ta) break;
            wchar_t s[200]{};
            UINT32 n = 0;
            hardware = SUCCEEDED(ta->GetStringLength(MFT_ENUM_HARDWARE_URL_Attribute, &n));
            if (SUCCEEDED(ta->GetString(MFT_FRIENDLY_NAME_Attribute, s, 200, nullptr))) encoder = narrow(s);
            else if (hardware) encoder = "hardware H.264";
        }
    }
};

// ---- reading back ---------------------------------------------------------------------------------------------

constexpr int kGridW = 32, kGridH = 18;
using Grid = std::array<uint8_t, kGridW * kGridH>;
// The mean brightness of the parts of a picture: enough to tell two pictures apart, whatever the encoder did.
void gridOf(const Planes& p, int gw, int gh, uint8_t* out) {
    for (int j = 0; j < gh; ++j) for (int i = 0; i < gw; ++i) {
        const int x0 = p.w * i / gw, x1 = std::max(x0 + 1, p.w * (i + 1) / gw), y0 = p.h * j / gh, y1 = std::max(y0 + 1, p.h * (j + 1) / gh);
        const int sx = std::max(1, (x1 - x0) / 16), sy = std::max(1, (y1 - y0) / 16);
        uint32_t sum = 0, n = 0;
        for (int y = y0; y < y1; y += sy) for (int x = x0; x < x1; x += sx) sum += p.y[ptrdiff_t(y) * p.stride + x], ++n;
        out[j * gw + i] = uint8_t(sum / n);
    }
}
double apart(const Grid& a, const Grid& b) { double s = 0; for (size_t i = 0; i < a.size(); ++i) s += std::abs(int(a[i]) - b[i]); return s / a.size(); }

// A quarter of a second of the mix round a moment, at 8 kHz, and the same of the written file: how far they are apart in time.
struct Listen {
    static constexpr int kHalf = 1600, kSlip = 480, kDown = 6;  // 0.2 s to each side, searched 60 ms to each side
    int64_t mid = 0;
    std::vector<float> want, got;
    void start(int64_t m) { mid = m / kDown; want.assign(kHalf * 2, 0); got.assign((kHalf + kSlip) * 2, 0); }
    static void put(std::vector<float>& v, int half, int64_t mid, const float* p, int n, int64_t at) {
        const int64_t first = (mid - half) * kDown;
        for (int64_t s = std::max(at, first); s < at + n; ++s) { const int64_t k = (s - first) / kDown; if (k >= int64_t(v.size())) break; v[size_t(k)] += (p[(s - at) * 2] + p[(s - at) * 2 + 1]) / (2 * kDown); }
    }
    // ms the written sound is late; no answer where there is nothing to compare.
    bool late(double& ms, double& like) const {
        double ww = 0;
        for (float v : want) ww += double(v) * v;
        if (ww / want.size() < 1e-7) return false;
        double best = -2;
        int at = 0;
        for (int k = 0; k <= 2 * kSlip; ++k) {
            const int slip = (k + 1) / 2 * (k & 1 ? 1 : -1);  // 0, 1, -1, 2, ...: of two that fit alike the nearer one
            double wg = 0, gg = 0;
            for (int i = 0; i < kHalf * 2; ++i) { const double g = got[size_t(i + kSlip + slip)]; wg += want[i] * g, gg += g * g; }
            const double c = gg > 0 ? wg / std::sqrt(ww * gg) : 0;
            if (c > best + 0.002) best = c, at = slip;
        }
        ms = at * 1000.0 * kDown / kRate, like = best;
        return best > 0.5;
    }
};

struct Media { double durationMs = 0, firstMs = 0, videoMs = 0, audioMs = 0; int w = 0, h = 0, num = 0, den = 1; bool video = false, audio = false; };
Media lookAt(const std::string& path) {
    Media m;
    auto r = openReader(path, false);
    PROPVARIANT v;
    PropVariantInit(&v);
    if (SUCCEEDED(r->GetPresentationAttribute(DWORD(MF_SOURCE_READER_MEDIASOURCE), MF_PD_DURATION, &v))) m.durationMs = v.uhVal.QuadPart / 10000.0;
    PropVariantClear(&v);
    winrt::com_ptr<IMFMediaType> t, a;
    if (SUCCEEDED(r->GetNativeMediaType(kVideo, 0, t.put()))) {
        const Shape s = shapeOf(t.get());
        const int turn = turnOf(r.get());
        UINT32 n = 0, d = 0;
        MFGetAttributeRatio(t.get(), MF_MT_FRAME_RATE, &n, &d);
        m.video = true, m.w = int(std::lround(s.w * s.pixel)) & ~1, m.h = s.h, m.num = n, m.den = d ? d : 1;
        if (turn == 90 || turn == 270) std::swap(m.w, m.h);
    }
    m.audio = SUCCEEDED(r->GetNativeMediaType(kAudio, 0, a.put()));
    // How long the picture and the sound last, each by itself: the end of the last sample of each.
    for (DWORD stream : {kVideo, kAudio}) {
        if (stream == kVideo ? !m.video : !m.audio) continue;
        r->SetStreamSelection(kAll, FALSE);
        r->SetStreamSelection(stream, TRUE);
        double end = 0;
        for (double back : {3000.0, 1e12}) {
            seek(r.get(), int64_t(std::max(0.0, m.durationMs - back) * 10000));
            for (;;) {
                DWORD flags = 0;
                LONGLONG ts = 0, len = 0;
                winrt::com_ptr<IMFSample> s;
                if (FAILED(r->ReadSample(stream, 0, nullptr, &flags, &ts, s.put()))) break;
                if (s) { s->GetSampleDuration(&len); end = std::max(end, (ts + len) / 10000.0); }
                if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break;
            }
            if (end > 0) break;
        }
        (stream == kVideo ? m.videoMs : m.audioMs) = end;
    }
    return m;
}

// ---- the film -------------------------------------------------------------------------------------------------

struct Clip {
    std::string file, still;
    Yuv colour;
    double from = 0, speed = 1;
    int start = 0, n = 0, over = 0;  // frames; over: how many of its first lie over the end of the clip before it
    int in = 0, out = 0;             // fades of its own, to one colour
    Yuv inTo, outTo;
    Look look;
    std::unique_ptr<VideoSrc> src;
    std::unique_ptr<Canvas> picture;
    int64_t shown = -1;  // the time of the source frame that was shown last
    // For the check of its pictures: what each of them looks like beside the two before it (Watch).
    std::string watched;
    std::array<std::vector<uint8_t>, 2> before;
    int64_t was = -1;
};
// What is kept of each picture of a clip, before titles and fades: whether the file had a new one, how far it is from the
// one before and from the one before that (mean, in 256ths of a level), how much of it changed (in 65535ths), and the
// brightness of 16 x 9 fields. The language says what is wrong with it (cut_check.mjs).
constexpr int kLookW = 160, kLookH = 90, kFieldW = 16, kFieldH = 9;
void watch(Clip& c, Canvas& p) {
    std::vector<uint8_t> now(size_t(kLookW) * kLookH);
    for (int y = 0; y < kLookH; ++y) { const uint8_t* row = p.y((2 * y + 1) * p.h / (2 * kLookH)); for (int x = 0; x < kLookW; ++x) now[size_t(y) * kLookW + x] = row[(2 * x + 1) * p.w / (2 * kLookW)]; }
    const auto put = [&](double v) { const int n = int(std::clamp(v, 0.0, 65535.0)); c.watched += char(n & 255), c.watched += char(n >> 8); };
    double mean = 0, two = 0, changed = 0;
    if (!c.before[0].empty()) for (size_t i = 0; i < now.size(); ++i) { const int d = std::abs(int(now[i]) - c.before[0][i]); mean += d, changed += d > 4; }
    if (!c.before[1].empty()) for (size_t i = 0; i < now.size(); ++i) two += std::abs(int(now[i]) - c.before[1][i]);
    c.watched += char(c.shown != c.was);
    put(mean / now.size() * 256), put(two / now.size() * 256), put(changed / now.size() * 65535);
    uint8_t g[kFieldW * kFieldH];
    gridOf({p.y(0), p.uv(0), p.w, p.w, p.h}, kFieldW, kFieldH, g);
    c.watched.append(reinterpret_cast<char*>(g), sizeof g);
    c.was = c.shown;
    c.before[1] = std::move(c.before[0]), c.before[0] = std::move(now);
}
struct Seen { int frame = 0; Grid grid{}; int64_t from = -1; };

void say(const JOut& o) { static std::mutex m; std::lock_guard<std::mutex> l(m); const std::string s = JOut(o).done() + "\n"; fwrite(s.data(), 1, s.size(), stdout); fflush(stdout); }

void readSounds(const JVal& q, Mixer& mixer) {
    if (auto v = q.get("sounds")) for (const JVal& c : v->a) {
        Track t;
        t.name = c.str("name"), t.file = c.str("file"), t.from = c.num("from", 0), t.speed = c.num("speed", 1), t.gain = c.num("volume", 1);
        t.at = int64_t(c.num("at", 0)), t.n = int64_t(c.num("samples", 0)), t.in = int64_t(c.num("fadeIn", 0)), t.out = int64_t(c.num("fadeOut", 0));
        t.duck = c.flag("duck", false), t.power = c.flag("power", false), t.aim = c.get("over") != nullptr, t.target = c.num("over", 0), t.clip = c.str("kind") == "clip";
        if (t.n > 0) mixer.tracks.push_back(std::move(t));
    }
    if (auto v = q.get("ducks")) for (const JVal& c : v->a) mixer.ducks.push_back({std::llround(c.num("from", 0) * kRate), std::llround(c.num("to", 0) * kRate), std::pow(10, c.num("db", -10) / 20)});
}
// How loud: voices and music are laid so many dB above or below what the clips themselves sound like, whatever their
// files are; then the whole is brought to one loudness.
struct Loud { double clips = -120, before = -120, gain = 1, ceiling = 1; };
Loud levelSounds(const JVal& q, Mixer& mixer, int64_t total) {
    Loud l;
    std::vector<float> f32(9600 * 2);
    const auto measure = [&] {
        Meter m;
        for (int64_t left = total; left > 0; left -= 9600) { const int n = int(std::min<int64_t>(9600, left)); mixer.mix(f32.data(), n); m.add(f32.data(), n); }
        mixer.rewind();
        return m.lufs();
    };
    if (std::any_of(mixer.tracks.begin(), mixer.tracks.end(), [](const Track& t) { return t.aim; })) {
        mixer.clipsOnly = true;
        l.clips = measure();
        mixer.clipsOnly = false;
    }
    const double base = l.clips < -45 ? -20 : std::clamp(l.clips, -34.0, -12.0);
    for (Track& t : mixer.tracks) {
        if (!t.aim || t.gain <= 0) continue;
        SoundSrc s(t.file, t.from);
        Meter m;
        for (int64_t left = std::min<int64_t>(std::llround(t.n * t.speed), int64_t(kRate) * 600); left > 0 && !s.over(); left -= 9600) m.add(f32.data(), s.read(f32.data(), int(std::min<int64_t>(9600, left))));
        t.measured = m.lufs();
        if (t.measured > -70) t.gain *= std::pow(10, std::clamp(base + t.target - t.measured, -40.0, 24.0) / 20);
    }
    l.gain = std::pow(10, q.num("gainDb", 0) / 20), l.ceiling = std::pow(10, q.num("ceilingDb", -1) / 20);
    if (auto v = q.get("loudness"); v && !mixer.tracks.empty()) {
        l.before = measure();
        if (l.before > -70) l.gain = std::pow(10, std::clamp(v->num("target", -16) - l.before, -v->num("maxCut", 40), v->num("maxBoost", 12)) / 20);
    }
    return l;
}

std::string unfinished;  // the film that is being written: one that fails leaves no half of a file
void cutFilm(const JVal& q, JOut& o) {
    const int64_t t0 = qpcNow100ns();
    const std::string out = q.str("out");
    const int W = int(q.num("width", 0)), H = int(q.num("height", 0)), num = int(q.num("fpsNum", 30)), den = int(q.num("fpsDen", 1)), frames = int(q.num("frames", 0));
    if (out.empty() || W < 16 || H < 16 || (W & 1) || (H & 1) || W > 4096 || H > 4096 || num < 1 || den < 1 || frames < 1) failed("a film needs out, an even size up to 4096, a frame rate and frames");
    const auto timeOf = [&](int64_t n) { return n * kSecond * den / num; };
    const auto sampleOf = [&](int64_t n) { return n * kRate * den / num; };

    std::vector<Lattice> grades;
    if (auto v = q.get("grades")) for (const JVal& g : v->a) {
        const std::vector<uint8_t> b = unbase64(g.s);
        if (b.size() != size_t(Lattice::N) * Lattice::N * Lattice::N * 6) failed("a change of colour has " + std::to_string(b.size()) + " bytes");
        Lattice l;
        l.v.resize(b.size() / 2);
        memcpy(l.v.data(), b.data(), b.size());
        grades.push_back(std::move(l));
    }
    std::vector<Clip> clips;
    if (auto v = q.get("clips")) for (const JVal& c : v->a) {
        Clip k;
        k.file = c.str("file"), k.still = c.str("still"), k.colour = yuvOf(c.get("color"));
        k.from = c.num("from", 0), k.speed = c.num("speed", 1), k.start = int(c.num("start", 0)), k.n = int(c.num("frames", 0)), k.over = int(c.num("over", 0));
        k.in = int(c.num("fadeIn", 0)), k.out = int(c.num("fadeOut", 0)), k.inTo = yuvOf(c.get("fadeInTo")), k.outTo = yuvOf(c.get("fadeOutTo"));
        k.look.fill = c.str("fit") == "fill", k.look.bar = yuvOf(c.get("bars"));
        if (auto z = c.get("zoom"); z && z->a.size() == 2) k.look.z0 = z->a[0].n, k.look.z1 = z->a[1].n;
        if (auto f = c.get("focus"); f && f->a.size() == 4) k.look.fx0 = f->a[0].n, k.look.fy0 = f->a[1].n, k.look.fx1 = f->a[2].n, k.look.fy1 = f->a[3].n;
        if (auto r = c.get("crop"); r && r->a.size() == 4) for (int i = 0; i < 4; ++i) k.look.crop[i] = r->a[i].n;
        if (auto g = c.get("grade")) { const size_t i = size_t(g->n); if (i >= grades.size()) failed("a clip names a change of colour that is not there"); k.look.grade = &grades[i]; }
        clips.push_back(std::move(k));
    }
    if (clips.empty()) failed("no clips");
    Mixer mixer;
    readSounds(q, mixer);
    std::vector<Title> titles;
    if (auto v = q.get("titles")) for (const JVal& c : v->a) titles.push_back(makeTitle(c, W, H));
    const bool sound = !mixer.tracks.empty();
    const int64_t total = sampleOf(frames);

    std::vector<float> f32;
    const Loud loud = levelSounds(q, mixer, total);
    const double gain = loud.gain, ceiling = loud.ceiling, clipsLufs = loud.clips, before = loud.before;
    const int64_t tSound = qpcNow100ns();

    // What is looked at again in the finished file: both sides of every cut, the first frame and the last.
    std::vector<Seen> seen;
    std::vector<Listen> heard;
    const auto look = [&](int f) { if (f >= 0 && f < frames) { for (const Seen& s : seen) if (s.frame == f) return; Seen s; s.frame = f; seen.push_back(s); } };
    look(0), look(frames - 1);
    for (size_t i = 0; i < clips.size(); ++i) {
        const Clip& c = clips[i];
        if (i) look(c.start - 1), look(c.start + c.over), look(c.start);
        if (sound) { Listen l; l.start(std::max<int64_t>(sampleOf(c.start + c.over / 2), kRate / 2)); heard.push_back(l); }
    }
    std::sort(seen.begin(), seen.end(), [](const Seen& a, const Seen& b) { return a.frame < b.frame; });

    Writer w;
    w.keyEvery = int(q.num("keyEvery", 0));
    w.open(out, W, H, num, den, sound, q.num("megabits", 0), int64_t(W) * H * frames < 250000000);
    unfinished = out;
    const int64_t tOpen = qpcNow100ns();
    std::unique_ptr<Limiter> lim;
    if (sound) lim = std::make_unique<Limiter>(mixer, gain, ceiling);
    const int in = int(q.num("fadeIn", 0)), last = int(q.num("fadeOut", 0));
    const Yuv inTo = yuvOf(q.get("fadeInTo")), outTo = yuvOf(q.get("fadeOutTo"));
    const int ahead = size_t(W) * H > 3000000 ? 2 : 4, early = std::max(1, num / den / (ahead == 2 ? 4 : 1));
    Canvas film, other, turned;
    film.size(W, H);
    std::vector<int16_t> pcm;
    size_t lookAtNext = 0;
    int64_t told = qpcNow100ns(), sent = 0;

    int64_t tDraw = 0, tSend = 0;
    const bool watching = q.flag("watch", false);
    const auto draw = [&](Clip& c, int f, Canvas& to) {
        const int k = f - c.start;
        const double u = c.n > 1 ? double(k) / (c.n - 1) : 0;
        to.size(W, H);
        if (!c.file.empty()) {
            if (!c.src) c.src = std::make_unique<VideoSrc>(c.file, c.from, ahead);
            const int64_t t = int64_t(std::llround(c.from * kSecond + double(timeOf(k)) * c.speed));
            FramePtr p = c.src->at(t);
            c.shown = p->at;
            Held h(*p, turned);
            const bool side = p->shape.turn == 90 || p->shape.turn == 270;
            place(h.planes, side ? 1 / p->shape.pixel : p->shape.pixel, recolour(p->shape.m601, p->shape.full), c.look, u, to);
            if (watching) watch(c, to);
        } else if (!c.still.empty()) {
            if (!c.picture) { c.picture = std::make_unique<Canvas>(); loadStill(c.still, W, H, std::max(c.look.z0, c.look.z1), *c.picture); }
            Canvas& p = *c.picture;
            place({p.y(0), p.uv(0), p.w, p.w, p.h}, 1, {}, c.look, u, to);
        } else paint(to, c.colour);
        // The steps of a dissolve, as in any other editor: none of its frames is only the one or the other.
        if (k < c.in) fadeTo(to, c.inTo, 256 - int(std::lround(256.0 * (k + 1) / (c.in + 1))));
        if (c.n - 1 - k < c.out) fadeTo(to, c.outTo, 256 - int(std::lround(256.0 * (c.n - k) / (c.out + 1))));
    };

    for (int f = 0; f < frames; ++f) {
        Clip *base = nullptr, *top = nullptr;
        for (size_t i = 0; i < clips.size(); ++i) {
            Clip& c = clips[i];
            if (f >= c.start && f < c.start + c.n) { if (!base) base = &c; else top = &c; }
            else if (f >= c.start + c.n) c.src.reset(), c.picture.reset();
            // Opened a little before it is needed, so a cut costs no waiting.
            else if (f >= c.start - early && !c.src && !c.file.empty()) c.src = std::make_unique<VideoSrc>(c.file, c.from, ahead);
        }
        if (!base) failed("nothing is shown at frame " + std::to_string(f));
        const int64_t a0 = qpcNow100ns();
        draw(*base, f, film);
        if (top) {
            draw(*top, f, other);
            const double u = (f - top->start + 1.0) / (top->over + 1);
            blend(film, other, int(std::lround(u * 256)));
        }
        for (const Title& t : titles) drawTitle(film, t, f);
        if (f < in) fadeTo(film, inTo, 256 - int(std::lround(256.0 * f / in)));
        if (frames - 1 - f < last) fadeTo(film, outTo, 256 - int(std::lround(256.0 * (frames - 1 - f) / last)));
        while (lookAtNext < seen.size() && seen[lookAtNext].frame == f) {
            Seen& s = seen[lookAtNext++];
            gridOf({film.y(0), film.uv(0), W, W, H}, kGridW, kGridH, s.grid.data());
            s.from = (top ? top : base)->shown;
        }
        const int64_t at = timeOf(f), a1 = qpcNow100ns();
        w.video(film, at, timeOf(f + 1) - at);
        tDraw += a1 - a0, tSend += qpcNow100ns() - a1;
        if (lim) {
            const int64_t to = sampleOf(f + 1);
            const int n = int(to - sent);
            f32.resize(size_t(n) * 2), pcm.resize(size_t(n) * 2);
            lim->read(f32.data(), n);
            for (int i = 0; i < n * 2; ++i) pcm[i] = int16_t(std::lround(std::clamp(f32[i], -1.0f, 1.0f) * 32767));
            for (Listen& l : heard) Listen::put(l.want, Listen::kHalf, l.mid, f32.data(), n, sent);
            w.audio(pcm.data(), n, sent);
            sent = to;
        }
        if (qpcNow100ns() - told > kSecond / 2) { told = qpcNow100ns(); JOut p; p.add("frame", f + 1).add("of", frames); say(p); }
    }
    if (watching) {
        std::string e = "[";
        for (Clip& c : clips) { e += e.size() > 1 ? "," : ""; e += jstr(base64(reinterpret_cast<const uint8_t*>(c.watched.data()), c.watched.size())); std::string().swap(c.watched); }
        o.raw("watched", e + "]");
    }
    for (Clip& c : clips) c.src.reset(), c.picture.reset();
    w.finish();
    unfinished.clear();
    const int64_t tWritten = qpcNow100ns();

    // The file as a player opens it.
    const Media m = lookAt(out);
    const Probe pr = probeFile(widen(out));
    int right = 0;
    std::string rows = "[";
    auto back = std::make_unique<Pictures>(out);
    for (size_t i = 0; i < seen.size(); ++i) {
        const Seen& s = seen[i];
        JOut e;
        e.add("frame", s.frame);
        if (s.from >= 0) e.add("sourceMs", r1(s.from / 10000.0));
        FramePtr p;
        try {
            const int64_t want = timeOf(s.frame) - timeOf(1) / 2;
            if (!i || s.frame - seen[i - 1].frame > num / den) back->to(want);
            while ((p = back->next()) && p->at < want) {}
        } catch (const CutFail& x) { e.add("why", x.why); }
        if (p) {
            Canvas none;
            Held h(*p, none);
            Grid g;
            gridOf(h.planes, kGridW, kGridH, g.data());
            const double own = apart(g, s.grid);
            // Nearer to the frame that belongs here than to the ones on the other side of the cut.
            double beside = 1e9;
            for (size_t k = i ? i - 1 : 0; k <= std::min(seen.size() - 1, i + 1); ++k) if (k != i) beside = std::min(beside, apart(g, seen[k].grid));
            const bool ok = own < 6 && own <= beside + 0.5 && std::llabs(p->at - timeOf(s.frame)) < timeOf(1) / 2;
            right += ok;
            e.add("right", ok).add("off", r2(own)).add("other", beside < 1e9 ? r2(beside) : -1.0);
        } else e.add("right", false);
        rows += (i ? "," : "") + e.done();
    }
    back.reset();
    std::string ears = "[";
    Meter all;
    if (sound) {
        SoundSrc s(out, 0);
        f32.resize(9600 * 2);
        for (int64_t at = 0; at < total && !s.over(); at += 9600) {
            const int n = int(std::min<int64_t>(9600, total - at));
            s.read(f32.data(), n);
            all.add(f32.data(), n);
            for (Listen& l : heard) Listen::put(l.got, Listen::kHalf + Listen::kSlip, l.mid, f32.data(), n, at);
        }
    }
    for (size_t i = 0; i < heard.size(); ++i) {
        double ms = 0, like = 0;
        JOut e;
        if (heard[i].late(ms, like)) e.add("lateMs", r2(ms)).add("like", r2(like));
        ears += (i ? "," : "") + e.done();
    }
    PROCESS_MEMORY_COUNTERS_EX pm{};
    GetProcessMemoryInfo(GetCurrentProcess(), reinterpret_cast<PROCESS_MEMORY_COUNTERS*>(&pm), sizeof pm);
    const int64_t end = qpcNow100ns();
    FILETIME made, gone, kernel, user;
    GetProcessTimes(GetCurrentProcess(), &made, &gone, &kernel, &user);
    const auto whole = [](FILETIME t) { return int64_t(t.dwHighDateTime) << 32 | t.dwLowDateTime; };
    o.add("path", out).add("width", W).add("height", H).add("frames", frames).add("encoder", w.encoder).add("hardware", w.hardware).add("bitrate", w.bitrate);
    JOut file;
    file.add("ok", pr.ok).add("videoFrames", pr.videoFrames).add("videoMs", r1(m.videoMs)).add("audioMs", r1(m.audioMs)).add("width", m.w).add("height", m.h).add("fps", m.num / double(m.den)).add("hasAudio", m.audio);
    if (!pr.why.empty()) file.add("why", pr.why);
    o.raw("file", file.done()).raw("looked", rows + "]").add("right", right).raw("listened", ears + "]");
    std::string tr = "[";
    for (size_t i = 0; i < mixer.tracks.size(); ++i) { const Track& t = mixer.tracks[i]; JOut e; e.add("name", t.name).add("gainDb", r1(toDb(t.gain))); if (t.aim) e.add("lufs", r1(t.measured)); tr += (i ? "," : "") + e.done(); }
    o.raw("sounds", tr + "]");
    if (sound) o.add("clipsLufs", r1(clipsLufs)).add("mixLufs", r1(before)).add("gainDb", r1(toDb(gain))).add("lufs", r1(all.lufs())).add("peakDb", r1(toDb(all.peak))).add("limitedDb", r1(toDb(lim->least)));
    std::string ti = "[";
    for (size_t i = 0; i < titles.size(); ++i) { const Title& t = titles[i]; JOut e; e.add("lines", t.lines).add("x", t.box[0]).add("y", t.box[1]).add("w", t.box[2]).add("h", t.box[3]); ti += (i ? "," : "") + e.done(); }
    o.raw("titles", ti + "]");
    o.add("soundMs", r1(ms100ns(tSound - t0))).add("openMs", r1(ms100ns(tOpen - tSound))).add("drawMs", r1(ms100ns(tDraw))).add("encodeMs", r1(ms100ns(tSend))).add("writeMs", r1(ms100ns(tWritten - tSound))).add("checkMs", r1(ms100ns(end - tWritten))).add("ms", r1(ms100ns(end - t0)))
        .add("processorMs", r1(ms100ns(whole(kernel) + whole(user)))).add("peakMB", std::round(double(pm.PeakPagefileUsage) / 1048576)).add("peakWorkingMB", std::round(double(pm.PeakWorkingSetSize) / 1048576));
}

// ---- the other requests ---------------------------------------------------------------------------------------

void cmdLook(const JVal& q, JOut& o) {
    std::string a = "[";
    if (auto v = q.get("files")) for (size_t i = 0; i < v->a.size(); ++i) {
        const std::string path = v->a[i].s;
        JOut e;
        e.add("file", path);
        try {
            const std::string ext = path.size() > 4 ? path.substr(path.rfind('.') == std::string::npos ? 0 : path.rfind('.')) : "";
            bool still = false;
            for (const char* x : {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".webp"}) still |= _stricmp(ext.c_str(), x) == 0;
            if (still) {
                UINT w = 0, h = 0;
                imageSize(path, w, h);
                e.add("kind", "still").add("width", int(w)).add("height", int(h));
            } else {
                const Media m = lookAt(path);
                e.add("kind", m.video ? "video" : "sound").add("seconds", (m.video ? m.videoMs : m.audioMs) / 1000).add("hasAudio", m.audio).add("audioSeconds", m.audioMs / 1000);
                if (m.video) e.add("width", m.w).add("height", m.h).add("fpsNum", m.num).add("fpsDen", m.den);
                if (!m.video && !m.audio) failed("it has neither picture nor sound");
            }
            e.add("ok", true);
        } catch (const CutFail& f) { e.add("ok", false).add("why", f.why); }
        a += (i ? "," : "") + e.done();
    }
    o.raw("files", a + "]");
}
// Every frame of a file with its time and a grid of brightness: how the tests read a frame number out of a picture.
void cmdRead(const JVal& q, JOut& o) {
    const int gw = std::clamp(int(q.num("columns", 32)), 1, 256), gh = std::clamp(int(q.num("rows", 18)), 1, 256), most = int(q.num("frames", 100000));
    VideoSrc v(q.str("path"), q.num("from", 0), 3);
    std::string a = "[";
    Canvas turned;
    int64_t last = -1;
    int n = 0;
    std::vector<uint8_t> g(size_t(gw) * gh);
    for (int64_t t = int64_t(q.num("from", 0) * kSecond); n < most; t += 1000) {
        FramePtr p = v.at(t);
        if (p->at == last) { if (t > last + 3 * kSecond) break; continue; }
        last = p->at;
        Held h(*p, turned);
        gridOf(h.planes, gw, gh, g.data());
        a += (n++ ? "," : "");
        a += "{\"ms\":" + jnum(r1(p->at / 10000.0)) + ",\"grid\":\"" + base64(g.data(), g.size()) + "\"}";
    }
    o.raw("frames", a + "]");
}
// How loud a stretch of a file is, a hundredth of a second at a time: the loudest sample in dB below full scale (0 to 120, a byte
// each), and how many of them stand at full scale.
void cmdLevels(const JVal& q, JOut& o) {
    std::string a = "[";
    if (auto v = q.get("parts")) for (const JVal& p : v->a) {
        const double from = std::max(0.0, p.num("from", 0));
        SoundSrc s(p.str("file"), from);
        std::vector<uint8_t> out;
        std::vector<float> f(kRate / 100 * 2);
        int full = 0;
        for (int64_t left = std::llround(p.num("seconds", 0) * 100); left > 0 && !s.over(); --left) {
            const int got = s.read(f.data(), kRate / 100);
            if (!got) break;
            double top = 0;
            int run = 0;
            bool hit = false;
            for (int i = 0; i < got * 2; ++i) top = std::max(top, double(std::fabs(f[i])));
            for (int c = 0; c < 2; ++c, run = 0) for (int i = c; i < got * 2; i += 2) { run = std::fabs(f[i]) > 0.998 ? run + 1 : 0; hit |= run >= 3; }
            full += hit;
            out.push_back(uint8_t(std::lround(std::clamp(-toDb(top), 0.0, 120.0))));
        }
        JOut e;
        e.add("db", base64(out.data(), out.size())).add("full", full);
        a += (a.size() > 1 ? "," : "") + e.done();
    }
    o.raw("parts", a + "]");
}
// Each sound of a film as a file of its own, at the level it has in the film with its fades: laid at their places they add up
// to the sound of the film. 24 bits, so a quiet one loses nothing.
void cmdSounds(const JVal& q, JOut& o) {
    Mixer mixer;
    readSounds(q, mixer);
    // lead and tail: silence that lets a file begin and end on whole frames, where every editor can lay it.
    struct File { std::string path; int64_t lead, tail; };
    std::vector<File> files;
    if (auto v = q.get("sounds")) for (const JVal& c : v->a) if (c.num("samples", 0) > 0) files.push_back({c.str("out"), int64_t(c.num("lead", 0)), int64_t(c.num("tail", 0))});
    const int64_t total = int64_t(q.num("frames", 0)) * kRate * int64_t(q.num("fpsDen", 1)) / std::max<int64_t>(1, int64_t(q.num("fpsNum", 30)));
    const Loud loud = levelSounds(q, mixer, total);
    std::vector<float> down, f(9600 * 2);
    {
        Limiter lim(mixer, loud.gain, loud.ceiling);
        lim.trace = &down;
        for (int64_t left = total; left > 0; left -= 9600) lim.read(f.data(), int(std::min<int64_t>(9600, left)));
        if (lim.least >= 1) down.clear();
        o.add("limitedDb", r1(toDb(lim.least)));
    }
    mixer.rewind();
    std::vector<uint8_t> raw;
    for (size_t i = 0; i < mixer.tracks.size(); ++i) {
        Track& t = mixer.tracks[i];
        if (files[i].path.empty()) continue;
        FILE* w = _wfopen(widen(files[i].path).c_str(), L"wb");
        if (!w) failed(files[i].path + " cannot be written");
        const uint32_t bytes = uint32_t((files[i].lead + t.n + files[i].tail) * 6);
        const auto u32 = [&](uint32_t v) { fwrite(&v, 4, 1, w); };
        const auto u16 = [&](uint16_t v) { fwrite(&v, 2, 1, w); };
        fwrite("RIFF", 1, 4, w), u32(36 + bytes), fwrite("WAVEfmt ", 1, 8, w), u32(16), u16(1), u16(2), u32(kRate), u32(kRate * 6), u16(6), u16(24), fwrite("data", 1, 4, w), u32(bytes);
        const auto quiet = [&](int64_t n) { raw.assign(size_t(n) * 6, 0); fwrite(raw.data(), 1, raw.size(), w); };
        quiet(files[i].lead);
        for (int64_t at = t.at; at < t.at + t.n; at += 9600) {
            const int n = int(std::min<int64_t>(9600, t.at + t.n - at));
            std::fill(f.begin(), f.end(), 0.0f);
            mixer.one(t, at, n, f.data());
            raw.resize(size_t(n) * 6);
            for (int k = 0; k < n; ++k) {
                double g = loud.gain;
                if (!down.empty()) {
                    const size_t d = std::min(down.size() - 1, size_t((at + k) / Limiter::kStep)), e = std::min(down.size() - 1, d + 1);
                    g *= down[d] + (down[e] - down[d]) * double((at + k) % Limiter::kStep) / Limiter::kStep;
                }
                for (int c = 0; c < 2; ++c) {
                    const int32_t v = int32_t(std::lround(std::clamp(f[size_t(k) * 2 + c] * g, -1.0, 1.0) * 8388607));
                    for (int b = 0; b < 3; ++b) raw[size_t(k) * 6 + c * 3 + b] = uint8_t(v >> (8 * b));
                }
            }
            fwrite(raw.data(), 1, raw.size(), w);
        }
        quiet(files[i].tail);
        t.src.reset();
        const bool bad = ferror(w) != 0;
        if (fclose(w) || bad) failed(files[i].path + " cannot be written");
    }
    o.add("gainDb", r1(toDb(loud.gain)));
}
void savePng(IWICImagingFactory* wic, const std::string& path, const std::vector<uint8_t>& bgra, int W, int H) {
    winrt::com_ptr<IWICStream> st;
    winrt::com_ptr<IWICBitmapEncoder> e;
    winrt::com_ptr<IWICBitmapFrameEncode> f;
    must(wic->CreateStream(st.put()), path);
    must(st->InitializeFromFilename(widen(path).c_str(), GENERIC_WRITE), path + " cannot be written");
    must(wic->CreateEncoder(GUID_ContainerFormatPng, nullptr, e.put()), path);
    must(e->Initialize(st.get(), WICBitmapEncoderNoCache), path);
    must(e->CreateNewFrame(f.put(), nullptr), path);
    must(f->Initialize(nullptr), path);
    WICPixelFormatGUID px = GUID_WICPixelFormat32bppBGRA;
    must(f->SetSize(W, H), path);
    must(f->SetPixelFormat(&px), path);
    must(f->WritePixels(H, W * 4, UINT(bgra.size()), const_cast<BYTE*>(bgra.data())), path);
    must(f->Commit(), path);
    must(e->Commit(), path);
}
// Titles as pictures of the size of the film, see-through where there is no letter, so that they lie in their place in any editor.
// One that rolls is a picture a frame: `out` then has the number in it, as %05d.
void cmdTitles(const JVal& q, JOut& o) {
    const int W = int(q.num("width", 0)), H = int(q.num("height", 0));
    if (W < 16 || H < 16 || W > 4096 || H > 4096) failed("titles need the size of the film");
    auto wic = wicFactory();
    int files = 0;
    std::vector<uint8_t> px(size_t(W) * H * 4);
    if (auto v = q.get("titles")) for (const JVal& c : v->a) {
        const Title t = makeTitle(c, W, H, true);
        const std::string out = c.str("out");
        for (int f = t.from; f < (t.roll ? t.to : t.from + 1); ++f) {
            const int ty = t.roll ? int(std::lround(H + (double(-t.h) - H) * (f - t.from) / std::max(1, t.to - t.from - 1))) : t.y;
            std::fill(px.begin(), px.end(), uint8_t(0));
            for (int y = std::max(0, ty); y < std::min(H, ty + t.h); ++y) {
                const int x0 = std::max(0, t.x), x1 = std::min(W, t.x + t.w);
                if (x1 > x0) memcpy(&px[(size_t(y) * W + x0) * 4], &t.bgra[(size_t(y - ty) * t.w + (x0 - t.x)) * 4], size_t(x1 - x0) * 4);
            }
            std::string name = out;
            if (const size_t at = name.find("%05d"); at != std::string::npos) { char n[16]; snprintf(n, sizeof n, "%05d", f - t.from); name.replace(at, 4, n); }
            savePng(wic.get(), name, px, W, H);
            ++files;
        }
    }
    o.add("files", files);
}
void cmdFonts(const JVal&, JOut& o) {
    std::string a = "[";
    for (const std::string& f : fontNames()) a += (a.size() > 1 ? "," : "") + jstr(f);
    o.raw("fonts", a + "]");
}
// The H.264 decoder of Windows can wait for its own threads for good, and then so does whoever asked it for a picture. That
// shows in the processor time: a computer that is busy gives little, a process that is stuck takes none at all.
// And below normal priority is no turn at all where others keep every core at work: 17 seconds of work took ten minutes. Whoever
// gets less than a tenth of a core for three seconds goes on at normal priority.
void watchOver(double seconds) {
    std::thread([seconds] {
        SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
        LARGE_INTEGER hz, a, b;
        QueryPerformanceFrequency(&hz), QueryPerformanceCounter(&a);
        const uint64_t c0 = __rdtsc();
        Sleep(50);
        QueryPerformanceCounter(&b);
        const double second = double(__rdtsc() - c0) * hz.QuadPart / double(b.QuadPart - a.QuadPart);  // cycles in one
        uint64_t last = 0;
        int little = 0;
        for (double still = 0; still < seconds;) {
            Sleep(1000);
            uint64_t all = 0, mine = 0;
            QueryProcessCycleTime(GetCurrentProcess(), &all);
            QueryThreadCycleTime(GetCurrentThread(), &mine);
            const uint64_t now = all - std::min(all, mine);
            const uint64_t did = now - std::min(now, last);
            still = did < second / 1000 ? still + 1 : 0;
            little = did < second / 10 ? little + 1 : 0;
            if (little == 3) SetPriorityClass(GetCurrentProcess(), NORMAL_PRIORITY_CLASS);
            last = now;
        }
        JOut o;
        o.add("ok", false).add("stuck", true).add("error", "Windows' decoder stood still and did not go on");
        say(o);
        TerminateProcess(GetCurrentProcess(), 4);  // ExitProcess would wait for what the stuck threads hold
    }).detach();
}
}  // namespace

int cutMain() {
    // One line in, the plan; lines out: how far it is, and at last the answer.
    std::string line;
    char chunk[65536];
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    for (DWORD n = 0; line.find('\n') == std::string::npos && ReadFile(in, chunk, sizeof chunk, &n, nullptr) && n;) line.append(chunk, n);
    JVal q;
    JOut o;
    if (!parseJson(line, q) || q.kind != JVal::Obj) { o.add("ok", false).add("error", "a request is one JSON object on one line"); say(o); return 1; }
    // What it may take is held by Windows: a film that needs more fails alone.
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION lim{};
    lim.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_PROCESS_MEMORY;
    lim.ProcessMemoryLimit = size_t(std::clamp(q.num("maxMB", 1024), 64.0, 8192.0)) << 20;
    HANDLE job = CreateJobObjectW(nullptr, nullptr);
    SetInformationJobObject(job, JobObjectExtendedLimitInformation, &lim, sizeof lim);
    AssignProcessToJobObject(job, GetCurrentProcess());
    // When whoever asked is gone, nobody waits for the film: the pipe ends and so does this.
    std::thread([in] { char c; DWORD n = 0; while (ReadFile(in, &c, 1, &n, nullptr) && n) {} ExitProcess(3); }).detach();
    // A film leaves the processor to the game that runs beside it. What takes a second or two does not: on a busy computer it would
    // wait ten times as long as it works.
    const double pictures = q.num("frames", 0) * q.num("width", 0) * q.num("height", 0);
    if (q.str("cmd") == "cut" && pictures > 300.0 * 1280 * 720) SetPriorityClass(GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS);
    watchOver(q.num("stuckS", 30));
    winrt::init_apartment(winrt::apartment_type::multi_threaded);
    std::string why;
    const std::string cmd = q.str("cmd");
    int code = 1;
    try {
        if (!mfInit(why)) failed(why);
        o.add("ok", true);
        if (cmd == "cut") cutFilm(q, o);
        else if (cmd == "look") cmdLook(q, o);
        else if (cmd == "read") cmdRead(q, o);
        else if (cmd == "fonts") cmdFonts(q, o);
        else if (cmd == "levels") cmdLevels(q, o);
        else if (cmd == "sounds") cmdSounds(q, o);
        else if (cmd == "titles") cmdTitles(q, o);
        else if (cmd == "stuck") Sleep(INFINITE);  // for the test of watchOver
        else failed("unknown request \"" + cmd + "\" (cut, look, read, fonts, levels, sounds, titles)");
        code = 0;
    } catch (const CutFail& f) { o = JOut{}; o.add("ok", false).add("error", f.why); }
    catch (const std::bad_alloc&) { o = JOut{}; o.add("ok", false).add("error", "it needs more memory than it may take (" + std::to_string(int(q.num("maxMB", 1024))) + " MB): a smaller size helps"); }
    catch (winrt::hresult_error const& e) { o = JOut{}; o.add("ok", false).add("error", hresultText(e.code())); }
    catch (const std::exception& e) { o = JOut{}; o.add("ok", false).add("error", e.what()); }
    if (!unfinished.empty()) DeleteFileW(widen(unfinished).c_str());
    say(o);
    // Decoders and drivers have threads of their own that take their time to end: what was written is written.
    ExitProcess(code);
}
