# Rehearse a virtual clasp around a cylindrical handle

A wrist can land on the right handle without the thumb or fingers
actually fitting. `fingerWrap` finds a static arrangement of virtual
digits from offered contact sectors and bend alternatives. It tests
each three-link finger against the declared cylinder and then against
the other fingers, rather than considering three neat joint positions
an adequate grasp.

```js
const p = fingerWrap.plan({handle:{radiusM:.10,lengthM:.45},digits:{
  index:{axialM:.055,root:[.27,.09],lengthsM:[.09,.08,.05],
         anglesDeg:[0,20],padM:.016},
  middle:{axialM:0,root:[.275,.07],lengthsM:[.09,.08,.05],
          anglesDeg:[0,22],padM:.016},
  thumb:{axialM:-.06,root:[-.27,-.09],lengthsM:[.09,.08,.05],
         anglesDeg:[180,160],padM:.019}
},opposition:[{a:'index',b:'thumb',minDeg:145}]});
if (p.state !== 'planned') return p;
return fingerWrap.inspect(p);
```

In this invented rig the index and middle pads can use the same
contact angle because their axial spacing is sufficient. Moving
those virtual roots together can invalidate the combination even
if each isolated digit still reaches the cylinder.

## Describe the virtual frame and available poses

- `handle` names a cylinder radius (.015–.6 m), `lengthM` (.05–2 m),
  optional world `origin` at its axial midpoint, and optional `axis`
  and `right` directions (defaults +Z and +X). The projection of
  `right` into the transverse plane defines zero angle; the axis
  crossed with that direction defines positive angular movement.
- Give 2–6 named `digits`. Each `root:[u,v]` and `axialM` places
  its base, and `lengthsM` is its three segment lengths. The whole
  digit is modeled in its own plane perpendicular to the cylinder
  axis. A single `padM` per digit (default .014 m) is the same
  capsule radius for all of that digit's segments and its rounded
  distal contact pad. An `edgeM` buffer (default .01) keeps the
  pad on the side face, away from either hard cylinder end.
- Each digit has 1–12 offered `anglesDeg` around the handle.
  Optional `tiltsDeg` (default `[0]`, up to five values from -65°
  to +65°) change the final segment's approach angle relative to
  the inward radial direction. `branches` tries the signed elbow
  bend of the proximal two links (default `[1,-1]`).
  `flexDeg` gives two separate ranges for the angles between
  neighboring links, default `[[2,160],[0,150]]` from straight.
- `opposition` pairs name two known digits and constrain the
  smaller angular gap with `minDeg` and optional `maxDeg`
  (default 180). `betweenM`, default .006 m, is the requested
  capsule-to-capsule surface clearance between different digits.

The solver fixes a fingertip pad centre by the declared sector and
uses distal approach to solve the last joint. The first two segments
then have an ordinary two-branch inverse kinematic solution. Each
full segment must stay outside the radius-expanded cylinder, allowing
the modeled tip pad to touch. Inter-digit capsules use exact closest
distance between their centreline segments in parallel transverse
planes plus the offset of those planes. The local geometry isn't
accepted until a compatible assignment passes together. A bounded
search prefers earlier entries in the supplied sector/tilt/branch
lists. A cutoff can be `inconclusive`, or leave a found result with
`optimalAmongSuppliedChoices:false`.

`fingerWrap.inspect(p)` returns world roots, joints, tip pad centres,
and modeled surface points for the original successful result. Combine
this with [`graspFrame`](grasp-frame.md) when you also need an authored
wrist orientation, but ensure both use the same declared rig axes and
frame placement. Solving either one doesn't bind or move the other.

No closing trajectory, flesh deformation, palm clearance, collision
among adjacent links of one digit, surface friction, forces, load,
real grasp stability, game animation, live contact or visual evidence
is established.
