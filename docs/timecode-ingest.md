# Read MOV timecode into a multi-angle editorial stack

This is for a shoot whose camera files already carry useful timecode. It aligns
the **frame addresses** from those MOVs into parallel editable angle tracks and
preserves uncovered ranges as gaps. It does not choose a camera angle, retime
footage, match waveforms or prove that camera clocks were actually jam-synced.
Use [Wave Sync](wave-sync.md) when validating shared sound is the right problem.

## Local ingest

Keep a short immutable MOV for each angle in the spec directory or one of its
subdirectories. Each file must have exactly one progressive video track and a
single continuous MOV `tmcd` sample. The tool requires the timecode
value copied to the video stream by FFprobe, the actual tmcd track, and any
container timecode tag to agree. A tag alone does not count.

```json
{
  "format": "auteur.timecode-ingest/1",
  "title": "Night arrival",
  "clock": {"rate": "30000/1001", "dropFrame": true},
  "origin": {"code": "23:59:59;27", "day": 0},
  "frames": 12,
  "minSharedFrames": 5,
  "clips": [
    {"id": "wide", "file": "wide.mov", "day": 0, "expectedCode": "23:59:59;25"},
    {"id": "close", "file": "close.mov", "day": 1, "expectedCode": "00:00:00;00"}
  ]
}
```

```sh
node tools/post/ingest-timecode.mjs --spec angles.json --out matched.otio
```

The output is written beside the specification to preserve local media
references. It contains native frame positions and ranges, an explicit timeline
timecode origin, and parallel *video* tracks. Downstream audio edits, angle
selection and editor-specific interpretation are separate. A failed minimum
overlap writes no file; an existing file is never overwritten. The JSON
receipt distinguishes actual checked metadata and source-file digests from
what the editorial layout merely declares.

Choose `day` explicitly for every angle. A source may span midnight,
and 23:59:59;29 on day 0 and 00:00:00;00 on day 1 are consecutive at 29.97 DF.
If you accidentally assign the second camera to day 0, it no longer overlaps
the midnight edit. The day field is a numbering epoch you supply, not a calendar
date inferred from the files. `expectedCode` is optional and can
guard against loading the wrong file.

## Address calculations in MCP

```js
const clock = {rate: "30000/1001", dropFrame: true};
return timecodeIngest.label(clock, [1799, 1800, 17982, 2589408]);
```

At 29.97 DF this returns 00:00:59;29, 00:01:00;02, 00:10:00;00 and
day 1 / 00:00:00;00. The two labels are skipped at most minute boundaries,
**not two pictures**. `timecodeIngest.frame` rejects
00:01:00;00 at this rate; it does not silently convert it. Supported clocks
are `24000/1001`, `24/1`, `25/1`,
`30000/1001` and `30/1`; only `30000/1001`
accepts `dropFrame: true` here. Higher-rate frame-pair conventions
and mixed-rate resampling are deliberately not inferred.

`timecodeIngest.plan` can also work with manually supplied
`start: {code,day}` and `frames` for each angle. It checks
numbering and overlap but does not check the MOVs. The original plan can be
queried with `timecodeIngest.framesAt(plan,[editFrame,...])` to obtain
native source indices or explicit gaps.

## Checked evidence and limits

The CLI hashes each immutable input, checks the exact video and tmcd start and
duration coverage, confirms one timecode packet and matching rate, and checks
**every** decoded presentation timestamp against the exact rational picture
clock. Files with irregular timings, stitched timecode, missing metadata,
interlacing/pulldown or unsupported rotated metadata are refused rather than
relabelled. Each clip is bounded to 1,800 frames and 256 MiB.

Even matching timecode and continuous PTS cannot prove simultaneous capture
or normal game speed: cameras can both be labelled incorrectly, or footage
can already have been retimed. Tests independently create actual timecoded MOVs
crossing midnight, reject absent metadata and irregular timing, and read the
resulting angle stack in OpenTimelineIO. No camera, audio, game or external
clock was used. See [SMPTE ST 12-1](https://pub.smpte.org/latest/st12-1/st0012-1-2014.pdf)
and [FFprobe's timecode metadata documentation](https://ffmpeg.org/ffprobe.html).
