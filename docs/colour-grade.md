# Check colour continuity across two authored looks

A [tone summary](tone-match.md) can say two frames have similar median
luma while a character's jacket took on a different tint. `grade.fit`
can ask a narrower question: does a simple, bounded SDR colour transform
map the same named surface patches from one supplied look to the other,
including colours it did not see during fitting? It never reads or
grades an image, setting, display, camera or game.

Here the values are invented linear RGB patches. A per-channel balance
fits the alternate look when a shared exposure gain does not.

```js
const p = grade.fit({
  encoding:"linear01",
  domain:{min:[.05,.05,.05],max:[.65,.65,.65]},
  patches:[
    {id:"gray",use:"fit",from:[.2,.2,.2],to:[.22,.19,.21]},
    {id:"terracotta",use:"fit",from:[.4,.15,.1],to:[.44,.1425,.105]},
    {id:"jade",use:"fit",from:[.15,.42,.18],to:[.165,.399,.189]},
    {id:"denim",use:"fit",from:[.1,.28,.45],to:[.11,.266,.4725]},
    {id:"ivory",use:"holdout",from:[.52,.46,.39],to:[.572,.437,.4095]},
    {id:"mauve",use:"holdout",from:[.31,.2,.36],to:[.341,.19,.378]},
  ],
});
if (p.state !== "matched") return p;
return grade.apply(p,{curtain:[.2,.32,.4]});
```

This predicts that the curtain becomes `[.22,.304,.42]` in the
supplied colour model. It also gives an sRGB hex colour you can assign
to a **proxy** set box, not a game material setting or measurement.

## Prepare independent corresponding patches

- Declare `encoding:"srgb8"` for SDR sRGB code levels (0–255; decimals
  from an external measurement are allowed), or `"linear01"` for
  linear RGB in the same primaries (0–1). Use one encoding and one
  declared colour domain for both looks. The fit works in linear light
  after applying the piecewise sRGB transfer if requested. Do not feed
  PQ, HLG, encoded HDR, incompatible gamuts, photos of the display,
  presumed nits or separately normalized RGB channels. This does not
  calibrate HDR or establish the display's transfer curve.
- Supply 5–28 named patches, including at least three `fit` rows and
  two independent `holdout` rows. Each pairs a measured source colour
  `from` with the equivalent surface's reference `to`. Exclude specular
  spots, opacity changes, clipping, masks covering different things, or
  differently decoded images. Repeated source RGB values cannot be
  provided as nominally independent tests. Distinct RGB does not itself
  prove independence, correct exposure, or matching surfaces.
- If a role is intentionally protected, add a `protect` row and
  optional `tol8`. Leaving out `to` for that row means keep its
  original colour. It is an independent **declared constraint**, not
  a patch used to fit the grade. A `fit` row alone may have a weight
  (.2–8). Training and holdout points too close to either encoded endpoint
  (`edgeCode`, default 2 levels) are excluded or marked uninformative,
  rather than treated as reliable calibration evidence.

## Separate training fit, held-out agreement and headroom

1. **Training:** `mode:"auto"` tries a shared gain, diagonal channel
   gain, 3×3 linear matrix, then an affine matrix with bias. You can
   preselect `"exposure"`, `"balance"`, `"matrix"` or `"affine"`.
   Validation errors are never used to pick a more complex
   model after training. The model must meet `fitTol8` (default 3 code
   levels on the worst RGB channel for each training patch). More
   complex models need more training patches and independent colour
   directions. Ill-conditioned fits and transforms with excessive
   gain, mixing, bias, or near-singularity fail.
2. **Held-out agreement:** Every informative held-out patch must meet
   its `tol8` or `holdoutTol8` (default 4 sRGB code levels). A
   protected colour must also stay within tolerance. The report
   distinguishes a pre-existing mismatch from one made worse by
   the proposed grade using `baselineMaxError8`, `maxError8`,
   signed channel errors, and `improvement8`. A successful holdout
   means agreement on those supplied patches only; these levels are
   not luminance, stops, or perceptual colour difference.
3. **Headroom:** Supply the rectangular `domain:{min,max}` of intended
   input RGB in the declared encoding. It must include the source
   patches and any swatches you want to predict. The model computes
   each output channel's exact linear min/max over every corner of
   that continuous domain. A gain can look good on every tested patch and
   still clip an untested colour in the declared range; that result is
   rejected. This math can't tell whether already-captured source
   channels were clipped or tonemapped.

Only an original **`matched`** result can be used by `grade.apply`
in the same script. **`unmatched`** means numerical failure on
training, withheld/protected patches or headroom. **`inconclusive`**
means a required held-out witness was near an endpoint. **`insufficient`**
means the usable training couldn't identify the requested transform.
Don't loosen or choose a new model from the same held-out measurements
and call the next result independent. Acquire new holdout patches.

Predict up to 20 named swatches; in `srgb8` mode `#RRGGBB` strings
also work. Out-of-domain swatches return only `outside-domain`,
not clipped predictions. No material, camera, media file, display,
engine, or scene is changed. Real appearance or repeatability on
other scenes remains to be judged independently.

`node --test tools/tests/colour-grade.test.mjs` uses known matrices,
independent held-out counterexamples, analytic gamut extremes, and
disconnected MCP → calibrated swatch → proxy PNG with zero game traffic.

To deliver a matched SDR transform to a finishing editor, see the
[guarded .cube LUT exporter](grade-lut.md). It checks the baked table
against the original patches and never reads or grades a game image.
