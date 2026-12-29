# Runtime Materials Reverse-Engineering Notes (GTA VI Xbox Series 1.0.2.1, build 1794606036)

All RVAs, struct offsets, vtable addresses, and signatures below were established statically from
`game_scarlett_master.exe` (PE timestamp `1794606036`, image size `0x0B06D000`) and verified against
live game memory across spawned props (`.zdr` and `.zft`), glass building pieces, vehicles, and the
local player ped.

## 1. Memory Chain: `Entity -> Drawable -> ShaderGroup -> Shader -> Parameters & Textures`

```
CEntity* (resolved from script Ref16 via RVA 0x00350170)
  +0x20 : CBaseModelInfo* (+0x60 u64 modelKey, +0x68 u32 nameJoaat)
  +0x28 : fwDrawData* (drawHandler)
            +0x08 : rmcDrawable* (drawable; checked non-null by DOES_ENTITY_HAVE_DRAWABLE @ 0x03C35010)
                      +0x10 : grmShaderGroup* (vtable == imageBase + 0x065F6D88)
                                +0x08 : pgDictionary<grcTexture>* (optional embedded TXD)
                                +0x10 : grmShader** shaders
                                +0x18 : uint16_t shaderCount
                                +0x1A : uint16_t shaderCapacity
            +0x18 : extension/shader-effect list (searched by RVA 0x050705D0)
                      +0x04 (+0x1C of dh) : uint32_t count
                      +0x08 (+0x20 of dh) : CCustomShaderEffect** items
                      +0x10 (+0x28 of dh) : uint64_t bitmask (bit (31 + id) set when present)
                        id 0x00 -> CCustomShaderEffectTint (vtable RVA 0x06500C10; tint float at +0x20/+0x30)
                        id 0x11 -> liquid/object tint extension (used by GET/SET_OBJECT_TINT_INDEX)
  +0x30 : uint8_t entityType (2 = vehicle, 3 = ped, 4 = object)
  +0x9C : uint32_t ecsEntityId (resolved via RVA 0x04D9FA40)
```

### Live verification evidence (imageBase `0x7FFF35960000`)

| Entity | Model | `drawHandler` vtable RVA | `drawable` vtable RVA | `grmShaderGroup` vtable RVA | Shaders |
|---|---|---|---|---|---|
| Building piece (`.zdr`) | `td_resi_wall_windows_a_3` | `0x0646E360` | `0x061FFFD0` | `0x065F6D88` | 2 (`standard_2lyr`, `standard_decal_normal_only`) |
| Glass facade (`.zft`) | `ds_13_bglass02` | `0x06470B90` | `0x062090C0` | `0x065F6D88` | 3 (`standard`, 2× `standard_glass_breakable`) |
| Prop (`.zft`) | `prop_am_flag_cone_castle_01a` | `0x06470B90` | `0x062090C0` | `0x065F6D88` | 2 |
| Vehicle (`.zft`) | `emerus` | `0x0646F010` | `0x062090C0` | `0x065F6D88` | 4 (`0x476AC73A`, 2× `standard_vehicle_glass`, `0x389206D1`) |
| Player Ped | `player_jason` / `player_lucia` | `0x0646E7E0` | `0x062090C0` | `0x065F6D88` | 1 (base drawable; MetaPed clothing pieces live in MetaPed components) |

Every tested entity kind shares the exact `grmShaderGroup` vtable `imageBase + 0x065F6D88`, which
`materials.cpp` checks before walking any shader array.

## 2. `grmShader` (0x40 bytes) & `grcEffect`

Proven from `grmShader::Place` (`RVA 0x00325270`), `grmShader::SetVar` (`RVA 0x04F96890`),
`grmShader::GetTexture` (`RVA 0x04EE12A0`), and the drawable walker (`RVA 0x04F43650`):

