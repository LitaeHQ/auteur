// auteur-sim.exe [seconds]: starts the simulated game (the ViceHook.dll beside it, built from sim.cpp), which loads
// the real Auteur.asi from the same folder. Runs until the time is up, or until a file named sim.stop appears there.
#include <windows.h>
#include <cstdio>
#include <cstdlib>

int main(int argc, char** argv) {
    HMODULE sim = LoadLibraryW(L"ViceHook.dll");
    if (!sim) { printf("ViceHook.dll (the simulator) is not beside this program\n"); return 1; }
    auto run = reinterpret_cast<int (*)(int)>(reinterpret_cast<void*>(GetProcAddress(sim, "simMain")));
    if (!run) { printf("that ViceHook.dll is not the simulator\n"); return 1; }
    return run(argc > 1 ? atoi(argv[1]) : 0);
}
