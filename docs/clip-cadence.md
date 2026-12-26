# Audit presentation cadence and visible changes in a captured clip

A file can present 60 frames per second while many of those frames show the
same image. A handheld camera movement also can appear smooth even when the
underlying action is running at the wrong speed. This tool keeps **presentation
intervals** and **visible steps in the nominated image region** separate. It
does not apply optical flow or remove frames to make motion look better.

## Audit actual footage without the game

Use a short immutable local MOV, MP4, MKV or WebM, at most 30 seconds, 1,500
progressive frames and 512 MiB. The first video stream is analyzed; time zero is
its first decoded presentation timestamp. Only the provided CPU FFmpeg/FFprobe
are used. Nothing is written to the source file.

Write an audit specification. Crop coordinates are integer source pixels
`[left, top, width, height]`, not percentages. Choose an active
region containing the subject, and ideally a separate static control region
without an FPS overlay, edit, or changing effects.

```json
{
  "format": "auteur.clip-cadence/1",
  "nominalFps": 60,
  "motionRoi": [200, 200, 800, 500],
  "controlRoi": [1100, 100, 128, 128],
  "windows": [{
    "id": "delivery",
    "fromMs": 500,
    "toMs": 2500,
    "minIntervals": 20,
    "minChangesPerSecond": 24,
    "maxHoldMs": 110,
    "edgeSlackMs": 35,
    "requireControl": true
  }],
  "thresholds": {
    "pixelDelta": 5,
    "minMeanDelta": 1,
    "minChangedPercent": 4,
    "maxControlMeanDelta": 1,
    "timingToleranceUs": 1200,
    "maxTimingMissPercent": 2,
    "maxPresentationGapMs": 100
  }
}
```

```sh
node tools/post/audit-clip-cadence.mjs --in short-capture.mkv --spec audit.json --out receipt.json
```

Use `{"num":60000,"den":1001}` for an exact 59.94-Hz
nominal cadence. Do not copy bounds from a different shot: a stationary
subject is not a suitable witness for a “must keep moving” window. Split
windows at cuts; each starts with its own image reference. The CLI writes a
receipt on observed success **or** a budget failure (exit 2), and never
overwrites an existing receipt. A decode/provenance mismatch exits 1 without
a receipt. The receipt includes file SHA-256, frame count, source clock and
dimensions, both crop bounds, observed gaps and explicit failures.

## What counts as evidence

- The CLI requires explicit decoded-frame timestamps. It compares all
  FFprobe frame PTS values against FFmpeg's filter trace **one-for-one**,
  using the exact rational timebases. It does not silently infer timing
  from container averages, duplicate counts, or decoder placeholders.
  Interlace, pulldown, rotation metadata or changing frame formats are
  refused; flatten to a known progressive file before analysis.
- FFmpeg uses raw gray, crops, area-downsamples to a 32×32 grid, and
  preserves one image per timestamp. It supplies **no cadence conversion**.
  Only the resulting regional luma codes are compared. Equal sampled grids
  are not proof that full-resolution decoded or encoded bytes were equal.
- A content step counts when enough analysis pixels change by the declared
  amount **and** the mean absolute luma change exceeds its threshold.
  Compare against the last accepted appearance, so weak changes can
  accumulate rather than being dropped frame by frame. UI animations,
  compression, camera shaking or lighting can still count. Slow movement
  with similar luma or color-only change may be missed.
- The active-window rate is counted changes per second of **observed** time.
  The longest hold is time since the last accepted image, including a
  stalled tail. The control is checked against its initial appearance and
  against its neighboring frames; a changing control cannot clear the
  declared bound. Missing control or uncovered edges stay failures when
  those checks are required. No output claims what happened between sampled
  presentations.
- Presentation average is observed gaps divided by first-to-last time,
  not a container FPS declaration. Nominal gap misses are exact cadence
  differences within the declared tolerance; large gaps get their own
  budget. For a live “normal speed” claim you still need an independent
  wall-clock gameplay task, verified settings, and a known comparison run.

MCP's `clipCadence.audit(...)` analyzes supplied tiny traces with
the same policy: use the CLI when proof must come from actual footage.
`within-bounds` means that particular metric gate passed, not that
the engine, frame generation, physics, or display latency was validated.

References: [FFprobe frame reporting](https://ffmpeg.org/ffprobe.html),
[FFmpeg timestamp passthrough](https://ffmpeg.org/ffmpeg.html), and
[FFmpeg crop, scale and showinfo filters](https://ffmpeg.org/ffmpeg-filters.html).
