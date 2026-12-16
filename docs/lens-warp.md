# Reuse a radial lens calibration across shots

A camera fitted to ideal straight rays can chase the wrong pose if the lens
bends edge marks. Use `lensWarp.fit` when you have already surveyed the
world controls **and know the camera geometry** for one or more reference
shots. It fits the symmetric radial distortion separately. If all you know
is a loose starting pose, [cam.calibrateMarks](camera-calibration.md) is not
a way to establish both that pose and this lens model at once.

## Fit marks, then rectify an independent shot

This example invents a square camera and manual correspondences. No image
is opened. The final two marks are kept out of the fit.

```js
const view={pos:[0,0,0],rotDeg:[0,0,0],fov:90,size:[1000,1000]};
const rows=[[-4,-3],[5,-3],[-1,2],[-7,6],[3,4],[-6,0],[7,6],[-3,1]];
const marks=rows.map(([x,z],i)=>{
  const u=x*50,v=-z*50,r2=(u*u+v*v)/500000;
  const scale=1-.18*r2+.04*r2*r2;
  return {id:"m"+i,view:"stage",world:[x,10,z],
    pixel:[500+u*scale,500+v*scale],use:i<6?"fit":"check"};
});
const p=lensWarp.fit({views:{stage:view},marks,maxFitPx:.2,maxCheckPx:.2});
if (p.state!=="fitted") return p;
const expected=lensWarp.project(p,view,[[6,10,5]]);
const corrected=lensWarp.rectify(p,view,[[790,270]]);
return {model:p.model,checks:p.checks,expected,corrected};
```

Here the ideal pinhole and one-term model miss the training threshold,
while `k1=-.18,k2=.04` predicts the withheld pixels. Add 10 pixels to one
**check** mark to see a refusal, not a stronger fitted lens or a secretly
discarded mark. An accepted radial fit means agreement on your inputs,
not positive identification of the lens or actual camera.

For a new shot with **the same FOV and image aspect**, pass that shot's
size and known principal point to `lensWarp.rectify`. Its position and
rotation are not used in that inversion: provide the new shot's camera
prior if those are still unknown. When the principal point is centered,
the returned `ideal` pixels can go into `cam.calibrateMarks` with that
prior and noncoplanar known world marks. If it is not centered, that
camera tool has a different projection assumption; don't give it the
shifted coordinates as if the lens were centered.

## What to report

- Supply 1–6 named explicit `views:{pos,rotDeg,fov,size,opticalCenter?}`.
  World XYZ is in metres; rotations are ZXY `[pitch,roll,yaw]` degrees;
  `fov` is vertical and `size:[width,height]` is native raster pixels
  (64–8192 each). Coordinates are continuous from the top left. The
  optional principal point `opticalCenter:[u,v]` is a fraction of size,
  default `[.5,.5]`; each component .25–.75. Use square pixels without letterboxing, nonuniform
  stretch or crops. Provide the same aspect and known FOV in each view;
  resolution can vary. Any actual lens setting change needs its own marks.
- Supply 6–64 `{id,view,world,pixel,use}` marks, with at least four fit
  marks overall, and three fit plus two withheld check marks per view.
  Use at least six fit marks with a spread of radii for a two-term fit.
  Put distinct checks toward the margins as well as an area used by
  the shot. Repeating the same ray or measured pixel within a view
  is not independent. An image corner may not be a sensible control
  if its undistorted ray falls outside the bounded model.
- `maxFitPx` and `maxCheckPx` default to .75 pixel, per worst mark at its
  original view's scale. The solver tries the ideal, one-term, then
  two-term model and takes the first invertible candidate whose largest
  **training** residual fits. The **checks only veto** it. Do not iterate
  the candidate selection against the same check marks and call that
  an independent test.
- The model maps `radius → radius×(1+k1×radius²+k2×radius⁴)`; radius
  is in half-image diagonals around the supplied principal point.
  The monotonicity check includes the interior derivative extremum over
  the entire certified disk, not just observed radii. It doesn't prove
  the real lens is radial there. `supportRadius` is the smallest of the
  training and check edge radii across views; it is a scalar coverage
  cue, not a surface of verified rays. Rows beyond it are explicitly
  marked `beyond-witness-radius` even if their model remains invertible.
- Use `project` and `rectify` with the original successful result in one
  **run**. They accept 1–32 marks and report outside-radius/depth cases
  without extrapolating. `inFrame` describes the result, not whether the
  original observation was visible. Retain the supplied marks to repeat
  the calibration rather than reconstructing an original fit from JSON.

The model cannot separate erroneous camera pose, focal length, crop,
rolling shutter, decentring, or tangential distortion from bad marks.
It never uses live game state or modifies pixels, captures, lens settings
or displays. `visualConfirmed` and `runtimeCamera` stay null.

`node --test tools/tests/lens-warp.test.mjs` includes a disconnected MCP
handoff to camera calibration: the raw marks fail its pixel threshold,
while rectification recovers the pose of an independently modeled shot.
