# Tune a facial reaction without losing a protected mouth shape

The director wants a small smile through a silent reaction, but on
this virtual rig the smile control also pulls the lower lip down.
Instead of accepting the opening or switching the entire expression
off, solve both the smile and a compensating seal against the same
timed landmark requirements.

```js
const p = faceRig.plan({durationS:2,
  markers:{anchor:[0,0,0], upper:[0,0,0], lower:[0,0,-1], corner:[14,0,-2]},
  controls:{
    smile:{deltas:{corner:[0,0,5], lower:[0,0,-1.5]}},
    seal:{deltas:{lower:[0,0,3.2]}}
  },
  features:{
    cornerLift:{a:'corner', b:'anchor', axis:[0,0,1]},
    lipGap:{a:'upper', b:'lower', axis:[0,0,1]}
  },
  targets:[{id:'reaction', withinS:[.65,1.35],
    bands:{cornerLift:[1,1.8], lipGap:[0,.12]}}]
});
if (p.state !== 'planned') return p;
return {pose:faceRig.at(p,1), keys:faceRig.curve(p)};
```

In this invented rig the solver can satisfy the smile with weight
0.6 and use weight 0.55625 on the seal. That recovers the required
projected gap across the entire hold, not just at 1 s. The stated
lip gap is one oriented landmark projection. It is not lip contact,
physiology or a reading from the screen.

## Describe the control geometry

- `durationS` is 0.12–30 s. Give 2–16 named neutral `markers` in
  local XYZ **millimetres**; keep every marker in the same rig frame.
  Names start with a letter, have up to 24 letters/digits/underscores/
  dashes, and must be distinct ignoring case inside each named map.
- Give 1–8 `controls`. Each `deltas` map specifies the XYZ landmark
  displacement at **weight 1**, including side effects. An omitted
  marker has zero displacement for that control. Weights are
  nonnegative. `maxWeight` defaults to 1 (0.005–1), `ratePerS`
  defaults to 5 (0.05–30), and `cost` defaults to 1 (0.01–100).
  All controls add their weighted displacements to neutral.
- Give 1–12 `features` as `{a,b,axis:[x,y,z]}`. The signed result is
  `(a-b)·normalize(axis)` in mm. Opposite choices of `a,b` reverse
  the sign. Use multiple independent features when protecting a
  span, asymmetry or combination of landmarks.
- Give 1–12 `targets`. Each target has an `id`, inclusive
  `withinS:[from,to]` (an exact moment is allowed), and up to eight
  named feature `bands:[lowMm,highMm]`. Overlapping targets are all
  binding. No requirement overrides another behind the scenes.
- `neutralEnds` forces both shot boundaries to zero weights by
  default. Set it to false explicitly for an already active expression.
  The knot clock includes both shot boundaries, every target boundary
  and any `knotsS` you add. At most 16 distinct times, separated by
  at least 2 ms. Extra knots can keep the face still then ramp close
  to a cue, rather than interpolating across a long idle span.
- Optional `mixBudget:{group:{controls:['smile','seal'],maxWeight:1}}`
  caps the sum of those weights for the entire shot. Use this for a
  shared driver budget only when your proxy intends one. There is
  no independent inferred interaction between shapes.

The bounded numeric fit minimizes the integral of each control weight
times its declared cost. This is a modeling preference, not a measure
of charm, plausibility, performance intensity or biological effort.
The solution is rechecked against the supplied inequalities after
rounding the export keys. Linear interpolation preserves their
bands, budgets, weight limits and speed limits between knots (within
numeric tolerance). Rates can change abruptly at a key; acceleration
and smoothness aren't certified.

`feature-outside-rig-range` identifies a target beyond even the
independent controls' combined range. A joint infeasibility can come
from interacting goals, short timing, neutral ends or shared controls
which cannot all comply together. It is a conclusion about this numeric
model, not all possible face rigs. A solve budget or unresolved
numeric result is `inconclusive`, never silently accepted.

## Scrub and export

`faceRig.at(p,t)` returns modeled markers, feature projections and
the current weights. `faceRig.curve(p,{fromS,toS,controls})` returns
selected channels for part of the shot, with exact cropped endpoints
evaluated on the same piecewise-linear curve. Both need the original
successful result in the current invocation. Keep the interpolation
**linear**, or check the replacement curve again.

This doesn't bind a game rig, decode audio, infer emotion, solve a
mesh, recognize a person, or verify a rendered result. Maya/Blender/
game channel mapping and nonlinear rig calibration are separate work.
For visual acceptance, compare a separately captured take against the
intended shape; purely modeled landmarks do not establish it.
