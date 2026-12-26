# Recut sound when the picture timing changes

Use `tools/post/conform-edit-audio.mjs` to turn stereo **source** mixes into
one stereo WAV that follows an [edit-time plan](edit-time.md). A bell
in a wide shot can now slow down with that shot, stop during a freeze,
and give way to a different take at an off-grid cut. This is varispeed:
**speed changes pitch**. For a score or voice-over already timed to the
finished edit, skip this step and [mux the final mix](proxy-mov.md).

## Try a one-second cut

Save this as `edit-audio.json`. Provide your own stereo PCM16 WAVs in
the same directory, e.g. two [Foley renders](render-foley.md) timed to
the original takes. The first WAV needs at least 8,000 stereo sample
frames and the second needs 6,000 at 24 kHz.

```json
{
  "format":"auteur.audio-conform/1",
  "sampleRate":24000,
  "audio":{
    "wide":{"file":"wide.wav","gainDb":-3},
    "detail":{"file":"detail.wav"}
  },
  "edit":{
    "fps":24,
    "sources":{"wide":{"fps":24,"frames":24},"detail":{"fps":24,"frames":24}},
    "segments":[
      {"id":"reveal","source":"wide","outputFrames":13,
       "pins":[{"at":0,"frame":0},{"at":13,"frame":8}]},
      {"id":"pause","source":"wide","outputFrames":5,"holdFrame":8},
      {"id":"insert","source":"detail","outputFrames":6,
       "pins":[{"at":0,"frame":0},{"at":6,"frame":6}]}
    ],
    "beats":[{"id":"bell","segment":"reveal","atFrame":8,"sourceFrame":4}]
  }
}
```

```sh
node tools/post/conform-edit-audio.mjs --spec edit-audio.json --out cut.wav
```

The bell's original frame 4 (sample 4,000) maps to frame 8 (sample
8,000). Samples 13,000 through 17,999 are silent; the insert begins at
18,000. The file has 24,000 stereo frames. The default 4 ms edge fade
starts the insert at zero amplitude and does not move its sample clock.

Pass that same `edit` object to `editTime.plan` in Auteur and render
the original [animatic](animatic.md) with your own source boxes and views.
Save its first, animated PNG attachment as `cut.png`, then run:

```sh
node tools/post/mux-proxy-preview.mjs --video cut.png --audio cut.wav --out draft.mov
```

## Source coverage and clock

- Use the authored input, not a plan summary. Optional top-level
  `fromFrame` and `toFrame` choose a half-open excerpt on the edit's
  frame grid, maximum six seconds. Use identical bounds in the animatic.
- Map each moving source in the excerpt to a simple WAV filename. The
  tool reads stereo signed PCM16 at 24, 32, 44.1 or 48 kHz, matching
  `sampleRate`. It loads at most 8 MiB per track, with no automatic
  rate conversion. Held pictures are explicitly silent, so a held-only
  source does not need a file.
- Optional `firstSample` is the integer **source-clock** coordinate
  of the WAV's first stereo sample frame. Zero means the WAV starts
  with the take. If the file starts half a second into a 24 kHz take,
  use 12000; if it includes half a second of pre-roll, use -12000.
  Every required source interval must be covered. No missing handle
  gets padded or looped.
- Each cut, pin and beat is rounded on the animatic's 50,000-tick clock
  relative to the excerpt origin, then to the nearest output sample
  frame. Intervening sample times follow the planned cubic curve between
  those anchors. Audio uses continuous source time, not the low preview
  frame rate or the picture renderer's last-whole-frame poses.
- A windowed sinc interpolator narrows its bandwidth on speed-up.
  Only consecutive moving segments joined by `flow` can share samples
  across an edit boundary. Filters truncate and normalize at trim edges;
  even a full-scale sound just beyond a hard cut cannot bleed in.
  Top-level `fadeMs` (0–100, default 4) tapers each end of a continuous
  run independently, shortened to fit if necessary. Set zero for hard
  edges. No crossfade, pitch correction, or mastering limiter is added.
- Per-source `gainDb` (−60 to 0, default 0) attenuates after resampling.
  Interpolation can overshoot even when all input samples are legal.
  PCM overflow or a blocked edit returns exit 2 with no WAV. Bad input,
  missing samples or an existing output file returns exit 1.

Inspect the JSON report: `spans` lists output sample ranges and anchors;
`audioRuns` lists continuous trim ranges in each input file, output
positions and actual fades. The hashes identify the inputs and output.
These are offline artifacts, **not evidence** that a real take has
the supplied sync, that sound is audible in the game or that a mix
has a safe intersample true peak.

Run `node --test tools/tests/conform-edit-audio.test.mjs` for waveform
and cut checks plus the disconnected MCP → MOV test. If FFmpeg is on
the path, that test decodes and compares every delivered PCM sample.
