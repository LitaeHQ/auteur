# Choose a virtual lamp rail for a reflected highlight

A point light that looks clean on paper can still spill a glint across
a nearby pane when the emitter has width. Use `glintRail.plan` to find
where a **finite spherical proxy** can sit on an authored rail:
fully within a hero point's reflection cone while completely outside
an independent control point's cone. It does not say either point is
actually bright or that anything is visible in the game.

## Keep the highlight off the nearby control

The following example uses two invented marks facing the camera. A
point emitter at the center of the declared rail just misses the
control cone. A finite emitter at the same position does not.

```js
const p=glintRail.plan({
  views:{shot:{eye:[0,-5,2]}},
  patches:{
    hero:{view:"shot",pos:[0,0,2],normal:[0,-1,0],mode:"inside",angleDeg:19},
    control:{view:"shot",pos:[.42,0,2],normal:[0,-1,0],mode:"outside",angleDeg:8}
  },
  rails:{front:{from:[-5,-4,2],to:[5,-4,2]}},
  radiusM:.3,reserveM:.2
});
return {choice:p.choice,center:glintRail.at(p,"front",.5),
  eligible:glintRail.intervals(p,"front")};
```

The planner moves the emitter centre to about `[-.582,-4,2]`.
It leaves approximately 0.478 m of adjustment in either direction
along the same rail before a limit. The hero cone accepts the full
volume, and the control cone excludes it. The exact centre probe
in the example **fails** the control. Setting `radiusM:0` changes the
answer by ignoring the entire extent of the emitter.

## Inputs and outputs

- Supply 1–8 camera `views:{eye}` in world metres. Each of 1–12
  `patches` is a world-space point with a surface `normal`
  pointing toward its named camera `view`. Use a separate witness
  with the same world pose for another angle. These are geometric
  points, not whole surfaces, and no camera FOV or blocker is checked.
- The hero `mode:"inside"` says the emitter sphere must fit within
  `angleDeg` of the ideal mirror direction at that point. The control
  `mode:"outside"` says none of the sphere may intrude into that cone.
  The half angle is .1–89°. The same optional `rangeM:[near,far]`
  (default [.05,500] m) is required for the entire sphere. Both modes
  also require the whole sphere to stay on the facing side of the
  declared surface plane; the solver won't cheat by hiding a source
  behind the surface.
- Give 1–8 named straight `rails:{from,to}` with metre coordinates,
  0.001–2000 m long. Coordinates along each rail are normalized
  `t` from zero to one. The widest allowed contiguous rail interval
  wins (with a deterministic name tie break) if its midpoint keeps
  `reserveM` of remaining rail travel on **both** sides.
- The general report lists the first six intervals per rail and any
  omitted count; `glintRail.intervals(original,railId)` returns all
  intervals on one declared rail. `safeTppb` gives portable inward
  bounds in integer billionths of t, when a safely rounded
  interval exists. Printed decimal endpoints can be rounded by chat.
  One isolated tangency can have zero reserve and no portable
  interval. Multiple allowed segments on one rail don't imply travel
  between them.
- Use `glintRail.at(original,railId,t)` to check a candidate without
  moving anything. The output shows modeled angular range, signed
  cone/facing/overall margins, and the specific patch and constraint
  limiting the position. It works even after a blocked plan. The
  selected rail doesn't require that the game supports any emitter.

## Meaning and limits

The ideal mirror direction is computed from the point, its unit
normal and the direction toward the camera. The finite sphere is
checked against the flanks of that ideal cone, with an apex check
for far-off-axis controls. The relevant squared norms and signed
line constraints along a straight rail are degree at most two;
their boundaries partition eligible intervals rather than sampling
a grid of candidate marks. A dense independent check in the tests
agrees with that solution on rotated sets.

This is not a glossy material response or luminous falloff model.
The cone threshold is authored, not a measured roughness. There
are no blocker checks, Fresnel bands, multiple reflections,
surface textures, heat/installation checks, or measured highlight
intensities. For separate modeled diffuse lighting see
[lightPlot](light-plot.md). `visualConfirmed` stays null.

`node --test tools/tests/{glint-rail,reflection-plan,light-plot}.test.mjs`
covers finite spill, a fragmented rail, and closed-form and randomized
angular controls, plus a disconnected MCP trip from stage layout to
reusable emitter positions.