```
grmShader (0x40 bytes):
  +0x00 : grcEffect* effect       (in raw .zdr/.zft files: u32 shaderNameHash + u32 0x6D657461 "atem",
                                   resolved at load time via RVA 0x00B5A4F0)
  +0x08 : void** cbufPtrs         (CPU shadow constant buffers, indexed by cbufIdx)
  +0x10 : uint64_t* texPtrs       (texture slots; bit 63 == 0 -> embedded grcTexture*;
                                   bit 63 == 1 -> external ref; see section 3)
  +0x20 : uint64_t rawLayoutRef   (unfixed resource offset 0x50xxxxxx from .zdr/.zft)
  +0x30 : GpuCbuf* gpuCbufs       (array of { void* gpuWritePtr; uint64_t fence; }, stride 0x10)
  +0x3A : uint16_t dataSize
  +0x3C : uint32_t bucketAndFlags

grcEffect:
  +0x00  : grcEffectLayout* layout
             +0x00 : uint8_t  cbufCount
             +0x01 : uint8_t  texCount
             +0x04 : uint8_t  totalParams
             +0x06 : uint16_t dataSize
             +0x18 : uint16_t* cbufSizes (bytes per constant buffer)
             +0x50 : ParamEntry* params (totalParams entries, 16 bytes each)
  +0xC88 : VarMetaBlock* varMeta  (NOTE: may be 4-byte aligned, e.g. 0x10edfbf9c on `standard` and
                                   0x10ee6edcc on `standard_2lyr`; do not require 8-byte alignment!)
             +0x00 : uint16_t numTexVars
             +0x02 : uint16_t numConstVars
             Array of 24-byte VarMeta entries starting at +0x00:
               Texture vars occupy [0 .. numTexVars - 1]
               Constant vars occupy [numTexVars + varIdx] (byte offset = (numTexVars + varIdx) * 24):
                 +0x08 : uint8_t  varType  (see table below)
                 +0x0A : uint16_t arrayCount (0 means 1)
                 +0x0C : uint16_t byteOffset (offset inside cbufPtrs[cbufIdx])
  +0xD10 : uint32_t shaderNameHash (joaat of preset name in common.rpf/shaders/sga_spsdb/presets.spsdb)
  +0xD14 : uint16_t effectIndex

ParamEntry (16 bytes, at *(grcEffectLayout + 0x50) + k * 16):
  +0x00 : uint32_t semanticHash   (checked first by LookupVar @ 0x04F298A0)
  +0x04 : uint32_t paramNameHash  (checked second by LookupVar @ 0x04F298D0; matches .zdr/.zft hashes)
  +0x08 : uint16_t cbufIdx / texSlot
  +0x0A : uint16_t varIdx         (index into VarMetaBlock)
  +0x0C : uint8_t  kind           (0 = texture, 3 = constant)
```

Note: The 1-based variable handle passed to `grmShader::SetVar` (`0x04F96890`) is `uint8_t(k + 1)`.

### `varType` byte-size table (`RVA 0x061EDA10`, queried by `0x04F96A10`)

| `varType` | Type | Bytes | Live evidence |
|---|---|---|---|
| `0` | `bool` | 4 | `0x061EDA10[0] = 4` |
| `1..4` | `int`, `int2`, `int3`, `int4` | 4, 8, 12, 16 | `0x061EDA10[1..4]` |
| `5..8` | `uint`, `uint2`, `uint3`, `uint4` | 4, 8, 12, 16 | `0x061EDA10[5..8]` |
| `9..12` | `float`, `float2`, `float3`, `float4` | 4, 8, 12, 16 | Confirmed on `emerus` (`vtype=9` float, `vtype=10` float2) and `tintOverride` (`vtype=12` float4 `[1,1,1,0]`) |
| `13..14` | `mat4x4` | 64 | `0x061EDA10[13..14] = 64` |

## 3. Texture Resolution (`grmShader::GetTexture` @ `RVA 0x04EE12A0`)

For texture slot `s` (`raw = texPtrs[s]`):
- If `(raw >> 63) == 0`: `grcTexture* = raw` (embedded texture, e.g. `TintPaletteTex`).
- If `(raw >> 63) == 1`: external texture reference:
  - `ref = raw & 0x7FFFFFFFFFFFFFFF`
  - `idx = *(uint16_t*)(ref + 0x06)`
  - `entry = *(uint64_t*)(imageBase + 0x09C3E108) + idx * 16`
  - If `min(entry[0x0C], entry[0x0E]) != 0`: `grcTexture* = *(uint64_t*)(*(uint64_t*)(entry + 0x00) + 0x28)`
