# The tools and the language

## What the agent gets

| Tool | |
|---|---|
| `help` | An entry's name (`"prefab.build"`, `"until"`) prints that entry in full: options, units, what the answer holds, an example. A goal in the user's words answers with where the player is, the records and figures that fit, one script for all its steps where it can write it, the calls, the game's own scripts about it and known limits. An area (`"vehicles"`, `"people"`, `"world"`, `"screen"`, `"game"`...) or a namespace (`"law"`) lists its calls with a line each; `"production"` the offline planning tools; `"all"` the whole reference. With nothing: every call by name. `[no game needed]` marks what answers with the game closed. |
| `run` | Run a GTA-language script: look up, act, wait for the outcome, check, in one call. `file` takes a script of any length from a file ([how](#scripts-and-data-from-files)). `background` keeps one running, `stay` also without the agent ([how](resident.md)). |
| `find` | One search over everything by words (`vehicle`, `weapon`, `ped`, `place`, `interior`, `clothing`, `animation`, `object`, `native`, `api`, `example`, `script`, `clip`, `wiki`...). |
| `status` | Whether the game answers, the player, what is nearby, jobs, routines, the knowledge base. When the game is gone or not answering: see [When the game goes away](#when-the-game-goes-away). |
| `capabilities` | What the running addon provides on this game build (`available`, `level`, build compatibility, reasons). |
| `inspect` | An entity, the player, a group, the ledger, MetaPed components, appearance policies, activities, active operations. |
| `probe` | Plan and run bounded, guarded, audited capability experiments. |
| `record` | Start, inspect or stop an operation and ViceHook trace capture. |
| `screenshot`, `wiki`, `routines` | A picture of the game, the local wiki mirror, what goes on by itself. |

## How the language is put together

A script is the body of an async JavaScript function whose globals are the game. The core is `mcp/lang/api.mjs`
(the reference) and `mcp/lang/engine.mjs` (the implementation). Each file in `mcp/lang/modules/` adds to it: reference
entries, calls (new globals, or members added to or replacing those of `world`, `cam`, `spawn`, `Entity`, `Vehicle`
and the rest) and checks. `mcp/lang/modules.mjs` describes the contract. A module that does not load is left out.

Two views are generated from the reference and need no game:

```powershell
node -e "import('./mcp/lang/card.mjs').then(m => console.log(m.card()))"    # every call that acts on the game, by name
node -e "import('./mcp/instructions.mjs').then(m => console.log(m.instructions()))"    # what an agent is told on connecting
```

What an agent is told on connecting is written in order of need, because clients cut it at different lengths: how to
work, how to find anything and every area with its main calls stand in the first 2,000 characters; within 4,000 come the
rules that cost sessions when they are not known and the calls used most (`shortCard()`); `help` gives the rest. `mcp/lang/areas.mjs` divides the language into the areas of the card and tells the calls
that act on the game from the planning tools; `mcp/knowledge/api_search.mjs` ranks calls for a goal in a player's words
(`help`, and `find` with kind `api`). It compares ideas, not words: `mcp/knowledge/everyday.mjs` reads a request, and every
phrase, tag and first sentence of the reference, as the same few ideas (what is done, to what kind of thing), after typing
errors, idioms and six other languages (`languages.mjs`) are put into plain English. A request of several steps is taken apart
and answered with the call of each step in the order they are needed. What the game cannot do is said first, with what comes
near (`cannot.mjs`: only limits that are shown). A planning tool that only shares a word with a goal stands behind the calls
that act on the game, or on a line of its own; it comes first when the goal asks for planning or review, or names it.

The answer of `help` is made so that one is enough. First what the game cannot do; then what has no call of its own but is known
to be done, or not, by a native (`ways.mjs`, said to be untried); for "every time X, do Y" the whole pattern with its condition
(`triggers.mjs`); the names the game has for things in the request; then the leading calls in full with an example, the others in
one line each, and the calls often needed beside them. When it only guesses it says so and names every call, area by area:
whoever asks picks better from that than from a guess. A text that is cut ends in "..." and goes on in `help("name")`; one without is complete. Several names in one lookup are each answered in full (`help("Ped.follow, sound.play")`, with the
closest calls for one that does not exist), and `find("wedding cake; van")` looks for several things. Names and words to search for go
in one lookup too: `help("Ped.follow, sound.play; wedding cake")`.

A request that asks for something to be done is answered with one script (`mcp/lang/recipe/`): who and what it names is made or looked up
once and used on, a step that takes time is waited for, a question is answered by the call that reads it, and `check()` stands at the
end for every step. `writers.mjs` says for each call how its arguments are read from the words, `cast.mjs` who "he" and "the car" are,
`film.mjs` and `whole.mjs` when `film.take`, `mission.play` or `anim.compose` takes the request whole. A step it is not sure of stays
open in its place (`// HERE: ...`) with the calls it could be. A new call gets its place in such scripts with a writer; one without is
written from its own example, when its words fit well. `node tools/check/check-recipes.mjs` plays the scripts for the lists of requests
in the simulator (`--every 4` for a quick look, `--again` for those that failed last).
`node tools/check/check-script-harm.mjs` reads every script help can write, for the lists, for sentences that only speak of it and from every example,
and fails when one moves the story, saves or restores, clears or deletes what it did not make, gives stars, kills or takes money unasked.

A new call is found by its own tags and the first sentence of its text: `tools/tests/player-asks.test.mjs` fails when one is
not. Give it tags that say what it does ("lock the door"), and in `mcp/knowledge/asks.mjs` a few ways players ask for it.
`node tools/check/check-player-asks.mjs --why "a request"` shows how a request is read and what it is like.

Measured without a game: `check-player-asks.mjs` (300 requests the way players type them, half of them held back: there the
call is in the first three for 95 % and in the first five for 96 %; for 518 requests written afterwards, at the first try, for
85 % and 88 %, where the ranking before it reached 55 % and 61 %), `check-discovery.mjs` (seven older sets) and
`check-plain-goals.mjs` (72 goals over every area).

Those compare word lists. `check-lookups.mjs` asks fresh agents instead: they have the server's instructions, `help` and `find`,
no game and no files, and name the calls for requests they have never seen (`lookup-requests.mjs`, a new list for each round). It
counts how often they are right, how many lookups they made, and after how many the calls had been shown to them.
Three lists they saw for the first time (327 requests, 36 agents, labelled before the run): right for 93 %; 52 % within two lookups in all,
where the help before this reached 15 % on a list of its own; for 90 % the calls were known after two, and the rest was making sure (2.7 lookups each
instead of 5.4). What is left is mostly things the game does not have (a corduroy suit), refused with what comes near.
An eighth list (118 requests, 12 agents, December 29, labelled before the run): right for 94 %, within two lookups in all 65 %, the calls known after one
lookup for 85 % and after two for 92 %; 1 of 90 possible requests refused, 7 of 8 impossible ones refused.
A ninth list, after what the eighth showed had been repaired (99 requests, a third of them wishes of several steps, labelled before the run): right for 87 %,
within two lookups in all 49 %, the calls known after one lookup for 78 % and after two for 86 %; 1 of 66 possible requests refused, 7 of 8 impossible
ones refused. Several steps were right for 24 of 33, everything else for 62 of 66: a step that is left out is what goes wrong most.
A tenth list (172 requests, 91 of several steps, labelled before the run): right for 90 %, within two lookups in all 73 %, several
steps right for 84 %, 1 of 141 possible requests refused. An eleventh, after what the tenth showed had been repaired (182 requests, 104
of several steps, labelled before the run, and not used for repairs): right for 91 % (166), within two lookups in all 79 % (144), the
calls known after one lookup for 86 % and after two for 91 %; several steps right for 88 % (91), 4 of 127 possible requests refused, 3 of 3
impossible ones refused. Its labels allow more calls that do the same thing than those of the tenth do, so the two are not quite one scale.
A twelfth list (184 requests, 151 of several steps, written and labelled by fresh agents, not seen by whoever repaired help): right for 94 %
(173), within two lookups in all 72 % (133), the calls known after one lookup for 78 % and after two for 93 %; several steps right for 93 %
(140 of 151). Its labels take "it cannot be done" as right beside calls in half of the requests, those of the eleventh in under a third: 25
answers were right that way, 16 in the eleventh. Of the answers that name calls 93 % were right, as in the eleventh (92 %), so on one scale
the two lists are about level.
Playing as a stranger counted as impossible in the eighth and ninth list; since `me.become` it is not, and the lists say so from now on.

`help` and `find` are globals of a script too, with the answers of the tools:

```js
return await help("make it rain")
```

A name that does not exist is answered with the few calls closest to it and how to search.

Rules that hold in every call: angles are degrees and distances metres; positions are `[x, y, z]` in the world;
headings count counter-clockwise from north. The game's raw natives are not so uniform: `native.info(name)` gives
each parameter's unit.

Nothing goes wrong in silence. What every option of every call takes is read from its signature in the reference, and a script
that gives a wrong value, or an option the call does not have, is refused before the game is asked anything
(`mcp/lang/accepts.mjs`). And what a script did besides what it was asked stands in its answer under "Also done, without being
asked for": the player put into a new car, the car from before removed, somebody moved to another seat. A call says so with
`ctx.also(call, text)`; what no call says of itself is found by looking at the player and at the things made before and after
(`mcp/lang/besides.mjs`).

## Scripts and data from files

A long script, or thousands of numbers, is handed over as a file instead of being typed into the request:

```js
run({ file: "C:/work/film.js" })                      // the tool: the whole path of a script, in place of code

const walk = await file.read("walk.json");            // in the script: a file beside film.js
const marks = await file.read("marks.csv");           // [{ name: "bench", x: -812.4, y: 1190, z: 5.2 }, ...]
const pose = await file.read("pose.f32", { columns: 3 });   // [[x, y, z], ...]
```

| File | What `file.read` gives |
|---|---|
| `.json`, `.jsonl` | What it holds; for `.jsonl` a list with one value for each line. |
| `.csv`, `.tsv` | Rows: `{ column: value }` when the first line names the columns, lists when it does not (`header: true` or `false` says it). Comma, semicolon and tab are told apart; with semicolons `1,5` is a number. Numbers come as numbers; `007`, numbers over 9,007,199,254,740,991 and cells in quotes stay text; an empty cell is `null`. |
| `.npy` | What `numpy.save` wrote, as nested lists. |
| `.f32`, `.f64` | Numbers in binary, lowest byte first. `as` takes `f32 f64 i8 u8 i16 u16 i32 u32` for any name, `columns` makes rows. |
| anything else | Its text. `as: "lines"` gives a list of lines. |

- **Which path.** A name counts from the folder of the script. A script that came as text (`code`) has no folder and gives whole paths.
- **Which files.** Any file of this computer that the user can read, like the calls that take a picture, a sound or a model. Files are only
  read. Nothing is read from a network path. This is no protection against a harmful script: run only scripts you trust.
- **How large.** 64 MB for a file. The script itself is under the same limit. One request to the game holds 8 MB, whatever it is made of; a larger one is refused before
  it is sent.
- **Mistakes** name the line: `[line 6156 of film.js: ...]` for the script, `walk.json line 12, column 8: a comma is missing before this` for data.
- `background` and `stay` work with `file`. What stays in the game keeps the text of the script, and reads its data files anew each time it
  starts, so those have to stay where they are.

`tools/gta-run.mjs` and `tools/sim-run.mjs` run a `.js` file in the same way.

## The language by area

Each area below names the calls that matter most and one short example taken from the reference. `help` with an
entry's name gives the rest.

Areas: [the player](#the-player) ·
[names and state](#names-and-state-between-scripts-identity) ·
[creating and composing](#creating-and-composing-prefab) ·
[seeing the world](#seeing-the-world-world3d) ·
[where things are and what is in shot](#where-things-are-and-whether-they-are-in-shot-spatial) ·
[fitting one thing to another](#fitting-one-thing-to-another-placement) ·
[vehicles](#vehicles-garage) ·
[weapons and ped tasks](#weapons-and-ped-tasks-inventory) ·
[camera, time and capture](#camera-time-and-capture-timeline-capture) ·
[animation and directing actors](#animation-and-directing-actors-animation) ·
[animation layers and rigs](#animation-layers-and-rigs-layers) ·
[the game's own anim scenes](#the-games-own-anim-scenes-scenes) ·
[speech and sound](#speech-and-sound-speech-voice) ·
[people on their feet](#people-on-their-feet-moving) ·
[what people do, feel and suffer](#what-people-do-feel-and-suffer-people_acts-condition-faces-routine) ·
[clothes by kind](#clothes-by-kind-wardrobe) ·
[doors of buildings and ways in](#doors-of-buildings-and-ways-in-doors-openings) ·
[ropes, towing and lifting](#ropes-towing-and-lifting-ropes) ·
[flying](#flying-flying) ·
[effects in the air](#effects-in-the-air-effects) ·
[police, crowds and trouble](#police-crowds-and-trouble-law-cues) ·
[how things drive and shoot](#how-things-drive-and-shoot-dynamics) ·
[shooting, sides and the player's controls](#shooting-sides-and-the-players-controls-gunplay-sides-controls) ·
[when something happens](#when-something-happens-gamewhen) ·
[messages, story and saves](#messages-story-and-saves-hud-story) ·
[natives, scripts and memory](#the-games-natives-scripts-and-memory-speech-core) ·
[materials](#materials-materials) ·
[checking and fixing the result](#checking-the-result-and-fixing-what-is-wrong-correct) ·
[adding to the language](#adding-to-the-language-extend) ·
[what is known and a script's own flow](#what-is-known-and-a-scripts-own-flow).
Then [what makes it general](#what-makes-it-general) and [when the game goes away](#when-the-game-goes-away).

### The player

`me` is the player as a `Ped`. `me.teleport([x, y, z?])` and `me.goto(place)` land on a chosen layer (street, roof,
a floor inside) and say which; `me.where()` names the area; `me.enter(vehicle, seat)`, `me.switchTo("lucia")`.

```js
const r = await me.goto("VCIA Central Terminal"); return [r.surface, r.surfaceZ, r.layers]
```

### Names and state between scripts (`identity`)

A script's variables end with it. `entity.name("getaway")` and `entity.tag("cast")` mark what a later script will
want; `entity("getaway")` and `world.find({ kind, tag, near })` get it back; `state.get` / `state.set` keep plain
values, which every client of the game on the same data folder shares. Names and values survive a reload of the
plugins for as long as the game process runs. To put a whole scene back as it was, also after a restart of the game,
use `scene.keep(name)` and `scene.back(name)`: [Try it again from the same scene](scene-state.md).

```js
const car = await spawn.vehicle("emerus", { inside: false }); await car.name("getaway");
// a later script: const car = await entity("getaway"); return await car.pos()
```

### Creating and composing (`prefab`)

`spawn.vehicle`, `spawn.ped`, `spawn.peds(model, count, { formation })` (a `Group`), `spawn.model` (any prop).
Where a thing goes is `at: [x, y, z]`, which way it faces is `heading` in degrees. An option a spawn call does
not have (`pos`, `position`, `rotation`) is refused before anything is made, and the error says which name it
has here; it used to be ignored, which put two actors on the same spot without a word.
`prefab.build({ root, parts })` builds a tree of parts (model, offset, rotation in degrees, scale, transparency, tint,
`against` a face of the parent, `ring`) and gives back one `Assembly` that moves, changes, clones and is deleted
together. A part can be placed by its box instead of its origin: `centre: [x, y, z]` is where the middle comes and `sizeM`
how large it gets, which is what a map piece needs, whose origin can be anywhere. `prefab.pieces()` lists the buildings the
game can make where the player is, with their sizes; `prefab.car({ windows: "pink", inside: true })` makes a drivable car
out of shops, a tiled roof and a glass skylight, with a hood, a cabin and a boot (near [-2548, -3213]; elsewhere, or with a
`body` and `cabin` of your own, a long low building with a shorter one on top). A colour name for `windows` is taken a little
lighter, as tinted glass; `[r, g, b]` exactly. A vehicle root built with `inside: true` answers in
`report.driver` who the game says sits at the wheel. `entity.attachTo(parent, { offset, rot, bone })` speaks degrees; `entity.appearance()` sets scale, alpha,
visibility, collision, tint and light colour, each read back where the game can say. `world.clear()` and
`entity.delete()` (module `clear`) remove things and say what stayed.
`appearance({ scale })` takes an object from just above 0 to 20 times its size (measured at 2, 3 and 5; a crate and a chair at 10 and 20). The drawing, the collision, the distance it
is drawn at and the box the game leaves it out of the picture by grow together; other props of the model stay as they are,
and `scale: 1` puts it back. People and vehicles keep their size: a scale on them is refused. `entity.viewBox()` reads that box, for something that vanishes while part of it is in view.

```js
const car = await spawn.vehicle("emerus", { inside: false }); const sign = await spawn.model("mint_am_junction_box");
return await sign.attachTo(car, { bone: "chassis", offset: [0, -1.5, 1.2], rot: [0, 0, 90] })
```

### Seeing the world (`world3d`)

`world.scan()` reads everything around in one request; `world.pools()` the engine's own pools. Both say what limited
them (`limits`, `coverage`, `matched`). `world.surfaces([x, y])` lists every walkable layer over a point,
`world.raycast(from, to)` what is in the way, `world.interior(where)` whether an interior is loaded,
`world.ground(where)` the height to stand at, `world.listBlips()` the radar's blips.

`world.street(where)` says which road a place is on, from the game's road data: the street's id (the game gives a
hash, not a readable name), whether the point is on the carriageway, and the nearest road node with the road's
direction. With `{ lineM }` it also follows the street that far both ways through its own road nodes and returns
the line, bends included. `world.vehicles(radius, { street: true })` keeps the vehicles within 12 m of that line
(`{ street: { marginM } }` takes in the lots beside it) and throws where there is no street rather than guess. The
filter measures against the street's line, not against each car's nearest road node: near a junction that node
often belongs to the crossing street, and cars standing on the carriageway were dropped. Live: no street on a
track infield, a named street with its node and line in a town, and a car parked on the carriageway kept.

```js
const s = await world.surfaces([-2337.4, -763.5, 10.1], { load: true }); return s.layers.map(l => l.kind + " " + l.z)
```

### Where things are and whether they are in shot (`spatial`)

Readback for placing and framing, each answered in one request (`inShot` in two):

- `spatial.box(e)`: the model box (`GET_MODEL_DIMENSIONS`), its 8 world corners, centre, size in metres and the pivot's offset from the box centre.
- `spatial.axes(e)`: right / forward / up unit vectors and position, with `toWorld` and `toLocal`. This build has no `GET_ENTITY_MATRIX`; the axes come from `GET_ENTITY_ROTATION` (order 2).
- `spatial.points(e)`: named bones (vehicle doors, windows, wheels, seats, lights; ped head, hands, feet) in world and local coordinates. Bones the model lacks are listed under `missing`.
- `spatial.regions(e, { confirm })`: one box per material of the model (glass, paint, tyres), in the entity's frame and in the world, from the bounds its geometry was authored with, with `layout` saying whether they are consistent with the model box read independently. A box bounds the material; it is not its outline. With `confirm: true` the glass region is checked against the picture: the window tint (or the instance's glass colour) is changed for a moment and the pixels that change must lie in the projected region. Live: confirmed on a car and on a building piece from the side its pane faces, unconfirmed from the side that does not show it.
- `spatial.inShot(list)`: `IS_ENTITY_ON_SCREEN`, the corners projected to the screen (screen box and coverage), an occlusion probe from the rendered camera to the centre, and the distance. When the game projects too few points (a close-up, a box partly behind the lens) the box comes from the camera's own pose and field of view (`screenBoxFrom: "camera model"`, `coverageConfidence: "estimated"`); from inside the model box the box is the whole frame (`"camera inside"`, with a warning that the mesh itself is not measured). Live: a screen box in every view tried (level, steep, straight down, partly out of frame, inside).
- `spatial.inPicture(e)`: compares where the box projects with where the thing is in the captured picture. The camera must hold still: three frames show what moves by itself, the entity is hidden for one frame and shown again, and the pixels that changed are where it was drawn. `agrees` is true, false or null (too little changed to say). Live: agreement from outside, close up and inside, and disagreement with the box of something else.
- `spatial.relation(a, b)`: the gap or overlap per axis in b's frame, which side, which faces of b touch, and whether a lies inside b.

`spatial.relationOf`, `toWorld`, `toLocal`, `obbCorners` and `axesFromRotation` are also exported as plain functions for `placement.mjs`.

```js
const car = (await world.vehicles(30))[0]; return { box: await spatial.box(car), shot: await spatial.inShot([car, me]), rel: await spatial.relation(me, car) }
```

### Fitting one thing to another (`placement`)

Use `place.fit(child, parent, { face: "top", scale: "fit" })` to fit a model to a face of an unscaled parent.
Choose `"cover"` to fill the face or `"none"` for unit scale. `place.align` defaults to unit scale.
For a bone, use `place.snap(child, bone, { parent })`. `place.around(parts, parent, "shell")` assigns one
part per face and reports problems for each face.

Read `measured.gapM`, `overlapM`, `posErrorM` and `rotErrDeg` after placement. The default tolerances
are 5 cm and 2 degrees. These measurements describe model boxes. Inspect a screenshot to check the visible surfaces.

Keep the returned `undo` token, including `err.undo` on errors after movement. Call `place.undo(token)`
and inspect its per-entity results. It checks position, rotation and attachment. For objects whose previous
scale was unknown, it assumes unit scale.

`place.on(thing, "the table")` finds the surface by words (a table, the hood of a car, the ground), sets the thing down on
what a probe really hits and lets physics bring it to rest; `place.settle(thing)` lets go of it where it is.

### Vehicles (`garage`)

`vehicle.customs()` lists every slot, part, paint, tint and preset the game offers for that vehicle.
`vehicle.paint(colour)` picks the nearest catalogue paint and says how near (when nothing is close, the near-ties
are ordered by how much of the colour's strength they keep: "hot pink" gets the catalogue's vivid pink, not the
greyish mauve that is 0.6 nearer by CIEDE2000). `{ exact: true }` gives the
body of that one car the very RGB you ask, with the finish of the nearest paint, until anything paints it again.
Painting the body also takes off the second paint many cars come with, which shows through where they are worn (`value.under`). Further: `windowTint`, `fit`, `removePart`,
`wheels`, `applyPreset`; `snapshot()` and `restore()` put a vehicle back as it was.
`vehicle.dirt()` reads how dirty it is, 0 clean to 1 filthy; `vehicle.dirt(level)` sets that and reads it back.

```js
const car = await spawn.vehicle("lowline"); const p = await car.paint("hot pink"); log(p.value.layers[0].name, p.value.layers[0].match); return p.state
```

### Weapons and ped tasks (`inventory`)

`me.give(weapon)` and `ped.give(weapon)` grant through the game's own inventory and read back what arrived, the ammo
and what is in hand; `ped.ammo(weapon)` reads it. `ped.hold()`, `ped.calm()`, `ped.behavior()` and `ped.stop()`
answer which of their effects were read back and which this build cannot read. `ped.ammo()` without a weapon lists
every gun carried with what is in the magazine and in reserve.

```js
const g = await me.give("sticky bomb"); log(g.ammo.after, "of", g.ammo.max); return g
```

### Camera, time and capture (`timeline`, `capture`)

`cam.lookAt`, `cam.closeup`, `cam.set` hold one leased camera that never moves the player. `timeline.start()` plays
a timed sequence (camera keys, entity moves, cuts, cues) inside the game with no round trip per frame;
`controller.start()` computes channels each frame from expressions. `film.take(shot)` films a shot given as data live with its
sound, or [frame by frame](film.md) with `{ final: true }`, and with `{ from: take }` only what changed since that take;
`film.rehearse(shot)` plays it first and says what would go wrong. Underneath is `film.shoot()`: time stands still, every frame is
read back before its picture is taken. `shot()` attaches a picture
(`shot({ focus })` aims first: at one entity, a group, a point, or several entities at once, where two are seen
from square to the line between them and `subjects` says for each where it lands in the frame (`inFrame`, `screen`
as 0..1 across and down), read from the game before the picture is taken; a focus it cannot use is refused, and a
camera that could not be aimed, or a subject that falls outside the frame, is said in `warning`: the picture is
still returned, so read `warning` before trusting it);
`capture.sheet()` tiles a few seconds of motion into one; `capture.clip()` / `capture.start()` record MP4 with the
game's sound; `capture.sound()` only the sound. Both take the sound where the game hands it to Windows, so the game's volume in
the mixer does not matter (`soundFrom: "windows"` records what Windows plays instead), and say `silent` and why when
nothing was heard. A PC without a sound output (the headset is off) records too: the game then plays to an output of its own that
nobody hears, and `soundFrom` says so; `sound.output()` tells where the sound goes. A headset put on or taken off halfway does not end
the recording; what is missing stands in `sound.lost`, with from when to when. `capture.hear(clip,
{ from, to, band, like })` measures a recording: its level over time, its strongest tones, and whether a known WAV is in it
(a clip's sound track is decoded from the file). Clips, sheets and bursts need the capture helper (`capture\build.bat`,
built by `tools\sync.ps1`). `shot({ save, attach: false })` keeps the picture as a file only, to compare with `vision.diff`.

Pictures normally come from the game's window. On a computer whose display is off, locked or disconnected that window
gives only black. Every capture then takes the frames the game itself draws, straight from its memory and just as fast:
stills, sheets, bursts and clips up to 60 frames a second. The answer says which it was (`source: "window"` or `"game"`),
and `frames: "window"` or `"game"` in `shot` asks for one of the two.

`game.hud` text is in the pictures and clips of a covered or minimised game too. ViceHook hides its overlay there, so the
capture helper draws the same text in the same places into the picture, and says so: `overlay.drawnBy` is `"capture helper"`.
On the screen itself the text shows once the game is in view again. A `game.notify` message is ViceHook's own and is not in
the picture of a covered game.

**HDR pictures.** `shot({ hdr: true })` keeps the light of the game's own frame, above SDR white too: `hdr.kept.path` is a
PNG of 16 bits a colour (PQ over BT.2020, marked so with cICP), without ViceHook's overlay. The attached picture is the same
frame tone-mapped. `hdr.frames` says whether the frame was HDR, `peakNits` how bright its brightest pixel is, `aboveWhite` which
share of it is above `sdrWhiteNits` (203, by BT.2408: the frame itself does not say where white is). `capture.light(shot, { region })`
reads the file back in nits. These are the nits the game asks for, at most 1000 unless its settings say otherwise.

The game decides once, at its start, whether it draws HDR: `hdr = on` in its `settings.ini`, and a screen in HDR mode. On an
ordinary screen, start it with the environment variable `AUTEUR_HDR_FRAMES=on` as well: the addon then answers the game's question
about its screen, inside the game only. Windows shows such a game on the ordinary screen as well as that can. Nothing in Windows
changes. Without the variable the addon does nothing about HDR until `capture.hdr()` asks; on a screen in HDR mode the
frames are then read as HDR10 by their ten bits, and `notes` says that this was not seen for certain. `capture.hdr()` tells which of these holds. In a game that draws SDR nothing is
kept, and `hdr.kept.why` says so.

```js
const shot = await timeline.start({ duration: 3, tracks: [{ name: "cam", kind: "camera", follow: me, aim: me, spline: true, keys: [{ at: 0, pos: [0, -6, 2], fov: 50 }, { at: 3, pos: [3, -3, 1.5], fov: 45, ease: "smooth" }] }] });
try { await sleep(1500); return await shot.status(); } finally { await shot.stop(); }
```

`cam.trace({ seconds, watch, read })` writes down the camera in every frame of the game while a shot plays: position,
rotation and field of view of the picture as the game reads them back, whose camera it is, what the timeline asked for in that
frame, and for a watched person how tall they stand in the picture. `rows()` or `stop()` gives the rows. That is how to
tell whether a cut jumped, when a cue had its effect (`read` calls up to 16 natives in every frame), whether a move kept
somebody the same size, and whether the player's own camera came back. A trace goes on when the client that started it is gone;
`cam.traced(id)` reads it from another. A camera track with cut keys also reports each cut itself in `status()`
(`tracks[].cuts`: the frame before, the frame after, the jump, and how long after its time it came).

`avoid` on a camera track moves the path clear of what it meets and keeps 0.3 m of room (`margin` sets another), and
`cam.clearance(points)` measures the room round any path, or round the one a trace says the camera really took.

A timeline gives the camera back when it ends, when it is stopped, when its client is gone, and when the script that
started it dies on an error or runs out of time. A script that returns while its timeline plays leaves it playing.

### Animation and directing actors (`animation`)

For a quick request use `await anim.perform(me, "hiphop headbobbing")`. It searches local clip names,
tries up to three candidates and checks playback again after 350 ms. Inspect `attempts` and `selected`.
Use `anim.clips("sit at a bar")` to browse: it says of each clip how long it is, whether it loops, which prop goes with
it and which clips are its partners ([Animation clips](knowledge.md#animation-clips)). Use `anim.resolve(words)` for scenarios, and `anim.play(ped, dict, clip)`
for a specific pair. The latter also accepts hashes. Set `durationMs`, `blendIn` and `blendOut` (blends in
seconds) in the fourth argument. `anim.playing` and `anim.stop` take the same first three arguments.

For a cast, give actors roles and cues. A cue can also start a scenario or run any async function.

```js
const partner = await spawn.ped("cs_mandy");
try {
  await partner.hold();
  return await anim.sequence({
    actors: { lead: me, partner }, duration: 1.55,
    cues: ["lead", "partner"].map(actor => ({
      at: 0, actor, dict: "0xF72F8FF5", clip: "var04", checkAt: 0.55
    })),
    timeline: { tracks: [{ name: "cam", kind: "camera", follow: me, aim: me,
      keys: [{ at: 0, pos: [0, -6, 2] }, { at: 1.55, pos: [2, -6, 2] }] }] }
  });
} finally { await partner.delete(); }
```

Times are seconds from scene start. Dictionaries load before the clock starts. Cues at one time run
concurrently. Later batches wait for earlier ones and record `lateMs`. Use timeline tracks for per-frame
motion. A failed checkpoint, exception or `run` returning false, `{ok:false}` or a direct negative or
inconclusive [check result](blocking.md) skips later batches, not peers already running. A
callback can return plain telemetry. Use an explicit top-level `ok` for combined checks:
nested results aren't interpreted. A state other than `verified` can still leave the sequence
`partial` even if it didn't stop the next batch. Cleanup attempts
to stop the timeline, clips and scenarios and drop dictionary requests. Inspect `cleanup` for partial
results. Stopping a scenario clears ped tasks. Use idle actors and undo callback side effects yourself.
Cancellation or disconnection can prevent cleanup.

### Animation layers and rigs (`layers`)

`anim.compose({ who, steps })` makes a whole performance one animation: walk a curve, slow down, turn, sit, get up, wave
([performances](performances.md)).

`anim.pair(a, b, "handshake", { spacingM, picture })` is two people doing one thing together, in one call. It
finds the game's own two-person clip pair for the words (one dictionary holding `..._ped_00` and `..._ped_01`,
with no car or prop in it), stands `b` in front of `a`, waits until both stand still and face each other, starts both halves in the
same frame and measures the distance between their right hands in every frame of the clip (the addon reads them, so a busy
computer does not hide a clasp; `everyFrame` is false where it could not): `value.contact` has the
closest they came (`minM`), when (`atMs`) and for how long they stayed within reach (`heldMs`). That is measured at the
wrists; the palms are measured too, `palmsM` apart while the hands were together and `palmsOffM` in which direction (along the
line between the two, across, up). `state` is `"verified"` only when the hands stayed within 0.3 m for half a second (0.3 s
without a measurement ends a hold, `longestGapMs` is the longest there was) and, in a handshake, the palms were within
0.1 m; anything else is `"partial"`, with the centimetres in `reason`, and so are palms that could not be measured. The files do not say what spacing a clip pair was made
for, so each pair is tried at 1.25 m, closer by the measured gap after a near miss, and the next pair after a wide one; when
the palms then miss each other by more than 3 cm the clips are played once more with the spacing put right. Every attempt is in
`value.tried`. `picture: true` plays the clasp once more with the camera already on the side where the hands meet, and takes
the picture in the middle of it.
In the game: the greeting handshake of two men, at 1.29 m, palms 0.06 m apart, hands together for 1.3 s; the same clips at
2.6 m are a miss of more than 0.8 m. The game's two handshakes are made for two people of one height. When a tall and a short
one miss each other's palm in height, the two change halves of the clip: a man and a shorter woman were 0.17 m apart one way and
0.12 m the other, and 0.31 m in a later run: a gap in the picture and so `"partial"`.

`anim.layer(ped, dict, clip, { layer, loop, durationMs, blendIn, blendOut, rate, phase, checkMs })` plays a
clip and reads back `playing` and `phase` (0..1) after `checkMs`. It returns `cleanup()`. `anim.layers(ped,
[[dict, clip], ...])` reads several named pairs in one frame with `IS_ENTITY_PLAYING_ANIM` and
`GET_ENTITY_ANIM_CURRENT_TIME`. The game cannot list clips you do not name. `anim.stopLayer` stops one clip
and confirms that it stopped. Some clips end after one pass even with `loop: true`; `playing` tells. Now and then
a person takes no clip for some seconds; `anim.layer` then orders it up to three times (`orders` says how many)
and answers `failed` or `partial` when that was not enough.

`layer: "rightArm"` and `layer: "leftArm"` move one arm. The game has no filter for that, so the clip is made again with only that arm
in it. A driver with the engine on has both hands held on the wheel whatever a clip does; the new clip carries the tag with which the
game's own driver clips let go of one hand. So they wave with one hand, steer with the other, and hold the wheel again when the clip ends.

The addon forwards `rate`, `phase`, a bone filter and three flag words to `PLAY_ENTITY_SCRIPTED_ANIM`.
`layer: "upper"` and `layer: "arms"` pass the filters the game's own scripts pass. With `confirm: true` the
call measures which bones moved against a whole-body reference of the same clip and reports
`effect.confirmed`: true when the legs stayed and the arms moved, false when the whole body moved, null with a
reason when it could not be measured (an animal has no such bones). The bones are read in every frame of the
game. The player also shifts their weight with no clip playing (0.58 m at the legs has been measured), so "the
whole body moved" is only said after three measurements that agree; `effect.measuredTimes` counts them.

Checked in the game on 2026-12-24, one check for each claim (the `layers` game checks), the clip's library loaded
afresh each time:

- On a male NPC, a female NPC and the player the upper-body layer moves the arms and leaves the legs within
  0.06 m, where the same clip on the whole body moves them 0.29 to 0.5 m. The arms layer leaves the head alone too.
- A filter the game does not know plays the whole body, and the answer is `failed`.
- Rates 0.5, 2 and 0 run at half, double and no speed; a start phase is read back as given.
- A human clip asked of a dog is never `verified`.
- Facial layers are not covered.

### The game's own anim scenes (`scenes`)

An anim scene is the game's multi-actor sequence: a greeting, a handshake, a sit-down. Auteur
drives it through the scene's own engine methods (`SetEntity`, `SetString`, `SetOrigin`, `Load`,
`Start`), called the way the game's scripts call them. It does not simulate input.

Find out how the game sets a scene up. This reads the decompiled scripts in about a second and works
with the game closed. Each site lists the creation flags, the roles and what they are bound to, the
variables and the lines that place and start the scene.

```js
return await anim.scene.recipe("0x8BD45BC8")
```

The example below illustrates a recipe checked offline. Live playback of this example is pending.
`vars` picks the setter from the value. Without `origin` the scene is placed at the feet of the first
non-player role. A scene's authored origin can be anywhere on the map, and the cast is moved there.

```js
const ped = (await world.peds(10)).find(p => p.handle !== me.handle);
if (!ped) return "No actor nearby";
return await anim.scene.play("0x8BD45BC8", {
  roles: { brian: ped },
  wait: "end" });
```

`anim.scene.create(hash)` returns a scene object for staged work: `bind`, `set`, `get`, `origin`,
`load`, `start`, `state`, `wait`, `stop`, `ped(role)` and `release`. `start` loads the scene first, which can take a second:
`await sc.load()` beforehand when it has to begin on a cue. `bind` reads the role back. A new scene
ignores roles for its first few frames, so `bind` retries for up to 5 s. `play` reports any bound
ped that ended more than 25 m from where it started. A scene belongs to a game script thread. Release
it when you are done.

The optional method miner saves additional names under the ignored `mcp/data/` directory.
Run `node tools/data/mine-method-names.mjs --fetch --write` with the game available, then start a new MCP
session to load the names. A matching hash is a clue to a method's purpose. Verify the effect separately.

`scripts.methods({ type })` and `scripts.methods({ record })` list methods without a live object.
`scripts.methods(obj)` lists the methods available on a specific object
with the names the scripts use. `scripts.call(obj, "GetPhase")` calls one. Arguments marshal as the VM
expects: an entity or `[x, y, z]` is two cells, a fraction is a float, and a name is hashed.

### Speech and sound (`speech`, `voice`)

`ped.speak(cue)` plays one of the game's recorded lines by hash and says whether the voice has it.

```js
const r = await me.speak(0x080AD4ED); await check("Jason spoke", r.accepted && r.playing); return r
```

`ped.say("...")` speaks any sentence with a Windows voice, placed at the ped and fading with distance; it is not the
character's own voice. The lips move with the game's own talking animation, not matched to the words. In some sentences they stop early;
the answer then says `partial`, and `mouthSeconds` says for how long they moved (not measured with `wait: false`). `sound.play(file, { at })` plays a sound file in the
world (`silent: true` when the camera is out of its range), `radio.tune(station)` changes the radio of the car you are in.

### People on their feet (`moving`)

`ped.goTo(where)` walks or runs there by the game's navigation and says how near they came, `ped.follow(me)` keeps going
after someone until `ped.stop()`, `ped.getIn(car)` and `ped.getOut()` use the doors, `ped.hand(thing)` puts a thing in a
hand. `world.path(from, to)` answers whether one can walk there, with the corner points. `ped.wander()` strolls about like
any passer-by, `ped.patrol([a, b, c])` walks a round; both go on when the script has ended.

A model can be an everyday word: `spawn.ped("a man")`, `"woman"`, `"cop"`, `"businessman"`, `"doctor"`.

```js
const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); await p.hand("prop_am_beer_aleusion_bottle_01a"); return await p.goTo(me, { withinM: 2 })
```

### What people do, feel and suffer (`people_acts`, `condition`, `faces`, `routine`)

| Call | |
|---|---|
| `ped.handsUp({ pose })`, `ped.cower()`, `ped.crouch()`, `ped.cuff()` | Give up (standing, kneeling, sitting), duck down in fear, move low, hands cuffed behind the back |
| `ped.takeCover({ from })`, `world.cover(me, { from })` | Run behind something solid between them and a threat; or only list the places, measured with rays |
| `ped.jump()`, `ped.climb({ over })`, `ped.throw("grenade", at)` | One jump, over a fence or onto a car, a throw at someone or something |
| `ped.carry(who, { how })`, `ped.putDown({ into: car })`, `vehicle.trunk(who)` | Lift someone awake, unconscious or dead over the shoulder, in the arms or on the back, walk off, lay them down or into a trunk |
| `ped.knockOut({ seconds })`, `ped.wakeUp()`, `ped.ragdoll({ up, toward, kmh })` | Down and out but alive; limp for a moment, thrown if asked |
| `ped.condition({ drunk, wet, sweat, limp, marks, clean })` | The state someone is in, read and set; `marks` puts blood, mud or wounds on them by name and costs no health |
| `ped.walkStyle("zombie")` | How they walk and stand from now on |
| `ped.mood("angry")`, `ped.expression("wink")`, `anim.faces("smile")` | A mood in the face and the posture until told otherwise; a short expression over it; what there is |
| `world.activity()`, `world.staff()`, `ped.usePoint(spot)` | What goes on in a place and which spots are free; fill them with people of yours, each doing what the spot is for |
| `world.venue(name)`, `world.venues({ kind })` | A venue's own routine from the game's files: activities with their hours, the people who belong there with their day, named crowds, the scenes its scripts play. On it: `live()` who is there now, `check()` that against the map, `start(activity)`, `fill({ count, hour })`, `goto()` |

Each of these ends with `ped.stop()` or takes `{ seconds }`, works on a group as well, and reads back what the game says of
the person. Where the game gives no way to read something, the answer is `partial` and says what.

```js
const [a, b] = await spawn.peds("a man", 2), [x, y, z] = await me.pos(); await b.knockOut(); const c = await a.carry(b); await a.goTo([x + 6, y, z]); return [c.state, (await a.putDown()).state]
```

### Clothes by kind (`wardrobe`)

`wardrobe.wear` takes a piece by name or id, a description ("red dress") or `{ category, type, colour, name, for, ped }`.
`wardrobe.classes()` lists the 42 kinds; `wardrobe.find` gives the pieces of one, also with the game closed, and knows everyday
words ("trainers", "woolly hat"). What no shop sells, such as a tie, is answered with the nearest pieces, each with what it is
`missing`, and with people of the game who wear one. A piece
counts as on when the person's components hold it, and what the game does not take is returned with the reason.
`cameOff` lists what the game took off to make room: a shirt can cost the trousers it does not go with.
`wardrobe.wearing(ped)` gives each piece its class: from the catalogue, or, for what no shop sells, from the part of the
look it sits on. `wardrobe.takeOff("hat")` takes off what is on of that kind.

```js
const p = await spawn.ped("business woman");
return await wardrobe.wear({ category: "dress", colour: "red", ped: p });
```

### Doors of buildings and ways in (`doors`, `openings`)

`world.doors()` lists the doors of buildings nearby from the game's own records, with how far each stands open and whether
it is locked; `world.door()` is the nearest. `door.open()` waits until it stands open and unlocks it first when it has to,
`door.close({ lock: true })`, `door.lock()`, `door.unlock()`, and `door.release()` gives it back to the game.

`world.openings()` measures the ways between inside and outside with rays and tells a doorway from a window, a door that is
shut, a drop, a gap that is too narrow or a ledge too high to walk up. After a jump it waits until five seconds have passed:
posts and doors come in later than walls. A door says `locked`, by the game's own record of it; one that is not locked opens to
a push, or with `(await world.door(opening.door)).open()` when it slides, so it counts as walkable where the floor goes on through it.
`blockedBy` names anything else that stands in an opening one could walk through without it. `me.goto([x, y, z])` picks a safe spot on the ground there.

`world.footing(who)` says whether someone stands well: a floor right under the feet, no wall through the body, no sinking
or sliding, and a way out on foot by the game's navigation. `tools/data/survey-arrivals.mjs` asks it at every place and interior.
Where a machine has been surveyed, `me.goto(place)` goes to the point that was found good and answers with `proven`; a
place nobody can stand at says so, with the reason. `find` shows both. Where the way out is not one on foot, the record's
`arrivalLeaves` says which it is: `"door opened by door.open()"` (the door beside the point is shut or locked until you call
that) or `"boat"`. `arrivalPart` names the part of the map that holds an interior which is not in the world in free play, with
the hash for `REQUEST_IPL_HASH`. `world.interior()` gives an interior's name.

```js
const door = await world.door(); const o = await door.open(); return [o.open, o.wasLocked, o.state]
```

### Ropes, towing and lifting (`ropes`)

`world.rope(from, to, { lengthM, look })` ties the game's own rope between two ends: a hand, a vehicle, a thing, a place or a
point in the air. It sags, swings, pulls and carries. `rope.setLength(3, { seconds: 4 })` winches, `rope.cut()` leaves two
pieces, `rope.letGo("to")` unties one end, `world.ropes()` lists what is there.

`car.tow(what)` hangs something behind a vehicle in the way that fits: a trailer on the coupling, a car on the hook of a tow
truck, anything else on a rope. A helicopter lifts any vehicle on a hook under its belly:

```js
const heli = await spawn.vehicle("maverick", { inside: false }), car = await spawn.vehicle("emperor", { inside: false }), pilot = await spawn.ped("a man");
await pilot.fly(heli, { to: car, heightM: 14, wait: true }); const t = await heli.tow(car);
await pilot.fly(heli, { to: me, heightM: 30, wait: true }); return [t.state, (await car.pos())[2] - (await me.pos())[2]]
```

`rope.setLength` lowers or raises the load; `heli.tow(null)` lets go of it, so lower it first. Ropes stay after a script
has ended and are found again by any later one.

### Flying (`flying`)

`ped.fly(aircraft, …)` puts someone at the controls of a helicopter or a plane and gives them one thing to do, which goes on
inside the game until the next `ped.fly` or `ped.stop()`:

| Option | Helicopter | Plane |
|---|---|---|
| nothing | goes up and hovers | circles here |
| `to` | flies there and hovers over it | flies there and circles over it |
| `circle` | flies round it at `radiusM` | the same, wider |
| `follow` | stays `behindM` behind something that moves | circles above it as it goes |
| `land: true` or where | comes down on the spot | lands on the nearest runway, or the one named |

A plane takes off from a runway and lands on one. Four are known, with heading and length: two at VCIA, one at Edwards and one
at Wild Hog (`facts.places("runway")`). `liftIfGrounded: true` puts a plane that stands somewhere else in the air. `wait: true`
returns when it is there or has landed.

```js
await me.goto("VCIA south runway"); const plane = await spawn.vehicle("dodo", { inside: false }), pilot = await spawn.ped("a man"); return await pilot.fly(plane, { circle: true, heightM: 120 })
```

The autopilot keeps 7 to 18 m off the ground, so the last metres of a landing are Auteur's own. The world is solid only
within about 120 m of the player. A plane that lands further away is put on its wheels on the runway, and the result says so.

### Effects in the air (`effects`)

`fx.play("smoke", { at, seconds })` shows one of the game's 2,800 particle effects at a point or on an entity's bone, by a
plain word or by its own name (`fx.list("steam")`); `fx.stop(fx)` ends it,
`fx.stop("all")` ends all. They are pictures only: nothing burns or is hurt.
For that there are `world.fire` and `world.explode`.

```js
const s = await fx.play("black smoke", { on: await spawn.vehicle("emerus", { inside: false }), bone: "engine", seconds: 8 }); return [s.state, s.playing]
```

### Police, crowds and trouble (`law`, `cues`)

`law.setWanted(stars)`, `law.clear()`, `law.patrol(place, { wait: 60 })`, `law.dispatch(me, { wait: 60 })`, `ped.fight(other)`, `ped.handsUp()`, `world.fire(where)`,
`world.population({ traffic: 0 })`, `world.slowMotion(0.3)`. `cue.play("rain" | "ghost town" | "fight" | ...)` makes one
of them happen by name and returns a token; `cue.undo(token)` takes it back, also from a later script.
With `traffic: 0` no ordinary cars are made; buses, trains and what the game's scripts own still come, and `notReached`
in the answer names them.

### How things drive and shoot (`dynamics`)

`vehicle.handling({ grip, mass, speedCap })` changes one vehicle and leaves its twins alone, `vehicle.pedals({ gas: 1 })`
presses the pedals, `vehicle.tyres()` reads each wheel; `weapons.stats(weapon, { spread })`; `entity.field(name)` reads
engine values that have no native. Handling is read again a moment later, and `partial` names what does not read as
asked. Grip mostly does not on a car in use: the wheels keep it, yet it reads 1 (at half grip a car took 27 m to stop,
each time in half a minute, and 16 m otherwise).

### Messages, story and saves (`hud`, `story`)

`hud.objective`, `hud.subtitle`, `hud.hint`, `hud.tip` in the game's own style (`hud.toast` is taken by the game, but none was seen on this build); `hud.ask(["Yes", "No"])` waits
for a button. `story.status()` says whether a mission runs, `story.addMoney(n)`, `story.holdSaves(seconds)`
(it lasts for that time, over any number of scripts and connections, and then ends by itself; without a number it reads how it stands);
`events.next("entered_vehicle")` waits for something the game reports.

`story.missions()` lists what the story offers now (title, id, node, marker, distance) and `story.running()` reads the
mission that is running from its own script: which one, its stage, the objective on the screen. `story.find("the acid lab")`
finds any mission of the story by what happens in it. These change the story
and need `{ confirm: true }`: `story.start("Lab Fees")` (by title, id, story node or such words: the player is put at its marker),
`story.pass()`, `story.leave()`, `story.fail()`, `story.skip()` (to its next stage), `story.retry()` (that stage again), `story.restart()`, and `story.jump("chapter three")`, which moves the
whole story to a chapter, a mission or a node; `story.way("chapter three")` says first what that would count as played. Take `const before = await story.snapshot()` first: `story.changes(before)` then says which beats
were done, opened or undone, and what it paid.

A changed story does not get into the save by itself. After `pass`, `skip`, `jump` or a changing `story.flow` line the game
does not autosave any more, whatever hold ends and whoever disconnects; the answer's `saves` and `story.status().storyChanged`
say so, and the player is told on the screen when an agent leaves. Starting the game again brings the old story back. To keep
the change: `story.holdSaves(0, { keepStory: true })`, or the player saves in the pause menu, which is never held.

A mission of your own is data: `mission.play({ title, people, cars, stages })`. `mission.check(data)` walks through all its
branches before anybody plays it. [Missions](missions.md) has both kinds.

### Shooting, sides and the player's controls (`gunplay`, `sides`, `controls`)

`ped.shoot(target, { shots })` and `ped.aim(target, { seconds })` work for the player and for anyone else, on foot and
in a vehicle, at a ped, a thing or a point. The answer says what was hit, how much health it cost and how far off the aim
was. The game spares people on the shooter's own side: that is said, and `friends: true` shoots them anyway.
`world.bullet(from, to, { damage })` fires one without a shooter.

`world.sides({ red: [...], blue: [...] }, { fight: true })` makes groups that hate each other (or ignore or like each
other: `feeling`), `ped.side("red")` puts one person on a side and `ped.side()` reads it.

`me.press("jump")`, `me.press(["forward", "sprint"], { seconds: 2 })` and `me.press({ gas: 0.6, left: 0.5 }, { seconds: 2 })`
press the game's own controls by an everyday word or by the game's name, without touching the computer's keyboard and
also when the game is not in front. `controls.find("phone")` lists the controls for a word. Map and pause are refused:
`game.pause({ seconds })` opens the menu with an end of its own. What has a better call than a press (headlights, the
radio) says which.
`me.press("phone")` takes the phone out and `me.press("menu back")` puts it away, a page with each press; the answer's `phone`
says `"out"` or `"away"`. Put it away again, also when a script fails: its menu is on the screen, and in every picture. The game
keeps the phone locked until the scene with which it loads the player in is over, and never ends that scene when the player is moved
away before it does. A press that finds the phone locked so ends the scene (never while the player
is still in it), says it in `unlocked`, and presses again.

`game.paused()` tells whether the game is paused, by what, and what a dialog on its screen says; it answers during the
pause, as everything that only reads does, and so does `shot()`. `game.resume()` closes the menu or answers the dialog with the
button that changes nothing (Got It, OK, Back, Cancel, No) and says what was chosen; `{ choose: "Yes" }` names another. What was under way (a drive, a
job, a timeline, `until`, `sleep`) goes on from the same place, its time limits too. `game.dialogs({ auto: "off" })` leaves
dialogs to a person. `game.pause({ seconds: 10, freeze: true })` stops the world without a menu.

```js
const [a, b] = await Promise.all([spawn.ped("police"), spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00")]); await a.give("pistol"); return await a.shoot(b, { shots: 2 })
```

### When something happens (`game.when`)

`game.when(condition, { then })` runs inside the game on the frame the condition becomes true, with no script waiting:
a key the player presses, two things coming near each other, a speed, damage, stars, or what any native returns.

```js
const car = (await me.vehicle()) ?? await spawn.vehicle("emerus", { inside: false }); return await game.when(cond.key("K"), { then: [["SET_VEHICLE_FORWARD_SPEED", car, 40, false], { notify: "Go!" }], once: false, for: 600000, name: "launch" })
```

`while` is a condition (or up to eight) that must hold too: `game.when(cond.key("K"), { while: cond.inVehicle(me, car),
then })` listens only while someone sits in that car. `game.rules()` lists what is set with how often it fired and by what,
`game.stopRule(name)` ends one. The same conditions work in `until(...)` and `until.any(...)`.

`game.every(ms, calls, { for, until, while, name })` runs calls each frame or every so many ms, and goes on when the script
has ended. As a hold it puts its value back at its next turn: another write can be seen for a frame, now and then for two. A position in those calls can follow something by itself: `{ circle: entity, of: vehicle, radiusM: 80 }` is the
point ahead of a vehicle on a circle round something that moves, `{ route: [a, b, c], of: vehicle, aheadM: 100 }` the point
ahead of it on a line through points.

### The game's natives, scripts and memory (`speech`, core)

Start with `await game.routes("vehicle door")` or an exact native name. It combines matching commands,
native signatures and argument examples with nearby source lines from the local script index. It does
not invoke candidates. Follow up with `native.info`, `scripts.source` or `scripts.callers` and check
the outcome before saving a reusable operation with `ext.define`.

Every native is a method: `native.NAME(...)`, `car.$.SET_VEHICLE_DOORS_LOCKED(2)`. `native.call(name, args, { read })`
passes structs, named buffers and pointers and decodes what the native wrote; `native.info(name)` gives parameter
names, units and real call sites mined from the game's scripts. `scripts.search` / `source` / `callers` read the
game's own decompiled scripts; `hooks.watch` records what the game calls (give it a `name` and several can run side by
side, each read and ended by that name); `mem` reads its memory.
A watch, a trace and a clip belong to the client that began them and end when it leaves. Without a name `hooks.stop()`,
`hooks.clear()`, `trace.stop()` and `capture.stop()` touch only this client's own; another's is refused with whose it is.
`{ force: true }` ends its watch or trace all the same; its clip only that client can end.
`native.refusals()` lists the natives that are refused.

`game.build()` tells which build of the game runs, whether Auteur has a description of it, and part by part what works
and why the rest does not. On an unknown build what goes by native number works, what needs the game's own code answers
`unsupported` with the reason, and `data` says that the clips and scripts are another build's.
After an update of the game `await game.adapt()` makes Auteur work with it again in one call: it finds the addresses in the game's
own program, gives them to the addon in the running game and says part by part what is on ([new build](new-build.md)).

A watch of every native (`hooks.watch("*")`) fills the 8,192-event ring in a fraction of a second, so
it lasts 600 ms by default. `hooks.top()` counts what it caught by native and script in one read.
`hooks.methods(typeOrObj?, { ms, script, method, source })` watches the game's own engine method calls for `ms`
and counts them by type, method and calling script. The addon puts a detour on the game's method invoker only for
the window and takes it out afterwards, also when the script is cancelled; the answer's `watch` says what was there
before, during and after. Counts are exact (a table per calling script and method that never drops); the ring keeps
the last 8,192 calls with their arguments. With `source: true` each script's calls are matched against its
decompiled source. Live: 24,941 calls of 63 distinct methods counted in one window, matching the scripts' source,
and the invoker was the original again afterwards. The simulator has no invoker.

For local scans, use
`world.peds(r, { female: true })` or `{ human: false }` and each entity's `.seen` (position, distance, heading,
health) rather than reading each ped in turn. The filter is read in the same frame as the scan.

`spawn.recent({ client })` lists what one connection made: a server started with `AUTEUR_CLIENT=<name>` gives the
game that name, and the game records it on every entity and job the connection creates (`game.status().client`,
`entity.inspect()`, `game.jobs()`). It also remembers which entities a named client's requests addressed by
handle, its own and ones that were already there: `game.addressed(client)` lists them (being shown a list does
not count; a request that names the handle does). Asking about somebody is not directing them, so the answer keeps the
two apart: `by` says what named each handle (`{ what: "GET_ENTITY_COORDS", reads: true }`, `{ what: "anim.play:play",
reads: false }`) and `directed` lists the handles that something other than a read named. A native reads when its
name starts with GET_, IS_, HAS_, DOES_, CAN_ and the like; an operation acts only when it is one that moves, plays,
holds or changes (the others inspect, list or wait). The [benchmark harness](bench.md) uses `directed` to tell an
agent's work from its own and from what merely happened nearby.

```js
return await native.call("GET_MODEL_DIMENSIONS", [await me.model(), { name: "min", buf: 16 }, { name: "max", buf: 16 }], { read: { min: { xyz: [0, "vector3"] }, max: { xyz: [0, "vector3"] } } })
```

### Materials (`materials`)

`entity.materials()` reads an entity's live shaders, texture slots and parameters; `entity.setMaterial()` changes
one and reads it back; `entity.restoreMaterials()` and `materials.restoreAll()` put the original bytes back. See
[status.md](status.md) for how far this is checked.

`entity.setMaterial({ color: "#3FA7D6" })` gives this one entity any colour and leaves every other instance of the model
alone (a liquid excepted, which changes for its whole model). The answer's `perShader` says for each of its materials `exact` (and by which way: a texture of that colour, the
RGB of its light with its picture made white, the palette of letters, or a plain material in place of one that holds no colour), `nearest`, `multiplied`
(a label whose own ink darkens it, or a liquid, which changes for its whole model), `left alone` (labels, unless you name
their shader) or `not possible` with the reason: real vehicles (use `vehicle.paint`), woven clothes on a person, numbers the
game prints, icons of the map. [Which materials take a colour](material-palette.md#which-materials-take-a-colour) has the list.
`replace: { from }` puts another thing's material on this one. Pick materials with `shader`: a
coloured texture is solid, so glass turns opaque and the holes of a fence or of leaves are filled.
`entity.appearance({ color, scale })` does the same together with other settings.

A colour belongs to the client that set it last. When that client goes, what Auteur spawned keeps it (a person only until the
game builds the body anew: other clothes, or a camera that comes much nearer or goes away; so set up the shot first and
colour then); a thing of the
game, and a model changed with `scope: "shared"`, get their own look back. A prop of the game itself also loses its colour when
it streams out because the player went far away. `entity.restoreMaterials()` is about that one
entity and is refused when it no longer exists; only `materials.restoreAll()` takes back everything, other clients' too.

```js
const g = await spawn.model("ds_13_bglass02"); const m = await g.materials(); return m.shaders.map(s => ({ i: s.index, name: s.name, role: s.role }))
```

### Pictures and shapes of your own (`pictures`, `mesh`)

`entity.setPicture(picture)` covers one entity in a picture of yours and leaves every other instance of the model
alone. A picture is a file, an exact colour (`"#3FA7D6"`) or words (`{ text, color, background, font }`).
`picture.hang(picture)` hangs one in the world as a flat canvas: on the wall in front of the player, or anywhere with
`at` and `heading`; on a wall it says whether there is wall behind all of it.

`mesh.spawn(source, { at, picture, heightM, gloss })` puts a 3D shape of yours in the world: an OBJ or GLB file, or
`{ vertices, triangles, uvs?, normals? }` computed in the script. It becomes a prop that is lit and casts shadows, and
`spawn.model(result.model)` places more of it. Shapes with more triangles than a donor holds are made simpler.

How it works: the game reads a prop's model and textures from its archives in compressed pieces. ViceHook can answer such
a read with other bytes. So a prop that nothing nearby uses is the donor: its vertices, triangles and textures are
written over in memory, each buffer keeping its size and place. No game file changes. Two limits follow. The game keeps
a model it has shown in memory, so a donor takes one shape until the game is restarted: 22 different shapes for each run
of the game (the same shape in another picture costs none). And a shape has no collision of its own.

The answer says from how far the shape is seen (`seenToM`: 40 times its longest side, at least 60 m); copies made with
`spawn.model` fade out at the donor's 30 to 60 m. Each shape has a view box of its
own size, so it stays in the picture while any part of it is in view.

Both need vicerpf 0.8 or newer in `tools/ext/vicerpf` and the game's files ([install.md](install.md)).

### Doors, windows, lights, a push, a mark on the map (`quick`)

`vehicle.doors({ open: ["trunk", "driver"], lock: true })` reads back how far each door stands open and whether the car
is locked. `vehicle.windows("down")`, `vehicle.lights({ on, indicators, inside, siren, alarm })`,
`entity.push({ kmh, direction | toward, up, spin })` (reads the speed it got and how far it moved), `hud.mark(place |
entity)` and `hud.unmark`. No native reads the headlights, the indicators and the cabin light; they are read
from the vehicle's own record and returned as `read`. `on: "auto"` gives the headlights back to the game.

`entity.settings()` reads what no native says back: a person's combat ability, range and target loss, whether they keep
their task and can be knocked down, a vehicle's lights and `sirenForTraffic`, the colour of a prop's lamps
(`emitters`), and `policeIgnore` for the player. It changes nothing. [readback.md](readback.md) lists every call that
changes something, option by option: read back (and by what), not readable, an action, or one-way.

### Checking the result and fixing what is wrong (`correct`)

A scene is described as a list of expectations, each `{ name, read, want, fix? }`. `read` is an async readback
(`intent.reads.pos / heading / health / model / attachedTo / speed / inShot(e)`, `intent.reads.native(name, ...args)`,
or any function). `want` is a value, a predicate, `{ near, tol }` (a number or a position, metres), `{ min, max }` or
`{ angle, tol }` (degrees, wraps round 360).

- `intent.expect(spec)`: reads every part once and gives `{ ok, passed, failed: [{ name, want, got, why }] }`.
- `intent.correct(spec, { budgetMs, maxAttempts, picture, settleMs })`: reads everything, calls `fix(got, attempt, { journal })`
  for each failing part, waits `settleMs`, reads everything again (a fix can break another part) and repeats until all
  pass, the rounds run out, the budget runs out, or nothing failing has a fix. `picture: true` takes one small `shot()`
  before and one after. The answer has `attempts`, `elapsedMs`, `pictures`, `undo` (a journal token) and `wrong`, one
  sentence per failed expectation describing the discrepancy.
- Supply `look: async (picture, context) => ...` to check a screenshot before and after each round.
  Return a boolean or `{ ok, why }`. The callback receives the picture (a PNG) and `{ colourIn, diff, tones }`
  bound to it: `colourIn(box, "pink")` is the share of a box that has a colour, `diff(before, box)` the share that
  changed, `tones(box)` its brightness. The same measurements are `vision.colourIn`, `vision.diff` and `vision.tones`
  on any saved PNG. They measure pixels, not materials: sunlit tinted glass renders about 30 degrees of hue warmer
  than the colour asked for, so give such a check a tolerance (`{ hueDeg: 40 }`) and a control box.
- `keepBest: true` journals every round: a round that makes a passing part fail is rolled back and the best round is
  what stays. Live: a car and three panels, with one fix that knocked another part away on its first try.
- `intent.journal(label)`: fixes record before they change things. `entity(e)` keeps position and heading, `vehicle(v)`
  keeps the whole look (`Vehicle.snapshot` / `restore`), `add(name, restore)` keeps any undo function. Only the first
  record of a thing counts, so undo goes back to the state before the first fix. `intent.undo(token | "all")` replays
  newest first. Journals stay in the language host until they are undone.
- `intent.place(e, pos, heading?)` moves an entity exactly (`SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_HEADING`).
- `inShot` uses `spatial.inShot` (its `onScreen`) when that module is loaded, otherwise `IS_ENTITY_ON_SCREEN`.

Live (build 1794606036): the player was moved 2 m by a fix in one round. `inShot` passed. A health expectation with no
fix was reported as `"health above 1000" still looks wrong: wanted {"min":1000}, the game shows 170 (below 1000), and
there is no fix for it.` Two helper pictures were taken, the whole run took 0.9 s, and undo put the player back to 0 m.

```js
const start = await me.pos(); const to = [start[0] + 2, start[1], start[2]];
const r = await intent.correct([
  { name: "player 2 m east", read: intent.reads.pos(me), want: { near: to, tol: 1 },
    fix: async (got, n, { journal }) => { await journal.entity(me); await intent.place(me, to); } },
  { name: "me in shot", read: intent.reads.inShot(me), want: true },
], { budgetMs: 4000, picture: true });
await intent.undo(r.undo); return r.wrong;
```

### Does it look right (`vision_verdict`, `vision_judge`)

`vision.check("a woman in a red dress leans on the car")` does it in one call on the view as it is now: what is right, what
is wrong, where in the picture, and the code that repairs it. `shot`, `capture.clip` and `prefab.build` take the same
sentence as `shows`. [Does it look right?](looks-right.md) tells all of it. What follows are the parts it is made of.

`vision.take(cast, { seconds, act })` records frames together with what the game knew at each moment, and with
pictures in which each of the cast is hidden. `vision.judge(take, sentence)` takes the sentence apart into claims and
decides each of them on that record: `yes`, `no` or `cannot tell`, with the frame that shows it.

```js
const t = await vision.take({ woman, car }, { seconds: 12, act: async () => { await woman.getIn(car); await woman.drive(car, { to }); } });
const r = await vision.judge(t, "the woman gets into the red car and it drives off");
return [r.verdict, r.wrong, r.unsure, r.notJudged];
```

- Set the camera first and hold it still. The pixels that change when a thing is hidden are where it was drawn: colour,
  light, sharpness, "not covered" and "not cut off" are measured there. With a moving camera those are mostly `cannot tell`.
- `basis` says what an answer rests on: `picture`, `game`, or both. Facing, poses, distances, the order of events and the
  gap to the ground come from the game's state. `fromStateOnly` marks one that the picture does not back up.
- With `look: true` (the default) everybody named must also be uncovered, whole, sharp, lit, on the ground and not stuck in
  something, and nothing may flicker or lie over the scene. Claims the sentence itself makes the other way are left out.
- "is not red" and "never gets in" are judged turned round. Words that limit in another way ("only the car", "or",
  "almost", "no longer") leave that part of the sentence at `cannot tell`.
- A `yes` needs every word of the sentence understood and measured. `notJudged` lists the others: styles, brands,
  "slowly". With one of them left the verdict is only `no` or `cannot tell`: read the
  claims and look at the sheet for those.
- A kind needs its own evidence. "a woman", "a car" and "a dog" are known; "a cop", "a taxi" or "a sedan" only when the
  game's data of that model says so. "on the ground" is measured, "on the road" is asked of the game, "on the grass" is
  not known. "a sunny day", "in the morning" and "at sunset" are held against the weather and the hour.
- "the man drives the car" needs him at the wheel while it goes. "alone" counts the others of the cast too. "by" and "at"
  a thing is within 0.6 m of it, "next to" within 1.1 m, from body to body.
- "before", "after", "while" and "then" are judged for what happens and for what has to hold at that moment ("faces the
  camera while the car drives off"). "never stops" is a `yes` only for one who was going.
- `cast` names are the words of the sentence. `{ entity, words: ["getaway"] }` gives one more names; a name is no evidence of a kind. A flame or an effect is `{ fire: [x, y, z], radius }`.
- A PNG or a clip without its record is judged on its pixels alone: sharp, light enough, flicker.
- In a correction: `{ name, read: intent.reads.looks({ car }, "a red car, not covered"), want: intent.looksRight }`.

### Adding to the language (`extend`)

When the language lacks a call, `ext.define({ name, args, summary, code, check })` keeps a working sequence as
`ext.<name>(...)` for every later script on the machine. Its check runs once first; a call whose check fails is not
kept. `ext.list()` shows what has been kept.

```js
await ext.define({ name: "honk", args: ["vehicle", "ms"], summary: "Sounds a vehicle's horn for ms milliseconds. Returns { honked: true }.", code: "await vehicle.$.START_VEHICLE_HORN(ms, 0, false); return { honked: true }", check: "const car = await me.vehicle(); if (!car) return true; return (await ext.honk(car, 300)).honked" }); return await ext.list()
```

### Starting the game (`setup`)

`setup.get()` says how the user starts the game and what was noted about their launcher; `setup.save`, `setup.note`, `setup.notes` and
`setup.forget` keep it. `setup.prefer` keeps what they always want, which `shot`, `capture.*` and `capture.show()` follow, and
`setup.check()` says what is wrong with the install. They work with the game closed ([how your agent starts the game](setup.md)).

### What is known and a script's own flow

`facts.query(kind, { where, sort, select, near })`, `facts.schema`, `facts.get`, `wiki.*` run with the game closed.
`until.any({ ... })`, `cond.*`, `game.every()` and `game.hud()` wait and repeat inside the game; `check(label, fn)`
puts each outcome in the result.

```js
const [bike] = await facts.query("vehicle", { where: { class: "motorcycle" }, sort: "-topSpeedKmh", limit: 1 }); return bike
```

Try it without an agent:

```powershell
node tools\gta-run.mjs "return await facts.query('vehicle', { where: { class: 'motorcycle' }, sort: '-topSpeedKmh', select: ['topSpeedKmh', 'price'], limit: 3 })"
node tools\mcp-call.mjs help '{\"goal\":\"cheapest sports car with good handling\"}'
```

A result over 6,000 characters is cut on the screen; the last line then says how long it was and which file holds all of it.
`--out result.json` writes the whole result to a file you name. The server cuts at 14,000 characters and says the same.

## What makes it general

The catalog and field table supply the names. The addon understands operations.

- **The game describes itself.** `facts.query(kind, { where, sort, select, near, group })` is one query over
  everything known: vehicles with the game's own figures from its files, weapons, clothing, places and interiors with
  their entrances, buildings, named areas, radio stations, weather types, every native. `facts.schema(kind)` says
  which fields exist, their units and where each figure comes from. Querying a catalog never loads a fleet of
  models. To request one measurement, use `where: { id: record.id }, select: ["seatSlots"], measure: true`.
- **Words come from the data.** "motorcycle", "electric", "Vice Beach" are recognised because the records hold
  them. `help` turns "the cheapest sports car with good handling" into a query and answers it in the same call.
- **Work that belongs in the game happens there.** One request reads everything around the player in one frame
  (`world.scan()`). The game checks conditions (`until.any`), runs small programs (`game.every`, `game.hud`) and
  plays timelines without repeated round trips. Requests the server sends in the same moment travel as one pipe
  message. New requests, parked waits and jobs take turns within an 8 ms frame budget; work can slip a frame under
  load.
- **Outcomes, not dispatches.** An answer is `verified` when the effect was read back from the game at least a frame
  after it was asked for, `partial` or `dispatched` when it could not be, with what was not confirmed listed in the
  result. Answers say what limited them (a clamp, a cut list, a fallback). `check("label", fn)` puts each outcome in
  the result. A name that fits several places is an error that lists them, never a silent pick.
- **An error leads on.** Every error says what was wrong with what it got and ends in `Try:` and a line that runs, or in
  `Next:` and what to do outside the script (the game is closed: `status`). `mcp/lang/mistakes.mjs` adds that in one
  place, to the language's own errors, the addon's refusals and JavaScript's. A module that knows better gives its own:
  `throw new GtaError(text, { fix: 'await ...' })`. A mistake with one clear meaning works, and the answer says what it
  was taken for: `pos` for `at`, `"5"` for `5`, `teleport` for `setPos`, a missing `await` in an argument. A call nobody
  waited for, and an answer that says `failed` which the script did not pass on, are named under the result.
- **It learns from use.**
  - A native that ran is remembered as evidence; one that faulted too.
  - The addon marks which native the game is inside (`Auteur.now`, a memory-mapped file). If the game dies there,
    the next start refuses that native for the build. Two games started from one folder share this file, so a
    native can end up refused though nothing went wrong.
  - Operations that were under way across frames when a game process ended are counted from the journal, and
    counted as crashes when the launcher's crash log has an entry for that process. Each is tied to the build of the
    addon that ran it, so `status` can tell evidence about the code running now from evidence about older code.
  - `tools/check/verify.mjs` records which entries passing checks exercised. Help shows that evidence beside each entry.

  All of that is kept on the machine it happened on (`mcp/data/`): none of it is in git and nothing is sent
  anywhere.

## When the game goes away

- A request on its way when the game quits, crashes or reloads its plugins fails as "outcome unknown", never as
  failed: whether it took effect cannot be known.
- A script that fails part-way reports what the game had already been asked, in order (what was answered has happened
  and stands), and what the script created that is still in the world, with ids to reuse or delete.
- With the game gone, `status` reads its journal from the game's folder: what the last processes were asked and never
  answered, what was running across frames, and the launcher's crash entry for that process when there is one.
- A paused game answers: `status` says what paused it and what a dialog says. One that runs but does not answer (a
  loading screen) is not a lost game: `status` says so and attaches a picture of its window.
- What is known still answers meanwhile: `help`, `find`, `wiki`, and in `run` the `facts.*`, `scripts.*` and
  `native.find` / `info` calls.
