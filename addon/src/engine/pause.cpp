// Auteur - The game's own pauses, and how Auteur goes on during one.
//
// What a pause stops, read in the game's code (build 1.0.2.1):
//   - The game keeps a byte of reasons (kReasons: one bit while the menu, a dialog or a system page holds a pause handle)
//     and two flags beside it: a script's own pause (SET_GAME_PAUSED) and the console's (kUserPaused). While any is set
//     the game clock stands still, and with it GET_GAME_TIMER and GET_FRAME_COUNT; rendering and the UI go on.
//   - The game still steps its script threads in a pause of the menu, telling each that it is paused, and then runs only
//     what a script marked for that. SET_GAME_PAUSED holds a thread altogether (a byte in it).
//   - ViceHook runs the plugins when one chosen script thread asks PLAYER_PED_ID, once per GET_FRAME_COUNT. In a pause
//     the script does not ask, and the count stands still: both halves stop it.
// So this module calls PLAYER_PED_ID for that one thread, at the end of its step in a pause, where the game has made it
// the current one (asked of the game each time), and gives ViceHook (nobody else: the caller is looked at) a frame count
// that goes on, from the clock the game itself keeps running. The script itself runs no more than it would in any pause.
// The world still stands still; requests are answered, and what waits for the world waits (auteur.cpp, runtime.cpp).
// Tried first and not enough (2026-12-23): SET_THIS_SCRIPT_CAN_BE_PAUSED(false) for the thread. It ran one more frame.
//
// A pause this module opened has an end of its own: `g_limitAt` is kept by the script frame, and behind it by the
// thread that presents the picture, which ends the pause with plain writes when the script frame did not come.
#include "engine/pause.h"
#include "engine/builds/b1794606036.h"
#include "runtime/runtime.h"

#include <intrin.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstddef>
#include <deque>
#include <map>
#include <optional>

HMODULE ksModule();

namespace ks {
namespace {
constexpr const char* kProvider = "engine.pause";

// ---- Where the game keeps it ----------------------------------------------------------------
constexpr AdrOf kReasons = adr::pause_reasons;       // a bit per kind of pause handle that is held
constexpr AdrOf kUserAsk = adr::pause_user_ask;       // the console's pause, asked for
constexpr AdrOf kScriptResumeAsk = adr::pause_script_resume;  // what SET_GAME_PAUSED(false) sets; the game takes it up in its frame
constexpr AdrOf kScriptPaused = adr::pause_script;
constexpr AdrOf kUserPaused = adr::pause_user;
constexpr AdrOf kSystemClock = adr::system_clock;   // { ms, frames }: goes on in a pause
constexpr AdrOf kThreads = adr::script_threads, kThreadCount = adr::script_thread_count;
constexpr size_t kThreadState = 0x344, kThreadId = 0x348, kThreadHeld = 0x39D;
constexpr AdrOf kFrameCountNative = adr::native_frame_count, kThisThreadNative = adr::native_this_thread, kPlayerPedNative = adr::native_player_ped;
constexpr AdrOf kThreadTurn = adr::thread_turn;    // a thread's turn in a frame: (thread, the game is paused). Leaves out a held one.
constexpr AdrOf kThreadStep = adr::script_step;    // the inside of it: (thread, paused), with the thread made the current one
constexpr AdrOf kAlertManager = adr::alert_manager;  // pages: count +0x14, table +0x18, 0x58 bytes each
constexpr AdrOf kAlertButton = adr::alert_button;   // a button of a page was pressed: (manager, { ?, page, button })
// The game's bus of UI events. A press on a page goes out on it as an event of class 9, and the page's owner listens:
// kAlertButton above only serves pages that scripts and plugins own (byte +0x54 set) and leaves the game's own alone.
constexpr AdrOf kEventBus = adr::event_bus;      // classes +0x20 (table, count), lock +0x98
constexpr AdrOf kVtPress = adr::press_class, kVtPressBody = adr::press_body_class;
constexpr uint32_t kPressClass = 9;
constexpr size_t kPageSize = 0x58;
// The game's save writer (0x289A590), a machine of steps. Twice it asks the streamer for memory to write the save in, and
// gives up when it has not come after 100 frames: one way to "Couldn't Autosave".
constexpr AdrOf kSaveStep = adr::save_step, kSaveReason = adr::save_reason, kSaveKind = adr::save_kind;  // kind 6: an autosave
constexpr AdrOf kSaveResult = adr::save_result;    // how the last one ended: 0 written, 2 not
constexpr AdrOf kSaveObject = adr::save_object;    // -> the writer's file; its request at +0x30. Waited for in step 7.
constexpr AdrOf kSaveBuffer = adr::save_buffer;    // the second request. Waited for in step 10.
constexpr AdrOf kStreamFrame = adr::stream_frame;   // the frame count those requests have their last frame in
constexpr uint32_t kSaveIdle = 0x13, kSaveFailed = 0x10, kSaveFailedQuiet = 0xF, kSaveAsks = 0x11, kSaveFrames = 100;
// The number the game gives each pad button on such a page: A, B, X, Y (ViceHook's src/pause.cpp).
constexpr uint32_t kPadButton[4] = {0xBECD815A, 0x946F81F8, 0x2C7A6CD3, 0x8980CFAB};
constexpr const char* kPadName[4] = {"A", "B", "X", "Y"};

constexpr uint8_t kSigFrameCount[16] = {0x56, 0x48, 0x83, 0xEC, 0x20, 0x83, 0x79, 0x10, 0x00, 0x48, 0x89, 0xCE, 0x78, 0x14, 0xE8, 0xDD};
constexpr uint8_t kSigTurn[18] = {0x56, 0x57, 0x48, 0x83, 0xEC, 0x28, 0x80, 0xB9, 0x9D, 0x03, 0x00, 0x00, 0x00, 0x0F, 0x85, 0x9B, 0x00, 0x00};
constexpr uint8_t kSigStep[18] = {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x53, 0x48, 0x81, 0xEC, 0x50, 0x04, 0x00, 0x00};
// From the sixth byte on, as ViceHook (and the layer) put jumps over the first ones.
constexpr uint8_t kSigThisThread[10] = {0x83, 0x79, 0x10, 0x00, 0x48, 0x89, 0xCE, 0x78, 0x2B, 0x48};  // at +6
constexpr uint8_t kSigPlayerPed[10] = {0x83, 0x79, 0x10, 0x00, 0x48, 0x89, 0xCE, 0x78, 0x37, 0x48};   // at +7
// From the sixth byte on: ViceHook puts a jump over the first five when a plugin opened a page of its own.
constexpr uint8_t kSigAlertButton[18] = {0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x38, 0x48, 0x8D, 0x99, 0x08, 0x02, 0x00};

constexpr uint64_t kNatThisThread = 0x9410969FAAADA3CBull;     // GET_ID_OF_THIS_THREAD
constexpr uint64_t kNatScriptName = 0xA3D9B69F43D36D80ull;     // GET_HASH_OF_THIS_SCRIPT_NAME
constexpr uint64_t kNatSetPaused = 0xD74E21B50513F772ull;      // SET_GAME_PAUSED
constexpr uint64_t kNatSetControl = 0x045C4FA1175DA798ull;     // SET_CONTROL_VALUE_NEXT_FRAME

template <class F> F host(const char* name) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    return vh ? reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(vh, name))) : nullptr;
}

