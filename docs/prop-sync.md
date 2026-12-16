# Stage moving props through shared space

Use `propSync.plan` when two finished prop tracks are individually
useful but conflict when started together. For example, a sign swings
on one side of the set while a parcel passes underneath, or a cart
needs to wait for a moving display to clear a crossing. This is a
draft on upright **or tilted** supplied boxes, not a way to control
objects or check the actual map.

Two invented tracks cross at the same height here. The gold prop
needs to wait two seconds with these dimensions and start choices:

```js
const box = {min:[-.4,-.4,-.3],max:[.4,.4,.3]};
const tracks = {
  red:{box,starts:[0],keys:[{at:0,pos:[-3,0,1]},{at:6,pos:[3,0,1]}]},
  gold:{box,starts:[0,.5,1.5,2],keys:[{at:0,pos:[0,-3,1]},{at:6,pos:[0,3,1]}]},
};
const p = propSync.plan({tracks});
if (p.state !== "planned") return p;
return {start:p.starts, midpoint:propSync.at(p,5)};
```

A 1.5-second delay is still too short: the two moving boxes lose the
clearance margin briefly between their authored keys. Lifting one track
above the other can make a simultaneous start fit this geometric model.

## Describe the actual draft you mean

- Give 2–5 named props, each with a model-local `box:{min,max}`
  expressed in metres at its intended scale. The pivot can be off-centre.
  Each track has 2–10 `keys` with `at` seconds, starting at zero
  and advancing at least .025 s, finishing by 20 s. A pose is world
  `pos:[x,y,z]` and optional order-2 `rotDeg:[pitch,roll,yaw]`
  (default all zero). Tracks move on straight pivot segments and
  interpolate the shortest change in **each Euler component**, using
  the negative direction for an exact 180° tie. This is not a spline,
  quaternions, motion easing, a hinge arc or an animation clip.
- A track may list 1–6 `starts` (0–20 s, default `[0]`). Give up
  to 4,096 total joint choices. Props hold their **first** pose before
  starting and their **last** pose for the rest of the take: a parked
  prop still occupies space. Optional `deadlineS` (default 40) caps
  the shared duration. Up to eight named static `obstacles` provide
  `{box,pos,rotDeg?}` in world coordinates, on the same footing as
  the other supplied geometry.
- For an upright [stage motion draft](stage-motion.md), copy its
  `plan.tracks.role` keys as `{at,pos,rotDeg:rot}` and supply the
  actual modeled box separately. That keeps its authored holds.
  This tool cannot inherit a take's cleanup or timings. For a curve
  or a score with a different interpolation, author a new set of
  sufficiently placed keys. Do not copy its endpoints and claim these
  cuts preserve the true motion between them.

## Read the evidence, including the gaps in proof

1. **Translations.** At the union of both tracks' key times, check
   each full time interval. For constant orientation, each separating
   axis gives the time band when the boxes cannot clear the declared
   margin along it. Intersect the bands to find an interior conflict,
   even when both endpoint positions clear. For a moving pair,
   `relativeStarts` in the diagnostic normalizes the earlier start
   to zero; its witness times use that same pair clock.
2. **Rotations.** Freeze each orientation at the interval midpoint
   while retaining the two linear translations. Bound how far each
   rotated model point can differ from that frozen orientation,
   accounting separately for the rotation of each Euler component
   and the farthest corner from the true pivot. If the moving frozen
   boxes clear the expanded margin, the method proves that full
   rotation interval in this model. Otherwise it checks exact poses
   for a counterexample and subdivides. Resolution or
   `rotationBudget` (default 3,500 interval splits) can leave a
   turn **unresolved**, never treated as proven.
3. **Choose and compare.** The solver considers only the supplied
   finite starts and checks fixed obstacles as well as every pair.
   **`planned`** uses only proven intervals and chooses the shortest
   duration, then the least sum of start delays. `fastestProved:false`
   means an unresolved faster timing still exists. **`blocked`**
   means every offered schedule contradicts its deadline or modeled
   clearance. **`unresolved`** means no fully checked schedule was
   found but one remains possible.

`clearanceM` (default .03 m) is a conservative separating-axis
margin, not exact Euclidean distance for edge/corner gaps. Any result
concerns only the supplied boxes and motions. No object is spawned,
moved or removed. No floor contact, attachment, real collision or
visual result is established.

Keep the original plan. `propSync.at(p, atS)` yields all synchronized
pivots, rotations and `waiting/moving/parked` labels on the take clock.
For an offline [proxy playblast](proxy-playblast.md), use one result's
`boxes` as base geometry and the `pos,rotDeg` of each scrubbed result as
the later frame poses. Independently inspect actual game geometry and
footage later; a good mathematical model isn't a validated take.

`node --test tools/tests/prop-sync.test.mjs` uses analytical crossing
intervals, vertical separation, parked obstruction, a pitching
midpoint conflict, proof-budget cases and real disconnected MCP
stage-score conversion → synchronized proxy PNG with zero game traffic.
