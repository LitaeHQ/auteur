// The text of game.hud in a picture of a covered game.
//
// ViceHook draws that text in a window of its own over the game and hides it while another program covers the game, or
// the game is minimised. Then there is nothing to capture, although the script is showing its text. The addon hands on
// what it drew (addon/src/hudlist.h); here it is drawn into the picture the way ViceHook would have: the same font, sizes
// and places, by the same Direct2D. Only while ViceHook hides its own: never twice.
#include "../addon/src/hudlist.h"
#include "grab.h"
#include "hudtext.h"

#include <d2d1.h>
#include <dwrite.h>
#include <wincodec.h>

#include <algorithm>
#include <cstring>

namespace {

struct List {
    std::vector<HudItem> items;
    int leftOut = 0;
    int64_t at = 0;
    bool inView = false;
};

// The list the addon wrote last, whole: read again when it was being written meanwhile.
bool readList(DWORD pid, List& out) {
    const std::wstring name = L"Local\\AuteurHud-" + std::to_wstring(pid);
    HANDLE map = OpenFileMappingW(FILE_MAP_READ, FALSE, name.c_str());
    if (!map) return false;
    auto* h = static_cast<const HudHeader*>(MapViewOfFile(map, FILE_MAP_READ, 0, 0, sizeof(HudHeader)));
    bool ok = false;
    if (h && h->magic == kHudMagic && h->version == kHudVersion && h->pid == pid) {
        for (int tries = 0; tries < 50 && !ok; ++tries) {
            const uint32_t before = h->seq;
            MemoryBarrier();
            if (before & 1) { Sleep(0); continue; }
            const int n = std::clamp(int(h->count), 0, kHudItems);
            out.items.assign(h->item, h->item + n);
            out.leftOut = h->leftOut;
            out.at = h->at;
            out.inView = h->inView != 0;
            MemoryBarrier();
            ok = h->seq == before;
        }
    }
    if (h) UnmapViewOfFile(h);
    CloseHandle(map);
    for (HudItem& it : out.items) it.text[kHudText - 1] = 0;
    return ok;
}

struct Tools {
    winrt::com_ptr<ID2D1Factory> d2d;
    winrt::com_ptr<IDWriteFactory> dw;
    winrt::com_ptr<IWICImagingFactory> wic;
    std::string why;
    Tools() {
        HRESULT hr = D2D1CreateFactory(D2D1_FACTORY_TYPE_MULTI_THREADED, d2d.put());
        if (SUCCEEDED(hr)) hr = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory), reinterpret_cast<IUnknown**>(dw.put()));
        if (SUCCEEDED(hr)) hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(wic.put()));
        if (FAILED(hr)) why = "Windows gave no text drawing: " + hresultText(hr);
    }
};

D2D1_COLOR_F colourOf(uint32_t c) {
    return D2D1::ColorF(((c >> 24) & 255) / 255.f, ((c >> 16) & 255) / 255.f, ((c >> 8) & 255) / 255.f, (c & 255) / 255.f);
}

}  // namespace

HudText drawHudText(Image& pic, DWORD pid, float left, float top, float width, float height, int clientW, int clientH) {
    HudText out;
    List l;
    // A list the addon has not renewed for a second belongs to a game that stands still or an addon that is gone.
    if (!pid || clientW < 1 || clientH < 1 || !readList(pid, l) || l.items.empty() || l.inView) return out;
    if (qpcNow100ns() - l.at > 10000000) return out;
    static Tools t;
    if (!t.why.empty()) { out.why = t.why; return out; }
    winrt::com_ptr<IWICBitmap> bmp;
    winrt::com_ptr<ID2D1RenderTarget> rt;
    winrt::com_ptr<ID2D1SolidColorBrush> brush;
    HRESULT hr = t.wic->CreateBitmap(UINT(pic.w), UINT(pic.h), GUID_WICPixelFormat32bppPBGRA, WICBitmapCacheOnLoad, bmp.put());
    const auto how = D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_DEFAULT, D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96);
    if (SUCCEEDED(hr)) hr = t.d2d->CreateWicBitmapRenderTarget(bmp.get(), how, rt.put());
    if (SUCCEEDED(hr)) hr = rt->CreateSolidColorBrush(D2D1::ColorF(0), brush.put());
    if (FAILED(hr)) { out.why = "the text could not be drawn: " + hresultText(hr); return out; }
    rt->BeginDraw();
    rt->Clear(D2D1::ColorF(0, 0, 0, 0));
    rt->SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
    // Laid out in the pixels of the game's window, as ViceHook does, and then brought to the picture's size.
    rt->SetTransform(D2D1::Matrix3x2F::Scale(width / clientW, height / clientH) * D2D1::Matrix3x2F::Translation(left, top));
    const float W = float(clientW), H = float(clientH);
    for (const HudItem& it : l.items) {
        brush->SetColor(colourOf(it.rgba));
        if (!it.isText) {
            rt->FillRectangle(D2D1::RectF(it.x * W, it.y * H, (it.x + it.w) * W, (it.y + it.h) * H), brush.get());
            ++out.bars;
            continue;
        }
        const std::wstring s = widen(it.text);
        const float px = std::max(6.f, it.h * H);
        winrt::com_ptr<IDWriteTextFormat> f;
        if (s.empty() || FAILED(t.dw->CreateTextFormat(L"Segoe UI", nullptr, DWRITE_FONT_WEIGHT_SEMI_BOLD, DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL, px, L"en-us", f.put()))) continue;
        f->SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP);
        f->SetTextAlignment(it.align == 1 ? DWRITE_TEXT_ALIGNMENT_CENTER : it.align == 2 ? DWRITE_TEXT_ALIGNMENT_TRAILING : DWRITE_TEXT_ALIGNMENT_LEADING);
        const float x = it.align == 1 || it.align == 2 ? it.x * W - W : it.x * W, y = it.y * H;
        rt->DrawText(s.c_str(), UINT32(s.size()), f.get(), D2D1::RectF(x, y, x + (it.align == 1 ? W * 2 : W), y + px * 2), brush.get());
        ++out.texts;
    }
    hr = rt->EndDraw();
    std::vector<uint8_t> px(size_t(pic.w) * pic.h * 4);
    if (SUCCEEDED(hr)) hr = bmp->CopyPixels(nullptr, UINT(pic.w * 4), UINT(px.size()), px.data());
    if (FAILED(hr)) { out.why = "the text could not be drawn: " + hresultText(hr); out.texts = out.bars = 0; return out; }
    compositeOver(pic, px.data(), pic.w * 4, pic.w, pic.h, 0, 0);
    out.leftOut = l.leftOut;
    out.ageMs = (qpcNow100ns() - l.at) / 10000;
    out.drawn = true;
    return out;
}
