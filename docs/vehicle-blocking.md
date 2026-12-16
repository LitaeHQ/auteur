# Planning a virtual vehicle's slow staging move

Use `vehicleBlocking.plan` to design an authored set maneuver when the rear
axle cannot move directly sideways and the front corners sweep wide. For example,
place a fictional delivery van into a backing mark next to a prop rail. This is
a planar drawing with a toy vehicle model, not a way to control an actual
vehicle, a route for public streets, or an offline game command.

```js
const layout = setLayout.plan({
  anchors:{stage:{pos:[0,0,0]}},
  assets:{rail:{label:"mock exhibition rail",source:"placeholder",
    box:{min:[-.3,-1,0],max:[.3,1,1]}}},
  props:{rail:{asset:"rail",anchor:"stage",offset:[1.35,-1,0]}},
});
const rail = layout.marks.rail;
const input = {
  stage:{center:[0,-2],half:[2,5]},
  vehicle:{wheelbaseM:2,widthM:1,frontM:.4,rearM:.5},
  start:{pos:[0,0],yawDeg:0},
  obstacles:{rail:{center:rail.pos.slice(0,2),
    half:rail.box.max.slice(0,2),yawDeg:rail.headingDeg}},
};
const p = vehicleBlocking.plan({...input,
  goal:{pos:[-.57136,-3.93096],yawDeg:0,posTolM:.03,yawTolDeg:1},
  controls:{travelM:[-1,1]},
});
return p.state==="planned" ?
  {p,frames:vehicleBlocking.sample(p,[0,.25,.5,1]).frames} : p;
```

This authored case finds four reverse arcs with a modeled pose within
approximately .014 m of the goal's rear axle and the same final heading.
The modeled body center and rear-axle mark are distinct. Its rail comes from
a centered upright [set layout](set-layout.md) box, selected explicitly
as a full-height rectangular keep-out. Do not copy `box.max` as half extents
if the model box is asymmetric around its pivot.

## Model and search inputs

- `stage` is the rectangular allowed region, and up to 16 named
  `obstacles` are prohibited rectangles. Each is
  `{center:[x,y],half:[halfWidth,halfLength],yawDeg?}` in authored metres.
  A planar obstacle covers all represented vehicle heights; the tool
  does not infer a bridge, an open door, or a gap under a prop.
- `start` and `goal` are **rear axle** `pos:[x,y]` and `yawDeg`.
  Zero means forward +Y; positive yaw follows Auteur's world axes.
  Goal tolerances default to .15 m and 5°. A goal margin is an
  advisory lower bound at the exact requested pose, not a verdict on all
  poses within its acceptance band.
- `vehicle` is an authored upright rectangle: `widthM`,
  `wheelbaseM`, projection `frontM` ahead of the front axle,
  and `rearM` behind the rear axle. The planner restricts equivalent
  steady steer to `maxSteerDeg` (default 38°). The planned primitives
  have signed `travelM` (negative means reverse) and one signed
  `steerDeg` (zero creates a straight). No separate tire geometry
  or elastic suspension is represented.
- For `vehicleBlocking.plan`, give finite `controls.steerDeg`
  and signed `controls.travelM` alternatives if defaults do not fit
  the authored level of detail. Default travel is ±.75 m; default
  steering is straight and ±30° bounded by the vehicle's modeled cap.
  `maxSegments` defaults to 24. `search.gridM` and `gridDeg`
  group candidate poses (defaults .18 m and 8°). `maxStates` and
  `maxChecks` bound exploration; optional `reverseCost` and
  `switchCost` discourage reversing and gear changes. The first
  reachable modeled goal is not promised to be globally shortest.
- Set `clearanceM` for the drawn rectangle and obstacles; default .04 m.
  The tool checks each modeled segment continuously by subdividing it into
  intervals that can be cleared with a bound on the travel of every body
  point. It refuses to certify an arc when the geometric lower bound is
  insufficient. It does not merely test the rear axle or the endpoint
  body placements.

`vehicleBlocking.review({...input,moves:[{travelM,steerDeg},...]})`
evaluates a supplied score (1–32 moves; no search) against the same whole
envelope test. It distinguishes a modeled envelope intersection from clearance
that could not be proved; for a sampled failure it reports the move and
fraction where it occurred. A bounded search result of `unresolved` is
**not** proof that a path is impossible. Narrow lattice bins, other primitive
lengths, or a separate hand-authored route are different hypotheses; keep
the obstacle checks when trying them.

`vehicleBlocking.sample` scrubs the original successful result in one
invocation at fractions of total path length. It knows neither intended clock
time nor vehicle speed. Convert its modeled marks into independently authored
camera or [trail](trail-evidence.md) designs if useful, but a sampled real
vehicle trace is not proof it executed these continuous curves. Steering can
change between arcs and gear can switch without modeled time; the tool does
not verify that transition, acceleration, physical clearance, maneuverability,
or visibility. `runtimeTravel` and `visualConfirmed` are always null.
