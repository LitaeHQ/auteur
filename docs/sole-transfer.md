# Rehearse a whole shoe clearing a step

The opening position and the landing position can both fit while the
toe clips a riser, the heel bumps an overhang, or the shoe crosses a
small edge between keys. `soleTransfer` checks a modeled shoe volume
through lift, travel and landing. Use it when a footfall score gives
the desired marks but not the clearance between them.

```js
const p = soleTransfer.plan({durationS:1.5,
  terrain:{
    floor:{min:[-1,-1,-.3],max:[.28,1,0]},
    step:{min:[.28,-1,-.3],max:[1.2,1,.25]},
    riser:{min:[.22,-.15,0],max:[.30,.15,.37]}
  },
  from:{pad:'floor',xy:[0,0]}, to:{pad:'step',xy:[.65,0]},
  shoe:{halfM:[.12,.06,.025]},
  takes:[
    {id:'low',liftM:.05,liftS:.25,dropS:.25},
    {id:'high',liftM:.18,liftS:.25,dropS:.25}
  ]
});
if (p.state !== 'planned') return p;
return {take:p.take, crossing:soleTransfer.at(p,.75)};
```

In this invented scene the low toe path hits the riser between the
two designated supports. The high take passes. On a stage with a
low beam the reverse can happen: the extra lift or the pitched toe
can remove clearance even when the centre moves through open space.

## Describe the shoe, stage and takes

- `durationS` is 0.35–12 s. `terrain` takes 1–14 named world XYZ
  boxes `{min,max}` in metres. Only supplied boxes exist in this
  model. It doesn't survey stairs, infer a riser or bridge unknown
  support. A contact uses the top face of the named pad.
- `from` and `to` each identify a `pad`, world `xy` centre and
  optional `yawDeg` (default 0). The whole flat sole must fit inside
  each pad by `edgeM` (default .025). Marks on the same pad are okay.
  Local +X is the toe, +Y the shoe's left. Positive yaw rotates
  +X toward +Y; travel takes the shortest yaw path.
- `shoe.halfM:[length,width,height]` describes the half-extents
  of an oriented solid box, not the shape of an actual shoe. The
  optional caps are `maxSpeedMps` (centre: default 4),
  `maxYawRateDegPerS` (default 200) and `maxPitchRateDegPerS`
  (default 180). Angular rates are capped individually, not a
  material-point speed limit.
- Give up to 12 `takes` in preference order. Each has an `id`,
  `liftM` above the higher pad (framed at the flat sole/base),
  `liftS` and `dropS` durations, leaving at least 0.10 s to travel.
  The lift and landing are vertical while flat; travel has constant
  centre height with an eased XY path and an optional `viaXY` halfway
  in time. The centre comes smoothly to rest at the waypoint.
  Optional `pitchDeg` is the peak toe pitch during travel, zero at
  its boundaries. Raising the toe lowers the heel; the entire
  rotated box is checked. These are deliberate model choices, not
  a physically simulated step.

Flat lift and landing use the exact swept rectangular prism, so a
short obstruction between their endpoints can't be missed. Travel
uses oriented-box separating axes and a bounded material-point
movement rate: at a proven interval, a valid separating axis
continues to separate throughout. `clearanceM` (default .02) is
a required **separating-axis projection gap**, not exact Euclidean
distance near a diagonal. A violation can mean insufficient buffer
without physical box overlap. The source/destination pads allow
zero gap during their respective flat vertical phase, otherwise
terrain all needs the requested buffer.

Search tries takes in order. A sampled witness can block a take;
a grazing/budget-limited check can be `inconclusive`. An earlier
unresolved take can coexist with a later accepted one
(`firstByProvidedOrder:false`). This is about the supplied takes,
not arbitrary motions outside the authored options.

`soleTransfer.at(p,t)` uses the original successful result in one
invocation. It returns centre, all four bottom corners, yaw/pitch,
nearest projection gaps, and designated endpoint contact only.
No leg reach, ground force, balance, rolling ankle, gait generation,
dynamics, mesh, observed real/game contact, rendering or validation
of real stairs is implied. Use existing [`gait.plan`](gait-design.md)
for whole footfall timing; use this when a specific modeled swing
needs spatial clearance.
