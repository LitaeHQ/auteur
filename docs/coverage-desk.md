# Witnessed Coverage Desk

Cut a short scene from several **actual supplied, already synchronized**
angles. Choose native hard cuts around authored cue windows rather than
blindly choosing the cheapest camera or treating a metadata row as evidence.
The tool measures compact colored roles in every eligible original picture,
checks actual screen direction on both sides of each allowed cut, freezes a
complete native schedule, then verifies separately supplied picture cues.

This is not source synchronization, semantic actor detection, gaze/lip-sync,
an actual 3D action axis, camera control, a retime, or game capture.

## Author a source and cue contract

1. Supply 2–6 angle sequences from one authored common native clock.
   The first row in each angle has `sourceFrame` on its original source
   clock; `atFrame` is the output address of that row. The subsequent
   addresses advance exactly one frame on both clocks. Rates must match
   rationally, dimensions must match, and all supplied images must be
   actual consecutive native RGB stills. Keep uncut native handles at
   either side of every candidate join. The tool does not discover sync.
2. Declare separated compact RGB signatures per role (a card/marker in
   known camera views, not an object ontology). Specify every native beat
   with allowed angles, required observed roles in named raster regions,
   optional screen-space framing goal/weight and explicit per-angle
   preferences. A held beat disallows any cut strictly inside it. The
   output cannot drop an uncovered native address.
3. List exact authorized cut frames, minimum shot size and cut budget.
   At each cross-angle join it measures incoming and outgoing movement
   from the two actual source poses on each side of the join, checking
   minimum step, direction, speed ratio and allowed screen-center shift.
   This validates declared image signals, not every pixel of a pose or
   inferred scene/world axes.
4. Supply separate, actually observed, source-matched witness pictures
   for all plausible chosen shots, with protected color/region differing
   from fitting signatures. The witness pictures must be at the exact
   declared native address and must not decode identically to the source
   picture. The planner **does not choose on these**. It first freezes the
   best complete schedule (author cost plus actual framing and cut costs),
   then requires at least one well-matched independent observation for
   each selected shot. Both the actual selected source and independent
   witness must contain agreeing signal counts and center locations.
   Failure blocks the whole selected edit; there is no witness-driven
   recut or use of the witness itself as replacement footage.

## Local file setup

Use `format:"auteur.witnessed-coverage-brief/1"`. Schematic rows below show
the shape (add complete actual angle sequences and covered beat/witness
windows rather than supplying a single still per view).

```json
{
  "format":"auteur.witnessed-coverage-brief/1","name":"Exchange",
  "size":[128,88],"rate":[24000,1001],
  "output":{"startFrame":900,"exclusiveEnd":912},
  "angles":[{
    "id":"reaction","rate":[24000,1001],"atFrame":898,
    "signals":[{"role":"lead","rgb":[244,80,40]}],
    "frames":[{"sourceFrame":210,"pngFile":"reaction/210.png"}]
  }],
  "beats":[{
    "id":"hold_exchange","from":904,"exclusiveEnd":908,"hold":true,
    "allow":["reaction"],"costs":{"reaction":14},
    "requirements":[{"role":"lead","region":[10,20,110,39],"minPixels":30}]
  }],
  "cutFrames":[904,908],
  "rules":{"directionRoles":["lead"],"minShot":3,"maxCuts":4,
    "cutCost":17,"maxDirectionDeg":35,"maxCenterJumpPx":55},
  "witnesses":[{
    "id":"independent_905","outputFrame":905,
    "angles":{"reaction":{"sourceFrame":217,"pngFile":"checks/reaction-217.png",
      "rect":[20,60,101,83],"rgb":[245,207,43],"minPixels":35,
      "tolerance8":0,"maxCenterDriftPx":0.7,"maxCountDelta":0}}
  }]
}
```

With a full brief, run:

```sh
node tools/export/export-coverage-desk.mjs --spec inputs.json --out NEW_review --frame 905
```

The optional frame selects an exact-address photo inspection; omit it
for the first independent check or the first refused selected frame.
The CLI reads only explicit bounded regular PNGs under the spec
directory. It uses FFmpeg and ffprobe, refuses an existing output
folder, and requires independent decode of the actual native source
angles and emitted lossless RGB24 review.

- `native-coverage.mov` is the complete lossless picture-only edit.
  Its native PTS start at media-local zero; no audio, resampling, skip,
  crop, blend or generated picture.
- `coverage-timeline.otio` links the exact original checked native
  angle files and preserves their independent source handles. The
  original output timeline origin and authored beat markers stay
  editable. It does not bind or fabricate unselected footage.
- `native-coverage-addresses.json` binds source frame/capture digests,
  angle ownership and native output rows. The sidecar keeps the exact
  rational clock even when an editor displays decimal rates.
- If the frozen edit fails verification, only diagnostic photos and a
  report are kept. Exit 0 means verified native delivery, 1 means
  checked refusal with no media handoff, 2 means invalid input/output
  setup or unavailable local encoding tools.

Use bounded inputs: 16–480 pixels per side, at most 45,000
pixels each, 2–48 originals per angle, a maximum 48 native output
frames and 5 MiB aggregate encoded input. Caller-provided RGB should
already have the same SDR transfer. Rectangles are half-open screen
coordinates; the tool measures the actual marks in the whole source
without inferring real depth, object identity, exposure, or lip sync.

## Disconnected MCP

Use canonical `png` (or `rgb8`) base64 instead of local PNG paths.
Pin a known earlier `editKey` in `expectedKey` to reproduce the
same source bytes, clocks, decisions, markers and independent witnesses.

```js
const p = coverageDesk.plan(spec);
if (!p.clock) return p;
const f = coverageDesk.frame(p,p.checks.failedAt ?? spec.witnesses[0].outputFrame);
const h = coverageDesk.handoff(p);
return { schedule:p.schedule, state:p.state, frame:f.outputFrame,
  witnesses:f.witnesses, artefacts:f.images, handoff:h.state };
```

Run the complete encoded-source fixture and independent cut/motion
checks with `node --test tools/tests/coverage-desk.test.mjs`.
No source authentication, scene understanding, live game, camera
or release approval is implied.
