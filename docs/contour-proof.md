# Trace a supplied coverage matte into verified editable SVG

Use Contour Proof when you already have an authored mask for a logo,
cutout, or simple graphic, but need an editable outline with the holes
and fine connections intact. This is different from generating a matte.
It never infers what an object is, chooses a font, removes a real person,
or infers a view from footage.

Ask MCP help for “vectorize this supplied matte into editable SVG contours
and check the holes at two held-out raster sizes”. Read
`contourProof.schema()` before preparing the brief.

## Keep the evidence independent

- Supply exact **untinted grayscale8 PNG** bytes and SHA-256 for the
  original matte. Use a single inclusive 8-bit threshold for foreground,
  chosen before tracing. Native contour coordinates are pixel **edges**.
  This cannot restore subpixel detail that was lost at that threshold.
- Mark native rectangles that must stay foreground and background. Good
  controls include a thin bridge, a protected hole and an isolated island.
  They must agree with the original matte. The solver won't "fix" a
  conflicting author label by changing the source.
- Author which geometric simplification tolerances (0–3 native pixels) are
  acceptable, in order. **0** means all non-collinear pixel-edge corners
  remain. A nonzero tolerance is only considered if signed simple rings,
  nesting, raster topology, native XOR and every protected rectangle pass.
  Edge-only diagonal contacts are explicitly refused, not guessed to be a
  hole, weld, or separate ring. The native topology uses 4-connectivity for
  foreground and 8-connectivity for background.
- Supply untinted grayscale references from an independent renderer or
  author original at two **different nonnative** sizes. Use the same
  complete viewBox, aspect, registration, and threshold; no crop or
  translational search. Never resample this candidate to claim a
  separate reference. For every scale, give independent foreground and
  background points with exact coverage intervals.
- The first native-passing choice freezes **before** testing references.
  If a withheld scale disagrees, it does not try a different edit on those
  same pixels. It reports exact failed references/marks and allows a
  diagnostic raster only. A bridge lost between otherwise similar
  silhouettes can be a topology failure even if total area is very close.

```js
const c = contourProof.plan({
  format:'auteur.contour-proof/1',
  title:'Ferry sign punched lettering',
  source:{size:[320,180],image:originalCoveragePng},
  threshold:128,
  candidates:[.7,.3,0],
  protected:[
    {id:'thinLink',kind:'foreground',rect:[110,73,125,75]},
    {id:'letterVoid',kind:'background',rect:[46,28,58,43]},
  ],
  // [{id,size:[w,h],image:{sha256,png OR image},
  //   marks:[{id,at:[x,y],range:[low8,high8]}, ...]}]
  heldout:independentlyRenderedReferences,
});
if (c.state !== 'editable_svg_ready') {
  const miss=c.failed[0];
  return {c,report:miss?contourProof.inspect(c,miss.reference):null};
}
return {c,firstSvgPage:contourProof.svgPage(c,{offset:0,length:1400})};
```

## Read or reuse the resulting shape

- Native source and each held-out scale are separately audited for
  foreground components, holes, threshold errors relative to foreground
  union, and fixed protected measurements. Held-out edge magnitude uses
  antialiased or threshold-mismatch pixels, not dilution by the whole
  background. The owned geometry is bounded, simple, closed line
  segments; rings keep winding and a parent tree.
- Output SVG is an untransformed viewBox contour with an even-odd white
  fill and no other assets. It stays editable as line vertices and closed
  rings. Tested raster coverage is computed with a fixed 4×4 sample
  pattern, rounded as untinted data. It is not a generally identical
  substitute for another editor's antialias rules or a motion matte.
- `render(c,"native")` or `render(c,referenceId)` attaches the actual
  tested grayscale bytes. A failing contour may provide a diagnostic
  image, but cannot provide SVG or a portable verified handoff.
- `svgPage(c,{offset,length})` provides exact editable SVG bytes at a
  SHA-256. Decode each base64 page and concatenate the bytes in increasing
  offset order up to `next:null`. `handoff(c)` references those SVG
  bytes and preserves source identities, path coordinates, ring tree and
  all criteria. `wirePage` does the same for exact proof JSON;
  `check(original,artifact)` replays from the original held-out image
  bytes and regenerates the exact output digests.

This is sampled 2D offline shape evidence. It does not characterize
physical depth/visibility, layer occupancy at unsupplied scales, optics,
appearance permission, copyrighted artwork ownership, or a live game.
