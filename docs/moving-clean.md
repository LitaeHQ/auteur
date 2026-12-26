# Moving Clean Stage

Recover a background from several **supplied calibrated views** when the
camera translated between takes. This is not a single 2D stabilization:
near and far surfaces move differently. If you already have pixel-aligned
images and no depth, use [Clean Plate](clean-plate.md) instead. If you only
want a draft novel view without withholding separate camera evidence, use
[Depth Plate](depth-plate.md).

## Use the proof, not a pretty thumbnail

1. Supply 2–4 **build** cameras and 2–3 separate **witness** cameras, all in
   one coordinate frame. Each needs its actual opaque SDR PNG or RGB8,
   little-endian uint16 axial depth, and a byte raster of shared surface
   labels. Mark transient objects with per-source exclusions. A surface
   label is a caller-provided identity, local to this stage, not a class
   assigned from the picture. Keep the witness views out of any prior
   fitting of the plate you're trying to validate.
2. Choose the exact target camera and raster of the reconstruction.
   Declare separate textured, unchanged target controls at known surface
   IDs. Optionally require named repair rectangles on particular surfaces.
   The compositor will not alter a protected control.
3. Build. Inspect the support map and use `trace` on at least one wanted
   pixel, one independent control and a hole. Deliver to an actual
   occupied **target-camera** still only if the plate qualifies and the
   original target bytes agree at the protected controls and untouched seam.
   The repair is atomic: no output picture if a requested pixel or one
   pixel of the eight-neighbor exterior seam lacks support.

The shared ideal-pinhole Depth Plate rasterizer projects source samples into
the target with a z-buffer; it never interpolates across missing or excluded
vertices, changed IDs, depth discontinuities or large triangles. All nearest
build votes must agree. A held-out camera that supplies a closer surface (or
a different surface ID at the same depth) vetoes the background even when
other cameras agree; otherwise the chosen nearest build needs the requested
number of separate consistent witnesses. Only the build layer contributes
output color (an actual build source's perspective-correct interpolation,
not a witness average). Frames with identical decoded RGB and camera
centers closer than the configured floor cannot count as new evidence.
These checks do **not** authenticate camera positions or image origins.

### Local file workflow

Create `job.json` near files you explicitly want to read. Schematic entry
for one camera; add the remaining build and witness entries with different
positions and independent files:

```json
{
  "target": {"pos":[0,0,0],"rotDeg":[0,0,0],"imageSize":[64,40],"intrinsics":[60,60,32,20]},
  "sources": [
    {
      "id":"build_a", "role":"build",
      "view":{"pos":[-0.9,0,0],"rotDeg":[0,0,0],"imageSize":[96,60],"intrinsics":[60,60,48,30]},
      "pngFile":"takes/a.png", "depthFile":"takes/a.depth16le",
      "surfaceFile":"takes/a.surface8", "maskFile":"takes/a.exclude8"
    }
  ],
  "controls": [
    {"id":"front_fence","rect":[11,10,19,17],"surface":2,"minTexture8":5,"maxDelta8":1},
    {"id":"wall_fence","rect":[43,12,56,25],"surface":1,"minTexture8":8,"maxDelta8":1}
  ],
  "requires":[{"id":"repair_area","rect":[27,13,38,27],"surface":1}],
  "repair":{"target":{"pngFile":"occupied.png"},"rects":[[27,13,38,27]],"seamTol8":0}
}
```

```sh
node tools/post/restore-moving-clean.mjs --spec job.json --out NEW_review_folder
```

Paths are explicit, bounded regular files under the specification directory;
no URL, file search, escaping paths or replacement output folder. Exit
`0` means the requested deliverables are ready, `1` is a checked refusal
which keeps the diagnostics, and `2` is invalid input or output setup.
`report.json` binds source RGB, encoded bytes, depths, surfaces, mask and
target calibration to the plate/evidence raster digests. It binds the actual
destination still and effective permission mask to the output, and records
the actual emitted PNG hashes. Inspect unqualified `diagnostic-nonqualified.png`
only as a diagnostic; it must not be used as approved replacement footage.

For a reproducible running fixture with six independently generated views,
two true depth layers, moving occluders, an actual destination still and
three adversarial changes, run from the repository:

```sh
node --test tools/tests/moving-clean.test.mjs
```

### Disconnected MCP

Use the same object from the file example with encoded payloads rather than
file names: `png` (or `rgb8`), `depth16le`, `surface8`, `mask8` are
canonical base64. Move `repair` out of the build spec; it is the second call's
argument. For independent replay, put the earlier `proofKey` in
`spec.expectedKey` and refuse any mismatch.

```js
const plate = movingClean.build(spec);
if (plate.state !== 'qualified') {
  return movingClean.trace(plate, [[32,20]]);
}
const repair = movingClean.deliver(plate, {
  target: occupied,
  rects: [[27,13,38,27]],
  expectedKey: plate.proofKey,
});
return { plate: plate.images, repair };
```

If `build` blocked before producing diagnostic pixels (for example
`plate_key_mismatch` or `projection_budget`), return that report instead of
calling `trace`. The output PNGs are attachments; the receipt is not a
substitute for a picture. `trace` requires the original same-script object.
Optional `attach:false` computes a portable proof without PNG attachments.

## Conventions and boundaries

- Target/source dimensions 8–320 per side, at most 76,800 pixels per raster
  and 165,000 supplied source pixels combined. Camera `fov` is vertical in
  degrees; alternatives are `intrinsics:[fx,fy,cx,cy]` or vertical FOV, not
  both. Coordinates are ideal pinhole pixel centers, in meters and degrees,
  with camera forward along local +Y. Calibrate/undistort before supplying.
- Depth is **optical-axis depth**, packed uint16 little-endian at
  `unitM` (default 0.001), not range from the camera. Zero depth, zero
  surface label, mask byte 255, or an `exclude:[[l,t,r,b],...]` rectangle
  removes the vertex. All rectangles are half-open integer pixels. Mask
  bytes are exactly 0/255, one byte a pixel; no resampling or smart edge fill.
  Optional delivery `mask8` narrows the allowed rectangles, never extends
  them. Destination opaque RGB outside it is bitwise preserved; composer
  uses PNG RGB/sRGB code values, not automatic grading, alpha interpretation
  or color profile conversion.
- Defaults are two agreeing build plus two withheld samples, minimum
  author-supplied baseline 4 cm, first-layer depth tolerance 2.5 cm, 8/12
  code values of agreement (build / witness), and 10 code values of
  destination seam tolerance. Strict control gates can be tighter. Drive
  the fit with calibrated depth and repeated light, not with larger
  tolerances when actual geometry or exposure changed.
- The alpha plate shows only cross-validated scene samples. Where near
  camera geometry blocks independent evidence, there is a hole even if a
  single attractive image shows something. The opaque color control map
  indexes `counts`; `trace` shows explicitly which observations were
  admitted. A qualified **repair area** doesn't imply full-frame coverage.
- No inferred depth, dynamic or view-dependent transparency/reflections,
  distortion estimation, inpainting, source authentication, rendered
  visibility guarantee or game calls. This is an offline image product
  from caller-supplied data, not game capture or a release decision.
