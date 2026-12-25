// Auteur - The text and bars of game.hud, kept for the capture helper (hudlist.h says why).
//
// Nothing here draws in the game: ViceHook does that. This keeps a copy of what was drawn in the last frame, so a
// picture of a covered game can hold it too. ViceHook forgets its list every frame, and so does this one: a job that
// stops drawing is gone from the next picture.
#include "../hudlist.h"
#include "engine/hudframe.h"
#include "main.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <cstring>
#include <vector>

namespace ks {
namespace {

HANDLE g_map = nullptr;
HudHeader* g_head = nullptr;
std::vector<HudItem> g_now;  // drawn since the frame began
int g_leftOut = 0;
bool g_empty = true;  // the shared list is empty already

int64_t clock100ns() {
    static LARGE_INTEGER f = [] { LARGE_INTEGER v; QueryPerformanceFrequency(&v); return v; }();
    LARGE_INTEGER c;
    QueryPerformanceCounter(&c);
    return c.QuadPart / f.QuadPart * 10000000 + c.QuadPart % f.QuadPart * 10000000 / f.QuadPart;
}

bool open() {
    if (g_head) return true;
    if (simAdapter()) return false;
    static bool failed = false;
    if (failed) return false;
    const std::wstring name = L"Local\\AuteurHud-" + std::to_wstring(GetCurrentProcessId());
    g_map = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(HudHeader), name.c_str());
    g_head = g_map ? static_cast<HudHeader*>(MapViewOfFile(g_map, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(HudHeader))) : nullptr;
    if (!g_head) {
        if (g_map) CloseHandle(g_map);
        g_map = nullptr;
        failed = true;
        return false;
    }
    g_head->count = 0;
    g_head->seq = 0;
    g_head->pid = GetCurrentProcessId();
    g_head->version = kHudVersion;
    g_head->magic = kHudMagic;
    return true;
}

void shutdown() {
    if (g_head) {
        g_head->count = 0;
        UnmapViewOfFile(g_head);
    }
    if (g_map) CloseHandle(g_map);
    g_head = nullptr;
    g_map = nullptr;
    g_now.clear();
}

const OpModule kHudList{"engine.hudlist", nullptr, {}, {nullptr, nullptr, shutdown}};

}  // namespace

void hudDrawn(bool isText, const char* text, float x, float y, float w, float h, uint32_t rgba, int align) {
    if (g_now.size() >= size_t(kHudItems)) { ++g_leftOut; return; }
    HudItem it{};
    it.x = x; it.y = y; it.w = w; it.h = h;
    it.rgba = rgba;
    it.align = align;
    it.isText = isText;
    if (text) strncpy_s(it.text, text, _TRUNCATE);
    g_now.push_back(it);
}

void hudFrameBegins() {
    if (g_now.empty() && g_empty) return;  // nothing drawn, nothing to take away: the usual frame
    if (open()) {
        InterlockedIncrement(reinterpret_cast<volatile LONG*>(&g_head->seq));
        const int n = int(g_now.size());
        if (n) memcpy(g_head->item, g_now.data(), size_t(n) * sizeof(HudItem));
        g_head->count = n;
        g_head->leftOut = g_leftOut;
        g_head->inView = gameInView();
        g_head->at = clock100ns();
        InterlockedIncrement(reinterpret_cast<volatile LONG*>(&g_head->seq));
    }
    g_empty = g_now.empty();
    g_now.clear();
    g_leftOut = 0;
}

}  // namespace ks
