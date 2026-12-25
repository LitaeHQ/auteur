// Auteur - The world in three dimensions: line probes, the walkable layers over a point, interiors and streamed
// collision (build 1794606036). perception.cpp implements these and the operations world.raycast, world.surfaces,
// world.interior and blip.list; world.cpp lands teleports on them.
#pragma once
#include "runtime/runtime.h"

#include <string>
#include <vector>

namespace ks {

// Shape-test flags of this build, as the game's own scripts pass them (95 = map, vehicles, peds, ragdolls, objects
// and glass is the commonest). Unproven bit by bit; the perception game checks settle what each one includes.
constexpr int kProbeMap = 1, kProbeVehicles = 2, kProbePeds = 4, kProbeRagdolls = 8, kProbeObjects = 16, kProbeGlass = 64;
constexpr int kProbeAll = 95;
constexpr int kProbeSurfaces = kProbeMap | kProbeObjects;  // walkable layers: the map and fixed objects, no traffic

struct RayHit {
    bool answered = false;  // the probe gave a result (status 2)
    bool hit = false;
    Vec3 pos{}, normal{};
    Ent entity{};
    uint32_t material = 0;
    bool haveMaterial = false;
    const char* via = "";   // which result native answered
};
// One synchronous line probe from `from` to `to`. false: no probe native on this build or it did not answer (why).
// options: what the line passes through whatever the flags say. 1: glass, 2: what one can see through, 4: what has no
// collision. The game's own probes mostly pass all three (7); kProbeSolid stops at everything a body would.
constexpr int kProbeSeeing = 7, kProbeSolid = 4;
bool raycast(Vec3 from, Vec3 to, int flags, Ent ignore, RayHit& out, std::string* why = nullptr, int options = kProbeSeeing);

struct InteriorInfo {
    int64_t id = 0;      // 0: no interior there
    bool valid = false;  // IS_VALID_INTERIOR
    bool ready = false;  // IS_INTERIOR_READY: its rooms and floors are loaded
    bool haveAnchor = false;
    Vec3 anchor{};
    uint32_t nameHash = 0;
};
InteriorInfo interiorAt(Vec3 p);
InteriorInfo interiorById(int64_t id);
void interiorPin(int64_t id);  // keeps the last few pinned, unpins the ones before
void interiorUnpinAll();       // when the addon unloads: a pin nobody remembers stays until the game ends

void requestCollisionAt(Vec3 p);
// HAS_COLLISION_LOADED_AROUND_POSITION; *known false when this build has no such native.
bool collisionLoadedAt(Vec3 p, bool* known = nullptr);
bool collisionLoadedAround(Ent e, bool* known = nullptr);

struct SurfaceLayer {
    float z = 0;
    Vec3 normal{0, 0, 1};
    uint32_t material = 0;
    bool haveMaterial = false;
    Ent entity{};
    std::string entityKind;  // "vehicle", "object", "ped" when the probe hit an entity
    std::string kind;        // roof, level, ground, interior, water, vehicle
    int64_t interior = 0;
    bool interiorReady = false;
    float headroomM = -1;    // free height above it, measured by an upward probe (4 = at least 4)
    bool standable = true;   // headroom of at least 1.7 m and not under water
    // Blocked right over the point (a pillar, a desk), with room on the same floor a little to the side: stand there.
    bool beside = false;
    float standX = 0, standY = 0, besideM = 0;
};
struct SurfaceStack {
    bool probed = false;          // a probe native answered at all
    std::string method = "line-probes";  // or "ground-z" when the line probes found nothing
    std::vector<SurfaceLayer> layers;  // top first
    float fromZ = 0, toZ = 0;
    int probes = 0;
    bool capped = false;          // stopped at the probe budget: there may be more layers below
    int skippedUndersides = 0, skippedSteep = 0;
    bool collisionLoaded = false, collisionKnown = false;
    bool haveWater = false;
    float waterZ = 0;
    std::vector<InteriorInfo> interiors;  // interiors met at the layers' heights (and at the hint)
    // The street around the point (estimateStreet): the low tops of the surfaces in rings around it.
    bool haveStreet = false, streetOpen = false;  // streetOpen: from open-ground samples (else surface tops)
    float streetZ = 0, streetRadiusM = 0;
    int streetSamples = 0, streetUnloaded = 0;  // streetUnloaded: ring points skipped, their collision not loaded
    std::vector<std::string> warnings;
    std::string why;              // when probed is false
};
// Water (GET_WATER_HEIGHT_NO_WAVES) over a surface at height ground, at (x, y).
bool waterOver(float x, float y, float ground, float& out);
// This build has a way to find surfaces at all: the line probe natives, or the ground probe.
bool surfaceProbesAvailable();
// Every walkable layer over (x, y) between fromZ and toZ, top first, classified. hint: a height to look for an
// interior at too (NAN: none).
void surfaceStack(float x, float y, float fromZ, float toZ, float hint, SurfaceStack& out);

// The street height around (x, y): the lower quarter of the top surfaces found in rings 15 to 120 m out. For
// "street" when the point itself is covered (inside a terminal, under a roof).
void estimateStreet(float x, float y, SurfaceStack& s);
// For layers with too little headroom right at (x, y): looks up to 5 m to the side on the same floor for room to
// stand, and marks the layer standable there. At most maxLayers layers are searched. Returns how many it freed.
int standBeside(float x, float y, SurfaceStack& s, int maxLayers = 4);

// Which layer a layer request means. layer: "auto", "nearest", "ground" / "street", "inside", "roof" / "top",
// "water". Returns the index into stack.layers, or -1 with why.
int pickLayer(const SurfaceStack& stack, const std::string& layer, bool haveHint, float hint, std::string& chosenBy, std::string& why);

Json layerJson(const SurfaceLayer& l);
Json stackJson(const SurfaceStack& s);
Json interiorJson(const InteriorInfo& i);
Json vec3Json(Vec3 p);

}  // namespace ks
