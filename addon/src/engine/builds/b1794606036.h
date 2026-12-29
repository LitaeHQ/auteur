// Auteur - the natives, addresses and fields of the game that several files use, under the names they use. The namespace is
// called after the first build, GTA VI Xbox Series 1.0.2.1 (PE timestamp 1794606036); the numbers of a build are not here but
// in where_<timestamp>.h, chosen by the timestamp of the game that runs (build.h). Natives go by their id on every build.
//
// Attribution: RVAs and first-byte signatures for MetaPed, Looks, Body Controls and Vehicle Mods are adapted from
// the MIT source listed in THIRD_PARTY_NOTICES.md, which credits arcalone, nvianin, dschmidt10, Protagonist Swap Mod
// (Sweet-Victory), Modmee Character Editor (Modmee), KLVS and Z-ROX, SixNG (holdmysocks), and VISE (letilav0).
// Every engine routine is verified by PE timestamp, image size, and exact first-byte instruction signature before use,
// and every memory read and game call executes inside a plain-data SEH boundary.
#pragma once
#include <cstddef>
#include <cstdint>

#include "engine/builds/build.h"

namespace ks::b1794606036 {

constexpr ImageSize kImageSize{};  // of the game that runs

struct Sig {
    uint64_t rva;
    uint8_t len;
    uint8_t bytes[32];
};

// ---- Verified script native IDs (1.0.2.1 NativeDB) ------------------------------------------
namespace nat {
constexpr uint64_t kPlayerPedId = 0x6471F11FF69D8A77ull;
constexpr uint64_t kDoesEntityExist = 0xD1F0E9882BD42914ull;
constexpr uint64_t kIsEntityAPed = 0xD225B15A307E896Eull;
constexpr uint64_t kIsEntityAVehicle = 0xA03313B33C26950Bull;
constexpr uint64_t kIsEntityAnObject = 0x5C8A0210F5D85AB9ull;
constexpr uint64_t kIsEntityDead = 0x18AFB44582A4E077ull;
constexpr uint64_t kIsEntityVisible = 0x805BFB3500369134ull;
constexpr uint64_t kSetEntityVisible = 0x37B27ED0E86B4B03ull;
constexpr uint64_t kSetEntityCollision = 0xF6BAC47309907DF6ull;
constexpr uint64_t kSetEntityAsMissionEntity = 0xF7D1A79123E63D77ull;
constexpr uint64_t kSetEntityAsNoLongerNeeded = 0xE9D4698BB68E2D07ull;
constexpr uint64_t kDeleteEntity = 0x42E65B68B32C7387ull;
constexpr uint64_t kDeletePed = 0x066C9A3A33F10EBFull;
constexpr uint64_t kDeleteVehicle = 0x73B58F071DF56F62ull;
constexpr uint64_t kDeleteObject = 0x78DD3D9C6CE6EBD9ull;
constexpr uint64_t kGetEntityCoords = 0x6C660BB25792A0F9ull;
constexpr uint64_t kSetEntityCoordsNoOffset = 0x53E25C7ADC65CCAEull;
constexpr uint64_t kGetEntityHeading = 0x91D0AAF83DCF226Aull;
constexpr uint64_t kSetEntityHeading = 0xBA3B9AE430D463F9ull;
constexpr uint64_t kGetEntitySpeed = 0x5ACC207E04945AEFull;
constexpr uint64_t kGetEntityHealth = 0x158C3F087DC97878ull;
constexpr uint64_t kGetEntityMaxHealth = 0x92E8F3C3EA28A89Full;
constexpr uint64_t kSetEntityHealth = 0x742054EA53D89812ull;
constexpr uint64_t kGetEntityModel = 0x6DEF2C9A2589560Cull;
constexpr uint64_t kFreezeEntityPosition = 0x294E68AB82610485ull;
constexpr uint64_t kSetEntityInvincible = 0x3BD903475A3C78C9ull;
constexpr uint64_t kSetEntityVelocity = 0x91692E90E3664484ull;
constexpr uint64_t kGetEntityHeightAboveGround = 0x5F709C16F2C4A451ull;
constexpr uint64_t kIsEntityInAir = 0xB68DFF497791C813ull;
constexpr uint64_t kGetOffsetFromEntityInWorldCoords = 0x4F1ED7B7E7660CD7ull;
constexpr uint64_t kAttachEntityToEntity = 0x54F86920946442C7ull;
constexpr uint64_t kDetachEntity = 0x4071352C9B321629ull;
constexpr uint64_t kIsEntityAttached = 0x40A63F48119529C5ull;
constexpr uint64_t kGetEntityAttachedTo = 0x75A99B7EA928EC77ull;
constexpr uint64_t kHasCollisionLoadedAroundEntity = 0xAD4630A3414E9FF6ull;

constexpr uint64_t kRequestModel = 0x9DB903CF05D701C5ull;
constexpr uint64_t kHasModelLoaded = 0x622A2E49ED7C4747ull;
constexpr uint64_t kSetModelAsNoLongerNeeded = 0xD742B065B5269106ull;
constexpr uint64_t kIsModelValid = 0xF848F103C6D37271ull;
constexpr uint64_t kIsModelInCdimage = 0x8E930071290C4928ull;
constexpr uint64_t kRequestCollisionAtCoord = 0x9D5FCC36F5C8DF0Eull;
constexpr uint64_t kGetGroundZAndNormalFor3dCoord = 0x9CE61954D5D63565ull;
constexpr uint64_t kGetWaterHeightNoWaves = 0x5D9D3FC0230C96F5ull;
constexpr uint64_t kGetModelDimensions = 0x2FAB58182347222Aull;

constexpr uint64_t kGetVehiclePedIsUsing = 0xE5D157829F6B52FEull;
constexpr uint64_t kSetPedIntoVehicle = 0x61E3F9C208A4F29Dull;
constexpr uint64_t kGetPedInVehicleSeat = 0x8F49AC9944BF22DDull;
constexpr uint64_t kIsPedAPlayer = 0x73934974EDACB3CBull;
constexpr uint64_t kIsPedHuman = 0x566D8862467FF9E2ull;
constexpr uint64_t kIsPedInAnyVehicle = 0xE2DA35F466854298ull;
constexpr uint64_t kSetBlockingOfNonTempEvents = 0x9268240B607556B2ull;
constexpr uint64_t kSetPedKeepTask = 0xF043FD1068E2C789ull;
constexpr uint64_t kSetPedCanRagdoll = 0xA95AB1D54ED7C88Full;
constexpr uint64_t kSetPedCanRagdollFromPlayerImpact = 0x16F545DA2066C11Aull;
constexpr uint64_t kSetRagdollBlockingFlags = 0x988D727BD996A138ull;
constexpr uint64_t kClearRagdollBlockingFlags = 0x302FF5B42792EFE0ull;
constexpr uint64_t kClearPedBloodDamage = 0x5A5BA7E8701DD98Aull;
constexpr uint64_t kClearPedWetness = 0x255BC181638DF889ull;
constexpr uint64_t kClearPedTasks = 0xE9500D321E10C3EDull;
constexpr uint64_t kClearPedTasksImmediately = 0x834CDF67555CB075ull;
constexpr uint64_t kTaskStandStill = 0x126CE6A66E641EC1ull;

constexpr uint64_t kTaskStartScenarioInPlaceHash = 0xEDD6EAB0ADB4ABC9ull;
constexpr uint64_t kTaskStartScenarioAtPosition = 0xCB50C32EB2E09E03ull;
constexpr uint64_t kIsPedActiveInScenario = 0x7D37D33C55ECA06Bull;
constexpr uint64_t kPedHasUseScenarioTask = 0x37863328D6A1C331ull;
constexpr uint64_t kGetScenarioPointTypePedIsUsing = 0xAA78625DD2FA8E44ull;
constexpr uint64_t kGetScenarioPointsInArea = 0x1421E34ACBA13C48ull;
constexpr uint64_t kFindScenarioOfTypeHash = 0x068F2E6F0ACC2970ull;
constexpr uint64_t kTaskUseScenarioPoint = 0xB4957DE3332519CDull;
constexpr uint64_t kGetScenarioPointCoords = 0xDE9F8FD657BAD22Cull;
constexpr uint64_t kGetScenarioPointHeading = 0xB4557A3C46C158E7ull;
constexpr uint64_t kGetScenarioPointType = 0x5197855056DBAF4Aull;
constexpr uint64_t kGetPedUsingScenarioPoint = 0xAC964F1DA459A66Aull;
constexpr uint64_t kIsScenarioPointActive = 0xA9FF9AF6F33C92BEull;

constexpr uint64_t kTaskPlaneMission = 0xAB17C477DC8FC32Eull;
constexpr uint64_t kTaskVehicleDriveToCoord = 0x9A6288581D5D55D0ull;
constexpr uint64_t kTaskVehicleDriveWander = 0x62CC82FFB7FEBD6Aull;

constexpr uint64_t kSetPedCombatAbility = 0xC94D0257389DD3F2ull;
constexpr uint64_t kSetPedCombatMovement = 0x65042FA8B2635EFFull;
constexpr uint64_t kSetPedCombatRange = 0x4DC1B684C39F98B8ull;
constexpr uint64_t kSetPedCombatAttributes = 0xF86A1FE660886B8Cull;
constexpr uint64_t kSetPedTargetLossResponse = 0x67DC25B5F8FC46F8ull;
constexpr uint64_t kIsPedFleeing = 0xC7E07B7D44331FF4ull;                   // IS_PED_FLEEING(ped) -> BOOL, 2 cells

constexpr uint64_t kBlipAddForCoords = 0x09692FFDAAB262ACull;
constexpr uint64_t kBlipSetAttachedEntity = 0x62918CED7CBC0752ull;
constexpr uint64_t kSetBlipSprite = 0xF812ADA38B08B2CDull;
constexpr uint64_t kSetBlipScale = 0x84D05DA82C78BBE9ull;
constexpr uint64_t kSetBlipCoords = 0x1DC2B631B0098B0Aull;
constexpr uint64_t kDoesBlipExist = 0xBF7F4C4E327D05E8ull;
constexpr uint64_t kGetBlipCoords = 0x684259FCDFE3CE68ull;
constexpr uint64_t kRemoveBlip = 0xB8555AB50D3C3625ull;
constexpr uint32_t kBlipAttachHash = 0x48C76438u;

constexpr uint64_t kCreateCamera = 0x15B993B9A8320786ull;
constexpr uint64_t kSetCamActive = 0x9EC7FF3778D6A435ull;
constexpr uint64_t kSetCamCoord = 0x611B6219061182BEull;
constexpr uint64_t kSetCamRot = 0xF52878E69C20597Eull;
constexpr uint64_t kSetCamFov = 0x77262BD6D89991A6ull;
constexpr uint64_t kPointCamAtCoord = 0xE3C5BF3D6B74C6CBull;
constexpr uint64_t kPointCamAtEntity = 0xF8B2C59E03D79819ull;
constexpr uint64_t kRenderScriptCams = 0x1B6BD1B0CCD7EE98ull;
constexpr uint64_t kDestroyCam = 0x2802AEBAB1981F49ull;
constexpr uint64_t kIsCamRendering = 0x3AC92C60BBEA0759ull;
constexpr uint64_t kGetFinalRenderedCamCoord = 0x13D4BE90ACAD1FDAull;
constexpr uint64_t kGetFinalRenderedCamRot = 0x7A22D9359FD97A42ull;
constexpr uint64_t kGetScreenCoordFromWorldCoord = 0x3374F13934AF2850ull;
constexpr uint64_t kGetGameplayCamCoord = 0xF467A691A6ACDFDFull;            // GET_GAMEPLAY_CAM_COORD() -> vector3, 0 cells
constexpr uint64_t kGetGameplayCamRot = 0xA7D6A859FDAD2D4Aull;              // GET_GAMEPLAY_CAM_ROT(order 2) -> vector3 [pitch, roll, yaw] in radians, 1 cell

constexpr uint64_t kScriptThreadIteratorReset = 0x232797B2C6C7D147ull;
constexpr uint64_t kScriptThreadIteratorNext = 0x817C8283C31C04E9ull;
constexpr uint64_t kIsThreadActive = 0x27059BE8B91651C9ull;
constexpr uint64_t kDoesScriptWithNameHashExist = 0x609D7D7B5CB1768Bull;
constexpr uint64_t kStartNewScriptWithNameHash = 0x5ACCC56D14E3983Cull;
constexpr uint64_t kTerminateThread = 0xBF15E5AD7812AD51ull;
constexpr uint64_t kGetIdOfThisThread = 0x9410969FAAADA3CBull;

constexpr uint64_t kRequestAnimDict = 0xCDE06B4B579D5D52ull;
constexpr uint64_t kHasAnimDictLoaded = 0xFF64BF35D8009017ull;
constexpr uint64_t kRemoveAnimDict = 0xAC5CC2B9B89CEBAFull;
constexpr uint64_t kDoesAnimDictExist = 0xF280EAF2AC80BB34ull;
constexpr uint64_t kIsEntityPlayingAnimScene = 0x44F20B4EC549384Full;
constexpr uint64_t kTaskEnterAnimScene = 0xF9BD99BB3DCD64FDull;

constexpr uint64_t kGetPedNearbyPeds = 0x8173B594DC070A03ull;
constexpr uint64_t kGetPedNearbyVehicles = 0x05DEF27D30079634ull;
constexpr uint64_t kSetVehicleDoorsLocked = 0xF8A2AA2669087595ull;
constexpr uint64_t kSetVehicleEngineOn = 0x3465D18749B305EBull;
    inline constexpr uint64_t kSetVehicleOnGroundProperly = 0xFE1F80AD8D9CCCDAull;  // SET_VEHICLE_ON_GROUND_PROPERLY(vehicle, 1, 0, 0), as the scripts call it
    inline constexpr uint64_t kActivatePhysics = 0x0F1DF8CF8EFCEE52ull;             // ACTIVATE_PHYSICS(entity)

// MetaPed natives
constexpr uint64_t kMetaPedWearPiece = 0x33E80177B03DA5B6ull;
constexpr uint64_t kMetaPedTakeOff = 0xD91AA37E72B91618ull;
constexpr uint64_t kMetaPedReleaseRequest = 0x73D9CF64D8561193ull;  // lets go of a piece that was asked for: the 12 bytes of its key, by value

// Vehicle preset & mod natives

// Player control & persistent story characters (protagonist.switch)
constexpr uint64_t kGetPlayerIndex = 0x26A8372BB81C7A4Full;
constexpr uint64_t kChangePlayerToPed = 0x0AB768C90340657Cull;               // _CHANGE_PLAYER_TO_PED(player, ped, b, b, b) -> BOOL
constexpr uint64_t kIsProtagonistPedReadyForSwitch = 0x317FC19343F91A7Bull;  // (ped) -> BOOL
constexpr uint64_t kGetPlayerCharacterHash = 0x6BB683FC651CCE47ull;          // VI_GET_PLAYER_CHARACTER_HASH(player)
constexpr uint64_t kGetPersistentCharacter = 0xCFF4391AEED220A9ull;          // VI_GET_PERSISTENT_CHARACTER(hash) -> record
constexpr uint64_t kCreatePersistentCharacter = 0x9A7C26AEB0891C98ull;       // (hash) -> record (the existing one if there is one)
constexpr uint64_t kIsPersistentCharacterValid = 0x6ECCAA0C7FF20C03ull;      // (record) -> BOOL
constexpr uint64_t kGetPerscharPedIndex = 0x9351E011CE38F58Eull;             // (record) -> ped (none while the game has it parked)
constexpr uint64_t kForceSpawnPerschar = 0x88668B8DF3523C56ull;              // (record): brings a parked character into the world
constexpr uint64_t kIsPedReadyToRender = 0x273014C35F437051ull;
constexpr uint64_t kIsPlayerSwitchInProgress = 0xAD6886E212DF34E0ull;
constexpr uint64_t kIsScreenFadedOut = 0x20D007B80AB8D37Full;
}  // namespace nat

// ---- Protagonists (Jason & Lucia) -----------------------------------------------------------
namespace protagonist {
constexpr uint32_t kJason = 0x072B3FF4u;  // joaat("player_jason")
constexpr uint32_t kLucia = 0xD058819Fu;  // joaat("player_lucia")
}  // namespace protagonist

// ---- MetaPed engine routines & signatures ---------------------------------------------------
namespace metaped {
constexpr AdrOf kResolveRva = adr::ped_resolve;
constexpr AdrOf kMetaRva = adr::clothes;
constexpr AdrOf kRemoveRva = adr::clothes_remove;
constexpr AdrOf kKeyRva = adr::clothes_key;
constexpr AdrOf kResidentRva = adr::clothes_resident;
constexpr AdrOf kRequestRva = adr::clothes_request;

constexpr FldOf kEcsOff = fld::entity_number;
constexpr FldOf kModelInfoOff = fld::entity_model_info;
constexpr FldOf kGenderOff = fld::model_gender;
constexpr uint32_t kGenderOther = 0xF6A70676u;
constexpr FldOf kCountOff = fld::clothes_count;
constexpr FldOf kBlocksOff = fld::clothes_blocks;
constexpr uint32_t kEntrySize = 0x28u;
constexpr uint32_t kItemOff = 0x50u;
constexpr uint32_t kCatOff = 0x54u;
constexpr uint32_t kShapeOff = 0x10u;  // the file of its shape (name64)
constexpr uint32_t kRecordOff = 0x08u;
constexpr uint32_t kMaxComponents = 512u;
constexpr uint8_t kStripFlags = 0x1Du;

}  // namespace metaped

// ---- Weapon objects: the pool a ped's guns come from, and the two classes in it. Offsets are from the class pointer. ----
// Pool, slot size and offsets as ViceHook 0.29.2 found them (src/ammo.cpp); the second class was read here on 2026-12-23.
namespace weapon_objects {
constexpr AdrOf kPoolRva = adr::weapon_pool;
constexpr AdrOf kClassA = adr::weapon_class_a, kClassB = adr::weapon_class_b;
constexpr uint32_t kSlotSize = 0x11D0u;
constexpr uint64_t kClassOff = 0x350u, kEntityBack = 0x70u;
constexpr FldOf kOwnerOff = fld::weapon_owner;
constexpr FldOf kRecordOff = fld::weapon_record;
constexpr FldOf kCountOff = fld::weapon_ammo;
constexpr FldOf kHashOff = fld::weapon_hash;
}  // namespace weapon_objects

// ---- A ped's face: the component its mood and its short face clips stand in. Read in the natives' own code on 2026-12-23. ----
namespace face {
constexpr AdrOf kComponentRva = adr::face_component;                                   // void*(uint32_t entity number)
constexpr FldOf kFlagsOff = fld::face_flags;
constexpr FldOf kShutOff = fld::face_shut;
constexpr FldOf kGroupOff = fld::face_clip_group;
constexpr FldOf kClipMarkOff = fld::face_clip_mark;
constexpr FldOf kRankOff = fld::face_mood_rank;
constexpr FldOf kMoodOff = fld::face_mood;
constexpr uint32_t kClipMark = 0xD775D10Bu;
constexpr uint8_t kAwake = 4;                                                       // in the flags: the face takes moods and clips
constexpr int kRanks[7] = {2, 6, 10, 15, 33, 47, 50};                               // what the mood native makes of its rank 0..6
constexpr AdrOf kClipRva = adr::face_clip;                                        // void*(uint32_t dictionary, uint32_t clip): null unless loaded
}  // namespace face

// ---- A person's variables and the marks on them (blood, bruises, mud) ------------------------
namespace person {
constexpr AdrOf kStoreRva = adr::ped_variables;                                       // void*(uint32_t entity number): the component with the variables
constexpr uint64_t kBoardOff = 0x40u;
constexpr FldOf kGroupCountOff = fld::variable_group_count;
constexpr FldOf kGroupsOff = fld::variable_groups;  // in it: a hash table of groups of 16
constexpr uint64_t kWalkVar = 0xD06FDE5Eull;                                        // what _SET_PED_DESIRED_LOCO_MOTION_TYPE writes
constexpr uint64_t kLimpVar = 0x21EEB4836ull;                                       // what _FAKE_SET_PED_LOCO_INJURED writes, a float
constexpr AdrOf kMindRva = adr::ped_mind;                                        // void*(uint32_t entity number): the component with, among more, the feelings
constexpr FldOf kFeelingNowOff = fld::feeling_now;
constexpr FldOf kFeelingsOff = fld::feelings;                // a pointer; in what it points to: the number of the one in force
constexpr uint64_t kFeelingSize = 0x90u, kFeelingNameOff = 0x40u, kFeelingIdOff = 0x60u;
constexpr int kFeelings = 32;
constexpr AdrOf kDamageRva = adr::ped_damage;                                      // void*(ped*): what is drawn on this ped
constexpr FldOf kMarkListOff = fld::mark_list;
constexpr FldOf kMarkCountOff = fld::mark_count;                 // int32 and uint16[]
constexpr AdrOf kMarkRva = adr::damage_mark;                                        // void*(uint16_t mark number)
constexpr AdrOf kPackRva = adr::damage_pack;                                        // void*(uint32_t damage pack): null when there is none by that name
constexpr AdrOf kPackHasRva = adr::damage_pack_has;                                     // bool(pack*, mark*): the mark is one of this pack's
}  // namespace person

// ---- Character Looks engine routines & signatures -------------------------------------------
namespace looks {
constexpr AdrOf kResolveRva = adr::ped_resolve;
constexpr AdrOf kModelRva = adr::look_model;
constexpr AdrOf kLookRva = adr::look_copy;
constexpr AdrOf kRecordRva = adr::look_record;
constexpr AdrOf kDressRva = adr::look_dress;
constexpr AdrOf kResidentRva = adr::clothes_resident;

constexpr FldOf kModelInfoOff = fld::entity_model_info;
constexpr FldOf kFiledOff = fld::look_filed;
constexpr FldOf kStampOff = fld::look_stamp;
constexpr uint32_t kNoModel = 0x3FFFFFu;
constexpr uint8_t kWholeLookMode = 2u;

}  // namespace looks

// ---- Body ECS parameter store routines & signatures -----------------------------------------
namespace body {
constexpr AdrOf kEntityFromIdRva = adr::ecs_entity;
constexpr AdrOf kSetParamRva = adr::body_set;
constexpr AdrOf kType3Rva = adr::body_type_ped;
constexpr AdrOf kType1Rva = adr::body_type_table;
constexpr AdrOf kType2Rva = adr::body_type_store;
constexpr uint32_t kBodyDofType = 0x2DEEFADDu;
constexpr FldOf kEcsOff = fld::entity_number;

// The store chain (bodyshape.cpp storeOf, from KLVS and Z-ROX's research). The three globals above are
// one-byte type indices. A component of an object by type: six candidate slot bytes at +0x18 + type * 6 (0x1E: none),
// the slot's pointer at +0xA0 + slot * 8.
//   entity -> component(type3) -> +0x08 object -> component(type1) -> +0x18 table
//          -> byte at table + 0xC0 + type2 (0xFF: none) -> store pointer at table + 0x10 + byte * 8
constexpr uint32_t kCompSlotsOff = 0x18u;
constexpr uint32_t kCompSlotsPerType = 6u;
constexpr uint8_t kCompNoSlot = 0x1Eu;
constexpr uint32_t kCompPtrsOff = 0xA0u;
constexpr uint32_t kType3ObjectOff = 0x08u;
constexpr uint32_t kType1TableOff = 0x18u;
constexpr uint32_t kTableIndexOff = 0xC0u;
constexpr uint8_t kTableNoIndex = 0xFFu;
constexpr uint32_t kTableStoresOff = 0x10u;
// The store: +0x20 a list of 12-byte entries {u32 id, u32 type, .., u16 slot at +0xA}, +0x50 their count, +0x68 the
// float values by slot.
constexpr uint32_t kStoreListOff = 0x20u;
constexpr uint32_t kStoreCountOff = 0x50u;
constexpr uint32_t kStoreValuesOff = 0x68u;
constexpr uint32_t kStoreEntrySize = 12u;
constexpr uint32_t kStoreEntryTypeOff = 0x04u;
constexpr uint32_t kStoreEntrySlotOff = 0x0Au;
constexpr uint32_t kStoreMaxEntries = 50000u;

}  // namespace body

// ---- Combat tables (build 1.0.2.1) ----------------------------------------------------------
namespace combat {
// BehaviourFlags ids SET_PED_COMBAT_ATTRIBUTES takes, read from this build's own enum (see upstream
// tools/re/combat/behaviour_flags_1794606036.txt). The GTA V ids point at unrelated flags here.
constexpr int kFlagAlwaysFlee = 8;
constexpr int kFlagDisableFleeFromCombat = 43;
}  // namespace combat

}  // namespace ks::b1794606036
