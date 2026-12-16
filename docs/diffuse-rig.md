# Diffuse Rig: approximate an environment with a small lighting rig

Given a measured or authored angular radiance map, Diffuse Rig suggests a small **relative RGB** lighting setup that reproduces its diffuse response on authored face normals. This helps carry a light look to back, side and sloped surfaces without assuming that a match on the front means everything else matches. It does not configure game lights or report actual brightness in lux or nits.

## Inputs and workflow

Supply a 2:1 16-bit linear RGBA raster in the same orientation as `mirrorProbe`: world +Y at longitude zero, +X at positive 90°, +Z north. `environment.mapWhite` sets the scale, so RGB intensity is `code16 × mapWhite / 65535`. Alpha 65535 is a known angular sample; any other alpha is unavailable. Use packed big-endian `rgba16`, an untagged noninterlaced 16-bit RGBA `png`, or a current `image` attachment number, such as a prior `mirrorProbe` radiance output. The raster must be no more than 480 pixels wide or 76,800 total pixels. An SDR preview or RGB with a color-transfer tag is not valid radiance data.

```js
const fit = diffuseRig.fit({
  environment: {size: [96, 48], mapWhite: 4, image: angularRadianceImage},
  normals: [
    {id: "front", normal: [0,-1,0], role: "fit"},
    {id: "side", normal: [-1,0,0], role: "fit"},
    {id: "top", normal: [0,0,1], role: "fit"},
    {id: "angled", normal: [1,1,.6], role: "fit"},
    {id: "rearRamp", normal: [0,1,.5], role: "witness"}
  ],
  candidates: [
    {id: "highLeft", direction: [-1,-1,.7]},
    {id: "rearFill", direction: [0,1,.2]},
    {id: "softTop", direction: [1,0,2]}
  ],
  maxLights: 2, ambientCap: .45, intensityCap: 4
});
const check = diffuseRig.check(fit, [{id: "newAngle", normal: [.5,-.4,.15]}]);
return {fit, check};
```

Use 4–12 distinct fit normals and 1–5 withheld normals separated by at least the authored angular guard (default 8°). Face normals point outward. Each candidate direction points **from the illuminated surface toward the nominal lamp**, not along its outgoing rays. The tool searches authored subsets only: up to seven candidate directions, up to three chosen lamps, and an optional constant ambient RGB term. `ambientCap:0` disables the ambient term. Directional contributions have a simple positive cosine falloff; the model has no position or distance attenuation.

## What was measured and fitted

For each supplied face, the tool uses the solid-angle weighted cosine of every angular cell **center**. It normalizes by the full discrete cosine-weighted hemisphere, so a uniform environment stays uniform at finite resolution. This is the diffuse response of the declared raster, not an exact continuous hemispherical integral, and small bright features can be poorly sampled.

Known angular contributions produce a lower bound. If a direction is missing, the upper bound needs an explicit `unknownMaxRadiance` for unsampled cells; it is **not** assumed equal to map white. Missing angular support then contributes a range from zero to that cap times its cosine weight. A normal can still be unsupported if its coverage is below `minCoverage` (default .93) or its propagated interval exceeds `maxUnknown` (default .12 relative units). If you cannot justify an upper bound, leave it unset: the result is inconclusive rather than silently treating holes as black.

A bounded least-squares search chooses among the allowed subsets and never uses held-out normals to select or refit the winner. The delivered rounded RGB coefficients must lie within tolerance of **both ends** of each supplied target interval to match; possible-but-not-guaranteed matches are inconclusive. Tolerances are `absTol` (default .035) plus `relativeTol` (default .08) times the interval's upper value. The `rig` field is returned only when both the fit normals and the withheld set pass. A blocked candidate can still be diagnosed on fresh normals with `check`, but cannot be mistaken for an accepted rig. If fit normals lack estimable data no candidate is exposed. `check` uses the original fit object within the same script and cannot use new normals to change the rig.

The result models only diffuse orientation response. It has no surfaces, cast shadows, color-management guarantee, specular lobe, time, renderer or gameplay evidence. `executed:false`, `visualConfirmed:null` and `worldClearance:null` remain true to that scope. Run `node --test tools/tests/diffuse-rig.test.mjs` for exact uniform response, sparse colored fitting, a withheld-normal failure, missing-environment intervals, 16-bit PNG ingestion, and the public disconnected MCP.
