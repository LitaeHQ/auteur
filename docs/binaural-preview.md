# Render a moving binaural preview from dry sound

This adds an offline headphone rendering option alongside Auteur's
[stereo Foley renderer](render-foley.md). Equal-power panning changes levels;
this preview uses a supplied **different filter and arrival time for each ear**.
A walking source or a listener turning in place can reverse interaural delays
without a discontinuity at the 0/360° boundary. The original source samples
remain unchanged.

## Author a listening pass

```js
const hrir = {
  id: "simple-rehearsal",
  provenance: "authored",
  rows: [0, 60, 120, 180, 240, 300, 360].map((a, i) =>
    [a, [i === 1 ? 10 : 4, 4], [[.4, .1], [.5, .1]]]
  ),
  checks: [
    {row: [30, [7, 4], [[.4, .1], [.5, .1]]], maxDelayErrorSamples: .1, maxTapError: .01},
    {row: [150, [4, 4], [[.4, .1], [.5, .1]]], maxDelayErrorSamples: .1, maxTapError: .01}
  ]
};
const scene = {
  format: "auteur.binaural-preview/1", sampleRate: 48000, durationMs: 600,
  timing: "picture-locked",
  listener: [[0, 0, 0, 0], [600, 0, 0, 0]],
  sources: [{id: "steps", path: [[0, 1, 1], [600, -1, 1]]}],
  hrir
};
const p = binauralPreview.plan(scene);
return p.state === "planned" ? binauralPreview.at(p, [0, 300, 599]) : p;
```

- The stage is a horizontal 2D plane in metres. Listener keys are
  `[ms,x,y,yawDegrees]`, source keys `[ms,x,y]`. At yaw
  zero, +Y is forward and +X is right. Positive, continuously unwrapped yaw
  turns toward +X; a 350→370° turn is short, while 350→10° explicitly turns
  the long way. Both paths begin at 0 and end at the duration boundary.
- Each HRIR row is `[azimuthDegrees,[leftDelay,rightDelay],[leftFIR,rightFIR]]`;
  delays are in samples at 48 kHz. A left-minus-right reported delay greater
  than zero means the right ear arrives sooner. Supply onset-aligned FIRs of
  the same length across directions and ears, normalized to your intended
  gain, and keep the broadband timing offset in the delay fields. The
  0/360° rows must match exactly.
- The example is an **authored proxy**, not data measured on a head. If
  using measured data, supply a properly licensed, prepared horizontal slice
  with onset and broadband delays separated. `provenance` is a
  caller label, not a certificate. See the [SOFA SimpleFreeFieldHRIR
  conventions](https://sofacoustics.org/mediawiki/index.php/SimpleFreeFieldHRIR)
  for a related independent FIR-plus-delay structure. Auteur's JSON is not a
  SOFA file; it does not read or redistribute SOFA data, and its azimuth
  convention must be matched explicitly.
- Held-out directions check both delays and filter coefficients; do not reuse
  grid azimuths. A failing check prevents output. Paths are continuous
  piecewise-linear with bounded speed and yaw slew. A clearance check catches
  nearest approach between keys (0.2–50 m modeled), not just at a key.

## Export actual stereo PCM

Save the plain input object, not the returned plan, under `scene` in
a render configuration:

```js
const renderSpec = {
  format: "auteur.binaural-render/1",
  scene,
  audio: {
    steps: {file: "sole-step.wav", startMs: 10, firstFrame: 0, frames: 18000}
  },
  peakCeilingDb: -2
};
```

Save that object as JSON, with the dry **48 kHz mono PCM16** WAV in the
configuration directory, then run:

```sh
node tools/post/render-binaural-preview.mjs --spec mix.json --out headphone-preview.wav
```

The output is 48 kHz PCM16 stereo, left then right. Each source emits from
its authored place at that input sample; the renderer preserves resulting FIR
tails instead of changing an old arrival to match a new pose. Distance scales
amplitude by `referenceM / distanceM` (default reference 1 m), after
the authored source gain. Two possible timing modes:

- `picture-locked` omits the common speed-of-sound travel delay. Use
  it for already-timed Foley; the distinct ear arrival delays still apply.
- `air` adds distance divided by 343 m/s, evaluated at emission. This
  is not a wave-propagation solve for a moving receiver, nor a guarantee of
  realistic Doppler or pitch.

Fractional delays use a four-point Lagrange scatter with one explicit sample
of shared guard latency. This is a bounded short preview (1–4 sources, up to 12
seconds and 6 million authored mono taps), not a binaural room simulator.
The exporter preserves ears' full bounded tail, refuses clipping or a failed
sample-ceiling check, and never overwrites an existing file. The report
provides source/output hashes, peaks and output tail length, not true-peak
or loudness measurement.

FFmpeg tests independently decode the actual WAV and verify filter spacing and
L/R timing reversal on subsequent emissions. Separate tests check signed
fractional-delay coefficients and propagation. No listener test, validated localization, room
reflection, elevation, live capture, playback, or game verification.
