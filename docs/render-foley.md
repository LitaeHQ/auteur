# Render an audible Foley draft without opening the game

Use `tools/post/render-foley.mjs` to mix your own short sounds into a real
stereo PCM WAV. It applies the moving listener/emitter geometry,
attenuation, fades, stereo pan and selected trims from
[`foley.plan`](foley.md). It does not record, play, or modify any game
audio.

Put a mono PCM16 `tap.wav` next to this `cue-mix.json`:

```json
{
  "format":"auteur.foley-asset-mix/1",
  "sampleRate":24000,
  "assets":{"tap":{"file":"tap.wav"}},
  "scene":{
    "durationMs":350,
    "listener":[{"atMs":0,"pos":[0,0,1]}],
    "sources":[{
      "id":"visitor",
      "path":[{"atMs":0,"pos":[-1,1,1]},{"atMs":350,"pos":[1,1,1]}],
      "cues":[{"sound":"tap","fromMs":40,"toMs":300,"attackMs":15,"releaseMs":30}]
    }]
  }
}
```

From the repository checkout:

```sh
node tools/post/render-foley.mjs --spec cue-mix.json --out offline-preview.wav
```

The example puts the selected 260 ms of `tap.wav` into a moving stereo
image. Match the input's sample rate to `sampleRate`. The output is an
editable audio preview, not automatically joined to an animatic or added
to a video.

## Select the original audio deliberately

- Have up to eight named assets. Use simple WAV filenames inside the
  spec directory, mono signed 16-bit PCM, at 24, 32, 44.1 or 48 kHz.
  All assets must use the chosen rate; the renderer never resamples,
  loops, searches for sounds or downloads an asset.
- Use ordinary Foley listener paths, emitters, peak ceiling, optional
  screens, and focus/quiet windows. The scene runs for 100–12,000 ms,
  with 1–4 sources and 1–4 cues per source. The file-based version replaces
  each cue's supplied `bodyDb/peakDb` with `sound`, and optionally
  `offsetFrames` into that WAV and `gainDb` (0 down to −60 dB). The
  selected gain-adjusted slice is measured before planning. A slice that
  is silent or too short fails; it is not padded or stretched. The
  attack/release settings start from the original cue time.
- Each processed sample uses the chosen static trim, current stereo
  gains and the authored fade. At a potentially screened edge the
  preview uses the higher gain rather than assuming a wall attenuated
  the sound. This leaves an explicit count of ambiguous screened
  source samples in the report. There is no reflection, reverberation,
  Doppler, loudness normalization or automatic limiter.

## Check the output that would actually be written

The model checks declared focus and quiet requirements on its planning
grid. The renderer then runs an additional per-channel sample check
over the actual mix, including the configured quiet windows and output
quantization, so a between-grid peak cannot be hidden by that grid.
It never silently attenuates a violating mix into a pass. A blocked
output makes no WAV, and a successful run never overwrites an existing
file.

The JSON report lists the measured source-slice amplitudes, chosen
trims, output sample peaks and peak frames, and the output SHA-256.
These are **sample amplitudes**, not intersample true peak, perceived
loudness, intelligibility or proof an effect is audible in the game.
The planning model limits extremely low envelope values to its −90 dBFS
floor; the report preserves the measured values. In MCP,
`foley.gains(originalPlan, atMs)` exposes only the raw linear stereo
multipliers for the original successful offline plan, not playback.

`node --test tools/tests/foley-render.test.mjs` checks exact PCM output,
clip offsets and fades, known/unknown screen paths, a between-grid
headroom failure, real exclusive CLI writes, and disconnected
MCP gain lookup.

For a short fixed listening position, use the
[offline room reflection renderer](room-reflections.md) to add explicit
finite-wall early arrivals. It is separate from the moving dry mix.
