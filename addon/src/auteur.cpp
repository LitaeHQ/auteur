// Auteur - the in-game half of the agent bridge.
//
// A ViceHook plugin with a script fiber of its own. It serves a local named pipe
// (\\.\pipe\auteur): one JSON request per line in, one JSON response per line out. Everything runs on the game's
// script thread, from this fiber: the pipe is polled without blocking each frame, so there is no thread of ours to stop
// when ViceHook reloads the plugins.
//
// What it can do for a client (the MCP server in ..\..\mcp):
//   natives   call any native by its 64-bit id with raw cells (the client holds the names and signatures)
//   batch     several of those in order, with waits, in one request
//   each      one frame: find the entities around a ped (through the game's own lists) and ask the same natives of each
//   until     a condition on a native's result, checked every frame in the game, answered when it holds
//   job.*     a small program run every frame (or every N ms) inside the game, for a bounded time: holding something,
//             watching for something, drawing a line of text
// A request that waits (wait, until, a batch holding one) is parked and looked at again each frame: the
// fiber is never held, so every other request is served meanwhile.
// It knows no feature of the game by name: nothing here changes when the game does.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>

#include <algorithm>
#include <array>
#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cmath>
#include <deque>
#include <list>
#include <memory>
#include <set>
#include <string>
#include <utility>
#include <vector>

#include "main.h"  // ViceHook SDK

#include "json.h"
#include "ownoutput.h"
#include "runtime/borrowed.h"
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/hudframe.h"
#include "engine/pause.h"
#include "engine/save_routes.h"
#include "runtime/camera_director.h"

namespace {
constexpr const char* kVersion = "1.0.0";
// When this binary was compiled: tells one build of the addon from the next while the version stays the same.
// (build.bat passes /Brepro, which blanks __DATE__ and __TIME__, so it also passes the stamp itself.)
#ifndef AUTEUR_BUILT
#define AUTEUR_BUILT __DATE__ " " __TIME__
#endif
constexpr const char* kBuiltStamp = AUTEUR_BUILT;
// The sources of the sound part, as a hash (build.bat): that part stays in the game over a reload (ownoutput.h). Here because
// this file is compiled in every build. Without the hash every build counts as another one.
#ifndef AUTEUR_SOUND_SOURCES
#define AUTEUR_SOUND_SOURCES "build " AUTEUR_BUILT
#endif
constexpr int kProtocol = 4;
constexpr const wchar_t* kPipeName = L"\\\\.\\pipe\\auteur";
constexpr int kConns = 24;                // clients at once (an agent's MCP server each, and each thing that stays)
constexpr DWORD kPipeBuffer = 1 << 20;
constexpr size_t kMaxLine = 8u << 20;     // a request line longer than this drops the client
constexpr double kFrameBudgetMs = 8.0;    // requests are served until this much of a frame is used

HMODULE g_module = nullptr;
uint64_t g_requests = 0, g_ticks = 0;
bool g_reload = false;
bool g_runtimeStarted = false;

// What happened in the game that a client did not ask for in the same breath: a job ended. A client reads them by
// sequence number.
struct Happening {
    uint64_t seq;
    double at;           // ms, nowMs()
    std::string text;    // "<name> <state>"
};
std::deque<Happening> g_happenings;
uint64_t g_seq = 0;
constexpr size_t kMaxHappenings = 128;

// The journal: every request that changes the game is written to Auteur.journal (beside ViceHook.dll) before it
// runs, and marked when it has. Windows keeps a written line when the process dies, so after a crash or a hang the
// last line without its mark is what the game was doing. ViceHook.log can't say: it starts empty at every launch.
HANDLE g_journal = INVALID_HANDLE_VALUE;

// ---------------------------------------------------------------------------------------------
//  Small helpers
// ---------------------------------------------------------------------------------------------
double nowMs() { return ks::nowMs(); }  // stands still while the game is paused: see scriptMain

std::string hex(uint64_t v) {
    static const char kHex[] = "0123456789ABCDEF";
    char b[20];
    char* p = b + sizeof b;
    do {
        *--p = kHex[v & 0xF];
        v >>= 4;
    } while (v);
    *--p = 'x';
    *--p = '0';
    return std::string(p, size_t((b + sizeof b) - p));
}

// "0x1F", "31" or "-5" as one 64-bit cell.
bool parseCell(const std::string& s, uint64_t& out) {
    if (s.empty() || static_cast<unsigned char>(s[0]) <= ' ' || s[0] == '+') return false;
    char* end = nullptr;
    errno = 0;
    const bool isHex = s.size() > 2 && s[0] == '0' && (s[1] == 'x' || s[1] == 'X');
    if (s[0] == '-') {
        if (s.size() > 3 && s[1] == '0' && (s[2] == 'x' || s[2] == 'X')) return false;
        out = uint64_t(strtoll(s.c_str(), &end, 10));
    } else {
        out = strtoull(s.c_str(), &end, isHex ? 16 : 10);
    }
    return errno != ERANGE && end != s.c_str() && *end == 0;
}

std::string lower(std::string s) {
    for (char& c : s)
        if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
    return s;
}

std::string utf8(const std::wstring& w) {
    if (w.empty()) return {};
    const int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), nullptr, 0, nullptr, nullptr);
    std::string s(size_t(n), 0);
    WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), s.data(), n, nullptr, nullptr);
    return s;
}

std::string folderOfModule(const wchar_t* name) {
    HMODULE m = GetModuleHandleW(name);
    wchar_t path[MAX_PATH * 2];
    if (!m || !GetModuleFileNameW(m, path, DWORD(std::size(path)))) return {};
    std::wstring p = path;
    const size_t slash = p.find_last_of(L"\\/");
    return utf8(slash == std::wstring::npos ? p : p.substr(0, slash));
}

void journalOpen() {
    if (g_journal != INVALID_HANDLE_VALUE) return;
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    wchar_t path[MAX_PATH * 2];
    if (!vh || !GetModuleFileNameW(vh, path, DWORD(std::size(path)))) return;
    std::wstring p = path;
    const size_t slash = p.find_last_of(L"\\/");
    p = (slash == std::wstring::npos ? std::wstring() : p.substr(0, slash + 1)) + L"Auteur.journal";
    g_journal = CreateFileW(p.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_ALWAYS,
                            FILE_ATTRIBUTE_NORMAL, nullptr);
    if (g_journal == INVALID_HANDLE_VALUE) return;
    LARGE_INTEGER size{};
    if (GetFileSizeEx(g_journal, &size) && size.QuadPart > (4 << 20)) {  // starts over past 4 MB
        CloseHandle(g_journal);
        g_journal = CreateFileW(p.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, CREATE_ALWAYS,
                                FILE_ATTRIBUTE_NORMAL, nullptr);
    }
}
// mark: ">" a request starts, "<" it ended well, "x" it ended with an error, "!" it faulted, "#" a note. seq pairs
// a start with its end (requests overlap: one can wait for frames while others run).
void journal(const char* mark, uint64_t seq, const std::string& text) {
    journalOpen();
    if (g_journal == INVALID_HANDLE_VALUE) return;
    SYSTEMTIME t;
    GetLocalTime(&t);
    char head[96];
    const int n = snprintf(head, sizeof head, "%04d-%02d-%02d %02d:%02d:%02d.%03d %lu %s %llu ", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute,
                           t.wSecond, t.wMilliseconds, GetCurrentProcessId(), mark, static_cast<unsigned long long>(seq));
    std::string line(head, size_t(n));
    line.append(text, 0, 1500);
    line += '\n';
    DWORD wrote = 0;
    WriteFile(g_journal, line.data(), DWORD(line.size()), &wrote, nullptr);
}

// The marker: a file (Auteur.now beside ViceHook.dll) mapped into memory, holding the native this process
// is inside right now. Writing it costs nothing, and Windows keeps a mapped file's bytes when the process dies: so the
// next start (and a client, when the game hangs) can say exactly which native stopped the game.
struct Marker {
    uint32_t magic;
    uint32_t pid;
    uint64_t native;   // the native being called while state is 1
    uint32_t state;
    uint32_t count;    // native calls this process made for clients
    uint32_t build;
    char op[48];
    char phase[24];
    char target[40];
    // Operations that run across frames (a weapon grant, a teleport, an assembly being built), while they run. The
    // game does its own work between their steps, so when it dies there no native marker is set: this is what says
    // which operations were in flight. Cleared on a clean unload.
    char flight[160];
    // How often each native came back in this process, up to 255 (a place per hash of its id). A process that is closed
    // from outside stops inside whatever runs just then, most likely the native that is called most: one that came back
    // this often is not what stopped it.
    uint8_t returned[4096];
};
constexpr uint8_t kProven = 50;
size_t returnedSlot(uint64_t id) { return size_t((id ^ (id >> 13) ^ (id >> 31)) & 4095); }
constexpr uint32_t kMarkerMagic = 0x574E534B;  // "KSNW"
Marker g_noMarker{};
Marker* g_marker = &g_noMarker;
#include "native_refusals.h"

