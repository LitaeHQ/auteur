# Reuse a recorded movement on another set

A movement can belong to a group, not just a single prop. Say a trolley,
a potted plant and a sign move in formation, turn, pause and return. Save the
relative blocking and timing as a portable **motion score**, then model it on
another set before deciding how to direct it. Three offline operations are
separate: fit the supplied motion, place the draft, and scrub that placement.

```js
const frames = [0,.25,.5,.75,1].map((x,i) => ({
  startMs:100*i, endMs:100*i+8,
  poses:{
    cart:{pos:[x,0,1],rotDeg:[0,0,0]},
    sign:{pos:[x,1,1],rotDeg:[0,0,0]}
  }
}));
const fit = motionScore.fit({
  roles:[{id:"cart",radiusM:.25},{id:"sign",radiusM:.18}],
  frames, anchor:{origin:[0,0,1]}
});
if (fit.state !== "fitted") return fit;

const moved = motionScore.place(fit.draft, {
  anchor:{origin:[10,5,0],headingDeg:90},timeScale:2
});
return {moved,halfway:motionScore.at(moved,moved.durationMs/2)};
```

These invented measurements reduce to two synchronized keys. The cart now
moves forward on world Y, the sign stays one metre to its side, and the score
lasts twice as long. You can try another location or speed using the same
draft. Save **only** the `draft` object as JSON to reuse it in another run. A
loaded draft is supplied geometry, not an authenticated recording or evidence.

## Fit paired poses, not just their start and end

- Use 2–64 ordered, non-overlapping rows with `startMs`, `endMs` and named
  `poses:{role:{pos,rotDeg}}` from [continuity frames](continuity.md). Give
  1–4 exact role IDs with conservative sphere radii that enclose the model
  around its pivot. Use the same supplied identities and stage coordinates
  independently; the fitter doesn't discover or authenticate them.
- `anchor:{origin,headingDeg}` uses world XYZ metres and stage yaw. Local
  coordinates are right, forward and up; positive yaw turns left. Relative
  order-2 XYZ rotations are stored in degrees. Up to 10 optional zero-based
  row `pins` retain the nearest sampled authored beats, e.g. an exact
  hold or accent you don't want compressed. Pins are not detected semantic cues.
- Each read's midpoint sets its modeled time, relative to the first read.
  Reads that are wider than 80 ms, consecutive two-read envelopes wider
  than 500 ms, missing poses and a consecutive rotation of at least 179°
  leave the fit `inconclusive` by default. Choose tighter collection or
  authored keys; sparse observations can't tell which way a large turn went.
  Even dense observations cannot exclude unwitnessed motion.
- The fitter seeks the smallest shared key set, using straight pivot segments
  and shortest-arc orientation interpolation. It checks every supplied midpoint
  against default thresholds of 0.08 m and 5° individually, plus 0.08 m of
  relative separation-vector error and 6° of relative orientation error for
  every pair. Set the corresponding `limits.positionM`, `rotationDeg`,
  `formationM`, `formationDeg`, `maxGapMs` or `maxReadMs` explicitly
  to suit the motion. Near-identical rotations use normalized quaternion
  interpolation. No key is silently dropped to fit `maxKeys` (2–12).
- The precision used by the portable draft is part of fitting: stored XYZ,
  angles and relative millisecond times have three decimal places. They are
  **not** simplified to a lower fidelity just to fit a text reply. Read
  `keyRows`, `summary.maxErrors`, and `detail.reason`: a key-budget failure
  gives the minimum needed, while `no-representable-keys` does not relax a
  strict bound to get an export. Rebase, rotation and speed checks operate on
  the saved model, not the pre-quantized original reads.

## Relocate, review, and compose with another tool

Use `motionScore.place(draft, options)` to turn a score into new world
geometry. `timeScale:2` means twice the duration and half the average
per-segment speed, rounded to microsecond key times. Optional limits `maxSpeedMps` and `maxTurnDegPerS`
screen modeled segment rates; they do not establish peak human motion,
physical feasibility or acceleration at keys. Total modeled time is at most
60 s. Optional `keepOut` bounds are **3D spheres**: supply up to
12 `{id,space:"stage"|"world",pos,radiusM}` entries. Stage-bound entries
follow the new anchor; world-bound entries stay put. Geometry computes
the closest approach along each full linear leg between simultaneous
role pivots and between each role and each static sphere. A negative
`clearance.minGapM` means bounds overlap. `firstConflict.atMs` is the
time of the closest approach for that reported conflict (or a speed leg's
start), not the onset time. If there are no pairs or keep-outs, minimum gap
is null, not “clear.” The default minimum separation is 0.03 m. If your
performance requires deliberate contact, pivot spheres may be too broad and
this model will block it; don't shrink the bounds and call it proven.

A `modeled` placement clears only its declared numerical requirements.
Use `motionScore.at(placement,atMs)` on the original placement in the same
run, even if blocked, to find what caused the conflict. Unlike raw Euler
key interpolation, the returned orientations remain equivalent near a
wrap or pitch pole. A placement result is not portable; its draft is.

Feed selected poses from `motionScore.at(...).poses` into
[`coverage.edit`](coverage.md) with caller-supplied role boxes and cameras for
a composition rehearsal. Those poses are **predictions**, not new independent
readbacks. A camera fit from those poses cannot prove the original captured
cast stayed in frame. A native timeline, rig or task provider has different
interpolation and ownership: do not hand this draft directly to one or treat
its speed and clearances as runtime approval. Live collision, actual assets,
contact forces, rollback, silhouettes and visuals need independent evidence.

Run `node --test tools/tests/motion-score.test.mjs`: synthetic geometry and
the real disconnected MCP save/replay and coverage example. No host,
launcher, game, or playback was exercised.
