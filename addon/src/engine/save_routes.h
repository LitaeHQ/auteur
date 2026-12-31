// Auteur - The two things ViceHook's holds on the saves leave open (save_routes.cpp).
#pragma once
#include <cstdint>
#include <string>

namespace ks {

// The game saves in four ways. ViceHook holds three: the free roam autosave, the scripts' save operations and the pause menu's
// Save. This one holds the fourth, _REQUEST_AUTO_SAVE of the story's save manager: a save asked for meanwhile is made when the
// hold ends. Script thread. False: it cannot be held.
bool autoSaveHold(bool on);
bool autoSaveWaits();
// A script's own call of a native that saves goes past every hold: refused while something of a script is on the phone.
bool saveCallWaits(uint64_t native);

// For when the addon goes while something is not put back: the start of that autosave, and with `pause` of the pause menu's Save,
// answers "no" from then on, with this addon gone too. "" or why not.
std::string savesShut(bool pause);
// Whether an addon before this one, in this process, left them so; and their end, once this one holds the saves itself.
bool savesAreShut();
void savesOpen();

}  // namespace ks
