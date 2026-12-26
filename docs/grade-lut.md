# Turn a measured SDR shot match into a portable LUT

`grade.fit` compares corresponding colors; this tool turns an eligible
match into a real `.cube` file for a local finishing workflow. It also
checks the baked and rounded table at the original training, withheld
and protected colors. A fit alone never authorizes a file that fails a
protected color after interpolation.

## Export a local example

Save this as `match.json`. The example author deliberately fits a mild
color balance inside a measured SDR box; do not treat these invented
patches as a recommendation for any game or display.

```json
{
  "format":"auteur.grade-lut/1",
  "fit":{
    "encoding":"linear01",
    "mode":"balance",
    "domain":{"min":[0.025,0.025,0.025],"max":[0.9,0.9,0.9]},
    "fitTol8":0.5,
    "holdoutTol8":0.5,
    "patches":[
      {"id":"gray","use":"fit","from":[0.2,0.2,0.2],"to":[0.206,0.192,0.204]},
      {"id":"red","use":"fit","from":[0.4,0.15,0.1],"to":[0.412,0.144,0.102]},
      {"id":"green","use":"fit","from":[0.15,0.42,0.18],"to":[0.1545,0.4032,0.1836]},
      {"id":"blue","use":"fit","from":[0.11,0.22,0.52],"to":[0.1133,0.2112,0.5304]},
      {"id":"ivory","use":"holdout","from":[0.42,0.51,0.39],"to":[0.4326,0.4896,0.3978]},
      {"id":"mauve","use":"holdout","from":[0.31,0.2,0.36],"to":[0.3193,0.192,0.3672]},
      {"id":"jade","use":"protect","from":[0.12,0.33,0.41],"to":[0.1236,0.3168,0.4182]}
    ]
  },
  "options":{"title":"Workshop Match","transfer":"srgb","size":33}
}
```

```sh
node tools/export/export-sdr-lut.mjs --spec match.json --out workshop.cube
```

Import the LUT into a pipeline using the same input/output primaries and
transfer, with full normalized RGB values. Apply it **after** any
required camera-to-working-space conversion, not directly to log, PQ,
HLG, or narrow-range codes. The file contains no color-management
metadata to tell your editor how to perform that conversion. Use
`transfer:"linear"` only if the editor actually applies the LUT to
linear light in sRGB primaries. Patch encoding and the editor's LUT
working transfer are separate choices.

With MCP, `grade.lut(originalMatchedGrade,options)` previews the bake
report without writing a file; `grade.lutRows(lut,{from,count})`
inspects at most 48 rows of a ready, original receipt. Use the authored
fit input with the CLI, not a copied coefficient summary.

## Read the checks before using the LUT

- All files use an input domain of 0–1 per channel and red-fastest data
  order. The measured fit never extrapolates. If the measured RGB box
  is narrower, the bake snaps a fade region **inward** to grid faces and
  eases toward identity. Outside those faces, the table is identity
  for both trilinear and tetrahedral interpolation, to row precision.
  The pure grade is reached only sufficiently far inside the faces.
  `guardFade8` is the fade width in 0–255 units of the chosen working
  transfer, default 24; it is not nits.
- Recheck the supplied fitting and independent protected/withheld
  patches against both interpolation modes. A baked patch outside its
  original tolerance blocks output. Widening a proof box only makes
  sense when the input colors justify it; a smaller fade is not a
  license to extrapolate.
- `interpolation` reports the worst of deterministic samples **inside**
  the cells, compared to the intended smooth guarded look. Its limit
  `maxInterpolationError8` defaults to 2 sRGB code levels. A pass here
  does not prove a global interpolation error bound for encoded or
  guarded grades. Only a full-box **linear** grade is affine across the
  entire table and gets a continuous bound up to row rounding and
  endpoint numerical tolerance.
- Node outputs remain normalized, hence every convex interpolation
  stays in gamut. `neutral` checks the continuous derivative along
  equal-channel input, independently for trilinear and tetrahedral.
  A reversal normally blocks export. Author `neutralPolicy:"report"`
  only if you deliberately accept the reversal; it remains visible
  in the report. This does not certify every chromatic ramp.
- Both 17³ and 33³ grids are supported. Higher resolution may preserve
  a tighter fit or guard; neither repairs poor source correspondence.
  A block writes no file (exit 2). Invalid input and existing output
  files are errors; nothing is overwritten.

The actual emitted file is read through
[FFmpeg’s `lut3d` filter](https://ffmpeg.org/ffmpeg-filters.html#lut3d)
in the tests, with synthetic RGB frames and asymmetric channel mixing.
Run `node --test tools/tests/grade-lut.test.mjs` for table
math, CLI and disconnected MCP checks. A reader pass is not approval
of a real image, an editor-specific color pipeline, or live game output.
