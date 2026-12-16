# Remove unwanted drift without freezing the shot

`imageStabilize.plan` fits an authored two-dimensional similarity between
corresponding marks. The destination marks may follow an intentional pan
or roll; they don't have to be stationary. Independent checks can reject
a global transform where different layers move differently. Then it
chooses a **single output crop** which samples only the supplied source
rectangle through the whole interpolated take.

It never decodes, examines or stabilizes a real image. It doesn't
derive its marks automatically, control a camera, or change the game.

## Preserve the 30-pixel move you wanted

In this invented square shot the tracked image shifts 70 pixels right
and 40 down. The desired composition moves 30 right and stays vertically
still. Supply both rather than telling the tool to freeze the first view.

```js
const marks={top:"fit",left:"fit",right:"fit",low:"check",check:"check"};
const goal={top:[480,260],left:[270,500],right:[730,530],low:[550,730],check:[380,350]};
const p=imageStabilize.plan({size:[1000,1000],marks,keys:[
  {frame:0,source:goal,target:goal},
  {frame:16,source:Object.fromEntries(Object.entries(goal).map(([k,[x,y]])=>[k,[x+70,y+40]])),
    target:Object.fromEntries(Object.entries(goal).map(([k,[x,y]])=>[k,[x+30,y]]))}
],output:{aspect:1,minRetained:.88}});
return p.state==="planned"?{proof:p,mid:imageStabilize.frame(p,8)}:p;
```

At the end the correction is a 40-pixel shift back on both axes, not a
70-pixel reversal of the intended composition. At frame 8 it is 20 px on
both axes. The common symmetric crop retains .92 of the reference width
and height. Move just the low marked check and verify that the fitter
refuses it rather than calling misaligned foreground a stable shot.

## Supply the marks and output constraints

- `size:[width,height]` is one shared native pixel raster (64–8192
  each), with continuous top-left pixel coordinates. `marks` names
  5–24 roles as `"fit"` or `"check"`: at least three fit and two
  independently placed checks. Fit marks must spread across two image
  axes. Keep all marks inside their respective input/target reference
  raster. Reusing the same pixel under another name is not a new check.
- Supply 1–16 ordered `keys:{frame,source,target}` with complete
  source/target maps at each key. Frame IDs are integers from zero;
  `imageStabilize.frame` can scrub fractional frames between keys.
  Choose your own destination marks for the wanted movement. The
  transform does not infer a subject's intent or hold content still
  unless the destination marks say so.
- `maxFitPx` and `maxCheckPx` are maximum residual per mark
  (.75 px default, applied separately). The checks do not refit the
  transform. This is a shared translation, uniform scale and
  image-plane roll, not shear, a reflected image, lens correction or
  a 3D motion solve. Checks can detect certain parallax errors
  **at supplied keys**, not necessarily between them.
- Optional output `aspect` is width/height (native ratio by default).
  `center:[u,v]` (default [.5,.5]) positions the crop in the
  destination reference image. `minRetained` (.7 default) is a
  fraction of the largest unwarped centered crop of that aspect at
  the chosen center. Retaining .8 of both axes retains .64 of its
  area. A blocked layout reports the available fraction and an edge
  witness at the requested size. Crop is never sold as an actual
  reframed picture.
- `scaleRange:[min,max]` defaults to [.5,2], checked continuously.
  Complex similarity coefficients and translation interpolate
  linearly between keys, not as Euler angles or a rigid quaternion.
  For example, a pair of opposed rotations can interpolate through
  zero scale, even when both endpoint transforms are valid. The tool
  refuses the collapse rather than relying on a larger crop.

## Reuse the portable transform

Within the same invocation, `imageStabilize.frame(p,atFrame)` returns
row-major 3×3 matrices mapping native source pixels to native destination
pixels and back. Chat output can round these printed decimals. For a
precise handoff, divide each key's `fixed:[a,b,tx,ty]` integers by
`keyDivisors`, interpolate those four values, and use the exact form
`(a*x-b*y+tx, b*x+a*y+ty)` on coordinates relative to the image center.
Add the center back to the result to get native destination pixels.
These are the fixed-point values whose residuals and crop were checked.

`safeMicroPx:[left,top,right,bottom]` is an inward-rounded reference
rectangle at one million units per pixel. Use a further inward round
for your integer NLE crop. The exact model crop retained its requested
aspect; independent axis rounding for portability can trim it by
subpixel amounts. Do not silently use the rounded chat matrices for
precise external pixel sampling.

For a proposed crop, each inverse corner inequality becomes quadratic
in the segment parameter after multiplying by the positive determinant.
The solver checks both ends and any interior extremum. This can catch
a crop that appears safe at every authored key **and** at the midpoint,
but exposes an edge somewhere between them. The proof covers only the
declared rectangular bounds and interpolation (to numerical tolerance),
not actual untracked frame motion, image resampling margins, existing
letterbox bars, hidden parts of a source plate, or optical artifacts.
`visualConfirmed` stays null.

`node --test tools/tests/{image-stabilize,flow-proxy,camera-calibration}.test.mjs`
covers an interior edge miss, continuous scale collapse, withheld
parallax, portable transform precision and disconnected public MCP.
