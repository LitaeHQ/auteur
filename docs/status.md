# Status and limits

Developed against one game build: GTA VI Xbox Series 1.0.2.1, build `1794606036`. Everything that touches engine
internals checks the build and the first bytes of each routine before use and reports itself unavailable otherwise.

This is a developer preview. The [release notes](release-notes.md) say which checks passed live, which are offline
only, which skip on Windows and what still needs a visual review.

## New directing tools: offline and simulator evidence

The [historical checks](#what-is-checked-where) below do not certify these newly added paths.
The portable [checks](testing.md#portable-checks) exercise the public language, MCP startup and
synthetic game/capture replies, not the Windows helper, ViceHook or a live Story Mode session.
The [preview guide](preview.md) records the focused Windows palette simulator pass at
`787226c` separately. That check does not render real glass.

| Tool | What its new check establishes | What it does not establish |
|---|---|---|
| [Scene routes](scene-routes.md), [part selection](parts.md), `anim.rehearse` and [cast plans](scene-cast.md) | Search results, constraints, ordered cues and expected roles can be checked without sending game commands | Indexed assets load or a specific cast visibly performs together |
| `cam.inspect`, `spatial.inShot`, `spatial.inPicture` and `capture.observe` | Frustum math, sample provenance, camera and crop mismatches in fixtures. In the game on 1794606036 (December 18): `inShot` gives a screen box in every view tried (level, steep, straight down, partly out of frame, from inside the box), and `inPicture` shows the projected box agreeing with the pixels that change when the thing is hidden, from outside, close up and inside, and disagreeing with the box of something else | Occlusion across the whole mesh or semantic correctness. From inside a model the box is the whole frame by geometry; how much of the picture the mesh covers is measured only by `inPicture` |
| `intent.correct(..., { keepBest: true })` and `place.around` | Supplied checks, final placement readback and rollback handling. In the game on 1794606036 (December 18): a car and three panels were corrected with `keepBest`; a round that knocked one part away was rolled back, the next was kept, a check that measures the captured picture drove one of the fixes, and undo restored every part and the picture | Unjournaled changes or anything not covered by the checks |
| [Material palettes](material-palette.md), [lighting studies](scene-looks.md) and [driving journeys](journey.md) | Fixture readbacks for per-instance changes, restored settings, and timed stops | How colours render in-game or whether an NPC can complete a specific route |
| Building-car acceptance and [blind trials](bench.md) | The acceptance script passed all seven mechanical stages live at `0d1638d` and ended `pending_visual_review`. Blind trials: see the harness row below | A convincing building car: the shell reads as a cage of frames with an upright roof ([release notes](release-notes.md#visually-pending-the-building-car)). No visual pass, and no blind run of the acceptance sentence |

### What counts for a new revision

A [focused receipt](testing.md#one-check-at-an-exact-revision) names the
source revision, one registered check and the runtime that answered.
`runtime:"sim"` describes compiled simulator behaviour, not game footage.
An offline [motion rehearsal](creative-sim.md) or a generated preview
does not establish the appearance of an actual take. Even a passing game
receipt needs independent Story Mode confirmation, review of the original
media for any visual claim, and a separate restoration check. The table
below is historical, not a release record.

## What is checked where

"In the game" means the check passed in the last run against the live game recorded in
`mcp/data/verified-1794606036.json` (December 2026), unless the row says otherwise. "Simulator" means only
`node tools\verify.mjs --sim` has exercised it. Rows marked "earlier live runs" come from `tools/verify-live.mjs`
and runs before that record. The record is local: `node tools\verify.mjs` and the `capabilities` tool say what holds
on the machine and build in front of you.

| Capability | Status |
|---|---|
| Pipe protocol 4, status, clock, notify, game log, conditions, parallel waits, jobs and the HUD | In the game |
| Reload through the Auteur pipe | Three successive reloads returned new instances in the same game process. External reloads have a different cleanup path. |
| Natives by name, as entity methods, in batches; refusals visible before dispatch | In the game |
| Spawning vehicles, peds and props; seats; handing a driver the wheel; per-frame holds; an option a spawn call does not have is refused before anything is made | In the game |
| `anim.pair`: two people do one thing together (handshake, hug, …), placed at the distance the clips need, with hand contact measured while it plays | In the game on 1794606036 (December 18), and in three blind trials where the harness measured the hold on its own connection |
| `game.addressed`: which entities a named client's requests have addressed | In the game |
| Teleport and `me.goto` by layer: inside the VCIA terminal, on a floor that holds, the street under its roof, a fall after landing reported, `air` | In the game |
| `world.surfaces`, `world.raycast` (material and entity), `world.interior` | In the game |
| `world.pools` over a whole pool; `world.scan` | In the game |
| `world.listBlips` (the radar's lists) | In the game |
| Stills through the capture helper, HUD text in the picture, HDR tone-mapping, focus through the camera, contact sheets, clips with the game's sound, sound alone | In the game |
| Timeline camera travel (0.028 m worst error, 19 µs/frame), `cam.orbit` (10 s filmed), attachment re-offset without jitter | In the game |
| Timeline cuts, cues, loops, restore, bounds, path avoidance (`timeline.probe` / `avoid`), per-frame controllers, scene state (weather/snapshot/restore) | Simulator (weather read-back by name & restore also verified in the game) |
| Garage: customs, paint by colour, window tint, fitting and removing parts, presets, snapshot and restore | In the game |
| Vehicle dirt | Dispatched only: the game has no getter |
| Assemblies with a hidden vehicle, scaled building pieces and per-instance glass colour | Live checks confirmed seating, material changes and root deletion. In the later acceptance run at `0d1638d` the shell was visible from three angles, its windows turned pink and it stayed with the car while driving. It does not yet look like a car body. The [visual acceptance test](roadmap.md#a-test-that-ties-it-together) remains open. |
| Entity controls (scale, alpha, tint) on a prop, a glass facade and a vehicle, and a lamp's light colour; attach rotation, offset frame, flags and a scaled parent | In the game; the light colour has no getter, so the check shows it in pictures rather than reading it |
| Assembly part changes, clone, hide; refusal of a bad tree; bones | Simulator |
| `ped.speak`: a line the voice has is spoken, one it lacks is declined | In the game |
| Typed native arguments: structs, named buffers, readback, refusal by id | Simulator |
| Inventory grants, ammo readback, drawing on foot, seated refusal, three consecutive grants and swaps with all body slots full | In the game on build 1794606036 |
| `ped.hold`, `ped.calm`, `ped.behavior`, `ped.stop` with read-back | Simulator |
| Names, tags, `world.find`, `state` across scripts | In the game |
| `ext.define` kept for later scripts | In the game on 1794606036 (December 18): a call that changes the game was saved after its own check ran in the game, and a later script found it by that check and used it. A second server process on the same data folder listed and ran the call the first one saved. |
| `world.clear`, `entity.delete` with what stayed | In the game |
| Runtime materials: inspecting shaders, emissive recolour, per-instance glass recolour (`setMaterial`) and restore | In the game |
| Knowledge index: 1,972,337 map placements (`placement`), 1,117 features (runways, cranes, piers), interior rooms, 327/327 vehicle & 5,106 object skeletons | Built from game files |
| Wardrobe (what is worn) | In the game |
| MetaPed inspection and strip, appearance-preserving heal; Looks; body controls | Earlier live runs |
| Script threads and type reflection, script and clip search, native hooks, memory workbench | Earlier live runs |
| `game.routes` command and native discovery | Tested with the game running and closed. Source excerpts depend on the local script index. Search never runs the candidate native. |
| Protagonist switch, suspicion inspector and stealth level | Earlier live runs |
| Scripted ped clips by name, hash or search, playback checks and targeted stop | In the game on 1794606036. Missing dictionary and missing clip tested separately. |
| Authored sequences | Two actors playing at the 0.55 s checkpoint, camera timeline stopped and both actors stopped. A deliberate interruption failed its checkpoint and ran cleanup. Dictionary release can remain unconfirmed. |
| Game anim scenes and engine methods (`scripts.call`, `anim.scene.play`, scene recipes) | In the game on 1794606036 (December 18): a game anim scene played with a bound cast, its state was read through engine methods and it was released; the roles a scene recipe names were compared with the roles bound during playback. Other scenes can need props or mission state this one does not. |
| `hooks.methods` | In the game on 1794606036 (December 18): engine method calls of the running game scripts were counted exactly over a window, matched the calls in their decompiled source, and the watch was removed afterwards. |
| `anim.layer` and `anim.layers` | In the game on 1794606036 (December 18): whole-body, upper-body and arms layers were confirmed by measured bone motion on a male, a female and the player rig, and a halved rate and a start phase of 0.5 were read back through the clip's phase; a human clip asked of an animal rig is answered as unconfirmed with the reason (when an animal is near). Facial layers are not covered. |
| `spatial.box`, `axes`, `points`, `relation` | In the game on 1794606036 |
| `spatial.inShot`, `spatial.inPicture` | In the game on 1794606036 (December 18): a screen box in every view tried, and agreement between projected boxes and pictures (see the first table). |
| `spatial.regions` | In the game on 1794606036 (December 18): the material regions of a car are consistent with its model box, and its glass region is confirmed in the picture (the pixels that change with the window tint lie in the projected region and not in another material's); a building piece's glass pane is confirmed from the side it faces and unconfirmed from the side that does not show it. Regions are boxes per material, not outlines. |
| `place.fit`, `align`, `snap`, `around`, `undo` | In the game on 1794606036: five wall panels shelled a car front, back, left, right and top, all verified (gap 0, overlap at most 0.001 m, rotation error at most 0.05 degrees), and undo restored all five. The fit is between model boxes: a uniform "fit" scale can leave much of a face uncovered, and a top piece stands upright unless `rot` is given |
| `intent.expect`, `correct`, `journal`, `undo`, `place`; `vision.colourIn`, `diff`, `tones` | In the game on 1794606036 (December 18): a panel moved 2 m into place, a turn that fell short reported with what remained, and undo put it back; a check that measures the captured picture failed before the fix, passed after it, and the picture was the same again after undo; a multi-part scene corrected with `keepBest`. Picture checks measure colour and change in a box: sunlit tinted glass renders about 30 degrees of hue warmer than the named colour, so a hue tolerance is part of such a check. They do not judge whether a scene looks right. |
| Blind-trial harness (`tools/bench/blind.mjs`, `compare.mjs`, [bench](bench.md)) | In the game on 1794606036 (December 18, working tree on `fe26dbe`). Every trial runs under its own client name, and checks count only what that client made. Controls for all four tasks: nothing done fails, the reference solution passes, and nothing after cleanup fails again. Fresh-agent trials were run for the street paint, the orbit and the handshake; the results, with calls and time, are in the [benchmark guide](bench.md#results-so-far). The building-car sentence has not been run blind. |

## Limits

- **Vehicle paint.** The game has no free RGB paint: a colour is matched to the nearest paint of the game's catalogue
  for that layer, and the answer says which paint and how far off it is.
- **Window tint.** The game's tints carry no colour value: their colour and darkness are what their names say
  ("Pink", "20% Black"), and a requested colour is matched to those.
- **Speech.** Only the game's recorded lines can be played, by hash. Whether the voice accepted the line and is
  speaking is read back; which line was said is not (`capture.sound()` records it). Text of your own cannot be
  spoken.
- **A dialog or the pause menu stops everything.** A modal dialog of the game (for example "Couldn't autosave") or
  the pause menu stops its script thread, so nothing is served until it is dismissed. `status` says the game is
  running but not answering and shows a picture of its window.
- **Settings with no getter.** An object's scale is confirmed only when a probe from above can measure it; a light
  colour and shader vectors (`appearance({ lights, material })`) cannot be read back at all. Such settings answer
  `confirmed: null` and the whole answer is `partial`. Scale works on objects only and must stay under 2 (from 2 up a
  prop vanishes). `appearance` itself does not recolour glass; use `entity.setMaterial({ shader: "glass", color })`
  instead, which clones the model's shader group per instance and swaps in the nearest game colour swatch (opaque, not
  arbitrary RGB; models that cannot be cloned fall back to shared scope and say so).
- **Hidden vehicles.** A player sitting in a vehicle made invisible stays visible, sitting in the air.
- **Inventory.** The game chooses which item leaves a full slot. Auteur checks the carried set after a swap.
  Swimming blocks drawing, and a seated player cannot draw a long gun. A successful grant in those conditions
  can report `partial` with the carry and ammo readbacks and the reason the item stayed holstered.
- **Blips.** A blip's sprite and the entity it follows cannot be read on this build; blips outside the radar's lists,
  `world.blips.add` ones among them, are not listed by the game.
- **Ped tasks.** Keeping a task, resisting knockdown, combat ability and target loss have no getter: those parts are
  named as unconfirmed and the answer is `partial` at best.
- **Animation.** A verified start means the requested clip was playing at a later frame. The same pool clip
  continued on the player but ended early on a spawned NPC. Use `checkAt` and inspect the picture. The tested
  task uses one flag combination. Other rigs, props, facial layers and mission setup can require more.
  Use `anim.sequence` for your own timeline and `anim.scene.play` for an engine-owned scene.
- Goal reading uses field names, units, catalog vocabulary and a small English grammar. Ambiguous origins show
  candidate IDs; a partial query names its gaps. Repeated bounds, alternatives, secondary rankings and arbitrary
  descriptions can require a hand-written query. `node tools/check-help.mjs` compares what help prints with what
  running its query returns.
- Models are never loaded in bulk to measure them. Seat slots can include unusable seats.
- Arrival points come from the game's files; that a portal's bottom is walkable floor on the outside, and that an
  `opening` is a doorway and not a tall window, is not yet proven for every place (see [knowledge.md](knowledge.md)).
- Driving checks speed, with one retry for a stalled car if the driver is still seated and the vehicle is intact.
  Speed does not prove a route exists: check arrival separately. A plane near the ground is lifted 900 m before
  handoff. The live checks confirmed a boat and helicopter each closed at least 25 m toward a waypoint,
  with altitude gain for the helicopter. They do not test docking or landing.
- The verification file records successful invocations inside passing checks. Some operations confirm only a return
  shape or dispatch. `check` and `expect` should assert the particular outcome requested.
- Shop items and engine weapon definitions stay separate. The catalog names fewer ped models than the game has, and
  gives clothing no readable category.
- Nothing in the game switches the addon off: it serves any local client while the game runs. Take `Auteur.asi` out
  of the mods folder to stop it.
- Stopping a script cancels its parked requests. It cannot undo completed actions or interrupt a single native call.
  Independent game jobs continue until their own deadline, condition or stop; a timeline ends with the connection
  that started it. A JavaScript loop that blocks the worker
  can force a thread restart and end other routines.