void markerOpen() {
    if (g_marker != &g_noMarker) return;
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    wchar_t path[MAX_PATH * 2];
    if (!vh || !GetModuleFileNameW(vh, path, DWORD(std::size(path)))) return;
    std::wstring p = path;
    const size_t slash = p.find_last_of(L"\\/");
    const std::wstring dir = slash == std::wstring::npos ? std::wstring() : p.substr(0, slash + 1);
    loadRefusals(dir);
    p = dir + L"Auteur.now";
    HANDLE f = CreateFileW(p.c_str(), GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
                           OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return;
    HANDLE m = CreateFileMappingW(f, nullptr, PAGE_READWRITE, 0, sizeof(Marker), nullptr);
    void* v = m ? MapViewOfFile(m, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(Marker)) : nullptr;
    if (m) CloseHandle(m);
    CloseHandle(f);
    if (!v) return;
    Marker* mk = static_cast<Marker*>(v);
    if (mk->magic == kMarkerMagic && mk->state == 1 && mk->pid != GetCurrentProcessId()) {
        const unsigned times = mk->returned[returnedSlot(mk->native)];
        if (times >= kProven) {
            journal("#", 0, "closed process " + std::to_string(mk->pid) + " while native " + hex(mk->native) + " ran, which had come back " + std::to_string(times) +
                                (times == 255 ? " times or more" : " times") + ": not refused");
        } else {
            if (mk->native && insertRefusal(g_refused, mk->native)) saveRefusals();
            journal("#", 0, "died process " + std::to_string(mk->pid) + " stopped inside native " + hex(mk->native) + " build " + std::to_string(mk->build));
        }
    }
    if (mk->magic == kMarkerMagic && mk->pid != GetCurrentProcessId() && mk->flight[0]) {
        mk->flight[sizeof mk->flight - 1] = 0;
        journal("#", 0, "ended process " + std::to_string(mk->pid) + " with operations in flight: " + mk->flight + " build " + std::to_string(mk->build));
    }
    mk->flight[0] = 0;
    memset(mk->returned, 0, sizeof mk->returned);
    mk->magic = kMarkerMagic;
    mk->pid = GetCurrentProcessId();
    mk->native = 0;
    mk->state = 0;
    mk->count = 0;
    mk->build = getGameVersion();
    g_marker = mk;
    // Which build of the addon this process runs: what a later reader needs to tell "it crashed under this code"
    // from "it crashed under code that has since been changed".
    journal("#", 0, "started process " + std::to_string(GetCurrentProcessId()) + " addon built " + kBuiltStamp);
}
void markerClose() {
    if (g_marker == &g_noMarker) return;
    g_marker->flight[0] = 0;  // a clean unload: nothing was left in flight
    UnmapViewOfFile(g_marker);
    g_marker = &g_noMarker;
}

// One native call, with its own fault guard (plain data only: a function with __try can't hold C++ objects). Gives
// 0, or the fault's code: the caller's other calls go on.
unsigned rawCall(uint64_t id, const uint64_t* cells, size_t n, uint64_t* out16, bool unsafe = false) {
    if (!unsafe && isRefused(id)) return kRefused;
    if (ks::saveCallWaits(id)) return kSavesWait;  // unsafe: true does not open this
    unsigned code = 0;
    g_marker->native = id;
    ++g_marker->count;
    g_marker->state = 1;
    __try {
        nativeInit(id);
        for (size_t i = 0; i < n; ++i) nativePush64(cells[i]);
        memcpy(out16, nativeCall(), 16 * sizeof(uint64_t));
    } __except (code = GetExceptionCode(), EXCEPTION_EXECUTE_HANDLER) {
        if (!code) code = 1;
    }
    g_marker->state = 0;
    if (!code) {
        uint8_t& back = g_marker->returned[returnedSlot(id)];
        back += back != 255;
    }
    return code;
}
std::string faultText(uint64_t id, unsigned code) {
    if (code == kRefused) return "native " + hex(id) + " refused: see native.refusals or explicitly set unsafe:true on this call";
    if (code == kSavesWait) return "native " + hex(id) + " makes a save, and something of a script is on the player's phone: phone.clear() first";
    char b[120];
    snprintf(b, sizeof b, "native 0x%llX faulted (0x%08X) with these arguments; it was caught and the game goes on",
             static_cast<unsigned long long>(id), code);
    return b;
}

// Committed, readable and not a guard page (engine/guarded.cpp: one set of known regions for everything that reads).
bool readable(uint64_t p) { return ks::readable(p, 1); }
bool readMem(uint64_t p, void* out, size_t n) { return ks::readMem(p, out, n); }
// A NUL-terminated string at p, up to max - 1 bytes. -1: not readable.
int readString(uint64_t p, char* out, int max) {
    if (!readable(p)) return -1;
    __try {
        auto s = reinterpret_cast<const char*>(p);
        int i = 0;
        for (; i + 1 < max; ++i) {
            if ((uint64_t(s + i) & 0xFFF) == 0 && !readable(uint64_t(s + i))) break;  // the next page
            if (!s[i]) break;
            out[i] = s[i];
        }
        out[i] = 0;
        return i;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return -1;
    }
}
std::string hexBytes(const uint8_t* p, size_t n) {
    static const char* d = "0123456789abcdef";
    std::string s;
    s.reserve(n * 2);
    for (size_t i = 0; i < n; ++i) {
        s += d[p[i] >> 4];
        s += d[p[i] & 15];
    }
    return s;
}

// ---------------------------------------------------------------------------------------------
//  The pipe: polled, never waited on
// ---------------------------------------------------------------------------------------------
struct Conn {
    HANDLE h = INVALID_HANDLE_VALUE;
    bool connected = false;
    uint64_t gen = 0;   // goes up when a client leaves: answers for the one before are dropped
    std::string in, out;
    size_t inPos = 0, outPos = 0;
    uint64_t noticeSeq = 0;  // the last notice this client was told
};

// ---- Notices: what the game did by itself ----------------------------------------------------
// The player died and woke up at home, a loading screen or a dialog stopped the scripts for a minute, the police
// are after the player: none of it is any client's doing, and each of it changes what a client's last answers are
// worth. A notice rides along with the next answer to every client (and a client that connects gets the last two
// minutes' worth), so a script learns of it without asking.
struct Notice {
    uint64_t seq;
    std::string kind, text;
    double wallMs;  // milliseconds since 1970, so a client can say how long ago
};
std::deque<Notice> g_notices;
uint64_t g_noticeSeq = 0;
double wallNowMs() {
    FILETIME ft;
    GetSystemTimeAsFileTime(&ft);
    const uint64_t t = (uint64_t(ft.dwHighDateTime) << 32) | ft.dwLowDateTime;
    return double(t / 10000ull) - 11644473600000.0;
}
void notice(const char* kind, const std::string& text) {
    g_notices.push_back(Notice{++g_noticeSeq, kind, text, wallNowMs()});
    while (g_notices.size() > 64) g_notices.pop_front();
    journal("#", 0, std::string("notice ") + kind + ": " + text);
}
// What a client has not been told yet, as the "notices" of its next answer.
void attachNotices(Conn& c, Json& response) {
    if (c.noticeSeq >= g_noticeSeq) return;
    Json arr = Json::array();
    for (const Notice& n : g_notices)
        if (n.seq > c.noticeSeq) arr.push(Json::object().set("seq", double(n.seq)).set("kind", n.kind).set("text", n.text).set("at", n.wallMs));
    c.noticeSeq = g_noticeSeq;
    if (!arr.a.empty()) response.set("notices", std::move(arr));
}
// Once a frame (the cheap part) and four times a second (the natives): what changed that nobody asked for.
void watchGame(double gapMs) {
    static ks::Ent player{};
    static bool dead = false;
    static int64_t wanted = 0;
    static uint64_t n = 0;
    if (gapMs > 2500 && !ks::pausedNow()) {
        char b[160];
        snprintf(b, sizeof b, "the game ran no scripts for %.0f s (a pause menu, a loading screen, or a dialog that waited for a key): what was read before that may no longer hold", gapMs / 1000.0);
        notice("stall", b);
    }
    if (++n % 15) return;
    ks::Ent now{};
    if (!ks::callEnt(ks::b1794606036::nat::kPlayerPedId, nullptr, 0, &now) || !now.valid()) return;
    if (player.valid() && now != player) notice("player", "the player is another ped now (the character was switched, or the player was put back in the world): handles of the old one are stale");
    player = now;
    const uint64_t a2[2] = {now.a, now.b};
    bool isDead = false;
    if (ks::callBool(ks::b1794606036::nat::kIsEntityDead, a2, 2, &isDead)) {
        if (isDead && !dead) notice("died", "the player died: the game will put them back somewhere else, and may reset the world around (time passes, what was spawned can be gone)");
        if (!isDead && dead) notice("respawned", "the player is alive again after dying: position, vehicle, time of day and what was spawned are not what they were");
        dead = isDead;
    }
    constexpr uint64_t kNatGetPlayerWantedLevel = 0xF6740262543ACD06ull;  // GET_PLAYER_WANTED_LEVEL
    int64_t w = 0;
    if (ks::hasNative(kNatGetPlayerWantedLevel) && ks::callInt(kNatGetPlayerWantedLevel, a2, 2, &w) && w >= 0 && w <= 10) {
        if (w > wanted) notice("wanted", "the police are after the player: wanted level " + std::to_string(w) + " (they will shoot, and a dead player is put back elsewhere)");
        if (w == 0 && wanted > 0) notice("wanted", "the wanted level is gone");
        wanted = w;
    }
}
Conn g_conns[kConns];
char g_readBuf[65536];
bool g_pipesClosed = false;  // this addon is being unloaded: no pipe is opened any more

void dropConn(Conn& c) {
    const int idx = int(&c - g_conns);
    if (idx >= 0 && idx < kConns) ks::runtimeOnClientDisconnect(idx, c.gen);
    if (c.h != INVALID_HANDLE_VALUE) DisconnectNamedPipe(c.h);
    c.connected = false;
    ++c.gen;
    c.in.clear();
    c.out.clear();
    c.inPos = 0;
    c.outPos = 0;
}

void pollConn(Conn& c) {
    if (g_pipesClosed) return;
    if (c.h == INVALID_HANDLE_VALUE) {
        // AUTEUR_PIPE names another pipe (the simulator uses one, so it can run beside the game).
        static wchar_t named[256];
        static const wchar_t* pipe = GetEnvironmentVariableW(L"AUTEUR_PIPE", named, 256) > 0 && wcslen(named) < 255 ? named : kPipeName;
        c.h = CreateNamedPipeW(pipe, PIPE_ACCESS_DUPLEX,
                               PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_NOWAIT | PIPE_REJECT_REMOTE_CLIENTS, kConns,
                               kPipeBuffer, kPipeBuffer, 0, nullptr);
        if (c.h == INVALID_HANDLE_VALUE) return;
    }
    if (!c.connected) {
        if (ConnectNamedPipe(c.h, nullptr)) return;  // listening again after a client left
        const DWORD e = GetLastError();
        if (e == ERROR_PIPE_CONNECTED) {
            c.connected = true;
            // A new client is told what happened in the last two minutes, not the whole evening.
            c.noticeSeq = g_noticeSeq;
            for (auto it = g_notices.rbegin(); it != g_notices.rend() && wallNowMs() - it->wallMs < 120000; ++it) c.noticeSeq = it->seq - 1;
        }
        else if (e == ERROR_NO_DATA) { DisconnectNamedPipe(c.h); return; }  // came and went
        else return;  // ERROR_PIPE_LISTENING: nobody yet
    }
    for (;;) {
        DWORD avail = 0;
        if (!PeekNamedPipe(c.h, nullptr, 0, nullptr, &avail, nullptr)) return dropConn(c);
        if (!avail) break;
        DWORD got = 0;
        if (!ReadFile(c.h, g_readBuf, std::min<DWORD>(avail, sizeof g_readBuf), &got, nullptr)) {
            if (GetLastError() == ERROR_NO_DATA) break;
            return dropConn(c);
        }
        if (!got) break;
        if (c.inPos > 0 && c.inPos == c.in.size()) { c.in.clear(); c.inPos = 0; }
        c.in.append(g_readBuf, got);
        if (c.in.size() - c.inPos > kMaxLine) return dropConn(c);
    }
}

void flushConn(Conn& c) {
    while (c.connected && c.outPos < c.out.size()) {
        DWORD wrote = 0;
        const DWORD chunk = DWORD(std::min<size_t>(c.out.size() - c.outPos, 262144));
        if (!WriteFile(c.h, c.out.data() + c.outPos, chunk, &wrote, nullptr)) return dropConn(c);
        if (!wrote) break;  // the pipe is full: the rest next frame
        c.outPos += wrote;
    }
    if (c.outPos >= c.out.size()) {
        c.out.clear();
        c.outPos = 0;
        if (c.out.capacity() > 262144) c.out.shrink_to_fit();
    } else if (c.outPos >= 65536) {
        c.out.erase(0, c.outPos);
        c.outPos = 0;
    }
}

int clients() {
    int n = 0;
    for (const Conn& c : g_conns) n += c.connected ? 1 : 0;
    return n;
}

// For good, and any number of times. Closed without DisconnectNamedPipe, which throws away what a client has not read yet
// (the answer to `reload`): so it reads that, and then hears that the pipe is gone.
void closePipes() {
    g_pipesClosed = true;
    // The ones nobody is on go first: a client that hears it and comes back at once must not get one that is about to close.
    for (const bool connected : {false, true})
        for (Conn& c : g_conns) {
            if (c.connected != connected) continue;
            if (c.h != INVALID_HANDLE_VALUE) CloseHandle(c.h);
            c = Conn{};
        }
}

// ---------------------------------------------------------------------------------------------
//  Natives
// ---------------------------------------------------------------------------------------------
using Bytes = std::vector<uint8_t>;
constexpr size_t kMaxScratchBytes = 8u << 20;
struct Scratch {
    std::deque<std::string> strings;
    std::deque<Bytes> bufs;
    // Flat list: zero heap allocations when unused and O(1) rollback if a step fails mid-parse.
    std::vector<std::pair<std::string, const Bytes*>> named;
    size_t bytes = 0;

    const Bytes* findNamed(const std::string& key) const {
        for (const auto& kv : named)
            if (kv.first == key) return kv.second;
        return nullptr;
    }
    bool addNamed(const std::string& key, const Bytes* b) {
        if (key.empty() || findNamed(key)) return false;
        named.emplace_back(key, b);
        return true;
    }
    void clear() {
        strings.clear();
        bufs.clear();
        named.clear();
        bytes = 0;
    }
};
struct StepCells {
    uint64_t v[16]{};
    bool valid = false;
};
struct Batch {
    std::vector<StepCells> cells;
    // Heap-owned so moving a parked Run into g_runs never moves deque storage or invalidates pointers.
    std::unique_ptr<Scratch> storage;
    Scratch& ensureStorage() {
        if (!storage) storage = std::make_unique<Scratch>();
        return *storage;
    }
};
// Allocates Scratch only when a call actually uses strings or buffers, keeping the flat-cell path allocation-free.
struct ScratchRef {
    Batch* batch = nullptr;
    std::unique_ptr<Scratch> local;
    Scratch* current() const { return batch ? batch->storage.get() : local.get(); }
    Scratch& ensure() {
        if (batch) return batch->ensureStorage();
        if (!local) local = std::make_unique<Scratch>();
        return *local;
    }
};
struct Ent {
    uint64_t a = 0, b = 0;
};
const Ent* g_each = nullptr;

bool toCell(const Json&, ScratchRef&, const Batch*, uint64_t&, std::string&, unsigned depth = 0);

size_t fieldSize(const std::string& t) {
    if (t == "entity") return 16;
    if (t == "vector3") return 12;
    if (t == "u64" || t == "i64" || t == "ptr" || t == "text") return 8;
    if (t == "i32" || t == "u32" || t == "hash" || t == "float") return 4;
    return 0;
}
bool offsetOf(const Json& j, size_t& n) {
    if (!j.isNum() || !(j.n >= 0 && j.n <= 65536 && floor(j.n) == j.n)) return false;
    n = size_t(j.n);
    return true;
}

bool fillStruct(const Json& spec, ScratchRef& sc, const Batch* batch, Bytes& bytes, std::string& err, unsigned depth) {
    const Json* fields = spec.get("struct");
    size_t size = 0;
    if (depth > 16 || !fields || !fields->isArr() || (spec.has("size") && (!offsetOf(*spec.get("size"), size) || !size))) {
        err = "struct needs [offset,type,value] fields, size 1..65536 and nesting <=16"; return false;
    }
    for (const Json& f : fields->a) {
        size_t at;
        if (!f.isArr() || f.a.size() != 3 || !offsetOf(f.a[0], at) || !f.a[1].isStr()) { err = "expected [byte offset,type,value]"; return false; }
        const auto& t = f.a[1].s;
        const Json& value = f.a[2];
        size_t width = fieldSize(t);
        uint64_t data[2]{};
        Bytes nested;
        if (t == "inline") {
            if (!fillStruct(value, sc, batch, nested, err, depth + 1)) return false;
            width = nested.size();
        } else if (t == "entity") {
            if (!value.isArr() || value.a.size() != 2) { err = "entity field needs two cells"; return false; }
            for (int i = 0; i < 2; ++i)
                if (!toCell(value.a[i], sc, batch, data[i], err, depth + 1)) return false;
        } else if (t == "vector3" || t == "float") {
            if (t == "vector3" && (!value.isArr() || value.a.size() != 3)) { err = "vector3 needs three floats"; return false; }
            for (size_t i = 0; i < width / 4; ++i) {
                const Json& x = t == "vector3" ? value.a[i] : value;
                float v = float(x.n);
                if (!x.isNum() || !std::isfinite(v)) { err = "expected finite float"; return false; }
                memcpy(reinterpret_cast<uint8_t*>(data) + i * 4, &v, 4);
            }
        } else if (t == "hash" && value.isStr()) {
            if (value.s.size() > 2 && value.s[0] == '0' && (value.s[1] == 'x' || value.s[1] == 'X')) {
                uint64_t h = 0;
                if (!parseCell(value.s, h) || h > UINT32_MAX) { err = "field outside hash range"; return false; }
                data[0] = h;
            } else {
                data[0] = ks::joaat(value.s.c_str());
            }
        } else if (t == "text" && value.isStr()) {
            Scratch& st = sc.ensure();
            const size_t need = value.s.size() + 1;
            if (need > kMaxScratchBytes || st.bytes > kMaxScratchBytes - need) { err = "batch buffer limit is 8 MiB"; return false; }
            st.bytes += need;
            st.strings.push_back(value.s);
            data[0] = reinterpret_cast<uint64_t>(st.strings.back().c_str());
        } else {
            if (!width || t == "text" || (t != "ptr" && value.isObj())) { err = "invalid struct field type or value: " + t; return false; }
            if (t == "u64" && ((value.isNum() && value.n < 0) || (value.isStr() && !value.s.empty() && value.s[0] == '-'))) {
                err = "field outside u64 range"; return false;
            }
            if (!toCell(value, sc, batch, data[0], err, depth + 1)) return false;
            if ((t == "i32" && int64_t(data[0]) != int32_t(data[0])) ||
                ((t == "u32" || t == "hash") && data[0] > UINT32_MAX)) { err = "field outside " + t + " range"; return false; }
        }
        if (at + width > (size ? size : 65536)) { err = "field exceeds struct size"; return false; }
        if (bytes.size() < at + width) bytes.resize(at + width);
        memcpy(bytes.data() + at, nested.empty() ? reinterpret_cast<uint8_t*>(data) : nested.data(), width);
    }
    if (size) bytes.resize(size);
    if (bytes.empty()) { err = "empty struct needs size"; return false; }
    return true;
}

// Decode only our own allocation. A pointer read back is an address, never an instruction to dereference it.
Json readNamed(const Json& layouts, const Scratch* sc, std::string& err) {
    Json result = Json::object();
    if (!layouts.isObj()) { err = "read needs a map of buffer names to layouts"; return {}; }
    for (const auto& [name, layout] : layouts.o) {
        const Bytes* bp = sc ? sc->findNamed(name) : nullptr;
        if (!bp || !layout.isObj()) { err = "unknown buffer or invalid layout: " + name; return {}; }
        const Bytes& b = *bp;
        Json fields = Json::object();
        for (const auto& [key, spec] : layout.o) {
            size_t at;
            if (!spec.isArr() || spec.a.size() != 2 || !offsetOf(spec.a[0], at) || !spec.a[1].isStr()) { err = "read field needs [offset,type]"; return {}; }
            const auto& t = spec.a[1].s;
            size_t n = fieldSize(t);
            if (!n || at + n > b.size()) { err = "unknown type or read beyond " + name + "." + key; return {}; }
            uint64_t u[2]{};
            memcpy(u, b.data() + at, n);
            Json v;
            if (t == "float" || t == "vector3") {
                float x[3]{};
                memcpy(x, u, n);
                v = t == "float" ? Json(double(x[0])) : Json::array().push(double(x[0])).push(double(x[1])).push(double(x[2]));
            } else if (t == "entity") v = hex(u[0]) + ":" + hex(u[1]);
            else if (t == "i64") v = std::to_string(int64_t(u[0]));
            else if (n == 8) v = hex(u[0]);
            else if (t == "i32") v = int32_t(u[0]);
            else v = uint32_t(u[0]);
            fields.set(key.c_str(), std::move(v));
        }
        result.set(name.c_str(), Json::object().set("hex", hexBytes(b.data(), b.size())).set("fields", std::move(fields)));
    }
    return result;
}

// Where an entity is now, for a point worked out when the call is made. what: "circle" or "route", for the reason.
bool entityPoint(const Json& spec, const char* what, const char* key, ScratchRef& sc, const Batch* batch, float p[3], std::string& err, unsigned depth) {
    const Json* e = spec.get(key);
    uint64_t cells[3] = {}, r[16] = {};
    const std::string who = std::string(what) + ": ";
    if (!e || !e->isArr() || e->a.size() != 2) { err = who + "\"" + key + "\" is an entity's two cells"; return false; }
    for (int i = 0; i < 2; ++i)
        if (!toCell(e->a[i], sc, batch, cells[i], err, depth + 1)) return false;
    if (rawCall(ks::b1794606036::nat::kDoesEntityExist, cells, 2, r, true) || !(r[0] & 0xFF)) { err = who + "what is given as \"" + key + "\" is gone"; return false; }
    if (rawCall(ks::b1794606036::nat::kGetEntityCoords, cells, 3, r, true)) { err = who + "GET_ENTITY_COORDS faulted"; return false; }
    memcpy(p, &r[0], 8);
    memcpy(p + 2, &r[1], 4);
    return true;
}

bool threeNumbers(const Json& v, float p[3]) {
    if (!v.isArr() || v.a.size() != 3) return false;
    for (size_t i = 0; i < 3; ++i) {
        if (!v.a[i].isNum() || !std::isfinite(v.a[i].n)) return false;
        p[i] = float(v.a[i].n);
    }
    return true;
}

// A point on a circle round a place or a thing, some degrees ahead of where another thing is on it now, worked out when
// the call is made: where a pilot who circles is sent next. {"at": [x,y,z] | "round": [cell,cell], "of": [cell,cell],
// "r": metres, "ahead": degrees (counter-clockwise; negative the other way), "up": metres above the middle}
bool circlePoint(const Json& c, ScratchRef& sc, const Batch* batch, float out[3], std::string& err, unsigned depth) {
    float mid[3], now[3];
    if (const Json* at = c.get("at")) {
        if (!threeNumbers(*at, mid)) { err = "circle: \"at\" needs three numbers"; return false; }
    } else if (!entityPoint(c, "circle", "round", sc, batch, mid, err, depth)) return false;
    if (!entityPoint(c, "circle", "of", sc, batch, now, err, depth)) return false;
    const double r = c.num("r", 0), angle = std::atan2(double(now[1]) - mid[1], double(now[0]) - mid[0]) + c.num("ahead", 40) * 3.14159265358979 / 180.0;
    if (!(r > 0) || !std::isfinite(r) || !std::isfinite(angle)) { err = "circle needs \"r\" above 0"; return false; }
    out[0] = float(mid[0] + r * std::cos(angle));
    out[1] = float(mid[1] + r * std::sin(angle));
    out[2] = float(mid[2] + c.num("up", 0));
    return true;
}

// A point that runs ahead of a thing along a line through points, as a pilot on an approach is led in:
// {"points": [[x,y,z],...], "of": [cell,cell], "ahead": metres}. Which leg it is on is kept in the request itself, so in
// a job it only goes on, also where the line turns back beside itself. Past the last point the last leg is drawn on.
bool routePoint(Json& c, ScratchRef& sc, const Batch* batch, float out[3], std::string& err, unsigned depth) {
    const Json* points = c.get("points");
    const size_t n = points && points->isArr() ? points->a.size() : 0;
    if (n < 2 || n > 64) { err = "route needs \"points\": 2 to 64 of them"; return false; }
    float now[3];
    if (!entityPoint(c, "route", "of", sc, batch, now, err, depth)) return false;
    struct Leg { float a[3], b[3]; double len, along, aside; };
    auto legOf = [&](size_t k, Leg& g) {
        if (!threeNumbers(points->a[k], g.a) || !threeNumbers(points->a[k + 1], g.b)) { err = "route: each point needs three numbers"; return false; }
        const double dx = double(g.b[0]) - g.a[0], dy = double(g.b[1]) - g.a[1], px = double(now[0]) - g.a[0], py = double(now[1]) - g.a[1];
        g.len = std::sqrt(dx * dx + dy * dy);
        if (g.len < 0.5) { err = "route: two points in a row are the same place"; return false; }
        g.along = (px * dx + py * dy) / g.len;
        const double t = std::max(0.0, std::min(g.len, g.along)), ex = px - dx / g.len * t, ey = py - dy / g.len * t;
        g.aside = std::sqrt(ex * ex + ey * ey);
        return true;
    };
    size_t k = size_t(std::max(0.0, std::min(double(n - 2), c.num("leg", 0))));
    Leg g{}, next{};
    if (!legOf(k, g)) return false;
    while (k + 2 < n) {
        if (!legOf(k + 1, next)) return false;
        if (g.along < g.len && next.aside >= g.aside) break;
        g = next;
        ++k;
    }
    const size_t on = k;
    double left = std::max(0.0, g.along) + c.num("ahead", 100);
    while (left > g.len && k + 2 < n) {
        left -= g.len;
        if (!legOf(++k, g)) return false;
    }
    const double f = left / g.len;
    for (int i = 0; i < 3; ++i) out[i] = float(g.a[i] + (double(g.b[i]) - g.a[i]) * f);
    c.set("leg", double(on));  // last: a new key moves the list the points are read from
    return true;
}

bool toCell(const Json& v, ScratchRef& sc, const Batch* batch, uint64_t& out, std::string& err, unsigned depth) {
    if (depth > 16) { err = "pointer nesting exceeds 16"; return false; }
    switch (v.t) {
    case Json::Bool: out = v.b ? 1 : 0; return true;
    case Json::Num:
        if (!std::isfinite(v.n) || v.n != std::floor(v.n) || v.n < -9223372036854775808.0 || v.n > 18446744073709549568.0) {
            err = "a float argument must be written {\"f\": value}"; return false;
        }
        out = v.n < 0 ? uint64_t(int64_t(v.n)) : uint64_t(v.n);
        return true;
    case Json::Str:
        if (v.s == "$e.0" || v.s == "$e.1") {
            if (!g_each) { err = "\"" + v.s + "\" only means something in the calls of an \"each\""; return false; }
            out = v.s[3] == '0' ? g_each->a : g_each->b;
            return true;
        }
        if (!v.s.empty() && v.s[0] == '$') {
            unsigned step = 0, cell = 0;
            if (!batch || sscanf(v.s.c_str(), "$%u.%u", &step, &cell) < 1 || step >= batch->cells.size() ||
                !batch->cells[step].valid || cell >= 16) {
                err = "bad result reference " + v.s + " (\"$step.cell\" of an earlier call in the same batch)";
                return false;
            }
            out = batch->cells[step].v[cell];
            return true;
        }
        if (!parseCell(v.s, out)) { err = "bad cell \"" + v.s + "\" (a number or \"0x...\")"; return false; }
        return true;
    case Json::Obj:
        if (const Json* f = v.get("f")) {
            if (!f->isNum()) { err = "expected finite float"; return false; }
            const float x = float(f->n);
            if (!std::isfinite(x)) { err = "expected finite float"; return false; }
            uint32_t bits;
            memcpy(&bits, &x, 4);
            out = bits;
            return true;
        }
        if (const Json* s = v.get("s")) {
            if (!s->isStr()) { err = "expected string in \"s\""; return false; }
            Scratch& st = sc.ensure();
            const size_t need = s->s.size() + 1;
            if (need > kMaxScratchBytes || st.bytes > kMaxScratchBytes - need) { err = "batch buffer limit is 8 MiB"; return false; }
            st.bytes += need;
            st.strings.push_back(s->s);
            out = reinterpret_cast<uint64_t>(st.strings.back().c_str());
            return true;
        }
        if (const Json* c = v.get("circle")) {
            float p[3];
            if (!circlePoint(*c, sc, batch, p, err, depth)) return false;
            out = 0;
            if (v.num("part", 0) == 1) memcpy(&out, p + 2, 4);
            else memcpy(&out, p, 8);
            return true;
        }
        if (const Json* c = v.get("route")) {
            float p[3];
            if (!routePoint(const_cast<Json&>(*c), sc, batch, p, err, depth)) return false;
            out = 0;
            if (v.num("part", 0) == 1) memcpy(&out, p + 2, 4);
            else memcpy(&out, p, 8);
            return true;
        }
        if (const Json* key = v.get("ledger")) {
            ks::Ent e{};
            if (!key->isStr() || !ks::ledgerLookup(key->s, e)) { err = "unknown ledger entity: " + (key->isStr() ? key->s : std::string()); return false; }
            out = v.num("part", 0) == 1 ? e.b : e.a;
            return true;
        }
        if (v.has("objectId")) {
            if (depth) { err = "a GC pin can move: pass objectId directly on each call"; return false; }
            Json obj = ks::dispatchRuntimeOp("object.describe", v, -1, 0, err);
            const Json* info = obj.get("value");
            if (!info || !info->boolean("pinned", false) || !info->boolean("typeMatches", false) ||
                !info->boolean("ownerActive", true) || !parseCell(info->str("address"), out)) {
                if (err.empty()) err = "need a live, pinned script object with a matching type";
                return false;
            }
            return true;
        }
        if (const Json* u = v.get("use")) {
            const Scratch* cur = sc.current();
            const Bytes* bp = (u->isStr() && cur) ? cur->findNamed(u->s) : nullptr;
            if (!bp && u->isStr() && batch && batch->storage && batch->storage.get() != cur) bp = batch->storage->findNamed(u->s);
            size_t offset = 0;
            if (!bp || (v.has("offset") && !offsetOf(*v.get("offset"), offset)) || offset >= bp->size()) {
                err = "unknown buffer or offset out of range: " + (u->isStr() ? u->s : std::string()); return false;
            }
            // "as": the value a native wrote there, read when this call is made, instead of the place it stands.
            if (const Json* as = v.get("as")) {
                const size_t width = as->isStr() ? fieldSize(as->s) : 0;
                if (!width || width > 8 || offset + width > bp->size()) { err = "\"as\" needs a type of one cell inside the buffer (i32, u32, hash, float, i64, u64)"; return false; }
                uint64_t x = 0;
                memcpy(&x, bp->data() + offset, width);
                out = as->s == "i32" ? uint64_t(int64_t(int32_t(uint32_t(x)))) : x;
                return true;
            }
            out = reinterpret_cast<uint64_t>(bp->data() + offset);
            return true;
        }
        if (v.has("buf") || v.has("struct") || v.has("cells")) {
            Bytes bytes;
            if (v.has("struct")) {
                if (!fillStruct(v, sc, batch, bytes, err, depth)) return false;
            } else if (const Json* c = v.get("cells")) {
                if (!c->isArr() || c->a.empty() || c->a.size() > 32) { err = "cells must have 1..32 elements"; return false; }
                bytes.resize(std::max<size_t>(16, c->a.size() * 8));
                for (size_t i = 0; i < c->a.size(); ++i) {
                    uint64_t cell = 0;
                    if (!toCell(c->a[i], sc, batch, cell, err, depth + 1)) return false;
                    memcpy(bytes.data() + i * 8, &cell, 8);
                }
            } else {
                const double bn = v.num("buf", 8.0);
                if (!std::isfinite(bn)) { err = "invalid buf size"; return false; }
                bytes.resize(size_t(std::clamp(bn, 8.0, 65536.0)));
            }
            Scratch& st = sc.ensure();
            if (bytes.size() > kMaxScratchBytes || st.bytes > kMaxScratchBytes - bytes.size()) { err = "batch buffer limit is 8 MiB"; return false; }
            st.bytes += bytes.size();
            st.bufs.push_back(std::move(bytes));
            if (const Json* nv = v.get("name")) {
                if (!nv->isStr() || !st.addNamed(nv->s, &st.bufs.back())) {
                    err = "duplicate or empty buffer name: " + (nv->isStr() ? nv->s : std::string()); return false;
                }
            }
            // "offset": where in the block the address points. A list of the game's own scripts starts 8 past a multiple
            // of 16, and its entries are read as aligned vectors.
            size_t offset = 0;
            if (v.has("offset") && (!offsetOf(*v.get("offset"), offset) || offset >= st.bufs.back().size())) { err = "offset outside the block"; return false; }
            out = reinterpret_cast<uint64_t>(st.bufs.back().data() + offset);
            return true;
        }
        err = "expected f, s, ledger, circle, objectId, buf, cells, struct or use";
        return false;
    default:
        err = "bad argument";
        return false;
    }
}

Json opCall(const Json& req, Batch* batch, StepCells* cellsOut, std::string& err);

// A method of a managed engine object ("this" first): {"op":"call","method":"SetEntity","this":{"objectId":"scene:1"},
// "args":[...]}. "this" is any cell: an objectId (resolved on this frame), "$step.cell" of an earlier call, or "0x...".
Json opCallMethod(const Json& req, Batch* batch, std::string& err) {
    ScratchRef sc{batch, nullptr};
    const Json* tv = req.get("this");
    if (!tv) { err = "call: a method call needs \"this\": the object (an {\"objectId\"}, \"$step.cell\" or \"0x...\")"; return {}; }
    uint64_t self = 0;
    if (!toCell(*tv, sc, batch, self, err)) return {};
    if (!self) { err = "call: \"this\" is null"; return {}; }
    uint64_t cells[32];
    size_t ncells = 0;
    if (const Json* args = req.get("args")) {
        if (!args->isArr() || args->a.size() > 31) { err = "call: \"args\" must be an array of at most 31 cells"; return {}; }
        for (const Json& a : args->a) {
            if (!toCell(a, sc, batch, cells[ncells], err)) return {};
            ++ncells;
        }
    }
    uint64_t r[16] = {};
    Json info;
    if (!ks::engineMethodCall(self, *req.get("method"), cells, ncells, r, info, err)) return {};
    const int ret = int(std::max(0.0, std::min(16.0, req.num("ret", info.num("resultCells", 1)))));
    Json rc = Json::array();
    for (int i = 0; i < ret; ++i) rc.push(hex(r[i]));
    Json out = Json::object();
    out.set("cells", std::move(rc)).set("method", std::move(info));
    return out;
}

Json opCall(const Json& req, Batch* batch, StepCells* cellsOut, std::string& err) {
    if (req.has("method")) {
        Json out = opCallMethod(req, batch, err);
        if (cellsOut && err.empty()) {
            if (const Json* c = out.get("cells"); c && c->isArr()) {
                cellsOut->valid = true;
                for (size_t i = 0; i < c->a.size() && i < 16; ++i) parseCell(c->a[i].s, cellsOut->v[i]);
            }
        }
        return out;
    }
    uint64_t id = 0;
    const Json* idv = req.get("id");
    if (!idv || !idv->isStr() || !parseCell(idv->s, id)) { err = "call: \"id\" must be a native id such as \"0x95BE623A0D24F67E\""; return {}; }
    if (!nativeExists(id)) { err = "native " + hex(id) + " is not in this game build"; return {}; }
    const Json* uv = req.get("unsafe");
    const bool unsafe = uv && uv->t == Json::Bool && uv->b;
    if (!unsafe && isRefused(id)) { err = faultText(id, kRefused); return {}; }
    ScratchRef sc{batch, nullptr};
    Scratch* pre = sc.current();
    const size_t firstBuf = pre ? pre->bufs.size() : 0;
    const size_t firstStr = pre ? pre->strings.size() : 0;
    const size_t firstNamed = pre ? pre->named.size() : 0;
    const size_t firstBytes = pre ? pre->bytes : 0;
    auto rollback = [&] {
        if (Scratch* st = sc.current()) {
            st->named.resize(firstNamed);
            st->bufs.resize(firstBuf);
            st->strings.resize(firstStr);
            st->bytes = firstBytes;
        }
    };
    uint64_t cells[32];
    size_t ncells = 0;
    if (const Json* args = req.get("args")) {
        if (!args->isArr()) { err = "call: \"args\" must be an array of cells"; return {}; }
        if (args->a.size() > 32) { err = "call: more than 32 argument cells"; return {}; }
        for (const Json& a : args->a) {
            if (!toCell(a, sc, batch, cells[ncells], err)) { rollback(); return {}; }
            ++ncells;
        }
    }
    const int ret = int(std::max(0.0, std::min(16.0, req.num("ret", 2))));
    uint64_t r[16] = {};
    // Refusal was already enforced above; skip repeating the check inside rawCall on this hot path.
    if (const unsigned code = rawCall(id, cells, ncells, r, true)) {
        err = faultText(id, code);
        logLine(("[Auteur] " + err).c_str());
        return {};
    }
    ks::borrowNative(id, cells, ncells, r);  // a focus, a loaded place, a camera: given back when the script is over
    Json out = Json::object();
    Json rc = Json::array();
    rc.a.reserve(size_t(ret));
    for (int i = 0; i < ret; ++i) rc.push(hex(r[i]));
    out.set("cells", std::move(rc));
    if (req.boolean("str", false)) {
        static char text[4096];
        out.set("str", readString(r[0], text, sizeof text) >= 0 ? Json(text) : Json());
    }
    Scratch* cur = sc.current();
    if (const Json* read = req.get("read")) {
        Json bufsRead = readNamed(*read, cur, err);
        if (!err.empty()) return {};
        out.set("buffers", std::move(bufsRead));
    }
    if (cur && cur->bufs.size() > firstBuf) {
        Json bufs = Json::array();
        for (size_t i = firstBuf; i < cur->bufs.size(); ++i) bufs.push(hexBytes(cur->bufs[i].data(), cur->bufs[i].size()));
        out.set("bufs", std::move(bufs));
        // "managed": the native put a pointer to one of the game's own arrays in a buffer's first cell (the nearby
        // lists, a vehicle's presets): {type, ?, count, ?, element type, elements...}. Its elements, "stride" bytes each.
        if (req.boolean("managed", false)) {
            const size_t stride = size_t(std::max(1.0, std::min(64.0, req.num("stride", 16))));
            Json arrays = Json::array();
            for (size_t i = firstBuf; i < cur->bufs.size(); ++i) {
                const auto& b = cur->bufs[i];
                if (b.size() < 8) { arrays.push(Json()); continue; }
                uint64_t arr = 0, head[5] = {};
                memcpy(&arr, b.data(), 8);
                Json a = Json::object();
                if (!arr || !readMem(arr, head, sizeof head) || head[2] > 4096) { arrays.push(Json()); continue; }
                std::vector<uint8_t> bytes(size_t(head[2]) * stride);
                if (!bytes.empty() && !readMem(arr + 0x28, bytes.data(), bytes.size())) { arrays.push(Json()); continue; }
                a.set("count", double(head[2])).set("type", hex(head[0])).set("element", hex(head[4])).set("hex", hexBytes(bytes.data(), bytes.size()));
                arrays.push(std::move(a));
            }
            out.set("arrays", std::move(arrays));
        }
    }
    if (cellsOut) {
        memcpy(cellsOut->v, r, sizeof r);
        cellsOut->valid = true;
    }
    return out;
}

Json opRead(const Json& req, std::string& err) {
    uint64_t addr = 0;
    if (!parseCell(req.str("addr"), addr)) { err = "read: \"addr\" must be \"0x...\""; return {}; }
    Json out = Json::object();
    if (req.boolean("str", false)) {
        static char text[4096];
        if (readString(addr, text, sizeof text) < 0) { err = "read: " + hex(addr) + " is not readable"; return {}; }
        return out.set("str", text);
    }
    const size_t n = size_t(std::max(1.0, std::min(4096.0, req.num("len", 64))));
    std::vector<uint8_t> buf(n);
    if (!readMem(addr, buf.data(), n)) { err = "read: " + hex(addr) + " is not readable"; return {}; }
    return out.set("hex", hexBytes(buf.data(), n));
}

Json opSpawn(const Json& req, std::string& err) {
    uint64_t key = 0;
    if (!parseCell(req.str("model"), key)) { err = "spawn: \"model\" must be a 64-bit model key \"0x...\""; return {}; }
    const Json* pos = req.get("pos");
    if (!pos || !pos->isArr() || pos->a.size() != 3) { err = "spawn: \"pos\" must be [x, y, z]"; return {}; }
    Vector3 p;
    p.x = float(pos->a[0].n);
    p.y = float(pos->a[1].n);
    p.z = float(pos->a[2].n);
    const float heading = float(req.num("heading", 0));
    const std::string kind = req.str("kind", "vehicle");
    Entity e;
    BOOL ok = FALSE;
    if (kind == "vehicle") ok = spawnVehicle(key, p, heading, &e);
    else if (kind == "ped") ok = spawnPed(key, p, heading, &e);
    else if (kind == "object") ok = spawnObject(key, p, &e);
    else { err = "spawn: \"kind\" must be vehicle, ped or object"; return {}; }
    if (!ok) { err = "the game refused to create it (ViceHook.log says why)"; return {}; }
    // The game creates an object facing north, whatever was asked: turned here, in the frame it is made. In radians.
    if (kind == "object" && heading != 0) {
        float turn = heading;
        uint64_t a[3] = {e.a, e.b, 0}, r[16] = {};
        memcpy(&a[2], &turn, sizeof turn);
        rawCall(ks::b1794606036::nat::kSetEntityHeading, a, 3, r);
    }
    // Directly created GTA VI peds/vehicles can start invisible until shown.
    {
        uint64_t vis[3] = {e.a, e.b, 1};
        uint64_t r[16] = {};
        rawCall(0x37B27ED0E86B4B03ull, vis, 3, r);
    }
    ks::ledgerRecordSpawn(ks::Ent{e.a, e.b}, kind, key, "direct_spawn", "auteur");
    Json cells = Json::array();
    cells.push(hex(e.a)).push(hex(e.b));
    return Json::object().set("cells", std::move(cells));
}

// The game's own list of what is around a ped (what its AI knows about): GET_PED_NEARBY_PEDS / _VEHICLES don't fill
// the buffer they are given, they put a pointer to a managed array in its first cell: {type, ?, count, ?, element
// type, then 16-byte entity references} (see THIRD_PARTY_NOTICES.md). Read here in the same frame.
// The GET_CLOSEST_* natives are not used: they fault while the world loads.
constexpr uint64_t kPlayerPed = 0x6471F11FF69D8A77ull, kNearbyPeds = 0x8173B594DC070A03ull, kNearbyVehicles = 0x05DEF27D30079634ull;

bool readEntityList(bool peds, Ent who, std::vector<Ent>& out) {
    alignas(16) uint64_t buf[8] = {};
    const uint64_t args[4] = {who.a, who.b, reinterpret_cast<uint64_t>(buf), uint64_t(int64_t(-1))};
    uint64_t r[16];
    if (rawCall(peds ? kNearbyPeds : kNearbyVehicles, args, peds ? 4 : 3, r)) return false;
    uint64_t head[5] = {};
    const uint64_t arr = buf[0];
    if (!arr || !readMem(arr, head, sizeof head)) return false;
    const uint64_t count = head[2];
    if (count > 512) return false;
    uint64_t stackCells[128];
    std::vector<uint64_t> heapCells;
    uint64_t* cells = stackCells;
    if (count > 64) {
        heapCells.resize(size_t(count) * 2);
        cells = heapCells.data();
    }
    if (count && !readMem(arr + 0x28, cells, size_t(count) * 16)) return false;
    out.reserve(out.size() + size_t(count));
    for (uint64_t i = 0; i < count; ++i)
        if (cells[i * 2] || cells[i * 2 + 1]) out.push_back(Ent{cells[i * 2], cells[i * 2 + 1]});
    return true;
}

bool playerPed(Ent& who) {
    uint64_t r[16] = {};
    if (!nativeExists(kPlayerPed) || rawCall(kPlayerPed, nullptr, 0, r)) return false;
    who = Ent{r[0], r[1]};
    return who.a || who.b;
}

// What the game's AI lists know of, from `who` outwards: its own two lists, then (hops) the lists of the peds found,
// which reaches well past the dozen or so entities a single list holds. All in this frame. false: the first list
// could not be read (the world is loading).
bool discover(Ent who, int hops, size_t max, bool wantPeds, bool wantVehicles, std::vector<Ent>& peds, std::vector<Ent>& vehicles) {
    std::set<std::pair<uint64_t, uint64_t>> seen;
    seen.insert({who.a, who.b});
    std::vector<Ent> frontier{who};
    size_t asked = 0;
    for (int hop = 0; hop <= hops && !frontier.empty(); ++hop) {
        std::vector<Ent> next;
        for (const Ent& p : frontier) {
            if (asked >= 48 || peds.size() + vehicles.size() >= max) break;
            ++asked;
            std::vector<Ent> found;
            if (wantPeds || hop < hops) {
                if (!readEntityList(true, p, found)) { if (hop == 0) return false; continue; }
                for (const Ent& e : found)
                    if (seen.insert({e.a, e.b}).second) { peds.push_back(e); next.push_back(e); }
            }
            if (wantVehicles) {
                found.clear();
                if (!readEntityList(false, p, found)) { if (hop == 0) return false; continue; }
                for (const Ent& e : found)
                    if (seen.insert({e.a, e.b}).second) vehicles.push_back(e);
            }
        }
        frontier.swap(next);
    }
    if (peds.size() > max) peds.resize(max);
    if (vehicles.size() > max) vehicles.resize(max);
    return true;
}

Json entJson(const Ent& e) {
    Json j = Json::array();
    j.push(hex(e.a)).push(hex(e.b));
    return j;
}
bool entFrom(const Json& j, ScratchRef& sc, const Batch* batch, Ent& e, std::string& err) {
    if (!j.isArr() || j.a.size() != 2 || !toCell(j.a[0], sc, batch, e.a, err) || !toCell(j.a[1], sc, batch, e.b, err)) {
        if (err.empty()) err = "an entity is its two cells: [\"0x..\", \"0x..\"]";
        return false;
    }
    return true;
}

Json opNearby(const Json& req, const Batch* batch, std::string& err) {
    const std::string kind = req.str("kind", "vehicles");
    const bool peds = kind == "peds";
    if (!peds && kind != "vehicles") { err = "nearby: \"kind\" must be \"peds\" or \"vehicles\""; return {}; }
    if (!nativeExists(peds ? kNearbyPeds : kNearbyVehicles)) { err = "nearby: this game build doesn't have the native"; return {}; }
    Ent who;
    ScratchRef sc;
    if (const Json* of = req.get("of")) { if (!entFrom(*of, sc, batch, who, err)) return {}; }
    else if (!playerPed(who)) { err = "nearby: no ped to ask (the player isn't in the world yet)"; return {}; }
    std::vector<Ent> p, v;
    const int hops = int(std::max(0.0, std::min(3.0, req.num("hops", 0))));
    const bool read = discover(who, hops, size_t(std::max(1.0, std::min(1024.0, req.num("max", 512)))), peds, !peds, p, v);
    Json out = Json::array();
    const auto& resList = peds ? p : v;
    out.a.reserve(resList.size());
    for (const Ent& e : resList) out.push(entJson(e));
    return Json::object().set("list_read", read).set("of", entJson(who)).set("entities", std::move(out));
}

// The same natives asked of many entities, in this frame. The entities are given ("over"), or found here ("nearby":
// {hops, max, of}). "calls" is the list asked of every one; "ped_calls" / "vehicle_calls" only of that kind. In a
// call's args "$e.0", "$e.1" are the entity and "$k.c" a result cell of call k for the same entity.
Json opEach(const Json& req, const Batch* batch, std::string& err) {
    std::vector<Ent> peds, vehicles, given;
    Json out = Json::object();
    ScratchRef sc;
    if (const Json* over = req.get("over")) {
        if (!over->isArr() || over->a.size() > 2048) { err = "each: \"over\" must be an array of at most 2048 entities"; return {}; }
        given.reserve(over->a.size());
        for (const Json& j : over->a) {
            Ent e;
            if (!entFrom(j, sc, batch, e, err)) return {};
            given.push_back(e);
        }
    } else {
        const Json* nb = req.get("nearby");
        Json none = Json::object();
        if (!nb) nb = &none;
        Ent who;
        if (const Json* of = nb->get("of")) { if (!entFrom(*of, sc, batch, who, err)) return {}; }
        else if (!playerPed(who)) { err = "each: no ped to ask (the player isn't in the world yet)"; return {}; }
        const std::string kind = nb->str("kind", "all");
        const bool read = discover(who, int(std::max(0.0, std::min(3.0, nb->num("hops", 1)))), size_t(std::max(1.0, std::min(1024.0, nb->num("max", 256)))),
                                   kind != "vehicles", kind != "peds", peds, vehicles);
        out.set("list_read", read).set("of", entJson(who));
    }
    const Json* common = req.get("calls");
    const Json* readSpec = req.get("read");
    int faults = 0;
    std::string firstError;
    auto ask = [&](const std::vector<Ent>& list, const Json* own) {
        Json items = Json::array();
        items.a.reserve(list.size());
        const size_t nCalls = (common && common->isArr() ? common->a.size() : 0) + (own && own->isArr() ? own->a.size() : 0);
        Batch local;
        local.cells.reserve(nCalls);
        for (const Ent& e : list) {
            g_each = &e;
            local.cells.clear();
            if (local.storage) local.storage->clear();
            Json results = Json::array();
            results.a.reserve(nCalls);
            for (const Json* set : {common, own}) {
                if (!set || !set->isArr()) continue;
                for (const Json& call : set->a) {
                    StepCells cells;
                    std::string e2;
                    Json r = call.isObj() ? opCall(call, &local, &cells, e2) : Json();
                    if (!call.isObj()) e2 = "each: a call must be {\"id\", \"args\", \"ret\"}";
                    local.cells.push_back(cells);
                    if (!e2.empty()) {
                        ++faults;
                        if (firstError.empty()) firstError = e2;
                        results.push(Json());
                    } else {
                        Json moved;
                        if (r.isObj()) {
                            for (auto& kv : r.o)
                                if (kv.first == "cells") { moved = std::move(kv.second); break; }
                        }
                        results.push(std::move(moved));
                    }
                }
            }
            Json item = Json::object().set("e", entJson(e)).set("r", std::move(results));
            if (readSpec) {
                Json bufsRead = readNamed(*readSpec, local.storage.get(), err);
                if (!err.empty()) { g_each = nullptr; return Json(); }
                item.set("buffers", std::move(bufsRead));
            }
            items.push(std::move(item));
        }
        g_each = nullptr;
        return items;
    };
    if (req.get("over")) {
        Json items = ask(given, nullptr);
        if (!err.empty()) return {};
        out.set("items", std::move(items));
    } else {
        Json pItems = ask(peds, req.get("ped_calls"));
        if (!err.empty()) return {};
        Json vItems = ask(vehicles, req.get("vehicle_calls"));
        if (!err.empty()) return {};
        out.set("peds", std::move(pItems));
        out.set("vehicles", std::move(vItems));
    }
    if (faults) out.set("failed_calls", faults).set("first_error", firstError);
    return out;
}

Json opEvents(const Json& req) {
    const uint64_t after = uint64_t(std::max(0.0, req.num("after", 0)));
    Json list = Json::array();
    const double now = nowMs();
    for (const Happening& h : g_happenings) {
        if (h.seq <= after) continue;
        Json e = Json::object();
        e.set("seq", double(h.seq)).set("ago_ms", std::floor(now - h.at));
        e.set("type", "job").set("text", h.text);
        list.push(std::move(e));
    }
    return Json::object().set("seq", double(g_seq)).set("events", std::move(list));
}

// ---------------------------------------------------------------------------------------------
//  Conditions and drawing: what a wait or a job looks at, and shows
// ---------------------------------------------------------------------------------------------
// A number out of a native's result cells. as: "int" (default), "uint", "u64", "float", "bool", "entity" (1 when the
// result is an entity, 0 when none), "same" (1 when the result is the entity in "cells"), "dist" / "dist2d" (metres
// from the result, a position, to "to": [x, y, z]).
double readNumber(const Json& how, const uint64_t* r) {
    const int cell = int(std::max(0.0, std::min(15.0, how.num("cell", 0))));
    const std::string as = how.str("as", "int");
    if (as == "float") { float f; memcpy(&f, &r[cell], 4); return f; }
    if (as == "bool") return (r[cell] & 0xFF) ? 1 : 0;
    if (as == "uint") return double(uint32_t(r[cell]));
    if (as == "u64") return double(r[cell]);
    if (as == "entity") return (r[0] | r[1]) ? 1 : 0;
    if (as == "same") {
        const Json* c = how.get("cells");
        uint64_t x = 0, y = 0;
        if (!c || !c->isArr() || c->a.size() != 2 || !parseCell(c->a[0].s, x) || !parseCell(c->a[1].s, y)) return 0;
        return r[0] == x && r[1] == y ? 1 : 0;
    }
    if (as == "dist" || as == "dist2d") {
        float x, y, z;
        memcpy(&x, &r[0], 4);
        memcpy(&y, reinterpret_cast<const char*>(&r[0]) + 4, 4);
        memcpy(&z, &r[1], 4);
        const Json* to = how.get("to");
        if (!to || !to->isArr() || to->a.size() < 2) return 1e30;
        const double dx = x - to->a[0].n, dy = y - to->a[1].n, dz = as == "dist" && to->a.size() > 2 ? z - to->a[2].n : 0;
        return std::sqrt(dx * dx + dy * dy + dz * dz);
    }
    return double(int32_t(uint32_t(r[cell])));
}

bool compare(double have, const std::string& cmp, double want) {
    if (cmp == "==") return have == want;
    if (cmp == "<") return have < want;
    if (cmp == "<=") return have <= want;
    if (cmp == ">") return have > want;
    if (cmp == ">=") return have >= want;
    return have != want;  // "!="
}

// Keys and pad buttons, by virtual-key code (VK_GAMEPAD_A... for a pad). ViceHook hands each one over on this thread
// while the game is in front. Nothing is registered until a condition asks for a key.
double g_keyDownAt[256] = {};  // nowMs() of the last press, 0: none seen
bool g_keyHeld[256] = {};
bool g_keysWatched = false;
double g_condSince = 0;        // a press counts for a condition when it came after this: the wait's start, the job's last firing
void onKey(DWORD key, WORD, BYTE, BOOL, BOOL, BOOL wasDown, BOOL isUp) {
    if (key > 255) return;
    // A press in the pause menu is meant for the menu: no rule fires for it, then or afterwards.
    if (!isUp && !wasDown && !g_keyHeld[key] && !ks::pausedNow()) g_keyDownAt[key] = nowMs();
    g_keyHeld[key] = !isUp;
}
bool keyOfCond(const Json& c, int& vk, std::string& err) {
    vk = int(c.num("key", 0));
    if (vk < 1 || vk > 255) { err = "a key condition needs \"key\": a virtual-key code from 1 to 255"; return false; }
    if (!g_keysWatched) { keyboardHandlerRegister(onKey); g_keysWatched = true; }
    return true;
}

// One condition: {"id", "args", "as", "cell", "cmp", "value"}: call the native, read a number, compare. With "toEntity":
// ["0x..", "0x.."] the number is the metres between the position the native gives and that entity's, both where they are now.
// Or {"key": virtual-key code}: pressed since the wait began (since the job last fired); "held": down now;
// "block": the game doesn't get that key while the condition is watched.
bool evalCondRaw(const Json& c, const Batch* batch, bool& truth, double& measured, uint64_t rawOut[4], std::string& err) {
    if (c.has("key")) {
        int vk = 0;
        if (!keyOfCond(c, vk, err)) return false;
        if (c.boolean("block", false)) {
            static const auto block = reinterpret_cast<void (*)(int)>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), "blockGameKey")));
            if (block) block(vk);
        }
        truth = c.boolean("held", false) ? g_keyHeld[vk] : g_keyDownAt[vk] > g_condSince;
        measured = truth ? 1 : 0;
        if (rawOut) { memset(rawOut, 0, 4 * sizeof(uint64_t)); rawOut[0] = truth ? 1 : 0; }
        return true;
    }
    uint64_t id = 0;
    const Json* idv = c.get("id");
    if (!idv || !idv->isStr() || !parseCell(idv->s, id) || !nativeExists(id)) { err = "a condition needs \"id\": a native of this game build"; return false; }
    const Json* uv = c.get("unsafe");
    const bool unsafe = uv && uv->t == Json::Bool && uv->b;
    if (!unsafe && isRefused(id)) { err = faultText(id, kRefused); return false; }
    ScratchRef sc;
    uint64_t cells[32];
    size_t n = 0;
    if (const Json* args = c.get("args")) {
        if (!args->isArr() || args->a.size() > 32) { err = "a condition's \"args\" must be an array of at most 32 cells"; return false; }
        for (const Json& a : args->a)
            if (!toCell(a, sc, batch, cells[n++], err)) return false;
    }
    uint64_t r[16] = {};
    if (const unsigned code = rawCall(id, cells, n, r, true)) { err = faultText(id, code); return false; }
    if (const Json* te = c.get("toEntity")) {
        uint64_t other[3] = {}, p[16] = {};
        if (!te->isArr() || te->a.size() != 2 || !parseCell(te->a[0].s, other[0]) || !parseCell(te->a[1].s, other[1])) { err = "a condition's \"toEntity\" must be the entity's two cells"; return false; }
        if (const unsigned code = rawCall(ks::b1794606036::nat::kGetEntityCoords, other, 3, p, true)) { err = faultText(ks::b1794606036::nat::kGetEntityCoords, code); return false; }
        float a[3], b[3];
        for (const auto& [from, to] : {std::pair<const uint64_t*, float*>{r, a}, {p, b}}) { memcpy(to, &from[0], 8); memcpy(to + 2, &from[1], 4); }
        const double dx = a[0] - b[0], dy = a[1] - b[1], dz = c.str("as") == "dist2d" ? 0 : a[2] - b[2];
        measured = std::sqrt(dx * dx + dy * dy + dz * dz);
    } else measured = readNumber(c, r);
    truth = compare(measured, c.str("cmp", "!="), c.num("value", 0));
    if (rawOut) memcpy(rawOut, r, 4 * sizeof(uint64_t));
    return true;
}

