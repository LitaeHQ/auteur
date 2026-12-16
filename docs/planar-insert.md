# Insert a texture into a witnessed planar shot

A flat sign seen at an angle isn't a rectangle in the frame. Use
`planarInsert.fit` to map your artwork's UVs into a supplied quadrilateral
and check that map against other marked points. Use `planarInsert.render`
to place a small texture into already supplied pixels and optionally
keep an actor or other foreground in front. This is offline
compositing. It doesn't reveal what a screenshot contains, find an
object, track a plane through camera motion, or install a game texture.

## Fit landmarks, then check separate marks

In MCP **run**:

```js
const p = planarInsert.fit({
  frame:[160,100], texture:[32,24],
  corners:[[18,18],[130,28],[120,78],[24,84]],
  witnesses:[{id:"centre-cross",uv:[.5,.5],pixel:[79.6377358,53.3396226]}],
  tolerancePx:2
});
if (p.state !== "fitted") return p;
return planarInsert.render(p,{
  base:{rgb8:originalFrameBytes},
  texture:{rgba8:titleArtworkBytes},
  protect8:opaqueForegroundMaskBytes
});
```

- The four corners correspond to **texture** top-left, top-right,
  bottom-right, bottom-left in that order. Frame axes start at
  the **top left** and corners are pixel-edge coordinates.
  For most frames the legal extent is `[0,width] × [0,height]`;
  the center of the first pixel is `[.5,.5]`. The points need a
  clockwise nonfolded outline in a top-down raster. A rotated sign
  still keeps the order of its authored texture corners.
- Supply 1–8 **independently marked interior UV pairs** from the same
  plane, separate from the four fitted corners. Duplicate points do
  not add evidence. `tolerancePx` is per-mark distance, default 1.
  A center of the UV texture is not generally the arithmetic center
  of the four frame vertex positions. The illustrative marks here
  demonstrate that with an oblique fit; use your own controls.
- `fitted` means the supplied points met geometry checks and numerical
  error limits. A camera move, curled banner, wrong matching control,
  a subject covering the marks, or a changing view can invalidate
  the map. A copied or serialized report cannot render later; recreate
  the same fit in that script instead.

## Prepare aligned pixels and foreground protection

- Base and texture are opaque raw `{rgb8}` base64, `{png}` with an
  opaque RGB(A) PNG, or `{image}` for a current same-script opaque
  PNG attachment. Alpha textures may be provided as raw straight
  `{rgba8}`. PNG decoding does not support animation, profiles or
  keyed transparency and does not infer a color space. Inputs are
  **sRGB**; no HDR or automatic film profile conversion.
- Width and height must agree with the fit; the frame is at least
  16 per side and the texture at least 2 per side. Each raster has
  an upper bound of 480 per side and 76,800 pixels. Total encoded
  input is at most 5 MiB. No paths, downloads or texture lookups.
- With no mask, render on top of the original. `protect8` holds
  one byte per frame pixel, **only** 0 (may insert) or 255
  (preserve the original exactly). It isn't texture alpha.
- For a soft edge, use `soft:{alpha8,clean,slackLinear?}` **instead**
  of `protect8`. `alpha8` is a full-frame foreground coverage
  from 0 to 255. `clean` is the separately supplied old
  background with no foreground, on the **same aligned raster**.
  The difference behind the foreground is applied to the
  original frame in linear light. If the observed pixels and
  the old clean image cannot represent a valid foreground at
  that alpha, keep the old pixel and mark it amber. A soft mask
  without an independently matching old clean plate is not enough.
  `slackLinear` defaults to 0.012 for rounding, not a way to
  stretch a bad mask.

## Inspect the actual output, not just the map

The renderer samples pixel centers on a 1–3 subpixel grid per axis
(default 2). The texture is bilinearly filtered in **premultiplied
linear color** so an invisible blue edge can't add a blue halo to
an opaque red texture. It attaches a real RGB PNG and a separate
diagnostic PNG: dark outside, gray transparent texture, green inserted,
purple protected, amber inconsistent. Uncovered and protected pixels are
left as the original encoded values. Inconsistent pixels keep their
original values as well, so one bad pixel does not replace the rest
of the plate. If both images cannot fit the attachment budget, neither
is attached and the report says why.

One successful appearance still does not establish a tracked graphic,
actual scene visibility, stable lens distortion, matching grain or blur,
or identity of the foreground. Test other relevant frames independently.
`node --test tools/tests/planar-insert.test.mjs` covers the oblique mapping,
separate controls, RGBA filtering, hard and soft masks, and two real PNG
attachments from a disconnected MCP call.
