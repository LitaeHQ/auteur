// Auteur - A sound output of the game's own when the computer has none, so that recordings have sound all the same.
//
// Without an active output the game and ViceHook's player (XAudio2) are told by Windows that there is none, and nothing is
// mixed. Here the game's process, and no other, gets one from us instead: four hooks on Windows' list of outputs answer with
// ours only where Windows itself has none, so a real output always wins. The game looks for one every 100 ms while it has
// none, and starts to play by itself.
//
// The first part of this file runs in the addon and only asks. The rest runs in the copy of its file that stays in the game
// (ownoutput.h), the hooks too. They are not taken out again: a thread can stand in one of them for as long as Windows takes
// to answer, and there is no telling when it is out. While our output is off they only pass the question on.
//
// When a real output appears the streams of ours end, and the game looks again and finds it. When the addon is unloaded the
// game is without an output, as it was.
#include "../ownoutput.h"
#include "engine/builds/build.h"
#include "engine/engine.h"
#include "runtime/runtime.h"

#include <psapi.h>

#include <atomic>
#include <mutex>
#include <thread>

namespace ks {
namespace {

FARPROC hostFn(const char* name) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    return vh ? GetProcAddress(vh, name) : nullptr;
}

// ---- the addon's side ---------------------------------------------------------------------------------------------------

const SoundCopyApi* g_copy = nullptr;

HMODULE thisModule() {
    HMODULE me = nullptr;
    GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, reinterpret_cast<LPCWSTR>(&g_copy), &me);
    return me;
}
// The copy in this game, whichever Auteur left it there: also those of before the name was settled.
HMODULE copyInGame() {
    static HMODULE found = nullptr;  // it never goes
    HMODULE all[1024];
    DWORD bytes = 0;
    if (found || !K32EnumProcessModules(GetCurrentProcess(), all, sizeof all, &bytes)) return found;
    for (DWORD i = 0; i < std::min<DWORD>(bytes / sizeof(HMODULE), 1024) && !found; ++i) {
        wchar_t name[MAX_PATH] = L"";
        K32GetModuleBaseNameW(GetCurrentProcess(), all[i], name, MAX_PATH);
        if (!_wcsnicmp(name, kSoundCopyFile, wcslen(kSoundCopyFile)) || !_wcsnicmp(name, L"auteur-output-", 14)) found = all[i];
    }
    return found;
}
std::string sourcesOf(HMODULE m) {
    const auto f = reinterpret_cast<const char* (*)()>(reinterpret_cast<void*>(GetProcAddress(m, "auteurSoundSources")));
    return f ? f() : "";
}

// The copy: the one that is there already (of before a reload), or a new one from our own file. Never a second one: the hooks
// of the first stay, and ViceHook makes one hook for a function.
const SoundCopyApi* copyOf(std::string& why) {
    if (g_copy) return g_copy;
    HMODULE m = copyInGame();
    if (!m) {
        wchar_t temp[MAX_PATH + 1] = L"", mine[MAX_PATH * 2] = L"";
        GetTempPathW(MAX_PATH, temp);
        GetModuleFileNameW(thisModule(), mine, MAX_PATH * 2);
        // Copies of games that are gone. One that is in use cannot be deleted.
        for (const std::wstring old : {std::wstring(kSoundCopyFile), std::wstring(L"auteur-output-")}) {
            WIN32_FIND_DATAW f;
            HANDLE all = FindFirstFileW((temp + old + L"*.dll").c_str(), &f);
            if (all == INVALID_HANDLE_VALUE) continue;
            do DeleteFileW((std::wstring(temp) + f.cFileName).c_str()); while (FindNextFileW(all, &f));
            FindClose(all);
        }
        const std::wstring path = temp + (kSoundCopyFile + std::to_wstring(GetCurrentProcessId())) + L".dll";
        if (!CopyFileW(mine, path.c_str(), FALSE)) { why = "no copy of Auteur could be made in the folder for temporary files (error " + std::to_string(GetLastError()) + ")"; return nullptr; }
        m = LoadLibraryW(path.c_str());
        if (!m) { why = "the copy of Auteur that hears the sound did not load (error " + std::to_string(GetLastError()) + ")"; return nullptr; }
    }
    const auto get = reinterpret_cast<SoundCopyFn>(reinterpret_cast<void*>(GetProcAddress(m, "auteurSoundCopy")));
    g_copy = get ? get() : nullptr;
    if (!g_copy) why = get ? "the copy of Auteur that hears the sound did not start" : soundCopyOlder();
    return g_copy;
}

