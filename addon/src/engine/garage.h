// Auteur - vehicle customisation (engine/vehiclemods.cpp): the game's routines, natives and layouts it relies on, for
// build 1794606036 only, and the simulator's stand-in for the routines.
//
// Where each one comes from: Kerosene (MIT, build/kerosene/src/vehmods.cpp, vehcustom.cpp, vehshop.cpp, vehpresets.cpp,
// research/paint/NOTES.md and research/vehicles/NOTES.md), which took the addresses from letilav0/VISE (MIT, static
// research of 1.0.2.1) and menyoo-dx12 (MIT, the slot and part lists), and used each of them in this game build. The
// first bytes of every routine were read from this build's executable (game_scarlett_master.exe, PE stamp 1794606036)
// on 2026-12-15 and are compared with the running game before any call: a routine that moved is never called.
#pragma once
#include <cstdint>

namespace ks::b1794606036::garage {

struct Routine {
    uint64_t rva;
    uint8_t len;
    uint8_t bytes[24];
};

// CVehicle* / entity* from an entity reference (two cells, passed by pointer). vehmods.cpp inspect().
constexpr Routine kVehicleResolve = {0x00D35050ull, 16, {0x56, 0x48, 0x83, 0xEC, 0x20, 0xE8, 0x76, 0x22, 0x70, 0xFF, 0x48, 0x85, 0xC0, 0x74, 0x1E, 0x48}};
constexpr Routine kEntityResolve = {0x007BA630ull, 16, {0x56, 0x48, 0x83, 0xEC, 0x20, 0xE8, 0x96, 0xCC, 0xC7, 0xFF, 0x48, 0x85, 0xC0, 0x74, 0x1E, 0x48}};
constexpr uint32_t kEcsHandleOff = 0x9C;  // u32 ECS handle in the CVehicle (VISE)
// CVehicleModComponent* from the ECS handle: the one VISE reads through, and the same component through the ECS
// accessor (the one the fitted-parts list, the kit and the game's add are read through).
constexpr Routine kModComp = {0x04E681D0ull, 16, {0xB8, 0x11, 0x05, 0x00, 0x00, 0x48, 0x8D, 0x15, 0xD4, 0x71, 0xD5, 0x05, 0xC4, 0xE2, 0x78, 0xF7}};
constexpr Routine kModCompEcs = {0x04E68150ull, 16, {0x89, 0xC8, 0x25, 0x00, 0x00, 0x3E, 0x00, 0x3D, 0x00, 0x00, 0x04, 0x00, 0x75, 0x3A, 0x81, 0xE1}};
// void (u32* out, u32 ecs, u32 slot hash): the item in a slot, read by the game's own code (vehmods.cpp slot()).
constexpr Routine kPartGet = {0x01244DC0ull, 16, {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x53, 0x48, 0x83, 0xEC, 0x30, 0x48}};
// void (CVehicleModComponent* via the ECS accessor, const item def*, u32 flag, bool): the game's own "add this part",
// which the apply-preset routine calls per part; no kit check (vehmods.cpp addPart(), called with flag 0, bool 1).
constexpr Routine kAddPart = {0x03D1E560ull, 22, {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53,
                                                  0x48, 0x81, 0xEC, 0x58, 0x04, 0x00, 0x00, 0x48, 0x89, 0xCE}};
// The car's slots (u32 ecs, List* out) and the parts the game lists for one slot (u32 ecs, u32 slot, List* out), the
// list's data freed with the game's own free (void* data). vehmods.cpp readList(), from menyoo-dx12.
constexpr Routine kSlotList = {0x03816DB0ull, 19, {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x38, 0x48, 0x89, 0xD6}};
constexpr Routine kSlotParts = {0x03817190ull, 20, {0x41, 0x57, 0x41, 0x56, 0x41, 0x55, 0x41, 0x54, 0x56, 0x57, 0x55, 0x53, 0x48, 0x83, 0xEC, 0x48, 0x4C, 0x89, 0xC6, 0x89, 0xD7}};
constexpr Routine kListFree = {0x04D9C130ull, 12, {0xE9, 0x1B, 0x00, 0x00, 0x00, 0xCC, 0xCC, 0xCC, 0xCC, 0xCC, 0xCC, 0xCC}};

// CVehicleModComponent (through the ECS accessor): +0x2E0 the kit it was made with, +0x304 u32 count and +0x308 the
// array of item definitions fitted now (every part: body, paint and livery included), each with its hash at +0x20.
constexpr uint32_t kCompKitOff = 0x2E0;
constexpr uint32_t kCompPartCountOff = 0x304;
constexpr uint32_t kCompPartArrayOff = 0x308;
constexpr uint32_t kDefHashOff = 0x20;

// The mod item catalogue (Kerosene 0.10.2, PR #23; offsets from VISE): g_ModItemCatalog (+0x14 count, +0x18 u32
// offsets into the item database) and g_ItemDatabaseBase. An entry is a mod item when its +0x19 byte is 1; +0x20 its
// hash; +0x10 its meta, the slot hash at meta +0x0C; a paint when the meta names a paint slot or one of its traits
// (+0x50 table, ids from +0x71 x4, +0x2C total, +0x70 first) is 0x03.
constexpr uint64_t kModItemCatalogRva = 0x0AB83EB8ull;
constexpr uint64_t kItemDatabaseBaseRva = 0x0AB83EC0ull;
constexpr uint32_t kTraitPaint = 0x03u;

// Natives (VISE's reading of 1.0.2.1, each used in game by Kerosene).
constexpr uint64_t kNatSlotItem = 0x5F92584040AFFA8Bull;     // (vehicle, slot) -> item in it; the slot itself = can't tell
constexpr uint64_t kNatFit = 0xF8D9720AB9633C40ull;          // _ADD_MOD_ITEM_TO_VEHICLE (vehicle, item, false): four cells
constexpr uint64_t kNatRemove = 0xBAF45734DD937C4Eull;       // (vehicle, item)
constexpr uint64_t kNatItemSlot = 0xAC7E989CA0303B7Aull;     // (item) -> the slot it goes in
constexpr uint64_t kNatPaintRgb = 0xCC9674C536710C5Cull;     // _GET_PURCHASABLE_PAINT_RGB (item, int* r, int* g, int* b) -> bool
constexpr uint64_t kNatPossiblePresets = 0xC16C62D9131B10A7ull;  // (vehicle, out*) the presets of the car's kit
constexpr uint64_t kNatApplyPreset = 0x6641A3E95C5A9BCFull;  // _APPLY_VEHICLE_PRESET_BY_HASH (vehicle, preset)
constexpr uint64_t kNatItemsOn = 0xA94B764BC661FD57ull;      // _GET_MOD_ITEMS_ON_VEHICLE (vehicle, out*): not every part
constexpr uint64_t kNatSetDirt = 0x116EA2F58A73CB9Full;      // SET_VEHICLE_DIRT_LEVEL (vehicle, float 0..15); no getter

// Slots (joaat of the names in _common/modtypes; Kerosene data/vehicle_parts.txt).
constexpr uint32_t kSlotPaint1 = 0xFDB508CBu;
constexpr uint32_t kSlotPaint2 = 0x96853611u;
constexpr uint32_t kSlotPaint3 = 0x5A3D8325u;
constexpr uint32_t kSlotPaint2Alt = 0x32A87BF6u;

}  // namespace ks::b1794606036::garage

namespace ks {
// The simulator's stand-in for the routines above (tools/sim/ext/w10.inc exports it as auteurSimGarage): the slot and
// part lists, the fitted parts, the kit, the catalogue and the game's add, over the same simulated car the natives see.
struct SimGarageV1 {
    uint32_t version;  // 1
    int (*slot_list)(uint64_t a, uint64_t b, uint32_t* out, int maxOut);
    int (*slot_parts)(uint64_t a, uint64_t b, uint32_t slot, uint32_t* out, int maxOut);
    int (*fitted)(uint64_t a, uint64_t b, uint32_t* out, int maxOut);
    uint32_t (*kit)(uint64_t a, uint64_t b);
    int (*catalog)(uint32_t* hashesOut, uint32_t* slotsOut, int maxOut);
    int (*add_part)(uint64_t a, uint64_t b, uint32_t item);
};
}  // namespace ks
