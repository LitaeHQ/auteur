# Depth-ordered refraction proxy

`refractionStage.preview` paints declared solid boxes through the same
calibrated finite interface as [Refraction Stage](refraction-stage.md).
It's useful when a landmark's ideal ray can pass through an aperture but
you also need to know whether a **second authored proxy covers it**.
It can model air/water or a parallel pane, not curved or animated water.

```js
const p=refractionStage.plan({
  interface:{
    origin:[0,0,0],normal:[0,1,0],rightHint:[1,0,0],sizeM:[12,10],
    nearIOR:1,farIOR:1.333
  },
  views:{
    hero:{pos:[0,-3,0],rotDeg:[0,0,0],imageSize:[800,600],fov:60}
  },
  targets:{lamp:[2,5,1]}
});
const check=refractionStage.inspect(p,"hero","lamp");
const proxy=refractionStage.preview(p,{
  view:"hero", width:192,height:144,compareMatched:true,
  boxes:{
    lamp:{pos:[2,5,1],min:[-.25,-.01,-.25],max:[.25,.01,.25],colour:"#f57138"},
    control:{pos:[-1,-1,.4],min:[-.12,-.01,-.12],max:[.12,.01,.12],colour:"#57d95c"}
  },
  focus:["lamp","control"]
});
return {
  modeledShiftPx:check.shiftPx, png:proxy.review.image,
  boxes:proxy.review.palette, frames:proxy.review.frames,
  visualConfirmed:proxy.visualConfirmed
};
```

The left panel is a **matched-index control**: keep the camera,
entry and exit apertures, pane thickness and whole scene unchanged, but
set all optical media to the camera-side index. The right panel uses
the authored indices. In this example the far orange proxy moves, with
an ideal target-center shift of about 29 source pixels; the near green
control stays fixed. The raster measures the center of opaque box
coverage, which can differ slightly from a point landmark.

## Inputs and result

- Use the original `refractionStage.plan` in the same MCP invocation.
  `view` defaults to the genuinely chosen view, or name any original
  camera-side view explicitly. A view with a blocked target may still
  be rendered to diagnose the stop. This does not turn a blocked goal
  into a passing one.
- `boxes` is a map of 1–12 solid oriented box proxies, each with
  world `pos`, local `min/max`, optional `rotDeg` in Auteur's camera
  convention and optional `#rrggbb` colour. Each OBB must be wholly
  on the near side or wholly beyond the far face; intersecting boxes
  and boxes embedded in a pane are refused. Split the box or supply
  smaller authored components on either side. An opaque near box can
  block any far proxy regardless of its optical path.
- Render at 64–320 × 48–180 samples per view. Every sample maps back to
  the original calibrated source pixel center; another display aspect
  stretches the proxy without changing its normalized UV. The report
  flags a downsample raster with a different original aspect. With
  `compareMatched:false`, render only the refracted view. With
  `attach:false`, return all metrics but no PNG.
- `review.palette` and `review.viewport.stats` give the row order and
  columns for per-role frame `stats`: projected hits, visible pixels,
  hidden by near medium, hidden by same medium, equal-depth ties.
  "Projected" already includes the finite optical path and is not the
  same as visible. Per-focus `focusProjected` and `focusVisible` are
  normalized sampled bounds in each tile, or null when no pixels
  support them.
- `opticalPaths` counts transport outcomes independently of opaque
  coverage. `sampleClasses` partitions the painted or diagnostic
  outcomes, so a near foreground object can hide a region that would
  have suffered total internal reflection. Exit- and entry-clipped
  rays, reserve edges, total internal reflection, critical and grazing
  rays have different diagnostic colors where not covered. The PNG
  carries an offline-proxy label. No reflected scene is painted for
  total internal reflection.
- Transport and depth use at most 500 m of geometric ray distance per
  sample; a box enclosing the camera exposes its true exit face rather
  than an invented near clipping surface. The data are **finite
  point-sampled model evidence**, not continuous visibility or material
  reflectivity. There is no game, capture, BSDF, dispersion, Fresnel
  blending, side-wall geometry or physical visibility claim.

## Shared ray model

The renderer asks Refraction Stage for the same unrounded transport
that powers its inverse `trace`: the incident ray up to the entry,
its checked entry/exit positions, and the emergent ray direction.
It then tests the original opaque boxes on the appropriate segment,
not against an unrefracted far-side screen projection. The frontmost
near hit takes precedence; otherwise, the nearest reachable far hit
wins. Coplanar/equal-depth owners are reported as a tie rather than
chosen by declaration order.

Run `node --test tools/tests/{refraction-stage,refraction-preview}.test.mjs`
for both existing point geometry and the new proxy depth/PNG coverage.