- Dimensions on `grcTexture*`: `sub = *(uint64_t*)(tex + 0x08)`, `width = *(uint16_t*)(sub + 0x38)`, `height = *(uint16_t*)(sub + 0x3A)`.

## 4. Mutation Paths & Scope Analysis

1. **Shared model shader constant write — `grmShader::SetVar` (`RVA 0x04F96890`)**:
   - Signature: `void __fastcall grmShader_SetVar(grmShader* sh, uint8_t handle1Based, const void* src, size_t bytes)`.
   - Writes `src` into the CPU shadow buffer (`cbufPtrs[cbufIdx] + byteOff`) **and** updates the GPU constant buffer at `sh + 0x30`: if `gpuCbufs[cbufIdx].fence == 0` it writes directly into `gpuWritePtr + byteOff`; if fenced (`!= 0`, observed live on `emerus` as `fence = 0x17AC/0x17AD`), it retires the old GPU buffer (`0x04FB0200`), allocates a fresh GPU buffer (`0x000F9F00`), and copies the whole constant buffer.
    - **Scope: `model_shared`**. Because `drawHandler + 0x08` points to the shared `rmcDrawable` resource, changing a parameter affects every live instance of that model (verified live across two `ds_13_bglass02` and two `prop_am_sign_neon_bar_01a` instances) until restored, client disconnect, addon shutdown, or model stream-out/reload.
    - **What visually changes on screen (live-verified with screenshots)**:
      - **Emissive shaders (`standard_emissive_layer`, `standard_emissive_layer_alpha`, `standard_emissive_layer_inst`, `standard_emissive_animated_inst`)**:
        - **`0x7AB0FD74`** (`float3` RGB emissive colour, e.g. default `[0.965, 0.843, 0.059]` yellow on `prop_am_sign_neon_bar_01a`): setting `[1.0, 0.05, 0.55]` visibly turns the neon glow **hot pink** immediately on screen (`build/scratch/mat/proof-before.jpg` -> `proof-pink.jpg` -> `proof-restored.jpg`).
        - **`emissiveMultiplier`** (`float`, e.g. `2250` on `prop_am_sign_neon_bar_01a`, `200` on `prop_am_tanning_booth_01a`): visibly dims/extinguishes (`2250 -> 50 -> 0 -> 2250`, `nw-shot-0..3.jpg`) or boosts glow live.
      - **Non-emissive `standard`, `standard_2lyr`, `standard_glass_breakable`, `standard_glass_breakable_sticker`, `standard_secmo`**:
        - All 45–92 constant parameters decode 100% once 4-byte `varMetaPtr` alignment is respected, and `grmShader::SetVar` writes cleanly to both CPU `cbufPtrs[0]` and GPU `gpuCbufs[0].gpuWritePtr` (confirmed live by memory readback).
        - However, testing `tintOverride` (`0xF08653A5`), `0xB1B16AAF`, `0x2054B735`, `0x4E9F35FB`, `0x9CC93A87`, `0xFF11711D`, and even zeroing all 206 constant parameters across `mint_wall_glass_bk_sm_ent_02a`, `prop_am_flag_cone_castle_01a`, `td_resi_wall_windows_a_3`, and `am_ext_glass_bk_04_a` proved that RAGE9's non-emissive `standard` and `standard_glass_breakable` pixel shaders source base/glass albedo from **`DiffuseTex`** (bindless texture index array at `sh->gpuCbufs[cbufCount]`, built in `0x04F966A0`) rather than `tintOverride`. Plain unlit glass windows therefore do **not** turn pink from `cbuf0` constant writes alone; changing their colour requires either an emissive shader (`0x7AB0FD74`), a model with a `TintPaletteTex` (`SET_OBJECT_TINT_INDEX`), or bindless texture replacement (not yet implemented).

