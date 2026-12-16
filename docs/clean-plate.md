# Recover supported clean-plate pixels, not guessed ones

A fixed-camera shot with someone walking through it can contain enough
separate views of the background to make a clean plate. Use
`cleanPlate.build` on **already aligned** frames with local foreground
exclusions. It copies a real unmasked RGB value only when several build
frames agree and withheld frames also support that value. It leaves disputed
or never-seen pixels **transparent**; it does not invent an image behind
the subject. Neither call moves a camera, reads a game, registers frames or
authenticates where pixels came from.

## Identify what each frame can contribute

In MCP **run**, supply the target dimensions and one record per frame:

```js
// Each one is a different opaque still on the same aligned raster.
// Image numbers are the attachments produced earlier in this same run.
const result = cleanPlate.build({
  width: 64, height: 48, region: [8, 8, 56, 40],
  controls: [[0, 0, 8, 8]],
  frames: [
    {id:"opening",role:"build",image:1,exclude:[[12,16,24,36]]},
    {id:"middle",role:"build",image:2,exclude:[[26,16,38,36]]},
    {id:"exit",role:"build",image:3,exclude:[[40,16,52,36]]},
    {id:"witness",role:"check",image:4,exclude:[[40,20,52,36]]},
  ],
});
return result;
```

- Use an `image` attachment number, a canonical base64 `png` string
  (opaque, noninterlaced RGB8 or RGBA8), or an `rgb8` base64 string
  holding exactly width × height × 3 row-major bytes. Do not mix formats,
  encodings or looks that apply different color transformations. The PNG
  reader refuses animation, keyed transparency and profile-changing
  ancillary chunks. It does not interpret ICC, HDR or color ramps.
- Frame size is 8–480 pixels per side, at most 129,600 pixels. Use 3–9
  distinct RGB rasters, up to 6 build and 3 check frames and 4 MiB total
  base64 text. Geometry is in integer **source raster** pixels from top left;
  each rectangle is `[left, top, right, bottom]` with exclusive far edges.
  The output images are cropped to `region` (default entire frame).
- Exclude the subject in each relevant input, plus its shadows, reflections
  and disturbed edges. Use up to twelve exclusion rectangles per frame.
  A visible foreground of unchanged color can pass numerically if you
  leave it unmasked in all views. Identical decoded RGB images are refused
  even if encoded differently or given different time labels. Different
  pixels still don't prove independent captures or a fixed camera.
- Supply 1–3 disjoint unchanged control patches of at least sixteen pixels
  each, outside every exclusion. Use distinct textured patterns, not a
  solid wall. The tool checks their texture per input and compares every
  frame pair on those patches. By default, the worst pair may exceed
  `controlTol8:4` channel levels at no more than `controlChangePct:2` percent
  of control pixels. `controlTexture8:8` is the minimum RMS spread of RGB
  values across a patch. Good controls don't prove alignment over the scene.
  Never relax them to make a changing scene look stationary.

## Read the evidence before reusing a pixel

For each pixel, the model requires `minBuild:2` usable build samples
by default. All unmasked build values must agree pairwise in each channel
within `tol8:3`. It chooses a real build sample closest to the others by
summed max-channel distance; ties follow input order. It does not average
colors. At least `minCheck:1` unmasked withheld sample must exist, and
all such samples must fit every admitted build value within `checkTol8:5`.
Withheld frames never select output colors or provide replacement pixels.

The output plate PNG stores fully opaque supported pixels and alpha zero for
everything else. The optional **separate** mask is light neutral for supported,
blue for too few build samples, red for conflicting build values, amber for
too few withheld samples and violet for disagreement with a withheld view.
`regions` gives bounding boxes in the original raster, not an exact boundary
or the number of separate holes. If controls fail, neither image is emitted.
If no pixel survives controls and comparison, only the diagnostic mask can
be emitted. An attachment-budget issue can prevent export without changing
what the numeric checks found; reduce the frame/region or omit the mask.

`complete` means every requested pixel met these **numerical** requirements;
`partial` means some did. Neither tells you whether the image really depicts
an empty set, or whether the cut, lighting or composited shot looks right.
Keep the source footage and inspect the resulting plate independently.

To explain a hole, use the original report within that same script:

```js
return cleanPlate.trace(result, [[18,20],[42,24]]);
```

This shows which input frames were masked, the actual unmasked build/check RGB
values, the measured channel disagreements where assessed, and the copied
frame and value, if any. Probe indices refer to the full input raster. A copied
report isn't a trace receipt, and a trace doesn't read any new files or frames.

Run `node --test tools/tests/clean-plate.test.mjs` for masked synthetic
reconstruction, repeat/drift rejection, pixel provenance and a disconnected
public MCP run that checks the two actual PNG attachments.
