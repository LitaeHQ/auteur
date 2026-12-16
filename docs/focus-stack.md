# Combine separately focused proxy frames without guessing their seams

A near label and a distant prop can be clearest in different brackets.
`focusStack.build` selects original pixels from those supplied stills by
tile. A tile has to agree about its broad colors and give the same distinctive
detail winner at two scales. Where adjacent winners disagree at the seam,
the output withholds the conflicting pixels instead of blending a double
edge. This is a conservative image construction on supplied data, not a
camera focus measurement, a registration algorithm or a real-scene claim.

In MCP **run**:

```js
const p = focusStack.build({
  width:96, height:64,
  frames:[
    {id:"near",focalM:1,image:1},
    {id:"middle",focalM:3,image:2},
    {id:"far",focalM:8,image:3},
  ],
  region:[8,8,88,56],
  grid:[3,2],
  controls:[[0,0,8,8]]
});
return p.controls.every(c=>c.state==="within") && p.tiles
  ? {plate:p, detail:focusStack.inspect(p,{limit:4})} : p;
```

The example image numbers refer to opaque PNG attachments from **earlier
in that same script**. You can instead supply canonical base64 `rgb8`
packed bytes or `png` for approved opaque RGB(A) PNG inputs. The code
assumes comparable encoded RGB8. It doesn't color-manage, handle HDR or
decode a camera raw file. `focalM` is an optional label; it does not
choose a winner or verify a focus distance.

## Prepare brackets, regions and controls

- Use two to six separate frames taken with a fixed, already aligned
  raster (16–480 pixels on either side, at most 76,800 total).
  All inputs together are at most 5 MiB encoded. Re-encoding the
  same decoded pixels does not make a new bracket.
- Coordinates are absolute source-image pixels from top left.
  `region:[left,top,right,bottom]` is cropped in the output.
  `grid:[columns,rows]` defaults to 2×2, with at most 36 tiles
  and at least 8 pixels on each tile side. Give different depth
  zones their own tiles where possible; a tile can't splice multiple
  focal planes into one winner.
- Supply 1–3 disjoint static, textured control regions at least
  8×8 pixels, outside the reconstruction region. Choose an area that
  should stay unchanged across the bracket, and include broad tonal
  texture. The controls compare RGB means in up-to-4×4 blocks. Uniform
  controls or differences beyond `controlTol8` (default 6 codes)
  block all output. Passing controls aren't proof of registration.
- Each tile repeats the block-mean comparison with its own
  `coarseTol8` (default 22). It scores RMS adjacent-pixel gradients in
  encoded luma, then repeats using a 3×3 smoothed image. Detail has to
  meet the minimum in both; the same frame has to lead the runner-up by
  `separation` (default 12%) at both scales. `minDetail8` defaults to
  8 code values native and 2.4 smoothed. Noise, altered texture, motion
  or a brightness change can still affect these scores; they are not
  a calibrated sharpness scale or evidence of optical causation.

## Use the two outputs together

A selected pixel is copied **unchanged** from its chosen input. At a
border between two separately selected labels, the tool checks the
RGB source difference on each pixel up to `seamPx` pixels on either
side (default 2). A difference greater than `seamTol8` (default 16)
makes that pixel transparent. It doesn't average across different focal
planes or remove a larger bokeh halo. Reconsider tiles or source
registration rather than forcing a seam to look clean.

The RGBA image leaves all withheld pixels transparent; the separate
RGB evidence mask identifies selected pixels, low detail, tied/weak
winners, disagreement between scales, coarse drift and unresolved seams.
`complete` means the output filled every requested pixel, not that
the stitched image looks convincing. `partial` preserves holes, while
a fully unresolved stack has no composite. `mask:false` omits the
color diagnosis; default is to include it. If attachment capacity
cannot fit the outputs, the report lists that issue rather than
dropping the mask silently.

Use `focusStack.inspect` on the original control-accepted result in
the same script to page tile reports (follow `next`); they show both
scores and how many pixels were withheld at each seam. Tiles cover
the supplied model region, not actor masks or inferred geometry. This
tool never changes a lens, registers stills, fetches files, touches a
game or establishes that a subject was actually in focus.

`node --test tools/tests/focus-stack.test.mjs` covers synthetic opposite
focus planes, disagreement and unchanged-controls guards, plus actual PNG
bytes and two attachments from a disconnected MCP call.