2. **Per-instance tint palette — `SET_OBJECT_TINT_INDEX` (`0xACDB2FCC68E25FFA`) / `GET_OBJECT_TINT_INDEX` (`0x04745BDC452B1AF1`)**:
   - Disassembled at `0x04C193A0` / `0x04C1F660`: mutates per-entity `CCustomShaderEffectTint` (`id 0` on `drawHandler + 0x18`).
   - **Scope: `per_instance`**. Verified live (`0 -> 2 -> 0`) on `mint_prefab_cabin_window_01a`, `td_resi_wall_windows_a_3`, `prop_am_kiosk_airport_checkin_01a`, `prop_am_tanning_booth_01a`, and `le_screen_b_ocean_view_hotel_01`; only produces a visible palette swap on props whose authored `TintPaletteTex` contains distinct palette rows.

3. **Per-instance ECS material override natives — `_SET_MATERIAL_VECTOR_FOR_ENTITY` (`0x81DAE8386FD92B07`) & `_SET_MATERIAL_FILL_LEVEL_FOR_ENTITY` (`0x4D610E569969AA00`)**:
   - Disassembled at `0x03C24930` / `0x03C249E0`: looks up the entity's ECS object (`0x04D9FA40(ecsId)`), reads component type byte `g_0ABBE908` (value `2` live), checks slot byte `[ecsObj + compType*6 + slot + 0x19] != 0x1E`, and records the override in the per-entity buffer (`0x04DA2D90`).
   - **Scope: `per_instance`**, but only functions on entities that carry the `g_0ABBE908` ECS component. Confirmed live: `materials.inspect` reports `perInstance.hasMaterialOverrideComponent: true` on `le_screen_b_ocean_view_hotel_01` and `false` on standard building/glass props (`ds_13_bglass02`, `td_resi_wall_windows_a_3`, `mint_prefab_cabin_window_01a`).

## 5. Per-Instance `grmShaderGroup` Cloning & GPU-Coherent Texture Swapping (build 1794606036)

### 5.1 Engine-Native Per-Instance Cloned `grmShaderGroup`
All four `fwDrawData` subclasses (`.zdr` `0x0646E360`, `.zft` `0x06470B90`, vehicle `0x0646F010`, ped `0x0646E7E0`)
inherit from base `fwDrawData` (`vtable 0x0646D8B0`), share `vtable[0x160/8] = 0x00086FC0` (`mov rax, [rcx+8]; ret` -> `rmcDrawable*`),
and call `RemoveClonedSg(dh)` (`0x05238060`) from `~fwDrawData` (`0x05237D80`) when the entity is destroyed.

```
fwDrawData (drawHandler):
  +0x11C : uint16_t cloneGate   (must be 0xFFFF for CloneForDh / GetClonedSg to operate)
  +0x127 : uint8_t  cloneFlags  (bit 0x10 set while a per-instance cloned grmShaderGroup is registered)
```

Global registry:
- Mutex: `imageBase + 0x0876FE40`
- Hash map (`fwDrawData* -> grmShaderGroup*`): `imageBase + 0x0876FE38`

Engine functions (all verified in live `vodka.exe` memory on build `1794606036`):
1. **`grmShaderGroup* __fastcall CloneForDh(fwDrawData* dh)` — `RVA 0x00953A00`**:
   - Calls `RemoveClonedSg(dh)` first, reads `drawable = dh->vtable[0x160/8]()`, checks `[dh+0x11C] == 0xFFFF`,
     clones `drawable->shaderGroup` via `grmShaderGroup::Clone` (`0x04F96310`), sets `dh+0x127 |= 0x10`, locks
     `0x0876FE40`, inserts `(dh -> clonedSg)` into `0x0876FE38`, and returns `clonedSg`.
2. **`grmShaderGroup* __fastcall GetClonedSg(fwDrawData* dh)` — `RVA 0x05094FA0`** (43 renderer/draw callers):
   - Fast-path checks `[dh+0x11C] == 0xFFFF` and `(dh+0x127 & 0x10) != 0`; looks up `dh` under mutex `0x0876FE40`.
3. **`void __fastcall RemoveClonedSg(fwDrawData* dh)` — `RVA 0x05238060`**:
   - Fast-path returns immediately if `(dh+0x127 & 0x10) == 0`.
   - Otherwise clears `dh+0x127 &= ~0x10`, erases `dh` from `0x0876FE38` under mutex `0x0876FE40`, and calls
     `clonedSg->~grmShaderGroup(1)` (`0x04FAF8D0 -> 0x04FAFF30 -> 0x04FB0030`), which DecRefs external textures
     (`0x00108700`) and deferred-retires fenced GPU buffers (`0x04FB0200`).
