#pragma once
#include <cstdint>
#include <cstring>
#include <cwchar>

// Explicit, simulator-only test data. This key is not a GTA asset and the box
// is not a claim about a render mesh or its collision. Ordinary runs ignore it.
namespace sim_stage_motion {
constexpr char kName[] = "stage-motion-v1";
constexpr uint64_t kModel = 0x53494D50524F5031ull;  // SIMPROP1
constexpr float kMin[] = {-0.25f, -0.3f, 0.0f};
constexpr float kMax[] = {0.25f, 0.3f, 0.4f};
inline bool named(const char* name) { return name && std::strcmp(name, kName) == 0; }
inline bool dedicatedPipe(const wchar_t* name) {
    constexpr wchar_t prefix[] = LR"(\\.\pipe\auteur-sim-stage-motion-)";
    constexpr auto size = sizeof prefix / sizeof prefix[0] - 1;
    if (!name || std::wcslen(name) != size + 12 || std::wcsncmp(name, prefix, size) != 0) return false;
    for (auto i = size; i < size + 12; ++i) {
        const wchar_t c = name[i];
        if (!((c >= L'0' && c <= L'9') || (c >= L'a' && c <= L'f'))) return false;
    }
    return true;
}
}
