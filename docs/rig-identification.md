# Infer a hinge or slider from supplied movement reads

A rotating prop's pivot isn't necessarily its model origin. Rather than
building a rig around a guess, use `rig.identify` to test whether independently
observed root poses fit **one** rigid hinge or slider and carry an accepted
geometry candidate to another scene. This is the reverse of
[`rig.solve`](rig-solver.md), which assumes a joint is known and chooses its
values to hit marks. No game object, asset, attachment or joint is inspected.

```js
const frames = [0,24,48,72,16,61].map((deg,i) => {
  const x = deg * Math.PI / 180;
  return {startMs:i*100, endMs:i*100+10, poses:{
    gate:{pos:[Math.cos(x),Math.sin(x),.5],rotDeg:[0,0,deg]}
  }};
});
return rig.identify({frames,part:"gate",checks:[4,5]});
```

These invented reads support a hinge along parent +Z, passing through
`[0,0,.5]`. The origin at `[1,0,.5]` is the part's starting mark, not a
pivot. Add 0.2 m of vertical displacement to the last withheld position.
The training fit still works, but the independent check is now a contradiction.

## Collect distinct, comparable reads

- Use 6–40 ordered pose brackets like those copied from
  [continuity](continuity.md). Give one observed `part` role and optionally
  a distinct `parent` role on the same row. The fit subtracts the **measured**
  moving reference pose, including its 3D orientation, not a fixed world
  animation. Without a parent, the supplied world frame is the reference.
  Two roles in a read bracket does not establish exact simultaneity or prove
  physical parentage, attachment, or correct identity.
- Reserve 2–12 distinct zero-based `checks` (not row 0); at least four
  other rows, including the rest pose at row 0, remain fitting controls.
  Move through multiple distinct states. A stationary copy or repeated
  hold does not supply independent excursion; at least two appreciably
  different withheld states must be compatible. Longer than 90 ms for a
  single pose read or loss of either required role leaves the result
  inconclusive. The model tests supplied snapshots, not speed or what
  happened in gaps.
- For a hinge, the fitter compares relative orientation changes, estimates a
  shared axis from the dominant vector of the authored rotations, then solves
  the two observable pivot coordinates perpendicular to the axis using
  parent-local origin displacements. Movement exactly **on** the hinge line
  can leave the part's origin stationary; its rotation can still provide
  useful evidence. The reported pivot is the point along the inferred axis
  nearest the measured rest origin. Nothing here can distinguish points
  farther up or down that same line or locate a real pin.
- For a slider, fit the dominant displacement line through the measured rest
  origin, and require constant orientation. The returned axis uses a stable
  sign convention; values can be positive or negative. Neither mechanism
  models helical screws, two joint axes, play, flexibility, scale changes,
  animation blends or forces.

The withheld rows do not set the estimates of axis, pivot, rest or line.
For an individual hinge row, its measured orientation supplies a principal
joint angle and then the model checks full rotation and position consistency.
For a slider row, its measured projection along the axis supplies displacement
and the model checks lateral offset and rotation. An accepted held-out state
therefore confirms only that **the supplied pose fits the same curve**, not
that the tool predicted its exact time or actuation from unrelated sensors.

## Decide whether to carry the geometry forward

`identified` provides `rigPart:{offset,rotDeg,joint}` in the reference
frame. Supply an exact model and conservative box before passing that part
to [`rig.plan`](prop-rig.md). Attach it to the correct parent in the **new
authored rig**, or place it in an equivalent stage frame with an independent
anchor. The candidate contains no model, entity handle, permission or
executable timeline. Choose key values explicitly; use the signed principal
degrees only as clues and check rotation branch and sweep. Copying an
observed pair of `+170°/-170°` principal angles does not give a continuous
turn. Reads near a 180° branch leave hinge identification unresolved.
`start` / `limit` page the associated sample diagnostics; no key times
are inferred.

`blocked` means the supplied poses contradicted the observable candidate
models. `inconclusive` covers insufficient motion, weak hinge pivot
sensitivity, ambiguous angular branch, indistinct withheld states,
competing mechanisms, and any unportable geometry. A single compatible
model is a useful candidate, not proof this is the only mechanical explanation.
`models` separates fit and holdout position/rotation errors. Default
limits are 0.035 m/2.5°, 0.1 m fitting slide excursion, and 18° fitting
hinge excursion. Axis concentration and the reported first-order hinge
`pivotMPerM` sensitivity guard against small exact fits that extrapolate
poorly; the sensitivity assumes the estimated angles/axis are fixed.
The acceptance comparison uses the exportable millimetre/millidegree
geometry and sample values, not hidden extra digits.

A portable model still needs known bounds, swept path checks, independent
actual action/appearance and cleanup checks before use. `rig.at` gives
predictions for camera planning, not new measured poses. Run
`node --test tools/tests/rig-identification.test.mjs` for synthetic
moving-reference recovery, false positives and real disconnected MCP
identification → draft → coverage. No live motion or footage is used.
