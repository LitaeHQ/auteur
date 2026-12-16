# Rehearse a prop grip with the wrist facing the right way

For a close-up of an actor carrying a tray, the wrist center can
stay perfectly on the handle while the palm is backward or overtwisted.
`graspFrame` takes an authored elbow/wrist path and a moving prop
frame, then chooses a virtual handle frame the performer can follow
within declared position and orientation bands. It doesn't invent a
game bone, supported grip or observed contact.

```js
const p = graspFrame.plan({durationS:2,
  arm:{elbow:[[0,[0,0,1]],[2,[.2,.3,1]]],
       wrist:[[0,[.4,0,1]],[2,[.6,.3,1]]],
       up:[0,0,1],maxSwingDeg:28,maxTwistDeg:55},
  prop:[[0,[.4,0,1],[0,0,0,1]],
        [2,[.6,.3,1],[.2588190451,0,0,.9659258263]]],
  grips:[
    {id:'inverted',offset:[0,0,0],quatXYZW:[1,0,0,0]},
    {id:'level',offset:[0,0,0],quatXYZW:[0,0,0,1]}
  ]
});
if (p.state !== 'planned') return p;
return {chosen:p.grip, closeup:graspFrame.at(p,1)};
```

In this invented shot both grip origins match the wrist. The inverted
grip fails because it asks for a half-turn of wrist twist. The level
grip stays with the rotating prop; halfway through, the modeled
twist is 15°.

## Describe the held prop and arm

- `durationS` is .12–20 s. `arm.elbow` and `arm.wrist` use 2–10
  `[atS,[x,y,z]]` linear world XYZ keys in metres, covering both
  shot boundaries. The full window is the attempted hold. `prop`
  adds a unit XYZW quaternion in each `[atS,position,quatXYZW]`
  key. Positions are linear, orientation follows shortest-arc
  spherical interpolation. Split an ambiguous 180° prop turn
  with an authored intermediate key. The union of the three
  clocks uses up to 18 distinct knots, 4 ms apart.
- `arm.up` (default world +Z) defines the neutral forearm frame.
  Its projection perpendicular to the elbow-to-wrist vector is
  normalized as local +Z, while local +X points along the forearm.
  `minForearmM` (default .08) and `minUpAngleDeg` (default 9) avoid
  collapsed or near-collinear frames. The frame isn't an anatomical
  model. It reflects the up direction *you* declared.
- `grips` offers 1–12 entries `{id,offset,quatXYZW}`, in preference
  order. The offset is prop-local XYZ and the quaternion maps the
  desired hand axes into prop local space. In the desired hand
  frame +X points along the hand and +Z is the authored hand up.
  The same declared frame stays active throughout the window.
- `positionM` (default .035 m) caps wrist-to-grip discrepancy.
  `maxSwingDeg` measures how far hand +X deviates from the forearm
  +X (default 42°). `maxTwistDeg` is the magnitude of the signed
  swing/twist decomposition's local-X rotation (default 72°).
  These are fictional rig constraints, not ergonomic limits.

A candidate is evaluated at interval endpoints and middle poses,
then bounded between them using translation and quaternion angular
motion. Twist uses the projected quaternion pair `(w,x)`; swing
and forearm-up guards keep the decomposition away from singularities.
A witness can reject a candidate for position, swing or twist,
including a failure found only between authored keys. Grazing thresholds
or exhaustion of the optional `budget` can leave a candidate
`inconclusive`. An earlier unresolved candidate is never called good
just because a later authored grip fits.

`graspFrame.at(p,t)` scrubs the calculated frames, virtual wrist/grip
gap and relative angles. It needs the original successful result in one
invocation. This is complementary to [`limb.plan`](limb-contacts.md),
which authors the limb's positional constraints. There is no actual
bone binding, hand/prop collision, finger articulation, force, grip
ownership, visual evidence or live command.
