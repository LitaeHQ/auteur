# Where the data comes from

This repository holds no game files, no game data dumps and no wiki text. Everything below is fetched or generated
on your machine by `node mcp\knowledge\build.mjs` and the tools, into folders git ignores.

| What | From | Kept |
|---|---|---|
| Vehicle and ped models, classes, years, animation dictionaries | [DurtyFree/gta-vi-data-dumps](https://github.com/DurtyFree/gta-vi-data-dumps) | `mcp/knowledge/raw` |
| Vehicle handling and performance, the item catalog (weapons, clothing, prices), ped kits, scenarios, blips, interiors, areas, map places, objects, radio, weather | The game's files as dumped by [ragetools/vi-data](https://github.com/ragetools/vi-data) | `mcp/knowledge/raw/vi-data` |
| Names for every native, parameter names, descriptions | ViceHook's NativeDB (ScriptHook VI, CC BY 4.0), then [ragetools/vi-natives](https://github.com/ragetools/vi-natives) for the ones it leaves unnamed | `mcp/knowledge/raw/vi-natives` |
| Articles | [gta.wiki](https://gta.wiki) (CC BY-NC-SA 3.0) | `mcp/knowledge/raw/wiki`, `data/wiki.sqlite` |
| Interiors (rooms, portals, doors), where each interior stands, the archetype of every model (box, extensions, lights), the shaders of 42,000 models | Your own copy of the game, read with vicerpf by `node mcp\knowledge\build.mjs --assets` (`tools/data/extract-assets.mjs`) | `mcp/knowledge/raw/game` |
| The game's scripts, decompiled; the outfits of every ped kit (`node tools/data/ped-kits.mjs`) | Your own copy of the game, with OpenRage and vicerpf (downloaded to `tools/ext/`) | `mcp/knowledge/data/scripts-<build>/`, `peds-catalogue-<build>.tsv` |
| Every animation clip dictionary with its clips (`anim.clips`) | Your own copy of the game, read with vicerpf by `node tools/data/index-clips.mjs` | `mcp/knowledge/data/clips-<build>.json` |
| Every sound effect, with its length, loudness, pitch and beat (`sound.find`) | Your own copy of the game, read with vicerpf by `node tools/data/index-sounds.mjs` ([sounds.md](sounds.md)) | `mcp/knowledge/data/sounds-<build>.json` |
| Venues (`world.venue`): their activities with hours, their people and crowds | Your own copy of the game, read with vicerpf by `node tools\data\extract-venues.mjs` | `mcp/knowledge/data/venues.json` |
| Parameter names, units, common values, call sites and struct layouts of natives | The decompiled scripts above, the natives databases and, when there is a local clone, the argument names in [Kerosene](https://github.com/ACDevkit/Kerosene)'s source; `node tools\data\mine-natives.mjs` | `mcp/knowledge/data/native-meta-<build>.json` |
| Names of vehicle mod slots, parts, kits and presets | A local clone of Kerosene (MIT) in `build/kerosene`, copied by `node mcp\knowledge\garage_names.mjs` (also on the garage's first use) | `mcp/knowledge/data/garage-names.txt` |
| A model's size and seat slots | The running game, one explicitly requested model at a time | `mcp/data/observed-<build>.json` |

The two ragetools repositories state no license. Their files, like everything derived from the game, stay on your
machine: don't redistribute them. Without the script and clip folders, `scripts.*` and `anim.clips` answer that
nothing is indexed.

## What the records are

`mcp/knowledge/facts.mjs` builds one list of records (`mcp/knowledge/data/facts.json`): `vehicle`, `ped`, `weapon`,
`clothing`, `animation` (scenarios), `blip`, and through `mcp/knowledge/sources.mjs` `weapontype`, `interior`,
`area`, `place`, `object`, `radio` and `weather`, through `mcp/knowledge/assets.mjs` `building` and the asset
fields below, and through `mcp/knowledge/instances.mjs` `feature` (runways, cranes, piers, ...) and the `placement`
kind, which is not held in memory: it is read from `data/instances.bin` when a query asks for it. `mcp/knowledge/fields.mjs` describes every field once: its unit,
its source, and the everyday words that mean "order by this". `mcp/knowledge/index.mjs` is the runtime: search,
filter, schema and the goal reading behind `help`.

Clothing and weapons are the game's own catalog items, under the item ids the engine's calls take.

**People without a name.** The game's kit list gives 2,715 ped models; for 218 of them it gives only the 64-bit key of the
name (the low half of MurmurHash3 x64_128 of the lowercase name). `ped_recovered.mjs` holds the names found for 65 of those:
candidates built from the parts of the known names were hashed, and one counts only when both that key and the 32-bit
joaat of the same model in the ped dump agree (96 bits: a chance match is about one in 10^14 for all tries together).
The other 153 are records under their key (`0x...`, which `spawn.ped` takes) with `unnamed: true` and what the files say:
sex, age group, size, `personality`, `wears`, `castIn` (scenes and missions), `usedByScripts` and `dressesLike` (the named
model whose kit shares most pieces, with the share). The files name a voice for two models only, so there is no voice field.

**Clothing by class.** `clothing_classes.mjs` gives each of the 6,151 pieces a `class` (hat, trousers, watch, tattoo...), a
`type` (cowboy hat), `colourName` and `for` (men or women). The class comes from the item's category in the game's
catalog: 36 of its 43 category names were recovered from their hashes, the rest are named by what is filed under them.
`classFrom` says which, `classSure` how sure: certain (the category holds one class), high (it holds several and the
piece's name decides) or low (name and category disagree).

The outfits come from `data/peds-catalogue-<build>.tsv`: one row per outfit of every kit file in `packs.rpf`
(kit, character, tags, parts as slot/item/pack/drawable, source), as `openrage-cli rpf9 catalogue peds` prints them,
with kits and drawables always by key. `node tools/data/ped-kits.mjs` makes the file; with `--check` it reads the game again
and compares. On 1.0.2.1 all 33,644 rows of 2,715 kits came out the same (OpenRage 0.2.0).

What each ready-made Look of a model consists of is `data/looks-<build>.json`, made from that file and `kitped_definitions.zmt`
by `node tools/data/look-parts.mjs` ([how](look-parts.md)).

Rebuild after new game files, in this order: `node tools/data/ped-kits.mjs`, `node tools/data/extract-assets.mjs catalogue`, `node tools/data/look-parts.mjs`, `node mcp/knowledge/ped_traits.mjs`
(with `--scenes` to read the scene and mission files again, which takes the extractor), `node mcp/knowledge/build.mjs --facts`.

## Animation clips

`node tools/data/index-clips.mjs` reads every `.zcd` file in every archive under the game folder: `anim.rpf`, but also the
story pack, the other packs and `levels.rpf`. On 1.0.2.1 that is 479,287 clips in 62,384 dictionaries, the same number
`openrage-cli rpf9 catalogue clips` finds. It unpacks about 11 GB, one archive at a time, and removes it again, which takes
5 to 10 minutes. A `mega_` file packs the clips of many dictionaries as `<dictionary>/<clip>`. The game knows those under
their own names, so the catalogue lists them so: with 2,249 that stand in no file of their own it has 64,633 dictionaries.
The cutscenes' `.zad` files hold frames that clips point to, and no clips of their own.

`anim.clips(words)` and `find(words, { kind: "clip" })` search it with the game closed. Of each clip they say:

| Field | Where it comes from |
|---|---|
| `duration` | The clip's own record, in seconds. |
| `kind`, `moves` | The skeleton its animation is for: a person, a face, an animal, a camera, or an object with its model (`ib_cellphone`). A cutscene clip has its animation in another file, so only its name can tell, and often there is no `kind`. |
| `loops` | Its name (`base`, `idle`, `loop`), because the files hold no such mark. Of 28 such clips whose poses were compared, 27 end as they began. A clip without `loops` can still be one that does. |
| `layer` | `upper body`, `arms` or `head` when the animation has no legs, `additive` or `upper body` when a name says so. Most clips for the upper body move every bone, and then nothing tells. |
| `with` | Clips of the same dictionary and length whose names differ only in who they are for (`..._ped_00`, `..._ped_01`). |

A list of names from elsewhere has 7,812 dictionaries that no file of this build holds, most of them vehicle, locomotion and combat sets.
Asked for one, `anim.clips` says "named, but not in this build" and gives the call that asks the running game:
`anim.dictionary(name, "status")`, whose `value.exists` is the game's own answer.

`node tools/check/check-clips.mjs` asks a running game whether it has every dictionary listed and none of the absent ones, and
plays a random sample to compare the lengths.

## What the running game teaches

Per game build, in `mcp/data/` (never in git):

- `observed-<build>.json`: measurements asked of the game.
- `learned-<build>.json`: what ran and what faulted, natives the game stopped inside, and operations that were under
  way when a game process ended (see [language.md](language.md)).
- `verified-<build>.json`: which entries of the language passing checks exercised (`tools/check/verify.mjs`).
- `extensions.json`: the calls kept with `ext.define`; `state/<game process>/`: values kept with `state.set`, a file for each.

The source dump uses a different build identifier from ViceHook. Status and explained queries warn about this.
File figures can differ from the live game. Observations, learning and verification files bearing another build
are ignored.

## Arrival points, materials and structure (from the game's asset files)

`node mcp\knowledge\build.mjs --assets` runs `tools/data/extract-assets.mjs` (vicerpf, read-only on the game folder) and
then the facts build. Its stages are each cached per file under `raw/game/cache/`, so a stopped run resumes
and a second run only reads what is missing (about 1 minute when nothing is):

| Stage | Reads | Writes | First run |
|---|---|---|---|
| `types` | every `.ztyp` (6,308): 291,164 archetypes, 1,706 interiors with rooms, portals and what each portal holds | `types.json`, `names.json` | 35 min |
| `placements` | every `*_milo_*.zmap` (2,507): where each interior is placed, and its rotation | `placements.json` | 9 min |
| `rooms` | the 1,139 `.ztyp` files that hold interiors again, keeping each interior's 401,155 entities and the room each is in | `interior-entities.json` | 20 min |
| `roomnames` | nothing from the game: joaat of candidate strings against the room hashes | `room-names.json` | 1.5 min |
| `catalogue` | the names of every ped model and its outfits | `catalogue.json` | seconds |
| `materials` | the model entries of 359 archives: the texture slots of each shader, part and bone names | `materials.json` | 3 min |
| `instances` | every map archive (74 that place named models, a whole archive converted at a time): 4.6 million placements | `cache/instances/` | 15 min |
| `bones` | the glTF of every vehicle and every fragment prop at least 2 m across: its skeleton | `bones.json` | 40 min |
| `uses` | the scenario points of the models people sit on or use | `uses.json` | 3 min |
| `shapes` | the drawable of every prop, seen from its four sides, as a few numbers each ([fronts](fronts.md)) | `shapes.json` | 12 min |

Ped names are read from their parts (`mcp/knowledge/ped_names.mjs`): sex, group, clothes and trade stand in the name of the
model, so "nurse" or "lifeguard" finds the models. 2,562 of the 2,715 peds have a name; 153 are known by their key only.

GTA VI's map files name most members by hash; `mcp/knowledge/pso.mjs` lists the ones used and how each was
identified. `mcp/knowledge/shaders.mjs` reads a model's shader parameter blocks (vicerpf writes no shader data).

**Places and interiors.** Every place and interior says what its `pos` is (`posKind`): for a map location, its
label (the game files every interior of that location at the same point, which is why a place's z used to land on a
roof). Where the files allow it they also carry:

- `entrance` [x, y, z]: 1 m outside a portal that leads from the interior to the outside, at the portal's bottom
  (feet height). `entranceKind`: `door` (a door model hangs in the portal), `opening` (a door-sized portal,
  1.8 to 6 m high, with no door model), or `estimate` (no such portal: the side of the interior's box nearest the
  label, at its lowest point). `entranceSource` names the door model and the interior.
- `streetSide`: 4 m further out from the entrance. `inside`: 1 m in from it, or from an elevator door when an
  interior is reached only by elevator (elevator doors open on a shaft, so they are never an `entrance`).
- `floors` [{ z, name }]: the distinct bottoms of the interior's rooms, at least 2.4 m apart, in world z.
- `arrival` and `arrivalKind`: the point `me.goto` should end at and what it is (entrance, inside, or the map
  label when nothing better is known: then the ground under it may be a roof).
- interiors also: `origin` and `headingDeg` (where the game places it), `doorsOutside`, `openingsOutside`,
  `elevatorsOutside`, `lightSources`.

A place takes the entrance of its interiors (same name within 250 m, or filed at its label within 150 m), street
level first. Coverage on
1.0.2.1: of 1,357 interiors, 1,355 are placed; 75 have a door entrance, 1,263 an opening, 12 an estimate, 5 only an
elevator. Of 717 places, 579 have an entrance from data, 3 an estimate, 135 the map label only.

The files do not say whether one can stand there. `tools/data/survey-arrivals.mjs` finds that out in the game, for one build at a
time: `plan`, then `run` as often as needed (each run goes on where the others stopped), `repair` for the ones that
failed, `ways` for those without a road or doorway (their own door, more roads, longer routes in legs, lifts, boats),
`export`, and the facts build. A record then carries `arrivalProven` (with the build and the way out that was
found) or `arrivalException` (why nobody can stand there), and where a better point was found `arrival` is that one, with
`arrivalSource` saying what it is and `arrivalFiled` keeping the point from the files. A record without either was not surveyed.

**Models.** Object, vehicle and `building` records carry `materials` (`glass`, `emissive`, `layered`),
`glass` / `glassBy` / `glassShaders`, `emissive` / `emissiveShaders`, `tintSlot`, `lightSources`,
`modelKind` (fragment or drawable), `shaderCount` and, for fragments, `parts` (part and bone names). `glass`
means a shader with the reflection slot 0x2F4646CF (86% of the models named glass or window have one, 14% of the
others: towers, shop fronts, doors with panes), or a model named glass/window (`glassBy: 'name only'`).
`emissive` means a shader with an EmissiveTex slot. `tintSlot` is in nearly every shader and says only that a
palette could be bound. `building` records are the map's pieces at least 6 m tall (buildings, towers, bridges,
structures; 15,858) with their box (`heightM`, `widthM`, `lengthM`), `area` (the map folder) and materials.
Coverage: 24,063 of 24,450 objects, 327 vehicles, 15,858 buildings, 42,329 of 42,934 wanted models.

**Where things stand.** `instances` reads every entity the map files place: archetype, position, rotation
(quaternion) and scale, and for batched props a 3x4 matrix per instance. Of 4.6 million placements, those of a model
with a record (a building or a prop), and the single placements of every other named model, are kept, together with
the 401,000 entities inside placed interiors (placed where the interior is, with the room each is listed in):
1,972,337 placements in `data/instances.bin` (28 bytes each, 55 MB,
sorted into 250 m cells, `data/instances.json` holds the models, the interiors and their rooms, and the cell
offsets). The rest are distance stand-ins (LOD) and batched scatter (grass, rocks) of models without a record. The file
is read on first use (about 0.4 s); a model's placements take about 0.1 s, a 60 m radius 15 ms.

- `facts.query("placement", { model: "le_screen_b_scanner_body_16x9_01a", near: me, limit: 5 })`: where a model
  stands, nearest first, with `topZ` (the top of its box there), `headingDeg`, `scale`, and `interior`/`room`
  for a prop inside an interior. `query: "security scanner"` takes the buildings and props a search names;
  `near` with `within` alone gives everything placed around a point (within defaults to 500 m).
- `building` records gain `pos` (the model's origin as placed; the highest when it is placed more than once),
  `baseZ` (the foot of its box), `topZ` and `roof` (the top of its box: may be a parapet or spire, not a walkable
  roof), `headingDeg` and
  `placedCount`; `heightM` includes the placement's scale. So "the tallest building" is
  `facts.query("building", { sort: "-heightM", limit: 1 })` and "near a point" is `near`/`within`.
  Terrain, cliffs, cables, railings and pieces wider than 600 m or thinner than 2 m are not buildings.
- object records gain `placedCount` and `placedInside`; their `use` is the placement query.
- `feature` records are things the pieces make up, recognised by the names of the models placed there and grouped by
  distance: crane, pier, bridge, parking, helipad, hangar, marina, lighthouse, water tower, stadium, fuel station.
  Runways are found as straight lines of runway lights (a Hough search: 25 lights or more over 700 m in an 8 m band);
  two parallel lines 25 to 100 m apart are one runway's edges, with `ends` and `lengthM`. A line with no partner is
  a `line of runway lights` (a runway seen from one edge, or a lit taxiway). Each has `pos`, `lengthM`,
  `widthM`, `headingDeg`, `topZ`, `pieces` (model names) and the nearest place.
  On 1.0.2.1: 2 runways at VCIA (1.46 km east-west, 1.58 km north-east), 2 lines of runway lights, 72 cranes, 329
  piers, 402 bridges, 58 car parks, 13 helipads, 70 hangars, 66 marinas, 9 lighthouses, 30 water towers, 7 stadiums,
  57 fuel stations. Only the airport has runway lights placed in the map files read.

**Runways to fly from.** The lights give a line, not where the paving begins or which end is clear. So the four runways
`ped.fly` uses (`mcp/knowledge/runways.mjs`: two at VCIA, Edwards, Wild Hog) were measured in the running game, from
straight above and on the ground: both ends in the middle of the paving, the heading planes go, the length. They are also
`place` records of category `runway` (`facts.places("runway")`). All 11 plane types take off within 248 to 451 m.

**What fits what.** `mcp/knowledge/trailers.mjs` lists the trailers and the vehicles with a coupling for them,
`vehicle_versions.mjs` the working versions of ordinary models (police car, taxi, tow truck) with the parts that make them
so, `effects.mjs` the particle effects with the plain words for them, `ped_names.mjs` the names of ped models.

Unproven: the heading's sign (GTA V stored map rotations inverted); that every batch matrix row is laid out as read
(positions agree with the map pieces around them). Props of the terrain archives (`*_instance_placement.rpf`,
vegetation scatter) are not read.

**Rooms.** Interiors keep `rooms` (names) and gain `roomPoints` [{ name, centre, sizeM }]: the centre of each room's
box on its floor, in the world. The files keep a room's name only as its joaat; `roomnames` hashes candidates (the
strings and identifiers of the decompiled scripts, the words of every model name, a list of room words, and pairs and
triples of the words already found, with numbers) and keeps the ones a room has. On 1.0.2.1, 727 of 2,052 distinct room hashes resolve, naming 2,979 of
4,266 rooms (70%; the outside "limbo" room is not counted). `roomPoints` holds 3,958 of them, 2,976 with a name: a room with an empty box in the files, or of an interior without a record, has no point. Boxes of rooms overlap: a corridor that bends round a hall has a box that holds part of the hall. A room no candidate
matched is "unnamed 0x...".

**Bones.** Vehicles and fragment props at least 2 m across carry `bones`: [[name, parent index, x, y, z]] in the
model's own space (x right, y forward, z up), from the model's glTF skeleton, and `boneCount`. On 1.0.2.1: 327 vehicles and 5,106 props (vehicles' bones add 1.9 MB to
facts.json). Fragment props under 2 m (about 9,000 cans, boxes and bottles) are not read. The crawler
crane (`crane`, CR5013) has no hook bone: its rope hangs from `winch_upper_mesh` / `mount_a_mast` at the boom's
tip; the hook is not part of the model.

Not available from the files with these tools: shader names (only their slots and parameters, by hash), which
texture is bound to a slot (vicerpf `refs` gives it at about 4 s a model, too slow for 42,000), texture names
(the name list has almost none), whether a building piece spawns as an object, damage and other figures for the
shop's weapons (the `weapontype` records have them, but nothing in the files read links a shop item to a weapon
type), door and nav data beyond portals.

## Natives

`node tools\data\mine-natives.mjs` reads every decompiled script once and writes, per native, the parameter names and
units it can establish, the values the game's scripts pass most, a few real call sites, and the byte layout of structs
passed by pointer (`mcp/knowledge/native_meta.mjs` says how each is weighed and where each came from). `native.info`,
`native.find` and the warnings of `native.call` read that file; it is optional, and without it they say only what the
databases and the audited signatures hold. `--check` asserts facts known from the game and that a second run writes
the same file.

`native.find` splits names into words (`mcp/word_search.mjs`) and also knows everyday ones (`mcp/native_words.mjs`): an exact name
comes first, then natives that fit every word, then those that fit a part, with the words they lack in `missing`.
`tools/tests/plain-words.mjs` holds the plain queries both searches must answer; the everyday words for clothes are in
`mcp/knowledge/clothing_classes.mjs`.

`data/vocab-cache.json` keeps the words help() reads goals with, rebuilt when facts.json or the field table change.
