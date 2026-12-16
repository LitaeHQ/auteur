# Share a moving prop without moving either hand off its grip

Two fictional performers can carry a tray to a mark, or one performer
can lift a wide parade sign with both hands. A static midpoint test
can say both hands reach even if one arm becomes impossible as the
prop turns. `carryRig.plan` searches jointly for fixed grips and a
compatible **authored** prop track. It never picks up anything or
measures actual lifting capacity.

```js
const arm=(offset,choices)=>({offset,pole:[0,0,1],lengthsM:[.46,.44],choices});
const human=(x,arms)=>({
  keys:[[0,[x,-.55,1],0],[1600,[x+.45,-.55,1],0]],arms
});
const p=carryRig.plan({
  durationMs:1600,grips:{west:[-.34,0,0],east:[.34,0,0]},
  cast:{
    usher:human(-.34,{hand:arm([0,0,0],["east","west"])}),
    guest:human(.34,{hand:arm([0,0,0],["east"])})
  },
  paths:[
    {id:"lean",keys:[[0,[0,0,1],[0,0,0]],[1600,[.45,0,1],[60,0,30]]]},
    {id:"level",keys:[[0,[0,0,1],[0,0,0]],[1600,[.45,0,1],[0,0,42]]]}
  ]
});
if(p.state!=="planned")return p;
return {choice:p.assignment,midpoint:carryRig.at(p,800)};
```

The tilt limit rejects the first tray motion. For the level path,
the usher uses the other grip so the guest can use the only offered
choice. Both arms stay on their respective assigned grips for the
entire model. These dimensions and poses are invented.

## Describe the geometry and authored moves

- Use one take of 100–30000 integer milliseconds. Each track needs
  2–12 increasing keys at least 25 ms apart, with the first at 0 and
  last at the duration. Both world pivots (metres, ±250) and angles
  interpolate linearly. This is not a game animation or an Euler
  shortest-path convention.
- Supply 2–8 named `grips` local to the same fictional prop pivot,
  stationary offsets within ±5 m. Give 1–6 `paths`, each with an
  `id` and `keys:[[atMs,xyz,[pitch,roll,yaw]],...]`. Applied
  rotations are X, then Y, then Z in signed unwrapped degrees
  (±1080); positive yaw rotates +X toward +Y. A 360° turn is not
  collapsed into a zero rotation. `maxTiltDeg` (0–85, default 28)
  limits the angle between the prop's moved +Z and world vertical.
- Cast holds 1–4 named performers, each with a body pivot
  `keys:[[atMs,xyz,yawDeg],...]` and 1–2 named `arms`, totaling
  2–4 arms. Names are up to 24 letters, numbers, underscores or
  dashes and start with a letter. Supply each arm's
  `offset` from its body pivot, local bend `pole`, two
  `lengthsM` (0.05–3 m), and 1–4 ordered `choices` of grips.
  Offset and bend pole rotate with the body's authored yaw.
  The two-link limb must remain within `flexDeg:[min,max]`
  (default [5,155], measured from straight) and at least
  `poleDeg` (1–80, default 10) from parallel or antiparallel
  alignment of the shoulder-to-tip axis and local bend pole.
- Hands must have distinct grip names and their centers must
  remain at least `minHandGapM` apart (0.001–4, default 0.08).
  Their separation is constant in the rigid prop's local frame.
  This isn't a hand surface collision check.

## Interpret the interval checks

The geometric screen partitions each motion at **all** relevant body
and prop keys. It tests obvious violations at interval boundaries and
midpoints, and uses conservative bounds on relative translation and
angular rates to certify the rest of each interval. The bound also
accounts for attachment offsets and for variation of the direction
used to choose the elbow branch. The displayed `certifiedReachMarginM`
is a conservative lower bound on distance to either allowed reach
limit, not a measured fit or a safety clearance.

If an interval cannot be certified, it is divided, up to `maxDepth`
(1–10, default 8), subject to a separate total interval cap. A true
sampled contradiction is `blocked`; an unresolved bound is
`inconclusive`, not evidence of failure or a pass. A branch also
blocks if no distinct fixed assignment works even including its
uncertain choices. Among certified possibilities the tool chooses
the first compatible path and the lowest summed grasp-choice rank.
Diagnostics group each arm's options and include one representative
counterexample, not a full collision trace.

`carryRig.at(p,atMs)` scrubs exact modeled shoulder, elbow and tip
positions on the original successful result in one invocation.
Fractional milliseconds are allowed. Search only concerns this
synthetic model. It doesn't check limb collisions, hand orientation
or mesh contact, balance, actual prop mass, force, joint torque,
physical handling, real-world lifting safety, rendering, installed
animations, or in-game poses. `runtimeGrip`, `worldClearance` and
`visualConfirmed` are never set by these tools. For an exchange with
release or changing grip, use a separate choreography model.
