#include "common.h"

#include <wincodec.h>

#include <algorithm>

int64_t qpcNow100ns() {
    static const int64_t freq = [] { LARGE_INTEGER f; QueryPerformanceFrequency(&f); return f.QuadPart; }();
    LARGE_INTEGER c;
    QueryPerformanceCounter(&c);
    // Split to avoid overflow: whole seconds, then the remainder.
    return (c.QuadPart / freq) * 10000000 + (c.QuadPart % freq) * 10000000 / freq;
}

// ---- JSON -----------------------------------------------------------------------------------------------------

namespace {
struct Parser {
    const std::string& t;
    size_t i = 0;
    void ws() { while (i < t.size() && (t[i] == ' ' || t[i] == '\t' || t[i] == '\r' || t[i] == '\n')) ++i; }
    bool lit(const char* s) {
        size_t n = strlen(s);
        if (t.compare(i, n, s) != 0) return false;
        i += n;
        return true;
    }
    bool str(std::string& out) {
        if (i >= t.size() || t[i] != '"') return false;
        ++i;
        while (i < t.size() && t[i] != '"') {
            char c = t[i++];
            if (c != '\\') { out += c; continue; }
            if (i >= t.size()) return false;
            char e = t[i++];
            switch (e) {
                case 'n': out += '\n'; break;
                case 't': out += '\t'; break;
                case 'r': out += '\r'; break;
                case 'b': out += '\b'; break;
                case 'f': out += '\f'; break;
                case 'u': {
                    if (i + 4 > t.size()) return false;
                    unsigned cp = std::stoul(t.substr(i, 4), nullptr, 16);
                    i += 4;
                    if (cp >= 0xD800 && cp < 0xDC00 && i + 6 <= t.size() && t[i] == '\\' && t[i + 1] == 'u') {
                        unsigned lo = std::stoul(t.substr(i + 2, 4), nullptr, 16);
                        i += 6;
                        cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
                    }
                    if (cp < 0x80) out += char(cp);
                    else if (cp < 0x800) { out += char(0xC0 | (cp >> 6)); out += char(0x80 | (cp & 63)); }
                    else if (cp < 0x10000) { out += char(0xE0 | (cp >> 12)); out += char(0x80 | ((cp >> 6) & 63)); out += char(0x80 | (cp & 63)); }
                    else { out += char(0xF0 | (cp >> 18)); out += char(0x80 | ((cp >> 12) & 63)); out += char(0x80 | ((cp >> 6) & 63)); out += char(0x80 | (cp & 63)); }
                    break;
                }
                default: out += e;
            }
        }
        if (i >= t.size()) return false;
        ++i;
        return true;
    }
    bool val(JVal& v) {
        ws();
        if (i >= t.size()) return false;
        char c = t[i];
        if (c == '{') {
            v.kind = JVal::Obj;
            ++i;
            ws();
            if (i < t.size() && t[i] == '}') { ++i; return true; }
            for (;;) {
                ws();
                std::string k;
                if (!str(k)) return false;
                ws();
                if (i >= t.size() || t[i] != ':') return false;
                ++i;
                if (!val(v.o[k])) return false;
                ws();
                if (i < t.size() && t[i] == ',') { ++i; continue; }
                if (i < t.size() && t[i] == '}') { ++i; return true; }
                return false;
            }
        }
        if (c == '[') {
            v.kind = JVal::Arr;
            ++i;
            ws();
            if (i < t.size() && t[i] == ']') { ++i; return true; }
            for (;;) {
                v.a.emplace_back();
                if (!val(v.a.back())) return false;
                ws();
                if (i < t.size() && t[i] == ',') { ++i; continue; }
                if (i < t.size() && t[i] == ']') { ++i; return true; }
                return false;
            }
        }
        if (c == '"') { v.kind = JVal::Str; return str(v.s); }
        if (lit("true")) { v.kind = JVal::Bool; v.b = true; return true; }
        if (lit("false")) { v.kind = JVal::Bool; v.b = false; return true; }
        if (lit("null")) { v.kind = JVal::Null; return true; }
        size_t start = i;
        while (i < t.size() && (isdigit((unsigned char)t[i]) || t[i] == '-' || t[i] == '+' || t[i] == '.' || t[i] == 'e' || t[i] == 'E')) ++i;
        if (start == i) return false;
        v.kind = JVal::Num;
        v.n = strtod(t.substr(start, i - start).c_str(), nullptr);
        return true;
    }
};
}  // namespace