// Who turned the game's own output off: it holds for every client, so it goes with the one that asked for it.
struct { bool off = false; int conn = 0; uint64_t gen = 0; } g_off;

void clientLeft(int conn, uint64_t gen) {
    if (g_off.off && g_off.conn == conn && g_off.gen == gen) g_off.off = false;
}
void unloaded() {
    if (g_copy) g_copy->leave();
    g_copy = nullptr;
}

bool available(std::string* why) {
    if (simAdapter() || hostFn("hookInstall")) return true;
    if (why) *why = "this ViceHook makes no hooks for plugins (0.12.0 or newer does)";
    return false;
}

// { own?: bool }: where the game's sound goes. own false takes an output of ours back and gives no other until the client
// that asked leaves; true gives it.
Json opSoundOutput(const Json& req, int conn, uint64_t gen, std::string&) {
    if (simAdapter()) return envelope("unsupported", "engine.ownoutput", "", {}, {}, {}, "the simulator plays nothing");
    const bool set = req.has("own"), own = req.boolean("own", true);
    if (set && g_off.off && (g_off.conn != conn || g_off.gen != gen))
        return envelope("refused", "engine.ownoutput", "", Json::object().set("own", false), {}, {}, "another client turned the game's own sound output off; it can be given again when that client is done");
    if (set) { g_off.off = !own; g_off.conn = conn; g_off.gen = gen; }
    Json v;
    std::string why;
    if (!askSound("output", Json::object().set("give", set && own).set("take", set && !own), v, why)) return envelope("failed", "engine.ownoutput", "", {}, {}, {}, why);
    return envelope("verified", "engine.ownoutput", "", std::move(v), Json::object().set("method", "Windows was asked for its output now"));
}

const OpModule kOwnOutput{"engine.ownoutput", available, {
    {"sound.output", opSoundOutput, "own?: true (an output of the game's own when Windows has none)", "Windows is asked for its output", false},
}, {nullptr, clientLeft, unloaded}};

// ---- in the copy: the hooks ---------------------------------------------------------------------------------------------

thread_local bool t_asking = false;
std::atomic<bool> g_allowed{true};
std::vector<int> g_hooks;
std::mutex g_giving;

using DefaultFn = HRESULT(STDMETHODCALLTYPE*)(void*, EDataFlow, ERole, IMMDevice**);
using ListFn = HRESULT(STDMETHODCALLTYPE*)(void*, EDataFlow, DWORD, IMMDeviceCollection**);
using ByIdFn = HRESULT(STDMETHODCALLTYPE*)(void*, LPCWSTR, IMMDevice**);
DefaultFn o_default = nullptr;
ByIdFn o_byId = nullptr;
using OpenFn = HRESULT(STDAPICALLTYPE*)(LPCWSTR, REFIID, PROPVARIANT*, IActivateAudioInterfaceCompletionHandler*, IActivateAudioInterfaceAsyncOperation**);
OpenFn o_open = nullptr;
ListFn o_list = nullptr;

