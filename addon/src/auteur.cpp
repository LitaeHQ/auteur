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
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cmath>
#include <deque>
#include <list>
#include <set>
#include <string>
#include <utility>
#include <vector>

#include "main.h"  // ViceHook SDK

#include "json.h"
#include "runtime/runtime.h"

namespace {
constexpr const char* kVersion = "1.0.0";
constexpr int kProtocol = 4;
constexpr const wchar_t* kPipeName = L"\\\\.\\pipe\\auteur";
constexpr int kConns = 12;                // clients at once (an agent's MCP server each)
constexpr DWORD kPipeBuffer = 1 << 20;
constexpr size_t kMaxLine = 8u << 20;     // a request line longer than this drops the client
constexpr double kFrameBudgetMs = 8.0;    // requests are served until this much of a frame is used

HMODULE g_module = nullptr;
uint64_t g_requests = 0, g_ticks = 0;
bool g_reload = false;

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
double nowMs() {
    static LARGE_INTEGER freq = [] { LARGE_INTEGER f; QueryPerformanceFrequency(&f); return f; }();
    LARGE_INTEGER c;
    QueryPerformanceCounter(&c);
    return double(c.QuadPart) * 1000.0 / double(freq.QuadPart);
}

std::string hex(uint64_t v) {
    char b[24];
    snprintf(b, sizeof b, "0x%llX", static_cast<unsigned long long>(v));
    return b;
}

// "0x1F", "31" or "-5" as one 64-bit cell.
bool parseCell(const std::string& s, uint64_t& out) {
    if (s.empty()) return false;
    char* end = nullptr;
    const bool isHex = s.size() > 2 && s[0] == '0' && (s[1] == 'x' || s[1] == 'X');
    if (s[0] == '-') out = uint64_t(strtoll(s.c_str(), &end, 10));
    else out = strtoull(s.c_str(), &end, isHex ? 16 : 10);
    return end != s.c_str() && *end == 0;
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
};
constexpr uint32_t kMarkerMagic = 0x574E534B;  // "KSNW"
Marker g_noMarker{};
Marker* g_marker = &g_noMarker;

void markerOpen() {
    if (g_marker != &g_noMarker) return;
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    wchar_t path[MAX_PATH * 2];
    if (!vh || !GetModuleFileNameW(vh, path, DWORD(std::size(path)))) return;
    std::wstring p = path;
    const size_t slash = p.find_last_of(L"\\/");
    p = (slash == std::wstring::npos ? std::wstring() : p.substr(0, slash + 1)) + L"Auteur.now";
    HANDLE f = CreateFileW(p.c_str(), GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
                           OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return;
    HANDLE m = CreateFileMappingW(f, nullptr, PAGE_READWRITE, 0, sizeof(Marker), nullptr);
    void* v = m ? MapViewOfFile(m, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(Marker)) : nullptr;
    if (m) CloseHandle(m);
    CloseHandle(f);
    if (!v) return;
    Marker* mk = static_cast<Marker*>(v);
    if (mk->magic == kMarkerMagic && mk->state == 1 && mk->pid != GetCurrentProcessId())
        journal("#", 0, "died process " + std::to_string(mk->pid) + " stopped inside native " + hex(mk->native) + " build " + std::to_string(mk->build));
    mk->magic = kMarkerMagic;
    mk->pid = GetCurrentProcessId();
    mk->native = 0;
    mk->state = 0;
    mk->count = 0;
    mk->build = getGameVersion();
    g_marker = mk;
}
void markerClose() {
    if (g_marker == &g_noMarker) return;
    UnmapViewOfFile(g_marker);
    g_marker = &g_noMarker;
}

// One native call, with its own fault guard (plain data only: a function with __try can't hold C++ objects). Gives
// 0, or the fault's code: the caller's other calls go on.
unsigned rawCall(uint64_t id, const uint64_t* cells, size_t n, uint64_t* out16) {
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
    return code;
}
std::string faultText(uint64_t id, unsigned code) {
    char b[120];
    snprintf(b, sizeof b, "native 0x%llX faulted (0x%08X) with these arguments; it was caught and the game goes on",
             static_cast<unsigned long long>(id), code);
    return b;
}

// Committed, readable and not a guard page.
bool readable(uint64_t p) {
    if (p < 0x10000 || p > 0x7FFFFFFEFFFFull) return false;
    MEMORY_BASIC_INFORMATION mi;
    return VirtualQuery(reinterpret_cast<void*>(p), &mi, sizeof(mi)) && mi.State == MEM_COMMIT &&
           !(mi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) && (mi.Protect & 0xEE);
}
bool readMem(uint64_t p, void* out, size_t n) {
    if (!n || !readable(p) || !readable(p + n - 1)) return false;
    __try {
        memcpy(out, reinterpret_cast<const void*>(p), n);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        return false;
    }
}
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
};
Conn g_conns[kConns];
char g_readBuf[65536];

void dropConn(Conn& c) {
    const int idx = int(&c - g_conns);
    if (idx >= 0 && idx < kConns) ks::runtimeOnClientDisconnect(idx, c.gen);
    if (c.h != INVALID_HANDLE_VALUE) DisconnectNamedPipe(c.h);
    c.connected = false;
    ++c.gen;
    c.in.clear();
    c.out.clear();
}

void pollConn(Conn& c) {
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
        if (e == ERROR_PIPE_CONNECTED) c.connected = true;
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
        c.in.append(g_readBuf, got);
        if (c.in.size() > kMaxLine) return dropConn(c);
    }
}

