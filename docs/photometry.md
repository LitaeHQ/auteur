# Reuse a directional candela profile as stage lux and an IES file

Use this when you have an authored or independently supplied **Type C candela
web** and want the same distribution in Auteur's stage planning and in
a renderer. This complements [lightPlot](light-plot.md): lightPlot models
relative diffuse transfer from rectangular softboxes, while this model uses
supplied angular photometry with real units at point receivers in the far field.

## Model a fixture

```js
const spec = {
  format: "auteur.photometry/1",
  title: "Rehearsal key",
  verticalDeg: [0, 30, 60, 90, 120, 150, 180],
  horizontalDeg: [0],
  candelaCd: [[900, 700, 400, 0, 0, 0, 0]],
  checks: [
    {id: "nearBeam", verticalDeg: 15, horizontalDeg: 0, candelaCd: 800, toleranceCd: 1},
    {id: "beamEdge", verticalDeg: 75, horizontalDeg: 0, candelaCd: 200, toleranceCd: 1}
  ]
};
const profile = photometry.profile(spec);
if (profile.state !== "modeled") return profile;
return photometry.lux(profile, {
  origin: [0, 0, 3], axis: [0, 0, -1], azimuthZero: [1, 0, 0]
}, [
  {id: "floor", pos: [0, 0, 1], normal: [0, 0, 1]}
]);
```

The example predicts 225 lux on the floor patch two metres away: 900 candela
on axis, scaled by inverse-square distance with perpendicular incidence. This
is a **direct model**, not an on-set meter reading. `photometry.intensity`
returns the interpolated candela in up to 32 directions.

- `verticalDeg` is the angle away from the fixture's axis. It must
  span 0–180° with ordered steps no larger than 30°. For horizontal symmetry
  use `horizontalDeg: [0]`; otherwise supply the complete ordered
  0–360° azimuth grid, with steps no larger than 90°. One candela row per
  azimuth; column order follows elevation. Poles and the 0/360 seam agree.
- The azimuth-zero vector must be perpendicular to the aim axis.
  Positive azimuth rotates toward `cross(axis, azimuthZero)`; when
  aiming down -Z from +X, H90 is -Y. Mount/orient your renderer's IES node
  explicitly rather than assuming it uses these world axes.
- Held-out points are separate supplied candela values **between** table cells.
  They can veto the profile, never change the table. These may be measured or
  authored controls; they are not independent instrument validation unless you
  actually collected them independently. A profile checks computed total and
  downward hemisphere lumens, weighting by exact solid angle under its stated
  bilinear model. Supply `expectedFlux: {totalLumens, tolerancePercent}`
  to gate against another declared lumen reference.
- Receiver evaluation uses fixture aim, angular candela, inverse-square
  distance, and the surface normal. Back surfaces receive zero direct lux.
  Near receivers are returned as unmodeled, not a very large lux estimate.
  The default minimum distance is the greater of 0.25 m and five times the
  largest opening dimension. This is a conservative model guard, not a guarantee
  about a physical fixture. `level: 0..1` is an explicitly linear scalar,
  not a measured dimmer curve. No shadow or bounce model is included.

## An actual renderer input

Save the original `spec` as JSON (not a previously returned report):

```sh
node tools/export/export-photometry-ies.mjs --spec fixture.json --out rehearsal-key.ies
```

The writer emits an IESNA:LM-63-2002-compatible Type C data file with
`TILT=NONE`, metre dimensions and absolute supplied candela, marked **not
a lab report**. It supports nonnegative rectangular opening dimensions
`openingM: [width,length,height]` and optional explicit
`inputWatts`; the default zero is “not provided,” not a power claim.
A rotational input remains one authored row in the model. The file spells out
identical full-azimuth planes with near-seam guards for legacy interpolation
readers. This avoids brightness drifting between azimuths in Blender 4.3's
single-row import. A reader can still treat an **exact** angular seam as an
exclusive boundary; do not use that one endpoint as a measured lighting value.
It refuses to overwrite an existing file or emit anything after held-out
candela/flux failure. The JSON receipt includes the model summary, witness
residuals and SHA-256. No current standards certification is implied.

Use an [IES Texture](https://docs.blender.org/manual/en/5.1/render/shader_nodes/textures/ies.html)
node in Blender/Cycles, or another application that accepts Type C files.
Renderers can use different between-grid interpolation and assumptions for
conversion between photometric and radiometric values. Tests use actual
Blender/Cycles rendering to verify the generated file's relative intensities
at angular knots (one-sided at the periodic seam), not real-light calibration,
its chromaticity, or any in-game
result. See [Illuminating Engineering Society: IES files](https://ies.org/education/learn-about-ies-files/)
and [LM-63 transfer format overview](https://ies.org/products/approved-method-ies-standard-file-format-for-the-electronic-transfer-of-photometric-data-and-related-information/).
