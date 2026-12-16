# Recover a looping prop routine without hiding the seam

A matching start and end pose isn't enough to loop a scene. A prop can
pass through that same mark heading the opposite way, or drift after the
first repetition. Use `poseCycle.fit` to test supplied candidate periods
against a fit segment and **later observations the model did not use**.
It produces a bounded periodic draft, not a game controller or a promise
that the source animation itself was seamless.

```js
const frames = Array.from({length:62},(_,i)=>{
  const t=i*100, a=t*Math.PI/1000;
  return {startMs:t, endMs:t+4, poses:{
    lantern:{pos:[Math.cos(a),Math.sin(a),1],rotDeg:[0,0,t*.18]}
  }};
});
const fit = poseCycle.fit({
  frames, roles:["lantern"], holdoutStart:41, periodsMs:[1900,2000,2100]
});
if (fit.state !== "fitted") return fit;
const copy = poseCycle.place(fit.score,{
  anchor:{origin:[10,9,0],headingDeg:90},timeScale:2,repeats:3
});
return {copy,before:poseCycle.at(copy,3999),after:poseCycle.at(copy,4001)};
```

This invented trace supports a 2 s period with one full positive yaw
turn. When relocated and slowed to a 4 s period, the position and the
derivative agree at each modeled wrap. The third repetition on the new
stage is a prediction from that exact score, not another observed take.

## Collect enough independent phase observations

- Use 18–120 ordered, non-overlapping pose brackets such as
  [continuity frames](continuity.md). Give 1–4 named roles and one source
  `anchor:{origin,headingDeg}` (default world origin). Positions are
  modeled in that stage frame. Roles must stay upright (default pitch
  and roll within 1°); yaw can wind continuously. Adjacent reads with
  ambiguous yaw change, a missing role, or excessively wide brackets
  or gaps return no score. The tool does not verify identities or
  exclude an unobserved rotation between sampled poses.
- `holdoutStart` is the index of the first **withheld** row. Supply at
  least twelve earlier fit rows and six withheld ones. A candidate
  must fit at least two periods into the earlier time span and one
  full period within the later time span. Both the later part of the
  fit span and the withheld rows must cover the cycle's phase, not
  just repeat a narrow clump. Keep row order, not output FPS timestamps.
- `periodsMs` is a finite list of 1–16 distinct 250–10,000 ms candidate
  periods. The model tests those choices only. It samples 6–18 uniform
  phase knots (default 12) from bracketed reads of the **first** cycle
  and checks that raw fitted cycle's seam. Repeated negligible motion
  cannot establish a period. A tested shorter compatible period is
  preferred to its tested harmonics; distinct nonharmonic compatible
  periods stay ambiguous. Close candidates within `periodMergeMs`
  (default 8 ms) are grouped, with a tighter fitting one preferred.
- Timing uses the supplied read **centres**. Position/yaw and pairwise
  consecutive-read **secants** (average displacement vector and yaw
  change divided by the time between centres) are checked separately
  in fit and holdout. They are not instantaneous velocities, and the
  check doesn't compare across the fit/holdout boundary. Defaults
  are 0.08 m, 6°, 0.7 m/s vector difference and 40°/s yaw rate
  difference. Change `limits.positionM`, `yawDeg`, `speedDeltaMps`
  and `yawRateDeltaDegPerS` only with a reason; tightening them can
  expose jitter or approximation error as well as a bad period.

A compatible period applies only to supplied pose and secant samples.
`blocked` gives concrete closure or fit contradictions for the tested
periods. `inconclusive` covers missing support, clustered phases, too
little motion or ambiguous period choices. Use `alternatives` to see
which candidate or sample disagreed. Multiple repeats of the same
source trace are held-out temporal data, not separate source
authentication or proof that the next take will behave the same.

## Transfer the model and inspect the wrap

Save only the portable `fit.score` JSON. It stores uniformly spaced
phase knots with XYZ and unwrapped yaw for each role, plus an integer
winding (up to two complete turns in either direction). The fitter
checks the actual stored millimetre/millidegree values, not hidden
higher-precision data. A copied or manually authored score is still
provided geometry, not game evidence.

`poseCycle.place` moves the score into another stage yaw and origin;
`timeScale:2` doubles the period, and `repeats` sets how many model
cycles to scrub. Periodic cubic interpolation closes the modeled
position and yaw (modulo full turns) and matches their first
derivatives. It does **not** make acceleration continuous, infer
human motion, remove a nearby obstacle, or bound world collision.
The optional `maxSpeedMps` and `maxYawRateDegPerS` compare against
conservative derivative-control-hull bounds over the complete
cubic. A blocked rate bound may be conservative; slow down or edit
the authored path rather than claiming that a few samples clear it.

Use `poseCycle.at` on the original placement in the same run to inspect
world poses and actual model derivatives on either side of a wrap.
Feed selected `poses` into [coverage](coverage.md) with explicit boxes
and camera views to plan a shot around the repeated movement, or use a
separately authored [beat grid](rhythm.md) to choose when to film the
loop. Neither the sampled camera check nor a periodic model promises
visibility, collision clearance, actual playback or a visually
seamless shot. `motionScore.fit` models a finite trace using its own
linear/shortest-arc interpolation, not this periodic cubic.

Run `node --test tools/tests/pose-cycle.test.mjs` for repeated and
contradictory samples, harmonic/phase/derivative checks and the real
offline placement-to-coverage workflow. No actual motion, footage,
host or Windows tests were run.
