# Did the image move, or did the subject move relative to it?

`capture.patchTrack` measures integer-pixel translation of a distinctive
pattern in supplied PNGs. An optional **independent** stationary control
patch gives a local image-motion reference. A camera nudge can shift both
patches three pixels without moving the target three pixels **relative to
the control**. Use this alongside the authored geometry in
[reveal.plan](reveal.md) or independent pose/camera checks in
[tracking.auditTake](tracking-audit.md), not instead of inspecting footage.

```js
// Each frame contains the actual PNG bytes as base64, not a path, contact
// sheet, thumbnail, or metadata row from capture.observe.
return capture.patchTrack({
  frames: suppliedPngFrames,
  target: [35, 27, 45, 37],
  control: [12, 10, 22, 20],
  radius: 8,
  controlRadius: 5
});
```

If the target moved `[5,1]` and the control moved `[2,-1]`,
`relativeShift` is `[3,2]`. Positive x is right and positive y is down.
Without a control, only `screenShift` is reported. The control patch is
**declared** stationary by the caller, not authenticated by this tool.
Choose a textured piece of the static set whose translation is a relevant
local reference. Parallax during real camera movement may give different
shifts for two depths; subtracting the control is not a camera solution or
a world-space subject displacement.

## What qualifies as a match

1. Select both patches in the first PNG as half-open integer pixel
   rectangles `[left,top,right,bottom]`; widths and heights are 6–32 px.
   A solid colour isn't texture. Choose a distinctive pattern, away from
   image edges, overlays and repeated motifs. The target and control must
   not overlap; a matched target over the control is also rejected.
2. Each later frame is compared to the **original** target and control.
   The control search estimates one additive encoded RGB brightness
   offset. Only a unique control match can contribute this correction to
   the target search. The target searches within `radius` pixels on each
   axis around the translated control position, or around its original
   position without a control. `controlRadius` likewise bounds the
   control search around its original location, not the last match.
3. A proposed match must meet a residual RGB RMS error ceiling, have
   sufficient spatial correlation, beat the next integer candidate by
   `ambiguityGap`, and be inside the search rather than right on its
   border. Exact copies of a pattern in two places are ambiguous.
   `maxLightShift` bounds the control correction. The tool does not fit
   perspective, lens movement, rotation, scale, blur or an arbitrary tone
   mapping. A patch can look similar and still be the wrong object.
4. Unknown frames break `spans`; a unique pattern may match again later
   without proving that the same object persisted through the gap.
   Identical decoded RGB anywhere in the sequence is considered reused
   evidence even if it is separately compressed, encoded with opaque
   alpha, or labelled with a new time. A genuinely static frame can be
   withheld too. A missing pattern does **not** prove occlusion, deletion,
   action success or restoration.

Supply 2–12 opaque, 8-bit noninterlaced RGB(A) PNGs, each
`{width,height,data,clockMs}`, width 16–480 and height 16–360. Use the same
crop, scale and encoded RGB convention throughout; no color-profile
conversion is performed. Avoid resizing each frame independently. If you
prepare a shared small region from an existing capture, apply the exact
same crop to all frames. Use strictly increasing declared times in
milliseconds, not a substitute for verified capture timing. The method is
bounded to 4 MiB encoded input and six million candidate patch pixels; it
does not silently shrink a requested search. A malformed PNG is
inconclusive, not an unchanged black image.

Run `node --test tools/tests/patch-track.test.mjs` to test translation,
an exposure offset, lookalike ambiguity, lost and reappearing evidence,
and the actual disconnected MCP endpoint. Inputs are synthetic. No
game, capture helper, screenshot freshness, pose, material or pixel
semantics are verified. No pixels or original images travel in the report.
