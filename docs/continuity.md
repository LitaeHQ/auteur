# Continuity: what did the cast actually do?

Sample named entities together, separately from the commands driving them. Ask
new questions of the same take without rerunning the action. This measures
**entity origins and orientations**, not bones, contact, visibility or intent.

## Check motion and a moving formation

Assume `lead` and `prop` are already moving together. In **run**, keep the original
receipt, not a JSON copy. No task, spawn, camera change or cleanup is performed
by continuity.

```js
const t = await continuity.watch({lead, prop}, {samples:24, everyMs:150});
const report = continuity.analyse(t, {
  always: [
    {role:'prop', metric:'driftM', relativeTo:'lead', max:0.1},
    {role:'prop', metric:'twistDeg', relativeTo:'lead', max:3}
  ],
  sequence: [
    {role:'lead', metric:'travelM', min:2},
    {all:[
      {role:'lead', metric:'turnDeg', min:45},
      {role:'lead', metric:'travelM', min:2}
    ], holdMs:300}
  ]
});
const problem = report.always.find(r => r.state === 'contradicted');
return {report, aroundProblem:problem &&
  continuity.frames(t, {start:Math.max(0,problem.at-1), limit:3})};
```

A prop can orbit its partner at a constant distance. `driftM` catches the
wrong side; `twistDeg` catches spinning in place. A stationary formation might
pass both, so separately require the lead to move. A bad **initial** fit is
not drift: check the intended geometry with `place.recheck` as well.

- `travelM`: straight-line 3D displacement from the first observed position,
  not cumulative path length. `turnDeg`: shortest 3D orientation change
  (0–180°) from the first sample, not the number of revolutions.
- `distanceM`: 3D distance to `relativeTo`, another role or fixed world XYZ.
- `driftM` and `twistDeg`: change since the first sample in local position
  and orientation in the other role's moving, rotating frame. No scale estimate.
- Use inclusive, nonnegative `min` and/or `max`. Allow a tolerance. `range` is
  the observed minimum and maximum across the **whole** take, not just a beat.

`always` checks each sample; one counterexample yields `contradicted`, even in
an incomplete take. `sequence` finds the earliest ordered, non-overlapping
witnesses (zero-based `from` and `to`, inclusive). Separate beats need separate
samples; use `all` for simultaneous constraints. A hold counts only consecutive
matching samples without an excessive gap. A missed beat lists its longest
qualifying run, if any; subsequent beats are blocked. Up to 12 checks across
both arrays; up to four rules per `all`.

`observed` means the sampled constraints held. `not_observed` means no such
sequence in the complete sample, **not** that the action never happened.
`inconclusive` covers missing reads, excessive gaps or ambiguous dwell. Always
check `source`: only `game` reports a game take. No result has a semantic verdict.

## Timing and pictures

Each read uses one batch, checking existence, model and pose for 1–6 distinct
entities. Use fixed handles or `me`; a changed player, model or session stops
the take. A reused handle with the same model cannot be ruled out. Failed
reads drop the entire sample and preserve the prefix. Request 2–120 samples,
sleeping 50–2000 ms between reads. Budget the **run** timeout for read latency.

`startMs`..`endMs` bracket the request on the MCP host's monotonic clock,
**not** simulation time. A paused game may return unchanged observations.
Two requests [10,30] and [110,150] establish a span of 80–140 ms. Dwell uses
the lower bound; a requested 100 ms hold here is inconclusive. The upper bound
tests gaps (default `3 * everyMs`; set `maxGapMs` up to 10000 when recording,
only tighten it on reanalysis). `gaps` lists indices after those gaps.

```js
const [t, stills] = await Promise.all([
  continuity.watch({lead:me}),
  capture.observe({frames:2, everyMs:300})
]);
return {t, stills, alignment:stills.frames.filter(f => f.fresh).map(f =>
  continuity.at(t, f.clockMs))};
```

`at` takes a same-host timestamp, including a timeline's `clock.playingMs`.
`overlap` means inside a request; `bracketed` means between two reads.
`gap` or `outside` is not usable alignment. Never infer a precise rendered pose:
inspect the pictures and the capture's own freshness and timing warnings.

## Offline replay

`continuity.frames(t, {start:0, limit:120})` copies all rows (default limit 8).
Keep reports compact when returning data. Replayed or hand-written rows count
only as `source:"provided"`. Supply 2–120 strictly ordered, non-overlapping
intervals with identical role names, XYZ metres and order-2 XYZ degrees.
Gaps default to 600 ms on supplied rows.

```js
const rows = [0,2,3,2,0].map((x,i) => ({
  startMs:100*i, endMs:100*i,
  poses:{lead:{pos:[x,0,0], rotDeg:[0,0,0]}}
}));
return continuity.analyse(rows, {sequence:[
  {all:[{role:'lead', metric:'travelM', min:2}], holdMs:200},
  {role:'lead', metric:'travelM', max:0.1}
]});
```

`node --test tools/tests/continuity.test.mjs` includes an offline MCP replay and
fixture-based sampling tests, not validation of a live game or capture.
