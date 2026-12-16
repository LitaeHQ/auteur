# Rehearse a rolling chassis over independently authored tread heights

A trolley crosses a threshold with its front wheels before the rear.
One body height copied from a centre marker can leave a virtual wheel
floating, run it to the end of its suspension stroke, or drop an
underside point through the set. `suspensionFit` finds one continuous
height and pair of slopes for a supplied four-wheel model.

```js
const front=[[0,0],[1,.18],[2,.18]];
const rear=[[0,0],[1,0],[2,.18]];
const p = suspensionFit.plan({durationS:2,wheels:{
  fl:{xy:[.9,.55],radiusM:.28,strokeM:[.21,.29],ground:front},
  fr:{xy:[.9,-.55],radiusM:.28,strokeM:[.21,.29],ground:front},
  rl:{xy:[-.9,.55],radiusM:.28,strokeM:[.21,.29],ground:rear},
  rr:{xy:[-.9,-.55],radiusM:.28,strokeM:[.21,.29],ground:rear}
},body:{pitchDeg:[0,6],rollDeg:[0],endHeightM:.71}});
if (p.state !== 'planned') return p;
return {track:p.keys,threshold:suspensionFit.at(p,1)};
```

In this invented shot the front pair rise before the rear pair, so the
modeled body reaches a 6° pitch slope label before leveling out.
Every channel stays in the stroke range; this isn't a claim about
the way a vehicle would respond to that threshold in the game.

## Describe the proxy

- `durationS` is .12–25 s. Four named `wheels` give distinct
  `xy:[forward,lateral]` mount points in the chassis chart,
  `radiusM`, `strokeM:[min,max]`, and `ground:[[atS,heightM],...]`
  under each modeled hub. Give 2–12 keys per ground trace spanning
  the whole shot. At most 22 union times, at least 4 ms apart.
  Height traces are explicit geometry at their named probes, not a
  terrain lookup. Missing heights aren't filled in.
- In the vertical approximation `mountZ = bodyHeight + pitchSlope*x
  + rollSlope*y`. Modeled hub height is `groundZ + radius`, and
  `stroke = mountZ - hubZ`. `nominalM` is an optional preference
  within the wheel's range (default midpoint).
  `maxStrokeRateMps` (default 1.5) constrains each wheel separately.
- Give allowed `body.pitchDeg` and `body.rollDeg` choices (±22°,
  at most 30 pairs). Slopes are their tangents. The solution
  interpolates the **slopes**, not Euler angles. Optional
  `heightM:[min,max]`, `startHeightM` and `endHeightM` constrain
  the chassis datum. `maxHeaveRateMps` (default 1) and
  `maxAngleRateDegPerS:[pitch,roll]` (default `[45,45]`) cap
  vertical and angular rates.
- Up to eight named `underbody` entries provide `xy`, `dropM` below
  the modeled body plane, `marginM` (default .025) and their own
  `ground` trace. These are point-wise clearance requirements,
  not a collision check of the chassis mesh.

The planner carries a set of reachable height intervals for each
offered pitch/roll pair at each time. It doesn't commit to a nominal
body height at each cue and discover too late that a later cue is
unreachable. Height and slopes are linear between keys, so stroke
ranges and underside point clearances hold throughout those intervals;
the angular slope-to-angle rate can peak inside and is checked there.
After choosing a finite slope sequence the planner traces compatible
heights backward and rechecks the resulting geometry/rates. Reported
degrees are labels; keep the linear height and slope interpolation.

`blocked` can mean missing feasible height at a particular authored
knot or no continuous heave satisfying the whole declared course.
A bounded search cutoff (`budget`, default 18,000 interval tests)
is `inconclusive`. The model can miss a good course outside the
offered slope choices. `suspensionFit.at(p,t)` uses the original
successful result in one invocation and shows heights, per-wheel
stroke and supplied underside clearance. No ground contact is observed.

This is a fictional small-slope vertical graph, not a rigid vehicle
kinematic model, suspension calibration, force/weight balance,
damping, lateral motion, actual tire load, collision, runtime
vehicle control, or driving guidance.