bool evalCond(const Json& c, const Batch* batch, bool& truth, double& measured, Json& cellsOut, std::string& err) {
    uint64_t r[4] = {};
    if (!evalCondRaw(c, batch, truth, measured, r, err)) return false;
    cellsOut = Json::array();
    cellsOut.a.reserve(4);
    for (int i = 0; i < 4; ++i) cellsOut.push(hex(r[i]));
    return true;
}

// "conds": several, the first that holds wins (its index is "fired"); or the request itself is the one condition.
bool evalCondsRaw(const Json& holder, const Batch* batch, int& fired, double& value, uint64_t rawOut[4], std::string& err) {
    fired = -1;
    const Json* list = holder.get("conds");
    if (!list) {
        bool truth = false;
        if (!evalCondRaw(holder, batch, truth, value, rawOut, err)) return false;
        if (truth) fired = 0;
        return true;
    }
    if (!list->isArr() || list->a.empty() || list->a.size() > 16) { err = "\"conds\" must be an array of 1 to 16 conditions"; return false; }
    for (size_t i = 0; i < list->a.size(); ++i) {
        bool truth = false;
        double v = 0;
        uint64_t c[4] = {};
        if (!evalCondRaw(list->a[i], batch, truth, v, rawOut ? c : nullptr, err)) return false;
        if (i == 0 || truth) {
            value = v;
            if (rawOut) memcpy(rawOut, c, sizeof c);
        }
        if (truth) { fired = int(i); return true; }
    }
    return true;
}