uint64_t g_base = 0;       // set once the build and every check fit; 0: this module does nothing
std::string g_why;         // why not

struct Now {
    uint8_t reasons = 0;
    bool script = false, user = false;
    bool any() const { return reasons || script || user; }
};
// Any thread: plain bytes of the game's image.
Now readNow() {
    Now n;
    if (!g_base) return n;
    n.reasons = *reinterpret_cast<const volatile uint8_t*>(g_base + kReasons);
    n.script = *reinterpret_cast<const volatile uint8_t*>(g_base + kScriptPaused) != 0;
    n.user = *reinterpret_cast<const volatile uint8_t*>(g_base + kUserPaused) != 0;
    return n;
}

// ---- The frame count ViceHook sees ----------------------------------------------------------
struct NativeContext { uint64_t* args; uint64_t* ret; int32_t argc; int32_t retc; };
using Handler = void (*)(NativeContext*);
Handler g_frameCount = nullptr;
int g_frameHook = 0;
HMODULE g_viceHook = nullptr;
std::atomic<uint32_t> g_extra{0};       // frames that passed in pauses
std::atomic<uint32_t> g_systemFrame{0};
std::atomic<bool> g_serve{true};

void hkFrameCount(NativeContext* c) {
    HMODULE from = nullptr;
    const void* caller = _ReturnAddress();
    g_frameCount(c);
    if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                            static_cast<LPCWSTR>(caller), &from) || from != g_viceHook)
        return;
    const uint32_t frame = *reinterpret_cast<const volatile uint32_t*>(g_base + kSystemClock + 4);
    uint32_t seen = g_systemFrame.load();
    if (frame != seen && g_systemFrame.compare_exchange_strong(seen, frame) && g_serve && readNow().any()) ++g_extra;
    if (c->ret) c->ret[0] = uint32_t(uint32_t(c->ret[0]) + g_extra.load());
}

void put(uint64_t at, uint8_t v) {
    __try { *reinterpret_cast<volatile uint8_t*>(at) = v; } __except (EXCEPTION_EXECUTE_HANDLER) {}
}

// ---- The script thread ViceHook runs in -----------------------------------------------------
std::atomic<uint64_t> g_thread{0};  // the game's object of it
std::atomic<uint32_t> g_threadId{0};
uint32_t g_threadScript = 0;
std::atomic<uint32_t> g_turns{0}, g_steps{0}, g_asked{0}, g_notCurrent{0};  // in pauses: what the thread got, and what we did

// The plugins, this one too, are reloaded inside a tick, and a tick runs inside the thread's step. A hook of the usual
// kind would then return into code that is gone. So what stands in the game's way is a piece of code in memory of its
// own that is never freed (one page for each load): it asks the function below, makes the call itself, and jumps on into
// the game's function, so nothing of it is left on the stack while that runs. `ask` is emptied before this module goes.
struct Scratch {            // on the piece's own stack
    NativeContext call;     // what it calls the native with
    uint64_t pad, args[4], ret[4];
    uint32_t paused;        // what the game's function is told
};
static_assert(offsetof(Scratch, args) == 0x20 && offsetof(Scratch, paused) == 0x60);
using Ask = Handler (*)(uint8_t* thread, uint32_t paused, Scratch*);
struct Way { std::atomic<uint64_t>* ask = nullptr; int hook = 0; void* unused = nullptr; };
Way g_turnWay, g_stepWay;

bool isHost(const uint8_t* thread) {
    uint32_t id = 0;
    return thread && uint64_t(thread) == g_thread && readMem(uint64_t(thread) + kThreadId, &id, 4) && id == g_threadId;
}
Handler askTurn(uint8_t* thread, uint32_t paused, Scratch* s) {
    s->paused = paused;
    if (!g_serve || !isHost(thread) || !readNow().any()) return nullptr;
    ++g_turns;
    put(uint64_t(thread) + kThreadHeld, 0);  // SET_GAME_PAUSED holds it; its own code still hears that the game is paused
    s->paused = 1;
    return nullptr;
}
Handler askStep(uint8_t* thread, uint32_t paused, Scratch* s) {
    s->paused = paused;
    if (!g_serve || !isHost(thread) || !readNow().any()) return nullptr;
    ++g_steps;
    uint8_t state = 7;
    if (!readMem(uint64_t(thread) + kThreadState, &state, 1) || state > 3) return nullptr;  // it ends
    s->call = {s->args, s->ret, 0, 1};
    memset(s->args, 0, sizeof s->args + sizeof s->ret);
    reinterpret_cast<Handler>(g_base + kThisThreadNative)(&s->call);
    if (uint32_t(s->ret[0]) != g_threadId) { ++g_notCurrent; return nullptr; }
    ++g_asked;
    s->call = {s->args, s->ret, 0, 2};
    return reinterpret_cast<Handler>(g_base + kPlayerPedNative);  // where ViceHook runs the plugins
}
// `prologue`: the first six bytes of the game's function, whole instructions that stand on their own anywhere.
bool lay(Way& w, uint64_t rva, const uint8_t* sig, size_t sigLen, Ask ask) {
    const auto install = host<int (*)(HMODULE, void*, void*, void**, const void*, int)>("hookInstall");
    if (!install || !checkSig(rva, sig, sigLen)) return false;
    uint8_t* page = static_cast<uint8_t*>(VirtualAlloc(nullptr, 4096, MEM_COMMIT | MEM_RESERVE, PAGE_EXECUTE_READWRITE));
    if (!page) return false;
    static const uint8_t kHead[] = {
        0x56, 0x57, 0x48, 0x81, 0xEC, 0x88, 0x00, 0x00, 0x00,  // push rsi; push rdi; sub rsp, 0x88
        0x48, 0x89, 0xCE, 0x89, 0xD7,                          // mov rsi, rcx; mov edi, edx
        0x4C, 0x8D, 0x44, 0x24, 0x20,                          // lea r8, [rsp + 0x20]
        0x48, 0x8B, 0x05, 0xE6, 0x01, 0x00, 0x00,              // mov rax, [page + 0x200]
        0x48, 0x85, 0xC0, 0x74, 0x15,                          // none: on to the end
        0xFF, 0xD0,                                            // call rax
        0x8B, 0xBC, 0x24, 0x80, 0x00, 0x00, 0x00,              // mov edi, [rsp + 0x80]
        0x48, 0x85, 0xC0, 0x74, 0x07,                          // nothing to call: on to the end
        0x48, 0x8D, 0x4C, 0x24, 0x20, 0xFF, 0xD0,              // lea rcx, [rsp + 0x20]; call rax
        0x48, 0x89, 0xF1, 0x89, 0xFA,                          // mov rcx, rsi; mov edx, edi
        0x48, 0x81, 0xC4, 0x88, 0x00, 0x00, 0x00, 0x5F, 0x5E,  // add rsp, 0x88; pop rdi; pop rsi
    };
    size_t n = sizeof kHead;
    memcpy(page, kHead, n);
    memcpy(page + n, sig, 6);
    n += 6;
    static const uint8_t kJump[] = {0xFF, 0x25, 0x00, 0x00, 0x00, 0x00};  // jmp [the eight bytes after it]
    memcpy(page + n, kJump, sizeof kJump);
    n += sizeof kJump;
    const uint64_t on = g_base + rva + 6;
    memcpy(page + n, &on, 8);
    // How to walk the stack through it, for whoever handles a fault below.
    static const uint8_t kUnwind[] = {0x01, 0x09, 0x04, 0x00, 0x09, 0x01, 0x11, 0x00, 0x02, 0x70, 0x01, 0x60};
    memcpy(page + 0x300, kUnwind, sizeof kUnwind);
    auto* row = reinterpret_cast<RUNTIME_FUNCTION*>(page + 0x340);
    row->BeginAddress = 0;
    row->EndAddress = DWORD(sizeof kHead);
    row->UnwindData = 0x300;
    RtlAddFunctionTable(row, 1, DWORD64(page));
    w.ask = reinterpret_cast<std::atomic<uint64_t>*>(page + 0x200);
    w.ask->store(uint64_t(reinterpret_cast<void*>(ask)));
    w.hook = install(ksModule(), reinterpret_cast<void*>(g_base + rva), page, &w.unused, sig, int(sigLen));
    if (!w.hook) w.ask->store(0);
    return w.hook != 0;
}
void lift(Way& w) {
    if (w.ask) w.ask->store(0);
    if (w.hook) if (const auto remove = host<BOOL (*)(int)>("hookRemove")) remove(w.hook);
    w.hook = 0;
}

