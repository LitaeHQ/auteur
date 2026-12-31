// Auteur - What every thread of the game was doing when it stood still.
//
// The game watches itself: a thread of its own looks once a second whether the main loop has counted on, and after 30 looks
// without that it ends the game by a write to address 0 (build 1794606036: tequila.exe+0x2215C35). The crash logs then show that
// thread, which did nothing wrong, and nothing of the one that stood still. So 20 seconds after our last frame the call
// stacks of all threads go to Auteur.stall.txt in the mods folder, while they are still there to be read.
#include "engine/stall.h"

#include <windows.h>
#include <tlhelp32.h>

#include <atomic>
#include <cstdio>
#include <string>
#include <vector>

namespace ks {
namespace {

constexpr ULONGLONG kStillMs = 20000;
constexpr int kDeep = 24, kMostThreads = 400;

std::atomic<ULONGLONG> g_beat{0};
std::atomic<DWORD> g_ours{0};     // the thread our frames run on
PTP_TIMER g_timer = nullptr;
ULONGLONG g_written = 0;          // the beat it was written for: once for each time it stands still

// No objects here: an exception on the way out of a stack that moved on ends the walk, nothing else.
int walk(CONTEXT& c, DWORD64* out) {
    int n = 0;
    __try {
        while (n < kDeep && c.Rip) {
            out[n++] = c.Rip;
            DWORD64 base = 0, frame = 0;
            void* data = nullptr;
            if (PRUNTIME_FUNCTION f = RtlLookupFunctionEntry(c.Rip, &base, nullptr)) RtlVirtualUnwind(UNW_FLAG_NHANDLER, base, c.Rip, f, &c, &data, &frame, nullptr);
            else { c.Rip = *reinterpret_cast<DWORD64*>(c.Rsp); c.Rsp += 8; }
        }
    } __except (EXCEPTION_EXECUTE_HANDLER) {}
    return n;
}

std::string place(DWORD64 at) {
    HMODULE m = nullptr;
    char path[MAX_PATH] = {}, b[MAX_PATH + 32];
    if (!GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, reinterpret_cast<const char*>(at), &m) || !GetModuleFileNameA(m, path, MAX_PATH)) {
        snprintf(b, sizeof b, "0x%llx", at);
        return b;
    }
    const char* name = strrchr(path, '\\');
    snprintf(b, sizeof b, "%s+0x%llx", name ? name + 1 : path, at - reinterpret_cast<DWORD64>(m));
    return b;
}

void write(ULONGLONG stillMs) {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    wchar_t path[MAX_PATH * 2];
    if (!vh || !GetModuleFileNameW(vh, path, DWORD(std::size(path)))) return;
    std::wstring file = path;
    file = file.substr(0, file.find_last_of(L"\\/") + 1) + L"Auteur.stall.txt";
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
    if (snap == INVALID_HANDLE_VALUE) return;
    std::vector<DWORD> ids;
    THREADENTRY32 e{sizeof e};
    for (BOOL ok = Thread32First(snap, &e); ok && ids.size() < kMostThreads; ok = Thread32Next(snap, &e))
        if (e.th32OwnerProcessID == GetCurrentProcessId() && e.th32ThreadID != GetCurrentThreadId()) ids.push_back(e.th32ThreadID);
    CloseHandle(snap);

    SYSTEMTIME t;
    GetLocalTime(&t);
    MEMORYSTATUSEX mem{sizeof mem};
    GlobalMemoryStatusEx(&mem);
    char head[320];
    snprintf(head, sizeof head, "%04d-%02d-%02d %02d:%02d:%02d process %lu: no frame of ours for %.1f s. Memory free: %.1f GB, to commit: %.1f GB. Our frames run on thread %lu.\n",
             t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond, GetCurrentProcessId(), double(stillMs) / 1000, double(mem.ullAvailPhys) / 1e9, double(mem.ullAvailPageFile) / 1e9, g_ours.load());
    std::string text = head;
    for (DWORD id : ids) {
        HANDLE h = OpenThread(THREAD_SUSPEND_RESUME | THREAD_GET_CONTEXT | THREAD_QUERY_LIMITED_INFORMATION, FALSE, id);
        if (!h) continue;
        CONTEXT c{};
        c.ContextFlags = CONTEXT_FULL;
        // Held for its registers alone. The stack is read after it was let go: a held thread may own a lock that the walk needs.
        bool have = false;
        if (SuspendThread(h) != DWORD(-1)) { have = GetThreadContext(h, &c); ResumeThread(h); }
        PWSTR name = nullptr;
        std::string called;
        if (SUCCEEDED(GetThreadDescription(h, &name)) && name) { for (const wchar_t* w = name; *w; ++w) called += *w < 128 ? char(*w) : '?'; LocalFree(name); }
        CloseHandle(h);
        if (!have) continue;
        DWORD64 at[kDeep];
        const int n = walk(c, at);
        text += "\nthread " + std::to_string(id) + (called.empty() ? "" : " " + called) + (id == g_ours ? " (our frames)" : "") + "\n";
        for (int i = 0; i < n; ++i) text += "  " + place(at[i]) + "\n";
    }
    HANDLE f = CreateFileW(file.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return;
    DWORD wrote = 0;
    WriteFile(f, text.data(), DWORD(text.size()), &wrote, nullptr);
    CloseHandle(f);
}

void CALLBACK look(PTP_CALLBACK_INSTANCE, void*, PTP_TIMER) {
    const ULONGLONG beat = g_beat, now = GetTickCount64();
    if (now < beat + kStillMs || beat == g_written) return;
    g_written = beat;
    write(now - beat);
}

}  // namespace

void stallBeat() {
    g_beat = GetTickCount64();
    if (g_timer) return;
    g_ours = GetCurrentThreadId();
    g_timer = CreateThreadpoolTimer(look, nullptr, nullptr);
    if (!g_timer) return;
    LARGE_INTEGER due;
    due.QuadPart = -10000000;
    FILETIME ft{due.LowPart, DWORD(due.HighPart)};
    SetThreadpoolTimer(g_timer, &ft, 1000, 500);
}

void stallShutdown() {
    if (!g_timer) return;
    SetThreadpoolTimer(g_timer, nullptr, 0, 0);
    WaitForThreadpoolTimerCallbacks(g_timer, TRUE);
    CloseThreadpoolTimer(g_timer);
    g_timer = nullptr;
}

}  // namespace ks
