# Stereo Plate: dense axial depth from controlled stereo

Stereo Plate finds pixel correspondences in **already rectified**, synchronized views. It exports axial depths for the reference image and leaves ambiguous or independently unconfirmed pixels unknown. It complements `landmarkBounds` (sparse named correspondences) and `depthPlate.render` (reprojects colors with depth you already have). It does not rectify cameras, read game images, track dynamic subjects, or infer depth for drawings or missing observations.

## Camera and image assumptions

- The reference, primary, and withheld cameras have all been rectified to the same horizontal focal length, principal point and crop. They have parallel forward vectors and differ only by **known translations along camera right**. Use measured baselines in meters. The primary translation is positive; each reserved view may use a negative or positive translation. A withheld baseline is distinct from the primary and has magnitude between half and triple that primary baseline. Different file encodings alone do not constitute distinct views.
- Preserve the same static opaque scene, synchronized frames, shared exposure/encoding and scale. The solver compares encoded RGB values locally, so it is not invariant to color grading, exposure adjustments, reflections, moving occluders, or time shifts. It will conservatively withhold many such cases but cannot authenticate the input conditions.
- The images use shared dimensions (16–240 px wide, 8–192 high, up to 24,000 total subject to the disparity work limit). Each image is exactly one packed `rgb8`, packed `rgba8`, opaque RGB(A) `png`, or current opaque PNG `image` attachment. Unknown raw alpha (<255) is not sampled. The platform may show tinted/raw PNG data strangely; the adapter preserves the original reference RGB bytes, so use sRGB8 input if directly chaining to a tool that expects sRGB8.

```js
const s = stereoPlate.solve({
  width, height, focalPx: 90, unitM: .001,
  reference: referenceRGB,
  primary: {offsetM: .3, raster: rightRGB},
  witnesses: [{offsetM: -.5, raster: independentlyCapturedLeftRGB}],
  disparityPx: [1, 21]
});
if (s.state === "blocked") return s;
const q = stereoPlate.probe(s, [[24,16],[50,19]]);
return {s, q};
```

The positive **integer** disparity search bounds must be wide enough to test alternatives. Both a small and a larger patch must agree and uniquely match, with a minimum horizontal texture reserve. Winning the edge of the requested search range does not count. A match also has to agree when searched from right back to left. At the final delivered axial depth the reserved view must match the predicted signed disparity using fractional horizontal interpolation, and must beat displaced rivals. An independently usable view with a poor score vetoes the pixel. Repeated patterns, cropped borders, alpha, reverse disagreement, overly coarse depth encoding, and reserved-view disagreement receive different evidence status.

Default costs and guards in encoded code values are `minTexture8:6`, `maxCost8:13`, `minGap8:2.2`, `maxWitnessCost8:15`, and `minWitnessGap8:2`. `radius:1` uses 3×3 and 5×5 patches. Unit scale must be .0001–.05 m per code. The nominal depth is focalLengthPixels × primaryBaselineMeters ÷ integerDisparityPixels. The sampled disparity cell `[d-.5,d+.5]` is reported as a depth interval, **not** a confidence interval or proof of subpixel geometry.

## Export and reuse

- The **16-bit untagged RGBA depth PNG** repeats the axial code in all three RGB channels; valid alpha is 65535. Multiply the code by `unitM`. Unknown pixels have zero data and alpha zero, not zero physical depth. The attached 8-bit evidence PNG shows why pixels were withheld.
- `stereoPlate.probe` reads the exact code, disparity, score and independent witness count at requested reference coordinates. Distinguish exact exported integer codes from rounded display values.
- `stereoPlate.plate` returns the untouched reference `rgb8`, packed little-endian uint16 axial `depth16le` with unknown code 0, and `unitM`. Pass those to an authored camera tool **inside the same script** to avoid serializing a large payload into a chat result. Attach the actual calibrated reference camera separately; the adapter never guesses the camera position, projection offset, or orientation. For example, with `const d=stereoPlate.plate(s)`, pass `sources:{ref:{view:referenceCalibration,rgb8:d.rgb8,depth16le:d.depth16le,unitM:d.unitM}}` to `depthPlate.render`.

This is a calibrated-input correspondence model only. It doesn't establish scene identity, visibility of any object, clear placement space, physical surface quality, actual runtime depth, or live validation. Every report has `executed:false`, `visualConfirmed:null` and `worldGeometryConfirmed:null`. Run `node --test tools/tests/stereo-plate.test.mjs` to check metric depth, reverse ambiguity, held-out refusal, and the public disconnected MCP producing real PNGs and a depth adapter.