// All of them at once: `missing` is the first that does not hold, -1 when every one does.
bool evalAllRaw(const Json& holder, const Batch* batch, int& missing, double& value, uint64_t rawOut[4], std::string& err) {
    missing = -1;
    const Json* list = holder.get("conds");
    if (!list || !list->isArr() || list->a.empty() || list->a.size() > 16) { err = "\"conds\" must be an array of 1 to 16 conditions"; return false; }
    for (size_t i = 0; i < list->a.size(); ++i) {
        bool truth = false;
        if (!evalCondRaw(list->a[i], batch, truth, value, rawOut, err)) return false;
        if (!truth) { missing = int(i); return true; }
    }
    return true;
}

uint32_t colour(const Json& req, uint32_t def) {
    const Json* c = req.get("rgba");
    if (!c) return def;
    if (c->isNum()) return uint32_t(c->n);
    uint64_t v = 0;
    return c->isStr() && parseCell(c->s, v) ? uint32_t(v) : def;
}

// Drawing lasts one frame (ViceHook clears its list each frame), so these two only make sense as steps of a job.
// text: "{0}", "{1}"... stand for "vals": numbers read from this tick's earlier steps ({"step", "as", "cell", "mul", "dp"}).
Json opDraw(const Json& req, const Batch* batch, bool isText, std::string& err) {
    const float x = float(req.num("x", 0.5)), y = float(req.num("y", 0.9));
    if (!isText) {
        const float w = float(req.num("w", 0.1)), h = float(req.num("h", 0.02));
        drawRect(x, y, w, h, colour(req, 0x000000A0));
        ks::hudDrawn(false, nullptr, x, y, w, h, colour(req, 0x000000A0), 0);
        return Json::object();
    }
    std::string text = req.str("text");
    if (const Json* vals = req.get("vals")) {
        if (!vals->isArr() || vals->a.size() > 10) { err = "text: \"vals\" must be an array of at most 10"; return {}; }
        for (size_t i = 0; i < vals->a.size(); ++i) {
            const Json& v = vals->a[i];
            const size_t step = size_t(std::max(0.0, v.num("step", 0)));
            char num[48] = "?";
            if (batch && step < batch->cells.size() && batch->cells[step].valid)
                snprintf(num, sizeof num, "%.*f", int(std::max(0.0, std::min(4.0, v.num("dp", 0)))), readNumber(v, batch->cells[step].v) * v.num("mul", 1));
            const std::string mark = "{" + std::to_string(i) + "}";
            for (size_t at; (at = text.find(mark)) != std::string::npos;) text.replace(at, mark.size(), num);
        }
    }
    if (text.empty()) { err = "text: \"text\" is missing"; return {}; }
    drawText(text.substr(0, 300).c_str(), x, y, float(req.num("size", 0.02)), colour(req, 0xFFFFFFFF), int(req.num("align", 1)));
    ks::hudDrawn(true, text.substr(0, 300).c_str(), x, y, 0, float(req.num("size", 0.02)), colour(req, 0xFFFFFFFF), int(req.num("align", 1)));
    return Json::object();
}