HRESULT STDMETHODCALLTYPE onDefault(void* self, EDataFlow flow, ERole role, IMMDevice** out) {
    const HRESULT hr = o_default(self, flow, role, out);
    if (hr != HRESULT_FROM_WIN32(ERROR_NOT_FOUND) || flow != eRender || !out) return hr;
    IMMDevice* d = askedWindows() ? nullptr : ownDevice();
    if (!d) return hr;
    *out = d;
    return S_OK;
}
// XAudio2 asks for the output's name and then for the output of that name.
HRESULT STDMETHODCALLTYPE onById(void* self, LPCWSTR id, IMMDevice** out) {
    if (id && out && !wcscmp(id, kOwnOutputId)) {
        *out = askedWindows() ? nullptr : ownDevice();
        return *out ? S_OK : HRESULT_FROM_WIN32(ERROR_NOT_FOUND);
    }
    return o_byId(self, id, out);
}
// Or it opens "the output for playing, whichever it is", which Windows moves along with the user's choice.
constexpr wchar_t kAnyOutput[] = L"{E6327CAD-DCEC-4949-AE8A-991E976A79D2}";  // DEVINTERFACE_AUDIO_RENDER
HRESULT STDAPICALLTYPE onOpen(LPCWSTR path, REFIID what, PROPVARIANT* how, IActivateAudioInterfaceCompletionHandler* tell, IActivateAudioInterfaceAsyncOperation** out) {
    if (path && !_wcsicmp(path, kAnyOutput)) {
        if (IMMDevice* d = askedWindows() ? nullptr : ownDevice()) {  // there is none but ours
            d->Release();
            return ownActivate(what, tell, out);
        }
    }
    return o_open(path, what, how, tell, out);
}
// A game whose output went away mutes itself, and takes the mute off at the next output only if it had begun without one:
// after a headset was taken off it would hand us silence. So, when it is muted and about to get ours, it is told that it
// began without: one byte of its own, which it sets back itself.
uint8_t* g_beganSilent = nullptr;
uint64_t g_manager = 0, g_muted = 0;  // where the pointer to its sound manager is; the mute in that
void liftMute() {
    if (!g_beganSilent) return;
    __try {
        const uint64_t m = *reinterpret_cast<const uint64_t*>(g_manager);
        if (m && *reinterpret_cast<const uint8_t*>(m + g_muted) == 1 && *g_beganSilent == 0) *g_beganSilent = 1;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_beganSilent = nullptr;
    }
}
HRESULT STDMETHODCALLTYPE onList(void* self, EDataFlow flow, DWORD states, IMMDeviceCollection** out) {
    const HRESULT hr = o_list(self, flow, states, out);
    UINT n = 0;
    if (FAILED(hr) || flow != eRender || !(states & DEVICE_STATE_ACTIVE) || !out || !*out || FAILED((*out)->GetCount(&n)) || n) return hr;
    IMMDeviceCollection* list = askedWindows() ? nullptr : ownDevices();
    if (!list) return hr;
    liftMute();
    (*out)->Release();
    *out = list;
    return hr;
}

bool hookList(std::string& why) {
    if (!g_hooks.empty()) return true;
    using InstallFn = int (*)(HMODULE, void*, void*, void**, const void*, int);
    const auto install = reinterpret_cast<InstallFn>(reinterpret_cast<void*>(hostFn("hookInstall")));
    if (!install) { why = "this ViceHook makes no hooks for plugins (0.12.0 or newer does)"; return false; }
    IMMDeviceEnumerator* e = nullptr;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&e)))) { why = "Windows gave no list of outputs"; return false; }
    HMODULE me = nullptr;
    GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, reinterpret_cast<LPCWSTR>(&onDefault), &me);
    void** vt = *reinterpret_cast<void***>(e);
    HMODULE mm = GetModuleHandleW(L"mmdevapi.dll");
    void* const open = mm ? reinterpret_cast<void*>(GetProcAddress(mm, "ActivateAudioInterfaceAsync")) : nullptr;
    const int ids[4] = {
        install(me, vt[3], reinterpret_cast<void*>(&onList), reinterpret_cast<void**>(&o_list), nullptr, 0),
        install(me, vt[5], reinterpret_cast<void*>(&onById), reinterpret_cast<void**>(&o_byId), nullptr, 0),
        open ? install(me, open, reinterpret_cast<void*>(&onOpen), reinterpret_cast<void**>(&o_open), nullptr, 0) : 0,
        install(me, vt[4], reinterpret_cast<void*>(&onDefault), reinterpret_cast<void**>(&o_default), nullptr, 0)};
    e->Release();
    // Those that took stay, and pass on: ours is not handed out unless all are there.
    for (int id : ids) if (!id) { why = "ViceHook refused the hooks on Windows' list of outputs"; return false; }
    g_hooks.assign(ids, ids + 4);
    return true;
}

}  // namespace

