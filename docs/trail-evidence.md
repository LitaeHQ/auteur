# Check the route between marks

Checking only that an actor, prop or vehicle reached a destination misses
a shortcut across the set or an implausible jump. Use `trail.plan` to make
a short, auditable polyline, then `trail.audit` with independently collected
[continuity](continuity.md) poses. Neither command moves anything.

## Plan a route that can be audited

Pass 2–12 named **entity origins** in world XYZ metres. For a route across
a floor, [scout](scout.md) can supply candidate floor points; choose an
appropriate origin height and combine collinear marks yourself. A floor
point is not an actor pivot, contact confirmation or walk command.

```js
const p = trail.plan({
  role:"cart",
  marks:[
    {id:"start",at:[0,0,1]},
    {id:"corner",at:[3,0,1]},
    {id:"delivery",at:[3,3,1],dwellMs:400}
  ],
  corridorM:0.35, radiusM:0.3, maxSpeedMps:4
});
return p;
```

- The 3D corridor is within `corridorM` of the finite segments. Marks use
  disjoint spheres of `radiusM` (0.05 m to the corridor size). Each leg
  must leave room for a discriminating midpoint, be 0.5–100 m long, and
  the sum cannot exceed 500 m. The reported `midM` is the middle half of
  a leg on the cumulative centre line, not a series of instructions.
- Tight reversals, touching non-neighbour corridors and ambiguous marks
  block the plan. Split a crossing or return journey into separate
  observations rather than trusting a nearest-route guess. Inspect the
  first 20 problems and `problemCount`.
- `maxSpeedMps` bounds a plausibility check (0.1–80 m/s); choose it for your
  subject before taking measurements. `backtrackM` (0–5 m) is the allowed
  definite reverse progress along the polyline. `holdM` (0.01 m to the
  mark radius) bounds sampled displacement while dwelling.
- Dwell is optional at intermediate marks (default zero) and defaults to
  400 ms at the final mark. Specify an integer 0–3000 ms. No first-mark
  dwell is requested. `planned` only means the model is usable; do not
  treat it as a movement provider, routing, permission or collision check.

## Audit an independently observed take

Keep the original `continuity.watch` result to retain its reported source.
A copied watch summary isn't a receipt. A list of rows from
`continuity.frames` is valid input but is labelled `provided`, just like a
synthetic fixture. The audit never samples the game. In the same script as
the plan above, here is a wholly supplied positive case:

```js
const xy = [[0,0],[1.5,0],[3,0],[3,1.5],[3,3],[3,3],[3,3]];
const rows = xy.map(([x,y],i) => ({
  startMs:250*i, endMs:250*i+20, poses:{cart:{pos:[x,y,1],rotDeg:[0,0,0]}}
}));
return trail.audit(p.spec, rows);
```

- The first sample is on the start mark. Each leg needs a distinct sample
  whose **entire possible arclength interval** falls inside that leg's
  middle half, before the next observed arrival. A point close to two
  portions of a corner isn't silently assigned to the later segment.
  Just visiting all the mark zones is not enough.
- Speed is a **lower bound**: chord distance divided by the largest
  possible elapsed time between host reads. Reverse progress is reported
  only when the earlier lowest qualifying arclength is ahead of the
  later highest qualifying arclength. Neither is an instant speed or
  motion trace.
- Dwell counts only consecutive samples within the mark, steady within
  `holdM` of the first qualifying sample at an intermediate mark. The
  final dwell is a suffix steady around the final position, so an early
  visit and departure don't pass. The shortest possible elapsed interval
  must satisfy dwell. If only the longest would, it is inconclusive.
- `maxGapMs` caps the longest possible interval between sampled poses
  (50–3000 ms, default 500). For an original watch, its own gaps still
  apply. A known counterexample can contradict a trail even when some
  samples are missing; incomplete evidence cannot confirm one.

Read the marked sample indices and `reason` rather than inferring a cause.
A measured corridor exit, definite reversal or implausibly fast chord
is `contradicted`. A complete sample missing an arrival, interior-leg
witness or dwell is `not_observed`, not proof the physical movement never
happened. `observed` does not establish movement between samples, gait,
pose identity beyond the original reader's limits, task ownership, camera
framing, physical contact or what was visible.

Run `node --test tools/tests/trail-evidence.test.mjs` to exercise geometry,
body and timing counterexamples, original receipt handling and the real
disconnected MCP server. All evidence there is supplied or synthetic.
