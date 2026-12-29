// Auteur - posed bones written into a person's animation before anything reads it (pose.cpp). hostsdk.cpp's pose.bones and
// pose.clear put them on through ViceHook as always and tell this file, which takes over what it can.
#pragma once
#include "engine/engine.h"
#include "engine/posetable.h"

namespace ks::pose {

// Which parts of this bone's pose are ours now: ViceHook must not be given those as well, or the bone turns twice.
int early(Ent person, int tag);
// Is this pose one ViceHook would take? For the parts it is not asked about, because they are ours.
bool good(int parts, const float* deg, const float* move, const float* scale);
// Notes a bone that is posed now; held() once after the last of them. late: leave it to ViceHook.
void hold(Ent person, int tag, int parts, const float* deg, const float* move, const float* scale, bool late);
void held(Ent person);
void drop(Ent person, int tag);  // 0: every bone
// How the animation itself turns a posed bone in the one it hangs on, without the pose: x, y, z, w, as the hook saw it last.
// false when it has not seen this person lately, or the bone has no rotation of its own.
bool bare(Ent person, int tag, float* q);

}  // namespace ks::pose
