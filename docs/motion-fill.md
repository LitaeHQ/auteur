# Witnessed Motion Fill

Fill bounded missing **native-grid** poses on a fixed-camera practical
shot without inventing unseen texture. You give actual sparse endpoint
images, binary visible owner masks, per-layer opaque silhouettes, a separate
empty background, and independent between-key pictures. This is a
controlled stage tool, not optical flow on arbitrary footage, a
camera-motion solve, a slow-motion speed setting or game capture.

## Prepare a fixed-camera stage

- Keep the lens, exact raster, original framing, lighting and color encoding
  fixed. Supply a separate empty background and 1–5 disjointly named textured
  reference patches that remain unchanged and outside every moving layer.
  The supplied background and uncovered pixels at every anchor must agree.
- Author 1–4 opaque **translating** layer templates, in fixed front-to-back
  order. A layer template is one binary 0/255 raw byte per local pixel.
  Declare 2–3 well separated, uniquely colored fiducials at known local
  half-integer pixel centers on each opaque layer. Measured anchor marks
  must agree with one integer translation. Objects never rotate, deform,
  change scale or change relative depth order under this model.
- Supply actual 2–12 endpoint stills and one full-raster binary **visible
  mask per layer per endpoint**. Endpoint masks must exactly match the
  projected opaque owner, including how one layer hides another. At every
  interval also provide a separately acquired/held-out intermediate frame;
  keep at least one other dense-grid address unobserved. The tool does not
  copy the witness into its output, or fit camera, motion or texture to it.
  Duplicate decoded pictures cannot stand in for independent observations.
- A local texel seen at both endpoints must agree, and the renderer uses
  one of those observed colors, not an average of incompatible texture.
  A local texel seen once can be carried from that actual endpoint. A
  texel seen never, or contradicted, blocks delivery if any part of it is
  visible at a generated address. It stays transparent in the diagnostic.
- Intermediate positions interpolate the measured 2D translation on the
  exact dense frame grid. Every raster pixel is split at the actual
  translated texel boundaries. The nearest opaque support at every covered
  subcell is area-integrated in linear light and encoded back to RGB. This
  is not a continuous shutter exposure or proof of the real trajectory
  between samples.

## Local file setup

Use `format:"auteur.witnessed-motion-fill-brief/1"`. These are schematic
individual rows (add all required original endpoints and separate
intermediate witness pictures in each interval). The declared dense rate
is the delivery clock; address inputs on that grid, not on independent
approximate playback times.

```json
{
  "format":"auteur.witnessed-motion-fill-brief/1",
  "size":[100,70],"rate":[24000,1001],
  "background":{"pngFile":"empty.png"},
  "layers":[{
    "id":"slat","size":[14,21],"templateFile":"slat.mask8",
    "markers":[
      {"id":"slat_a","localCenter":[3.5,3.5],"rgb":[244,63,38]},
      {"id":"slat_b","localCenter":[10.5,16.5],"rgb":[248,216,30]}
    ]
  }],
  "anchors":[{
    "sourceFrame":100,"pngFile":"source-100.png",
    "maskFiles":{"slat":"visible-slat-100.mask8"}
  }],
  "witnesses":[{"sourceFrame":101,"pngFile":"separate-101.png"}],
  "controls":[{"id":"wall","rect":[2,2,12,10],"minTexture8":14}]
}
```

With a full brief, run:

```sh
node tools/export/export-motion-fill.mjs --spec inputs.json --out NEW_review --frame 105
```

The optional frame selects exact-address generated picture/support and
withheld PNGs. Omit it to inspect a useful first intermediate or the first
refused frame. Files are explicit bounded local regular PNGs and raw
`.mask8` files under the specification directory. The CLI uses FFmpeg and
ffprobe, refuses an existing output folder, and independently decodes and
validates emitted native frame bytes and timestamps. Exit 0 means the
complete lossless native fill was available; 1 means evidence refusal and
no movie; 2 means invalid input/output setup or unavailable encoding tools.

- `witnessed-motion-fill.mov` is the actual complete PNG/RGB24
  picture sequence on its exact dense clock, no audio or retiming.
- `native-motion-addresses.json` distinguishes preserved
  `actual_anchor` from `generated_with_independent_witness` and
  `generated_unobserved`, binding every raster/source digest and frame.
  An independently checked model is not original footage. The MOV
  starts at file-local time zero; the sidecar preserves original indices.
- The separate support PNG shows real stage background, texels carried
  from both endpoints, texels carried from only one, double-hidden
  unknowns or contradictions. In the case of refusal, preserve diagnostics
  and do not substitute a placeholder film or delete the failing frames.
- Intake limits: native dimensions 24–320, at most 40,000 pixels, 38
  output frames, 5 MiB total encoded input, anchor gaps 3–12 (default
  max eight). Real sample-area workloads are bounded; reduce the raster,
  frame count or number of layers rather than ignoring known gaps.

## Disconnected MCP

Supply canonical `png` (or `rgb8`) for images, `template8` for local masks,
and `masks:{layer:base64}` for the supplied full-raster visible owner masks.
Binary masks use raw one byte per pixel, exactly 0 or 255. Local paths
aren't interpreted by the MCP. An exact earlier `fillKey` in
`expectedKey` binds source/witness picture, masks, calibration policy,
timing and exact generated bytes for the same brief.

```js
const p = motionFill.plan(spec);
if (!p.clock) return p;
const f = motionFill.frame(p, p.failedFrames[0] ?? p.clock.firstFrame + 1);
const result = motionFill.handoff(p);
return { state:p.state, reason:f.reason, witness:f.witness, images:f.images,
  handoff:result.state };
```

The complete independently generated fixture runs with
`node --test tools/tests/motion-fill.test.mjs`. Real supplied masks,
background and markers scoped to the stated fixed-camera model are
required. Unsupported changes in exposure, focus, camera, warping,
translucency or uncontrolled shadows need their own tools, not larger
fitting tolerances. Nothing here certifies an actual camera or motion,
source provenance, world geometry, gameplay, or release approval.
