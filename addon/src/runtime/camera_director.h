// Auteur - Persistent Safe Camera Director internal interface (shared with timeline & controllers).
#pragma once
#include "runtime/runtime.h"

namespace ks {

// Resolves a ped bone name ("head", "neck", "chest", "pelvis", ...) or numeric id/hash.
int resolvePedBoneId(const Json& spec, int fallback = 21030);

// Resolves the world position of an entity's bone (ped bone id or entity bone index/hash).
bool readEntityBoneWorldPos(Ent ent, int boneId, Vec3 offset, Vec3& out);

// Computes [pitchDeg, rollDeg, yawDeg] looking from `from` to `to` with optional `rollDeg`.
Vec3 lookAtRotDeg(Vec3 from, Vec3 to, float rollDeg = 0.0f);

// Ensures the persistent camera director holds the "camera:active" lease for `owner` and has a live script camera.
// Returns false and fills `err` if the camera subsystem is unavailable or leased by another owner.
bool camDirectorEnsure(int connId, uint64_t connGen, const std::string& owner, std::string& err);

// Destroys the current candidate camera (zero leak) and creates the fallback fly camera if not already on it.
// Returns true if a fallback camera was created and activated.
bool camDirectorTryFallback();

// Updates the persistent camera in place without recreating it (zero heap allocation hot path).
// If `useTarget` is true: points at `targetPos` (or uses computed lookAt rot when |rollDeg| > 0.01).
// If `useTarget` is false: stops pointing and sets explicit `rotDeg` ([pitch, roll, yaw] in degrees).
bool camDirectorApplyPose(Vec3 pos, bool useTarget, Vec3 targetPos, Vec3 rotDeg, float fovDeg, float rollDeg,
                          bool* clampedFov = nullptr);

// Points the persistent camera at a live entity (or ped bone when `boneId >= 0`).
bool camDirectorApplyPointAtEntity(Vec3 pos, Ent targetEnt, Vec3 offset, int boneId, float fovDeg, float rollDeg,
                                   bool* clampedFov = nullptr);

// Releases the persistent camera only if `owner` currently owns the camera lease.
void camDirectorReleaseIfOwner(const std::string& owner);

// Reads fresh camera state directly from game natives (never cached from an earlier frame).
Json camDirectorReadFresh();

// The timeline that plays or holds a camera now (timeline.cpp), for the trace that reads the camera in every frame
// (camera_trace.cpp): its playhead, and the camera position it last sent with the game frame it sent it in.
struct TimelineMoment {
    std::string id;
    double playhead = 0;
    int64_t sentFrame = -1;  // -1: it has sent no camera yet
    Vec3 sent{};
};
bool timelineMoment(TimelineMoment& out);
// Scripts that are over, by the mark the language gives each. What a script started carries its mark, and what arrives
// with the mark of one that is over is not started: so nothing is left between "start" and the word that it is over,
// whichever comes first. The newest 64 are kept: a request is never that far behind.
class EndedScripts {
  public:
    void add(const std::string& mark) {
        if (mark.empty() || has(mark)) return;
        if (marks_.size() >= 64) marks_.erase(marks_.begin());
        marks_.push_back(mark);
    }
    bool has(const std::string& mark) const {
        for (const auto& m : marks_) if (!mark.empty() && m == mark) return true;
        return false;
    }
  private:
    std::vector<std::string> marks_;
};

// How long a trace asks every frame to take at least (0: nothing asked). The frame loop waits it out at the very end
// (auteur.cpp): a wait inside the frame's work would use up the time the rest of it has.
double cameraTraceSlowMs();

// Returns current camera handle (-1 if none) and fresh IS_CAM_RENDERING check.
int camDirectorHandle();
bool camDirectorIsRendering();

// Projects a target (entity, bone, or world point) to screen coordinates and checks occlusion via world.raycast if present.
Json opCameraFrame(const Json& req, int connId, uint64_t connGen, std::string& err);

// In-place update of persistent camera (pos, target/entity/bone, rot, fov, roll), waiting across frames until rendering.
Json opCameraSet(const Json& req, int connId, uint64_t connGen, std::string& err);

}  // namespace ks