uint64_t threadOf(uint32_t id) {
    uint16_t n = 0;
    uint64_t list = 0;
    if (!id || !readMem(g_base + kThreadCount, &n, 2) || !readMem(g_base + kThreads, &list, 8) || !list) return 0;
    for (uint32_t i = 0; i < n; ++i) {
        uint64_t t = 0;
        uint32_t have = 0;
        if (readMem(list + i * 8ull, &t, 8) && t && readMem(t + kThreadId, &have, 4) && have == id) return t;
    }
    return 0;
}
// Whether ViceHook's thread is known, and both hooks that keep it going are in.
bool holdThread() {
    int64_t id = 0;
    if (!callInt(kNatThisThread, nullptr, 0, &id) || !id) return false;
    if (uint32_t(id) != g_threadId || !g_thread) {
        g_thread = 0;
        g_threadId = uint32_t(id);
        g_thread = threadOf(g_threadId);
        int64_t name = 0;
        g_threadScript = callInt(kNatScriptName, nullptr, 0, &name) ? uint32_t(name) : 0;
    }
    return g_thread != 0 && g_turnWay.hook && g_stepWay.hook;
}

// ---- The end behind the end -----------------------------------------------------------------
std::atomic<double> g_limitAt{0};    // realMs() at which the pause we opened is over; 0: none
std::atomic<int> g_forced{0};        // what the presenting thread did: 1 woke the script thread, 2 ended the pause
int g_presentId = 0;

void endByWriting() {
    put(g_base + kUserAsk, 0);
    put(g_base + kScriptResumeAsk, 1);
    put(g_base + kReasons, 0);
}
// On the thread that presents: the picture goes on in a pause, whatever happened to the scripts.
void onPresent(const VhPresent*, void*) {
    const double limit = g_limitAt;
    if (!limit || !g_base) return;
    const double late = realMs() - limit;
    if (late < 1500 || !readNow().any()) return;
    if (const uint64_t t = g_thread) {
        uint32_t id = 0;
        if (readMem(t + kThreadId, &id, 4) && id == g_threadId) put(t + kThreadHeld, 0);
    }
    if (g_forced < 1) g_forced = 1;
    if (late < 8000) return;
    endByWriting();
    g_forced = 2;
}

// ---- Dialogs --------------------------------------------------------------------------------
struct Button { int slot; uint32_t label; std::string text; };
struct Dialog {
    uint64_t handle = 0;
    std::string heading, text;
    std::vector<Button> buttons;
};
struct Seen {
    double firstAt = 0, pressedAt = 0;
    int presses = 0, slot = -1;  // slot: the button that was decided on, pressed again when the page did not go
    std::string chose, by;
    bool reported = false;
    Json said;
};
std::map<uint64_t, Seen> g_seen;
std::deque<Json> g_answered;       // the last ones that were answered, oldest first
std::vector<Dialog> g_dialogs;     // up in this frame

