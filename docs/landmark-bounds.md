# Landmark Bounds: turn several screen marks into one bounded stage mark

Cam calibration starts with known **world points** and estimates a camera. Landmark Bounds does the inverse job: given several already calibrated **camera views**, it determines where the same marked feature could be in three dimensions. Instead of producing one overconfident XYZ from least-squares fitting, it keeps the complete convex uncertainty hull. A separate camera must support the whole hull before the mark is reusable.

Use this for scene labels such as the top of a doorway, the corner of a panel, or an authored prop pivot that you can identify in each view. It is not image recognition, automatic stereo, motion tracking, an object box, a mesh, or a visibility test.

## Describe the views and the marks

- Give each calibrated view a `pos:[x,y,z]` in one world frame, `rotDeg:[pitch,roll,yaw]` using Auteur's order-2 axes, and `imageSize:[width,height]`. Supply either vertical `fov` for square pixels and a centered pinhole, or calibrated `intrinsics:[fx,fy,cx,cy]` in pixels. If a view was cropped, resized or had lens distortion removed, the intrinsics must already be correct for those actual pixel coordinates. Do not mix unrelated coordinate systems, infer camera poses from this output, or use an uncalibrated distorted still.
- For each named mark, supply observations in distinct named views. `pixel:[x,y]` is continuous image-plane coordinates with +x right/+y down, consistent with the calibrated intrinsics. `errorPx` is a hard uncertainty half-width in both directions, or `[xHalfWidth,yHalfWidth]` for anisotropic marks. It is not a standard deviation or a confidence score. Use accurate bounds for the correspondence, not just apparent precision of display coordinates.
- Use two to five fit observations and one or two withheld observations of the **same static point** from independent camera positions and angles. A witness from the same camera origin with a different name or a zoom does not verify triangulation. Fit observations default to `role:"fit"`; mark withheld ones `role:"witness"`.

```js
const result = landmarkBounds.solve({
  views: {left: leftCalibration, right: rightCalibration, check: thirdCalibration},
  depthM: [.12, 160],
  minBaselineM: .15,
  minAngleDeg: 1,
  minWitnessAngleDeg: .4,
  maxSpanM: .35,
  marks: [{
    id: "signCorner",
    observations: [
      {view: "left", pixel: [379.4, 172.5], errorPx: [.5, .4]},
      {view: "right", pixel: [275.1, 172.5], errorPx: [.5, .4]},
      {view: "check", pixel: [330.4, 214], errorPx: 2, role: "witness"}
    ]
  }]
});
if (!result.accepted) return result;
return {
  result,
  nextShot: landmarkBounds.view(result, nextShotCalibration, ["signCorner"]),
  vertices: landmarkBounds.vertices(result, "signCorner", {limit: 12})
};
```

## How uncertainty is checked

Each fit-image rectangle defines four camera half-spaces. The intersection with each view's allowed axial depth produces a bounded 3D polytope. The tool enumerates valid triple-plane intersections in a locally centered coordinate system. It rejects missing parallax, an empty or degenerate fit, a hull cut off by a depth guard, or an accepted region wider on any world axis than `maxSpanM`. A depth clamp cannot manufacture precision.

A withheld view **does not tighten or solve** the fit. For a fit hull completely in front of a camera, both image coordinates attain their extrema at hull vertices. The exact projected x/y intervals therefore bound the whole hull without sampling. The witness only confirms if its marked rectangle contains those entire intervals and the hull is in the image. An insufficiently independent viewpoint or partial overlap is inconclusive, and disjoint intervals are a contradiction. When intervals overlap, the report does not assert pixel-level correspondences in the interior.

`bounded` means the supplied geometric controls meet those conditions; it is not proof the selected pixels depict that scene point. `partial` returns the usable subset. `view` reports the predicted bounds and full/edge/off-frame status in a new calibrated camera; it withholds an image point if the hull is behind or crosses the near projection plane. `vertices` pages the numerical world hull. Use the hull or outward-rounded axis bounds to judge safe tolerances. The `point` is a convenient representative vertex mean, not a separately observed coordinate. `view` and `vertices` only accept the original witnessed solve from the same script and cannot accept a failed mark.

Both cameras and markings are supplied. Camera calibration uncertainty is not propagated, and physical occlusion, live game state, camera leases, and actions are never checked. All results say `executed:false`, `visualConfirmed:null` and `worldClearance:null`.

Run `node --test tools/tests/landmark-bounds.test.mjs` for analytic stereo depth bounds, rotated view projection, refused contradictions and weak baselines, and a disconnected public MCP run.
