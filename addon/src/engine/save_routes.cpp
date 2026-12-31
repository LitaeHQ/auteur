// Auteur - The save ViceHook does not hold, and a lock on the saves that outlives the addon.
// Read from the game's own code: each kind of save has one function that starts it, and each of those has one caller.
//   _REQUEST_SCRIPT_SAVE 0xC558FB942845F764    free roam's autosave                    ViceHook's holdGameSaves
//   _QUEUE_SAVEGAME_OPERATION, 0 and 1         a script's, in memory only              ViceHook's holdGameSaves
//   the pause menu's Save                                                              ViceHook's holdPauseSave
//   _REQUEST_AUTO_SAVE 0x84760FFBBA83E5AF      the story's save manager                here
#include "engine/engine.h"
#include "engine/phone.h"
#include "engine/save_routes.h"

#include <atomic>

HMODULE ksModule();

namespace ks {
namespace {

FARPROC hostFn(const char* name) {
    const HMODULE host = GetModuleHandleW(L"ViceHook.dll");
    return host ? GetProcAddress(host, name) : nullptr;
}
struct NativeContext { uint64_t* args; uint64_t* ret; int32_t argc; int32_t retc; };
using Handler = void (*)(NativeContext*);
Handler g_auto = nullptr;  // the game's own
int g_hook = 0;
std::atomic<bool> g_hold{false}, g_waits{false};
double g_noSince = 0;

void hkAuto(NativeContext* c) {
    if (!g_hold.load()) return g_auto(c);
    g_waits = true;
    if (c && c->ret) c->ret[0] = 1;  // as ViceHook answers for the others: the game's script goes on
}
bool hooked() {
    if (g_hook) return true;
    if (simAdapter()) {
        const auto f = reinterpret_cast<int (*)(Handler, Handler*)>(reinterpret_cast<void*>(hostFn("simAutoSaveHook")));
        g_hook = f ? f(&hkAuto, &g_auto) : 1;  // the simulator's other tests have no such save
        return true;
    }
    static double again = 0;
    if (nowMs() < again || !buildHas(GamePart::save_routes)) return false;
    again = nowMs() + 5000;
    const auto install = reinterpret_cast<int (*)(HMODULE, void*, void*, void**, const void*, int)>(reinterpret_cast<void*>(hostFn("hookInstall")));
    if (install) g_hook = install(ksModule(), reinterpret_cast<void*>(gameBaseAddr() + adr::native_auto_save), reinterpret_cast<void*>(&hkAuto), reinterpret_cast<void**>(&g_auto), nullptr, 0);
    return g_hook != 0;
}

// ---- The lock ---------------------------------------------------------------------------------
// Three bytes at the start of a function: xor eax, eax; ret. What stood there is in the environment, for the next addon.
constexpr const char* kShutVar = "AUTEUR_SAVES_SHUT";
constexpr uint64_t kNo = 0xC3C031, kThree = 0xFFFFFF;
// Both functions begin at a multiple of 16, so the eight bytes are written in one go.
bool put(uint64_t at, uint64_t three, uint64_t* was) {
    DWORD old = 0;
    if (at % 8 || !VirtualProtect(reinterpret_cast<void*>(at), 8, PAGE_EXECUTE_READWRITE, &old)) return false;
    auto* p = reinterpret_cast<volatile LONG64*>(at);
    for (;;) {
        const uint64_t now = uint64_t(*p);
        if (was) *was = now & kThree;
        if (uint64_t(InterlockedCompareExchange64(p, LONG64((now & ~kThree) | three), LONG64(now))) == now) break;
    }
    VirtualProtect(reinterpret_cast<void*>(at), 8, old, &old);
    FlushInstructionCache(GetCurrentProcess(), reinterpret_cast<void*>(at), 8);
    return true;
}
bool shutRead(unsigned long long was[2]) {
    char s[96] = {};
    unsigned long pid = 0;
    const DWORD n = GetEnvironmentVariableA(kShutVar, s, sizeof s);
    return n && n < sizeof s && sscanf_s(s, "%lu %llx %llx", &pid, &was[0], &was[1]) == 3 && pid == GetCurrentProcessId();
}
void simShut(int kinds) { if (const auto f = reinterpret_cast<void (*)(int)>(reinterpret_cast<void*>(hostFn("simSavesShut")))) f(kinds); }

}  // namespace

bool autoSaveHold(bool on) {
    if (on) { g_noSince = 0; g_hold = hooked(); return g_hold; }
    g_hold = false;
    if (!g_waits || !g_auto) return true;
    // As ViceHook does with the others: made now, or tried again for ten seconds while the game refuses.
    uint64_t args[1] = {}, ret[4] = {};
    NativeContext c{args, ret, 0, 1};
    __try { g_auto(&c); } __except (EXCEPTION_EXECUTE_HANDLER) { g_waits = false; }
    if (!g_noSince) g_noSince = nowMs();
    if ((ret[0] & 0xFF) || nowMs() - g_noSince > 10000) g_waits = false, g_noSince = 0;
    return true;
}
bool autoSaveWaits() { return g_waits; }
bool saveCallWaits(uint64_t native) {
    switch (native) {
        case 0x84760FFBBA83E5AFull:    // _REQUEST_AUTO_SAVE
        case 0xC558FB942845F764ull:    // VI_START_FREE_ROAM_AUTOSAVE
        case 0x25B9A814D864F969ull:    // _QUEUE_SAVEGAME_OPERATION
        case 0x067CE418333A1B8Aull:    // 0x067CE418333A1B8A, the same with a second number
            return phoneUnsaved();
    }
    return false;
}

std::string savesShut(bool pause) {
    unsigned long long was[2] = {};
    if (shutRead(was)) return "";
    if (simAdapter()) simShut(pause ? 3 : 1);
    else {
        std::string why;
        if (!buildKnows(GamePart::save_routes, &why)) return why;
        const uint64_t at[2] = {adr::auto_save_start, adr::pause_save_start};
        for (int i = 0; i < (pause ? 2 : 1); ++i) {
            uint64_t b = 0;
            if (!put(gameBaseAddr() + at[i], kNo, &b)) return "the game's code could not be written";
            was[i] = b;
        }
    }
    if (!pause) return "";  // for a changed story: that lasts until the game is closed
    char s[96];
    snprintf(s, sizeof s, "%lu %llx %llx", GetCurrentProcessId(), was[0], was[1]);
    SetEnvironmentVariableA(kShutVar, s);
    return "";
}
bool savesAreShut() { unsigned long long was[2]; return shutRead(was); }
void savesOpen() {
    unsigned long long was[2] = {};
    if (!shutRead(was)) return;
    if (simAdapter()) simShut(0);
    else {
        const uint64_t at[2] = {adr::auto_save_start, adr::pause_save_start};
        for (int i = 0; i < 2; ++i) {
            uint32_t now = 0;  // somebody else has put it back already: then it is not ours to write
            if (was[i] && readMem(gameBaseAddr() + at[i], &now, 4) && (now & kThree) == kNo) put(gameBaseAddr() + at[i], was[i], nullptr);
        }
    }
    SetEnvironmentVariableA(kShutVar, nullptr);
}

}  // namespace ks
