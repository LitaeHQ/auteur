# Pick a practical lamp mark and two measurements

`practicalLayout.plan` helps choose **where to put the existing hanging bulb** in
a fixed view. It fits no lamp or camera, predicts no light and works with the
game closed. Ask **help** for `practicalLayout.plan`.

```js
const patch = x => ({
  center: [x, 10, 1.5], right: [1, 0, 0], up: [0, 0, 1], sizeM: [2, 2],
});
const plan = practicalLayout.plan({
  view: { pos: [0, 0, 1.5], target: [0, 10, 1.5], fov: 48, width: 640, height: 360 },
  target: patch(-2.5), control: patch(3),
  fixture: { min: [-0.2, -0.2, -0.3], max: [0.2, 0.2, 0.3] }, // illustrative envelope
  colour: [255, 0, 128],
});
return plan;
```

- **Patch measurements:** supply separate stationary matte surfaces, in metres
  with perpendicular right/up axes. Their cross product points out of the side
  to be filmed. Use the actual fixed capture view, vertical FOV and output
  dimensions (not the monitor resolution). No rolled or vertical camera.
  An ROI is a rectangle inside the projected surface, after the same
  integer-pixel expansion used by the capture comparator. Overlap, tiny
  footprints, back faces, clipping and near-plane uncertainty block the plan.
- **Fixture mark:** give a conservative axis-aligned box in world-axis metres
  relative to the hanging bulb's pivot at its default orientation. Its bounds
  are **supplied**, not inferred from the model. Override the defaults with
  up to 24 `offsets`: triples of right, outward, up relative to the **target**
  plane. `keepOut` can contain up to 24 axis-aligned world min/max boxes.
  The entire supplied bulb envelope must be outside the padded frame
  or behind the lens, not just its pivot. It cannot overlap a supplied
  keep-out or the conservative enclosing box of either patch.
- **Control separation:** compare the farthest corner of the target with the
  nearest point on the *whole* control rectangle. The control must be at
  least `minControlGapM` farther from the pivot (default 0.25 m).
  The farthest target corner must be within `maxTargetM` (default 8 m).
  Eligible marks are ordered by shorter farthest-target distance, then
  greater control separation. This is a geometric filter, not an estimate of
  emitter position, power, falloff, shadow, glare, occlusion or exposure.

If blocked, inspect `problems` and the candidate `reasons`; replace measurements,
keep-outs or offsets rather than forcing a mark. At most `limit` candidate rows
are displayed (default 6, max 8); `summary` gives the full evaluated totals.
A plan with good geometry does not resolve a creative direction such as
“cast a sharply edged shadow,” or confirm the destination is loaded or clear.

After checking the actual camera, loaded site, paint and visibility, bind a fresh
leased camera ID and explicit offline Story Mode to
`recommendation.takeArguments`. See [the practical take](practical.md) for running
the off → colour → off test. Confirm target and independent control with **fresh**
pictures; exclude moving objects, sky, lamp geometry and bloom. If the clip size,
pose, matte region or environment changes, replan and take a new baseline. A
large pixel response alone does not establish that the light cast the intended
pattern, and the fixture removal receipt is still required.