// ---------------------------------------------------------------------------------------------
//  Requests
// ---------------------------------------------------------------------------------------------
double g_frameMs = 16.7;
size_t parkedCount();
size_t runningJobs();
size_t stayingJobs();

Json opHello(const Json& req, int conn, uint64_t connGen) {
    static const std::string kModsDir = folderOfModule(L"ViceHook.dll");
    // When this game process began, in Unix milliseconds (0: Windows does not say). With the pid it names one run of the game:
    // Windows gives a pid out again, and `instance` is a new one after every reload of the addon.
    static const double kStarted = [] {
        FILETIME began{}, ended{}, kernel{}, user{};
        if (!GetProcessTimes(GetCurrentProcess(), &began, &ended, &kernel, &user)) return 0.0;
        return double((uint64_t(began.dwHighDateTime) << 32 | began.dwLowDateTime) / 10000) - 11644473600000.0;
    }();
    Json out = Json::object();
    // A connection names itself in its first hello and keeps that name: what it creates is recorded under it.
    if (conn >= 0) {
        ks::runtimeNameConn(conn, connGen, req.str("client", ""));
        out.set("client", ks::runtimeConnClient(conn, connGen)).set("conn", conn);
        if (const Json* t = req.get("stays"); t && t->isStr()) ks::runtimeStays(conn, connGen, t->s);
    }
    // What goes on in this game without an agent, by name, so that whoever comes knows of it.
    if (const auto staying = ks::runtimeStaying(); !staying.empty() || stayingJobs()) {
        Json names = Json::array();
        for (const std::string& n : staying) names.push(n);
        out.set("stays", std::move(names)).set("stay_rules", double(stayingJobs()));
    }
    out.set("auteur", kVersion).set("protocol", kProtocol).set("multi", true).set("borrowed", true);
    out.set("instance", ks::runtimeInstanceId()).set("capability_rev", ks::kCapabilityRevision);
    out.set("scheduler", Json::object().set("frame_budget_ms", kFrameBudgetMs).set("max_conns", kConns));
    out.set("game_build", getGameVersion()).set("vicehook", hex(getHookVersion()));
    out.set("mods_dir", kModsDir).set("pid", double(GetCurrentProcessId())).set("started", kStarted).set("built", kBuiltStamp);
    out.set("base", hex(reinterpret_cast<uint64_t>(getGameBase())));
    out.set("ticks", double(g_ticks)).set("requests", double(g_requests)).set("clients", clients());
    out.set("frame_ms", std::floor(g_frameMs * 10) / 10).set("waiting", double(parkedCount())).set("jobs", double(runningJobs()));
    out.set("native_calls", double(g_marker->count));
    out.set("events_seq", double(g_seq)).set("simulator", ks::simAdapter() != nullptr);
    Ent player{};
    if (playerPed(player)) out.set("player", hex(player.a) + ":" + hex(player.b));
    if (ks::pausedNow()) out.set("paused", ks::pauseJson());
    if (const std::string older = ks::soundCopyOlder(); !older.empty()) out.set("sound_older", older);
    return out;
}

