# The tools and the language

## What the agent gets

| Tool | |
|---|---|
| `help` | An entry's name (`"prefab.build"`, `"until"`) prints that entry in full: options, units, what the answer holds, an example. A goal in the user's words answers with where the player is, the records and figures that fit, the calls, the game's own scripts about it and known limits. With neither, the whole reference. |
| `run` | Run a GTA-language script: look up, act, wait for the outcome, check, in one call. `background` keeps one running. |
| `find` | One search over everything by words (`vehicle`, `weapon`, `ped`, `place`, `interior`, `clothing`, `animation`, `object`, `native`, `api`, `example`, `script`, `clip`, `wiki`...). |
| `status` | Whether the game answers, the player, what is nearby, jobs, routines, the knowledge base. When the game is gone or not answering: see [When the game goes away](#when-the-game-goes-away). |
| `capabilities` | What the running addon provides on this game build (`available`, `level`, build compatibility, reasons). |
| `inspect` | An entity, the player, a group, the ledger, MetaPed components, appearance policies, activities, active operations. |
| `probe` | Plan and run bounded, guarded, audited capability experiments. |
| `record` | Start, inspect or stop an operation and ViceHook trace capture. |
| `screenshot`, `wiki`, `routines` | A picture of the game, the local wiki mirror, background scripts. |

## How the language is put together

A script is the body of an async JavaScript function whose globals are the game. The core is `mcp/lang/api.mjs`
(the reference) and `mcp/lang/engine.mjs` (the implementation). Each file in `mcp/lang/modules/` adds to it: reference
entries, calls (new globals, or members added to or replacing those of `world`, `cam`, `spawn`, `Entity`, `Vehicle`
and the rest) and checks. `mcp/lang/modules.mjs` describes the contract. A module that does not load is left out.

Two views are generated from the reference and need no game:

```powershell
node -e "import('./mcp/lang/card.mjs').then(m => console.log(m.capabilityCard()))"    # the whole language on one screen
node -e "import('./mcp/instructions.mjs').then(m => console.log(m.instructions()))"    # what an agent is told on connecting
```

Rules that hold in every call: angles are degrees and distances metres; positions are `[x, y, z]` in the world;
headings count counter-clockwise from north. The game's raw natives are not so uniform: `native.info(name)` gives
each parameter's unit.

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
[speech](#speech-speech) ·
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
values. Names survive a reload of the plugins for as long as the game process runs.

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
together. `entity.attachTo(parent, { offset, rot, bone })` speaks degrees; `entity.appearance()` sets scale, alpha,
visibility, collision, tint and light colour, each read back where the game can say. `world.clear()` and
`entity.delete()` (module `clear`) remove things and say what stayed.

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

### Vehicles (`garage`)

`vehicle.customs()` lists every slot, part, paint, tint and preset the game offers for that vehicle.
`vehicle.paint(colour)` picks the nearest catalogue paint and says how near (when nothing is close, the near-ties
are ordered by how much of the colour's strength they keep: "hot pink" gets the catalogue's vivid pink, not the
greyish mauve that is 0.6 nearer by CIEDE2000); `windowTint`, `fit`, `removePart`,
`wheels`, `applyPreset`; `snapshot()` and `restore()` put a vehicle back as it was.

```js
const car = await spawn.vehicle("lowline"); const p = await car.paint("hot pink"); log(p.value.layers[0].name, p.value.layers[0].match); return p.state
```

### Weapons and ped tasks (`inventory`)

`me.give(weapon)` and `ped.give(weapon)` grant through the game's own inventory and read back what arrived, the ammo
and what is in hand; `ped.ammo(weapon)` reads it. `ped.hold()`, `ped.calm()`, `ped.behavior()` and `ped.stop()`
answer which of their effects were read back and which this build cannot read.

```js
const g = await me.give("sticky bomb"); log(g.ammo.after, "of", g.ammo.max); return g
```

### Camera, time and capture (`timeline`, `capture`)

`cam.lookAt`, `cam.closeup`, `cam.set` hold one leased camera that never moves the player. `timeline.start()` plays
a timed sequence (camera keys, entity moves, cuts, cues) inside the game with no round trip per frame;
`controller.start()` computes channels each frame from expressions. `shot()` attaches a picture
(`shot({ focus })` aims first: at one entity, a group, a point, or several entities at once, where two are seen
from square to the line between them and `subjects` says for each where it lands in the frame (`inFrame`, `screen`
as 0..1 across and down), read from the game before the picture is taken; a focus it cannot use is refused, and a
camera that could not be aimed, or a subject that falls outside the frame, is said in `warning`: the picture is
still returned, so read `warning` before trusting it);
`capture.sheet()` tiles a few seconds of motion into one; `capture.clip()` / `capture.start()` record MP4 with the
game's sound; `capture.sound()` only the sound. Clips, sheets and bursts need the capture helper (`capture\build.bat`,
built by `tools\sync.ps1`).

```js
const shot = await timeline.start({ duration: 3, tracks: [{ name: "cam", kind: "camera", follow: me, aim: me, spline: true, keys: [{ at: 0, pos: [0, -6, 2], fov: 50 }, { at: 3, pos: [3, -3, 1.5], fov: 45, ease: "smooth" }] }] });
try { await sleep(1500); return await shot.status(); } finally { await shot.stop(); }
```

### Animation and directing actors (`animation`)

For a quick request use `await anim.perform(me, "hiphop headbobbing")`. It searches local clip names,
tries up to three candidates and checks playback again after 350 ms. Inspect `attempts` and `selected`.
Use `anim.clips(words)` to browse, `anim.resolve(words)` for scenarios, and `anim.play(ped, dict, clip)`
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

`anim.pair(a, b, "handshake", { spacingM, picture })` is two people doing one thing together, in one call. It
finds the game's own two-person clip pair for the words (one dictionary holding `..._ped_00` and `..._ped_01`,
with no car or prop in it), stands `b` in front of `a`, waits until both stand still, starts both halves in the
same frame and measures the distance between their right hands through the clip: `value.contact` has the
closest they came (`minM`), when (`atMs`) and for how long they stayed within reach (`heldMs`). `state` is
`"verified"` only when the hands stayed within 0.3 m for half a second; hands that pass each other are
`"partial"`, with the distance in `reason`. The files do not say what spacing a clip pair was made for, so each
pair is tried at 1.25 m, once more closer by the measured gap after a near miss, and the next pair after a wide
one; every attempt is in `value.tried`. `picture: true` takes a picture of both the moment the hands meet.
Live: the greeting handshake on two placed actors, hands 0.15 m apart for 1.3 s, and the same clips at 2.6 m
reported as a miss of more than 0.8 m. The clips are made for two men; on other bodies the hands may not meet,
and the call says so.

