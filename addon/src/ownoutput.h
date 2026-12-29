// What Auteur has on the game's sound: the tap that copies it for a recording (engine/soundtap.cpp), and a sound output of
// the game's own for a computer without one (engine/ownoutput.cpp, ownoutput_objects.cpp).
//
// All of it runs in a second copy of the addon's file, which does nothing else and stays in the game for as long as that
// runs. The game, XAudio2 and Windows call into it from threads of their own and keep pointers to what they were given, and
// the addon itself is unloaded whenever plugins are loaded again: nothing of the addon may be on their way then. So the
// addon only asks (askSound), and the two sides, which can come from two builds of Auteur, exchange JSON. A copy stays until
// the game ends, so after a reload the sound code that runs can be older than the addon's: both carry a hash of the sources
// it was made of (auteurSoundSources, from build.bat), and where they differ every answer says so.
#pragma once
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <mmdeviceapi.h>
#include <spatialaudioclient.h>

#include <cmath>
#include <cstdint>
#include <string>

struct Json;

constexpr wchar_t kSoundCopyFile[] = L"auteur-sound-";  // + process id + ".dll": the copy knows itself by it

struct SoundCopyApi {
    // "tap" { ms, own, mute? }, "silence" { own, mute? } or "output" { own, give, take, mute? }; tell gets the answer before this returns.
    void (*ask)(const char* what, const char* json, void (*tell)(void* to, const char* json), void* to);
    void (*leave)();  // the addon goes: the game loses an output of ours. Waits for nobody
};
using SoundCopyFn = const SoundCopyApi* (*)();  // exported as auteurSoundCopy; another shape gets another name

constexpr wchar_t kOwnOutputId[] = L"{0.0.0.00000000}.{61757465-7572-4f75-7470-757400000001}";  // as Windows writes them

struct OwnOutputState {
    uint32_t on, real;        // handed out when Windows has none; Windows has one of its own
    uint32_t spatial, mixed;  // streams that run: the game's own sound, XAudio2's
    uint64_t passes, late;    // passes of 10 ms there were; those of them the game did not come to
    uint64_t spatialPasses, mixedBlocks, invalidated;
};

// How much of an object goes left and right: a channel by its place in the room, a moving one by its direction.
inline void soundSides(AudioObjectType t, float x, float y, float z, float& l, float& r) {
    const int left = AudioObjectType_FrontLeft | AudioObjectType_SideLeft | AudioObjectType_BackLeft | AudioObjectType_TopFrontLeft | AudioObjectType_TopBackLeft | AudioObjectType_BottomFrontLeft | AudioObjectType_BottomBackLeft;
    const int right = AudioObjectType_FrontRight | AudioObjectType_SideRight | AudioObjectType_BackRight | AudioObjectType_TopFrontRight | AudioObjectType_TopBackRight | AudioObjectType_BottomFrontRight | AudioObjectType_BottomBackRight;
    if (t & left) l = 1, r = 0;
    else if (t & right) l = 0, r = 1;
    else {
        const float d = std::sqrt(x * x + y * y + z * z), pan = t == AudioObjectType_Dynamic && d > 0.001f ? x / d : 0;
        l = std::sqrt((1 - pan) / 2);
        r = std::sqrt((1 + pan) / 2);
    }
}

namespace ks {

// ---- the addon's side ---------------------------------------------------------------------------------------------------
bool soundCopy(HMODULE module);  // is this the copy? Then it is no addon
// In words, that the copy in the game is of an older (or another) Auteur than this addon; empty when it is this one's or none
// is there yet. Loads nothing.
std::string soundCopyOlder();
bool askSound(const char* what, const Json& q, Json& answer, std::string& why);  // of the copy, which it makes at first
// Where the game's sound goes now: "windows" (an output of the computer), "auteur" (its own, nobody hears it) or "none".
// give: with no output in Windows, the game gets its own (unless that was turned off). Asks Windows: a few ms.
// "unknown" when that could not be found out (no copy could be made, Windows does not answer), with why: that is not "none".
struct SoundOutput { std::string from, why; };
SoundOutput outputNow(bool give);
// AUTEUR_SILENT=on in the game's environment: the game plays silence, and recordings have its sound all the same. For the
// moment the addon is loaded.
void soundSilentStart();

// ---- in the copy --------------------------------------------------------------------------------------------------------
struct AskWindows { AskWindows(); ~AskWindows(); const bool was; };  // this thread gets Windows' own answers while it lives; can be nested
bool askedWindows();                                 // is this such a thread

// engine/ownoutput.cpp
void outputTold(const Json& q);          // own, mute: what the addon says with every question
Json outputAnswer(bool give, bool take);
void outputLeft();                       // the addon is gone
bool outputGive(std::string& why);       // hooks Windows' list of outputs, and hands out ours where it is empty
// engine/ownoutput_objects.cpp
IMMDevice* ownDevice();                  // with a reference; null while it is off or Windows has one
IMMDeviceCollection* ownDevices();
HRESULT ownActivate(REFIID what, IActivateAudioInterfaceCompletionHandler* tell, IActivateAudioInterfaceAsyncOperation** out);
void ownSet(bool on);                    // off: the game's streams end, as if the output was taken away
void ownReal(bool real);                 // Windows has an output, or none
bool ownWatch();                         // starts the thread that hears of outputs coming and going
OwnOutputState ownState();
// engine/soundtap.cpp
Json tapAnswer(double ms);
bool tapWanted();                        // somebody records
Json silenceAnswer();                    // from now on nobody hears the game, for as long as it runs
bool silenceAsked();
bool silenceHolds();                     // and the functions it takes are hooked
void tapSource();                        // an output of Windows is there: its functions are hooked, its format read
void soundTapTake(uint64_t owner, uint32_t kind, uint32_t rate, const float* stereo, uint32_t frames);  // a block handed to ours
void soundTapLate(uint64_t passes);      // the game came too late for so many passes of ours

}  // namespace ks
