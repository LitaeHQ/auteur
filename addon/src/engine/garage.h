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
    AdrOf rva;  // where it is, and with fits() whether it is there
};

// CVehicle* / entity* from an entity reference (two cells, passed by pointer). vehmods.cpp inspect().
constexpr Routine kVehicleResolve = {adr::vehicle_resolve};
constexpr Routine kEntityResolve = {adr::entity_resolve_any};
constexpr FldOf kEcsHandleOff = fld::entity_number;  // u32 ECS handle in the CVehicle (VISE)
// CVehicleModComponent* from the ECS handle: the one VISE reads through, and the same component through the ECS
// accessor (the one the fitted-parts list, the kit and the game's add are read through).
constexpr Routine kModComp = {adr::mod_component};
constexpr Routine kModCompEcs = {adr::mod_component_ecs};
// void (u32* out, u32 ecs, u32 slot hash): the item in a slot, read by the game's own code (vehmods.cpp slot()).
constexpr Routine kPartGet = {adr::part_get};
// void (CVehicleModComponent* via the ECS accessor, const item def*, u32 flag, bool): the game's own "add this part",
// which the apply-preset routine calls per part; no kit check (vehmods.cpp addPart(), called with flag 0, bool 1).
constexpr Routine kAddPart = {adr::part_add};
// The car's slots (u32 ecs, List* out) and the parts the game lists for one slot (u32 ecs, u32 slot, List* out), the
// list's data freed with the game's own free (void* data). vehmods.cpp readList(), from menyoo-dx12.
constexpr Routine kSlotList = {adr::slot_list};
constexpr Routine kSlotParts = {adr::slot_parts};
constexpr Routine kListFree = {adr::list_free};

// CVehicleModComponent (through the ECS accessor): +0x2E0 the kit it was made with, +0x304 u32 count and +0x308 the
// array of item definitions fitted now (every part: body, paint and livery included), each with its hash at +0x20.
constexpr FldOf kCompKitOff = fld::parts_kit;
constexpr FldOf kCompPartCountOff = fld::parts_count;
constexpr FldOf kCompPartArrayOff = fld::parts_list;
constexpr uint32_t kDefHashOff = 0x20;

// The mod item catalogue (Kerosene 0.10.2, PR #23; offsets from VISE): g_ModItemCatalog (+0x14 count, +0x18 u32
// offsets into the item database) and g_ItemDatabaseBase. An entry is a mod item when its +0x19 byte is 1; +0x20 its
// hash; +0x10 its meta, the slot hash at meta +0x0C; a paint when the meta names a paint slot or one of its traits
// (+0x50 table, ids from +0x71 x4, +0x2C total, +0x70 first) is 0x03.
constexpr AdrOf kModItemCatalogRva = adr::item_catalog;
constexpr AdrOf kItemDatabaseBaseRva = adr::item_database;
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
constexpr uint64_t kNatSetDirt = 0x116EA2F58A73CB9Full;      // SET_VEHICLE_DIRT_LEVEL (vehicle, float 0..1): any other level is ignored
constexpr uint64_t kNatGetDirt = 0x08DEC77710F86AAAull;      // GET_VEHICLE_DIRT_LEVEL (vehicle) -> float
constexpr uint64_t kNatPreloadItem = 0x813BB26FB97959B2ull;  // _PRELOAD_MOD_ITEM_ASSET (item): brings in the models the part needs, those of its linked items too
constexpr uint64_t kNatLinkedItems = 0x59D18972BBE09530ull;  // _GET_MOD_ITEM_LINKED_ITEMS (item, out*) -> bool: the items that come along with it

// Slots (joaat of the names in _common/modtypes; Kerosene data/vehicle_parts.txt).
constexpr uint32_t kSlotPaint1 = 0xFDB508CBu;
constexpr uint32_t kSlotPaint2 = 0x96853611u;
constexpr uint32_t kSlotPaint3 = 0x5A3D8325u;
constexpr uint32_t kSlotPaint2Alt = 0x32A87BF6u;

}  // namespace ks::b1794606036::garage

namespace ks {
// The colour of its own a vehicle has (paint.cpp, vehicle.paint with exact), sRGB 0..255; false when it has none.
struct Ent;
bool ownPaintOf(Ent v, int rgb[3]);
int64_t paintItemOf(Ent v);  // the item in its primary paint slot, -1 when it cannot be read (vehiclemods.cpp)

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
