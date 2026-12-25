// Stands in for ViceHook.dll: hookInstall and hookRemove, on the same MinHook.
#include <windows.h>
#include <MinHook.h>
#include <map>
static std::map<int, void*> g; static int n = 0;
extern "C" __declspec(dllexport) int hookInstall(HMODULE, void* t, void* d, void** o, const void*, int) { MH_Initialize(); for (auto& k : g) if (k.second == t) return 0; if (MH_CreateHook(t, d, o) != MH_OK || MH_EnableHook(t) != MH_OK) return 0; g[++n] = t; return n; }
extern "C" __declspec(dllexport) BOOL hookRemove(int id) { void* t = g[id]; g.erase(id); return MH_DisableHook(t) == MH_OK && MH_RemoveHook(t) == MH_OK; }
