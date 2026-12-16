# Rehearse a hinged or sliding prop

[`stage.motionPlan`](stage-motion.md) moves an object's own origin. To open
a gate from its hinge, keep a handle attached to it, or move a drawer along
a rotated cabinet, use `rig.plan` and `rig.at`. The joint is modelled in
its parent's frame and carries any children with it. These calls only
compute positions and solid envelopes; nothing is built or played in the game.

All coordinates below are invented and both model names are examples:

```js
const s = {
  anchor:{origin:[10,20,2],headingDeg:90},
  parts:{
    gate:{
      model:"gate_model", offset:[1,0,0],
      box:{min:[-1,-.1,0],max:[1,.1,2]},
      joint:{kind:"hinge",axis:[0,0,1],pivot:[0,0,0]},
    },
    handle:{
      model:"handle_model", parent:"gate", offset:[.8,-.1,1],
      box:{min:[-.1,-.1,-.05],max:[.1,.1,.05]},
    },
  },
  keys:[{at:0,values:{gate:0}},{at:2,values:{gate:90}}],
};
const p = rig.plan(s);
return {firstObstruction:p.firstConflict, halfway:rig.at(p,1), closed:rig.at(p,0)};
```

The hinge stays at the anchor as the gate's origin arcs around it.
The handle has no joint, so its offset remains fixed in the gate frame.
At any second, `rig.at` gives each part's world origin and axes plus
an equivalent order-2 `rotDeg` in degrees. Joint reports give actual
calculated world axes and the pivot for hinges. Keep the original plan
result in the same **run** call when scrubbing. A copy is not a plan.

## Coordinates and timing

Use at most four named parts. Each part describes an exact model name or
hash, an unscaled axis-aligned box in its **model's** own coordinates,
and its rest pose `offset` and optional `rotDeg` in its parent's frame.
Without `parent`, the stage anchor supplies that frame. A part can have
one hinge, one slider, or no joint:

- A **hinge** takes `{kind:"hinge",axis,pivot}`. The pivot is a point in
  the parent's local metres. The axis is a nonzero vector there.
  Positive angles follow the right-hand rule around the axis.
- A **slider** takes `{kind:"slider",axis}`. Its value is displacement in
  metres along the normalized parent-frame axis. It does not change the
  part's orientation relative to its parent.

At each key give the value of every moving joint, including a zero value
or a repeated hold. Values interpolate linearly **in joint space**.
A hinge can therefore follow an arc between world positions without
adding intermediate authored keys. Times run from zero to at most
20 seconds; share 2–12 keys across the rig with times at least 0.05 s
apart. Key values are bounded to ±360° and ±5 m. Rotations at an exact
pole can have more than one equivalent Euler representation; the
returned axes are the directly calculated orientation. Do not copy
one pose per key into a different timeline and assume that Euler or
position interpolation would preserve the joint's motion.

## Find a swept obstruction

Supply up to eight named `keepOut` boxes with
`{space:"stage"|"world",pos,rotDeg?,box:{min,max}}`, and optionally a
`clearanceM` pad (0–1 m). A stage-space obstruction moves and rotates
with the anchor; a world-space one stays where it is. The plan checks
intermediate samples, including both endpoints. A cabinet corner can
cut across a door's swing even when both endpoint poses are clear.

`sweep` encloses the **sampled** part boxes, not every point between
samples. `firstConflict` gives the earliest sampled part, obstruction,
time and separation bound that blocked the plan. Scrub that point on
a blocked plan to adjust the anchor, angle, or obstacle models before
replanning. The sampler uses 6 steps/second by default (`sweepHz` is
2–12), with extra steps for fast joint changes, up to 160 samples. It
rejects a score exceeding that budget rather than silently spacing
checks farther apart.

The sweep only checks a supplied moving box against supplied static
keep-outs. It does not establish self-collision, the actual map,
rendered meshes, loadable models, timing on a live runtime, or what
happened between samples. No existing game controller accepts the
report as an executable rig. Playback, physical clearance and cleanup
would need their own design, authorization and evidence.

Run `node --test tools/tests/prop-rig.test.mjs` for the geometry
fixtures and normal disconnected MCP plan/scrub test.
