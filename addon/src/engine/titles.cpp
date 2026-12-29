// Auteur - Words of the user's own on the screen, in a font and with a fade: title.show, title.state, title.clear.
//
// ViceHook draws them over the game (drawTextFont, createFont), for one frame at a time, so they are drawn here every frame.
// The fade and the letters that appear one by one are worked out for each frame: asked from a script they would jump.
// What was drawn is counted and measured, so the caller can tell a title that shows from one that nobody saw.
#include "engine/engine.h"
#include "engine/hudframe.h"
#include "main.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <cmath>
#include <map>
#include <string>

namespace ks {
namespace {

template <class F> F vicehook(const char* name) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    return vh ? reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(vh, name))) : nullptr;
}

struct Title {
    std::string text;
    float x = 0.5f, y = 0.5f, size = 0.06f;
    int align = 1, font = 0;
    uint32_t rgb = 0xFFFFFF;
    double alpha = 1, shadow = 0.6;
    double in = 0, hold = 4000, out = 0, letter = 0;  // milliseconds
    double born = -1;
    int64_t frames = 0;
    double shown = 0;   // how opaque it was in the last frame
    float width = 0;    // of the whole text, a share of the window's width
};
std::map<std::string, Title> g_titles;
constexpr size_t kMost = 12;

// The first `letters` characters of a UTF-8 text.
std::string firstLetters(const std::string& s, size_t letters) {
    size_t i = 0;
    for (; i < s.size(); ++i)
        if ((uint8_t(s[i]) & 0xC0) != 0x80 && letters-- == 0) break;
    return s.substr(0, i);
}

void draw(const char* s, float x, float y, float size, uint32_t rgba, int align, int font) {
    using Fn = void (*)(const char*, float, float, float, uint32_t, int, int);
    static const Fn fn = vicehook<Fn>("drawTextFont");
    if (fn) fn(s, x, y, size, rgba, align, font);
    else drawText(s, x, y, size, rgba, align);
    hudDrawn(true, s, x, y, 0, size, rgba, align);
}

float measured(const Title& t) {
    using Fn = float (*)(const char*, float, int);
    static const Fn fn = vicehook<Fn>("getTextWidthFont");
    return fn ? fn(t.text.c_str(), t.size, t.font) : 0;
}

void tick(double) {
    if (g_titles.empty()) return;
    const double now = nowMs();
    for (auto it = g_titles.begin(); it != g_titles.end();) {
        Title& t = it->second;
        if (t.born < 0) { t.born = now; t.width = measured(t); }
        const double age = now - t.born, whole = t.in + t.hold + t.out;
        if (age >= whole) { it = g_titles.erase(it); continue; }
        const double part = age < t.in ? age / t.in : age > t.in + t.hold ? (whole - age) / t.out : 1;
        t.shown = part * t.alpha;
        const std::string s = t.letter > 0 ? firstLetters(t.text, size_t(age / t.letter) + 1) : t.text;
        const uint32_t a = uint32_t(std::lround(255 * t.shown));
        if (a && !s.empty()) {
            // A text that grows keeps its left edge, or every new letter would move the others.
            const bool grows = t.letter > 0 && t.align == 1 && t.width > 0;
            const float x = grows ? t.x - t.width / 2 : t.x;
            const int align = grows ? 0 : t.align;
            const uint32_t dark = uint32_t(std::lround(255 * t.shown * t.shadow));
            if (dark) draw(s.c_str(), x + t.size * 0.02f, t.y + t.size * 0.04f, t.size, dark, align, t.font);
            draw(s.c_str(), x, t.y, t.size, t.rgb << 8 | a, align, t.font);
        }
        ++t.frames;
        ++it;
    }
}
void shutdown() { g_titles.clear(); }

Json told(const std::string& name) {
    const auto it = g_titles.find(name);
    Json v = Json::object().set("name", name).set("showing", it != g_titles.end());
    if (it != g_titles.end()) v.set("frames", it->second.frames).set("opacity", it->second.shown).set("width", double(it->second.width)).set("font", it->second.font);
    return v;
}

Json opShow(const Json& req, int, uint64_t, std::string& err) {
    simCannot("drawn");
    const std::string name = req.str("name", "title");
    Title t;
    t.text = req.str("text");
    if (t.text.empty() || t.text.size() > 300) { err = "title.show: \"text\" is 1 to 300 bytes"; return {}; }
    if (g_titles.size() >= kMost && !g_titles.count(name)) { err = "title.show: 12 titles are on the screen already"; return {}; }
    t.x = float(req.num("x", 0.5)); t.y = float(req.num("y", 0.5)); t.size = float(req.num("size", 0.06));
    t.align = int(req.num("align", 1));
    t.rgb = uint32_t(req.num("rgb", 0xFFFFFF)) & 0xFFFFFF;
    t.alpha = std::clamp(req.num("alpha", 1), 0.0, 1.0);
    t.shadow = std::clamp(req.num("shadow", 0.6), 0.0, 1.0);
    t.in = std::max(0.0, req.num("inMs", 0)); t.hold = std::max(0.0, req.num("holdMs", 4000)); t.out = std::max(0.0, req.num("outMs", 0));
    t.letter = std::max(0.0, req.num("letterMs", 0));
    // A family by its name, or a font file. -1: this computer has none like it, and the usual font is drawn instead.
    bool fontFound = true;
    const int weight = int(req.num("weight", 0));
    const BOOL italic = req.boolean("italic", false) ? TRUE : FALSE;
    const std::string font = req.str("font");
    if (!font.empty()) {
        using Fn = int (*)(const char*, int, BOOL);
        const Fn make = vicehook<Fn>("createFont");
        const int id = make ? make(font.c_str(), weight, italic) : -1;
        fontFound = id >= 0;
        t.font = fontFound ? id : 0;
    }
    g_titles[name] = t;
    return envelope("dispatched", "engine.titles", "game", told(name).set("fontFound", fontFound), {}, {}, "it is drawn from the next frame on: title.state tells");
}
Json opState(const Json& req, int, uint64_t, std::string&) {
    return envelope("verified", "engine.titles", "game", told(req.str("name", "title")), Json::object().set("method", "counted where it is drawn"));
}
Json opClear(const Json& req, int, uint64_t, std::string&) {
    const bool was = g_titles.erase(req.str("name", "title")) > 0;
    return envelope("verified", "engine.titles", "game", Json::object().set("cleared", was));
}

const OpModule kTitles{"engine.titles", nullptr, {
    {"title.show", opShow, "text; name?; x, y, size: shares of the window; align 0 1 2; font: family or file; weight; italic; rgb; alpha; shadow; inMs, holdMs, outMs, letterMs", "title.state counts the frames it was drawn in"},
    {"title.state", opState, "name?", "frames drawn, opacity and width"},
    {"title.clear", opClear, "name?", "whether it was there"},
}, {tick, nullptr, shutdown}};

}  // namespace
}  // namespace ks