void flushConn(Conn& c) {
    while (c.connected && !c.out.empty()) {
        DWORD wrote = 0;
        if (!WriteFile(c.h, c.out.data(), DWORD(std::min<size_t>(c.out.size(), 65536)), &wrote, nullptr)) return dropConn(c);
        if (!wrote) break;  // the pipe is full: the rest next frame
        c.out.erase(0, wrote);
    }
}

int clients() {
    int n = 0;
    for (const Conn& c : g_conns) n += c.connected ? 1 : 0;
    return n;
}

void closePipes() {
    for (Conn& c : g_conns) {
        if (c.h != INVALID_HANDLE_VALUE) {
            DisconnectNamedPipe(c.h);
            CloseHandle(c.h);
        }
        c = Conn{};
    }
}

// ---------------------------------------------------------------------------------------------
//  Natives
// ---------------------------------------------------------------------------------------------
struct Scratch {  // what a call's arguments point into; lives until the call's result is written
    std::deque<std::string> strings;
    std::deque<std::vector<uint8_t>> bufs;
};
struct Batch {  // each finished step's result cells, for "$step.cell" arguments
    std::vector<std::vector<uint64_t>> cells;
};
struct Ent {
    uint64_t a = 0, b = 0;
};
const Ent* g_each = nullptr;  // while an "each" runs: the entity "$e.0" / "$e.1" stand for

