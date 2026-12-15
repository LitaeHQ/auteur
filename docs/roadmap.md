# Where Auteur is going

An agent should be able to take a sentence, direct the game, see what happened and refine the result.
Common requests should take one short script. For a request nobody anticipated, the agent should be able
to discover the relevant game systems, combine them in JavaScript and save a useful new command for next time.
Keep that path open even when there is no dedicated command.

## What to build next

1. **General-purpose engine access.** Play named clips, coordinate actors and direct scenes alongside
   cameras, props and world state. Expose deeper game systems through searchable calls with examples,
   argument types, checks and cleanup. For a missing trigger, show the closest usable routes and say
   exactly what each can achieve. Keep engine-owned scenes distinct from sequences authored in Auteur.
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

Start with that sentence and a clean session. The agent should find suitable pieces, fit them around
the vehicle, recolour the windows and inspect the result from several angles. Drive, turn and film it.
The shell should be visible, recognisable and move with the car. The windows should read as pink.
Check that a second instance keeps its original materials, then remove the assembly and restore the camera.

Save pictures before and after corrections, the script and the measurements. A valid seat and material
readback are useful evidence, but neither proves the car looks right. Repeat with new requests that
exercise different systems. Track current evidence separately in [status](status.md).