bool parseJson(const std::string& text, JVal& out) {
    Parser p{text};
    try { return p.val(out); } catch (...) { return false; }
}

std::string jstr(const std::string& s) {
    std::string o = "\"";
    for (unsigned char c : s) {
        if (c == '"') o += "\\\"";
        else if (c == '\\') o += "\\\\";
        else if (c == '\n') o += "\\n";
        else if (c == '\r') o += "\\r";
        else if (c == '\t') o += "\\t";
        else if (c < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); o += b; }
        else o += char(c);
    }
    return o + "\"";
}

std::string jnum(double v) {
    if (!std::isfinite(v)) return "null";
    char b[40];
    if (v == std::floor(v) && std::fabs(v) < 1e15) snprintf(b, sizeof b, "%.0f", v);
    else snprintf(b, sizeof b, "%.3f", v);
    return b;
}

JOut& JOut::key(const char* k) {
    if (!first) t += ',';
    first = false;
    t += jstr(k);
    t += ':';
    return *this;
}
JOut& JOut::add(const char* k, const std::string& v) { key(k); t += jstr(v); return *this; }
JOut& JOut::add(const char* k, double v) { key(k); t += jnum(v); return *this; }
JOut& JOut::add(const char* k, bool v) { key(k); t += v ? "true" : "false"; return *this; }
JOut& JOut::raw(const char* k, const std::string& json) { key(k); t += json; return *this; }

std::wstring widen(const std::string& s) {
    if (s.empty()) return {};
    int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0);
    std::wstring w(n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), w.data(), n);
    return w;
}
std::string narrow(const std::wstring& w) {
    if (w.empty()) return {};
    int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), nullptr, 0, nullptr, nullptr);
    std::string s(n, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), s.data(), n, nullptr, nullptr);
    return s;
}

std::string hresultText(HRESULT hr) {
    wchar_t* msg = nullptr;
    FormatMessageW(FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, hr, 0,
                   reinterpret_cast<wchar_t*>(&msg), 0, nullptr);
    char code[16];
    snprintf(code, sizeof code, "0x%08X", unsigned(hr));
    std::string s = code;
    if (msg) {
        std::string m = narrow(msg);
        LocalFree(msg);
        while (!m.empty() && (m.back() == '\n' || m.back() == '\r' || m.back() == ' ' || m.back() == '.')) m.pop_back();
        s += " (" + m + ")";
    }
    return s;
}

std::string base64(const uint8_t* p, size_t n) {
    static const char* A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string o;
    o.reserve((n + 2) / 3 * 4);
    for (size_t i = 0; i < n; i += 3) {
        uint32_t v = uint32_t(p[i]) << 16 | (i + 1 < n ? uint32_t(p[i + 1]) << 8 : 0) | (i + 2 < n ? p[i + 2] : 0);
        o += A[v >> 18];
        o += A[(v >> 12) & 63];
        o += i + 1 < n ? A[(v >> 6) & 63] : '=';
        o += i + 2 < n ? A[v & 63] : '=';
    }
    return o;
}

// ---- pictures -------------------------------------------------------------------------------------------------

void fitSize(int w, int h, int maxW, int maxH, int& ow, int& oh) {
    double s = 1.0;
    if (maxW > 0 && w > maxW) s = std::min(s, double(maxW) / w);
    if (maxH > 0 && h > maxH) s = std::min(s, double(maxH) / h);
    ow = std::max(1, int(std::lround(w * s)));
    oh = std::max(1, int(std::lround(h * s)));
}

namespace {
// For each destination column (or row), the source span it averages: [lo, hi).
void spans(int s0, int sn, int dn, std::vector<int>& lo, std::vector<int>& hi) {
    lo.resize(dn);
    hi.resize(dn);
    for (int d = 0; d < dn; ++d) {
        int a = s0 + int(int64_t(d) * sn / dn), b = s0 + int(int64_t(d + 1) * sn / dn);
        if (b <= a) b = a + 1;
        lo[d] = a;
        hi[d] = b;
    }
}
}  // namespace

