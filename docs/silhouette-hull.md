# Recover a fictional outer envelope from several silhouettes

`silhouetteHull` gives a virtual set planner a bounded outer shape when
several calibrated views have known **convex** outlines but no vertex
correspondences. It intersects perspective cones and checks an independently
withheld viewpoint. This is different from `landmarks.triangulate`, which
recovers particular marked points. No scene image, game asset, world
identity or ground-truth mesh is discovered by this tool.

```js
const square = [
  [444.444444,444.444444],[555.555556,444.444444],
  [555.555556,555.555556],[444.444444,555.555556]
];
const q = {
  bounds:{min:[-2,-2,-1],max:[2,2,3]},
  views:[
    {id:"front",role:"fit",pos:[0,-5,1],target:[0,0,1],fov:90,size:[1000,1000],silhouette:square},
    {id:"right",role:"fit",pos:[5,0,1],target:[0,0,1],fov:90,size:[1000,1000],silhouette:square},
    {id:"left",role:"check",pos:[-5,0,1],target:[0,0,1],fov:90,size:[1000,1000],silhouette:square}
  ]
};
const p = silhouetteHull.plan(q);
if (p.state !== "screened") return {state:p.state,reason:p.reason,checks:p.checks};
const draft = silhouetteHull.box(p);
return {envelope:p.envelope,held:p.checks,placeholder:draft.spec};
```

This synthetic example used silhouettes of a unit cube. The resulting hull
is **larger** than the cube (about 1.33 m³), even though it covers the
withheld outline. The withheld intersection-over-union is about 0.71.
The triangulated surface is the boundary of the reconstructed **outer
envelope**, not the hidden or concave object's true mesh.

## Supply bounded, calibrated views

- `bounds` is an explicit virtual stage search box in metres (X right,
  Y forward, Z up). Clipping by this box is a prior assumption, not
  observed enclosure. `priorLimited` lists surviving prior faces so
  uncertain bounds cannot be mistaken for independently measured ones.
- Use three to eight uniquely named camera views, at least two `role:"fit"`
  and at least one `role:"check"`. A view supplies eye `pos`, aim
  `target`, optional `up` and `nearM`, vertical `fov` in degrees and
  image `size:[width,height]` in pixels. The pinhole model assumes
  square pixels and undistorted views. The withheld camera must be
  separated from every fit eye by the declared `minBaselineM`.
- Supply three to twelve strictly convex vertices in contour order (either
  winding), top-left pixel coordinates. Do not repeat the first vertex or
  use clipped silhouettes at the image edge. A convex outline drawn
  around a nonconvex object can only support that **outer** outline; no
  concavities, thicknesses or surfaces within it are inferred.
- `marginPx` enlarges only the fitting contours. `minBaselineM` and
  `minAngleDeg` protect against fitting from nearly coincident eyes or
  collinear sight lines. They test conditioning, not camera authenticity.
  The camera near planes can also limit a fitted shape; see `nearLimited`.

## Read the result and keep the distinction

For each withheld view read both `coverage` (fraction of the supplied check
silhouette covered by the predicted envelope) and `iou` (intersection
divided by union). The first detects missing silhouette; the second detects
overreach even when every supplied outline pixel is covered. `minCoverage`
defaults to 0.95 and `minIoU` to 0.6. A withheld envelope that crosses the
image frame or near plane is not accepted. The withheld shape never changes
the fit.

`silhouetteHull.mesh(originalPlan,{start,limit})` provides vertices and a
page of outward indexed triangles for inspection, including which cone or
prior supplied each face. `silhouetteHull.box(originalPlan,{paddingM})`
requires a screened result and emits a separately labeled `setLayout`
**placeholder**. Re-check clearance against the actual surrounding draft
before any further use. An original receipt only works within the same
MCP script; a serialized summary cannot supply the private geometry.

Nothing here establishes rendered visibility, usable clearance, physical
identity, object scale without calibrated input, or readiness to launch
a game. Results explicitly retain `executed:false`, `visualConfirmed:null`
and `worldClearance:null`.

The portable tests are `node --test tools/tests/silhouette-hull.test.mjs`.
