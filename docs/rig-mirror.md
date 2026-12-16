# Mirror performance keys without losing the opposite hand

A director asks for a gesture on the other side of a shot. Negating
a yaw channel or swapping bone names may look plausible but move the
wrist off the reflected mark, especially when left and right bones
have different bind axes. `rigMirror` mirrors the authored world pose
and expresses the result in each target joint's own bind-local
coordinates. It then independently rebuilds the exported pose to
check protected world points.

```js
const p = rigMirror.plan({rig:{
  pelvis:{parent:null},
  left:{parent:'pelvis',offset:[-.2,0,0],restQuat:[0,0,.3826834324,.9238795325]},
  right:{parent:'pelvis',offset:[.2,0,0]},
  leftTip:{parent:'left',offset:[-.2121320344,.2121320344,0]},
  rightTip:{parent:'right',offset:[.3,0,0]}
},pairs:[['left','right'],['leftTip','rightTip']],
frames:[
  {atS:0,root:[1,0,0],rotations:{}},
  {atS:1,root:[1,0,0],rotations:{left:[0,.3826834324,0,.9238795325]}}
]});
if (p.state !== 'planned') return rigMirror.at(p,1);
return {mirror:rigMirror.keys(p), audit:p.audit};
```

This invented left arm has a rotated bind frame. Its neutral segment
still mirrors the right arm. The mirrored right tip reaches the
reflection of the left tip; its local rotation is not merely the
opposite sign of one input component.

## Describe the rig and the reflection

- `rig` supplies 2–24 named joints with one `parent:null` root.
  Every nonroot needs an explicit `offset:[x,y,z]` relative to its
  parent's bind frame in metres. `restQuat` is the unit XYZW
  bind-local rotation (identity if omitted). The root bind offset
  is zero; the world translation belongs to each frame.
- `pairs` are disjoint `[left,right]` joint-name pairs. Joint
  roots are fixed under the identity mapping; every nonpaired joint
  maps to itself. Counterparts' parents must also be counterparts.
  Unpaired centreline joints are common; a single-sided accessory
  that's left unpaired can fail the positional audit.
- `plane:{origin,normal}` supplies any explicit world mirror plane,
  by default through world origin with normal +X. The root translate
  is reflected about that plane. Reflected rotations use axial-vector
  handedness, not the polar-vector rule used for points.
- `frames` contains 1–20 ordered key poses with `atS`, world
  `root:[x,y,z]` and sparse `rotations:{name:quatXYZW}`. The
  convention is parent world rotation × bind-local rotation ×
  authored local delta; missing deltas are identity. The result uses
  the same convention in target joint names. Rotation signs are
  kept consistent across neighboring keys.
- All target joints are audited against the reflected source world
  position at each authored key. `positionM` is the default
  tolerance (.018 m); `protected:{rightTip:.002}` sets a stricter
  or more permissive threshold per target joint.

The planner removes each source joint's neutral world orientation
before reflecting its pose delta, then reapplies the target joint's
neutral world orientation. It exports local deltas, independently
runs forward kinematics on them and compares their actual modeled
positions with the reflected source. An asymmetric target bind
can still miss the intended position because the bone lengths
remain unchanged. The result is `needs-retarget`; no approximate
contact correction or automatic IK is hidden in the output.

`rigMirror.at(p,index,{joints})` inspects any stored key, even if
one of the protected landmarks prevented export. `rigMirror.keys`
returns bounded pages of accepted world root and local delta keys
(`fromIndex`, `limit`, `nextIndex`). Both need the original plan in
the current invocation. The audit is **at keys** only. Changing
interpolation, collision, asymmetrical contact placement, physical
binding, live game behavior and actual visual readability need
separate validation.
