# Join two virtual gait phrases without sliding planted feet

A performer walks into a pause, but the outgoing and incoming
body tracks were authored at different marks or stage yaw.
Crossfading the positions directly can slide the planted foot,
or exchange one supporting foot for another without a matching
step. `gaitJoin.plan` registers the incoming phrase using one
shared sole, then checks what each foot is doing through the
whole overlap. These are authored foot proxies, not observed
contacts or playable clips.

```js
const pivot=(t,x,z=1)=>[t,[x,.14,z],0];
const before={
  durationMs:1200,body:[pivot(0,-.45),pivot(1200,.22)],
  left:{keys:[[0,[0,0,0],0],[1200,[0,0,0],0]],holds:[[0,1200]]},
  right:{keys:[[0,[-.45,.3,.06],0],[1200,[.4,.3,.08],0]],holds:[]}
};
const A=([t,[x,y,z],yaw])=>[t,[3-y,2+x,z],yaw+90];
const after={
  durationMs:1100,body:[pivot(0,-.16),pivot(1100,.4)].map(A),
  left:{keys:[[0,[0,0,0],0],[1100,[0,0,0],0]].map(A),holds:[[0,1100]]},
  right:{keys:[[0,[-.1,.3,.16],0],[1100,[.48,.3,0],0]].map(A),holds:[]}
};
const p=gaitJoin.plan({before,after,joins:[{id:"settle",outMs:600,inMs:150,blendMs:450}]});
if(p.state!=="planned")return p;
return {registration:p.registration,inside:gaitJoin.at(p,825)};
```

The two imaginary phrases are rotated 90° apart. The selected
overlap carries the left sole on the same mark while blending
the position of the moving right sole and the modeled pelvis.

## Author two phrases and candidate overlaps

- Each phrase has 100–15000 integer `durationMs`, a `body`
  track and `left,right:{keys,holds}`. Each pose track
  needs 2–18 keys `[atMs,[x,y,z],yawDeg]`, strictly ordered
  at least 20 ms apart, covering zero through the phrase end.
  Coordinates are authored metres within ±250; yaw is explicitly
  unwrapped degrees within ±1080. Position and yaw interpolate
  linearly between keys within a source phrase.
- Foot `holds:[[fromMs,toMs],...]` are at most eight
  non-overlapping intervals per foot, each at least 30 ms.
  A declared stationary sole must actually be stationary in
  the source path, checked at every intersected key and hold
  edge. Outside an authored hold the tool doesn't infer support.
  These intervals are half-open, except that a final exact pose
  may still show the ending plant. Neither a hold nor registration
  implies a real floor or a captured foot strike.
- Offer 1–12 `joins` with `id,outMs,inMs,blendMs`. The two
  starting coordinates can differ, but both sources advance at
  the same rate through the 60–5000 ms overlap. IDs are distinct
  short names: letters first, then letters, numbers, underscores
  or dashes. The output preserves the outgoing phrase before
  `outMs`, blends for `blendMs`, then follows the registered
  incoming phrase from `inMs + blendMs`. It doesn't stretch
  either source internally.

## Require the same support, not just nearby foot positions

The planner anchors the incoming phrase at a common planted
foot in the first overlap interval, using a yaw rotation and XYZ
translation. It checks every partition formed by source keys and
hold boundaries. Each overlap partition must have the **same
nonempty set of planted feet** in both phrases. Registered planted
position and unwrapped yaw must match at both ends within only
a 0.000001 numeric tolerance (metres and degrees, respectively).
A second foot in double support can't be averaged, and a
360° difference on a declared plant is not a continuous
unwrapped match. Match the modeling branches deliberately.

`maxRootDeltaM` (0–5, default .45) and
`maxRootYawDeltaDeg` (0–180, default 65) limit how far apart the
registered body paths are, continuously throughout the overlap.
Set actual shape limits separately. The crossfade uses a quintic
weight between the two supplied paths; it has zero first and
second weight derivatives at the overlap boundaries. This does
not smooth the source paths' existing velocity jumps at their keys.

The overlap screens `maxFootSpeedMps` (0.1–20, default 5)
and `maxBodySpeedMps` (0.1–20, default 4) using the derivative
of the blended model. Conservative interval bounds distinguish
a known speed violation from an unresolved precision cap.
`maxDepth` (1–10, default 7) controls refinement. These bounds
apply to the overlap and XYZ motion only, not other source
phases, yaw rate, joint limits, force or gait balance.

The first compatible join is selected. `gaitJoin.at(p,atMs)`
scrubs body and sole positions in the original successful result,
including whether each sole is **modeled** as planted. The
`support` windows in the plan are relative to the overlap
start, while scrub time is relative to the output take.
Keep source paths distinct from the chosen display result.

There is no physical ground, mesh, stepping rig, limb collision,
load transfer, visual confirmation, animation dispatch or real
contact evidence. Review the actual take separately. For initial
authored sole marks see [gait planning](gait-design.md); it does
not automatically supply the complete body and foot traces this
splice needs.
