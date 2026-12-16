# Layer a small gesture without stealing the rest of the pose

A performer on a stool raises a wrist but should not shift the
elbow. Painting a layer only on the shoulder can still move the
elbow, because children follow the parent. `poseLayers.plan`
composes explicit virtual masks on an authored joint tree, then
checks the resulting world poses instead of trusting mask names.

```js
const wave=(joint)=>({id:"wave",mode:"add",window:[160,360,760,960],
  joints:{[joint]:{keys:[[160,[0,0,40]],[960,[0,0,40]]]}}});
const p=poseLayers.plan({
  durationMs:1200,
  joints:{
    root:{offset:[0,0,0]},upper:{parent:"root",offset:[0,0,1]},
    fore:{parent:"upper",offset:[.4,0,0]},tip:{parent:"fore",offset:[.35,0,0]}
  },
  guards:[{id:"keep-elbow",joint:"fore",fromMs:200,toMs:950,maxShiftM:.02}],
  candidates:[
    {id:"broad",layers:[wave("upper")]},
    {id:"small",layers:[wave("fore")]}
  ]
});
if(p.state!=="planned")return p;
return {choice:p.picked,poses:poseLayers.at(p,420,["fore","tip"])};
```

The broad layer moves the guarded elbow; a local forearm rotation
changes the tip while leaving the elbow pivot in place. If the
elbow's world orientation also matters, add a `maxTurnDeg` guard.
These are invented pivots, not verified bones on a character.

## Make the rest frames and masks explicit

- Give 2–14 named `joints` forming one tree. Each has a parent
  name and `offset:[x,y,z]` in metres from the parent, in
  the parent's rest axes (±4 m). The one root has no parent and
  zero offset. Joint offsets are not inferred from a character,
  and there is no bind-skin solve. Local rest rotations are identity;
  author a base local rotation if the neutral pose needs a turn.
- `durationMs` is 100–12000. Optional `body` keys are
  `[atMs,worldXYZ,[pitch,roll,yaw]]`, defining the root frame;
  default is world origin with no turn. Body XYZ moves linearly.
  Optional `base:{joint:keys}` uses local
  `[atMs,[pitch,roll,yaw]]`. An unlisted local rotation stays
  at identity unless a layer edits it. Tracks need 2–12 integer
  keys, at least 20 ms apart, covering their stated interval.
- Degrees are interpreted X, then Y, then Z. Quaternion shortest
  arcs interpolate adjacent keys; 180° adjacent differences are
  rejected rather than assigning an arbitrary turn. Use
  intermediate keys for an intended long turn. Additive deltas
  must stay on the unambiguous side of the identity hemisphere.
- Use 1–6 `candidates`, each with up to six **ordered** layers.
  Each layer has `mode:"add"|"override"`,
  `window:[enter,fullStart,fullEnd,exit]` (integer ms) and a
  `joints:{joint:{gain?,keys}}` mask. Each ramp lasts at least
  25 ms and uses smoothstep; the full interval may be a single
  instant. Local key tracks span enter to exit. Per-joint
  `gain` multiplies the envelope (0–1, default 1).
- Override blends from the pose reached by earlier layers to
  the supplied local rotation. Additive mode post-multiplies
  the current local rotation by a weighted rotation from
  identity to the authored delta in that joint's local frame.
  Layers are not commutative. If a partial override can turn
  equally far in two directions at a checked time, the result
  is `inconclusive` for that stack. No layer acquires a game
  resource or guarantees blend behavior in an actual animator.

## Check the descendants, then draw the draft

Give up to eight `guards` with `id,joint,fromMs,toMs`
and `maxShiftM` and/or `maxTurnDeg`. With no `point` the
reference is the corresponding joint in the **base-only** pose at
the same time; the base track can itself be moving. For a fixed
world spatial mark, set `point:[x,y,z]` and `maxShiftM`. A turn
guard compares world orientation with the base-only pose even
when a world position is supplied.

Optional `limits:{joint:{maxLocalDeg,maxRateDegPerS}}` constrain
local rotation from rest and sampled angular change per time,
respectively. These limits are geometric bounds on the supplied
rotations, not verified biomechanics. The tool checks the regular
grid (`stepMs` default 100, range 25–250) **plus** all authored
keys, envelope marks and guard endpoints across the alternatives,
up to 180 total times. It reports the first counterexample per
rejected stack and picks the first compatible one.

`poseLayers.at(p,atMs,selection?)` evaluates the same model at
a chosen time with quaternions ordered `[x,y,z,w]`. A scrub with
`sampledInPlan:false` wasn't part of the checked sample set. It
may expose another ambiguity; a sampled rate is not a continuous
speed proof. For a lightweight silhouette preview, use the
modeled XYZ pivots as authored marks in a separate proxy tool.
The returned values don't apply a rig, prove the foot stayed
planted between samples, model collision, read native animation
or verify a game or visual result.
