# Extract a model foreground from controlled backdrops

If the subject stays still while the **known** backdrop changes, the
changes in the resulting pixels can estimate how much backdrop is showing
through. Use `dualMatte.solve` for several *aligned* backdrop/subject
pairs, then use `dualMatte.composite` to preview a different supplied
backdrop. Both tools work offline. Neither detects a subject in a single
frame, aligns a camera, operates a game, or verifies a physical surface.

In MCP **run**:

```js
// Each image number comes from an opaque PNG produced earlier in this run.
const spec = {
  width:64, height:48, encoding:"srgb8",
  controls:[[0,0,8,8]], region:[8,8,56,40],
  pairs:[
    {id:"blue",role:"build",background:{image:1},subject:{image:2}},
    {id:"amber",role:"build",background:{image:3},subject:{image:4}},
    {id:"mint",role:"check",background:{image:5},subject:{image:6}}
  ]
};
const m = dualMatte.solve(spec);
if (!m.supported) return m;
return {matte:m,probe:dualMatte.composite(m,{image:7})};
```

The first two settings calculate an alpha candidate. The third is separate
and **doesn't choose** the foreground colors. A model foreground pixel can
appear in the extraction only after all applicable numeric checks pass,
including re-compositing the actual saved 8-bit matte onto the withheld
background. Use backgrounds with clearly different per-pixel colors; a
label change doesn't make two exposures independent.

## Prepare the pairs

- Each pair has `background` (the same frame without the subject) and
  `subject` (with the subject on that background). Supply 2–3 build pairs
  and 1–2 withheld check pairs. Each image is a plain `{rgb8}` canonical
  base64 RGB byte raster, `{png}` for a still opaque noninterlaced PNG, or
  `{image}` for a local same-script PNG attachment number. The tool
  rejects animated, profiled or transparent PNG inputs. It does not open
  external files, paths or URLs.
- Declare `srgb8` or `linear8` for the supplied code values, consistently
  across every pair and any replacement set. Use one fixed exposure and
  orientation. The tool converts sRGB to linear before modeling alpha and
  does not accept a guessed HDR transfer curve. Pixel dimensions are
  8–480 per side with at most 76,800 total, and the total encoded source
  input may not exceed 5 MiB. Output is always sRGB straight RGBA.
- Choose 1–3 unchanged textured control rectangles (at least 16 pixels
  each) that are outside the subject and outside the changing backdrop
  area. A fixed frame edge or a painted patch can help. The tool compares
  each control to its first plate, and background to subject within each
  pair; it blocks when any control moves beyond `controlTol8` (default
  3 codes) or there isn't enough texture. These local patterns do **not**
  establish registration anywhere else.
- Each rectangle is `[left,top,right,bottom]` in full-image pixels, far
  edges exclusive. The optional reconstruction `region` crops all
  result PNGs to that rectangle. Keep your input images and report next
  to the output; do not confuse full-frame and crop coordinates.

## What qualifies a pixel

For supplied linear-light vectors, the model is
`subject = alpha * foreground + (1 - alpha) * background`. The least
squares fit uses how the build backdrops and the corresponding subject
frames change, not color similarity to a preselected key. The build
colors must differ by at least `minBuildSpan` (default 0.23 linear
normalized max-channel difference) and at least one held-out color must
differ from **every** build color at that pixel by `minCheckSpan`
(default 0.13). Duplicate full-raster backgrounds are refused regardless of
encoding or role.

Impossible coefficients, very low but nonzero alpha below `minAlpha`
(default 0.035), and reconstruction errors beyond `tol8` (build, default
3 input code levels) or `checkTol8` (withheld, default 5) don't get filled.
A quantized zero alpha has to reproduce the known backdrop. Bounds and
the withheld test are about the supplied scalar-alpha model, not ground
truth. Empty foreground and unsupported pixels both have alpha zero in
the **matte image**. Use the paired evidence mask to tell them apart;
`counts` and `legend` carry the exact distinctions.

The replacement composite uses the encoded matte with the actual new
opaque backdrop. Known clear pixels show the replacement backdrop;
unsupported pixels remain alpha zero in the composite. Failure to attach
the matte/mask is explicit and does not change the numeric acceptance.
The matte receipt and the replacement operation must be used within one
script. A copied report can't retrieve an original matte.

The model assumes unchanged foreground color and coverage: tinted glass,
refraction, shadows on swapped backplates, spill, pose changes, blur,
lighting differences, camera motion or exposures can break that
assumption without an identifiable cause. Even a matching held-out
re-composite is not a segmentation, authenticity or in-game appearance
claim. Inspect the results and the uncertainty mask in your actual target
compositor before reusing them.

`node --test tools/tests/dual-matte.test.mjs` checks analytic byte fixtures,
sRGB linearization, contradictory held-out evidence and actual disconnected
MCP matte, mask and composite PNGs.
