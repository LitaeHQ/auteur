// Shared pieces of the capture helper: a small JSON reader and writer, the monotonic clock, pictures in memory and
// what is done to them (crop, scale, composite, tone-map, encode). No third-party code: the Windows SDK only.
#pragma once
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <unknwn.h>
#include <windows.h>

#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

// ---- the clock ------------------------------------------------------------------------------------------------
// Every time the helper reports is QueryPerformanceCounter in milliseconds. Windows Graphics Capture stamps frames
// with it, WASAPI stamps sound packets with it, and Node's process.hrtime reads it too, so a time from here can be
// laid beside any other time taken on this machine without a conversion.
int64_t qpcNow100ns();                     // QPC as 100 ns units (the unit of frame and audio timestamps)
inline double ms100ns(int64_t t) { return t / 10000.0; }

// ---- JSON -----------------------------------------------------------------------------------------------------
struct JVal {
    enum Kind { Null, Bool, Num, Str, Arr, Obj } kind = Null;
    bool b = false;
    double n = 0;
    std::string s;
    std::vector<JVal> a;
    std::map<std::string, JVal> o;
    const JVal* get(const char* k) const { auto it = o.find(k); return it == o.end() ? nullptr : &it->second; }
    double num(const char* k, double d) const { auto v = get(k); return v && v->kind == Num ? v->n : d; }
    bool flag(const char* k, bool d) const { auto v = get(k); return v && v->kind == Bool ? v->b : d; }
    std::string str(const char* k, const std::string& d = "") const { auto v = get(k); return v && v->kind == Str ? v->s : d; }
};
bool parseJson(const std::string& text, JVal& out);

// Builds one JSON object as text, field by field.
struct JOut {
    std::string t = "{";
    bool first = true;
    JOut& key(const char* k);
    JOut& add(const char* k, const std::string& v);
    JOut& add(const char* k, const char* v) { return add(k, std::string(v)); }
    JOut& add(const char* k, double v);
    JOut& add(const char* k, int v) { return add(k, double(v)); }
    JOut& add(const char* k, int64_t v) { return add(k, double(v)); }
    JOut& add(const char* k, uint64_t v) { return add(k, double(v)); }
    JOut& add(const char* k, bool v);
    JOut& raw(const char* k, const std::string& json);  // a nested object or array already written
    std::string done() { return t + "}"; }
};
std::string jstr(const std::string& s);  // a quoted JSON string
std::string jnum(double v);

std::wstring widen(const std::string& utf8);
std::string narrow(const std::wstring& w);
std::string hresultText(HRESULT hr);
std::string base64(const uint8_t* p, size_t n);

// ---- pictures -------------------------------------------------------------------------------------------------
// 8-bit BGRA, top-down, tightly packed.
struct Image {
    int w = 0, h = 0;
    std::vector<uint8_t> px;
    uint8_t* row(int y) { return px.data() + size_t(y) * w * 4; }
    const uint8_t* row(int y) const { return px.data() + size_t(y) * w * 4; }
    void alloc(int W, int H) { w = W; h = H; px.assign(size_t(W) * H * 4, 0); }
};
// Linear light, RGBA float (the HDR path: scRGB, where 1.0 is 80 nits).
struct ImageF {
    int w = 0, h = 0;
    std::vector<float> px;
};

// Box-filter scale of a rectangle of a BGRA buffer (src stride in bytes) to dw x dh. alpha keeps the alpha channel
// (a premultiplied layered window); otherwise the result is opaque.
void scaleBGRA(const uint8_t* src, int sstride, int sx, int sy, int sw, int sh, Image& dst, int dw, int dh, bool alpha = false);
// The same for FP16 RGBA (what Windows Graphics Capture hands over on an HDR display), into linear float.
void scaleHalf(const uint8_t* src, int sstride, int sx, int sy, int sw, int sh, ImageF& dst, int dw, int dh);
// scRGB to SDR BGRA: exposure so that the display's SDR white is 1.0, extended Reinhard on luminance up to the
// display's peak, then the sRGB curve.
void toneMap(const ImageF& src, Image& dst, float sdrWhiteNits, float peakNits);
// How bright an HDR frame is, measured before any scaling: a pixel counts by its brightest colour in BT.2020 light, as
// MaxCLL does. No colour an SDR screen can show gets above SDR white that way.
struct Nits { double peak = 0, above = 0; };  // the brightest pixel; the share of pixels above `white`
// HDR10 frames (R10G10B10A2, PQ over BT.2020), averaged in linear light, into scRGB as scaleHalf gives.
void scalePq10(const uint8_t* src, int sstride, int sx, int sy, int sw, int sh, ImageF& dst, int dw, int dh);
Nits measurePq10(const uint8_t* src, int sstride, int sx, int sy, int sw, int sh, float white);
Nits measureHalf(const uint8_t* src, int sstride, int sx, int sy, int sw, int sh, float white);
// Premultiplied BGRA (a layered window) over an opaque picture, at (ox, oy) in the picture's pixels.
void compositeOver(Image& dst, const uint8_t* src, int sstride, int sw, int sh, int ox, int oy);
// Paste a picture into a bigger one.
void blit(Image& dst, const Image& src, int x, int y);
// Size that fits within maxW x maxH keeping the aspect (never larger than the source).
void fitSize(int w, int h, int maxW, int maxH, int& ow, int& oh);

// JPEG or PNG through WIC. quality 1..100 for JPEG.
bool encodeImage(const Image& img, bool png, int quality, std::vector<uint8_t>& out, std::string& why);
// A picture that keeps its HDR values: PNG, 16 bits a colour, PQ over BT.2020, and marked so (cICP). From scRGB.
bool encodeHdrPng(const ImageF& img, std::vector<uint8_t>& out, std::string& why);
bool decodeImage(const std::wstring& path, Image& out, std::string& why);
bool writeFile(const std::wstring& path, const std::vector<uint8_t>& bytes, std::string& why);
// Text drawn with GDI onto a picture (labels on contact sheets).
void drawLabel(Image& img, int x, int y, int px, const std::wstring& text);
