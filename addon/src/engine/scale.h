// Auteur - What follows an entity's scale: the box the game leaves it out of the picture by, and its draw distance.
#pragma once
#include "engine/engine.h"

namespace ks {

// Call after _SET_OBJECT_SCALE. The game keeps both at the unscaled model's; at scale 1 both are the model's again.
bool scaleFollowed(Ent e, float scale, std::string* why = nullptr);

// The factors the drawing (the entity's matrix) and the collision (its physics record's matrix) work with now. solid stays
// 0 when it has no collision. false: they could not be read.
bool scaleRead(Ent e, float& drawn, float& solid);

}  // namespace ks
