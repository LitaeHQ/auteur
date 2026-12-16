# Shadow Catcher: transfer recorded shadows without copying the ground

If you have the **same aligned shot** with and without a shadow, a straight cutout also copies the old ground texture. Shadow Catcher separates out the measured light reduction instead. It can reuse a shadow on an aligned new clean plate, while leaving its texture intact. It supports color-dependent shadows and partial evidence. It does not create, discover, move, or register shadows; it has no game or camera side effects.

## Prepare the plates

1. Keep the camera, crop, lens, scene geometry and shadow footprint fixed. Use opaque images in a common SDR encoding. Supply **two or three build pairs** and **one or two other pairs as witnesses**. Each pair is a lit and an occluded view of the same pixels. Vary lit values within the effect region enough to give a usable bracket, without independently changing the shadow or tone mapping. Don't reuse a build plate as a witness.
2. Mark the effect rectangle. Supply at least one separate, textured control rectangle where the shadow should never fall and both lit and occluded pixels should be stable across all pairs. A shifted or relit control is a failure, not a local alpha edit.
3. Pick a **registered destination** of the same dimensions and encoding. The tools do not find correspondence or detect a shadow by themselves. A moved camera, moving occluder, clipping, nonlinear local tone mapping, or ground that adds light instead of only removing it is outside this model.

Widths and heights are 8–480 pixels, up to 76,800 total. Rectangles are integer pixel edges `[left, top, right, bottom]` with the last column and row excluded. The effect is required; one to four controls must be disjoint, outside the effect and cover at least 16 pixels each. Rasters take exactly one of `{rgb8: base64}` for tightly packed row-major RGB bytes, `{png: base64}` for an opaque 8-bit RGB/RGBA PNG, or `{image: N}` for a current-script PNG attachment. All inputs share the declared `srgb8` or `linear8` encoding. Animated/palette/transfer-profile PNG variants are not supported. An `sRGB` tag conflicts with `linear8`. Inputs are bounded by aggregate encoded size; crop deliberately before sending large plates.

## Fit, check, apply

```js
const model = shadowCatcher.solve({
  width, height, encoding: "srgb8",
  region: [8, 8, 56, 40],
  controls: [[0, 0, 8, 8]],
  pairs: [
    {id: "low", role: "build", lit: lowLit, occluded: lowShadow},
    {id: "high", role: "build", lit: highLit, occluded: highShadow},
    {id: "middle", role: "witness", lit: witnessLit, occluded: witnessShadow}
  ]
});
if (model.state === "blocked") return model;
// Only the in-memory receipt from this run can apply its private fitted pixels.
const output = shadowCatcher.apply(model, {rgb8: destinationRGB});
return {model, output};
```

Per pixel and channel, solve for a multiplier through the origin in linear light from the build pairs only. Bound it to 0–1 and quantize it once to 8 bits. Both build and held-out comparisons **use the quantized coefficient actually delivered**. Lit channels outside a code-value floor/ceiling, evidence of brightening, wrong or weakly independent witnesses, or a failed build or witness residual withhold that entire pixel. An independently evidenced unchanged pixel has the identity coefficient. Ambiguous tiny changes do not become identity.

The optional guard fields are `minLit8` (45 default), `maxLit8` (245), `minBuildSpan8` (12), `minWitnessSpan8` (12), `fitTol8` (3), `witnessTol8` (4), `controlTol8` (2) and `minDrop` (0.075 linear). The RGB build bracket must span the build threshold in at least one channel, and each witness must differ from each build pair by at least the witness threshold in at least one channel. Duplicate entire lit plates are rejected by decoded RGB bytes, not PNG file encoding. Every destination channel must fall within that pixel's measured lit range for the multiplier to apply. A shadow requiring extrapolation leaves the original destination pixel intact and labels it `destination_out_of_range`. Controls and all pixels outside the effect are copied byte-for-byte, as are unknown or evidenced-unchanged pixels. For `linear8` submits, the composite's untagged bytes remain `linear8`; `srgb8` composites carry the sRGB intent tag.

- `solve` attaches a **linear coefficient data map** (not a display image), plus a color diagnostic PNG. Opaque coefficient pixels are measured or unchanged; unavailable coefficients have alpha zero. A fully rejected fit can still attach its diagnostic alone.
- `apply` attaches the opaque composite and a separate diagnostic map. “Applied” means every effect pixel was either applied or evidenced unchanged; “partial” leaves flagged pixels untouched; “unchanged” means no destination byte changed.
- Both reports carry `executed:false` and `visualConfirmed:null`. Independently varied **supplied** pixels support a sample-based result. They do not authenticate the plates, prove registration, certify how a result looks, or prove live Story Mode. Neither output reads or writes host files.

Run `node --test tools/tests/shadow-catcher.test.mjs` to exercise exact-value linear and sRGB transfers, diagnostics and the disconnected public MCP with four CRC-checked PNGs.
