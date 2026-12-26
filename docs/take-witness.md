# Verify camera-visible motion on an original supplied clip

A changing image is not necessarily a moving prop. It may be a camera shift,
blocked sightline, lighting change, or an earlier frame repeated. **Take Witness**
checks one explicitly authored colour signature and independent fixed references
on a supplied original MOV/MP4. It does not record, open or control a game.
It can quantify the visible portion of a scored take without passing off camera
projection, a video contact sheet or a telemetry receipt as the conclusion.

## Freeze the review input

Use `takeWitness.plan` (see its help example) or save its original spec as
`witness.json` next to the explicit local clip. Obtain the expected SHA-256
from the trusted delivery, separately from the received bytes. Declare the
unrotated RGB raster. These are native **presentation-frame indices**, not
wall-clock times or frames resampled to a new FPS. Window start is inclusive;
end is exclusive. Up to 136 selected frames in a bounded source up to 75 s.

- **Target search:** declare a disjoint raster box and a distinctive RGB
  signature, hard per-channel tolerance, min/max connected pixels, and allowed
  rival amount. Exact RGB here is the decoded numeric raster, not calibrated
  light or physical colour. The signature must be distinctive in the footage;
  it is not inferred, and a similar-looking object cannot be identified.
- **Fixed references:** choose 1–4 textured, stationary boxes outside the search.
  Keep each away from highlights, traffic, overlays, moving props and the
  intended motion. Reject a uniform reference, excessive decoded channel
  change, or changed-pixel fraction. A stable chosen region is not proof that
  the camera, lighting or every other pixel stayed fixed.
- **Windows:** use at least four disjoint intervals, with absent bookends and
  present holds. Give every present hold the box the whole component must fit.
  A movement hold references one earlier passing present hold and gives
  `[minDx,maxDx,minDy,maxDy]`. Positive x is right and positive y is down. Every
  later sample must match the signed interval against **every** earlier sampled
  centroid, not their average. Ambiguous rival signature, an edge-clipped
  component, lagged/absent motion, or any failed reference withholds acceptance.

`takeWitness.plan` is MCP metadata only. It doesn't read the clip or return
success for any evidence. With Node, FFprobe and FFmpeg already installed:

```sh
node tools/post/witness-take.mjs --spec witness.json
node tools/post/witness-take.mjs --spec witness.json --out NEW-proof.json
node tools/post/witness-take.mjs --spec witness.json --verify NEW-proof.json
```

The local command verifies source bytes, reads strictly increasing native
presentation timestamps with a fixed unrotated raster, and decodes each
selected frame without converting to constant frame rate. Each row has an
actual decoded RGB digest and exact PTS ticks with the movie time base. A
bounded clip can contain irregular presentation spacing. The command doesn't
infer whether gaps are acceptable, how a helper clock was synchronized, or
what occurred between selected frames. The report binds the immutable input
and per-frame gates. `--verify` reproduces the evidence byte-for-byte; an
existing output is never overwritten. An invalid clip returns an error; failed
witnesses return exit 2 with diagnostics and no accepted file.

For a Story Mode run, keep this report next to the separate original capture
and same-session telemetry, if available. A `stage.motionTake` report's
relative beat clock is not the movie PTS origin; do not claim those exact
frames match the telemetry rows. A target signature's absence in recovery is
not evidence of world cleanup, and a passed review does not certify target
identity, actual 3D motion, focus, Story Mode state, creative quality or
release approval. Record those independent gates separately or leave unknown.

`node --test tools/tests/take-witness.test.mjs` exercises real encoded variable
presentation intervals, signed movement/return, fixed controls, a hidden
regression, competing signatures and exact no-overwrite/replay behavior.
