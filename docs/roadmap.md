# Where Auteur is going

An agent should be able to take a sentence, direct the game, see what happened and refine the result.
Common requests should take one short script. For a request nobody anticipated, the agent should be able
to discover the relevant game systems, combine them in JavaScript and save a useful new command for next time.
Keep that path open even when there is no dedicated command.

## What works today

On build `1794606036`, an agent can [find and play a clip](language.md#animation-and-directing-actors-animation),
direct actors alongside a camera timeline and check whether each actor is still playing at a chosen time.
The [engine discovery tools](language.md#the-games-natives-scripts-and-memory-speech-core) connect a request
to commands, native signatures and game code. Each of the four items below now has a first implementation.
[Status and limits](status.md) records the evidence for each.

## What to build next

The four items this list held were built and shown in the game on build `1794606036` on December 18
([status](status.md) has the evidence for each). What each still leaves open:

1. **Engine access.** Method observation counts the calls of running scripts exactly and is removed cleanly;
   scene recipes are compared with the roles bound during playback; body layers are confirmed by measured bone
   motion per rig. Open: scenes that need props or mission state, facial layers, and a second game build.
2. **Spatial reasoning.** Projected boxes agree with pictures from outside, close up and inside a model, and
   material regions are confirmed against the pixels that change. Open: regions are boxes per material, not
   outlines, and occlusion is probed at points, not across the mesh.
3. **Correction.** The [correction loop](language.md#checking-the-result-and-fixing-what-is-wrong-correct)
   corrected a multi-part scene with checks that measure the captured picture, kept the best round and
   restored the scene and the picture on undo. Open: a check can measure colour and change in a box; whether a
   scene looks right is still a person's call.
4. **Agent efficiency.** The [trial tasks](bench.md) have positive and negative controls, every trial runs
   under its own client name, and fresh agents were given the sentences ([results](bench.md#results-so-far)).
   Open: more tasks and more runs per task, other models, and trials after each change to the language.

## A test that ties it together

> Make a drivable car out of scaled-down buildings with pink windows.

An earlier replay confirmed seating, material changes and cleanup, but its captured view showed no building
shell. The acceptance script then passed all seven mechanical stages live at `0d1638d`:

- **The shell.** It was visible from three angles, its windows turned pink, and it stayed with the car through
  a 53 m drive and a 30° turn.
- **The twin.** It kept its original glass.
- **Cleanup.** Nothing was left behind.

The result still does not look like a car made of buildings. The pieces read as a cage of shopfront
frames, they cover only about 40% of each side, and the roof piece stands upright. That run is
`pending_visual_review`, not a visual pass, and the visual test remains open. See the
[release notes](release-notes.md#visually-pending-the-building-car).

The [acceptance script](../tools/acceptance/car-from-buildings.mjs) exercises a fixed set of assets.
Its mechanical checks cover placement, shell framing from three angles, attachment, movement and turning,
part drift relative to the car, material isolation and cleanup. A mechanically successful run remains
`pending_visual_review`: open the report’s stills and driving clip to verify the shell and visible pink windows.
Run `node tools/acceptance/car-from-buildings.mjs --dry` to validate all stages without the game.
A live run exits 1 on failure and 3 when incomplete or waiting for visual review.
The visual review is pending. The shorter blind trial asks for a building car and has a different scope.

Start with that sentence and a clean session. The agent should find suitable pieces, fit them around
the vehicle, recolour the windows and inspect the result from several angles. Drive, turn and film it.
The shell should be visible, recognisable and move with the car. The windows should read as pink.
Check that a second instance keeps its original materials, then remove the assembly and restore the camera.

Save pictures before and after corrections, the script and the measurements. A valid seat and material
readback are useful evidence, but neither proves the car looks right. Repeat with new requests that
exercise different systems. Track current evidence separately in [status](status.md).
