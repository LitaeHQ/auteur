# Film a moving prop rig on paper

A hinged sign follows an arc, not the straight line between its open and
closed positions. A [tracking camera](tracking.md) can fit the straight-line
model and still cut off the real modeled sign halfway through the swing.
`rigShot.plan` connects [an articulated rig](prop-rig.md) to a camera draft
and checks its actual joint-derived box poses separately.

This is an offline **run** example, not directions for an installed game:

```js
const score = {
  rig:{
    anchor:{origin:[0,0,0]},
    parts:{
      sign:{
        model:"sign_model", offset:[3,0,0],
        box:{min:[-.75,-.1,0],max:[.75,.1,1.5]},
        joint:{kind:"hinge",axis:[0,0,1],pivot:[0,0,0]},
      },
    },
    keys:[{at:0,values:{sign:0}},{at:2,values:{sign:90}}],
  },
  lead:"sign",
  camera:{offsets:[[0,-4,1]],lenses:[40],minHeight:0,maxSpeedMps:30,maxTurnDegSec:350},
};
const sparse = rigShot.plan({...score,stations:[0,2]});
const fitted = rigShot.plan(score);
return {sparse:sparse.blocked, fitted:fitted.stations, midpoint:rigShot.frame(fitted,1)};
```

With only two stations the underlying camera can frame the interpolated box
at both ends, but the joint-derived sign runs out of the picture margin between
them. The adaptive plan adds stations near the curved part of the motion.
Scrubbing either original result uses the actual joint pose at that time, not
the approximate tracking input.

## What you can steer

- Supply a full `rig.plan` **spec**, not a previous report, and choose a lead
  part. `subjects` defaults to all rig parts and can select a subset including
  the lead. Other parts still participate in the sampled test for the camera
  intersecting a modeled rig box.
- `camera` uses the ordinary `tracking.plan` offsets, lenses, frame margins,
  move and pan limits, and optional **world-axis-aligned camera** keep-outs.
  Do not include `lead`, `boxes` or `keys` inside it; this call derives those.
  The rig's own keep-outs are separate and still veto known rig obstructions.
- Omit `stations` to start with the authored rig keys and add stations where
  the pivot is furthest from its linear chord. `maxChordM` (0.02–1 m, default
  0.15) guides refinement; if the 12-station limit is reached, read the
  remaining `worstSampledPivotChordM`, not a guarantee of linearity. An
  explicit station list has at most 12 times, includes all original rig keys
  and stays at least 0.05 s apart. An explicit list is never changed.
- The tracking solver expects upright boxes. A tilted subject blocks by
  default. With `allowTiltEnvelope:true`, candidate generation uses a
  conservative cube about that subject's pivot; it can reject a shot that
  would fit the smaller true model. A tilted lead uses the stage anchor's
  heading for camera offsets. The final sampled screen test uses the
  **actual supplied corner geometry at the true calculated orientation**.

## Review a candidate

Examine `audit.sampled` and `audit.offStation`: the independent evaluator
screens the candidate over the real rig poses, not just at camera
stations. It samples 18 times/sec by default, configurable from 8 to 24.
It also checks the authored key times and midpoints. A projected corner
outside the margin, a failed frame height, camera intersection with a
supplied box, or a rig keep-out problem is direct modeled counterevidence.
For automatic stations the planner can make up to two further attempts
with more stations after a failed screen. It is not a search of every
possible camera path.

Use `rigShot.frame(original,atS)` in the same **run** call to see the
unclipped subject boxes. A blocked screening report can be scrubbed if
it reached a camera candidate; it does not return a sequence to use.
A planned result returns a camera-only candidate, not instructions to
play the rig. The action and camera were not run together or separately.
Sampled framing is not continuous framing, occlusion, map clearance,
visibility or pixels. The evidence fields reflecting those remain null.

Check: `node --test tools/tests/rig-shot.test.mjs` includes the
reproducible between-station failure and recovery, tilted subjects,
and real disconnected MCP. No Windows, runtime camera or footage test
is included.
