# Depth Survey: find independently checked planar patches

Depth Survey turns a supplied calibrated axial-depth image into candidate connected planar patches. A patch is not accepted just because its pixels look locally flat. Each usable point must also agree with at least one separately positioned depth image, while deeper inconsistent observations veto that point. The output is useful geometric evidence for an authoring agent. It is not a collider, filled scene, semantic object label, or live survey.

## Input and workflow

Supply a reference view and one or two withheld views. Every camera is already calibrated in a single world coordinate system and observes the same static scene. The tool does not calibrate, move or synchronize cameras.

Each record takes `{view,unitM,depth16le}`, `{view,unitM,png}`, or `{view,unitM,image}`. `view` gives `pos`, Auteur `rotDeg`, and `imageSize:[width,height]`, plus either centered vertical `fov` or `intrinsics:[fx,fy,cx,cy]`. Depth must be **axial distance forward**, not Euclidean distance along the ray: decode as code × `unitM` (default .001 m). Raw data is packed little-endian uint16, zero unknown. A PNG is untagged noninterlaced RGBA16 data with equal RGB depth codes and full alpha for valid values, as in `stereoPlate.solve`. Raster sizes are 8–192 pixels per side, up to 16,000 samples per view. Reused decoded depth data, a repeated camera center or an insufficient baseline is not independent evidence. For an exactly uniform real plane from a side translation even honest identical depth values can therefore be inconclusive.

```js
const scene = depthSurvey.solve({
  reference: {view: originalCamera, unitM: .001, image: originalStereoDepth},
  witnesses: [{view: otherCamera, unitM: .001, image: otherStereoDepth}],
  maxPlanes: 4
});
const points = depthSurvey.point(scene, [[10,12],[30,11]]);
const owned = points.points.find(p => p.patch);
const triangles = owned ? depthSurvey.patch(scene, owned.patch, {limit: 8}) : null;
return {scene, points, triangles};
```

Local two-axis depth gradients seed connected regions with similar orientation and small residuals. Unknown, grazing and abrupt-depth neighborhoods cannot bridge regions. A region's centered plane is fitted from the reference only and the residual is checked. Classification as “near vertical”, “near horizontal” or “sloped” describes orientation, not a wall/floor object claim. Fit guards include a bounded maximum plane count, minimum points, normal-angle tolerance, depth-change guard and independent camera baseline angle. Values in the report are world-coordinate predictions based on the provided cameras.

## What counts as a witness

The patch projection picks a nearby pixel center in each eligible withheld camera, computes the **plane intersection at that actual ray**, and checks that it reprojects near the same source region. It does not confuse two neighbors at the same UV with one exact 3D point.

- A sufficiently close withheld axial depth supports the sample.
- A nearer withheld depth can be occlusion: it is not evidence that the proposed patch is absent. If another view has a match and no conflicting deeper sample, the point may still be supported.
- A deeper valid reading than the fitted plane contradicts that sample. Other views do not cancel the contradiction.
- Out-of-view, grazing, missing-depth or improperly separated views do not establish anything.

The returned evidence PNG colors the accepted patch IDs and separately marks shape or witness failures. The `point` API has no supported position for a hole. `patch` pages actual source-world triangle vertices with consistent orientation. Only triangles whose three neighboring lattice vertices have independent support on one region and pass the depth-jump guard are exported. No inferred fill, full-object extent or physics is implied between measured samples. A region too small to make triangles stays unknown even if some individual samples agree.

An identical reprojected geometry number remains weaker than actual render or rig evidence. The report always keeps `executed:false`, `visualConfirmed:null` and `worldClearance:null`. Run `node --test tools/tests/depth-survey.test.mjs` for dual planes, local occlusion/deeper contradictions, masked boundaries, strict depth formats, and a public disconnected MCP geometry survey.
