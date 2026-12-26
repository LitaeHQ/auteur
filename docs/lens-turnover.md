# Witnessed Lens Turnover

This workflow accepts **actual pinned** opaque sRGB lens chart stills from multiple
surveyed camera positions. It exports reciprocal native-size OpenEXR coordinate maps,
rectified PNGs and a checked source/proof ledger. If an entirely withheld photo or an
exported marker disagrees, there is no turnover folder. A supplied math-only lens
calibration is useful on its own; Lens Turnover adds physical photograph intake and
encoded-media verification without silently fitting the independent evidence.

## Source recipe

Call `lensTurnover.schema()` and `lensTurnover.plan(spec)` for the exact structure and
declared resources. They make no calls to the game, do not inspect files, and cannot
attest a lens or image. Keep the original shoot's separate file hashes; do not generate
expected hashes by rereading the files in the destination that you intend to verify.

- Supply format `auteur.lens-turnover/1`, a short title, `transfer: "srgb8"`, shared
  `imageSize: [width,height]` (each 128–480, at most 192,000 pixels) and the known
  vertical FOV and optical center. The latter is top-left normalized image edge
  coordinates, for example `[0.52,0.47]`.
- Supply three or four `plates`. Each has a distinct `id`, a `role` (`calibration`
  or `withheld`), single local PNG `file` and independently expected file `sha256`,
  surveyed `pos: [x,y,z]`, the corresponding `rotDeg: [pitch,roll,yaw]`, and `marks`.
  Roles require two or more calibration plates and at least one plate wholly
  withheld. Camera centers must be separately surveyed and geometrically apart; the
  same decoded image cannot substitute for an independent viewpoint even if its
  container bytes changed.
- A mark is `{id, role:"fit" | "check", world:[x,y,z], rgb:[r,g,b]}` with actual opaque
  compact sRGB color, surveyed world coordinates in metres, and a label unique within
  that picture. Calibration plates need four fit and four reserved check marks
  distributed into all four outer quadrants. Withheld plates carry check marks only,
  never as model data. Several distinct training radii per plate are recommended; a
  single-radius chart cannot separate higher-order radial coefficients.
- Keep the lens setting, sensor readout, FOV, optical center, picture size and
  orientation fixed. Input samples must be square. Do not mix focus/zoom/crop settings, unregistered information
  overlays, normalized JPEG/video exports, or other color profiles. No automatic pose,
  focal length, optical center, sensor crop, or tangential distortion fit is attempted.
  The measured model is conditional on the supplied survey and optical assumptions.

Optional gates in the schema separately control model fitting, reserved points,
wholly independent view reprojection, encoded rectified pixel residuals, minimum
witnessed radius and camera separation. Set them in advance for your known capture
resolution; an outlier is not silently discarded and a second model is not tried
after a held-out failure.

## Local turnover and reopening

```sh
node tools/export/export-lens-turnover.mjs --spec LENS.json --out NEW-directory
node tools/export/export-lens-turnover.mjs --spec LENS.json --verify EXISTING-directory
```

The report and every output are reproducible from the separately pinned originals.

- `undistort.exr` is sampled at ideal output pixels and points into the distorted
  original; `redistort.exr` is sampled at distorted output pixels and points into the
  ideal raster. R/G are Float32 lower-left, edge-normalized source UV. In a compositing
  application treat the maps as **data**, not as color-managed images.
- B is a separate support channel: 1 for valid sample centers within the witnessed
  radius, 0.5 for modeled-only radius, 0 when there is no valid source sample.
  The conservative radius is bounded by the least covered quadrant of each required
  role and view. Sparse surveyed marks support a **radial model**, not validation of
  every texture or independent confirmation of every pixel within that disk.
- `ideal-coverage.png` renders the same support for the rectified image: white
  witnessed-radius model, gray modeled outside it, black invalid. Original chart
  photos are not copied. `<plate>-rectified.png` uses native pixel dimensions and
  linear-light bilinear sampling from the actual serialized Float32 UV; invalid areas
  are black, not filled by guessing. There is no auto-zoom or crop.
- `report.json` pins original source files and decoded RGB, the selected radial model,
  fixed supplied pose parameters, exact withheld marks, measured source and saved PNG
  readback, outputs and coverage counts. Resampling measures optical mark positions;
  it does not establish physical truth of the rest of the scene or prove gameplay.

Treat a blocked diagnostic as a new acquisition task: verify the exact source lens
setting and surveyed geometry, correct visible marker placement/visibility, or gather
better independent edge views. Never widen a gate to report that a failed photograph
validated an otherwise useful model.