`anim.layer(ped, dict, clip, { layer, loop, durationMs, blendIn, blendOut, rate, phase, checkMs })` plays a
clip and reads back `playing` and `phase` (0..1) after `checkMs`. It returns `cleanup()`. `anim.layers(ped,
[[dict, clip], ...])` reads several named pairs in one frame with `IS_ENTITY_PLAYING_ANIM` and
`GET_ENTITY_ANIM_CURRENT_TIME`. The game cannot list clips you do not name. `anim.stopLayer` stops one clip
and confirms that it stopped.

The addon forwards `rate`, `phase`, a bone filter and three flag words to `PLAY_ENTITY_SCRIPTED_ANIM`.
`layer: "upper"` and `layer: "arms"` pass the filters the game's own scripts pass. With `confirm: true` the
call measures which bones moved against a whole-body reference of the same clip and reports
`effect.confirmed`: true when the legs stayed and the arms moved, false when the whole body moved, null with a
reason when it could not be measured (an animal has no such bones).

Checked in the game on 2026-12-18 with `gameplay@sports@pool@proto@outro/outro_fwd_0` (the `layers` game check):

- Whole-body, upper-body and arms layers confirmed by measured bone motion on a male NPC, a female NPC and the
  player.
- Half rate advances the phase about half as far in the same time, and a start phase of 0.5 is read back past
  the middle.
- A human clip asked of an animal rig comes back unconfirmed with the reason, when an animal is near.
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
`start`, `state`, `wait`, `stop`, `ped(role)` and `release`. `bind` reads the role back. A new scene
ignores roles for its first few frames, so `bind` retries for up to 1.5 s. `play` reports any bound
ped that ended more than 25 m from where it started. A scene belongs to a game script thread. Release
it when you are done.

