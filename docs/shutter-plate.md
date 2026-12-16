# Shutter Plate: render motion instead of just estimating smear

Shutter Fit estimates what a shutter setting does to flickering lights and authored speeds. Shutter Plate answers a different question: **what does a moving 2D layer look like in this one exposure?** It renders an sRGB preview and a numeric opacity map from a supplied complete cutout and a timed trajectory. Use it to compare a clean static frame, a long exposure, and the skew from a rolling readout. It does not derive trajectory, motion vectors or depth from footage.

## Use it

```js
const shot = shutterPlate.plan({
  width: 96, height: 64,
  crop: [8, 8, 88, 56],       // optional; full canvas is the default
  spriteWidth: 18, spriteHeight: 12,
  openS: 0, shutterS: 1/60,
  readoutS: 1/100, direction: "down",
  keys: [
    {atS: 0, xy: [15.25, 16]},
    {atS: .012, xy: [25, 18.5]},
    {atS: .04, xy: [46.5, 23]}
  ]
});
if (shot.state === "blocked") return shot;
return shutterPlate.render(shot, {
  sprite: {rgba8: completeForegroundBase64},
  background: {image: existingOpaqueBackPlateIndex}
});
```

- `xy` is the canvas position of the sprite's **top-left pixel center**, not its outer edge. Integer coordinates refer to pixel centers. Fractional translation is bilinear. Path keys are in a shared seconds clock. The sprite translates at constant velocity between keys; equal origins on successive keys make an explicit hold. It never warps, rotates, scales or changes shade.
- All rows expose for `shutterS`. With a rolling readout, row center `(y + .5) / height` adds that fraction of `readoutS` to `openS`; `up` reverses the order. The canvas height, not the crop height, controls that timing. Set `readoutS:0` for a global shutter. Every exported row must have a fully bracketed exposure window; a missing head or tail is blocked, never extrapolated. The plan reports first and last inspected row windows, samples and bounded work.
- Supply a complete straight-alpha sRGB sprite in tightly packed row-major `rgba8` base64. Pixels outside its raster are treated as transparent, as are zero-alpha pixels. That is a statement you make about the source, not a way to handle uncertain pixels from a different tool. The optional stationary background takes `rgb8`, `rgba8` or opaque 8-bit RGB(A) PNG via `png` base64 or a same-script `image` attachment number. Pass no background to keep the result transparent. PNG alternates with profile/gamma or animation chunks are refused.
- Canvas dimensions: 8–480 pixels per side. Sprite dimensions: 1–480. Both cap at 76,800 total pixels. Path supports 2–64 strictly ordered keys. `crop` is an integer half-open rectangle `[left, top, right, bottom]`. Excessive integration work is an explicit refusal. The usable plan receipt must be the same object from the same script.

## What was computed

Inside a piecewise-linear path interval, the bilinear source footprint changes polynomial only when the translated origin crosses an integer grid line. The implementation splits each row exposure at path keys and those crossing times. It applies the two-point Gauss rule on each subinterval, which integrates the resulting degree-at-most-two weights exactly within this model, subject to numerical and PNG output quantization. It integrates **premultiplied linear-light** RGB and alpha, then composites over the static background. Transparent source RGB cannot contaminate the edges. Leaving the canvas does not renormalize brightness to the remaining visible samples.

The **sRGB RGBA preview** is a regular image. The **16-bit grayscale coverage image** is data, not a view transform: divide by 65535 to get time-averaged sprite opacity without the background. It retains separate endpoints, faint fractional trails, partial-alpha contributions and their actual integration weights. `integratedAlphaPixels` is the sum of sprite coverage before output quantization within the exported crop. The counts distinguish unexposed, partly covered and fully covered pixels.

This is not optical flow, lens blur, real rolling-shutter calibration, nonrigid motion, or a test of what the game can record. Receipts retain `executed:false` and `visualConfirmed:null`.

Run `node --test tools/tests/shutter-plate.test.mjs` for analytic straight and diagonal weights, a separately sampled rolling-shutter reference, alpha rules, hard limits and two CRC-validated PNGs from the public disconnected MCP.
