# Fit a level fictional set to uneven supplied ground

Use `groundFit.plan` when a set has to stay level, but you have choices
about its placement or heading. Unlike picking a nearly flat scout
sample, this checks every part's footprint over the interpolated ground,
finds one shared deck elevation, and tells you what spacer heights your
selected patches would need. A rock underneath the middle of a platform
matters even when all four corners look low.

This example tries two platform orientations on an invented slope:

```js
const terrain = {origin:[0,0],stepM:1,heights:[
  [0,0,0,0],[0,.1,.2,.3],[0,.1,.2,.3],[0,.1,.2,.3],
]};
const layout = {
  anchors:{deck:{pos:[0,0,0]}},
  assets:{base:{model:"platform_example",source:"model",box:{min:[-.65,-.4,0],max:[.65,.4,.15]}}},
  props:{platform:{asset:"base",anchor:"deck",offset:[0,0,0]}},
};
const p = groundFit.plan({
  terrain, layout, anchor:"deck", worldKeepOut:{},
  candidates:[{xy:[1.5,1.5],yawDeg:0},{xy:[1.5,1.5],yawDeg:90}],
  feet:{
    left:{of:"platform",min:[-.58,-.06],max:[-.48,.06],maxShimM:.3},
    right:{of:"platform",min:[.48,-.06],max:[.58,.06],maxShimM:.3},
  },
});
if (p.state !== "planned") return p;
return {feet:p.footings, draft:groundFit.layout(p).spec};
```

The cross-slope orientation needs about 8.4 cm of maximum modeled
spacing instead of about 15.3 cm. Neither estimate says the surface
can bear weight, whether a single wedge will fit, or whether the
actual meshes have these feet.

## State which ground and box surfaces you mean

- Pass a single [scout-style height grid](scout.md) of 2–17 rows by
  2–17 columns. `origin:[x,y]` is world XY of `heights[0][0]`;
  columns grow in +X and rows in +Y, separated by `stepM` (0.25–3 m).
  Heights are absolute world Z, or `null`. If you already have a
  scout report, copy only `origin`, `stepM` and `heights`.
  This imports the numbers, **not** any scout clearance or provenance.
- Each cell splits on the lower-index-to-higher-index diagonal.
  Interpolation is planar on each triangle. A triangle with a null
  vertex is not interpolated. The algorithm clips an entire upright
  box footprint against known triangles, finding exact extrema of that
  piecewise-linear **model** at the clipped vertices. An off-grid area
  or a hole cannot be ignored just because all footing marks fit.
  This is not a continuous actual floor survey.
- Supply an authored `setLayout` with at most twelve scenery boxes,
  choose its reference `anchor`, and give 1–8 candidate world XY/yaw
  poses. Body bounds use each mark's already-scaled model box. All
  boxes are checked against modeled terrain, including any raised
  components. `bodyGapM` (default .01) adds floor clearance.
  `surfaceBandM` (default ±.01 m) widens the supplied terrain model's
  bounds; it does not bound unknown real bumps between measurements.
- Declare 1–16 foot patches. Each identifies a prop `of` without an
  existing `on` support. Its `min/max` are already-scaled **model-local
  XY**, bounded by that prop's footprint. The patch lies at its lower
  face, not at its world pivot's Z. Set `minShimM` (default 0),
  `maxShimM` (default .5), `maxReliefM` (default .10 m over the patch
  including the band), and `maxSlopeDeg` (default 22°).
  A result is a required **height range** over the patch, not an actual
  modeled flat shim, wedge, floor anchor or promise of contact.

## Solve and recheck the selected pose

The lowest allowed anchor Z must keep every underside above the
supplied ground and meet each minimum spacer. The highest allowed Z is
limited by every maximum spacer. Use optional `datumBandM:[lo,hi]`
to impose an absolute elevation range. A common elevation is required;
the tool does not move some feet separately to manufacture a fit.

Use `worldKeepOut` for explicitly observed destination-absolute
boxes, even if it is empty. Source world-fixed obstacles are replaced,
whereas anchor-relative scenery constraints move with the layout.
The fitter derives forbidden elevation bands using each pair's actual
modeled XY separation and the original layout clearance. When a low
pose is blocked, it can find a higher permitted pose without exceeding
the shim constraints. Every chosen pose is rechecked by ordinary
`setLayout.rebase`.

- **`planned`:** at least one proposed pose is checked. It chooses
  the lowest possible maximum required spacer height, then the
  lowest sum of those maxima, then input order. If `complete:false`,
  some candidates were uncheckable and the choice is only among the
  complete modeled results. `footings` gives the predicted spacer and
  terrain bounds plus the largest triangle slope and witness count.
- **`blocked`:** the supplied model rules out every candidate. The
  explanation distinguishes a bad initial relative layout, a steep
  foot patch, incompatible spacer bands, or destination obstacles.
- **`inconclusive`:** there was no checked choice and some relevant
  floor area was missing or outside the grid. Supply a broader or
  denser assessed grid rather than following an unknown result.

Keep the original plan. `groundFit.layout(p).spec` is an ordinary
authored set layout: inspect it, [export a prefab
draft](set-layout.md#export-a-prefab-input-without-starting-a-build)
or use its marks in another offline plan. No shim geometry is added.
It does not build anything and does not verify physical stability,
attachment, actual collision, occlusion, authorized settings, or imagery.

`node --test tools/tests/ground-fit.test.mjs` covers continuous
footprints over an invented central rock, missing triangles, analytical
destination altitude and disconnected MCP scout → fit → ordinary
layout export with zero game traffic.
