// Auteur - a held face at a moment (face_hold.cpp), for a film that sets one for every picture (film.cpp).
#pragma once
#include "engine/engine.h"

namespace ks::facehold {

// Puts a face that is held already at a moment of its clip and of its own values over time, in seconds; below 0 leaves one as it is.
// Both stop running. false: this face is not held.
bool moment(Ent person, float clip, float curve);
// Was the face made of exactly that moment since it was set, with nothing of it left out? kNotMade: the game works no face out for them now.
enum Stands { kOff, kStands, kNotMade };
// goesOn: a new moment is set every frame, so it cannot be waited for.
Stands stands(Ent person, float clip, float curve, bool goesOn);
void letGo(Ent person);

}  // namespace ks::facehold