Json opJobStart(const Json& req, std::string& err);
Json opJobList(const Json& req);
Json opJobStop(const Json& req, std::string& err);

// Everything that answers within the frame. (wait and until take frames: see Run.)
Json dispatch(const Json& req, Batch* batch, StepCells* cellsOut, std::string& err, int conn = -1, uint64_t connGen = 0) {
    static const std::string kEmpty;
    const Json* opv = req.get("op");
    const std::string& op = (opv && opv->isStr()) ? opv->s : kEmpty;
    ks::RequestClientScope client(conn, connGen);
    if (op == "call") return opCall(req, batch, cellsOut, err);
    if (op == "hello") return opHello(req, conn, connGen);
    if (op == "ping") return Json::object().set("ticks", double(g_ticks)).set("frame_ms", std::floor(g_frameMs * 10) / 10);
    if (op == "native.refusals") return nativeRefusals(req, err);
    if (ks::isRuntimeOp(op)) {
        Json out = ks::dispatchRuntimeOp(op, req, conn, connGen, err);
        // An option nobody read did nothing: said, so that a misspelt one is not taken for done. Only for an answer that is
        // complete: an operation that goes on over the next frames reads the rest later, a refused one stopped early.
        const Json* state = out.isObj() ? out.get("state") : nullptr;
        const Json* value = out.isObj() ? out.get("value") : nullptr;  // the simulator answers some operations without looking
        const bool simulated = value && value->isObj() && value->boolean("simulated", false);
        if (err.empty() && !simulated && state && state->isStr() && (state->s == "verified" || state->s == "dispatched" || state->s == "partial") && !out.has("operationId")) {
            Json unread = Json::array();
            for (const auto& kv : req.o)
                if (!kv.second.read && kv.first != "op" && kv.first != "id" && kv.first != "noted" && kv.first != "by" && !kv.second.isNull()) unread.push(kv.first);
            if (!unread.a.empty()) out.set("unread", std::move(unread));
        }
        return out;
    }
    if (op == "each") return opEach(req, batch, err);
    if (op == "read") return opRead(req, err);
    if (op == "nearby") return opNearby(req, batch, err);
    if (op == "events") return opEvents(req);
    if (op == "spawn") return opSpawn(req, err);
    if (op == "text") return opDraw(req, batch, true, err);
    if (op == "rect") return opDraw(req, batch, false, err);
    if (op == "notify") {
        const std::string text = req.str("text");
        if (text.empty()) { err = "notify: \"text\" is missing"; return {}; }
        showNotification(text.substr(0, 200).c_str());
        return Json::object();
    }
    if (op == "reload") {
        g_reload = true;  // after this frame's responses are written
        return Json::object().set("reloading", true);
    }
    if (op == "job.start") return opJobStart(req, err);
    if (op == "job.list") return opJobList(req);
    if (op == "job.stop") return opJobStop(req, err);
    if (op == "journal.note") {  // a line for whoever reads the journal after a crash: what stays writes its beginnings and ends
        journal("#", 0, req.str("text").substr(0, 400));
        return Json::object();
    }
    if (op == "key") {  // a press for the conditions here only: tries out what waits for a key; the game doesn't see it
        int vk = 0;
        if (!keyOfCond(req, vk, err)) return {};
        const std::string only = req.str("only");  // "down" or "up": one half of it, for a key that is held
        if (only != "up") onKey(DWORD(vk), 1, 0, FALSE, FALSE, FALSE, FALSE);
        if (only != "down") onKey(DWORD(vk), 1, 0, FALSE, FALSE, TRUE, TRUE);
        return Json::object().set("key", vk);
    }
    err = "unknown op \"" + op + "\"";
    return {};
}

// A fault outside a native (a row's own code, ours) is caught here: the client gets an error and the game goes on.
unsigned sehCall(void (*fn)(void*), void* arg) {
    unsigned code = 0;
    __try {
        fn(arg);
    } __except (code = GetExceptionCode(), EXCEPTION_EXECUTE_HANDLER) {
        return code ? code : 1;
    }
    return 0;
}

// ---------------------------------------------------------------------------------------------
//  Runs: a request from its first frame to its answer
// ---------------------------------------------------------------------------------------------
enum { W_NONE, W_TIME, W_UNTIL, W_ASYNC_OP };

struct Run {
    int conn = -1;
    uint64_t connGen = 0;
    Json id;                 // the request's id, echoed
    Json req;                // a batch, or one request
    bool single = true;      // not a batch: answered with its own result
    bool stopOnError = true;
    size_t at = 0;           // the batch step it is on
    Batch batch;
    Json results = Json::array();
    bool failed = false;
    std::string error;       // of a single request
    Json result;
    uint64_t seq = 0;
    bool journaled = false;
    int waiting = W_NONE;    // the wait its current step is in
    std::string asyncOpId;   // for W_ASYNC_OP
    double t0 = 0, deadline = 0, nextPoll = 0, every = 0;
    uint64_t frames = 0;
    uint64_t held = 0;       // frames in a row that all conditions of a "steady" wait have held
};
std::list<Run> g_runs;  // the parked ones
uint64_t g_runSeq = 0;
size_t parkedCount() { return g_runs.size(); }

bool isWaitOp(const std::string& op) { return op == "wait" || op == "until"; }

void startWait(Run& r, const Json& step, const std::string& op) {
    r.t0 = nowMs();
    r.frames = r.held = 0;
    if (op == "wait") {
        r.waiting = W_TIME;
        r.deadline = r.t0 + std::max(0.0, std::min(600000.0, step.num("ms", 0)));
    } else {
        r.waiting = W_UNTIL;
        r.deadline = r.t0 + std::max(0.0, std::min(3600000.0, step.num("timeout", 10000)));
        r.every = std::max(0.0, std::min(10000.0, step.num("every", 0)));
        r.nextPoll = 0;
    }
}

// true: the wait is over; out is the step's result, or err says why it failed.
bool pollWait(Run& r, const Json& step, Json& out, std::string& err) {
    const double now = nowMs();
    ++r.frames;
    if (r.waiting == W_TIME) {
        // {"op": "wait", "frames": n}: so many frames of the game, however long one takes.
        if (step.has("frames") ? double(r.frames) <= std::max(1.0, std::min(600.0, step.num("frames", 1))) : now < r.deadline) return false;
        out = Json::object().set("waited_ms", std::floor(now - r.t0)).set("frames", double(r.frames));
        return true;
    }
    if (now < r.nextPoll && now < r.deadline) return false;
    r.nextPoll = now + r.every;
    int fired = -1;
    double value = 0;
    uint64_t raw[4] = {};
    g_condSince = r.t0;
    // "steady": n: the wait is over when all of the conditions, not just one, have held for n frames in a row.
    const uint64_t steady = uint64_t(std::max(0.0, std::min(600.0, step.num("steady", 0))));
    int missing = -1;
    if (steady) {
        if (!evalAllRaw(step, &r.batch, missing, value, raw, err)) return true;
        r.held = missing < 0 ? r.held + 1 : 0;
        if (r.held >= steady) fired = 0;
    } else if (!evalCondsRaw(step, &r.batch, fired, value, raw, err)) return true;
    if (fired < 0 && now < r.deadline) return false;
    Json cells = Json::array();
    cells.a.reserve(4);
    for (int i = 0; i < 4; ++i) cells.push(hex(raw[i]));
    out = Json::object().set("fired", fired).set("timed_out", fired < 0).set("value", value).set("waited_ms", std::floor(now - r.t0)).set("frames", double(r.frames));
    out.set("cells", std::move(cells));
    if (steady) out.set("held", double(r.held)).set("missing", missing);
    return true;
}

// Takes a run as far as it goes this frame. true: it is finished.
bool advance(Run& r) {
    static const std::string kEmpty;
    const Json* steps = r.single ? nullptr : r.req.get("steps");
    const size_t count = r.single ? 1 : steps->a.size();
    if (!r.single && r.batch.cells.capacity() < count) {
        r.batch.cells.reserve(count);
        r.results.a.reserve(count);
    }
    bool stoppedNull = false;
    while (r.at < count) {
        const Json& step = r.single ? r.req : steps->a[r.at];
        const Json* opv = step.get("op");
        const std::string& op = (opv && opv->isStr()) ? opv->s : kEmpty;
        Json result;
        std::string e;
        StepCells cells;
        if (r.waiting == W_NONE && isWaitOp(op)) startWait(r, step, op);
        if (r.waiting == W_ASYNC_OP) {
            if (!ks::pollRuntimeOp(r.asyncOpId, result, e)) return false;
            r.waiting = W_NONE;
            r.asyncOpId.clear();
        } else if (r.waiting != W_NONE) {
            if (!pollWait(r, step, result, e)) return false;
            r.waiting = W_NONE;
        } else if (e.empty()) {
            if (!r.single && op == "batch") e = "a batch can't hold a batch";
            else {
                result = dispatch(step, &r.batch, &cells, e, r.conn, r.connGen);
                if (e.empty() && r.conn >= 0) ks::sceneNote(step);
                if (e.empty() && result.isObj() && !result.str("_asyncOpId").empty()) {
                    r.waiting = W_ASYNC_OP;
                    r.asyncOpId = result.str("_asyncOpId");
                    return false;
                }
            }
        }
        ++r.at;
        if (r.single) {
            r.error = e;
            r.result = std::move(result);
            return true;
        }
        r.batch.cells.push_back(cells);
        Json one = Json::object();
        if (e.empty()) one.set("ok", true).set("result", std::move(result));
        else one.set("ok", false).set("error", e), r.failed = true;
        r.results.push(std::move(one));
        if (r.failed && r.stopOnError) break;
        if (e.empty() && step.boolean("stop_if_null", false) && cells.valid) {
            const uint64_t sig = step.num("ret", 2) <= 1 ? cells.v[0] : (cells.v[0] | cells.v[1]);
            if (sig == 0) { stoppedNull = true; break; }
        }
    }
    if (!r.single) {
        r.result = Json::object().set("completed", int(r.results.a.size())).set("failed", r.failed).set("results", std::move(r.results));
        if (stoppedNull) r.result.set("stopped_null", true);
    }
    if (!r.single && !r.failed && r.req.has("read")) {
        Json bufsRead = readNamed(*r.req.get("read"), r.batch.storage.get(), r.error);
        if (r.error.empty()) r.result.set("buffers", std::move(bufsRead));
    }
    return true;
}

struct Step {
    Run* run;
    bool done;
};
void stepThunk(void* p) {
    Step* s = static_cast<Step*>(p);
    s->done = advance(*s->run);
}

// One go at a run, fault-guarded. true: finished, and its answer is written to its client (if that is still there).
bool step(Run& r) {
    Step s{&r, false};
    ks::BorrowScope who({r.conn, r.connGen, r.req.isObj() ? r.req.str("by") : std::string()});
    const unsigned code = sehCall(stepThunk, &s);
    if (code) {
        char b[120];
        snprintf(b, sizeof b, "the game faulted (0x%08X) while running \"%s\"; it was caught", code, r.req.str("op").c_str());
        r.error = b;
        r.single = true;
        s.done = true;
        g_each = nullptr;
        logLine((std::string("[Auteur] ") + b).c_str());
    }
    if (!s.done) return false;
    if (r.journaled) journal(code ? "!" : r.error.empty() ? "<" : "x", r.seq, code ? "faulted" : r.error.empty() ? "ok" : r.error);
    Json response = Json::object();
    response.set("id", r.id);
    if (r.error.empty()) response.set("ok", true).set("result", std::move(r.result));
    else response.set("ok", false).set("error", r.error);
    if (r.conn >= 0 && r.conn < kConns) {
        Conn& c = g_conns[r.conn];
        if (c.connected && c.gen == r.connGen) {
            attachNotices(c, response);
            response.write(c.out);
            c.out += '\n';
            if (c.out.size() - c.outPos >= 65536) flushConn(c);
        }
    }
    return true;
}

