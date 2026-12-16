# Shift weight before a performer lifts a foot

A virtual performer can reach a floor mark and still look as though
they would tip over. When scripting a settle, reach or handoff, use
`stance.plan` to compare a few authored center-of-mass (COM) paths
against changing footholds. It tests a **level, constant-height**
geometric dynamics model. It doesn't acquire an avatar rig, choose a
walking animation or report actual balance.

```js
const contacts=[{foot:"left",fromMs:0,toMs:2000,center:[-.19,0],half:[.105,.18]},{foot:"right",fromMs:0,toMs:3100,center:[.19,0],half:[.105,.18]}];
const path=(id,start)=>({id,keys:[[0,[-.19,0]],[start,[-.19,0]],[start+1600,[.19,0]],[3100,[.19,0]]]});
const p=stance.plan({durationMs:3100,heightM:.82,contacts,candidates:[path("late",1150),path("early",150)]});
if(p.state!=="planned")return p;
return {picked:p.picked,before:stance.at(p,2000,"left"),after:stance.at(p,2000,"right")};
```

The left foot leaves at 2000 ms. A late shift put the modeled resultant
outside the remaining right sole even though both end poses looked
possible. The earlier shift keeps at least a 0.025 m margin at all modeled times.
Even before the lift, speeding up the shift can fail the test while
the COM projection is deep inside the two-foot hull.

## Describe the authored support

- `durationMs` is an integer 200–30000; all authored times are
  milliseconds from this take's start. Stage coordinates are metres.
  `heightM` (0.15–3) is the COM's constant height over one common plane.
  It is not necessarily the character model's pivot or pelvis height.
- List 1–16 planted `contacts` with `foot:"left"|"right"`,
  `fromMs,toMs` (each lasting at least 40 ms), `center:[x,y]` (±250 m),
  `half:[halfWidth,halfLength]` (0.025–0.5 m per axis) and `yawDeg`
  (default zero; positive rotates +X toward +Y). Use rectangles known
  only within this model. A single rectangle gives one support polygon;
  two rectangles give the convex hull of all eight corners. If their
  interiors overlap the model is rejected; just touching is allowed.
- The same foot cannot be in two places at once. If adjacent holds
  for that foot touch, the patches must be identical (including yaw
  modulo 360). Leave an explicit interval clear of that foot if it
  moves. If there is a gap with **neither foot planted**, this model
  returns `blocked` with `unmodeled-support-gap`; it cannot reason
  about jumps, props holding body weight, or aerial choreography.
- [Virtual gait planning](gait-design.md) can provide candidate support
  marks and times, but also allows different heights. Only use
  same-level marks here, add the actual modeled sole rectangle and
  yaw, and convert gait's seconds to milliseconds deliberately.
  [Limb planning](limb-contacts.md) is a separate geometric reach test.
  Don't reuse this cubic COM trajectory as a linear body-pivot track
  or infer foot sliding, knee feasibility, or force from it.

## Compare different motions

Give 1–6 `candidates` in preference order, each with a distinct `id`
and 2–16 `keys:[[atMs,[x,y],[vx,vy]?],...]`. XY is within ±250 m
and each velocity component within ±12 m/s. Times must increase by
at least 80 ms and span the whole take. Velocities default to zero.
A cubic Hermite path matches each key and its prescribed velocity,
with any acceleration jump at a knot retained. The first compatible
candidate wins; the others remain visible.

The level constant-height model with no change in body angular
momentum has horizontal resultant point `c - (h/9.81)*a`, where
`c` is COM XY and `a` its horizontal acceleration. The tool computes
the minimum inward edge distance on **both sides** of every support
or motion boundary, and at all possible interior extrema. This isn't
a fixed sampling rate. A negative margin is outside the polygon.

- `edgeM` sets the required modeled resultant inset (0–0.3 m,
  default 0.025). Optionally set `minComMarginM` (0–0.3 m) if the COM
  projection itself must also stay inside, independently of resultant.
- `friction` (0.01–2 if supplied) bounds modeled horizontal acceleration
  magnitude divided by 9.81. Read `frictionNeeded` even when no limit
  was supplied. It is not a measurement of shoe-floor friction,
  a pressure distribution across feet or individual shoe loads.
- `maxAccelJumpMps2` (0–50 if supplied) guards against reliance on
  abrupt accelerations between position keys; a position and velocity
  continuous cubic is not necessarily acceleration continuous.
- If blocked, inspect each candidate's failing witness and support
  window. `atMs` in a witness may be fractional; the pictured pose at
  the nearest integer time is an approximation to that witness.
  `stance.at(p,ms,side)` only accepts the original successful result
  within the same invocation, and integer ms. At a join use `"left"`
  and `"right"` for the one-sided limits. The default is right, except
  at the end of the shot where only the left-hand limit exists.

A modeled support pass is still authored input, not an observed take.
Changing COM height, vertical dynamics, flex, torso/limb angular
momentum, contact mechanics, geometry, normal game physics
and the actual render aren't assessed. No call dispatches movements,
reads the game, measures a real body or verifies real balance.
