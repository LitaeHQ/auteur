// Auteur - Attaching one entity to another: the request, the one conversion to what ATTACH_ENTITY_TO_ENTITY wants,
// and the readback. Implemented in the "Entity Attachments" region of tasks_blips_cam.cpp; prefab.cpp builds
// assemblies on it.
//
// Units and frames, the same everywhere an agent sees them:
//   offset  metres, in the parent's own frame (or the bone's, when a bone is given): +X right, +Y forward, +Z up.
//   rotDeg  degrees, [x, y, z] = [pitch about X, roll about Y, yaw about Z], also in the parent's (bone's) frame,
//           applied in rotation order 2, the order the game's scripts pass to this native and to GET_ENTITY_ROTATION.
//           The native itself takes radians: the game's scripts pass 3.1415927 for a half turn
//           (ATTACH_ENTITY_TO_ENTITY(..., new Vector3(0.0f, 0.0f, 3.1415927f), ...)). attachApply converts, once.
#pragma once
#include "runtime/runtime.h"

#include <string>
#include <vector>

namespace ks {

// The native's four booleans after the rotation. The decompiled scripts pass 0,0,0,0 in 291 of 319 calls; the rest
// are 1,0,0,0 (a prop on a ped's hand bone), 1,1,0,0 and 1,1,1,0 (peds standing on a moving vehicle). What each one
// does is not confirmed for this game. The names are the best reading of those call sites against the older
// RAGE signature (useSoftPinning, collision, isPed, fixedRot); Auteur has always sent "collision" as the third one,
// and keeps doing so. "flags" in a request sets all four by position and overrides the names.
struct AttachFlags {
    bool softPinning = false;  // position 0: the scripts set it whenever anything is attached to a ped or a vehicle
    bool second = false;       // position 1: meaning unknown, set by the scripts for peds riding on a vehicle
    bool collision = false;    // position 2: Auteur's historical "collision" slot (unconfirmed)
    bool fixedRot = false;     // position 3: never set by the game's scripts
};

struct AttachSpec {
    Ent child, parent;
    int bone = 0;           // 0 or -1: the parent's root
    std::string boneName;   // when the bone was given by name (resolved with GET_ENTITY_BONE_INDEX_BY_NAME)
    Vec3 offset{};          // metres, parent frame
    Vec3 rotDeg{};          // degrees, parent frame, rotation order rotOrder
    int rotOrder = 2;
    AttachFlags flags;
};

struct AttachRead {
    bool attached = false;      // IS_ENTITY_ATTACHED
    bool toParent = false;      // IS_ENTITY_ATTACHED_TO_ENTITY(child, parent), or GET_ENTITY_ATTACHED_TO == parent
    bool posChecked = false;    // the root bone: the child's position was compared with the expected one
    float posErrorM = 0;
    Vec3 pos{}, expected{};
    bool rotRead = false;
    Vec3 rotWorldDeg{};         // GET_ENTITY_ROTATION(child, 2): the child's world rotation, degrees
};

// Reads entity / to / offset / rotDeg (or rotRad, or the legacy "rot", which is radians) / bone (index or name) /
// boneName / rotOrder / softPinning / collision / fixedRot / flags. Says in `warnings` what it read in a way the
// caller may not expect (the legacy "rot" field, a bone name that resolved to -1...).
bool parseAttachRequest(const Json& req, AttachSpec& out, std::vector<std::string>& warnings, std::string& err);
// Parses only the part of a request that describes the placement (offset, rotDeg/rotRad/rot, bone, flags); child
// and parent are set by the caller. `where` names the request in messages ("part \"wheel\"").
bool parseAttachPlacement(const Json& req, const std::string& where, AttachSpec& out, std::vector<std::string>& warnings, std::string& err);
// A bone by name on an entity: GET_ENTITY_BONE_INDEX_BY_NAME(entity, joaat(name)). -1 when the entity has none.
int boneIndexByName(Ent e, const std::string& name);
// Resolves out.boneName on out.parent into out.bone. false (with err) when the parent has no bone of that name.
bool resolveAttachBone(AttachSpec& s, std::string& err);
// Sends ATTACH_ENTITY_TO_ENTITY: rotDeg goes to radians here and only here. Remembers the child for
// entity.attachments.
void attachApply(const AttachSpec& s);
AttachRead attachRead(const AttachSpec& s);
Json attachReadJson(const AttachSpec& s, const AttachRead& r);
void attachForget(Ent child);

}  // namespace ks
