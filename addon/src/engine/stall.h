// Auteur - What every thread of the game was doing when it stood still.
#pragma once

namespace ks {

void stallBeat();      // every frame of ours, paused or not
void stallShutdown();  // before the addon's code goes

}  // namespace ks
