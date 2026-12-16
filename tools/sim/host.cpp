// auteur-sim.exe [seconds [--profile stage-motion-v1]]: starts the simulated game (the ViceHook.dll beside it, built from sim.cpp), which loads
// the real Auteur.asi from the same folder. Runs until the time is up, or until a file named sim.stop appears there.
#include <windows.h>
#include <cstdio>
#include <cstdlib>
#include <string>
#include "stage_motion_profile.h"

int main(int argc, char** argv) {
    const bool profiled = argc > 2;
    if (profiled && (argc != 4 || std::strcmp(argv[2], "--profile") != 0 || !sim_stage_motion::named(argv[3]))) {
        fprintf(stderr, "Unknown simulator profile. Use [seconds [--profile %s]].\n", sim_stage_motion::kName);
        return 4;
    }
    std::wstring dll = L"ViceHook.dll";
    if (profiled) {
        // Do not search PATH for the profile DLL or load a real ViceHook install.
        wchar_t exe[MAX_PATH * 2];
        const DWORD size = DWORD(sizeof exe / sizeof exe[0]);
        const DWORD len = GetModuleFileNameW(nullptr, exe, size);
        if (!len || len >= size) return 4;
        const auto folder = std::wstring(exe, len);
        const auto slash = folder.find_last_of(L"\\/");
        if (slash == std::wstring::npos) return 4;
        dll = folder.substr(0, slash + 1) + dll;
    }
    HMODULE sim = LoadLibraryW(dll.c_str());
    if (!sim) { printf("ViceHook.dll (the simulator) is not beside this program\n"); return 1; }
    if (profiled) {
        auto run = reinterpret_cast<int (*)(int, const char*)>(reinterpret_cast<void*>(GetProcAddress(sim, "simMainProfile")));
        if (!run) { fprintf(stderr, "This simulator does not support profiles. Rebuild the isolated slot.\n"); return 4; }
        return run(atoi(argv[1]), argv[3]);
    }
    auto run = reinterpret_cast<int (*)(int)>(reinterpret_cast<void*>(GetProcAddress(sim, "simMain")));
    if (!run) { printf("that ViceHook.dll is not the simulator\n"); return 1; }
    return run(argc > 1 ? atoi(argv[1]) : 0);
}
