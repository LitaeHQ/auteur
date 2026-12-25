// Auteur - What the game took and has no native to say back (engine/settings.cpp says where each of these stands).
#pragma once
#include "engine/engine.h"

namespace ks {

struct PedSettings {
    bool flags = false, ragdoll = false, mind = false;  // whether the record with these fields was there
    bool keepTask = false, ragdollFromPlayer = false, canRagdoll = false;
    uint32_t blocking = 0;  // SET_RAGDOLL_BLOCKING_FLAGS, as the native takes them
    int combatAbility = 0, targetLoss = 0;
};
bool readPedSettings(Ent ped, PedSettings& out);  // false: not on this build, or the ped is gone

// Whether traffic takes the vehicle for one with its siren on. false: it could not be read.
bool readSirenForTraffic(Ent vehicle, bool& on);

// The colour of each light of an entity, 0xAABBGGRR. Empty with true: it has none.
bool readLightColours(Ent e, std::vector<uint32_t>& out);
// The newest value of a shader variable set on one entity. false: none stands there.
bool readShaderVector(Ent e, int slot, uint32_t variable, Vec3& out);
// The icon of a blip. false: no such blip, or it could not be read.
bool readBlipSprite(int blip, uint32_t& sprite);
// Draws a blip at `scale` times its icon's own size (above 0, at most 10) and keeps it there when the icon changes. false: it could
// not be written. SET_BLIP_SCALE changes nothing the map draws by.
bool sizeBlip(int blip, float scale);
// How many times its icon's own size sizeBlip's blip stands at now. false: it is none of those, or it could not be read.
bool readBlipScale(int blip, float& scale);

}  // namespace ks