4. **Why none of the three is called to make or remove a copy** (24 December, after a crash at `0x043C614B`):
   - `fwDrawData::AddToDrawList` (`0x0008EEE0`, at `0x0008F647`) calls `RemoveClonedSg(dh)` every frame for most entities
     (`dh+0x123 & 1 == 0`), so a copy that carries the bit is lost again. `GetClonedSg` also looks into the table when
     `dh+0x11C != 0xFFFF`, so ours carry `0xFFFE` there and never the bit (`dh+0x129 & 0x04` must be 0, or `0x0008F4D9`
     writes that number).
   - Without the bit `~fwDrawData` removes nothing either: the entry of a deleted entity stayed behind. `CloneForDh` does not
     overwrite an entry it finds (`0x00953C4B`), so the next thing made at that address and coloured was drawn with the
     deleted one's list of shaders, and an index past its end ended the game.
   - `RemoveClonedSg` destroys the group at once, while a picture under way may still use it. And between `CloneForDh` setting
     the bit and our clearing it, a frame could remove the new copy.
   - So `materials.cpp` does the steps itself. Make: allocate `0x38` bytes, the copy constructor `0x04F96310`, and under the
     game's lock put the entry in, over an old one if there is one, then write `0xFFFE`. Take back: under the lock write
     `0xFFFF`, take the entry out; the group is destroyed, and the model a texture came from let go, 30 frames and a second
     later. The addresses are read from the code of `CloneForDh`.
   - **A deleted entity is still drawn for a moment.** Taking its entry out then ends the game too (`0x0509510D`, the same day:
     `GetClonedSg` finds the number `0xFFFE`, no entry, and takes the number for that of a variation). So for an entity that is
     gone, or is drawn from other data since it streamed out, everything stays until its draw data is no longer what it was:
     `~fwDrawData` first writes its base class (`0x0646D8B0`) at `+0`, and that is also when the game destroys copies of its
     own. `takeOutLeft()` looks every frame, also in one whose time is used up; it does not matter who deleted the thing, and nothing is written to its memory.
   - A coloured entity that streams out exists and has no draw data at all, so each record asks for the end of its own draw
     data and not for the entity's. And an old entry harms also what was never coloured: a new thing at that address with a
     variation of its own (`+0x11C` is a number) looks into the table. So the list of what is left outlasts a reload of the
     addon, in a named piece of memory of the process. Not closed: draw data that ends, is made again at the same address with
     a variation and is drawn, all between two of our ticks.
   - The table (`clone_table.h`; `tools/tests/clone-table.cpp` tries it against a plain map): groups `+0x0876FE30`, entries
     `+0x0876FE34`, list `+0x0876FE38`, lock `+0x0876FE40` (take `0x4B40`, give back `0x04D9DAB0`). A group is 16 tags and 16
     pairs, `0x110` bytes; it grows (`0x056E0900`) at 13.92 entries a group.
   - Ownership: every record carries the client that wrote it last. `restoreForConn` takes back only that client's records;
     a clone with a record of somebody else is handed to them and stays. `materials.restore` matches one entity's own
     records and shaders, and needs `all: true` for everything: an entity that is gone matches nothing
     (`tools/acceptance/material-owners.mjs`).

### 5.2 GPU-Coherent Texture Slot Swapping (`grmShader::SetTexture`) & TXD Pinning
- **`void __fastcall grmShader::SetTexture(grmShader* sh, uint16_t slot, uint8_t kind /*0*/, grcTexture* tex, void* extRef)` — `RVA 0x04F66840`**:
  - Returns immediately if `kind != 0`.
  - Saves `oldRaw = sh->texPtrs[slot]`, writes `tex`, and if `extRef != nullptr` (or resolved via `0x04F668F0`), writes
    `extRef | (1ull << 63)` and calls `AddRef(extRef, 0x20)` (`0x000E9BE0`).
  - If `oldRaw` had bit 63 set, calls `DecRef(oldRaw & 0x7FFFFFFFFFFFFFFF, 0x20)` (`0x00108700`).
  - Tail-calls `grmShader::UpdateGpuTextureSlot(sh, slot)` (`0x04F669B0`).