void scaleBGRA(const uint8_t* src, int sstride, int sx, int sy, int sw, int sh, Image& dst, int dw, int dh, bool alpha) {
    dst.alloc(dw, dh);
    std::vector<int> xl, xh, yl, yh;
    spans(sx, sw, dw, xl, xh);
    spans(sy, sh, dh, yl, yh);
    std::vector<uint32_t> acc(size_t(dw) * 4);
    for (int y = 0; y < dh; ++y) {
        std::fill(acc.begin(), acc.end(), 0);
        for (int r = yl[y]; r < yh[y]; ++r) {
            const uint8_t* line = src + size_t(r) * sstride;
            for (int x = 0; x < dw; ++x) {
                uint32_t b = 0, g = 0, rr = 0, a = 0;
                for (int c = xl[x]; c < xh[x]; ++c) {
                    const uint8_t* p = line + size_t(c) * 4;
                    b += p[0]; g += p[1]; rr += p[2]; a += p[3];
                }
                acc[x * 4] += b; acc[x * 4 + 1] += g; acc[x * 4 + 2] += rr; acc[x * 4 + 3] += a;
            }
        }
        uint8_t* out = dst.row(y);
        const uint32_t rows = yh[y] - yl[y];
        for (int x = 0; x < dw; ++x) {
            const uint32_t n = rows * (xh[x] - xl[x]);
            out[x * 4] = uint8_t((acc[x * 4] + n / 2) / n);
            out[x * 4 + 1] = uint8_t((acc[x * 4 + 1] + n / 2) / n);
            out[x * 4 + 2] = uint8_t((acc[x * 4 + 2] + n / 2) / n);
            out[x * 4 + 3] = alpha ? uint8_t((acc[x * 4 + 3] + n / 2) / n) : 255;
        }
    }
}

namespace {
float halfToFloat(uint16_t h) {
    uint32_t s = (h & 0x8000u) << 16, e = (h >> 10) & 0x1F, m = h & 0x3FF, f;
    if (e == 0) {
        if (m == 0) f = s;
        else {  // subnormal
            e = 1;
            while (!(m & 0x400)) { m <<= 1; --e; }
            m &= 0x3FF;
            f = s | ((e + 112) << 23) | (m << 13);
        }
    } else if (e == 31) f = s | 0x7F800000u | (m << 13);
    else f = s | ((e + 112) << 23) | (m << 13);
    float r;
    memcpy(&r, &f, 4);
    return r;
}
}  // namespace

void scaleHalf(const uint8_t* src, int sstride, int sx, int sy, int sw, int sh, ImageF& dst, int dw, int dh) {
    dst.w = dw;
    dst.h = dh;
    dst.px.assign(size_t(dw) * dh * 4, 0.f);
    std::vector<int> xl, xh, yl, yh;
    spans(sx, sw, dw, xl, xh);
    spans(sy, sh, dh, yl, yh);
    for (int y = 0; y < dh; ++y) {
        float* out = dst.px.data() + size_t(y) * dw * 4;
        for (int r = yl[y]; r < yh[y]; ++r) {
            const uint16_t* line = reinterpret_cast<const uint16_t*>(src + size_t(r) * sstride);
            for (int x = 0; x < dw; ++x)
                for (int c = xl[x]; c < xh[x]; ++c) {
                    const uint16_t* p = line + size_t(c) * 4;
                    out[x * 4] += halfToFloat(p[0]);
                    out[x * 4 + 1] += halfToFloat(p[1]);
                    out[x * 4 + 2] += halfToFloat(p[2]);
                }
        }
        for (int x = 0; x < dw; ++x) {
            const float n = float((yh[y] - yl[y]) * (xh[x] - xl[x]));
            out[x * 4] /= n; out[x * 4 + 1] /= n; out[x * 4 + 2] /= n; out[x * 4 + 3] = 1.f;
        }
    }
}

void toneMap(const ImageF& src, Image& dst, float sdrWhiteNits, float peakNits) {
    static uint8_t lut[4097];
    static std::once_flag once;
    std::call_once(once, [] {
        for (int i = 0; i <= 4096; ++i) {
            double v = i / 4096.0;
            v = v <= 0.0031308 ? v * 12.92 : 1.055 * std::pow(v, 1 / 2.4) - 0.055;
            lut[i] = uint8_t(std::lround(std::clamp(v, 0.0, 1.0) * 255));
        }
    });
    const float expo = 80.f / std::max(1.f, sdrWhiteNits);
    const float lw = std::max(1.f, peakNits / std::max(1.f, sdrWhiteNits));
    dst.alloc(src.w, src.h);
    for (size_t i = 0, n = size_t(src.w) * src.h; i < n; ++i) {
        float r = std::max(0.f, src.px[i * 4] * expo), g = std::max(0.f, src.px[i * 4 + 1] * expo), b = std::max(0.f, src.px[i * 4 + 2] * expo);
        const float L = 0.2126f * r + 0.7152f * g + 0.0722f * b;
        // Below a knee at 80% of SDR white the picture is left as it is, so an SDR game on an HDR desktop keeps its
        // colours; above it, extended Reinhard folds everything up to the display's peak into the rest of the range.
        const float knee = 0.8f;
        if (L > knee && lw > 1.f) {
            const float u = (L - knee) / (1 - knee), ru = (lw - knee) / (1 - knee);
            const float v = std::min(1.f, u * (1 + u / (ru * ru)) / (1 + u));
            const float k = (knee + (1 - knee) * v) / L;
            r *= k; g *= k; b *= k;
        }
        auto q = [](float v) { return lut[int(std::clamp(v, 0.f, 1.f) * 4096 + 0.5f)]; };
        dst.px[i * 4] = q(b);
        dst.px[i * 4 + 1] = q(g);
        dst.px[i * 4 + 2] = q(r);
        dst.px[i * 4 + 3] = 255;
    }
}

