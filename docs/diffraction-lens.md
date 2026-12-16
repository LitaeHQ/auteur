# Diffraction and in-focus aperture stars

A lens can be in perfect geometric focus and still spread an unresolved
point. Diffraction softens small detail as the aperture closes, and
polygonal blades create directional stars. `diffractionLens` models this
separately from [Tilt Focus](tilt-focus.md) and [Bokeh Stage](bokeh-stage.md),
which model **geometric defocus**. It compares apertures at a fixed
physical sensor scale, not by stretching previews to an equal footprint.

```js
const d=diffractionLens.plan({
  pixelPitchUm:4,
  bands:[{nm:550,weight:1}],
  candidates:[
    {id:"open",fNumber:4,pupil:{blades:0}},
    {id:"star",fNumber:8,pupil:{blades:6,rotationDeg:15}},
    {id:"closed",fNumber:16,pupil:{blades:0}}
  ],
  limits:{minNyquistMtf:.2,maxEnergy80Pixels:4}
});
return {
  plan:d,
  detail:diffractionLens.mtf(d,"star",{cyclesPerMm:[30,80,125],axisDeg:30}),
  image:diffractionLens.preview(d,{ids:["open","star","closed"],halfWidthUm:26})
};
```

The example keeps more sampled contrast at pixel Nyquist at f/4 than
at f/8 or f/16. The f/8 polygon gives six stronger modeled directions;
the f/16 circular point spreads farther on the **same** sensor scale.
This is not a recommendation to stop down or open up on an actual
camera. Geometric depth of field, exposure, sensor noise and post
processing may dominate that decision.

## Spec and readings

- `pixelPitchUm` is physical pixel pitch. `bands` are one to four
  incoherent relative intensity weights by wavelength; they are
  normalized. Only one to six candidate apertures are evaluated.
  `fNumber` is based on nominal outer pupil diameter, so adopting a
  polygon at the same f-number changes shape and admitted area.
- Specify a circular pupil with zero blades or use a regular polygon of
  3–12 sides. `rotationDeg` is the direction of its first **vertex**,
  clockwise from image +x. Reported ideal spike directions are edge
  normals and their opposites: an even polygon shares opposing normals,
  while an odd polygon has twice as many directions. These are geometry
  guides, not detected spikes. A centered obscuration fraction is
  measured as the blocked diameter relative to the nominal outer
  diameter. Optional signed `defocusUm` is a quadratic pupil-edge
  optical-path difference, not a sensor shift in micrometres.
- `pointSpread` encircled-energy diameters are estimates using samples
  within the numerical FFT support, normalized to that support.
  `circleAiryDiameterUm` is the independent first-zero analytic
  reference only for an unobstructed circular pupil at zero OPD. It is
  not identical to the measured 80% diameter or a polygon's central
  shape. `parsevalMaxRelativeError` checks internal energy bookkeeping,
  not agreement with a measured lens.
- The optical transfer uses the complex autocorrelation of the pupil.
  Per-band **signed complex** transfers are weighted before taking the
  contrast magnitude. `withPixel` multiplies by an ideal square pixel
  aperture sinc, not a measured sensor MTF. Read arbitrary directions
  and spatial frequencies in cycles/mm with `diffractionLens.mtf`.
  Candidate criteria check the worst of four sampled directions at
  the native pixel Nyquist (0°, 45°, 90°, 135°). That isn't a continuous
  lower bound over all possible angles.
- Compare a coarse pupil grid against the finer grid (fine 32 or 64
  samples across the diameter, coarse half as many). Candidates whose
  sampled contrast or spread varies beyond the stated convergence
  margins don't pass the numerical gate. First passing candidate
  wins; a blocked candidate can still be inspected and previewed.
- The preview samples the Fourier PSF at one common physical pitch,
  names its span in µm and shares one logarithmic display scale across
  all panels. Equal total point energy is a synthetic comparison
  normalization; the separately reported pupil area must not be
  confused with actual transmission. Rendering beyond the common
  numerical grid is refused. Integrated pixel values from a plotted
  viewport are rough sampling estimates, not absolute radiant energy.

The sampled scalar model zero-pads each finite pupil fourfold before a
2D FFT; view intensity is squared magnitude. Diffraction PSFs scale
with wavelength times f-number. Optical transfer follows the pupil
autocorrelation relationship for incoherent imaging, as described in
[MIT Lincoln Laboratory's Fourier-space imaging discussion](https://archive.ll.mit.edu/publications/journal/pdf/vol08_no1/8.1.2.fourierspaceimage.pdf).
No lens reflections, ghosts, off-axis aberrations, sensor response,
actual image blur, HDR, live material or game output is verified.