std::string label(uint32_t hash) {
    static const auto get = host<int (*)(uint32_t, char*, int)>("textLabelGet");
    char b[1024] = "";
    if (!hash || !get) return {};
    get(hash, b, sizeof b);
    return b;
}
std::string textAt(uint64_t p) {
    std::string s;
    char c = 0;
    while (p && s.size() < 2000 && readMem(p + s.size(), &c, 1) && c) s += c;
    return s;
}
std::vector<Dialog> readDialogs() {
    std::vector<Dialog> out;
    uint64_t mgr = 0, table = 0;
    uint32_t n = 0;
    if (!g_base || !readMem(g_base + kAlertManager, &mgr, 8) || !mgr || !readMem(mgr + 0x14, &n, 4) || !n || n > 64 ||
        !readMem(mgr + 0x18, &table, 8) || !table)
        return out;
    for (uint32_t i = 0; i < n; ++i) {
        uint8_t e[kPageSize];
        if (!readMem(table + i * kPageSize, e, sizeof e)) break;
        Dialog d;
        uint64_t body = 0, more = 0;
        uint32_t head = 0, sub = 0, buttons[5];
        memcpy(&d.handle, e, 8);
        memcpy(&body, e + 0x08, 8);
        memcpy(&more, e + 0x10, 8);
        memcpy(&head, e + 0x2C, 4);
        memcpy(&sub, e + 0x30, 4);
        memcpy(buttons, e + 0x34, sizeof buttons);
        d.heading = label(head);
        for (const std::string& s : {textAt(body), label(sub), textAt(more)})
            if (!s.empty()) d.text += (d.text.empty() ? "" : "\n") + s;
        for (int k = 0; k < 4; ++k)
            if (buttons[k]) d.buttons.push_back({k, buttons[k], label(buttons[k])});
        out.push_back(std::move(d));
    }
    return out;
}
Json dialogJson(const Dialog& d) {
    Json b = Json::array();
    for (const Button& k : d.buttons) b.push(Json::object().set("text", k.text).set("pad", kPadName[k.slot]).set("label", hex32(k.label)));
    return Json::object().set("id", hex(d.handle)).set("heading", d.heading).set("text", d.text).set("buttons", std::move(b));
}
std::string plain(const std::string& s) {  // letters and digits, lower case: "Couldn't" and "couldn t" are one
    std::string o;
    for (unsigned char c : s) {
        if (c >= 'A' && c <= 'Z') c = static_cast<unsigned char>(c - 'A' + 'a');
        if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c >= 0x80) o += static_cast<char>(c);
        else if (!o.empty() && o.back() != ' ' && c != '\'') o += ' ';
    }
    while (!o.empty() && o.back() == ' ') o.pop_back();
    return o;
}
// What a button does, by the label the game names it with ("IB_GOT_IT"): that is the same in every language, its text is not.
// Only the page of a plugin has labels of its own; there the words are looked at, in the language plugins are written in.
enum class Does { unknown, nothing, onward, something };
Does does(const Dialog& d, const Button& b) {
    static const char* const kNothing[] = {"IB_GOT_IT", "IB_NO", "IB_BACK", "IB_CANCEL", "IB_DISMISS", "IB_NOT_NOW", "IB_DECLINE"};
    static const char* const kOnward[] = {"IB_OK", "IB_CONTINUE"};  // harmless as long as the others are not
    static const char* const kSomething[] = {"IB_YES", "IB_RETRY", "IB_QUIT", "IB_EXIT", "IB_RESTART", "IB_LOAD", "IB_DELETE", "IB_OVERWRITE", "IB_BUY",
                                             "IB_ACCEPT", "IB_CONFIRM", "IB_SELECT", "IB_SKIP", "IB_SAVE", "IB_SETTINGS", "IB_OPEN"};
    // Without a known name: Retry, Load Game, New Game, Overwrite, Turn Autosave Off, Sign Up / Sign In.
    static const uint32_t kMore[] = {0xE81EDC2C, 0xE2D8D4D7, 0x9E2C13C2, 0x2424E255, 0x7874968E, 0xC25CCF4E};
    const auto named = [&](const auto& list) { return std::any_of(std::begin(list), std::end(list), [&](const char* n) { return joaat(n) == b.label; }); };
    if (named(kNothing)) return Does::nothing;
    if (named(kOnward)) return Does::onward;
    if (named(kSomething) || std::find(std::begin(kMore), std::end(kMore), b.label) != std::end(kMore)) return Does::something;
    if (d.handle >> 40 != 0x564841) return Does::unknown;  // "VHA": ViceHook opened it, for a plugin
    static const char* const kNoWords[] = {"back", "cancel", "no", "close", "dismiss", "not now", "later", "go back", "return", "got it", "understood"};
    static const char* const kOnWords[] = {"ok", "okay", "continue"};
    static const char* const kDoWords[] = {"retry", "try", "again", "quit", "exit", "leave", "restart", "load", "reload", "delete", "erase", "remove", "overwrite", "reset", "buy", "purchase", "store", "pay", "sign", "yes"};
    const std::string t = plain(b.text), words = " " + t + " ";
    const auto is = [&](const char* w) { return t == w; };
    if (std::any_of(std::begin(kNoWords), std::end(kNoWords), is)) return Does::nothing;
    if (std::any_of(std::begin(kOnWords), std::end(kOnWords), is)) return Does::onward;
    return std::any_of(std::begin(kDoWords), std::end(kDoWords), [&](const char* w) { return words.find(" " + std::string(w) + " ") != std::string::npos; }) ? Does::something : Does::unknown;
}
// The button that changes nothing. OK and Continue count when every other button is known to do something. A button nobody
// knows is never pressed, not even when it is the only one. -1: a person has to choose.
int safeChoice(const Dialog& d) {
    int found = -1, onward = -1, unknown = 0;
    for (size_t i = 0; i < d.buttons.size(); ++i) {
        const Does what = does(d, d.buttons[i]);
        if (what == Does::unknown) ++unknown;
        int* const place = what == Does::nothing ? &found : what == Does::onward ? &onward : nullptr;
        if (!place) continue;
        if (*place >= 0) return -1;  // two that would do: not clear which
        *place = int(i);
    }
    if (found >= 0) return found;
    return unknown ? -1 : onward;
}
int tell(uint64_t object, uint64_t fn, void* event) {
    __try {
        if (object) reinterpret_cast<void (*)(uint64_t, void*)>(fn)(object, event);
        else reinterpret_cast<void (*)(void*)>(fn)(event);
        return 1;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
// The press as the game's own input makes it: the event, sent to everyone who listens for it. Each listener looks at the
// page's handle and lets those of others be. An entry of the list is { object or none, function }. Script thread only.
int sendPress(uint64_t handle, uint32_t pad) {
    struct Listener { uint64_t object, fn, next, prev; };
    uint64_t bus = 0, table = 0, entry = 0, yes = 0;
    uint32_t n = 0;
    if (!readMem(g_base + kVtPress, &yes, 8) || yes != g_base + adr::press_class_first || !readMem(g_base + kVtPressBody, &yes, 8) || yes != g_base + adr::press_body_class_first) return 0;
    if (!readMem(g_base + kEventBus, &bus, 8) || !bus || !readMem(bus + 0x20, &table, 8) || !table || !readMem(bus + 0x28, &n, 4) || !n || n > 4096) return 0;
    if (!readMem(table + (kPressClass % n) * 8ull, &entry, 8)) return 0;
    std::vector<Listener> all;  // copied first: who takes the press leaves the list
    for (int hops = 0; entry && hops < 64; ++hops) {
        uint32_t id = 0;
        if (!readMem(entry, &id, 4)) return 0;
        if (id != kPressClass) { if (!readMem(entry + 0x28, &entry, 8)) return 0; continue; }
        uint64_t at = 0;
        if (!readMem(entry + 8, &at, 8)) return 0;
        while (at && all.size() < 64) {
            Listener l{};
            if (!readMem(at, &l, sizeof l)) return 0;
            if (l.fn > g_base && l.fn < g_base + codeEnd()) all.push_back(l);
            at = l.next;
        }
        break;
    }
    struct Body { uint64_t vt, page; uint32_t button, pad; uint64_t more[2]; } body{g_base + kVtPressBody, handle, pad, 0, {}};
    struct Event { uint64_t vt, a, b; Body* body; uint64_t more[8]; } event{g_base + kVtPress, 0, 0, &body, {}};
    int told = 0;
    for (const Listener& l : all) told += tell(l.object, l.fn, &event);
    return told;
}
// The page's own function, for the case that the event reached nobody.
bool pressButton(uint64_t handle, uint32_t pad) {
    uint64_t mgr = 0;
    if (!readMem(g_base + kAlertManager, &mgr, 8) || !mgr) return false;
    struct { uint64_t none, page; uint32_t button, pad; } press{0, handle, pad, 0};
    __try {
        reinterpret_cast<void (*)(void*, void*)>(g_base + kAlertButton)(reinterpret_cast<void*>(mgr), &press);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
bool pageUp(uint64_t handle) {
    for (const Dialog& d : readDialogs()) if (d.handle == handle) return true;
    return false;
}
constexpr int kPresses = 3;
bool answer(const Dialog& d, int which, const char* by) {
    Seen& s = g_seen[d.handle];
    if (which < 0 || which >= int(d.buttons.size()) || s.presses >= kPresses) return false;
    if (s.pressedAt && realMs() - s.pressedAt < 700) return true;  // the game gets a moment to take it up
    s.slot = which;
    const Button& b = d.buttons[size_t(which)];
    s.pressedAt = realMs();
    ++s.presses;
    s.chose = b.text.empty() ? kPadName[b.slot] : b.text;
    s.by = by;
    s.said = dialogJson(d);
    journalWrite("#", 0, "dialog \"" + d.heading + "\": \"" + d.text.substr(0, 200) + "\" pressed \"" + s.chose + "\" by " + by + (s.presses > 1 ? ", try " + std::to_string(s.presses) : ""));
    const int told = s.presses == 2 ? 0 : sendPress(d.handle, kPadButton[b.slot]);
    if (told && !pageUp(d.handle)) return true;
    if (!told) pressButton(d.handle, kPadButton[b.slot]);
    return true;
}

// ---- Policy, and ending a pause -------------------------------------------------------------
bool g_autoDialogs = true;
double g_autoAfterMs = 800, g_menuAfterMs = 0;
// What a client set itself, and nothing else: what it left alone is not its own. The policy in force is worked out from the
// clients that are there, each thing by itself: who said it last wins, and what nobody there said is as it starts.
struct Said {
    int conn = 0;
    uint64_t gen = 0;
    std::optional<bool> dialogs, serve;
    std::optional<double> afterMs, menuAfterMs, savePatienceMs;
    std::optional<int> saveFrames;
};
std::vector<Said> g_said;
// ---- The game's own saves -------------------------------------------------------------------
// What the writer is doing, and its patience: while it waits for memory, its last frame is moved on, for at most
// g_savePatienceMs. The save is then written a little later instead of not at all. Nothing of the save itself is touched.
double g_savePatienceMs = 60000;
int g_saveFrames = 0;  // for a test: how many frames the writer gets at first, instead of the game's 100. 0: as the game does it
struct Saving {
    bool known = false;
    uint32_t step = kSaveIdle;
    double began = 0, waitFrom = 0;
    uint32_t waitFrame = 0, moved = 0;              // moved: how often the last frame was, in this save
    uint32_t waits = 0, waitedFrames = 0;           // waits longer than the game's own patience, and the longest
    uint32_t done = 0, failed = 0;
    Json last;
} g_saving;
template <class T> bool peek(uint64_t at, T& out) {
    __try { out = *reinterpret_cast<const volatile T*>(at); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
bool poke(uint64_t at, uint32_t v) {
    __try { *reinterpret_cast<volatile uint32_t*>(at) = v; return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
// { ?, handle +4, last frame +8, memory +0x10, size +0x18, total +0x20, by the streamer +0x24 }
void lendPatience(uint64_t request, double now) {
    uint32_t last = 0, frame = 0;
    uint64_t memory = 0;
    uint8_t streamed = 0;
    if (!request || !peek(request + 0x24, streamed) || streamed != 1 || !peek(request + 0x10, memory) || memory) return;
    if (!peek(request + 8, last) || !peek(g_base + kStreamFrame, frame) || !last) return;
    if (!g_saving.waitFrom) {
        g_saving.waitFrom = now;
        g_saving.waitFrame = frame;
        if (g_saveFrames > 0) { poke(request + 8, frame + uint32_t(g_saveFrames)); return; }
    }
    g_saving.waitedFrames = std::max(g_saving.waitedFrames, frame - g_saving.waitFrame);
    // Only a last frame as the game sets it, and not one that has passed.
    if (last < frame || last - frame > kSaveFrames || last - frame > kSaveFrames / 2) return;
    if (now - g_saving.waitFrom >= g_savePatienceMs) return;
    if (poke(request + 8, frame + kSaveFrames)) ++g_saving.moved;
}
void savingFrame(double now) {
    if (!g_saving.known) return;
    uint32_t step = 0;
    if (!peek(g_base + kSaveStep, step)) return;
    Saving& s = g_saving;
    const bool idle = step == 0 || step >= kSaveIdle, was = s.step == 0 || s.step >= kSaveIdle;
    if (step != s.step) {
        if (was && !idle) { s.began = now; s.moved = s.waitedFrames = 0; }
        s.waitFrom = 0;
        const auto bad = [](uint32_t at) { return at == kSaveFailed || at == kSaveFailedQuiet || at == kSaveAsks; };
        bool failed = bad(step) && !bad(s.step);
        const bool ended = idle && !was && !bad(s.step);
        if (failed || ended) {
            uint32_t reason = 0, kind = 0, result = 0;
            if (ended && peek(g_base + kSaveResult, result) && result) failed = true;
            // The step that asks the player has written over the reason.
            if (step != kSaveAsks) peek(g_base + kSaveReason, reason);
            peek(g_base + kSaveKind, kind);
            s.last = Json::object().set("saved", !failed).set("autosave", kind == 6).set("tookMs", std::floor(now - s.began)).set("clockMs", std::floor(now))
                         .set("waitedFrames", double(s.waitedFrames)).set("patienceLent", double(s.moved));
            if (failed) s.last.set("step", double(s.step)).set("reason", double(reason));
            if (failed) ++s.failed; else ++s.done;
            if (s.moved) ++s.waits;
            if (failed || s.moved)
                journalWrite("#", 0, std::string(failed ? "the game's save failed" : "the game's save was written") + " after " + std::to_string(int(now - s.began)) + " ms (step " +
                                         std::to_string(s.step) + ", reason " + std::to_string(failed ? reason : 0) + ", waited " + std::to_string(s.waitedFrames) + " frames for memory, last frame moved " + std::to_string(s.moved) + " times)");
        }
        s.step = step;
    }
    if (step == 7) {
        uint64_t object = 0;
        if (peek(g_base + kSaveObject, object) && object) lendPatience(object + 0x30, now);
    } else if (step == 10) lendPatience(g_base + kSaveBuffer, now);
}
Json savingJson() {
    const Saving& s = g_saving;
    if (!s.known) return Json();
    return Json::object().set("writing", s.step != 0 && s.step < kSaveIdle).set("step", double(s.step)).set("written", double(s.done)).set("failed", double(s.failed))
        .set("savedByWaiting", double(s.waits)).set("patienceS", g_savePatienceMs / 1000.0).set("last", s.last);
}

struct Closing {
    bool on = false, script = false;
    double since = 0, until = 0;
    std::string control;  // the only one to press; "" for the usual order
    int frame = 0;
} g_closing;

bool g_paused = false, g_ready = false;
double g_since = 0;
Now g_now;
std::string g_openedAs;  // the pause we opened: "menu" or "freeze"

void press(const char* control) {
    uint64_t a[3] = {0, joaat(control), fCell(1.0f)};
    callVoid(kNatSetControl, a, 3);
}
void startClosing(double ms, bool script) {
    if (!g_closing.on) g_closing = Closing{};
    g_closing.on = true;
    g_closing.script |= script;
    if (!g_closing.since) g_closing.since = realMs();
    g_closing.until = realMs() + ms;
}
// One frame of leaving: a dialog is answered first, then the menu is backed out of as a pad would.
void closeFrame() {
    if (!g_paused || realMs() > g_closing.until) { g_closing = Closing{}; return; }
    if (!g_dialogs.empty()) return;  // pauseFrame answers it
    if (g_now.script && g_closing.script) {
        const uint64_t off = 0;
        callVoid(kNatSetPaused, &off, 1);
    }
    if (!g_now.reasons) return;
    const int at = g_closing.frame++, round = at / 12;
    if (at % 12 >= 4) return;  // down for four frames, up for eight
    if (!g_closing.control.empty()) press(g_closing.control.c_str());
    else press(round % 4 == 3 ? "INPUT_FRONTEND_PAUSE" : "INPUT_FRONTEND_CANCEL");
}

bool init() {
    static bool tried = false;
    if (tried) return g_base != 0;
    tried = true;
    if (simAdapter()) { g_why = "the simulator has no pause"; return false; }
    if (!buildKnows(GamePart::pause, &g_why)) return false;
    g_base = gameBaseAddr();
    g_viceHook = GetModuleHandleW(L"ViceHook.dll");
    g_systemFrame = *reinterpret_cast<const volatile uint32_t*>(g_base + kSystemClock + 4);
    g_saving.known = buildKnows(GamePart::autosave);
    const auto install = host<int (*)(HMODULE, void*, void*, void**, const void*, int)>("hookInstall");
    if (install)
        g_frameHook = install(ksModule(), reinterpret_cast<void*>(g_base + kFrameCountNative), reinterpret_cast<void*>(&hkFrameCount),
                              reinterpret_cast<void**>(&g_frameCount), kSigFrameCount, int(sizeof kSigFrameCount));
    if (g_frameHook && checkSig(kThisThreadNative + 6, kSigThisThread, sizeof kSigThisThread) && checkSig(kPlayerPedNative + 7, kSigPlayerPed, sizeof kSigPlayerPed) &&
        lay(g_stepWay, kThreadStep, kSigStep, sizeof kSigStep, askStep))
        lay(g_turnWay, kThreadTurn, kSigTurn, sizeof kSigTurn, askTurn);
    if (!g_turnWay.hook) g_why = install ? "ViceHook could not hook the frame count or the script threads' turns" : "this ViceHook has no hookInstall (a newer one has it)";
    return true;
}
bool ensureBackstop() {
    if (g_presentId) return true;
    if (const auto reg = host<int (*)(VhPresentFn, void*)>("presentRegister")) g_presentId = reg(onPresent, nullptr);
    return g_presentId != 0;
}
void dropBackstop() {
    if (!g_presentId) return;
    if (const auto un = host<BOOL (*)(int)>("presentUnregister")) un(g_presentId);
    g_presentId = 0;
}

std::string whyNow(const Now& n) {
    if (!g_dialogs.empty()) {
        const Dialog& d = g_dialogs.front();
        const std::string& t = d.heading.empty() ? d.text : d.heading;
        return "a dialog (\"" + t.substr(0, 120) + "\")";
    }
    // The same bytes are set for a moment when the game pauses itself (a page, a load): only the menu we opened is known.
    if (n.reasons) return g_openedAs == "menu" ? "the pause menu" : "the game itself (its pause menu, a page of its own, or loading)";
    if (n.script) return g_openedAs == "freeze" ? "game.pause({ freeze: true })" : "one of the game's own screens";
    if (n.user) return "the console's own pause";
    return "";
}

Json statusValue() {
    Json up = Json::array(), done = Json::array();
    for (const Dialog& d : readDialogs()) {
        const int safe = safeChoice(d);
        up.push(dialogJson(d).set("safe", safe >= 0 ? Json(d.buttons[size_t(safe)].text) : Json()));
    }
    for (const Json& j : g_answered) done.push(j);
    const Now n = readNow();
    Json v = pauseJson();
    v.set("dialogs", std::move(up)).set("answered", std::move(done));
    v.set("policy", Json::object().set("dialogs", g_autoDialogs ? "dismiss" : "leave").set("afterMs", g_autoAfterMs).set("menuAfterS", g_menuAfterMs / 1000.0).set("serve", g_serve.load()).set("savePatienceS", g_savePatienceMs / 1000.0));
    v.set("saving", savingJson());
    v.set("serving", Json::object().set("ready", g_ready).set("frameCount", g_frameHook != 0).set("thread", double(g_threadId)).set("script", hex32(g_threadScript))
                         .set("framesInPauses", double(g_extra.load())).set("turns", double(g_turns.load())).set("steps", double(g_steps.load()))
                         .set("asked", double(g_asked.load())).set("notCurrent", double(g_notCurrent.load())).set("why", g_why));
    v.set("flags", Json::object().set("reasons", double(n.reasons)).set("script", n.script).set("user", n.user));
    v.set("stoodStillMs", std::floor(realMs() - nowMs())).set("forced", g_forced.load());
    v.set("closesInS", g_limitAt ? Json(std::round((g_limitAt - realMs()) / 100.0) / 10.0) : Json());
    return v;
}
constexpr const char* kMethod = "the game's own pause bytes, dialog table and script thread";

Json opStatus(const Json&, int, uint64_t, std::string&) {
    if (!g_base) return envelope("unsupported", kProvider, "", Json::object().set("paused", false), {}, {}, g_why);
    return envelope("verified", kProvider, "", statusValue(), Json::object().set("method", kMethod));
}

// Oldest word first, so the last one stands.
void takeUp() {
    g_autoDialogs = true; g_serve = true; g_autoAfterMs = 800; g_menuAfterMs = 0; g_savePatienceMs = 60000; g_saveFrames = 0;
    for (const Said& s : g_said) {
        if (s.dialogs) g_autoDialogs = *s.dialogs;
        if (s.serve) g_serve = *s.serve;
        if (s.afterMs) g_autoAfterMs = *s.afterMs;
        if (s.menuAfterMs) g_menuAfterMs = *s.menuAfterMs;
        if (s.savePatienceMs) g_savePatienceMs = *s.savePatienceMs;
        if (s.saveFrames) g_saveFrames = *s.saveFrames;
    }
}
void clientLeft(int connId, uint64_t connGen) {
    g_said.erase(std::remove_if(g_said.begin(), g_said.end(), [&](const Said& s) { return s.conn == connId && s.gen == connGen; }), g_said.end());
    takeUp();
}
Json opPolicy(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const std::string d = req.str("dialogs");
    if (!d.empty() && d != "dismiss" && d != "leave") { err = "pause.policy: dialogs is \"dismiss\" or \"leave\""; return {}; }
    if (!g_base) return envelope("unsupported", kProvider, "", {}, {}, {}, g_why);
    // A new entry for each word, at the end: that keeps the order of who said what last, for each thing by itself.
    Said now;
    now.conn = connId;
    now.gen = connGen;
    if (!d.empty()) now.dialogs = d == "dismiss";
    if (req.has("serve")) now.serve = req.boolean("serve", true);
    if (req.has("afterMs")) now.afterMs = std::clamp(req.num("afterMs", 800), 0.0, 60000.0);
    if (req.has("menuAfterS")) now.menuAfterMs = std::clamp(req.num("menuAfterS", 0), 0.0, 3600.0) * 1000.0;
    if (req.has("savePatienceS")) now.savePatienceMs = std::clamp(req.num("savePatienceS", 60), 0.0, 600.0) * 1000.0;
    if (req.has("saveFrames")) now.saveFrames = int(std::clamp(req.num("saveFrames", 0), 0.0, 100.0));
    for (Said& s : g_said) {  // its earlier word about the same thing goes
        if (s.conn != connId || s.gen != connGen) continue;
        if (now.dialogs) s.dialogs.reset();
        if (now.serve) s.serve.reset();
        if (now.afterMs) s.afterMs.reset();
        if (now.menuAfterMs) s.menuAfterMs.reset();
        if (now.savePatienceMs) s.savePatienceMs.reset();
        if (now.saveFrames) s.saveFrames.reset();
    }
    g_said.push_back(now);
    g_said.erase(std::remove_if(g_said.begin(), g_said.end(), [](const Said& s) { return !s.dialogs && !s.serve && !s.afterMs && !s.menuAfterMs && !s.savePatienceMs && !s.saveFrames; }), g_said.end());
    takeUp();
    return envelope("verified", kProvider, "", statusValue(), Json::object().set("method", "read back"));
}

// { how?: "menu" | "freeze", seconds?: 10 }
Json opOpen(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const double seconds = req.num("seconds", 10);
    const std::string how = req.str("how", "menu");
    if (!(seconds >= 1 && seconds <= 120)) { err = "pause.open: seconds is 1 to 120"; return {}; }
    if (how != "menu" && how != "freeze") { err = "pause.open: how is \"menu\" or \"freeze\""; return {}; }
    if (!g_base) return envelope("unsupported", kProvider, "", {}, {}, {}, g_why);
    if (g_paused) return envelope("refused", kProvider, "", statusValue(), {}, {}, "the game is paused already");
    if (!g_ready) return envelope("refused", kProvider, "", statusValue(), {}, {}, "nothing would answer during the pause, so it could not be ended: " + g_why);
    if (!ensureBackstop()) return envelope("refused", kProvider, "", {}, {}, {}, "no second way to end the pause (ViceHook's present callback), so none is opened");
    AsyncOp op;
    op.op = "pause.open";
    op.provider = kProvider;
    op.target = how;
    op.connId = connId;
    op.connGen = connGen;
    op.step = [how, seconds, began = realMs(), frame = 0](AsyncOp& self, double) mutable {
        if (g_paused) {
            // The menu takes a moment to stand; its first page is what a picture should show.
            if (realMs() - g_since < 300) return false;
            return finishOperation(self, envelope("verified", kProvider, how, statusValue(), Json::object().set("method", kMethod)));
        }
        if (realMs() - began > 5000) {
            g_limitAt = 0;
            g_openedAs.clear();
            return finishOperation(self, envelope("failed", kProvider, how, {}, {}, {}, "the game did not pause within 5 s (it takes none in a cutscene, on the phone, or while it loads)"));
        }
        if (!frame) { g_openedAs = how; g_forced = 0; g_limitAt = realMs() + seconds * 1000.0; }
        if (how == "freeze") {
            const uint64_t on = 1;
            if (!frame) callVoid(kNatSetPaused, &on, 1);
        } else if (frame % 40 < 4) press("INPUT_FRONTEND_PAUSE");
        ++frame;
        return false;
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

// { choose?: a button's text, control?: the only control to press, force?: end it by writing, ms?: 8000 }
Json opEnd(const Json& req, int connId, uint64_t connGen, std::string& err) {
    if (!g_base) return envelope("unsupported", kProvider, "", {}, {}, {}, g_why);
    const double ms = std::clamp(req.num("ms", 8000), 500.0, 60000.0);
    const std::string choose = req.str("choose"), control = req.str("control");
    if (!g_paused && g_dialogs.empty()) return envelope("verified", kProvider, "", Json::object().set("was", Json()).set("paused", false), Json::object().set("method", kMethod), {}, "the game is not paused");
    const std::string was = pauseWhy();
    if (!g_dialogs.empty()) {
        const Dialog& d = g_dialogs.front();
        int which = -1;
        if (!choose.empty()) {
            for (size_t i = 0; i < d.buttons.size(); ++i)
                if (plain(d.buttons[i].text) == plain(choose)) which = int(i);
            if (which < 0) { err = "pause.end: the dialog has no button \"" + choose + "\""; return {}; }
        } else which = safeChoice(d);
        if (which < 0)
            return envelope("refused", kProvider, "", statusValue(), {}, {}, "none of its buttons is clearly the one that changes nothing: name it with choose");
        answer(d, which, "call");
    }
    if (req.boolean("force", false)) endByWriting();
    startClosing(ms, true);
    g_closing.control = control;
    AsyncOp op;
    op.op = "pause.end";
    op.provider = kProvider;
    op.target = was;
    op.connId = connId;
    op.connGen = connGen;
    op.step = [was, began = realMs(), ms, answered = g_answered.size()](AsyncOp& self, double) {
        const bool over = !g_paused && g_dialogs.empty();
        if (!over && realMs() - began < ms) return false;
        Json v = statusValue();
        v.set("was", was).set("tookMs", std::floor(realMs() - began));
        return finishOperation(self, envelope(over ? "verified" : "failed", kProvider, was, std::move(v), Json::object().set("method", kMethod), {},
                                              over ? "" : !g_dialogs.empty() ? "the dialog is still up: the game did not take the press" : "still paused after " + std::to_string(int(ms / 1000)) + " s"));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

// ---- A dialog of our own on the game's page, for a moment -----------------------------------
struct Own { int id = 0; double until = 0; } g_own;
void dropOwn() {
    if (!g_own.id) return;
    if (const auto close = host<BOOL (*)(int)>("alertClose")) close(g_own.id);
    g_own = Own{};
}
// { heading, text, buttons?: ["Back"], seconds?: 10 }
Json opDialog(const Json& req, int, uint64_t, std::string& err) {
    const auto open = host<int (*)(const char*, const char*, const char*)>("alertOpen");
    const std::string heading = req.str("heading"), text = req.str("text");
    const double seconds = req.num("seconds", 10);
    if (heading.empty() || text.empty()) { err = "pause.dialog: heading and text"; return {}; }
    if (!(seconds >= 1 && seconds <= 120)) { err = "pause.dialog: seconds is 1 to 120"; return {}; }
    if (!g_base || !open) return envelope("unsupported", kProvider, "", {}, {}, {}, g_base ? "this ViceHook opens no page (0.29.2 or newer does)" : g_why);
    if (!g_ready || !ensureBackstop()) return envelope("refused", kProvider, "", statusValue(), {}, {}, "nothing would answer while the page is up: " + g_why);
    std::string buttons;
    if (const Json* b = req.get("buttons"))
        for (const Json& x : b->a) if (x.isStr()) buttons += (buttons.empty() ? "" : "\n") + x.s;
    dropOwn();
    g_forced = 0;
    g_limitAt = realMs() + seconds * 1000.0;
    g_own = {open(heading.c_str(), text.c_str(), buttons.empty() ? nullptr : buttons.c_str()), realMs() + seconds * 1000.0};
    if (!g_own.id) { g_limitAt = 0; return envelope("failed", kProvider, "", {}, {}, {}, "the game took no page (ViceHook.log says why)"); }
    g_dialogs = readDialogs();
    return envelope(g_dialogs.empty() ? "dispatched" : "verified", kProvider, heading, statusValue(), Json::object().set("method", "read from the game's dialog table"));
}

const OpModule kPause{kProvider, nullptr, {
    {"pause.status", opStatus, "", "the game's own pause bytes and dialog table"},
    {"pause.policy", opPolicy, "dialogs?: dismiss | leave; afterMs?; menuAfterS?: 0 leaves the menu; serve?: bool; savePatienceS?; saveFrames?: for a test", "read back"},
    {"pause.open", opOpen, "how?: menu | freeze; seconds?: 10 (1..120), then it is closed", "the pause bytes", true},
    {"pause.end", opEnd, "choose?: a dialog's button; ms?: 8000; force?: bool", "the pause bytes and the dialog table", true},
    {"pause.dialog", opDialog, "heading; text; buttons?: texts; seconds?: 10", "the dialog table"},
}, {nullptr, clientLeft, nullptr}};

}  // namespace

bool pausedNow() { return g_paused; }
std::string pauseWhy() { return whyNow(g_now); }
Json pauseJson() {
    Json v = Json::object().set("paused", g_paused);
    if (g_paused) v.set("why", pauseWhy()).set("forMs", std::floor(realMs() - g_since));
    return v;
}

static int g_clients = 0;
int clientsNow() { return g_clients; }

bool pauseFrame(int clients) {
    g_clients = clients;
    if (!init()) return false;
    const Now n = readNow();
    const bool was = g_paused;
    g_paused = n.any();
    g_now = n;
    if (g_paused && !was) g_since = realMs();
    static uint64_t frames = 0;
    // A thread that ends takes ViceHook to another one: looked at four times a second, and while paused every frame.
    if (g_serve && (g_paused || frames++ % 5 == 0)) g_ready = holdThread() && g_frameHook;
    g_dialogs = readDialogs();

    const double now = realMs();
    savingFrame(now);
    for (const Dialog& d : g_dialogs) {
        Seen& s = g_seen[d.handle];
        if (!s.firstAt) s.firstAt = now;
        const bool asked = g_closing.on || (s.presses && s.by == "call");
        if ((asked || (g_autoDialogs && clients > 0)) && now - s.firstAt >= (asked ? 0 : g_autoAfterMs))
            answer(d, s.slot >= 0 ? s.slot : safeChoice(d), asked ? "call" : "policy");
    }
    for (auto it = g_seen.begin(); it != g_seen.end();) {
        const bool up = std::any_of(g_dialogs.begin(), g_dialogs.end(), [&](const Dialog& d) { return d.handle == it->first; });
        if (up) { ++it; continue; }
        if (it->second.presses) {
            it->second.said.set("chose", it->second.chose).set("by", it->second.by).set("presses", it->second.presses)
                .set("upForMs", std::floor(now - it->second.firstAt)).set("clockMs", std::floor(now)).set("state", "verified");
            journalWrite("#", 0, "dialog gone: \"" + it->second.chose + "\" by " + it->second.by + " after " + std::to_string(it->second.presses) + " press(es)");
            g_answered.push_back(std::move(it->second.said));
            if (g_answered.size() > 16) g_answered.pop_front();
        }
        it = g_seen.erase(it);
    }
    if (g_own.id && (now > g_own.until || g_dialogs.empty())) dropOwn();

    if (g_paused) {
        renewSaveHold();
        if (g_limitAt && now >= g_limitAt) startClosing(6000, true);
        if (g_menuAfterMs && g_dialogs.empty() && g_now.reasons && clients > 0 && now - g_since > g_menuAfterMs) startClosing(6000, false);
    } else if (g_dialogs.empty()) {
        if (was) {
            if (g_forced) journalWrite("#", 0, g_forced > 1 ? "the pause was ended from the presenting thread" : "the script thread was woken from the presenting thread");
            g_openedAs.clear();
            g_limitAt = 0;
            dropBackstop();
        } else if (g_limitAt && (g_openedAs.empty() || now > g_limitAt)) { g_limitAt = 0; dropBackstop(); }  // its page is gone already
    }
    if (g_closing.on) closeFrame();
    return g_paused;
}

void pauseShutdown() {
    if (!g_base) return;
    dropOwn();
    if (g_paused && !g_openedAs.empty()) endByWriting();
    g_limitAt = 0;
    dropBackstop();
    lift(g_turnWay);
    lift(g_stepWay);
    if (g_frameHook) if (const auto remove = host<BOOL (*)(int)>("hookRemove")) remove(g_frameHook);
    g_frameHook = 0;
    g_thread = 0;
    g_ready = false;
}

}  // namespace ks
