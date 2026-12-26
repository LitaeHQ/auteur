# Verify encoded sound and picture timing with a coded slate

This tool makes a short synthetic slate and then measures the signals in
a **decoded local file**. Pass it through the same export or mux workflow
you are testing. A successful result shows that this pathway preserved
the encoded timing of its deliberate test signals. It does not show
that a recorded actor spoke at the same time as the picture, nor
measure display, microphone, capture pipeline, or live game latency.

## Make a clean slate and test the export

Save this as `slate.json`:

```json
{"frameRate":"24000/1001","offsetMs":0,"driftPpm":0}
```

```sh
node tools/post/av-slate.mjs --make --spec slate.json --out clean.mov
node tools/post/av-slate.mjs --audit clean.mov
node tools/post/av-slate.mjs --audit roundtrip.mov --tolerance-ms 2
```

The first command creates emitted picture frames containing four
different complementary grayscale codes and a stereo PCM soundtrack
with four different tone codes. Codes are deliberately irregularly
spaced. The authoring JSON can inject an offset from -150 to +150 ms
or a small interval-scaled drift for a negative control. Positive means
**sound late**. `avSlate.plan(spec)` previews the intended stimulus
only; it does not deliver evidence of the resulting timing.

The audit reads the actual decoded picture data, the first presentation
timestamp of each confirmed visual code, and the actual schedule of the
audio energy and tone identity. It pairs **only matching codes**. It
does not pair an unlabeled first beep with the first picture simply
because they occurred in that order. `avSlate.audit` compares supplied
encoded witnesses in the disconnected MCP; the CLI extracts those
witnesses from the media.

## Read the evidence correctly

- Picture times are the encoded presentation times of the first frame
  with a confirmed code after a blank frame. The audio onset interval
  spans the preceding and first qualifying 1 ms amplitude bins. This
  is a conservative interval around the **encoded threshold event**,
  not a claim about a physically audible moment.
- Each offset is an interval in milliseconds: audio onset minus picture
  time. Entirely within the selected tolerance means `within`;
  entirely outside is `outside`. A partial intersection, repeated
  code, ambiguity, lost soundtrack, or missing code is not a pass.
  The tool never infers quiet audio means perfect synchronization.
- The end-to-end offset change is reported as an interval in
  parts per million (`drift`). It is not a fitted linear drift model
  and cannot distinguish nonlinear timing or a discontinuity between
  codes. Read all four offset intervals as well.
- Use ordinary local FFmpeg and FFprobe builds with MOV/MP4 support.
  Preserve the 2:1 slate raster, the visible codes and tone identities;
  cropping, letterboxing, overlays, retimed rates, and lossy alteration
  may make the test inconclusive. The short-media reader supports one
  picture track and a mono or stereo track at 24, 32, 44.1 or 48 kHz.
  It checks decoded sample count and timestamp continuity rather than
  treating repaired gaps as evidence. Media links and external tracks
  are disabled. The generator does not overwrite existing files.
- Audit exit 0 means `within`, exit 2 means `outside` or
  `inconclusive`, and exit 1 is an invalid input or media/tool error.
  Audit never changes the tested file or auto-shifts audio.

`node --test tools/tests/av-slate.test.mjs` checks the real artifact
and an independent FFmpeg remux with a deliberate 85 ms delay, an
authored drift case, missing soundtrack codes, and disconnected
public MCP. No live recording or game session is used.
