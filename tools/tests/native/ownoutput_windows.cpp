// The stand-in Windows' own sound output, for tools/tests/native/ownoutput.cpp: the same objects as the addon's, in a DLL of
// its own, so that to the addon they are somebody else's functions, which it has to find and hook. Nothing can be heard.
#include "ownoutput.h"
constexpr wchar_t kRealId[] = L"{0.0.0.00000000}.{00000000-0000-0000-0000-00000000real}";
#define kOwnOutputId kRealId
#include "engine/ownoutput_objects.cpp"

static std::atomic<int> g_slow{0}, g_standing{0};
namespace ks {
AskWindows::AskWindows() : was(false) {}
AskWindows::~AskWindows() {}
bool outputGive(std::string&) { return false; }
bool tapWanted() { return false; }
bool silenceAsked() { return false; }
void tapSource() {}
void soundTapLate(uint64_t) {}
// Called while the game ends a pass: here that can take Windows as long as the test wants.
void soundTapTake(uint64_t, uint32_t kind, uint32_t, const float*, uint32_t) {
    if (const int ms = kind == 2 ? g_slow.load() : 0) { ++g_standing; Sleep(ms); --g_standing; }
}
}  // namespace ks
#undef OUT
#define OUT extern "C" __declspec(dllexport)
OUT void winPlug(bool in) { if (in) ks::ownReal(false), ks::ownSet(true); else ks::ownReal(true); }
OUT IMMDevice* winDevice() { return ks::ownDevice(); }
OUT IMMDeviceCollection* winDevices() { return ks::ownDevices(); }
OUT HRESULT winActivate(REFIID what, IActivateAudioInterfaceCompletionHandler* tell, IActivateAudioInterfaceAsyncOperation** out) { return ks::ownActivate(what, tell, out); }
OUT uint64_t winPasses() { return ks::ownState().spatialPasses; }
OUT void winSlow(int ms) { g_slow = ms; }
OUT int winStanding() { return g_standing; }
OUT const wchar_t* winId() { return kRealId; }
