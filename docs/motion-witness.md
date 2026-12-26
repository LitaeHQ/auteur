# Turn fixed marker views into a witnessed sampled 3D track

Witnessed Motion starts with known cameras and actual supplied image bytes,
not a camera solve or a guessed subject. At each authored frame address it
fits a world point using only the labeled **fit** cameras. One or two
separately provisioned **withheld** cameras must reproject the final
editable point correctly. A disagreement on a withheld view cannot move
the fit or be written off as an outlier.

## Supply a small measured scene

An `auteur.motion-witness/1` spec declares:

- An already calibrated common `imageSize:[width,height]` (64–480 pixels
  each, at most 120,000 pixels) and reduced `rate:[numerator,denominator]`.
  Use one fixed undistorted centered pinhole per view. Give 3–4 distinct
  `views:{id,role,pos,rotDeg,fov}` rows in the array: at least two fit
  views, at least one separate withheld view, known stage XYZ metres,
  order-2 ZXY Euler degrees and vertical FOV. A second name for the same
  lens origin does not count as an independent camera.
- Two to six `controls:{id,rgb,world}` in the array, with separately
  surveyed static positions; known, non-overlapping distinctive RGB8
  signatures. These are required **in every input view and frame**. A fixed
  control must match its known camera projection. It is not adjusted
  to explain a moving target or camera drift.
- One to three `targets:{id,rgb,minTravelM?,maxStepM?}`. A point's optional
  minimum travel is its furthest sampled distance from its starting
  measured point. The maximum step is between adjacent submitted frames
  only; it is not a continuous velocity claim.
- Two to 32 contiguous exact native `frames` with
  `{frame,images:{viewId:{file,sha256}}}`. Provide each independently
  acquired local opaque SDR PNG with the expected SHA-256, including for
  the withheld cameras. Shared frame labels are the author's declared
  correspondence, not an observed exposure/synchronization proof. Do not
  repeat one image under two different view names.
- Optional bounded `detector` color and compactness settings and `gates`
  for fit residual, withheld residual, fixed-control residual, metric
  baseline, parallax, depth, and sensitivity in metres per pixel. The
  supplied geometric sensitivity is not a statistical confidence interval.

View marks must be single compact color components. Missing, clipped,
fragmented, duplicate, or ambiguously colored evidence is refused rather
than guessed. A failed native frame prevents a complete editable track;
the local command returns per-frame decoded source digests and evidence
diagnostics, with no output folder.

~~~sh
node tools/export/export-motion-witness.mjs --spec track.json --out NEW-directory
node tools/export/export-motion-witness.mjs --spec track.json --verify EXISTING-directory
~~~

`motionWitness.plan` or supplied-source help checks the offline contract
without opening images. The actual CLI decodes all declared PNGs locally,
triangulates only the fit markers with the existing calibrated-landmark
solver, and checks the **exact Float32 exported position** on all cameras
including the withheld views. The resulting `motion.glb` has named
translation channels with `STEP` keys. Stage axes `[X,Y,Z]` map to glTF
`[X,Z,-Y]`; key seconds start at zero on the originally supplied rational
clock. `world-track.json` retains exact native frame addresses and sampled
world coordinates. Blender may show the positions on its own timeline grid,
so check imported timing against the exact receipt. A displayed STEP hold
between keys is not a measured continuous path.

Verification reruns the original actual PNG measurements and compares the
exact receipt and editable glTF bytes. Without trustworthy original camera
models and authored correspondence, it does not prove acquisition sync,
continuous movement, recognition or identity, camera calibration, a live
game world, physical clearance, or release approval.
