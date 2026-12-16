# Where Auteur is going

An agent should be able to take a sentence, direct the game, see what happened and refine the result.
Common requests should take one short script. For a request nobody anticipated, the agent should be able
to discover the relevant game systems, combine them in JavaScript and save a useful new command for next time.
Keep that path open even when there is no dedicated command.

## What works today

On build `1794606036`, an agent can [find and play a clip](language.md#animation-and-directing-actors-animation),
direct actors alongside a camera timeline and check whether each actor is still playing at a chosen time.
The [engine discovery tools](language.md#the-games-natives-scripts-and-memory-speech-core) connect a request
to commands, native signatures and game code. [Status and limits](status.md) records the live evidence.

## What to build next

1. **General-purpose engine access.** Validate how the game binds actors to an engine-owned AnimScene,
   starts it and releases it. Test interrupted playback, different rigs and animation layers. For each
   new system, expose searchable calls with argument types, examples, outcome checks and cleanup.
   When a trigger is unavailable, show what the closest supported route can achieve.
2. **Spatial and visual reasoning.** Give the agent dimensions, local axes, pivots, attachment points,
   material regions and visibility from the camera. It should be able to fit a window to a wall and
   tell whether either is in shot.
3. **Autonomous correction.** Compare the intended result with game readbacks and pictures. Identify
   the failed part, adjust it, then check again within a time budget. Preserve a way to undo changes
   and report what still looks wrong.
4. **Agent efficiency.** Give fresh agents unfamiliar requests without hints or previous solutions.
   Record time to first useful action, total time, calls, retries, interventions and final outcome.
   Compare the same tasks across builds. Keep rehearsed replays separate from blind trials.

## A test that ties it together

> Make a drivable car out of scaled-down buildings with pink windows.

The current replay confirmed seating, material changes and cleanup. The captured view showed the seated
player without a visible building shell. The visual test remains open.

Start with that sentence and a clean session. The agent should find suitable pieces, fit them around
the vehicle, recolour the windows and inspect the result from several angles. Drive, turn and film it.
The shell should be visible, recognisable and move with the car. The windows should read as pink.
Check that a second instance keeps its original materials, then remove the assembly and restore the camera.

Save pictures before and after corrections, the script and the measurements. A valid seat and material
readback are useful evidence, but neither proves the car looks right. Repeat with new requests that
exercise different systems. Track current evidence separately in [status](status.md).
