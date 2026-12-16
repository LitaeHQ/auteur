# Put a hinged or sliding prop on a mark

Use `rig.solve` when you know where a prop should finish but not which
combination of joints gets it there. Examples: a crane head has to reach
two pickup points and face the same direction at both, or a hinged sign
has to swing around a set wall rather than through it. This solves an
offline articulated model, not locomotion or game physics.

This invented rig has a rotating arm and a sliding head:

```js
const box = {min:[-.1,-.1,-.1],max:[.1,.1,.1]};
const geometry = {
  anchor:{origin:[10,20,3],headingDeg:90},
  parts:{
    arm:{model:"arm_example",offset:[0,0,0],box,
      joint:{kind:"hinge",axis:[0,0,1],pivot:[0,0,0]}},
    head:{model:"head_example",parent:"arm",offset:[1,0,0],box,
      joint:{kind:"slider",axis:[1,0,0]}},
  },
};
const s = rig.solve({
  geometry,
  joints:{
    arm:{values:[0,30,90],maxSpeed:90},
    head:{values:[0,.5,1],maxSpeed:1},
  },
  marks:[
    {at:0,targets:[{part:"head",local:[.1,0,0],pos:[1.1,0,0]}]},
    {at:2,targets:[{part:"head",local:[.1,0,0],space:"world",pos:[7.9,20,3],
      aim:{local:[1,0,0],direction:[-1,0,0],tolDeg:4}}]},
  ],
});
if (s.state !== "planned") return s;
const model = {...geometry,keys:s.keys};
const movement = rig.plan(model);
return {chosen:s.keys, targetEvidence:s.matches, atHalf:rig.at(movement,1).parts.head};
```

This chooses arm 0° / slider 0 m, then arm 90° / slider 1 m.
The ending **socket** is at `[7.9,20,3]`, not the head's **pivot**
`[8,20,3]`. Alter the anchor and a stage-space mark follows it; a
world-space one does not. This makes the same articulated setup reusable
on a different stage. If you also need a tracking shot, feed that same
`model` to [`rigShot.plan`](rig-shot.md), rather than drawing a straight
line between the socket positions.

## Specify the finite search

- `geometry` is the [ordinary rig specification](prop-rig.md) without
  `keys`. Exact model names are labels here, not verified or loaded assets.
  Model boxes, named static stage/world `keepOut` boxes, `clearanceM` and
  `sweepHz` have their existing meanings. No automatic self-collision test.
- Supply each moving joint's distinct `values`: 1–16 possible values,
  at most 64 total Cartesian combinations. Hinges use signed real degrees
  in ±360; sliders use metres in ±5. Values 90 and -270 reach the same
  orientation from zero by **different paths**. Optional `maxSpeed` is
  degrees or metres per second. It limits each straight joint interval,
  not changes of speed at a key or projected/Cartesian speed.
- Give 2–8 time marks (seconds, starting at zero, at least .05 s apart,
  ending by 20 s), each with 1–4 targets. Supply part-local `local` XYZ
  and desired `pos` in the same `space` as `aim.direction` (default
  `"stage"`, or `"world"`). Part-local points are not restricted to
  the box; off-model mounting points can be useful but are your
  responsibility. Position tolerance `tolM` defaults to .05 m
  (.001–5). An optional `aim` aligns the part-local vector `aim.local`
  with `aim.direction`, within `tolDeg` (default 5°, .1–180).
  It does not fix roll around that vector.
- At accepted marks, cost adds each Euclidean point error divided by its
  tolerance, plus any aim error divided by its angle tolerance. Travel
  adds `travelWeight` (default .1, 0–10) times the sum of absolute joint
  changes measured in steps of 8°/0.1 m. It affects preference, not whether
  a mark fits. A returned path contains at least one moving interval.
  Empty intervals aren't invented; hold a pose by reusing its exact state
  or further restricting candidates.

## Interpret the result

- **`planned`:** lowest-cost full moving path in this finite supplied
  search, replayed through ordinary `rig.plan` with the same model. Keep
  its `keys` for later scrub or camera planning. `matches` separates
  the target from calculated world XYZ and error for each socket.
- **`blocked`:** no path in the supplied search. At a `mark`, check the
  nearest rejected state, its target distances/angles and any obstacle.
  At a `transition`, look at the speed and sweep rejection counts and
  the first concrete sampled obstruction if available. A path also has to
  fit the ordinary whole-rig 160-sample budget. `no-motion` means the only
  valid paths are static; that is not an animated take.
- **`budget`:** no result or impossibility proof. This returns **no keys**.
  Narrow the candidate states, segments or keep-outs. You can raise
  `sweepBudget` (default 6,000; 1–16,000 intermediate pose checks) if
  needed; a separate fixed bound limits path updates.

Marks are checked only at their authored times. The identical ordinary
rig sweep tests **sampled** placed boxes against **supplied** keep-outs.
There is no continuous guarantee, actual map check, physical attachment,
pressure, self-collision, playback, or visual result. Validate the real
asset geometry, its swept clearance and footage independently. No calls
here acquire a lease or create, move, animate or delete anything.

`node --test tools/tests/rig-solver.test.mjs` covers independent exact
evaluation, a midpoint blockage, search and whole-take budgeting, and
disconnected MCP inverse planning → ordinary scrub → tracking-camera plan.