void compositeOver(Image& dst, const uint8_t* src, int sstride, int sw, int sh, int ox, int oy) {
    for (int y = std::max(0, -oy); y < sh && y + oy < dst.h; ++y) {
        const uint8_t* s = src + size_t(y) * sstride;
        uint8_t* d = dst.row(y + oy);
        for (int x = std::max(0, -ox); x < sw && x + ox < dst.w; ++x) {
            const uint8_t* p = s + size_t(x) * 4;
            const uint32_t a = p[3];
            if (!a) continue;
            uint8_t* q = d + size_t(x + ox) * 4;
            const uint32_t ia = 255 - a;
            // Windows keeps a layered window's pixels premultiplied (UpdateLayeredWindow with ULW_ALPHA).
            q[0] = uint8_t(std::min<uint32_t>(255, p[0] + (q[0] * ia + 127) / 255));
            q[1] = uint8_t(std::min<uint32_t>(255, p[1] + (q[1] * ia + 127) / 255));
            q[2] = uint8_t(std::min<uint32_t>(255, p[2] + (q[2] * ia + 127) / 255));
        }
    }
}

void blit(Image& dst, const Image& src, int x0, int y0) {
    for (int y = 0; y < src.h; ++y) {
        if (y + y0 < 0 || y + y0 >= dst.h) continue;
        int x1 = std::max(0, -x0), x2 = std::min(src.w, dst.w - x0);
        if (x2 <= x1) continue;
        memcpy(dst.row(y + y0) + size_t(x0 + x1) * 4, src.row(y) + size_t(x1) * 4, size_t(x2 - x1) * 4);
    }
}

namespace {
IWICImagingFactory* wic() {
    static IWICImagingFactory* f = [] {
        IWICImagingFactory* p = nullptr;
        CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&p));
        return p;
    }();
    return f;
}
template <class T> struct Rel { T* p = nullptr; ~Rel() { if (p) p->Release(); } T** operator&() { return &p; } T* operator->() { return p; } };
}  // namespace

bool encodeImage(const Image& img, bool png, int quality, std::vector<uint8_t>& out, std::string& why) {
    IWICImagingFactory* f = wic();
    if (!f) { why = "WIC is not available"; return false; }
    Rel<IStream> stream;
    Rel<IWICBitmapEncoder> enc;
    Rel<IWICBitmapFrameEncode> frame;
    Rel<IPropertyBag2> bag;
    Rel<IWICBitmap> bmp;
    Rel<IWICFormatConverter> conv;
    HRESULT hr = CreateStreamOnHGlobal(nullptr, TRUE, &stream);
    if (SUCCEEDED(hr)) hr = f->CreateEncoder(png ? GUID_ContainerFormatPng : GUID_ContainerFormatJpeg, nullptr, &enc);
    if (SUCCEEDED(hr)) hr = enc->Initialize(stream.p, WICBitmapEncoderNoCache);
    if (SUCCEEDED(hr)) hr = enc->CreateNewFrame(&frame, &bag);
    if (SUCCEEDED(hr) && !png) {
        PROPBAG2 opt{};
        opt.pstrName = const_cast<wchar_t*>(L"ImageQuality");
        VARIANT v;
        VariantInit(&v);
        v.vt = VT_R4;
        v.fltVal = std::clamp(quality, 1, 100) / 100.f;
        bag->Write(1, &opt, &v);
    }
    if (SUCCEEDED(hr)) hr = frame->Initialize(bag.p);
    if (SUCCEEDED(hr)) hr = frame->SetSize(img.w, img.h);
    WICPixelFormatGUID pf = GUID_WICPixelFormat24bppBGR;
    if (SUCCEEDED(hr)) hr = frame->SetPixelFormat(&pf);
    if (SUCCEEDED(hr)) hr = f->CreateBitmapFromMemory(img.w, img.h, GUID_WICPixelFormat32bppBGRA, img.w * 4, UINT(img.px.size()),
                                                      const_cast<BYTE*>(img.px.data()), &bmp);
    if (SUCCEEDED(hr)) hr = f->CreateFormatConverter(&conv);
    if (SUCCEEDED(hr)) hr = conv->Initialize(bmp.p, pf, WICBitmapDitherTypeNone, nullptr, 0, WICBitmapPaletteTypeCustom);
    if (SUCCEEDED(hr)) hr = frame->WriteSource(conv.p, nullptr);
    if (SUCCEEDED(hr)) hr = frame->Commit();
    if (SUCCEEDED(hr)) hr = enc->Commit();
    if (FAILED(hr)) { why = "encoding failed: " + hresultText(hr); return false; }
    HGLOBAL g = nullptr;
    GetHGlobalFromStream(stream.p, &g);
    STATSTG st{};
    stream->Stat(&st, STATFLAG_NONAME);
    const size_t n = size_t(st.cbSize.QuadPart);
    void* p = GlobalLock(g);
    out.assign(static_cast<uint8_t*>(p), static_cast<uint8_t*>(p) + n);
    GlobalUnlock(g);
    return true;
}