// One argument cell. A number or "0x.." is the cell itself; {"f": 1.5} a float; {"s": "text"} a pointer to the text;
// {"buf": 64} a pointer to that many zeroed bytes (given back after the call); "$2.0" cell 0 of batch step 2.
bool toCell(const Json& v, Scratch& sc, const Batch* batch, uint64_t& out, std::string& err) {
    switch (v.t) {
    case Json::Bool: out = v.b ? 1 : 0; return true;
    case Json::Num:
        if (v.n != std::floor(v.n)) { err = "a float argument must be written {\"f\": value}"; return false; }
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
                cell >= batch->cells[step].size()) {
                err = "bad result reference " + v.s + " (\"$step.cell\" of an earlier call in the same batch)";
                return false;
            }
            out = batch->cells[step][cell];
            return true;
        }
        if (!parseCell(v.s, out)) { err = "bad cell \"" + v.s + "\" (a number or \"0x...\")"; return false; }
        return true;
    case Json::Obj:
        if (const Json* f = v.get("f")) {
            const float x = float(f->n);
            uint32_t bits;
            memcpy(&bits, &x, 4);
            out = bits;
            return true;
        }
        if (const Json* s = v.get("s")) {
            sc.strings.push_back(s->s);
            out = reinterpret_cast<uint64_t>(sc.strings.back().c_str());
            return true;
        }
        if (const Json* b = v.get("buf")) {
            const size_t n = size_t(std::max(8.0, std::min(65536.0, b->n)));
            sc.bufs.emplace_back(n, uint8_t(0));
            out = reinterpret_cast<uint64_t>(sc.bufs.back().data());
            return true;
        }
        if (const Json* c = v.get("cells")) {  // a pointer to these cells: an entity passed by reference (DELETE_VEHICLE)
            if (!c->isArr() || c->a.empty() || c->a.size() > 32) { err = "\"cells\" must be an array of 1 to 32 cells"; return false; }
            std::vector<uint8_t> bytes(std::max<size_t>(16, c->a.size() * 8), uint8_t(0));
            for (size_t i = 0; i < c->a.size(); ++i) {
                uint64_t cell = 0;
                if (c->a[i].isObj() || !toCell(c->a[i], sc, batch, cell, err)) { if (err.empty()) err = "bad cell in \"cells\""; return false; }
                memcpy(bytes.data() + i * 8, &cell, 8);
            }
            sc.bufs.push_back(std::move(bytes));
            out = reinterpret_cast<uint64_t>(sc.bufs.back().data());
            return true;
        }
        err = "an object argument must be {\"f\": float}, {\"s\": \"text\"}, {\"buf\": bytes} or {\"cells\": [...]}";
        return false;
    default:
        err = "bad argument";
        return false;
    }
}

