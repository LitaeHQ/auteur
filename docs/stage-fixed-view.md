# Plan a fixed shot for a prop score

Use a fixed viewpoint when you need to tell whether a sign moved or the camera
moved. [`stage.motionPlan`](stage-motion.md) plans the prop motion.
`stage.fixedViewPlan` keeps the same camera relative to the set when you move
that score to a second location or turn the set.

Run this example with the game closed. The origins are invented.

```js
const score = {
  props: {
    sign: {model:"mint_am_junction_box", offset:[0,0,0], radiusM:1},
    twin: {model:"mint_am_junction_box", offset:[0,3,0], radiusM:1},
  },
  beats: [
    {poses:{sign:{offset:[2,0,0],yawDeg:45},twin:{offset:[0,3,0]}}},
    {poses:{sign:{offset:[2,0,1],yawDeg:-45},twin:{offset:[0,3,0]}}},
  ],
};
const view = {offset:[2,-6,3],yawDeg:-15,pitchDeg:-12,fovDeg:52};
const sets = {
  first:  {origin:[10,0,2]},
  turned: {origin:[40,50,5],headingDeg:90},
};
const p = stage.fixedViewPlan({score,view,sets});
return {startingCamera:p.sets.first.camera,turnedCamera:p.sets.turned.camera,
  landedBeat:p.sets.turned.windows[1],executed:p.executed};
```

The camera offset is right, forward and up from the set origin, in metres
(1–20 m total). Yaw is relative to the set, positive to the left (±180°).
Pitch is up-positive (±60°); roll stays zero. Give a vertical FOV of
15–115°. The camera keeps its pitch and lens through the rotation. The
example's two-metre slide is now along a different world axis and both
props are still the same distance from the intended lens as on the first set.

Supply one or two set names. Omit `headingDeg` for north or specify it in
degrees. Each set can have its own world-space `keepOut: [{pos,radiusM}]`.
A circle conflict on one set does not vanish because the other set is
clear of its declared circles. A blocked set has no observation windows.
No test of the actual map or sightline is performed.

## What independent proof would look like

The schedule adds a 1.25-second **starting hold before motion** and shifts
the original prop beats by that time. The camera pose is constant in each
set. Every hold lists the unchanging prop marks and three non-overlapping
windows on the same playing timeline:

- **`openS`:** read the timeline's exact ID and advancing playhead; check
  its camera lease, then independently read the rendering camera's
  position, orientation and vertical lens.
- **`observeS`:** read the same trial-owned props' actual positions and
  orientations. A stationary control must remain on its mark. Any
  eventual frame intended to show the beat belongs inside this window
  and has to be fresh, overlay-free and from the same window and camera.
- **`closeS`:** re-read camera identity, owner, pose, lens and increasing
  playhead. If those readings do not bracket the observation, the hold
  was not verified. Nothing after the timeline restores the props
  counts as a hold sample.

For a future take, cleanup would independently verify the camera is idle,
the props returned to their measured starting poses, and only the
confirmed trial-owned props were removed. The plan does not run cleanup.

This API does not acquire a camera, take pictures, spawn props or play
anything. The result is **not** input to `stage.motionTake` or to the
timeline. Pixels, lines of sight and uninterrupted camera stability are
not established by the schedule. `executed` is always false and
`visualConfirmed` is always null.

Portable checks: `node --test tools/tests/stage-fixed-view.test.mjs`.
They include the normal MCP stdio server with no addon connection.