- **`void __fastcall grmShader::UpdateGpuTextureSlot(grmShader* sh, uint64_t slot)` — `RVA 0x04F669B0`**:
  - Updates the bindless texture descriptor index array at `sh->gpuCbufs[cbufCount]`, retiring and reallocating via
    `0x04FB0200` + `0x000F9F00` when fenced.
  - `vodka`/larp installs a 5-byte `E9` detour at `+0..+5` (observed live: `E9 DB A5 05 FB CC`) to mirror the updated
    bindless texture descriptor onto host D3D12, leaving bytes `+6..+19` intact.
- **Streaming TXD residency (`REQUEST_MODEL` pinning)**:
  - Live testing showed `AddRef(extRef, 0x20)` keeps the reference entry alive, but once the temporary swatch entity
    is deleted and `SET_MODEL_AS_NO_LONGER_NEEDED` has run, the streaming manager evicts the source TXD (`globalTexTable`
    loaded count drops to 0 and the surface falls back to grey).
  - `materials.cpp` refcount-pins `srcEm.modelKey` via `REQUEST_MODEL` on texture swap and releases it via
    `SET_MODEL_AS_NO_LONGER_NEEDED` on restore / disconnect / shutdown, keeping the 256×256 borrowed texture resident
    with zero extra entities left in the world.

### 5.3 Live Daylight Proof (`ds_13_bglass02`, build 1794606036)
- Two identical `ds_13_bglass02` glass facades spawned side by side in daylight (`build/scratch/mat/daylight-before.jpg`).
- One call `await g1.setMaterial({ shader: "glass", color: "pink" })` (`scope: "per_instance"`, `route: "texture_swatch"`,
  using the built-in pink swatch)
  - `g1` cloned (`0x134640380` vs shared `0x2546BD55A0`), both `standard_glass_breakable` shaders confirmed swapped to
    256×256 solid pink `DiffuseTex` (`0x13878DBA0`, still resident 600 ms after temporary swatch deletion), visibly bright
    solid pink in daylight (`build/scratch/mat/daylight-pink-instance.jpg`).
  - `g2` right beside it remained `clonedInstance: false`, untouched transparent blue-green glass.
- `await g1.restoreMaterials()` released the clone (`restored: 1`, `remaining: 0`, `g1Sg` back to `0x2546BD55A0`),
  visibly restored to original glass (`build/scratch/mat/daylight-restored.jpg`).

### 5.4 Kinds whose colour no texture of their own holds (24 December, build 1794606036)
Measured in pictures; `docs/material-palette.md` has the table, `colourPlan` in `mcp/lang/modules/materials.mjs` the rule.
- **`standard_vehicle_2lyr*` on props.** Value `0x5F88DAE9` (float): 0 mixes the paint from the car paint's own lists, and no
  texture shows; 1 takes the layer textures `0x346394EA` and `0x7D4F12E2`. Slot `0x2BB2EDE8` is a mask whose blue is the
  lightness: a red bound there makes the paint black. None of the other 70 values changes the colour.
- **Letters (`distance_map`).** Their colour is `TintPaletteTex` (`0x2C8D7182`), a `Texture1D`: a flat picture in it reads as
  black. `fillColor` changes nothing. A palette of one colour is made with the game's own function `0x0034BEB0`, called as it
  makes its white palette (`0x5BFF1C4`): `(name64, desc, 0, 2, {pixels, rowBytes}, 8, 0, float4 zero, 0, 0)`, desc (14 bytes)
  `u16 width, height, depth; u8 shape (0: one-dimensional), format 29, 0xFF, 0, levels 1`. The texture a shader takes is at
  `+0x28` of what it returns. Pixels written into a palette that exists are not seen: the layer keeps its own copy.
  The white palette is one for the whole game (every prop without a palette has it).