Json opCall(const Json& req, const Batch* batch, std::vector<uint64_t>* cellsOut, std::string& err) {
    uint64_t id = 0;
    if (!parseCell(req.str("id"), id)) { err = "call: \"id\" must be a native id such as \"0x95BE623A0D24F67E\""; return {}; }
    if (!nativeExists(id)) { err = "native " + hex(id) + " is not in this game build"; return {}; }
    Scratch sc;
    std::vector<uint64_t> cells;
    if (const Json* args = req.get("args")) {
        if (!args->isArr()) { err = "call: \"args\" must be an array of cells"; return {}; }
        for (const Json& a : args->a) {
            uint64_t c = 0;
            if (!toCell(a, sc, batch, c, err)) return {};
            cells.push_back(c);
        }
    }
    if (cells.size() > 32) { err = "call: more than 32 argument cells"; return {}; }
    const int ret = int(std::max(0.0, std::min(16.0, req.num("ret", 2))));
    uint64_t r[16] = {};
    if (const unsigned code = rawCall(id, cells.data(), cells.size(), r)) {
        err = faultText(id, code);
        logLine(("[Auteur] " + err).c_str());
        return {};
    }
    Json out = Json::object();
    Json rc = Json::array();
    for (int i = 0; i < ret; ++i) rc.push(hex(r[i]));
    out.set("cells", std::move(rc));
    if (req.boolean("str", false)) {
        static char text[4096];
        out.set("str", readString(r[0], text, sizeof text) >= 0 ? Json(text) : Json());
    }
    if (!sc.bufs.empty()) {
        Json bufs = Json::array();
        for (const auto& b : sc.bufs) bufs.push(hexBytes(b.data(), b.size()));
        out.set("bufs", std::move(bufs));
        // "managed": the native put a pointer to one of the game's own arrays in a buffer's first cell (the nearby
        // lists, a vehicle's presets): {type, ?, count, ?, element type, elements...}. Its elements, "stride" bytes each.
        if (req.boolean("managed", false)) {
            const size_t stride = size_t(std::max(1.0, std::min(64.0, req.num("stride", 16))));
            Json arrays = Json::array();
            for (const auto& b : sc.bufs) {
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
    if (cellsOut) cellsOut->assign(r, r + 16);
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
    std::vector<uint64_t> cells(size_t(count) * 2);
    if (count && !readMem(arr + 0x28, cells.data(), cells.size() * 8)) return false;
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
bool entFrom(const Json& j, Scratch& sc, const Batch* batch, Ent& e, std::string& err) {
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
    Scratch sc;
    if (const Json* of = req.get("of")) { if (!entFrom(*of, sc, batch, who, err)) return {}; }
    else if (!playerPed(who)) { err = "nearby: no ped to ask (the player isn't in the world yet)"; return {}; }
    std::vector<Ent> p, v;
    const int hops = int(std::max(0.0, std::min(3.0, req.num("hops", 0))));
    const bool read = discover(who, hops, size_t(std::max(1.0, std::min(1024.0, req.num("max", 512)))), peds, !peds, p, v);
    Json out = Json::array();
    for (const Ent& e : peds ? p : v) out.push(entJson(e));
    return Json::object().set("list_read", read).set("of", entJson(who)).set("entities", std::move(out));
}

// The same natives asked of many entities, in this frame. The entities are given ("over"), or found here ("nearby":
// {hops, max, of}). "calls" is the list asked of every one; "ped_calls" / "vehicle_calls" only of that kind. In a
// call's args "$e.0", "$e.1" are the entity and "$k.c" a result cell of call k for the same entity.
Json opEach(const Json& req, const Batch* batch, std::string& err) {
    std::vector<Ent> peds, vehicles, given;
    Json out = Json::object();
    Scratch sc;
    if (const Json* over = req.get("over")) {
        if (!over->isArr() || over->a.size() > 2048) { err = "each: \"over\" must be an array of at most 2048 entities"; return {}; }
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
    int faults = 0;
    std::string firstError;
    auto ask = [&](const std::vector<Ent>& list, const Json* own) {
        Json items = Json::array();
        for (const Ent& e : list) {
            g_each = &e;
            Batch local;
            Json results = Json::array();
            for (const Json* set : {common, own}) {
                if (!set || !set->isArr()) continue;
                for (const Json& call : set->a) {
                    std::vector<uint64_t> cells;
                    std::string e2;
                    Json r = call.isObj() ? opCall(call, &local, &cells, e2) : Json();
                    if (!call.isObj()) e2 = "each: a call must be {\"id\", \"args\", \"ret\"}";
                    local.cells.push_back(std::move(cells));
                    if (!e2.empty()) {
                        ++faults;
                        if (firstError.empty()) firstError = e2;
                        results.push(Json());
                    } else if (const Json* rc = r.get("cells")) {
                        results.push(*rc);
                    } else results.push(Json());
                }
            }
            items.push(Json::object().set("e", entJson(e)).set("r", std::move(results)));
        }
        g_each = nullptr;
        return items;
    };
    if (req.get("over")) out.set("items", ask(given, nullptr));
    else {
        out.set("peds", ask(peds, req.get("ped_calls")));
        out.set("vehicles", ask(vehicles, req.get("vehicle_calls")));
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

// One condition: {"id", "args", "as", "cell", "cmp", "value"}: call the native, read a number, compare.
bool evalCond(const Json& c, const Batch* batch, bool& truth, double& measured, Json& cellsOut, std::string& err) {
    uint64_t id = 0;
    if (!parseCell(c.str("id"), id) || !nativeExists(id)) { err = "a condition needs \"id\": a native of this game build"; return false; }
    Scratch sc;
    uint64_t cells[32];
    size_t n = 0;
    if (const Json* args = c.get("args")) {
        if (!args->isArr() || args->a.size() > 32) { err = "a condition's \"args\" must be an array of at most 32 cells"; return false; }
        for (const Json& a : args->a)
            if (!toCell(a, sc, batch, cells[n++], err)) return false;
    }
    uint64_t r[16] = {};
    if (const unsigned code = rawCall(id, cells, n, r)) { err = faultText(id, code); return false; }
    measured = readNumber(c, r);
    truth = compare(measured, c.str("cmp", "!="), c.num("value", 0));
    cellsOut = Json::array();
    for (int i = 0; i < 4; ++i) cellsOut.push(hex(r[i]));
    return true;
}

// "conds": several, the first that holds wins (its index is "fired"); or the request itself is the one condition.
bool evalConds(const Json& holder, const Batch* batch, int& fired, double& value, Json& cells, std::string& err) {
    fired = -1;
    const Json* list = holder.get("conds");
    if (!list) {
        bool truth = false;
        if (!evalCond(holder, batch, truth, value, cells, err)) return false;
        if (truth) fired = 0;
        return true;
    }
    if (!list->isArr() || list->a.empty() || list->a.size() > 16) { err = "\"conds\" must be an array of 1 to 16 conditions"; return false; }
    for (size_t i = 0; i < list->a.size(); ++i) {
        bool truth = false;
        double v = 0;
        Json c;
        if (!evalCond(list->a[i], batch, truth, v, c, err)) return false;
        if (i == 0 || truth) { value = v; cells = std::move(c); }
        if (truth) { fired = int(i); return true; }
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
        drawRect(x, y, float(req.num("w", 0.1)), float(req.num("h", 0.02)), colour(req, 0x000000A0));
        return Json::object();
    }
    std::string text = req.str("text");
    if (const Json* vals = req.get("vals")) {
        if (!vals->isArr() || vals->a.size() > 10) { err = "text: \"vals\" must be an array of at most 10"; return {}; }
        for (size_t i = 0; i < vals->a.size(); ++i) {
            const Json& v = vals->a[i];
            const size_t step = size_t(std::max(0.0, v.num("step", 0)));
            char num[48] = "?";
            if (batch && step < batch->cells.size() && batch->cells[step].size() >= 16)
                snprintf(num, sizeof num, "%.*f", int(std::max(0.0, std::min(4.0, v.num("dp", 0)))), readNumber(v, batch->cells[step].data()) * v.num("mul", 1));
            const std::string mark = "{" + std::to_string(i) + "}";
            for (size_t at; (at = text.find(mark)) != std::string::npos;) text.replace(at, mark.size(), num);
        }
    }
    if (text.empty()) { err = "text: \"text\" is missing"; return {}; }
    drawText(text.substr(0, 300).c_str(), x, y, float(req.num("size", 0.02)), colour(req, 0xFFFFFFFF), int(req.num("align", 1)));
    return Json::object();
}

// ---------------------------------------------------------------------------------------------
//  Requests
// ---------------------------------------------------------------------------------------------
double g_frameMs = 16.7;
size_t parkedCount();
size_t runningJobs();

Json opHello() {
    Json out = Json::object();
    out.set("auteur", kVersion).set("protocol", kProtocol);
    out.set("instance", ks::runtimeInstanceId()).set("capability_rev", ks::kCapabilityRevision);
    out.set("scheduler", Json::object().set("frame_budget_ms", kFrameBudgetMs).set("max_conns", kConns));
    out.set("game_build", getGameVersion()).set("vicehook", hex(getHookVersion()));
    out.set("mods_dir", folderOfModule(L"ViceHook.dll")).set("pid", double(GetCurrentProcessId()));
    out.set("base", hex(reinterpret_cast<uint64_t>(getGameBase())));
    out.set("ticks", double(g_ticks)).set("requests", double(g_requests)).set("clients", clients());
    out.set("frame_ms", std::floor(g_frameMs * 10) / 10).set("waiting", double(parkedCount())).set("jobs", double(runningJobs()));
    out.set("native_calls", double(g_marker->count));
    out.set("events_seq", double(g_seq)).set("simulator", ks::simAdapter() != nullptr);
    return out;
}

Json opJobStart(const Json& req, std::string& err);
Json opJobList(const Json& req);
Json opJobStop(const Json& req, std::string& err);

// Everything that answers within the frame. (wait and until take frames: see Run.)
Json dispatch(const Json& req, Batch* batch, std::vector<uint64_t>* cellsOut, std::string& err, int conn = -1, uint64_t connGen = 0) {
    const std::string op = req.str("op");
    if (op == "hello") return opHello();
    if (op == "ping") return Json::object().set("ticks", double(g_ticks)).set("frame_ms", std::floor(g_frameMs * 10) / 10);
    if (ks::isRuntimeOp(op)) return ks::dispatchRuntimeOp(op, req, conn, connGen, err);
    if (op == "call") return opCall(req, batch, cellsOut, err);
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
};
std::list<Run> g_runs;  // the parked ones
uint64_t g_runSeq = 0;
size_t parkedCount() { return g_runs.size(); }

bool isWaitOp(const std::string& op) { return op == "wait" || op == "until"; }

void startWait(Run& r, const Json& step, const std::string& op) {
    r.t0 = nowMs();
    r.frames = 0;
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
        if (now < r.deadline) return false;
        out = Json::object().set("waited_ms", std::floor(now - r.t0));
        return true;
    }
    if (now < r.nextPoll && now < r.deadline) return false;
    r.nextPoll = now + r.every;
    int fired = -1;
    double value = 0;
    Json cells;
    if (!evalConds(step, &r.batch, fired, value, cells, err)) return true;
    if (fired < 0 && now < r.deadline) return false;
    out = Json::object().set("fired", fired).set("timed_out", fired < 0).set("value", value).set("waited_ms", std::floor(now - r.t0)).set("frames", double(r.frames));
    out.set("cells", std::move(cells));
    return true;
}

// Takes a run as far as it goes this frame. true: it is finished.
bool advance(Run& r) {
    const Json* steps = r.single ? nullptr : r.req.get("steps");
    const size_t count = r.single ? 1 : steps->a.size();
    while (r.at < count) {
        const Json& step = r.single ? r.req : steps->a[r.at];
        const std::string op = step.str("op");
        Json result;
        std::string e;
        std::vector<uint64_t> cells;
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
        r.batch.cells.push_back(std::move(cells));
        Json one = Json::object();
        if (e.empty()) one.set("ok", true).set("result", std::move(result));
        else one.set("ok", false).set("error", e), r.failed = true;
        r.results.push(std::move(one));
        if (r.failed && r.stopOnError) break;
    }
    if (!r.single) r.result = Json::object().set("completed", int(r.results.a.size())).set("failed", r.failed).set("results", std::move(r.results));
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
            c.out += response.dump();
            c.out += '\n';
            flushConn(c);
        }
    }
    return true;
}

void serve(const std::string& line, int conn) {
    Run r;
    r.conn = conn;
    r.connGen = g_conns[conn].gen;
    std::string err;
    Json req;
    if (!Json::parse(line, req, err) || !req.isObj()) {
        r.error = "bad request: " + (err.empty() ? std::string("not a JSON object") : err);
        r.at = 1;
        step(r);
        return;
    }
    if (const Json* id = req.get("id")) r.id = *id;
    ++g_requests;
    const std::string op = req.str("op");
    if (op == "cancel") {  // target is scoped to this connection generation. Omit it to end all its waits.
        int n = 0;
        for (auto it = g_runs.begin(); it != g_runs.end();) {
            if (it->conn != conn || it->connGen != r.connGen || (req.get("target") && it->id.dump() != req.get("target")->dump())) { ++it; continue; }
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
            g_conns[conn].out += response.dump();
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
    if (r.journaled) journal(">", r.seq, line);
    r.req = std::move(req);
    if (!step(r)) g_runs.push_back(std::move(r));
}

// ---------------------------------------------------------------------------------------------
//  Jobs: a small program that runs inside the game, every frame or every N ms, for a bounded time
// ---------------------------------------------------------------------------------------------
struct Job {
    std::string name, state = "running", lastError;
    Json steps, conds, onStop;
    bool hasConds = false;
    double every = 0, nextAt = 0, started = 0, endAt = 0, ended = 0;
    uint64_t ticks = 0;
    int badTicks = 0, fired = -1;
    double value = 0;
    Json last;                 // the last tick's results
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

bool jobStepAllowed(const std::string& op) {
    return op == "call" || op == "each" || op == "text" || op == "rect" || op == "read" || op == "nearby" || op == "notify";
}

// Runs a list of steps in this frame. Gives the results; false when one failed (err says which and why).
bool runSteps(const Json& steps, Batch& batch, Json& results, std::string& err) {
    results = Json::array();
    for (size_t i = 0; i < steps.a.size(); ++i) {
        std::vector<uint64_t> cells;
        std::string e;
        Json r = dispatch(steps.a[i], &batch, &cells, e);
        batch.cells.push_back(std::move(cells));
        if (!e.empty()) { err = "step " + std::to_string(i) + ": " + e; return false; }
        results.push(std::move(r));
    }
    return true;
}

void endJob(Job& j, const char* state) {
    if (j.state != "running") return;
    j.state = state;
    j.ended = nowMs();
    if (j.onStop.isArr() && !j.onStop.a.empty()) {
        Batch batch;
        Json results;
        std::string e;
        if (!runSteps(j.onStop, batch, results, e) && j.lastError.empty()) j.lastError = "on_stop " + e;
    }
    Happening h{};
    h.seq = ++g_seq;
    h.at = nowMs();
    h.text = j.name + " " + j.state;
    g_happenings.push_back(h);
    if (g_happenings.size() > kMaxHappenings) g_happenings.pop_front();
    journal("#", 0, "job " + j.name + " " + j.state + (j.lastError.empty() ? "" : ": " + j.lastError));
}

void tickJob(Job& j) {
    const double now = nowMs();
    if (now >= j.endAt) return endJob(j, j.hasConds ? "timed_out" : "done");
    if (now < j.nextAt) return;
    j.nextAt = now + j.every;
    ++j.ticks;
    Batch batch;
    Json results;
    std::string e;
    if (!runSteps(j.steps, batch, results, e)) {
        j.lastError = e;
        if (++j.badTicks >= 3) return endJob(j, "failed");  // three ticks in a row: it won't get better
        return;
    }
    j.badTicks = 0;
    if (j.keep) {
        j.history.push_back(results);
        if (j.history.size() > j.keep) j.history.pop_front();
    }
    j.last = std::move(results);
    if (j.hasConds) {
        Json cells;
        if (!evalConds(j.conds, &batch, j.fired, j.value, cells, e)) {
            j.lastError = e;
            return endJob(j, "failed");
        }
        if (j.fired >= 0) return endJob(j, "fired");
    }
}
void jobThunk(void* p) { tickJob(*static_cast<Job*>(p)); }

void tickJobs(double deadline) {
    for (size_t left = g_jobs.size(); left && nowMs() < deadline; --left) {
        Job& j = g_jobs.front();
        g_jobs.splice(g_jobs.end(), g_jobs, g_jobs.begin());
        if (j.state != "running") continue;
        if (const unsigned code = sehCall(jobThunk, &j)) {
            char b[64];
            snprintf(b, sizeof b, "faulted (0x%08X)", code);
            j.lastError = b;
            j.onStop = Json();
            g_each = nullptr;
            endJob(j, "failed");
        }
    }
}

Json jobJson(const Job& j, bool full) {
    const double now = nowMs();
    Json o = Json::object();
    o.set("name", j.name).set("state", j.state).set("ticks", double(j.ticks));
    o.set("age_ms", std::floor((j.state == "running" ? now : j.ended) - j.started));
    if (j.state == "running") o.set("left_ms", std::floor(std::max(0.0, j.endAt - now)));
    if (j.fired >= 0) o.set("fired", j.fired).set("value", j.value);
    if (!j.lastError.empty()) o.set("error", j.lastError);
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
    j.steps = *steps;
    if (const Json* s = req.get("on_stop")) j.onStop = *s;
    if (req.get("conds")) { j.conds = Json::object().set("conds", *req.get("conds")); j.hasConds = true; }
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
    for (const Job& j : g_jobs)
        if (name.empty() || j.name == name) list.push(jobJson(j, !name.empty() || req.boolean("full", false)));
    return Json::object().set("jobs", std::move(list));
}

Json opJobStop(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    const bool all = req.boolean("all", false);
    if (name.empty() && !all) { err = "job.stop: \"name\", or \"all\": true"; return {}; }
    int n = 0;
    for (Job& j : g_jobs)
        if (j.state == "running" && (all || j.name == name)) { endJob(j, "stopped"); ++n; }
    return Json::object().set("stopped", n);
}

void scriptMain() {
    markerOpen();
    ks::runtimeInit();
    logLine((std::string("[Auteur] ") + kVersion + ": serving agents on \\\\.\\pipe\\auteur").c_str());
    double last = nowMs();
    for (;;) {
        ++g_ticks;
        const double t0 = nowMs();
        if (t0 - last < 1000) g_frameMs += ((t0 - last) - g_frameMs) * 0.05;
        last = t0;
        ks::runtimeRecordStats(g_frameMs, g_runs.size(), runningJobs());
        for (Conn& c : g_conns) pollConn(c);
        // Rotate first turn too: one indivisible native can use the entire frame.
        static int nextConn = 0;
        for (int turn = 0; turn < 3; ++turn) {
            const double deadline = t0 + kFrameBudgetMs * (turn + 1) / 3;
            const int work = (g_ticks + turn) % 3;
            if (work == 0) {
                ks::runtimeTick(deadline);
                for (size_t left = g_runs.size(); left && nowMs() < deadline; --left) {
                    auto it = g_runs.begin();
                    const bool gone = !g_conns[it->conn].connected || g_conns[it->conn].gen != it->connGen;
                    if (gone && it->waiting == W_ASYNC_OP && !it->asyncOpId.empty()) ks::cancelRuntimeOp(it->asyncOpId);
                    if (gone && it->journaled) journal("x", it->seq, "the client left");
                    if (gone || step(*it)) g_runs.erase(it);
                    else g_runs.splice(g_runs.end(), g_runs, it);
                }
            } else if (work == 1) tickJobs(deadline);
            else for (int idle = 0; idle < kConns && nowMs() < deadline; ++idle) {
                const int i = nextConn;
                nextConn = (nextConn + 1) % kConns;
                ++idle;
                Conn& c = g_conns[i];
                if (!c.connected) continue;
                const size_t nl = c.in.find('\n');
                if (nl == std::string::npos) continue;
                std::string line = c.in.substr(0, nl);
                c.in.erase(0, nl + 1);
                if (!line.empty() && line.back() == '\r') line.pop_back();
                if (line.empty()) continue;
                idle = 0;
                serve(line, i);
            }
        }
        for (Conn& c : g_conns) flushConn(c);
        if (g_reload) {
            g_reload = false;
            if (HMODULE vh = GetModuleHandleW(L"ViceHook.dll"))
                if (auto reload = reinterpret_cast<void (*)()>(reinterpret_cast<void*>(GetProcAddress(vh, "requestPluginReload")))) reload();
        }
        WAIT(0);
    }
}

}  // namespace

unsigned ksRawCallNative(uint64_t id, const uint64_t* cells, size_t n, uint64_t* out16) {
    return rawCall(id, cells, n, out16);
}
void ksSetMarkerMeta(const char* op, const char* phase, const char* target) {
    snprintf(g_marker->op, sizeof g_marker->op, "%s", op ? op : "");
    snprintf(g_marker->phase, sizeof g_marker->phase, "%s", phase ? phase : "");
    snprintf(g_marker->target, sizeof g_marker->target, "%s", target ? target : "");
}
void ksJournalLine(const char* mark, uint64_t seq, const std::string& text) {
    journal(mark, seq, text);
}

BOOL APIENTRY DllMain(HMODULE module, DWORD reason, LPVOID reserved) {
    if (reason == DLL_PROCESS_ATTACH) {
        g_module = module;
        DisableThreadLibraryCalls(module);
        scriptRegister(module, scriptMain);
    } else if (reason == DLL_PROCESS_DETACH && !reserved) {
        ks::runtimeShutdown();
        scriptUnregister(module);
        closePipes();
        markerClose();
        if (g_journal != INVALID_HANDLE_VALUE) CloseHandle(g_journal);
    }
    return TRUE;
}
