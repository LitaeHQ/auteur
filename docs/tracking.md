# Design a tracking shot for moving subjects

Use `tracking.plan` when the cast or a prop moves during the shot. Use
[dolly.plan](dolly.md) for a moving camera looking at stationary boxes and
[stage.fixedViewPlan](stage-fixed-view.md) for a locked viewpoint. Those are
different requirements. Framing a van at both ends of a turn says nothing
about whether the camera's straight interpolation passes too close halfway.

```js
const shot = tracking.plan({
  lead:"van",
  boxes:{
    van:{min:[-1,-1,0],max:[1,1,2]},
    actor:{min:[-.4,-.4,0],max:[.4,.4,1.8]}
  },
  keys:[
    {at:0,poses:{van:{pos:[0,0,0],yawDeg:0},actor:{pos:[1.5,0,0],yawDeg:0}}},
    {at:2,poses:{van:{pos:[0,4,0],yawDeg:0},actor:{pos:[4.5,4,0],yawDeg:0}}}
  ],
  offsets:[[0,-7,3]],
  lenses:[30,65],
  preferredFov:30,
  maxZoomDegSec:0
});
return shot.state === "planned" ? {
  choices:shot.choices,
  sample:tracking.frame(shot,1),
  segments:shot.segments
} : shot.blocked;
```

The shot chooses 65° at both ends. The narrow opening works on its own, but
there is no legal zoom from it when the two subjects spread apart. An author
can try a different camera offset, add a station near a turn, relax a
composition constraint, or slow down the shot. Do not silently drop a
subject or declare a good-looking keyframe to be a whole shot.

## Inputs and outputs

- **Moving subjects:** 1–4 named upright boxes, each with model-local
  `min/max` in metres around its pivot. Use the actual geometry when known;
  these inputs are scaled layout bounds if already measured at the desired
  scale. The solver neither guesses the mesh nor applies an extra scale.
  Role names are local drafting labels, not entity handles.
- **Stations:** 2–12 shared timestamps, starting at zero, increasing by
  at least 0.05 s and finishing by 30 s. Each station gives absolute world
  `pos` and upright `yawDeg` for every role. Between stations, pivot
  position moves linearly and heading takes the shortest turn, using -180°
  for a half turn. Extra stations can encode a curved turn or a deliberate
  long rotation. This is a declared blocking model, not locomotion or an
  animation prediction. For a stage motion plan, use its `start` plus
  each move's `arrivalS`, `untilS` and `poses` as relative time stations.
- **Camera candidates:** try 1–8 `offsets` in the lead's upright
  `[right,forward,up]` axes, and 1–5 `lenses` from 10–130° vertical FOV.
  The camera aims at the mean of the box centres **at each station** and
  interpolates the aim point and camera position in world metres. There is
  no spline or easing, no runtime target tracking, and no continuous
  screen-arrangement or acceleration constraint. A direction change can
  still feel abrupt even with moderate sampled turn speed.
- **Bounds:** all box corners must fit within `margin` and each projected
  height must fall between `minHeight` and `maxHeight` of the frame.
  Set `aspect` to the intended image width/height. The algorithm also tests
  `maxSpeedMps`, `maxTurnDegSec`, and `maxZoomDegSec`. Optional
  `keepOut:[{min,max}]` are **world-axis-aligned camera obstacles**.
  The full linear camera segment is tested against those boxes inflated
  along each axis by `cameraRadiusM`. This is not a map probe, a subject
  collision check or an occlusion test.
- **Sample budget:** default 24 samples/s, minimum four intervals per leg,
  at most 360 intervals for the whole plan. The solver checks positions,
  intermediate corners, and pan rates on that grid, plus exact linear
  camera speed, zoom rate, and the closest the horizontal aim comes to
  coincidence. It does not certify peaks or framing between grid samples.
  Scrub any timestamp with `tracking.frame` using the original result in
  the same run. This returns the full unclipped projected rectangles or a
  direct counterexample at that time, not pixels.
- **Review:** `candidateCounts` are individual station choices;
  `reachableCounts` are choices reachable from the first station.
  `choices[{offset,lens}]` use zero-based input indices. A blocked report
  names the first station or transition the planner could not reach, reason
  counts, and one concrete witness (not necessarily every failure's cause).
  Planning failure applies to this finite set of candidates, not to all
  possible camera paths.

The returned `sequence` contains an ordinary linear camera-only track
for later independent review. It does not start playback or acquire a
lease. Before using a candidate, check the actual stage and camera trajectory
with the appropriate [camera tools](directing.md), separately verify the
subjects' measured movement, and inspect fresh footage. The returned
`worldClearance`, `visibility` and `semanticVerdict` are always null.

Regression: `node --test tools/tests/tracking.test.mjs` covers the global lens
choice, a bad intermediate frame despite valid endpoints, an exact supplied
keep-out crossing, and the real offline MCP entry point using a prop score
with zero game traffic. It does not validate any camera in the game.
