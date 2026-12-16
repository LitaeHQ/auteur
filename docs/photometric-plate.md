# Photometric Plate: recover normals and diffuse albedo from controlled lighting

Photometric Plate fits **per-pixel** surface orientation and RGB diffuse albedo from registered images of one static subject under independently specified directional lights. It can help preview or check a material layer when you control both the image acquisition and the light changes. It is not geometry from ordinary screenshots, an asset extractor, or a proof of current gameplay.

## Prepare a controlled sequence

1. Keep the subject, camera, crop, exposure transfer, white balance and non-test lighting fixed. Capture or render one **ambient reference** with none of the test directional lights enabled. This image is subtracted at each pixel. Supply irradiance gains in consistent linear channel units; a graded or tone-mapped version of the same view is not calibration.
2. Supply 4–6 build frames and 1–2 **held-out** frames. Each changes the scene by one known directional source with positive `power:[R,G,B]` in the same relative scale as the plates. Its `direction:[x,y,z]` points from the surface **toward** the source. Directions have to span 3D, not just swing left and right in one plane; reserve genuinely distinct directions for the withheld frames.
3. Include a separate patch of known outward orientation. Controls verify known normals after reconstruction and are not extra constraints in the fit. Use reliable, mostly diffuse flat parts of the scene; a shiny surface, cast-shadow change, directional ambient, deformed surface, or unreliable control can block the export.
4. Use one coordinate basis for all normals and lights. The default `toward:[0,0,1]` means positive Z faces the camera. It is an authored orientation guard, not a basis inferred from the image. Choose a different vector when your calibrated basis differs.

```js
const result = photometricPlate.solve({
  width, height,
  ambient: {image: ambientLinearDataIndex, mapWhite: 2},
  frames: [
    {id: "right", role: "build", direction: [.6,0,.8], power: [.82,.9,.71], image: rightLinear},
    {id: "left", role: "build", direction: [-.6,0,.8], power: [.94,.76,.82], image: leftLinear},
    {id: "upper", role: "build", direction: [0,.6,.8], power: [.71,.82,.88], image: upperLinear},
    {id: "lower", role: "build", direction: [0,-.6,.8], power: [.72,.92,.78], image: lowerLinear},
    {id: "check", role: "witness", direction: [.28,.32,.88], power: [.95,.86,.92], image: heldOutLinear}
  ],
  controls: [{id: "knownFlat", rect: [0,0,8,8], normal: [0,0,1], toleranceDeg: 4}],
  albedoWhite: 1
});
if (result.state === "blocked") return result;
return {result, sample: photometricPlate.probe(result, [[18,11],[22,14]])};
```

All inputs are 8–480 pixels on each side, up to 76,800 total, and share registered dimensions. A source may be packed linear `rgb8` or `rgba8`, big-endian linear `rgba16`, a noninterlaced 8- or 16-bit RGB(A) data `png`, or a same-script PNG `image` attachment, with optional `mapWhite` (default 1). The source value is `code × mapWhite / maxCode`, and code values at `clipFraction` of white (default .985) are only lower bounds. Partial/zero alpha is missing data, not a black observation. Color-transform metadata, palette and animation are not accepted. The optional `crop` and control rectangles are integer half-open pixel bounds; controls can be outside the output crop.

## Reconstruct, verify, and read the results

At each pixel, the model solves independent channel vectors of form `albedo × normal` after subtracting the supplied ambient value and dividing by the known light powers. At least four genuinely lit, unclipped build observations with usable matrix conditioning are required. The channel directions must agree before fitting one shared normal and the channel albedos. The outward guard and albedo range are enforced, not clamped to make the answer look complete.

The actual 16-bit delivered normal and albedo codes are replayed against all available build and withheld lighting values (clipping stays censored, not a guessed exact target). At least one withheld frame must provide a nonclipped positively lit witness. Final controls must have enough supported pixels, all their supported orientations must lie within tolerance, and a failed control withholds both exported data maps. Unsupported pixels stay transparent and distinct in the color diagnostic.

- **Normal data PNG:** 16-bit RGB channels encode signed components. Decode each as `2 × code16 / 65535 − 1` and renormalize the vector. The coordinates retain the basis used for lights; no renderer-specific Y-flip or tangent conversion is applied.
- **Diffuse albedo data PNG:** 16-bit RGB values stay linear; decode them as `code16 × albedoWhite / 65535`. Both data images use alpha 65535 for supported pixels, alpha 0 for missing evidence, and no display transfer tags.
- **Evidence PNG:** distinguishes insufficient build lights, poor conditioning, disagreeing channel normals, rear-facing estimates, range limits, inconsistent build/withheld observations and valid results.
- **Probe:** use source-pixel coordinates inside the output crop and the original solved object in the same MCP script. It returns actual integer words, decoded values, and supporting sample counts. The integer words are preferable to round-tripped display floats if exact reuse matters.

This is Lambertian surface estimation in supplied color/light units, not material authentication, a depth map, mesh, real efficiency/brightness, or a live capture. Results always say `executed:false`, `visualConfirmed:null` and `worldGeometryConfirmed:null`. Run `node --test tools/tests/photometric-plate.test.mjs` to check calibrated normals and colors, incompatible witnesses/controls, alpha/PNG behavior, and three real attachments from public disconnected MCP.
