# Mirror Probe: unwrap a controlled environment light map

Mirror Probe turns supplied, calibrated **orthographic chrome-sphere plates** into a 2:1 angular radiance map. It is not a panorama stitcher, a camera or game call, or a method for recovering lost intensity from tone-mapped footage. It is useful when you already control an ideal mirror-ball render and want to reuse its environment lighting without treating the grazing rims and occluders as valid sky.

## Supply calibrated probes

- Capture or render the same static, far-field environment with different orthographic viewpoints. Give each view a normalized direction `toCamera` from the sphere toward the camera, an `upHint`, and the sphere projected `circle:[cx,cy,radius]`. Pixel coordinates refer to integer pixel centers; the radius is in pixels. The two view hints should be nearly perpendicular. The model assumes an ideal smooth mirror sphere, not a perspective screenshot, a rough/colored metal sphere or a reflective game object with screen-space artifacts.
- Use two to four `role:"build"` probes and one to three independently oriented `role:"witness"` probes whose samples are excluded from the reconstruction. A changed crop/format, covered part or encoded bytes outside the sphere do not create an independent measurement. Supply full-opacity alpha where the source sphere is reliable; a partly or fully masked interpolation tap makes that probe unavailable in that direction.
- Use the same linear radiance scale for every input. An 8-bit source must be known `srgb8` or `linear8`, with 1.0 at full scale, not a locally tone-mapped screenshot. Use `linear16` + the companion `mapWhite` of a relative-radiance data map for above-reference values. A current same-script 16-bit `Exposure Stack` output can serve as one such source **if it depicts the required ideal orthographic sphere and uses the same relative exposure scale**; the file format alone doesn't establish that. There is no exposure compensation, white balance or polar alignment estimation here.

```js
const fit = mirrorProbe.solve({
  output: [96, 48], mapWhite: 4,
  frames: [
    {id: "south", role: "build", imageSize: [128, 128], circle: [63.5, 63.5, 57],
     toCamera: [0,-1,0], upHint: [0,0,1], encoding: "linear16", mapWhite: 4, raster: {image: southData}},
    {id: "east", role: "build", imageSize: [128, 128], circle: [63.5, 63.5, 57],
     toCamera: [1,0,0], upHint: [0,0,1], encoding: "linear16", mapWhite: 4, raster: {image: eastData}},
    {id: "north", role: "witness", imageSize: [128, 128], circle: [63.5, 63.5, 57],
     toCamera: [0,1,0], upHint: [0,0,1], encoding: "linear16", mapWhite: 4, raster: {image: northData}}
  ]
});
return {fit, sample: mirrorProbe.probe(fit, [[12, 24], [49, 18]])};
```

Frames accept one `rgb8`, `rgba8`, or big-endian `rgba16` base64 packed raster, a `png` base64 file, or current PNG `image` attachment number. PNG input supports noninterlaced RGB/RGBA at the declared 8- or 16-bit width; alternate color transfer metadata, palette, animation, and mismatched sRGB tags are refused. Width and height must each be 8–480 pixels, up to 76,800 pixels per input. The output is 2:1, up to 480 pixels wide within the same pixel bound.

## How directions are accepted

Longitude zero points world +Y, positive longitude turns toward +X, and north is +Z. The seam lies at ±180 degrees and the raster stores **pixel-center** directions. For world direction D and camera direction V, the specular normal is the normalized vector D + V. Bilinear samples at the corresponding ball location are decoded into linear light. Grazing angles and invalid interpolation taps drop that probe for that direction.

A direction requires mutually compatible build samples and at least one usable withheld view that is separated from every contributing build orientation. The withheld pixels test the **quantized delivered values** and never adjust them. The fit also does not ignore a disagreement from another usable witness. Defaults: `minCos:.25` for usable surface-facing cosine (0 is grazing), `minBuilds:2` (can be reduced to 1 without dropping the separate witness), `minViewAngleDeg:15`, `absTol:.035`, `relativeTol:.12`. Reconstructed values exceeding output capacity are unknown, not clipped.

## Read the map

- The **16-bit linear RGBA data map** stores RGB as `code16 × mapWhite / 65535` with no display transfer tag, and alpha 65535 for accepted directions or 0 for missing evidence. Keep the report's scale with the data map.
- The **SDR preview** is tone-mapped for viewing and tagged sRGB. Changing `previewEV` changes the preview only.
- The **evidence PNG** separates too few builds, poorly separated directions, build conflicts, too few independent witnesses, witness conflicts, format-range loss and supported pixels. `solidAngleCoverage` weights accepted raster cells by their angular area, so the polar oversampling of an equirectangular image does not inflate support. It is a property of the sampled output, not proof of continuous lighting.
- `probe` reads the exact stored values and world direction, or gives the unknown reason. It requires the original receipt from the same script and does not interpolate over missing cells.

A valid map still does not establish a physical camera response, calibrated nits, actual scenery, materials, game lighting, or HDR display behavior. Every report has `executed:false`, `visualConfirmed:null` and `liveConfirmed:null`. Run `node --test tools/tests/mirror-probe.test.mjs` for analytic synthetic environments, false-witness controls, 16-bit attachment decoding and the disconnected public MCP workflow.
