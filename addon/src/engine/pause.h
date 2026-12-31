// Auteur - The game's own pauses: the pause menu, a modal dialog, a script that stops the game (engine/pause.cpp).
#pragma once
#include "json.h"

namespace ks {

// Script thread, first thing in every frame. `clients`: how many are connected (dialogs are answered only for somebody).
// Gives whether the game is paused in this frame, and keeps this script thread running while it is.
bool pauseFrame(int clients);
// Whether the last pauseFrame said so.
bool pausedNow();
// How many clients the last pauseFrame was told of.
int clientsNow();
// The hold on the game's saves (hostsdk.cpp), which must not run out while the world stands still.
void renewSaveHold();
// What the pause is, for hello, for the line that tells the clients, and for pause.status.
Json pauseJson();
// One line for the journal and the notices: "a dialog ("Couldn't autosave")", "the pause menu".
std::string pauseWhy();
// Before the addon goes: a pause of ours ends, the game's script is pausable again, the hooks are out.
void pauseShutdown();

}  // namespace ks