- **Distant stand-ins (`prop_batch_slod*`), `standard_uber_4lyr*`, woven cloth (`ped_standard*muv*`).** The shader pointer in
  the entity's own copy of its group is replaced by a copy (`0x04F96570(from, to)`, `0x40` bytes from the game's allocator) of a plain
  `standard` one, with the passes (`+0x3C`) of the one it replaces. The one that goes is ended (`0x04FB0030`, then
  `0x04D9C130(ptr, 0x40)`) a second later; ours goes with the copy. A person's garment under a plain material loses its
  shape, so people keep their refusal.
- **Props drawn as clothing** (draw data class `0x0646E660`: bags, phone cases, flags). They do not look into the table of
  copies. `0x00293AF0` fills in `dh+0x380` when the thing is first drawn (`dh+0x934` bit 0): a group that belongs to the MODEL, so a
  change in it shows on every copy. `dh+0x388` = 1 says that the group is this thing's own, and `0x01AF17D0` then ends it with the draw
  data. Our copy goes there, with that 1; a restore puts the old pointer and flag back.
- **Liquid (`water_bucket`).** Drawn in a pass of its own (`+0x3C` = `7F40`) from the model's shared material: a value set on a
  copy, or the copy's shader replaced, changes nothing; the same with `scope: "shared"` does. `0x2C64469D` is what it scatters and
  `0x701C8911` what it swallows on a metre, both for red, green and blue.
- **What tints a light** (seen Dec 24). The light is `0x7AB0FD74` times `DiffuseTex` times the moving pictures (`0xE5B043D3`, `0x5737DCCA`) times
  the tint palette `0x2C8D7182` times `EmissiveTex` (`0x8E0D63EE`). A green screen stayed green under pink until its moving picture was white, a yellow
  neon bottle turned red until its palette was white. White in `EmissiveTex` burns out to white; only `standard_emissive_animated_3lyr` (the UFO's
  sun) has a coloured one, and takes grey. The flames of that sun (`standard_emissive_layer_alpha`) stayed blue with all of it white; the ghost ship, of the
  same kind, did not.
- **Where a tint applies** (seen Dec 29). The alpha of `SpecularTex2` (`0x739E3D0D`) says it: 0 keeps the picture's own colour. The white bands
  of a life ring, the light stripes of a rug and the silver on a card are such places. A tint palette alone never reaches them.
- **The film of light on dirt and stains** (seen Dec 29). `0x3BB5EB4C` and `0x134D2C5C` say how much the shine of a layer of dirt replaces the shine of
  the thing under it, `0x9DB47191` the same for a stain (decal). Dirt is white and dull in that layer, so a red mattress came out brown. At 0 the
  thing's own gloss is seen. `0x0BC0CD58` is how much of a stain there is, 1 for all. `0x6A8062B8` = 0 takes away the soft edge of a stain, and with it its
  shape: not used.
- **What the game blocks.** `signs`, `signs_emissive`, `signs_emissive_inst`: the numbers it prints. All 21 values and the one texture
  tried on a crate: no change; under `signs_emissive` the same red comes out darker, whatever its values are, so the ink lies in the points of the model; a
  plain material draws a block. `radar`: neither values nor textures; under ten other materials, in its own passes and in
  theirs, nothing is drawn.

## 6. Performance Notes
- Bulk-reading `ParamEntry` (`16 * N`), `VarMeta` (`(maxVarIdx + 1) * 24`), `fxTail` (`0x90`), and each `cbuf` once per shader reduces guarded `VirtualQuery` calls by ~15×: `materials.inspect({ textures: false })` runs in **15–45 ms** across 1–4 shaders on `vodka` (down from ~436 ms with per-parameter `VirtualQuery`), and **0 µs** when unused.

## 7. Signatures Verified Before Use (build 1794606036)

