# Animate props on a different set

Use **run** to build a small prop score. The directions are local to the set:
right, forward and up in metres, with positive yaw turning left from the set's
heading. This example slides and turns one prop, then raises it. Its twin does
not move. Here, coordinates are invented for an **offline** rehearsal.

```js
const props = {
  sign: { model:"mint_am_junction_box", offset:[0,0,0], radiusM:1 },
  twin: { model:"mint_am_junction_box", offset:[0,3,0], radiusM:1 },
};
const beats = [
  { poses:{ sign:{offset:[2,0,0],yawDeg:45}, twin:{offset:[0,3,0]} } },
  { poses:{ sign:{offset:[2,0,1],yawDeg:-45}, twin:{offset:[0,3,0]} } },
];
const score = { origin:[10,20,2], headingDeg:0, props, beats };
const a = stage.motionPlan(score);
const b = stage.motionPlan({...score, origin:[50,60,2], headingDeg:90});
return {a:a.moves, b:b.moves, executable:b.ok, executed:b.executed};
```

The same two-metre slide is now along a different world axis. That is a plan,
not evidence that the game loaded, moved, or rendered either prop.

A score has one to three exact model names or keys, and one to six beats. Each
beat supplies a new **absolute stage-local** pose for every role. Omitting
`yawDeg` means zero relative to the stage, not “keep the previous turn.” Turns
use the shortest yaw path; props stay upright. Movement defaults to 0.75 seconds
and each endpoint holds for one second before the next beat. Include
`moveS` (0.4–3) and `holdS` (0.8–2) to adjust that rhythm, up to 15 seconds
including all holds. The plan checks swept horizontal pivot circles between props
and against optional world-space `keepOut: [{pos,radiusM}]` circles. It does
not check walls, roads, floor support, map collision or rendered clearance.

## Rehearse on an empty set

Only use this in a designated, offline Story Mode test save while you have
sole control. Confirm an empty, already loaded volume off the road. Replace the
example origin and heading with the actual set and inspect the planned route;
do not suspend props over traffic, crowds or a doorway. Only supply known,
small, ordinary object models. Exact models can still fail to stream. Give
each prop a generous radius around its **pivot**, including its height and
asymmetric extents. A declared radius that does not contain its model box
stops the take. Keep the player on foot, the entire marked stage at least two
metres away, and the origin within 25 metres. No camera or job may be active.
Immediately before spawning, the take reads the actual player ID and position
together, rather than trusting a previous scene's player handle. If the
character changed, refresh with `await me.ref()`, recheck the set, and retry.

When the plan is sound and the area is clear, run the same code defining
`score` with this last line instead:

```js
return await stage.motionTake(score, {confirmClearStage:true});
```

The take never accepts existing entity handles. It spawns new props by exact
model, checks their identity and makes them non-colliding before motion.
Freezing is requested but not taken as evidence; the readback has to show
the props at the expected poses. A single timeline drives the props without
moving the player or borrowing the camera. Each hold has an independent
read of existence, collision state, position and rotation, bracketed by
advancing timeline status inside that hold. The code checks position to
0.15 m and yaw and level to 3°. A missed hold is not guessed or retried.
A failed sample stops the owned timeline when its exact ID is known.
This is sampling, not proof of every frame, and the later beats have
already been scheduled; a failed check isn't an atomic per-beat interlock.

After the stop, check `cleanup.baselineRestored` (within 0.08 m and 2° of the
**measured** starting poses), `cleanup.removed`, `cleanup.cameraIdle` and
`cleanup.ok`. The stage returns to empty, not the last keyframe. Loss of
a start or stop receipt can leave temporary props behind: stop testing and
inspect the isolated session. Do not delete matching model names, clear the
world or stop another client's resources. An incomplete cleanup blocks
another take in that game/addon session within the same MCP worker.

## What has been tested

`node --test tools/tests/stage-motion.test.mjs` exercises the real MCP stdio
offline plan and the take against synthetic replies. It checks rebasing,
an unchanged twin, a missing turn even when translation succeeds, a forged
or changed identity, missed timing, missed restoration, and uncertain
cleanup. It does not exercise the actual addon, the Windows simulator, or
Story Mode. No visual result is inferred: `visualConfirmed` is always null.
For a future in-game check, run the same score on two genuinely clear sets
rotated 90° apart, keep a fixed-view clip from each, and confirm the visible
slide, turn and lift and unchanged twin independently of the readbacks.
