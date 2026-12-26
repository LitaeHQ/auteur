# Witnessed Stage Matchmove

Turn a moving-camera sequence with actual colored stage markers into an
editable **fixed-lens camera track**, not a nice-looking guess. The camera
is solved independently on every supplied native frame from surveyed 3D
points. A separate set of visible controls can disprove the track without
ever influencing which solution is chosen.

This is for a small offline stage/reference sample with known marks, not
arbitrary footage, lens distortion estimation, tracking an unmarked
street, or game-camera access. If you have only numerical correspondences,
use [camera calibration](camera-calibration.md) directly for one image.

## Prepare a camera sample

- Use an already undistorted native pinhole output, 200–480 pixels per side
  and at most 120,000 pixels per raster. Fixed vertical FOV, centered
  principal point, unit pixel aspect, no undisclosed crop, zoom, rolling
  shutter or exposure change. If preparing a smaller same-aspect whole-frame
  analysis copy, keep that copy's declared raster and intrinsics consistent
  and preserve distinct marker blobs. Supply 2–32 consecutive native frames
  with an exact rational rate; do not pad, repeat, reorder or interpolate.
- Record surveyed static XYZ stage positions in meters: +X right, +Y
  forward from the default camera, +Z up. Position and orientation are
  modeled in that one authored world. A narrow, approximate camera prior
  and fixed vertical FOV keep this a local metric solve.
- Declare 6–14 **fit** marks, 2–6 **guards**, and 2–6 strictly withheld
  **witnesses**, each with a distinct RGB signature whose tolerance does not
  overlap another. Keep the fit marks well distributed and genuinely 3D,
  not all on a single flat chart. Declare guards and witnesses on separate
  points/depths. The camera solver uses guards only to reject residual or
  ambiguous candidate poses. Witnesses are not supplied to the solver at
  all and must each be visibly consistent after the final Float32 glTF
  translation and quaternion are chosen. Never relabel a protesting witness
  as a fit point to make a run pass.
- Source markers need a single compact group of saturated pixels per ID.
  Duplicate, missing, fragmented, clipped and borderline colors are not
  replaced with text guesses. Restore the original image, correct the
  declared calibration, move a real marker into view at acquisition, or
  explicitly define a new separate take.
- Optional authored `pins` become named static placement nodes alongside
  the camera. They are intended anchor points, not discovered objects.

## Run locally with source PNG files

A brief uses `format:"auteur.stage-matchmove-brief/1"`. The shape below
shows individual rows only; a full run must contain the groups and native
frames above. Opaque RGB/RGBA 8-bit PNG with fixed SDR encoding only.

```json
{
  "format":"auteur.stage-matchmove-brief/1",
  "imageSize":[288,232],
  "rate":[24000,1001],
  "prior":{"pos":[-0.25,-0.4,0.25],"rotDeg":[1,0,-1.8],"fov":65},
  "bounds":{"positionM":1.75,"angleDeg":10},
  "frames":[
    {"sourceFrame":235,"pngFile":"native/frame-235.png"},
    {"sourceFrame":236,"pngFile":"native/frame-236.png"}
  ],
  "markers":[
    {"id":"m0","role":"fit","world":[-2.7,6.1,-1.3],"rgb":[246,24,31]},
    {"id":"m8","role":"guard","world":[-0.79,4.96,-0.73],"rgb":[36,241,141]},
    {"id":"m10","role":"witness","world":[-0.25,6.25,2.46],"rgb":[241,32,110]}
  ],
  "pins":[{"id":"letter","world":[0.18,7.2,0.25]}]
}
```

```sh
node tools/export/export-stage-matchmove.mjs --spec inputs.json --out NEW_review --frame 237
```

The optional frame argument selects the diagnostic pair; omit it to inspect
the first failure or first source frame. File paths are explicit local PNGs
beneath the specification directory. The CLI has no network or game path.
It will not overwrite an existing output folder. Exit `0` means every
native sample and rate check passed and an editable camera was written;
`1` means a checked refusal without a GLB; `2` means invalid input/output.

The GLB contains real camera translation and quaternion animation channels
and static named Empty/pin nodes. It is not a baked rendered video. The
fixed perspective camera uses exact declared vertical FOV and image aspect.
The coordinate basis maps stage `[X,Y,Z]` to glTF `[X,Z,-Y]`, and the
camera faces local −Z as normal in glTF. Import the `CheckedStageCamera`
camera; retain the image aspect and original native clock. The GLB clocks
use seconds relative to the first submitted sample, computed directly from
the exact rate and encoded as float32. Some editor importers round or use
the integer portion of frame rate. Verify the timeline in the recipient
app against `camera-track.json` before using it, especially 24000/1001.
No pose beyond the final submitted key is invented.

`source-review.png` is the actual RGB from the supplied source, repacked
without pixel changes. `marker-review.png` overprints projected cross arms:
cyan fits, magenta where a simulation prediction failed its pixel check,
gold for unproven placement pins. These are annotations, not original
picture content. For a refusal, retain both diagnostic PNGs and locate the
observed/predicted rows and actual untouched source hash in `report.json`;
there is deliberately no editable track.

## Use through disconnected MCP

Replace each `pngFile` with `png` for the supplied canonical PNG base64 or
`rgb8` for a packed RGB base64 raster. Relative file paths
are **not read** inside MCP. Keep configuration and raw native data immutable
between review and export. Use the earlier track digest as `expectedKey`
to recheck the full frozen brief and frame bytes in a fresh run.

```js
const p = stageMatchmove.plan(spec);
if (!p.clock) return p;
const nativeFrame = p.failedFrames[0] ?? p.clock.firstFrame;
const review = stageMatchmove.frame(p,nativeFrame);
const track = stageMatchmove.handoff(p);
return { decided:p.state, frame:review.sourceFrame, reason:review.reason,
         track:track.state, images:review.images };
```

Default maximum fit / guard / witness error is 1.0 / 1.6 / 1.8 pixels,
each against the decoded compact-marker center. Default check motion caps are
5 m/s and 80 degrees/s between observed native samples. Strengthen these
settings for the actual move instead of loosening them to hide failed
native evidence. Movement caps are not path safety, acceleration, or an
in-between exposure bound. Separate known cuts into new takes with their
own explicit contiguous windows. A glTF animation interpolates between
sampled camera keys for authoring; those intermediate views are not
observations and may not be validated from this result.

Run the included full fixture (actual independently generated source PNGs,
held-out physical marker offset, exact binary decoder and refusal):

```sh
node --test tools/tests/stage-matchmove.test.mjs
```

No scene/object identity, calibrated real-world lineage, original media
timestamp custody, inferred camera movement in Story Mode, editor release
approval or real-world clearance is claimed.
