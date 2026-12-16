# Focus-breathing calibration and a stable rack

A focus pull can look like an unwanted zoom: the angle of view changes and
the optical center may move as the distance setting changes. **BreathFit**
measures that change from matched stationary chart marks, tests it on
withheld data, then budgets the shared crop for a stable focus rack. Use it
after choosing the focus story (for example with `focus.plan`) if you have
lens-specific mark correspondences. It is not a focus motor, distortion
correction, depth warp or general shot stabilizer.

```js
// Synthetic example for orientation; replace observations with measured
// normalized marks from the same stationary chart, setup and sensor mode.
const marks = {
  a:[.2,.23], b:[.76,.21], c:[.22,.71], d:[.72,.69],
  e:[.46,.33], f:[.54,.74]
};
const observed = (scale, center) =>
  Object.fromEntries(Object.entries(marks).map(([k,p]) =>
    [k,p.map((x,i) => center[i] + scale*(x-.5))]));

const model = breathFit.calibrate({
  raster:[1920,1080], marks, holdout:["e","f"], tolerancePx:1,
  knots:[
    {focusM:8, observed:observed(.94,[.48,.52])},
    {focusM:2, observed:observed(1.14,[.55,.47])}
  ],
  checks:[
    {focusM:3.2, observed:observed(1.04,[.515,.495])}
  ]
});
if (model.state !== "calibrated") return model;

const p = breathFit.plan(model, {
  keys:[{atS:0,focusM:8},{atS:2,focusM:2}],
  camera:{pos:[0,-6,1.1],rotDeg:[0,0,0],fov:48},
  guardPx:1.5
});
if (p.state !== "planned") return p;

const f = breathFit.frame(p,1);
const centre = breathFit.map(p,1,[[.5,.5]]);
const review = breathFit.preview(p, {
  boxes:{parcel:{pos:[0,0,1.1], min:[-.85,-.08,-.7], max:[.85,.08,.7]}},
  focus:["parcel"]
});
return {
  gate: p.gate, retained: p.gateArea,
  rawCrop: f.rawSourceRect, rawCentre: centre.points[0],
  proof: review.review.image, visualConfirmed: review.visualConfirmed
};
```

The example intentionally creates roughly 21% apparent size growth between
raw endpoint views, and moves the optical center by seven percent of width.
Post-compensation the virtual object stays put at both ends. The fixed
reference gate retains 76.5% of its area, rather than inventing border
pixels when one setting crops tighter than the others. The PNG is a labelled
proxy sheet: raw/stable opening above raw/stable ending.

## Evidence contract

- Calibrate with the same stationary camera, chart, focal/zoom setting,
  image dimensions, no stabilization, and known focus settings. Points have
  named IDs and normalized U/V coordinates from the top left. The reference
  chart can be one reference image or a normalized model for the same
  viewpoint. Use 5–24 matched marks, at least three widely spread
  noncollinear training marks, and at least two held-out mark IDs. Supply
  all marks at each setting; rescue missing measurements separately.
- At each of 2–10 `knots` the solver fits just one common scale and two
  principal-point coordinates, using no held-out points. It measures the
  worst training and withheld residuals in supplied-raster pixels. Then 1–24
  unseen `checks` test interpolation without refitting. Each check setting
  is strictly inside a knot interval. If a checked point fails the
  tolerance, no available model is issued. A rotation, depth shift or
  asymmetric scale may leave residuals this intentionally small model
  refuses rather than absorbs.
- `breathFit.plan` interpolates **reciprocal focus distance**, not metres,
  between the focus keys. Every traversed calibration interval must have a
  passing unseen check. Unprobed intervals and extrapolation are refused;
  holding a directly measured knot is fine. A passing check is still only
  a bounded observation at a specified setting, not proof of optical
  behavior at all settings or on another lens.
- The output has its own optional `outputAspect`, a preferred `anchor`
  in reference UV, and a minimum retained `minGateArea` as a fraction of
  the reference image (default .15). It chooses the largest rectangle of
  that shape inside the common gate with center closest to the anchor.
  A raw border guard (default 1.5 px) is added to the largest **observed**
  residual. This is room for interpolation, not a statistical guarantee
  about unmeasured lens behavior.
- For every authored sweep, invert the guarded sensor edge at both ends and
  each spanned optical knot. Either coordinate of an inverted edge between
  knots is a ratio of affine functions of reciprocal focus with positive
  denominator; extrema are endpoints. Intersect the rectangles in
  reference coordinates and never pad the resulting area. All this is
  continuous for the declared model, not based on sampled frames.
- `frame` returns the input sampling rectangle in raw UV at any authored
  time, suitable for resampling with the person's editor. `map` supplies
  exact point correspondence in either direction and flags out-of-gate
  positions, without silently clamping. The numerical model and timing
  work without a `camera`; it enables virtual preview, not any connection.
  `preview` needs the raw/output/raster aspect to match. For alternate
  aspect obtain the individual views, which say whether Auteur's proxy
  renderer can represent the FOV and optical-center position.
- An original calibration or plan is needed within the same invocation.
  An edited copy, a screenshot, or only a printed success state is not a
  valid solve. The tool emits no video and does not touch the running game.
