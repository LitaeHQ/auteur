# Give a performer time to settle on a mark

A stage path can be collision-free on paper and still arrive
with a sharp start, stop or direction change. `bodyEase.plan`
chooses timings for an **authored virtual pivot** and generates a
smooth translation/yaw curve. It is not a walking animation,
navigation controller, or game dispatch.

```js
const p=bodyEase.plan({
  durationMs:3100,stepMs:100,
  marks:[
    {id:"start",pos:[0,0,1],window:[0,0]},
    {id:"pause",pos:[.9,0,1],window:[700,1600],preferMs:900,holdMs:200},
    {id:"end",pos:[1.8,0,1],window:[2800,3000]}
  ],
  limits:{speedMps:2,accelMps2:6,jerkMps3:35}
});
if(p.state!=="planned")return p;
return {marks:p.chosen,pause:bodyEase.at(p,1300),curves:bodyEase.curves(p,0,2)};
```

With those invented marks the preferred 900 ms pause would
require too abrupt a motion. The first compatible arrival is
1200 ms, with a genuine 200 ms authored hold. This is a geometric
draft; nothing actually stopped at that place.

## Choose a whole slate with explicit moments of rest

- Give 2–12 named `marks` with world XYZ `pos` in metres
  (±250) and optional unwrapped `yawDeg` (±1080, default 0).
  The 150–30000 ms take begins at a fixed first `window:[0,0]`.
  Every later `window:[earliest,latest]` is inclusive. Use
  a distinct short name per mark (letter first, then letters,
  digits, underscores or dashes, at most 24 characters).
- Candidate arrivals start at earliest and repeat by `stepMs`
  (25–500, default 100). The latest point is included even if
  off-grid. At most sixteen arrival candidates per mark.
  `preferMs` sets the target arrival (otherwise rounded window
  center). The solver does not move your named positions.
- Supply optional `holdMs` at a mark; the whole hold happens
  before the following move. The end mark holds until the
  take ends. The first mark, the last mark and any explicit
  dwell require zero tangent. Intermediate moving marks may
  offer 1–4 tangent options `[vx,vy,vz,yawRate]` in metres
  per second and degrees per second, defaulting to zero.
  Both legs at an intermediate mark use the same selected
  tangent. Each moving span must have at least 25 ms.
- The quintic curves match arrival position and velocity and
  have zero acceleration on both sides of each authored
  mark. Pose, velocity and acceleration are continuous,
  including joins into rests. Jerk is bounded on each leg but
  may jump across a join. Yaw is deliberately unwrapped: 350
  to 440 is a +90° move, not an automatic shortest-arc choice.

## Read the continuous bounds rather than trusting keyframes

`limits` can set `speedMps`, `accelMps2` and `jerkMps3`
(defaults 3, 8 and 60), and clear separate yaw bounds
`yawRateDegPerS`, `yawAccelDegPerS2`, `yawJerkDegPerS3`
(defaults 160, 480 and 3800). Translation constraints use vector
magnitude, not per-axis limits. Optional `chordDeviationM`
(0–30) limits distance from the finite straight chord between
the two marks. It is not geometric clearance from scene items.

Derivative curves are themselves Beziers. Their control-vector
hulls give conservative vector magnitude bounds. The solver
bisects intervals with loose hulls and tests actual interior
points for contradictions. The chord capsule is convex, so
control points inside it certify the whole subcurve. If the
configured `maxDepth` (1–10, default 7) still can't certify a
span, it is inconclusive, not a secretly admitted leg. The
global `maxWork` cap returns no curve on budget exhaustion.

The chosen slate minimizes summed deviation from preferred
times, then authored tangent-choice ranks among certified
paths. `objectiveProven:false` means an uncertified path
could be cheaper, not that any leg of the selected path is
uncertified. Equal-cost solutions need not be unique. A
blocked or unproven slate reports representative edge reasons,
rather than pretending to diagnose every rejected schedule.

## Reuse the authored curve, not a fabricated take

Keep the original plan in the same **run**. `bodyEase.at(p,ms)`
returns pivot, yaw and derivatives; use `"left"` or `"right"`
at a join to see the one-sided jerk. `bodyEase.curves(p,offset,limit)`
pages six Bezier controls [x,y,z,yawDeg] per segment with exact
integer boundary times. Evaluate the quintic on linear time
`u = (ms-fromMs)/(toMs-fromMs)`; do not treat controls as
uniform playback keys. Preserve the unrounded geometry or the
author's original inputs if you need to transfer it to another tool.

No actor, camera, contact, collision, nav mesh, actual acceleration,
visibility, engine performer or gameplay result is measured.
Even a model with feasible pacing may not be playable as an
available animation. Diagnose runtime evidence separately.