// ---- the addon's side, for the other files ------------------------------------------------------------------------------

std::string soundCopyOlder() {
    const HMODULE m = simAdapter() ? nullptr : copyInGame();
    if (!m || (!sourcesOf(m).empty() && sourcesOf(m) == sourcesOf(thisModule()))) return "";
    return "the part of Auteur that hears the game's sound is of another version than the addon, from before it was loaded anew: it stays until the game ends. Restart the game to have the one that belongs to this addon";
}

bool soundCopy(HMODULE module) {
    wchar_t path[MAX_PATH * 2] = L"";
    GetModuleFileNameW(module, path, MAX_PATH * 2);
    const wchar_t* name = wcsrchr(path, L'\\');
    return name && !_wcsnicmp(name + 1, kSoundCopyFile, wcslen(kSoundCopyFile));
}

bool askSound(const char* what, const Json& q, Json& answer, std::string& why) {
    if (!available(&why)) return false;
    const SoundCopyApi* c = copyOf(why);
    if (!c) return false;
    Json all = q;
    all.set("own", !g_off.off);
    if (buildHas(GamePart::sound_again)) {
        const auto place = [](uint64_t v) { return std::to_string(v); };  // too long for a number of JSON's
        all.set("mute", Json::array().push(place(gameBaseAddr() + adr::audio_manager)).push(place(fld::audio_muted)).push(place(gameBaseAddr() + adr::audio_began_silent)));
    }
    struct To { Json* answer; std::string err; bool ok; } to{&answer, "", false};
    c->ask(what, all.dump().c_str(), [](void* p, const char* json) { auto* t = static_cast<To*>(p); t->ok = Json::parse(json, *t->answer, t->err); }, &to);
    if (!to.ok) why = "the copy of Auteur that hears the sound gave no answer";
    else if (const std::string older = soundCopyOlder(); !older.empty()) answer.set("older", older);
    return to.ok;
}

void soundSilentStart() {
    wchar_t w[8] = L"";
    const DWORD n = GetEnvironmentVariableW(L"AUTEUR_SILENT", w, 8);
    if (simAdapter() || !(n > 0 && n < 8 && (!_wcsicmp(w, L"on") || !wcscmp(w, L"1")))) return;
    Json v;
    std::string why;
    askSound("silence", Json::object(), v, why);  // sound.output says whether it holds
}

SoundOutput outputNow(bool give) {
    Json v;
    std::string why;
    if (simAdapter()) return {"unknown", "the simulator plays nothing"};
    if (!askSound("output", Json::object().set("give", give), v, why) || v.str("from").empty()) return {"unknown", why};
    // A copy of before this rule says "none" also when Windows did not answer.
    if (v.str("from") == "none" && v.str("why").rfind("Windows does not answer", 0) == 0) return {"unknown", v.str("why")};
    return {v.str("from"), v.str("why")};
}

// ---- in the copy ----------------------------------------------------------------------------------------------------------

AskWindows::AskWindows() : was(t_asking) { t_asking = true; }
AskWindows::~AskWindows() { t_asking = was; }
bool askedWindows() { return t_asking; }

