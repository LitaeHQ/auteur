# Take authored performance keys into capture-free editorial review

An approved contact pose at the two ends of a shot does not establish
the pose in the middle. `performanceBridge` takes supplied local rig
keys (including a complete `posePins.keys` export), fixes a rational
editorial clock, reconstructs the pose at **each** requested integer
frame, and checks declared position/direction guards there. It
produces evidence a later editor can inspect without running the game.

```js
const fit = posePins.rehearse(authoredMultiPinRehearsal);
if (fit.state !== 'planned') return fit;
const take = posePins.keys(fit, {limit:5}); // join pages when totalFrames is larger
const p = performanceBridge.plan({
  name:'Gallery reveal', take,
  clock:{fps:'24/1',firstFrame:0,frames:25},
  resample:'linear-slerp', // opt in to linear root + shortest local quaternion paths
  guards:[{id:'heldHandle',joint:'rightHand',fromFrame:6,endFrame:17,
           target:[.5,0,1.15],positionM:.02}],
  proxy:{roles:{hand:{joint:'rightHand',min:[-.07,-.04,-.04],max:[.07,.04,.04]}},
         view:{pos:[1,-4,2],target:[0,0,1],fov:48},width:160,height:90}
});
if (p.state !== 'planned') return {p,witness:performanceBridge.frame(p,12)};
return {p,review:performanceBridge.sheet(p,{frames:[0,6,12,16,24]})};
```

Use the exact measured *model* witness to make the failure actionable:
adjust the authored constraints or poses, redo the rehearsal, then
run the bridge again. `performanceBridge.sheet(...,{frames,reviewFailed:true})`
explicitly preserves a negative proxy strip. A failing package cannot
produce a normal delivery or camera editorial binding.

## Exact source and camera clocks

- `take` is `{rig,frames}` or a complete PosePins authored payload.
  Join all exported pages into `frames` before passing them. Rig
  convention is world XYZ metres, X right/Y forward/Z up, and
  `parent × bindLocal × localDelta` with unit XYZW quaternions.
- `clock.fps` is an exact rational string (`24/1`, `25/1`, `30/1`,
  `50/1`, `60/1`, `24000/1001`, `30000/1001`, `60000/1001`).
  Give 2–120 frames and optionally `firstFrame` and `sourceStartS`.
  The editorial interval is half-open `[firstFrame,firstFrame+frames)`.
  The first output frame corresponds to `sourceStartS` (default the
  first pose key); presentation and editorial times retain integer
  numerator and denominator. Exact-key mode is the default and
  refuses missing pose keys. Explicit `linear-slerp` lets the caller
  synthesize model poses at the chosen frame times without pretending
  they were observed. A half-turn needs an authored intermediate key.
- `performanceBridge.bind(p,handoff,{performanceStartFrame})`
  checks an actual `auteur.camera-editorial/1` handoff's FPS,
  clock, half-open source coverage, native identity time pins and
  stable shot role IDs. For a nonzero `firstFrame`, pass that offset
  explicitly; the first camera source frame is still zero.
- When the original CameraEditorial plan is available in the same
  invocation, `performanceBridge.editorialSheet(p,cameraPlan,{
  format:'standard',frames:[5,6,12]})` resolves the selected camera at
  each exact source frame, including the frame *after* a hard cut.
  Its raster must equal the performance proxy raster. CameraEditorial's
  fixed-box projection proof is not inherited: the new strip is
  separate articulated proxy evidence, with separate byte SHA-256.

## Guard witnesses and artifacts

- Each optional `guard` has `id`, `joint`, optional joint-local
  `offset`, `[fromFrame,endFrame)` (defaults to all), and either
  a fixed world `target:[x,y,z]`, a `track:[[editorialFrame,XYZ],...]`
  covering that guard span, or a world `toward` plus optional
  `localDirection`. `positionM` and `angleDeg` declare thresholds.
  Guards check all active output frames; they certify nothing in the
  intervals between samples.
- The proxy `roles` map is stable across the shot and can use a
  joint-local oriented box (`joint`, `min`, `max`, optional `offset`
  and `colour`) or a static world box (omit `joint`, `offset` is
  world position). Supply 1–12 roles, a default `view` and optional
  `focus`, `background`, `width` and `height`. Existing Playblast
  creates the image. Frame/pose hashes and pixel count scope let a
  reviewer tie a strip tile to its authored model, not to game footage.
- Optional `bvh:{basis,ends,toleranceM?}` supplies the existing
  marker encoder with explicit orientation guides. Every nonleaf
  with nonzero child offsets needs `basis:{joint:{aim:child,localUp}}`;
  every leaf needs an `ends` entry containing a nonzero local End Site
  vector. The bridge transforms those guides through each joint's
  bind and world poses, reuses `markerBvh` to encode actual nominal
  BVH bytes, then checks every reconstructed marker. The rational
  clock manifest remains authoritative. Leaf rotation is not claimed
  by BVH; the proxy can still display that joint's authored orientation.
  Do not silently drop terminal orientation or zero-length joints to
  fit the file. Keep the optional BVH absent when unsuitable.

The portable `auteur.performance-review/1` package has a canonical
SHA-256 over sorted JSON keys (excluding the `sha256` field itself),
stable roles, cue-frame count, model axes, source/geometry/guard hashes,
evidence scope, and frame-guard results. To write the local sequence
through the existing renderers, run:

```sh
node tools/export/export-performance-bridge.mjs --spec take.json --out NEW-directory
```

Optionally add `--camera-handoff camera.json` and, for a nonzero start,
`--performance-start-frame N`. This binds source mapping only; the
CLI frame imagery uses the `proxy.view` in the input, whereas
`editorialSheet` renders directly from an original resolved camera plan.
The writer creates a new directory, numbered PNGs, a review strip,
optional BVH, and `manifest.json` last. Hashes tie each actual image
and its per-frame pose to the package. `--review-failed` writes only
a failed inspection strip and diagnostics (nonzero exit, no production
sequence/BVH). No preexisting file is overwritten.

This pipeline never contacts the game, samples skin or meshes, or
proves visual readability, live physical contact or between-frame
clearance. Its exact-frame pixels are synthetic authored box proxies.