bool writeFile(const std::wstring& path, const std::vector<uint8_t>& bytes, std::string& why) {
    HANDLE h = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) { why = "cannot write " + narrow(path) + ": " + hresultText(HRESULT_FROM_WIN32(GetLastError())); return false; }
    DWORD wrote = 0;
    BOOL ok = WriteFile(h, bytes.data(), DWORD(bytes.size()), &wrote, nullptr);
    CloseHandle(h);
    if (!ok || wrote != bytes.size()) { why = "short write to " + narrow(path); return false; }
    return true;
}

void drawLabel(Image& img, int x, int y, int px, const std::wstring& text) {
    // GDI draws into a DIB that shares nothing with the picture: the label's area is copied out, drawn on, copied back.
    const int w = std::min(img.w - x, int(text.size()) * px + 8), h = std::min(img.h - y, px + 6);
    if (w <= 0 || h <= 0) return;
    BITMAPINFO bi{};
    bi.bmiHeader = {sizeof(BITMAPINFOHEADER), w, -h, 1, 32, BI_RGB};
    void* bits = nullptr;
    HDC dc = CreateCompatibleDC(nullptr);
    HBITMAP dib = CreateDIBSection(dc, &bi, DIB_RGB_COLORS, &bits, nullptr, 0);
    if (!dib) { DeleteDC(dc); return; }
    HGDIOBJ oldBmp = SelectObject(dc, dib);
    // A dark band under the text so it reads on any picture.
    for (int r = 0; r < h; ++r) {
        uint8_t* d = static_cast<uint8_t*>(bits) + size_t(r) * w * 4;
        const uint8_t* s = img.row(y + r) + size_t(x) * 4;
        for (int c = 0; c < w * 4; ++c) d[c] = uint8_t(s[c] / 3);
    }
    HFONT font = CreateFontW(-px, 0, 0, 0, FW_SEMIBOLD, 0, 0, 0, DEFAULT_CHARSET, 0, 0, ANTIALIASED_QUALITY, 0, L"Segoe UI");
    HGDIOBJ oldFont = SelectObject(dc, font);
    SetBkMode(dc, TRANSPARENT);
    SetTextColor(dc, RGB(255, 255, 255));
    SIZE ext{};
    GetTextExtentPoint32W(dc, text.c_str(), int(text.size()), &ext);
    TextOutW(dc, 4, 2, text.c_str(), int(text.size()));
    GdiFlush();
    const int used = std::min(w, int(ext.cx) + 8);
    for (int r = 0; r < h; ++r) {
        const uint8_t* s = static_cast<uint8_t*>(bits) + size_t(r) * w * 4;
        uint8_t* d = img.row(y + r) + size_t(x) * 4;
        for (int c = 0; c < used; ++c) { d[c * 4] = s[c * 4]; d[c * 4 + 1] = s[c * 4 + 1]; d[c * 4 + 2] = s[c * 4 + 2]; d[c * 4 + 3] = 255; }
    }
    SelectObject(dc, oldFont);
    SelectObject(dc, oldBmp);
    DeleteObject(font);
    DeleteObject(dib);
    DeleteDC(dc);
}