void outputTold(const Json& q) {
    std::lock_guard<std::mutex> lock(g_giving);
    g_allowed = q.boolean("own", true);
    const Json* m = q.get("mute");
    if (g_beganSilent || !m || m->a.size() != 3) return;
    g_manager = std::stoull(m->a[0].s);
    g_muted = std::stoull(m->a[1].s);
    g_beganSilent = reinterpret_cast<uint8_t*>(std::stoull(m->a[2].s));
}

bool outputGive(std::string& why) {
    std::lock_guard<std::mutex> lock(g_giving);
    if (!g_allowed) { why = "one of the game's own was turned off"; return false; }
    if (!hookList(why)) return false;
    ownSet(true);
    if (!g_allowed) ownSet(false);  // the addon left meanwhile, and waits for no lock
    return true;
}

// Under the loader's lock, so without any other: the watch must not give the game an output any more, and it loses ours.
void outputLeft() {
    g_allowed = false;
    ownSet(false);
}

// Asked on a thread of its own by whoever asks: the script thread's COM apartment is the game's business.
Json outputAnswer(bool give, bool take) {
    if (take) ownSet(false);
    std::string from, why;
    {
        AskWindows asking;
        IMMDeviceEnumerator* e = nullptr;
        IMMDevice* d = nullptr;
        HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&e));
        if (SUCCEEDED(hr)) hr = e->GetDefaultAudioEndpoint(eRender, eConsole, &d);
        if (d) d->Release();
        if (e) e->Release();
        if (SUCCEEDED(hr)) from = "windows", ownReal(true);
        else if (hr == HRESULT_FROM_WIN32(ERROR_NOT_FOUND)) ownReal(false);
        else from = "unknown", why = "Windows does not answer about its sound output";
    }
    OwnOutputState s = ownState();
    if (from.empty()) {
        std::string but;
        if (!s.on && give && outputGive(but)) s = ownState();
        from = s.on ? "auteur" : "none";
        why = "this PC has no active sound output";
        if (s.on) why += ": the game plays to one of its own, which nobody hears";
        else if (!but.empty()) why += ", and " + but;
        else if (!g_allowed) why += ", and one of the game's own was turned off";
    }
    Json v = Json::object().set("from", from).set("own", g_allowed.load()).set("playing", from == "windows" || s.spatial > 0);
    if (!why.empty()) v.set("why", why);
    if (silenceAsked()) v.set("silent", from != "windows" || silenceHolds());
    if (s.on || s.passes)
        v.set("ours", Json::object().set("gameStreams", double(s.spatial)).set("fileStreams", double(s.mixed)).set("passes", double(s.passes)).set("late", double(s.late))
                          .set("gamePasses", double(s.spatialPasses)).set("fileBlocks", double(s.mixedBlocks)).set("ended", double(s.invalidated)));
    return v;
}

}  // namespace ks

namespace {
void ask(const char* what, const char* json, void (*tell)(void*, const char*), void* to) {
    std::string out;
    std::thread([&] {
        const HRESULT com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        Json q, a;
        std::string err;
        if (Json::parse(json, q, err)) {
            ks::outputTold(q);
            a = !strcmp(what, "tap") ? ks::tapAnswer(q.num("ms", 10000)) : !strcmp(what, "silence") ? ks::silenceAnswer() : ks::outputAnswer(q.boolean("give", false), q.boolean("take", false));
        }
        out = a.dump();
        if (SUCCEEDED(com)) CoUninitialize();
    }).join();
    tell(to, out.c_str());
}
const SoundCopyApi g_api{ask, ks::outputLeft};
}  // namespace

// Called by the addon, in the copy: from the first call on the copy stays.
extern "C" __declspec(dllexport) const SoundCopyApi* auteurSoundCopy() {
    HMODULE me = nullptr;
    GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN, reinterpret_cast<LPCWSTR>(&auteurSoundCopy), &me);
    return ks::ownWatch() ? &g_api : nullptr;
}
