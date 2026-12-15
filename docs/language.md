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

```js
const s = await world.surfaces([-2337.4, -763.5, 10.1], { load: true }); return s.layers.map(l => l.kind + " " + l.z)
```

### Vehicles (`garage`)

`vehicle.customs()` lists every slot, part, paint, tint and preset the game offers for that vehicle.
`vehicle.paint(colour)` picks the nearest catalogue paint and says how near; `windowTint`, `fit`, `removePart`,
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
`controller.start()` computes channels each frame from expressions. `shot()` attaches a picture;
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
motion. A failed checkpoint, exception or `run` returning false skips later batches. Cleanup attempts
to stop the timeline, clips and scenarios and drop dictionary requests. Inspect `cleanup` for partial
results. Stopping a scenario clears ped tasks. Use idle actors and undo callback side effects yourself.
Cancellation or disconnection can prevent cleanup. Engine-owned AnimScene playback remains unavailable.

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
