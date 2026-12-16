# Relief Sheet: integrate an evidenced normal plate into a height draft

A normal map describes which way a surface leans. It does **not** contain its height or prove flatness. Relief Sheet turns supported normal directions into a discrete metric height lattice, but only where a connected piece of slope evidence agrees with independent absolute height measurements. It preserves holes and refused components. It never reads the game.

## Use compatible samples

- Give an actual 16-bit RGBA **signed normal data** raster, not an ordinary shaded or color-coded image. R/G/B encode a unit normal as `2 × code16 / 65535 − 1`. Only full alpha is valid support. Raw packed big-endian `rgba16`, a noninterlaced 16-bit RGBA data `png`, or a same-script `image` attachment number is accepted. A `photometricPlate.normalImage` can work if its supplied normal basis is the relief grid basis. Can't infer the convention from a pretty display image.
- Establish metric spacing in a common right-handed world XY/Z frame. Raster x grows with +X; source rows grow **opposite +Y**. `originXY` is the world coordinate of the lower-left lattice sample (source pixel `[0,height−1]`). `stepM` is one spacing or `[dx,dy]`. The input format is 4–192 samples per side, at most 24,000 total. Each known normal needs positive Z with enough inclination reserve for a single height field. Needs calibrated lateral scale, not a perspective screenshot with varying scale.
- Give exact pixel coordinates of one or more measured `role:"datum"` height pins and reserve one or more independent `role:"witness"` heights. Every accepted four-connected region needs its own datum and separated held-out heights; it cannot borrow those of a nearby disconnected patch. The withheld heights never enter the solve. Height pins over masked/invalid normals are reported unavailable. A thin tree-like region with no cycle is underconstrained for repeatable slope checking and remains unknown.
- Choose `heightOriginM` and `heightSpanM` for the data export. An out-of-range height withholds its whole connected component rather than clipping the output to the chosen scale.

```js
const sheet = reliefSheet.solve({
  normal: {size: [16, 16], image: solvedNormalAttachment},
  originXY: [10, 20], stepM: .5,
  heightOriginM: 0, heightSpanM: 4,
  pins: [
    {id: "datum", role: "datum", pixel: [2,13], heightM: 1.02},
    {id: "heldOut", role: "witness", pixel: [12,3], heightM: 1.72}
  ]
});
const grid = reliefSheet.terrain(sheet,{sourceRect: [0,0,16,16]});
return {sheet, grid};
```

## Evidence and outputs

Slopes are derived as `−Nx/Nz` and `−Ny/Nz`. Each observed neighbor edge uses the mean of endpoint slopes times its metric step, so the model truly changes sign moving down an image row. The solver minimizes accumulated incompatible edge differences, with hard datum heights, in a sparse system per component. It does **not** fill holes or independently trust a gradient that happens to predict one path to an endpoint. Remaining edge residuals, datum quantization and withheld heights are checked against the exact delivered quantized codes. A bounded solver budget or ill-supported topology withholds the affected region.

- `heightImage`: 16-bit untagged RGBA data PNG. The three RGB words repeat one channel for compatibility. Physical height is `heightOriginM + word × heightSpanM / 65535`. Valid alpha is 65535. Unknowns use alpha zero and never imply height zero.
- `evidenceImage`: diagnostic PNG separating masks, invalid/grazing normals, topology, missing witnessing, solve/scale and edge/witness failures. `probe` reads source-canvas pixel coordinates, absolute XY, exact code and data availability from the original solve.
- `terrain`: emits a half-open source rectangle of 2–17 vertices per side, exact square .25–3 m spacing and ascending world-Y rows, directly compatible with `groundFit`. Unknown vertices are `null`; there must be at least one supported triangle for a draft. Anisotropic or unsupported grids are refused, not resampled or made contiguous.

`edgeTolM` defaults to .015 m, `pinTolM` .004 m, `witnessTolM` .035 m, and `minWitnessPixels` 2 pixels away from every datum in the component. A witness can set a tighter `errorM`. `minNz` and `maxSlope` default to .2 and 4, respectively. Precision in an output data word is not a survey confidence interval. Between-pixel behavior, contact, clearance, real floor support, renderer behavior and live acquisition are not established: `executed:false`, `visualConfirmed:null` and `worldClearance:null`.

Run `node --test tools/tests/relief-sheet.test.mjs` to check a quadratic surface, preserved holes and disjoint components, bad gradient/withheld-height refusal, and the public disconnected relief-to-`groundFit` chain.