The optional method miner saves additional names under the ignored `mcp/data/` directory.
Run `node tools/mine-method-names.mjs --fetch --write` with the game available, then start a new MCP
session to load the names. A matching hash is a clue to a method's purpose. Verify the effect separately.

`scripts.methods({ type })` and `scripts.methods({ record })` list methods without a live object.
`scripts.methods(obj)` lists the methods available on a specific object
with the names the scripts use. `scripts.call(obj, "GetPhase")` calls one. Arguments marshal as the VM
expects: an entity or `[x, y, z]` is two cells, a fraction is a float, and a name is hashed.

### Speech (`speech`)

`ped.speak(cue)` plays one of the game's recorded lines by hash and says whether the voice has it.

```js
const r = await me.speak(0x080AD4ED); await check("Jason spoke", r.accepted && r.playing); return r
```

### The game's natives, scripts and memory (`speech`, core)

Start with `await game.routes("vehicle door")` or an exact native name. It combines matching commands,
native signatures and argument examples with nearby source lines from the local script index. It does
not invoke candidates. Follow up with `native.info`, `scripts.source` or `scripts.callers` and check
the outcome before saving a reusable operation with `ext.define`.

Every native is a method: `native.NAME(...)`, `car.$.SET_VEHICLE_DOORS_LOCKED(2)`. `native.call(name, args, { read })`
passes structs, named buffers and pointers and decodes what the native wrote; `native.info(name)` gives parameter
names, units and real call sites mined from the game's scripts. `scripts.search` / `source` / `callers` read the
game's own decompiled scripts; `hooks.watch` records what the game calls; `mem` reads its memory.
`native.refusals()` lists the natives that are refused.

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

```js
const g = await spawn.model("ds_13_bglass02"); const m = await g.materials(); return m.shaders.map(s => ({ i: s.index, name: s.name, role: s.role }))
```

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

### Adding to the language (`extend`)

When the language lacks a call, `ext.define({ name, args, summary, code, check })` keeps a working sequence as
`ext.<name>(...)` for every later script on the machine. Its check runs once first; a call whose check fails is not
kept. `ext.list()` shows what has been kept.

```js
await ext.define({ name: "honk", args: ["vehicle", "ms"], summary: "Sounds a vehicle's horn for ms milliseconds. Returns { honked: true }.", code: "await vehicle.$.START_VEHICLE_HORN(ms, 0, false); return { honked: true }", check: "const car = await me.vehicle(); if (!car) return true; return (await ext.honk(car, 300)).honked" }); return await ext.list()
```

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
- **It learns from use.**
  - A native that ran is remembered as evidence; one that faulted too.
  - The addon marks which native the game is inside (`Auteur.now`, a memory-mapped file). If the game dies there,
    the next start refuses that native for the build.
  - Operations that were under way across frames when a game process ended are counted from the journal, and
    counted as crashes when the launcher's crash log has an entry for that process. Each is tied to the build of the
    addon that ran it, so `status` can tell evidence about the code running now from evidence about older code.
  - `tools/verify.mjs` records which entries passing checks exercised. Help shows that evidence beside each entry.

  All of that is kept on the machine it happened on (`mcp/data/`): none of it is in git and nothing is sent
  anywhere.

## When the game goes away

- A request on its way when the game quits, crashes or reloads its plugins fails as "outcome unknown", never as
  failed: whether it took effect cannot be known.
- A script that fails part-way reports what the game had already been asked, in order (what was answered has happened
  and stands), and what the script created that is still in the world, with ids to reuse or delete.
- With the game gone, `status` reads its journal from the game's folder: what the last processes were asked and never
  answered, what was running across frames, and the launcher's crash entry for that process when there is one.
- A game that runs but does not answer (a pause menu, a loading screen, a dialog that waits for a key) is not a lost
  game: `status` says so and attaches a picture of its window.
- What is known still answers meanwhile: `help`, `find`, `wiki`, and in `run` the `facts.*`, `scripts.*` and
  `native.find` / `info` calls.
