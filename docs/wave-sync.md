# Align a separate take to a scratch recording

Use this when two recordings share audible material and you need a sample-timed
copy of one track, for example a dry microphone feed against the camera's scratch
recording. This is different from [authored edit varispeed](conform-edit-audio.md),
where the mapping already comes from edit pins, and from [A/V coded slate](av-slate.md),
which inserts synthetic timing marks. Wave Sync searches the supplied sound
itself and declines an uncertain match.

Both local inputs must be **48 kHz PCM16 WAV**. The scratch reference is mono.
The take may be mono or stereo; nominate a matching channel and both take
channels are resampled with the same clock, preserving between-channel timing
and polarity. The output is a separately written excerpt of the take, not a
processed copy of the scratch track or a sound replacement in footage.

## Local workflow

Place the reference and take WAVs in the same folder as this JSON spec.
Pick 3+ nonoverlapping fit windows and 2+ different held-out windows.
The fit span should bracket the delivery excerpt; checks must cover both halves.
Choose a passage with distinctive shared transients, not a recurring beat or a
different actor reading the same words.

```json
{
  "format": "auteur.wave-sync-render/1",
  "referenceFile": "scratch.wav",
  "takeFile": "take.wav",
  "takeChannels": 2,
  "takeChannel": 1,
  "windows": [
    {"id": "early", "role": "fit", "centerMs": 500, "lengthMs": 18},
    {"id": "check1", "role": "check", "centerMs": 1250, "lengthMs": 18},
    {"id": "middle", "role": "fit", "centerMs": 2000, "lengthMs": 18},
    {"id": "check2", "role": "check", "centerMs": 2750, "lengthMs": 18},
    {"id": "late", "role": "fit", "centerMs": 3500, "lengthMs": 18}
  ],
  "search": {
    "priorOffsetMs": 0,
    "searchRadiusMs": 80,
    "minCorrelation": 0.72,
    "minPeakMargin": 0.08
  },
  "limits": {"maxDriftPpm": 2000, "maxFitSamples": 2, "maxWithheldSamples": 3},
  "render": {"fromMs": 650, "toMs": 3200, "peakCeilingDb": -0.5}
}
```

```sh
node tools/post/conform-wave-sync.mjs --spec sync.json --out synced.wav
```

A positive reported offset means **read a later take sample at reference zero**.
The rate describes take samples per reference sample; a positive ppm value
indicates a faster take sample coordinate under this mapping. The output sample
zero represents exactly `render.fromMs` on the reference timeline.
Use that placement in the editor. No gain, EQ, polarity inversion, fades,
silence insertion, or original-file edits are applied.

## Evidence and bounds

- Candidates are sought near each declared timing prior with signed, zero-mean
  normalized cross-correlation. The implementation uses linear FFT convolution
  plus window sums, not circular correlation. A quiet reference, an inverted
  response, a near-equal alternative peak, or the strongest peak falling at the
  search boundary blocks export rather than guessing. Integer correlation
  peaks use a bounded three-point subsample refinement.
- Only `fit` marks choose the affine clock; `check` marks can
  reject it but cannot make it fit. The report retains actual input WAV hashes,
  match peaks, coordinate residuals and output SHA-256. No correlation pattern
  can establish that two performances or other media represent the same event
  outside those windows.
- Output is band-limited windowed-sinc resampling over the measured interval,
  with required source filter handles and a conservative sample-peak guard.
  A covered held-out mark is also remeasured on the quantized output; any
  misalignment blocks export. A mark outside the requested output excerpt
  stays explicitly unobserved on that output, not silently counted as a pass.
  The source excerpt may be at most 12 seconds and cannot extrapolate beyond
  the training anchors. There is no overwrite or output for a blocked fit.
- MCP `waveSync.fit(...)` accepts supplied sample correspondences
  without audio I/O, and `waveSync.sample(...)` reports the original
  plan map inside the measured interval. The local CLI is required to search
  source waveform and produce WAV bytes.

A shared scratch/reference waveform is not proof of game clock speed, audible
quality, lip-sync, who spoke, or external clock calibration. Tests exercise
actual drifted PCM, an ambiguous tone, inverted and quiet signals, quantized
held-out checks and an independently decoded stereo WAV. See
[SciPy's correlation definition](https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.correlate.html)
and [Julius O. Smith's windowed-sinc reference](https://www.dsprelated.com/freebooks/pasp/Windowed_Sinc_Interpolation.html).
