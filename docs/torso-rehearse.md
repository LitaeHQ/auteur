# Rehearse a torso reaching a mark without clipping the set

An actor has to lean under a header while bringing their face into a
close-up mark. Both endpoint poses may look fine, even though a simple
interpolation sends the chest or head through the set. `torsoRehearse`
chooses local bends for an authored pelvis path and checks the whole
virtual chain throughout those transitions.

```js
const p = torsoRehearse.plan({links:[
  {id:'low',lengthM:.3,turnsDeg:[0,-15,15]},
  {id:'chest',lengthM:.3,turnsDeg:[0,-15,15]},
  {id:'head',lengthM:.2,turnsDeg:[0,-15,15]}
],beats:[
  {atS:0,pelvis:[0,0],headingDeg:90,
   targets:{head:{at:[0,.8],withinM:.024}}},
  {atS:1.5,pelvis:[.3,0],headingDeg:90,
   targets:{head:{at:[.53,.76],withinM:.055,headingDeg:75,headingWithinDeg:17}}}
],boxes:{header:{min:[-.1,.89],max:[.8,1.1]}}});
if (p.state !== 'planned') return p;
return {keys:p.keys,middle:torsoRehearse.at(p,.75)};
```

In this invented shot the last joint must finish in both a position
band and a stage-plane heading cone. You may also protect an
intermediate chest mark. The body base positions and headings are
authored; this tool explores ways to bend the chain above it.

## Describe the virtual chain

- Supply 2–5 ordered `links:{id,lengthM,turnsDeg,radiusM?,
  preferredDeg?,maxBendRateDegPerS?}` in a `links` array.
  Each chooses from 1–6 relative angles (±100°), up to 850
  combinations per pose. Defaults are .05 m capsule radius,
  zero preferred bend and 140°/s allowed local bend rate.
  `maxBendDeg` (default 130) caps the sum of absolute local bends.
- Give 2–10 ordered `beats`, starting at 0 s, at least .02 s
  apart, with final time at most 25 s. Each supplies a planar
  pelvis point `[u,v]` and a base `headingDeg`. Headings are explicit
  unwrapped angles; use the intended direction of change.
  Optional `targets` name a link's distal endpoint and any required
  `at:[u,v]`, `withinM`, `headingDeg`, `headingWithinDeg`. These
  marks bind at their beat only. `baseRateDegPerS` defaults to 120.
- The stage `plane:{origin,right,up}` defaults to world origin,
  +X and +Z; `up` is projected perpendicular to `right`. Stage
  coordinates are metres. Positive heading moves from the plane's
  `right` toward `up`. Supply up to 12 `boxes` as `{min:[u,v],max:
  [u,v]}`. They represent opaque occupied regions in the stage
  plane, not a 3D terrain survey. `clearanceM` adds to the link
  capsule radius (default .015 m).

The planner checks each pose's exact authored marks and capsule
clearances. It connects only compatible sequences and favors bends
near their supplied preferences with smaller changes between beats.
Pelvis XYZ within the chosen plane and all local angles interpolate
linearly between beats. Link lengths stay fixed. Point-to-rectangle
distances give exact capsule clearance at a modeled time and
kinematic speed bounds certify the intervals between samples.
Endpoint clearance alone cannot pass.

`blocked` means the supplied finite pose combinations or transitions
didn't satisfy this model. A near limit or bounded search cutoff
(`budget`, default 18,000 checks) may leave a transition
`inconclusive`. A different independently certified track can be
valid even if a better one remains unverified.

`torsoRehearse.at(p,t)` uses the original successful result in one
invocation and returns world skeletal-proxy points and planar
headings. It does not bind or actuate an actual rig, model weight
support, torso volume or self-collision, compute muscle limits,
verify a camera silhouette, or establish game pose/clearance.
