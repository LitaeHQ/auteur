# Lateral chromatic-aberration correction

Some lenses put the red and blue edge of the same achromatic detail at
different pixel positions from green. `chromaFit` calibrates those
**spatial** differences, checks withheld controls, and resamples the
three planes from a complete caller-supplied sRGB8 plate. It does not
desaturate edges or use a display grade to hide the fringe. It doesn't
acquire frames or correct axial focus blur.

```js
const align=chromaFit.calibrate({
  raster:[64,64],centerPx:[32,32],
  training, holdout, // rows like {green:[18.5,35],red:[17.7,34.9],blue:[19,35.2]}
  tolerancePx:.3,maxShiftPx:8
});
if(align.state!=="calibrated") return align;
const crop=chromaFit.crop(align,{aspect:1,guardPx:.25});
if(crop.state!=="planned") return crop;
const result=chromaFit.apply(align,{
  rgb8, // tightly packed row-major RGB8 source raster, canonical base64
  region:crop.region, guardPx:crop.guardPx, requireComplete:true
});
return {
  region:crop.region, measured:align.holdout,
  counts:result.review.counts, png:result.review.image,
  visualConfirmed:result.visualConfirmed
};
```

For synthetic rehearsal, `chromaFit.model` takes
`{raster,centerPx,supportRadiusPx,channels}`, where `channels.red`
and `channels.blue` each supply `{offsetPx:[x,y],a,b}`. This declares,
rather than fits, a model. As a putative channel dilation, for example,
`{offsetPx:[.45,-.28],a:.06,b:.04}` samples red farther toward the lens
edge than green, plus the small fixed translation.

## Inputs and proof limits

- Each calibration row names matching green, red and blue centers on
  a static, achromatic chart, in original continuous sensor pixels.
  Pixel `[.5,.5]` is the first pixel center. Use 8–48 training
  marks with genuinely varying radii and at least three quadrants,
  then 4–48 independent withheld marks. The lens setting, focus
  distance, raster, crop and optical center must agree. Clips, axial
  focus shifts, color-dependent landmark appearance, and motion do
  not become valid correspondence merely because a fit exists.
- Independent held-out points must be more than .75 px from training
  centers. The modeled support disk is limited by the nearest of the
  four farthest withheld radii and the maximum training radius.
  Insufficient coverage, rank deficiency, a folding radial map,
  excessive modeled shift, or residual error outside the tolerance
  blocks the result. A compact threshold clips use, not proof about
  an actual lens beyond the supplied chart.
- `chromaFit.sources` gives the three source sampling positions for
  intended green-reference points. A point may be geometrically within
  the modeled disk but reach outside one channel's available sensor
  centers. `guardPx` can reserve an additional sensor border.
- `chromaFit.crop` fits an axis-aligned rectangle of the requested
  aspect around its requested center, by default the lens center.
  Its nominal continuous rectangle is largest under the input model;
  the ready-to-use half-open integer `region:[left,top,right,bottom]`
  is conservatively rounded inward, so its aspect may differ slightly.
  Exact channel footprint bounds cover every point between the output
  sample centers, not just four tested corner pixels.
- `apply` accepts a complete source RGB8 raster up to 320×320 and
  76,800 total pixels. It does not infer a color space: the bytes must
  be sRGB. It bilinearly interpolates each channel in **linear light**,
  encodes the corrected RGB back to sRGB, and attaches an RGBA PNG.
  A partial output uses transparent pixels if any channel is missing.
  With `requireComplete:true`, a crop without total support is refused
  before decoding or attaching a result. Choose the certified crop
  if transparency is not wanted. Input size and content are validated;
  no files, capture handles or external links are read.

## Model

At green-reference position `p`, let `d=p-centerPx` and
`q=(d.x²+d.y²)/normalizationRadiusPx²`. A red/blue source coordinate is
`p+offsetPx+d*(a+b*q)`. Each channel is separately least-squares fitted,
and residuals on withheld achromatic chart marks never adjust the fit.
Linear and cubic radial terms plus an optical registration offset are a
deliberately small central submodel of channel-warp correction, as
described in
[Rudakova and Monasse's lateral aberration paper](https://imagine.enpc.fr/~monasse/Callisto/pdf/PSIVT2013ChromAber.pdf).

The admitted coefficients have positive radial and tangential derivative
over the usable disk. For any enclosed rectangle, the mapped horizontal
extrema are on the vertical edges, with possible interior extrema at the
optical-center row; the vertical coordinate has the analogous property.
This is why the crop can prove source support even when testing only the
four rectangle corners would be insufficient.

The PNG is a standalone output from the declared model and supplied
bytes, not a physical lens, sensor, screenshot, or live game validation.