void serveJson(Json&& req, const std::string* rawLine, int conn) {
    Run r;
    r.conn = conn;
    r.connGen = g_conns[conn].gen;
    if (!req.isObj()) {
        r.error = "bad request: not a JSON object";
        r.at = 1;
        step(r);
        return;
    }
    if (const Json* id = req.get("id")) r.id = *id;
    ++g_requests;
    const std::string op = req.str("op");
    if (op == "cancel") {  // target is scoped to this connection generation. Omit it to end all its waits.
        int n = 0;
        const Json* target = req.get("target");
        const std::string targetDump = target ? target->dump() : std::string();
        for (auto it = g_runs.begin(); it != g_runs.end();) {
            if (it->conn != conn || it->connGen != r.connGen || (target && it->id.dump() != targetDump)) { ++it; continue; }
            if (it->waiting == W_ASYNC_OP && !it->asyncOpId.empty()) ks::cancelRuntimeOp(it->asyncOpId);
            it->single = true;
            it->error = "cancelled";
            it->at = size_t(-1) / 2;  // nothing left to run
            it->waiting = W_NONE;
            it->asyncOpId.clear();
            Run gone = std::move(*it);
            it = g_runs.erase(it);
            gone.req = Json::object();
            if (gone.journaled) journal("x", gone.seq, "cancelled");
            gone.journaled = false;
            Json response = Json::object();
            response.set("id", gone.id).set("ok", false).set("error", "cancelled");
            response.write(g_conns[conn].out);
            g_conns[conn].out += '\n';
            ++n;
        }
        r.req = Json::object().set("op", "ping");
        r.result = Json::object().set("cancelled", n);
        r.at = 1;
        step(r);
        return;
    }
    if (op == "batch") {
        const Json* steps = req.get("steps");
        if (!steps || !steps->isArr()) r.error = "batch: \"steps\" must be an array of requests";
        else if (steps->a.size() > 2048) r.error = "batch: more than 2048 steps";
        if (!r.error.empty()) { r.at = 1; r.req = Json::object().set("op", "batch"); step(r); return; }
        r.single = false;
        r.stopOnError = req.boolean("stop_on_error", true);
    }
    r.journaled = op == "call" || op == "batch" || op == "each" || op == "until" || op == "spawn" ||
                  op == "nearby" || op == "read" || op == "job.start" || ks::isRuntimeOp(op);
    r.seq = ++g_runSeq;
    if (r.journaled) journal(">", r.seq, rawLine ? *rawLine : req.dump());
    // What a named client addresses by handle is remembered (the harness asks which entities a trial acted on).
    if (!ks::runtimeConnClient(conn, r.connGen).empty()) ks::runtimeNoteAddressed(conn, r.connGen, req);
    r.req = std::move(req);
    if (!step(r)) g_runs.push_back(std::move(r));
}

void serve(const std::string& line, int conn) {
    std::string err;
    Json req;
    if (!Json::parse(line, req, err) || !req.isObj()) {
        Run r;
        r.conn = conn;
        r.connGen = g_conns[conn].gen;
        r.error = "bad request: " + (err.empty() ? std::string("not a JSON object") : err);
        r.at = 1;
        step(r);
        return;
    }
    const Json* opv = req.get("op");
    if (opv && opv->isStr() && opv->s == "multi") {
        Json* items = nullptr;
        for (auto& kv : req.o)
            if (kv.first == "items") { items = &kv.second; break; }
        if (!items || !items->isArr() || items->a.size() > 256) {
            Run r;
            r.conn = conn;
            r.connGen = g_conns[conn].gen;
            if (const Json* id = req.get("id")) r.id = *id;
            r.error = "multi: \"items\" must be an array of at most 256 requests";
            r.at = 1;
            step(r);
            return;
        }
        const uint64_t gen = g_conns[conn].gen;
        for (Json& item : items->a) {
            if (!g_conns[conn].connected || g_conns[conn].gen != gen) break;
            serveJson(std::move(item), nullptr, conn);
        }
        return;
    }
    serveJson(std::move(req), &line, conn);
}

// ---------------------------------------------------------------------------------------------
//  Jobs: a small program that runs inside the game, every frame or every N ms, for a bounded time
// ---------------------------------------------------------------------------------------------
struct Job {
    std::string name, state = "running", lastError;
    Json steps, conds, onStop;
    bool hasConds = false;
    // A trigger ("when"): the steps run only in the frame one of its conditions starts to hold, or holds at the start.
    Json when;
    std::vector<Json> whiles;              // the steps run only in the frames in which every one of these holds
    bool hasWhen = false, armed = true;    // armed: it has not fired since the condition last began to hold
    double cooldown = 0, heldFor = 0, holdsSince = 0, firedAt = 0, whenValue = 0;
    int times = 1, fires = 0, whenFired = -1;
    double every = 0, nextAt = 0, started = 0, endAt = 0, ended = 0;
    uint64_t ticks = 0;
    int badTicks = 0, fired = -1;
    double value = 0;
    Json last;                 // the last tick's results
    std::string client;        // the label of the client that started it: what its steps create is that client's
    std::deque<Json> history;  // the last `keep` ticks, when asked for
    size_t keep = 0;
};
std::list<Job> g_jobs;
constexpr size_t kMaxRunningJobs = 24, kMaxJobs = 64;
size_t runningJobs() {
    size_t n = 0;
    for (const Job& j : g_jobs) n += j.state == "running" ? 1 : 0;
    return n;
}

// The rules that stay (mcp/resident/): started by the resident program, but for its watch on the key that stops everything.
size_t stayingJobs() {
    size_t n = 0;
    for (const Job& j : g_jobs) n += j.state == "running" && j.client == "stay:resident" && j.name.rfind("stay:", 0) != 0 ? 1 : 0;
    return n;
}
// Whose job this is, when it stays in the game and somebody else asks: "" when nothing stands in the way.
std::string jobStaysFor(const Job& j) { return j.state == "running" ? ks::runtimeStaysFor(j.client) : std::string(); }

bool jobStepAllowed(const std::string& op) {
    return op == "call" || op == "each" || op == "text" || op == "rect" || op == "read" || op == "nearby" || op == "notify";
}

// Runs a list of steps in this frame. Gives the results; false when one failed (err says which and why).
bool runSteps(const Json& steps, Batch& batch, Json& results, std::string& err) {
    results = Json::array();
    batch.cells.reserve(steps.a.size());
    results.a.reserve(steps.a.size());
    for (size_t i = 0; i < steps.a.size(); ++i) {
        StepCells cells;
        std::string e;
        Json r = dispatch(steps.a[i], &batch, &cells, e);
        batch.cells.push_back(cells);
        if (!e.empty()) { err = "step " + std::to_string(i) + ": " + e; return false; }
        results.push(std::move(r));
    }
    return true;
}

void happened(const std::string& text) {
    Happening h{};
    h.seq = ++g_seq;
    h.at = nowMs();
    h.text = text;
    g_happenings.push_back(h);
    if (g_happenings.size() > kMaxHappenings) g_happenings.pop_front();
}

void endJob(Job& j, const char* state) {
    if (j.state != "running") return;
    j.state = state;
    j.ended = nowMs();
    ks::BorrowScope who({-1, 0, "job:" + j.name});
    if (j.onStop.isArr() && !j.onStop.a.empty()) {
        ks::RequestClientScope client(j.client);
        Batch batch;
        Json results;
        std::string e;
        if (!runSteps(j.onStop, batch, results, e) && j.lastError.empty()) j.lastError = "on_stop " + e;
    }
    ks::borrowScriptOver(-1, 0, "job:" + j.name);
    happened(j.name + " " + j.state);
    journal("#", 0, "job " + j.name + " " + j.state + (j.lastError.empty() ? "" : ": " + j.lastError));
}

// Does the job's trigger go off in this frame? False with a reason in err when its condition can't be read.
bool triggered(Job& j, double now, bool& due, std::string& err) {
    due = false;
    int hit = -1;
    double value = 0;
    g_condSince = std::max(j.started, j.firedAt);
    if (!evalCondsRaw(j.when, nullptr, hit, value, nullptr, err)) return false;
    if (hit < 0) { j.holdsSince = 0; j.armed = true; return true; }
    if (j.holdsSince == 0) j.holdsSince = now;
    if (!j.armed || now - j.holdsSince < j.heldFor || (j.fires && now - j.firedAt < j.cooldown)) return true;
    j.armed = false;
    j.firedAt = now;
    j.whenFired = hit;
    j.whenValue = value;
    ++j.fires;
    due = true;
    happened(j.name + " triggered");
    return true;
}

void tickJob(Job& j) {
    const double now = nowMs();
    if (now >= j.endAt) return endJob(j, j.hasConds || (j.hasWhen && !j.fires) ? "timed_out" : "done");
    if (now < j.nextAt) return;
    j.nextAt = now + j.every;
    ++j.ticks;
    ks::RequestClientScope client(j.client);
    ks::BorrowScope who({-1, 0, "job:" + j.name});
    Batch batch;
    std::string e;
    bool due = true;
    for (const Json& w : j.whiles) {
        int hit = -1;
        double value = 0;
        g_condSince = j.started;
        if (!evalCondsRaw(w, nullptr, hit, value, nullptr, e)) {
            j.lastError = "while: " + e;
            return endJob(j, "failed");
        }
        if (hit < 0) { due = false; break; }
    }
    if (due && j.hasWhen && !triggered(j, now, due, e)) {
        j.lastError = e;
        return endJob(j, "failed");
    }
    if (due) {
        Json results;
        if (!runSteps(j.steps, batch, results, e)) {
            j.lastError = e;
            if (j.hasWhen || ++j.badTicks >= 3) return endJob(j, "failed");  // three ticks in a row: it won't get better
            return;
        }
        j.badTicks = 0;
        if (j.keep) {
            j.history.push_back(results);
            if (j.history.size() > j.keep) j.history.pop_front();
        }
        j.last = std::move(results);
    }
    if (j.hasConds) {
        g_condSince = j.started;
        if (!evalCondsRaw(j.conds, &batch, j.fired, j.value, nullptr, e)) {
            j.lastError = e;
            return endJob(j, "failed");
        }
        if (j.fired >= 0) return endJob(j, "fired");
    }
    if (due && j.hasWhen && j.times > 0 && j.fires >= j.times) endJob(j, "fired");
}
void jobThunk(void* p) { tickJob(*static_cast<Job*>(p)); }
void endJobThunk(void* p) { endJob(*static_cast<Job*>(p), "stopped"); }
// Before the addon goes: a job's on_stop puts back what the job held, and nobody else will.
void endAllJobs() {
    for (Job& j : g_jobs)
        if (j.state == "running") sehCall(endJobThunk, &j);
}

void tickJobs(double deadline) {
    if (g_jobs.empty()) return;
    double now = nowMs();
    for (size_t left = g_jobs.size(); left && now < deadline; --left) {
        Job& j = g_jobs.front();
        g_jobs.splice(g_jobs.end(), g_jobs, g_jobs.begin());
        if (j.state != "running") continue;
        if (now < j.endAt && now < j.nextAt) continue;
        if (const unsigned code = sehCall(jobThunk, &j)) {
            char b[64];
            snprintf(b, sizeof b, "faulted (0x%08X)", code);
            j.lastError = b;
            j.onStop = Json();
            g_each = nullptr;
            endJob(j, "failed");
        }
        now = nowMs();
    }
}

Json jobJson(const Job& j, bool full, bool spec = false) {
    const double now = nowMs();
    Json o = Json::object();
    o.set("name", j.name).set("state", j.state).set("ticks", double(j.ticks));
    o.set("age_ms", std::floor((j.state == "running" ? now : j.ended) - j.started));
    if (j.state == "running") o.set("left_ms", std::floor(std::max(0.0, j.endAt - now)));
    if (j.fired >= 0) o.set("fired", j.fired).set("value", j.value);
    if (j.hasWhen) {
        o.set("fires", j.fires).set("times", j.times);
        if (j.fires) o.set("when_fired", j.whenFired).set("when_value", j.whenValue).set("fired_ago_ms", std::floor(now - j.firedAt));
    }
    if (!j.lastError.empty()) o.set("error", j.lastError);
    if (!j.client.empty()) o.set("client", j.client);
    if (spec) {  // what it was started with, for whoever starts it again later
        Json whiles = Json::array();
        for (const Json& w : j.whiles)
            if (const Json* c = w.get("conds"); c && c->isArr()) whiles.push(c->a[0]);
        Json r = Json::object().set("name", j.name).set("steps", j.steps).set("every", j.every).set("keep", double(j.keep));
        r.set("for_ms", std::floor(std::max(0.0, j.endAt - now)));
        if (j.onStop.isArr()) r.set("on_stop", j.onStop);
        if (const Json* c = j.conds.get("conds")) r.set("conds", *c);
        if (const Json* c = j.when.get("conds")) {
            r.set("when", Json::object().set("conds", *c).set("times", j.times).set("cooldown_ms", j.cooldown).set("held_ms", j.heldFor));
        }
        if (!whiles.a.empty()) r.set("while", std::move(whiles));
        o.set("spec", std::move(r));
    }
    if (full) {
        o.set("last", j.last);
        if (j.keep) {
            Json h = Json::array();
            for (const Json& x : j.history) h.push(x);
            o.set("history", std::move(h));
        }
    }
    return o;
}

// {"name", "steps": [...], "every": ms (0: every frame), "for_ms", "conds": [...] (ends it when one holds),
//  "on_stop": [...] (run once when it ends, however it ends), "keep": how many ticks of results to keep}
// With "when": {"conds": [...], "times": 1 (0: every time), "cooldown_ms", "held_ms"} the steps wait for a condition: they
// run in the frame it starts to hold (has held for held_ms), and again when it holds anew.
// With "while": [conditions] the steps run only in the frames in which all of them hold.
Json opJobStart(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    const Json* steps = req.get("steps");
    if (name.empty() || name.size() > 64) { err = "job.start: \"name\" is missing (at most 64 characters)"; return {}; }
    if (!steps || !steps->isArr() || steps->a.size() > 64) { err = "job.start: \"steps\" must be an array of at most 64 requests"; return {}; }
    for (const Json* list : {steps, req.get("on_stop")}) {
        if (!list) continue;
        if (!list->isArr() || list->a.size() > 64) { err = "job.start: \"on_stop\" must be an array of at most 64 requests"; return {}; }
        for (const Json& s : list->a)
            if (!jobStepAllowed(s.str("op"))) { err = "job.start: a job's steps can be call, each, read, nearby, text, rect or notify; not \"" + s.str("op") + "\""; return {}; }
    }
    for (const Job& j : g_jobs)
        if (j.name == name)
            if (const std::string stays = jobStaysFor(j); !stays.empty()) { err = "job.start: \"" + name + "\" is the name of a job of " + stays + ", which stays in the game without an agent: take another name, or end that with routines.stop(name)"; return {}; }
    for (Job& j : g_jobs)
        if (j.name == name) endJob(j, "replaced");
    g_jobs.remove_if([&](const Job& j) { return j.name == name; });
    if (runningJobs() >= kMaxRunningJobs) { err = "job.start: " + std::to_string(kMaxRunningJobs) + " jobs are running already (job.stop ends one)"; return {}; }
    while (g_jobs.size() >= kMaxJobs) {  // forget the oldest finished one
        auto old = g_jobs.end();
        for (auto it = g_jobs.begin(); it != g_jobs.end(); ++it)
            if (it->state != "running") { old = it; break; }
        if (old == g_jobs.end()) break;
        g_jobs.erase(old);
    }
    Job j;
    j.name = name;
    j.client = ks::runtimeRequestClient();
    j.steps = *steps;
    if (const Json* s = req.get("on_stop")) j.onStop = *s;
    if (req.get("conds")) { j.conds = Json::object().set("conds", *req.get("conds")); j.hasConds = true; }
    if (const Json* w = req.get("when")) {
        const Json* list = w->isObj() ? w->get("conds") : nullptr;
        if (!list || !list->isArr() || list->a.empty() || list->a.size() > 16) { err = "job.start: \"when\" needs \"conds\", an array of 1 to 16 conditions"; return {}; }
        j.when = Json::object().set("conds", *list);
        j.hasWhen = true;
        j.times = int(std::max(0.0, std::min(1e6, w->num("times", 1))));
        j.cooldown = std::max(0.0, w->num("cooldown_ms", 0));
        j.heldFor = std::max(0.0, w->num("held_ms", 0));
    }
    if (const Json* w = req.get("while")) {
        if (!w->isArr() || w->a.empty() || w->a.size() > 8) { err = "job.start: \"while\" is an array of 1 to 8 conditions"; return {}; }
        for (const Json& c : w->a) j.whiles.push_back(Json::object().set("conds", Json::array().push(c)));
    }
    j.every = std::max(0.0, std::min(600000.0, req.num("every", 0)));
    j.started = nowMs();
    j.endAt = j.started + std::max(1.0, std::min(7200000.0, req.num("for_ms", 60000)));
    j.keep = size_t(std::max(0.0, std::min(600.0, req.num("keep", 0))));
    g_jobs.push_back(std::move(j));
    return jobJson(g_jobs.back(), false);
}

