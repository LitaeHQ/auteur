# Find local luminance oscillation in consecutive SDR dailies

Frame Pulse is a source review aid for a newly edited or rendered shot.
A frame-wide brightness graph can stay flat when two neighboring panels
switch in opposite directions. Conversely, many unrelated areas can
change once without any one place repeatedly changing. This desk checks
**the same native screen pixels** over explicit time windows and shows
where the numeric trigger was met.

**This is not a flash-safety, health, WCAG, or broadcast compliance test.**
Its author-selected conditions do not include saturated-red flash analysis,
physical viewing angle/size, HDR output, or events between sampled
frames. Use established testing for formal needs.
[W3C WCAG 2.2, Three Flashes or Below Threshold](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold).

Ask MCP help for “check supplied consecutive native SDR source frames
for a local luminance oscillation on the same pixels.” Read
`framePulse.schema()` for exact requirements.

## Prepare a bounded source

1. Export every original, consecutive, opaque sRGB8 PNG sample in the
   inclusive native range. Give each original byte SHA-256, native
   frame number and the exact reduced constant-rate ratio. Validate the
   original media's timestamp increments separately; screenshots, a
   guessed FPS, interpolated frames, repeated exports from one original,
   and HDR-to-SDR transformations cannot substitute for explicit
   source evidence. Genuine consecutive identical pixels are allowed
   and counted as stillness. Nothing between frame samples is inferred.
2. Nominate fixed native pixel rectangles to inspect. No tracking,
   resize or rolling crop is performed; record the original canvas
   dimensions and offset for a fixed unscaled crop. A quiet crop says
   nothing about excluded areas. The span can only be bounded by native
   positions; one or more lost inputs are reported explicitly.
3. Freeze an **editorial trigger**, not a safety threshold:
   minimum absolute adjacent change in linear relative luminance,
   maximum lower-side luminance, window duration, count of opposite
   transition pairs per pixel, and minimum spatial support. The defaults
   are ordinary tool policy only, not a normative threshold.

```js
const p = framePulse.plan({
  format:'auteur.frame-pulse/1', title:'Arrival board dailies', transfer:'srgb',
  viewport:[320,180], // actual native aperture, not scaled
  aperture:{canvas:[1920,1080],offset:[420,260]},
  clock:{source:'arrivalCut',num:24000,den:1001},
  span:{first:300,last:339},
  regions:[{id:'board',rect:[20,20,280,130]}],
  // {frame,image:{sha256,png OR image}} for each original frame.
  frames:originalDecodedNativePngSamples,
  policy:{windowMs:1000,cycles:3,minRiseFall:.18,darkerAtMost:.58,minSupportPermille:140},
});
return {p,region:framePulse.inspect(p,{region:'board'}),
  evidence:framePulse.render(p,{region:'board',kind:'mask'})};
```

## Read exactly what was measured

- Adjacent luminance changes use linear (Y) from decoded sRGB codes.
  Each qualifying edge is addressed at its arrival frame. A right-closed
  interval `(end−window,end]` is assessed only if the baseline preceding
  its first arrival and every intervening frame are available.
  At an integer frame boundary, an onset exactly at the left endpoint
  is not counted. Repeated same-sign changes contribute one run;
  each two opposite-sign runs form one nonoverlapping pair.
- The window support count is pixels with at least the required number
  of such pairs **at that coordinate**, not a union of unrelated
  one-time changes. Disjoint/overlapping authored regions are reported
  separately. `inspect(p,{region,endFrame})` shows native frame addresses
  and observed support; `trace` shows actual luma samples and arrival
  signs for a specific original pixel. Omit `endFrame` for the
  strongest complete window in that region.
- A credible trigger outside a missing range stays a positive finding.
  Incomplete coverage cannot produce a no-trigger handoff. A no-trigger
  result on fully available samples means only that the user's finite
  engineering criteria were not met in that exact source and aperture;
  it is not advice that the content is safe to watch, publish, or use.
- `render(p,{region,kind:"mask"})` attaches a true static grayscale
  support mask. `kind:"strip"` attaches an unscaled static contact
  strip of three original crops; the returned tile map identifies the
  exact source frames. It does not create an animated or flashing
  preview. Source-provided frame timing/registration remain separate.
- `handoff` binds the source and artifact identities; `wirePage`
  transfers the exact proof JSON by digest. `check(original,artifact)`
  independently recomputes from every supplied native byte identity.

This tool does not read movies or change a timeline. If you extract an
opaque SDR movie to PNGs, retain the original compressed source,
its timestamp record, encoder/decoder details and original crop units.
Checking nominal FPS alone does not establish true playback timing.
