# Recreate a camera from surveyed stage marks

Trying to match a previous shot when only a plausible camera estimate and
frame marks survive? Use `cam.calibrateMarks` to fit a local virtual
camera to supplied 3D controls and manually corresponding pixels. This is
the reverse of [`landmarks.triangulate`](landmarks.md), which assumes the
views are known and estimates the world points. It does not read a screenshot,
find a matching feature, inspect a real game camera or change anything.

```js
const marks = [
  {id:"a",world:[-2,7,-1],pixel:[371.428571,564.285714]},
  {id:"b",world:[ 2,7, 2],pixel:[628.571429,371.428571]},
  {id:"c",world:[-2,10,2],pixel:[410,410]},
  {id:"d",world:[ 2,10,-1],pixel:[590,545]},
  {id:"e",world:[-3,8,2],pixel:[331.25,387.5]},
  {id:"f",world:[ 3,9,-2],pixel:[650,600]},
  {id:"g",world:[ 0,6,2],pixel:[500,350],role:"check"},
  {id:"h",world:[ 1,10,1],pixel:[545,455],role:"check"},
];
return cam.calibrateMarks({
  imageSize:[1000,1000],
  prior:{pos:[.3,-.4,.1],rotDeg:[1,2,-2],fov:96},
  marks,
});
```

This invented example recovers a camera near `[0,0,0]` facing +Y
with a vertical field of view of about 96.026°. Move the final check's
marked pixel 20 px sideways. The fitting marks still agree, but there is
no reusable camera: a held-out control disagrees.

## Supply actual marks and a credible local starting point

- Use 6–16 mutually distinct fitting marks covering the frame and **three
  dimensions** of the surveyed set, plus 2–8 other marks with `role:"check"`.
  Pick static corners, bolts or tape marks with known XYZ in one stage
  coordinate system. Spread controls across depth and across both image axes.
  Six marks on the same flat wall are insufficient for this method, even
  with a fixed lens. A repeated point with a new label does not add support.
- Give original native-raster `imageSize:[width,height]` and top-left
  continuous pixel positions, e.g. first pixel centre `[0.5,0.5]`. The
  solver assumes an ideal pinhole camera with square pixels and a centered
  principal point. Remove letterbox/padding during measurement and use the
  full uncropped projection. Unknown crop, shifted or squeezed lenses,
  distortion, warped imagery, moving props and wrong correspondence are
  **not** modeled. A small fitted error does not justify those assumptions.
- The prior uses world metres and order-2 XYZ degrees. `bounds.positionM`
  is a bound per world axis (default 3 m); `bounds.angleDeg` a bound per local
  Euler offset (default 16°); `bounds.fovDeg` bounds change of vertical FOV
  (up to 12° by default, respecting the available lens range). Use
  `fovDeg:0` for a known fixed vertical FOV. That value is then held fixed,
  not independently estimated by the method. Give a prior facing the
  controllers with positive depth, not a flight across the whole city.

The solver refines a bounded set of deterministic starts against actual pixel
reprojection error on the **fit** marks. The extra controls are never
part of the estimated objective, although they can rule out a local
candidate. For another independent check, mark more points or compare
with fresh camera data yourself. No mark is quietly discarded, and the
solver searches locally, not exhaustively across imaginable cameras.

## Decide whether to reuse the view

- `calibrated` provides a `camera` with `pos`, `rotDeg`, vertical `fov`
  and `imageSize`. The output checks those exact transportable values at
  millimetre/millidegree precision, including both fit and holdout pixels.
  If that precision alone breaches the specified limits, no camera is
  returned. Use `limits.maxErrorPx` and `maxHoldoutPx` to set the worst
  accepted pixel error (defaults 2 and 2.5 px).
- `blocked` means the fitter could not satisfy fit pixels or the withheld
  marks. Each applicable `rows` entry includes a predicted pixel and
  residual, or a failed depth check. Investigate suspect coordinates before
  loosening a tolerance. `inconclusive` covers weak geometry, insufficient
  prior candidates, a solution at the search boundary, competing locally
  compatible cameras, unstable sensitivity, or export precision. These
  states do not return a camera.
- Local sensitivity derives from the fit projection Jacobian. Position,
  local rotation and focal diagnostics are first-order responses per unit
  of combined residual perturbation, not standard errors, probabilities,
  worst-case calibration error or a unique camera proof. Apply
  `limits.maxMPerPx`, `maxDegPerPx` and `maxFovPerPx` to withhold unstable
  views. Compare the conditioning with the size of the stage and the image
  location you intend to use. Check `geometry` for spread along the image
  and away from the best-supported anchor plane.

You can pass an accepted view directly into
[`landmarks.triangulate`](landmarks.md) **with another independently
calibrated, separated view** to estimate a point not used in calibration.
Do not infer the original camera's current pose, game FOV or actual
visibility from this fit. Retain the source marks/assumptions and inspect
real footage independently. No camera movement, lens setup, files or
permission to control a session is produced.

Run `node --test tools/tests/camera-calibration.test.mjs` for synthetic
camera/lens recovery (including roll and a pole orientation), wrong
withheld correspondence, weak geometry, wire precision and the real
offline MCP handoff to triangulation. No game or actual imagery is used.