- `0x00350170` (`entity_resolve`): `56 48 83 EC 20 E8 56 71 0E 00 48 85 C0 74 1E 48`
- `0x03C35010` (`does_have_drawable`): `48 85 C9 74 12 48 8B 41 28 48 85 C0 74 09 48 83`
- `0x00325270` (`grmShader_place`): `55 41 57 41 56 41 55 41 54 56 57 53 48 83 EC 68`
- `0x04EE12A0` (`grmShader_getTex`): `48 8B 04 D1 48 85 C0 79 3C 48 B9 FF FF FF FF FF`
- `0x04F43650` (`drawable_walk`): `41 57 41 56 41 55 41 54 56 57 55 53 48 83 EC 28`
- `0x00953A00` (`clone_for_dh`): `41 57 41 56 56 57 55 53 48 83 EC 38 C5 F9 7F 74`
- `0x05094FA0` (`get_cloned_sg`): `56 57 48 83 EC 28 66 83 B9 1C 01 00 00 FF 0F 94`
- `0x05238060` (`remove_cloned_sg`): `41 57 41 56 41 55 41 54 56 57 55 53 48 83 EC 48`
- `0x04F66840` (`grmShader_setTexture`): `41 56 56 57 53 48 83 EC 28 45 84 C0 0F 85 86 00`
- `0x04F669B0` (`grmShader_updateGpuTex`): `+0` original prologue (`41 57 41 56 41 54`) or `E9` / `FF 25` detour (live: `E9 DB A5 05 FB CC`), AND `+6` intact 14 bytes: `56 57 53 48 83 EC 48 48 8B 41 30 48 85 C0`.
- `0x04F96890` (`grmShader_setVar`): `vodka`/larp installs a 5-byte `E9` detour at `+0` at runtime (observed live: `E9 CB A3 02 FB CC` jumping to a relay trampoline below `gameBase`). Therefore `materials.cpp` verifies `+0` is either the original prologue (`41 57 41 56 41 55`) or a `JMP` detour (`E9` / `FF 25`), AND verifies all 22 intact bytes at `+6`: `41 54 56 57 53 48 83 EC 40 84 D2 0F 84 85 00 00 00 48 8B 01 48 89`. Live readback confirmed `grmShader::SetVar` writes both `cbufPtrs[0] + byteOff` and `gpuCbufs[0].gpuWritePtr + byteOff` (`[1, 0, 0.6, 1]` verified in GPU cbuf memory on `ds_13_bglass02`).

## 8. Woven clothes on a person (build 1794606036)

Most shirts, jackets, trousers and skirts of people (shaders with `muv` in the name) have no picture of their own colour. `woven.cpp`
colours them.

- **Where it is:** the draw data of a person is entity `+0x28`. In it `+0x150` is the look (`+0x18` count, `+0x20` garments of `0x110` bytes: `+8` style,
  `+0x24..26` made flags), `+0x300` what is drawn (`0x80` bytes each, `+0x74` number of the garment's table) and `+0x318 + 4 * i` whether garment `i` is woven.
  In a garment `+0x10` is its item and `+0x1C` its category, as in `metaped.components`. That list also has pieces that are not drawn, so a
  garment's number is not its place there.
- **The table:** `0xF00` bytes, 30 rows with 16 bytes for each of 8 areas of cloth. The rows from `0x910` to `0xD90` are ten colours. Each holds three
  shades as bytes of light: a tenth of the colour, the colour, and a paler one (saturation and value times 0.55, plus 0.45). The fourth byte of the
  colour says whether it is used.
- **A print** that covers the garment is bit 0 of `+0xE10`; its pictures stand in the rows `0x780` to `0x88F`, each as the number the graphics card knows it by
  (32 bits: how far the texture's description at `+0x18` lies behind the first one, in steps of 32 bytes, as `shader_update_texture` works it out). While the bit
  is set the colours of the threads hardly show. The style has seven pictures for each area, from `+0x18` (a pointer each: the texture at
  `+0x28`, its name behind `+0x30` at `+8`), so a number is found back as a picture with a name. The first four of an area are of the cloth, the picture of the
  print is the first number of its row from `0x810`. Most prints are masks between two threads and need none of this: they follow the colours of the threads. Another number in its place is another picture, for this
  garment only: that is how a print gets another colour.
- `0x017CBA80` (`style_pack`) fills the table in. `0x004D36F0` (`garment_restyle`: draw data, number, style, two made flags) makes it, looks it
  up by what is in it and points the garment to that entry. Two garments with different tables never share one, so a changed table
  changes one garment of one person. It takes 1 to 94 ms.
- The game makes the tables again when it builds the body anew. `tick()` sees another number and colours it again.
