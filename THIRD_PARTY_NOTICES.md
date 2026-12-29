# Third-party material

Auteur's own code has no license yet (see the README). The material below is other people's and keeps their terms.

## ViceHook (MIT)

[ViceHook](https://github.com/0x000NULL/vicehook) by 0x000NULL and contributors: `upstream/vicehook` is a git submodule
pinned to a release (v0.35.0), with its own `LICENSE` and `NOTICE.md`. None of its files are copied here. The addon builds
against its SDK headers (`upstream/vicehook/sdk/inc`); `addon/ViceHook.def` lists the function names that header
declares, and `tools/sim/` implements the same interface as a stand-in for testing.

Two pieces are adapted from its source: `addon/src/engine/hostsdk.cpp` reads and sets the rounds in a gun from the same
ammo records, found and checked the same way, as ViceHook's `src/ammo.cpp`; `addon/src/engine/settings.cpp` writes the size of
a mark on the map where `markerSize` in its `src/spawn.cpp` does, and keeps it the same way.

## Kerosene (MIT)

The following files include adaptations or technical references from
[Kerosene](https://github.com/ACDevkit/Kerosene) by ACDevkit and contributors.
Auteur builds and runs independently of that project.

| File | What |
|---|---|
| `addon/src/engine/builds/where_1794606036.h` (the numbers), `b1794606036.h` (their names) | Addresses and first-byte signatures adapted from Kerosene, which in turn credits arcalone, nvianin, dschmidt10, Protagonist Swap Mod (Sweet-Victory), Modmee Character Editor (Modmee), KLVS and Z-ROX, SixNG (holdmysocks) and VISE (letilav0). |
| `addon/src/engine/looks_body.cpp`, `metaped.cpp`, `protagonists.cpp`, `vehiclemods.cpp`, `weapons.cpp`, `world.cpp` | Adapted from Kerosene's `looks.cpp`, `bodyshape.cpp`, `metaped.cpp`, `game.cpp`, `vehmods.cpp`, `vehpresets.cpp`, its inventory transaction sequence and `teleport.cpp`. |
| `addon/src/auteur.cpp`, `addon/src/engine/spawn.cpp` | Two facts read in Kerosene's `game.cpp`: the layout of the game's nearby-entity lists, and that a ped created directly starts invisible. |
| `mcp/lang/engine.mjs` | The flag sets of the driving styles, as Kerosene's `autodrive.cpp` sets them. |
| `addon/src/engine/garage.h`, `addon/src/engine/vehiclemods.cpp`, `tools/sim/ext/w10.inc` | Vehicle customisation in the game: the routine addresses and layouts (mod component, slot reader, slot and part lists, fitted parts, kit, the game's add, the mod item catalog walk), the natives and their argument layouts, the mod shop's fit order with its 0.4 s check and add fallback, the paint catalog and nearest-color match, the bodyless-preset body list, and snapshot restore order, from Kerosene's `vehmods.cpp`, `vehcustom.cpp`, `vehshop.cpp`, `vehpresets.cpp`, `vehsaved.cpp` and `research/paint`, `research/vehicles` notes (which credit letilav0/VISE, menyoo-dx12, Marek-Codex, Gamen0ut and fraustiz). |
| `mcp/knowledge/garage_names.mjs` | Copies the slot, part, kit and preset names of Kerosene 0.14.5's `data/vehicle_parts.txt` and `data/vehicles.txt` from a local clone into `mcp/knowledge/data/garage-names.txt` (game data: kept local, not in git). |
| `mcp/lang/modules/garage.mjs` | Names slots, parts, kits and presets from that local file. |
| `mcp/knowledge/native_meta.mjs` | Reads the argument names in the native calls of a local clone's `src/` as one weighted source of parameter names for `native.info`; the result is written to a local file (`mcp/knowledge/data/native-meta-<build>.json`, not in git). |

`addon/src/engine/pools.cpp` and `scripts_anim_scene.cpp` state their addresses as read in the game image; a few
of them (the ped resolver, the ped pool, the local player, the GC pin and unpin routines) are the same addresses
Kerosene's source uses.

```
MIT License

Copyright (c) 2026 ACDevkit and the Kerosene contributors (https://github.com/ACDevkit/Kerosene, https://kerosene.gg)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## GTA VI NativeDB (CC BY 4.0)

Native names, ids and parameter lists come from the GTA VI NativeDB of
ScriptHook VI (`github.com/modpapi/scripthook-vi`, no longer online), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), as shipped by ViceHook
(`upstream/vicehook/data/natives-1794606036.json`, with ViceHook's own names in `native-names.json`; license in `upstream/vicehook/data/LICENSE-nativedb`). The database
is read from the submodule; the names and ids of the natives Auteur calls appear in its source
(`addon/src/engine/builds/b1794606036.h`, `mcp/natives.mjs`, `mcp/lang/`, `tools/sim/gen.mjs`).

## File layouts

`mcp/lang/mesh-pack.mjs` writes a shape into a model of the game in the layout that
[vicerpf](https://github.com/0x000NULL/vicerpf) documents (`docs/FORMAT.md`, MIT). The code is Auteur's own; no code of
vicerpf is included. Its program is run when you install it yourself.

## Data fetched or generated on your machine

None of this is in the repository. The tools fetch or build it locally, into folders git ignores:

| What | From | Terms |
|---|---|---|
| Game data (vehicles, items, peds, scenarios, blips, interiors, areas, places, objects, radio, weather) | [ragetools/vi-data](https://github.com/ragetools/vi-data) | No license stated: do not redistribute. |
| Names for natives NativeDB leaves unnamed | [ragetools/vi-natives](https://github.com/ragetools/vi-natives) | No license stated: do not redistribute. |
| Vehicle and ped models, classes, years, animation dictionaries | [DurtyFree/gta-vi-data-dumps](https://github.com/DurtyFree/gta-vi-data-dumps) | See that repository. |
| Articles | [gta.wiki](https://gta.wiki) and its contributors | CC BY-NC-SA 3.0. |
| Decompiled game scripts, clip and ped catalogs | Your own copy of the game, with OpenRage and vicerpf | The game's content is Rockstar Games' and Take-Two Interactive's: never redistribute. |

## The game

Auteur contains no game code, data or assets. Grand Theft Auto and GTA are trademarks of Take-Two Interactive
Software. This project is not affiliated with or endorsed by Rockstar Games or Take-Two Interactive.
