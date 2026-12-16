# Find one body pose for several stage contacts

An actor has to keep both shoes on their marks while putting both hands
on a counter. Placing the feet, pelvis and hands independently can give
four plausible numbers that no single puppet can actually reach.
`contactPose.plan` searches one permitted body volume and several
authored headings for a **shared** pose. The limb tips stay on the
supplied marks; the tool changes the modeled pelvis position and yaw.

```js
const p = contactPose.plan({
  body:{min:[-.1,-.13,.8], max:[.28,.13,1.02],
        prefer:[0,0,.9], yawsDeg:[0]},
  contacts:{
    leftFoot:{lengthsM:[.52,.52],offset:[-.15,0,0],pole:[0,1,0],
              mark:[-.16,0,0],sole:{halfM:[.11,.16]}},
    rightFoot:{lengthsM:[.52,.52],offset:[.15,0,0],pole:[0,1,0],
               mark:[.16,0,0],sole:{halfM:[.11,.16]}},
    nearHand:{lengthsM:[.29,.31],offset:[-.24,0,.48],pole:[0,-1,0],
              mark:[-.40,.30,1.28]},
    farHand:{lengthsM:[.29,.31],offset:[.24,0,.48],pole:[0,-1,0],
             mark:[.92,.10,1.36]}
  },
  support:{marginM:.025}
});
if (p.state !== 'planned') return p;
const h = limb.plan(contactPose.hold(p,1).limbPlan);
return {pose:contactPose.inspect(p), hold:h.state};
```

In this invented scene the preferred body point cannot reach the far
hand target. Moving the body sideways lets all four modeled contacts
coexist. Dropping the far target instead would be a different brief.

## Describe the puppet and stage

- `body.min`, `body.max` are world XYZ bounds in metres (±250 m;
  each axis interval may be fixed, up to 5 m wide otherwise).
  `body.prefer` is an aesthetic preference, not a required point.
  Give 1–16 distinct `yawsDeg`, interpreted modulo 360°. Positive
  Z yaw turns +X toward +Y; offsets and bend poles rotate with this
  yaw. `preferYawDeg` defaults to 0; `yawCostMPerDeg` defaults to
  .002. The preference cost sums root displacement and
  shortest yaw difference times that weight.
- Give 2–4 named `contacts`. Each has two `lengthsM`, a local root
  `offset` (e.g. shoulder/pelvis offset), a nonzero local bend direction
  `pole`, and an exact world `mark` for the tip. `flexDeg:[min,max]`
  defaults to [5,155] degrees from straight; `minPoleAngleDeg` defaults
  to 8. Nearly collinear and too folded limbs can fail independently of
  the maximum distance. `inspect` reports each realized root, knee or
  elbow, tip, reach margin, flex and pole angle.
- Mark **one or two** contacts as support soles by supplying
  `sole:{halfM:[x,y],yawDeg}`. All supporting marks must be on the
  same stated Z plane; sole yaw is in world coordinates and defaults
  to 0. The virtual support polygon is the convex hull of those
  rectangles. It is not a detection of shoes, floor or support force.
- `support.comOffsetM:[x,y]` is an authored local projected
  centre-of-mass offset (default [0,0]), not an estimated anatomical
  mass. It rotates at each proposed yaw. Its world projection must
  stay at least `support.marginM` (default .025 m) inside every hull
  edge. Tell the tool about the support you intend; a hand mark
  contributes no support unless deliberately modeled as a sole patch.

The planner checks exact proposed poses and cuts out search boxes that
cannot satisfy the support, reach or bend-pole inequalities. It uses
distance-to-box bounds for minimum and maximum reach and projection
bounds for pole alignment. A found pose is valid in this declared
model, but you should check `preference.withinRequestedGap` before
assuming that its cost is within `optimalGapM` (default .004 m) of
the best cost in the supplied search domain. `gapUpperM` bounds
the remaining difference; changing allowed yaws changes the domain.

`blocked` only means the supplied domain was excluded, within numeric
model tolerances. `inconclusive` can mean a small unresolved box
(the `resolutionM` cutoff, default .003 m) or running out of visits
(`budget`, default 6000). Neither result establishes what a real rig
can do. Try refining the authored domain if the distinction matters.

`contactPose.inspect(p)` and `contactPose.hold(p,durationS)` use the
original plan within the same invocation. The hold export rotates the
local geometry into world offsets/poles and emits a fixed body track
plus constant target holds for [`limb.plan`](limb-contacts.md). It
doesn't animate getting into or out of the pose.

Static support here is only a prescribed point and convex hull. There
is no rig, retarget map, muscle/force calculation, animation, hand
orientation, surface normal, mesh or limb collision, runtime game
contact, or visual success. Rehearse and capture the actual performance
separately before saying it worked.
