// Auteur - engine entity pool walkers, pointer -> script reference conversion under the
// reference-pool reserve rule, the suspicion inspector and the flow stealth level (build 1794606036).
//
// Everything here is gated by the PE build check and by first-byte signatures of the routines whose layouts it
// relies on; a mismatch refuses the feature. Under the simulator the same operations answer from the ledger and
// the nearby lists, labelled as such.
#pragma once
#include "runtime/runtime.h"

namespace ks {

// Pool walking: true on build 1794606036 with every pool signature intact, and under the simulator (emulated).
bool poolsAvailable(std::string* why = nullptr);
// The read-only walk of the local player's suspicion tracker (build 1794606036 only).
bool suspicionAvailable(std::string* why = nullptr);

// { kinds?: "all"|"peds"|"vehicles"|"objects", center?: [x,y,z], radius?: 250 (<= 0: no limit), limit?: 128,
//   createRefs?: true } -> { peds, vehicles, objects, counts, stats: { pedPool, vehiclePool, objectPool, refPool } }
Json opPoolsWalk(const Json& req, std::string& err);

// For world.discover: appends the script references of pool entities within `radius` of `origin`, nearest first,
// at most `maxPerKind` of each kind. An entity that has no reference and may not get one (reserve rule) is
// counted in statsOut, not returned. false: no pool walk on this build (statsOut says why).
bool collectPoolEntities(bool wantPeds, bool wantVehs, bool wantObjs, Vec3 origin, float radius, size_t maxPerKind,
                         std::vector<Ent>& outRefs, Json& statsOut);

// { ped?, all?: false, limit?: 64 } -> one ped's suspicion level and its tracker entry, and/or every entry of the
// local player's suspicion tracker.
Json opPedSuspicion(const Json& req, std::string& err);

// { level: 0..30 } or { reset: true } -> _SET_FLOW_STEALTH_LEVEL, read back from the engine's own byte.
Json opStealthSet(const Json& req, std::string& err);

// ---- Defined in scripts_anim_scene.cpp (declared here until runtime.h carries them) ---------
// { ped, pin?: false, dumpBytes?: 64 } -> the AnimScene object _FIND_SCENE_FOR_ENTITY returns for the ped. With
// pin: true it is tracked as "scene:N" (object.describe / object.release take it as "objectId").
Json opAnimSceneFind(const Json& req, std::string& err);
// Releases every GC pin a tracked managed object still holds (shutdown, or when control is taken away).
void scriptObjectsReleaseAll();

}  // namespace ks