Json opJobList(const Json& req) {
    const std::string name = req.str("name");
    Json list = Json::array();
    // renew_ms: the jobs of who asks get so much time from now. A rule that stays is held this way for a minute or two at a
    // time, so that it ends by itself, and puts back what it held, when the program that keeps it is gone.
    if (const double renew = req.num("renew_ms", 0); renew > 0)
        for (Job& j : g_jobs)
            if (j.state == "running" && !j.client.empty() && j.client == ks::runtimeRequestClient()) j.endAt = nowMs() + std::min(7200000.0, renew);
    const bool mine = req.boolean("mine", false);
    for (const Job& j : g_jobs)
        if (mine ? j.client == ks::runtimeRequestClient() : name.empty() || j.name == name) list.push(jobJson(j, !name.empty() || req.boolean("full", false), req.boolean("spec", false)));
    return Json::object().set("jobs", std::move(list));
}

Json opJobStop(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    const bool all = req.boolean("all", false);
    if (name.empty() && !all) { err = "job.stop: \"name\", or \"all\": true"; return {}; }
    const bool force = req.boolean("force", false);
    int n = 0, kept = 0;
    for (Job& j : g_jobs) {
        if (j.state != "running" || !(all || j.name == name)) continue;
        if (const std::string stays = force ? std::string() : jobStaysFor(j); !stays.empty()) {
            if (!all) { err = "job.stop: \"" + name + "\" belongs to " + stays + ", which stays in the game without an agent: routines.stop(name) ends that"; return {}; }
            ++kept;
            continue;
        }
        endJob(j, "stopped");
        ++n;
    }
    return Json::object().set("stopped", n).set("kept", kept);
}

// Requests are taken from the clients in turn until the slice is used or a whole round found nothing.
// (idle counts the clients in a row that had nothing: it used to be counted twice per client, which ended
// the round after one request and held a client that sends many at once to one request a frame.)
void drainIntake(int& nextConn, double deadline) {
    for (int idle = 0; idle < kConns && nowMs() < deadline;) {
        const int i = nextConn;
        nextConn = (nextConn + 1) % kConns;
        Conn& c = g_conns[i];
        if (!c.connected || c.inPos >= c.in.size()) { ++idle; continue; }
        const size_t nl = c.in.find('\n', c.inPos);
        if (nl == std::string::npos) { ++idle; continue; }
        std::string line(c.in.data() + c.inPos, nl - c.inPos);
        c.inPos = nl + 1;
        if (c.inPos >= c.in.size()) {
            c.in.clear();
            c.inPos = 0;
            if (c.in.capacity() > 262144) c.in.shrink_to_fit();
        } else if (c.inPos >= 65536) {
            c.in.erase(0, c.inPos);
            c.inPos = 0;
        }
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty()) continue;
        idle = 0;
        serve(line, i);
    }
}

// The game paused or went on: every client hears it at once, on a line of its own that answers no request, so its waits
// can stop their clocks (mcp/bridge.mjs) instead of giving up. A notice, which a script gets to read, is only worth it
// for a pause that lasts: the game makes many of its own for a few frames.
bool g_pauseNoticed = false;
void noticePause() {
    if (g_pauseNoticed) return;
    g_pauseNoticed = true;
    notice("paused", "the game is paused by " + ks::pauseWhy() + ": the world stands still, and what waits for it goes on afterwards");
}
void tellPause(bool paused, double lastedMs) {
    // For whoever reads the journal after a crash: whether the game stood in a pause then.
    journal("#", 0, paused ? "paused by " + ks::pauseWhy() : "goes on after " + std::to_string(int(lastedMs)) + " ms");
    if (!paused && std::exchange(g_pauseNoticed, false)) {
        char b[64];
        snprintf(b, sizeof b, "the game goes on after a pause of %.1f s", lastedMs / 1000.0);
        notice("resumed", b);
    }
    for (Conn& c : g_conns) {
        if (!c.connected) continue;
        Json line = Json::object().set("event", "pause").set("pause", ks::pauseJson().set("lastedMs", std::floor(lastedMs)));
        attachNotices(c, line);
        line.write(c.out);
        c.out += '\n';
    }
}

// What parked requests may do in a pause: a client that left is let go, and an operation about the pause is answered.
void runsInPause() {
    for (auto it = g_runs.begin(); it != g_runs.end();) {
        const bool gone = !g_conns[it->conn].connected || g_conns[it->conn].gen != it->connGen;
        if (gone && it->waiting == W_ASYNC_OP && !it->asyncOpId.empty()) ks::cancelRuntimeOp(it->asyncOpId);
        if (gone && it->journaled) journal("x", it->seq, "the client left");
        if (gone || (it->waiting == W_ASYNC_OP && step(*it))) it = g_runs.erase(it);
        else ++it;
    }
}

void scriptMain() {
    markerOpen();
    ks::runtimeInit();
    g_runtimeStarted = true;
    logLine((std::string("[Auteur] ") + kVersion + ": serving agents on \\\\.\\pipe\\auteur").c_str());
    double last = ks::realMs(), lastEnd = last, pausedAt = 0;
    for (;;) {
        ++g_ticks;
        const double real = ks::realMs(), gap = real - last;
        const bool wasPaused = ks::pausedNow(), paused = ks::pauseFrame(clients());
        // Time in which the world stood still counts for nothing here: not for a wait, a job, an operation's deadline or a
        // timeline's playhead. In a pause that is the whole frame; when no script ran (a loading screen, a hitch) it is
        // what passed since our last frame ended.
        if (wasPaused) ks::clockSkip(gap);
        else if (g_ticks > 1 && real - lastEnd > 1000) ks::clockSkip(real - lastEnd);
        const double t0 = nowMs();
        if (gap < 1000) g_frameMs += (gap - g_frameMs) * 0.05;
        if (g_ticks > 1 && !paused) watchGame(wasPaused ? 0 : gap);
        last = real;
        if (paused && !wasPaused) { pausedAt = real; tellPause(true, 0); }
        else if (wasPaused && !paused) tellPause(false, real - pausedAt);
        else if (paused && real - pausedAt > 1500) noticePause();
        ks::runtimeRecordStats(g_frameMs, g_runs.size(), runningJobs());
        ks::hudFrameBegins();
        // Always poll connected clients; keep at most two listening slots active so idle frames cost only two syscalls.
        int listening = 0;
        for (Conn& c : g_conns) {
            if (c.connected) pollConn(c);
            else if (c.h != INVALID_HANDLE_VALUE || listening < 2) {
                pollConn(c);
                if (!c.connected && c.h != INVALID_HANDLE_VALUE) ++listening;
            }
        }
        // Rotate first turn too: one indivisible native can use the entire frame.
        static int nextConn = 0;
        for (int turn = 0; turn < 3; ++turn) {
            const double deadline = t0 + kFrameBudgetMs * (turn + 1) / 3;
            const int work = (g_ticks + turn) % 3;
            if (paused && work != 2) {
                if (work == 0) { ks::runtimeTickPaused(deadline); runsInPause(); }
            } else if (work == 0) {
                ks::runtimeTick(deadline);
                if (!g_runs.empty()) {
                    double now = nowMs();
                    for (size_t left = g_runs.size(); left && now < deadline; --left) {
                        auto it = g_runs.begin();
                        const bool gone = !g_conns[it->conn].connected || g_conns[it->conn].gen != it->connGen;
                        if (gone) {
                            if (it->waiting == W_ASYNC_OP && !it->asyncOpId.empty()) ks::cancelRuntimeOp(it->asyncOpId);
                            if (it->journaled) journal("x", it->seq, "the client left");
                            g_runs.erase(it);
                            continue;
                        }
                        // Fast path: parked timers and throttled waits that aren't due yet need no SEH or advance().
                        if (it->waiting == W_TIME && now < it->deadline) {
                            ++it->frames;
                            g_runs.splice(g_runs.end(), g_runs, it);
                            continue;
                        }
                        if (it->waiting == W_UNTIL && it->every > 0 && now < it->nextPoll && now < it->deadline) {
                            ++it->frames;
                            g_runs.splice(g_runs.end(), g_runs, it);
                            continue;
                        }
                        if (step(*it)) g_runs.erase(it);
                        else g_runs.splice(g_runs.end(), g_runs, it);
                        now = nowMs();
                    }
                }
            } else if (work == 1) tickJobs(deadline);
            else drainIntake(nextConn, deadline);
        }
        // After all three turns got their fair slice, spend any remaining frame budget on buffered requests.
        bool hasBuffered = false;
        for (const Conn& c : g_conns)
            if (c.connected && c.inPos < c.in.size()) { hasBuffered = true; break; }
        if (hasBuffered && nowMs() < t0 + kFrameBudgetMs) drainIntake(nextConn, t0 + kFrameBudgetMs);
        for (Conn& c : g_conns)
            if (c.connected && c.outPos < c.out.size()) flushConn(c);
        if (g_reload) {
            g_reload = false;
            if (HMODULE vh = GetModuleHandleW(L"ViceHook.dll")) {
                if (auto reload = reinterpret_cast<void (*)()>(reinterpret_cast<void*>(GetProcAddress(vh, "requestPluginReload")))) {
                    // ViceHook purges the script fiber before FreeLibrary. Release resources
                    // here while camera, timeline and material cleanup can still call natives.
                    endAllJobs();
                    closePipes();  // first: a module may have to wait for the game before it can go (hdrframes.cpp)
                    ks::runtimeShutdown();
                    g_runtimeStarted = false;
                    reload();
                    return;
                }
            }
        }
        if (const double slow = ks::cameraTraceSlowMs(); slow > 0 && !paused) Sleep(DWORD(slow));  // asked for by a camera trace
        lastEnd = ks::realMs();
        WAIT(0);
    }
}

}  // namespace
void ks::lateNotice(const std::string& text) { notice("late", text); }
bool ks::condsHold(const Json& holder, int& missing, std::string& err) { double value = 0; return evalAllRaw(holder, nullptr, missing, value, nullptr, err); }

HMODULE ksModule() { return g_module; }
unsigned ksRawCallNative(uint64_t id, const uint64_t* cells, size_t n, uint64_t* out16, bool unsafe) {
    return rawCall(id, cells, n, out16, unsafe);
}
bool ksIsNativeRefused(uint64_t id) {
    return isRefused(id);
}
// Timelines share the job runner's batch references, native restrictions and until conditions.
bool ksTimelineCalls(const Json& steps, Json& result, std::string& err) {
    Batch batch;
    for (const auto& step : steps.a)
        if (step.str("op") != "call" || step.boolean("unsafe", false)) {
            err = "timeline cues accept only ordinary native calls";
            return false;
        }
    return runSteps(steps, batch, result, err);
}
bool ksTimelineCondition(const Json& condition, bool& truth, std::string& err) {
    double measured = 0;
    Json cells;
    if (condition.boolean("unsafe", false)) { err = "unsafe timeline condition"; return false; }
    g_condSince = nowMs() - 250;  // a key counts when it was pressed just now
    return evalCond(condition, nullptr, truth, measured, cells, err);
}
int ksStopJob(const std::string& name) {
    int n = 0;
    for (Job& j : g_jobs)
        if (j.state == "running" && j.name == name) { endJob(j, "stopped"); ++n; }
    return n;
}
void ksSetMarkerMeta(const char* op, const char* phase, const char* target) {
    snprintf(g_marker->op, sizeof g_marker->op, "%s", op ? op : "");
    snprintf(g_marker->phase, sizeof g_marker->phase, "%s", phase ? phase : "");
    snprintf(g_marker->target, sizeof g_marker->target, "%s", target ? target : "");
}
void ksJournalLine(const char* mark, uint64_t seq, const std::string& text) {
    journal(mark, seq, text);
}
void ksSetMarkerFlight(const char* text) {
    snprintf(g_marker->flight, sizeof g_marker->flight, "%s", text ? text : "");
}

extern "C" __declspec(dllexport) const char* auteurSoundSources() { return AUTEUR_SOUND_SOURCES; }
BOOL APIENTRY DllMain(HMODULE module, DWORD reason, LPVOID reserved) {
    if (ks::soundCopy(module)) return TRUE;  // the copy of this file that only hears the game's sound (ownoutput.h)
    if (reason == DLL_PROCESS_ATTACH) {
        g_module = module;
        // The static CRT (/MT) and thread-local state need thread notifications.
        scriptRegister(module, scriptMain);
        // The clients are let go before anything else of ours is, and also when this DLL has to stay in the process
        // (hdrframes.cpp) and never gets its DLL_PROCESS_DETACH. ViceHook 0.10.0 and newer.
        if (HMODULE vh = GetModuleHandleW(L"ViceHook.dll"))
            if (auto before = reinterpret_cast<void (*)(HMODULE, void (*)())>(reinterpret_cast<void*>(GetProcAddress(vh, "unloadHandlerRegister")))) before(module, closePipes);
    } else if (reason == DLL_PROCESS_DETACH && !reserved) {
        // External reload (Insert), or a plugin unloaded before its first tick.
        if (g_runtimeStarted) { endAllJobs(); ks::runtimeShutdown(); }
        if (g_keysWatched) keyboardHandlerUnregister(onKey);
        scriptUnregister(module);
        closePipes();
        markerClose();
        if (g_journal != INVALID_HANDLE_VALUE) CloseHandle(g_journal);
    }
    return TRUE;
}
