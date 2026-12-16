# Give a take one clock, not one verdict

Use `composition.plan` when the action at the back and the hold in the
foreground **must overlap**. “The tram went somewhere and the reader was
left of frame in a still” is not enough. This slate designs measurement,
not movement. It never schedules a task, moves a lens, reads the world,
decodes a recording or clears a live take to proceed.

## Plan a foreground hold during a departure

Ask **help** for `composition.plan`, then use **run**. This invented two-second
take has an available overlap of 800 ms. The caller set the times and
thresholds; the planner doesn't know the real stage or actor identities.

```js
const p = composition.plan({
  durationMs:2000, maxGapMs:500,
  lanes:[
    {id:"depart", kind:"travel", role:"tram", spanMs:[400,1600], metres:4},
    {id:"hold", kind:"hold", role:"reader", spanMs:[0,2000], metres:0.1},
    {id:"left", kind:"frame", role:"reader", spanMs:[0,2000], region:[.02,.08,.45,.95]},
    {id:"lens", kind:"camera", spanMs:[0,2000], locked:{metres:0.02,degrees:1,fovDeg:0.2}},
    {id:"space", kind:"clearance", probe:"lens-space", spanMs:[600,1400]},
    {id:"appears-left", kind:"visual", role:"reader", spanMs:[0,2000]}
  ],
  together:[{lanes:["depart","hold","left","lens","space","appears-left"], minMs:750}]
});
return p;
```

Each window names **all** mechanical lanes that need evidence in it.
Collect the actors and vehicle in one pose batch where possible, not a
separate poll per lane. Read the other streams independently. Never assume
they describe one simulation frame merely because the same bin contains them.
Visual spans are manual work, not a demand to record a still per window.
The entire declared visual interval still needs independent review.

The planner partitions at active endpoints, including overlap intersections.
It subdivides each active segment into at least two bins no wider than half
`maxGapMs`, up to rounding. These are sample targets, **not** timers or
guaranteed achievable latency. Compare the budget with your actual read
cost. If the constraints can be relaxed, change them deliberately, or
divide the design into separate takes; do not combine takes to claim one
continuous composition.

- 1–12 lanes, with distinct IDs, 200–60000 ms total, 80–4000 ms max gap,
  and half-open lane spans `[startMs,endMs)` of at least 40 ms.
- At most eight explicit overlap requirements with at most 32 total lane
  references. `minMs` is a minimum **planned intersection**, not certified
  real dwell time. A lane can participate in more than one intersection.
- The result blocks on inadequate overlap, a required displacement larger
  than the diameter of a confining hold, inseparable windows or a budget
  overrun (max 48 windows and one MCP result). There is no truncated
  actionable prefix. IDs and role labels are 1–32 ASCII letters/digits,
  underscores/hyphens, beginning with a letter.

## Reconcile a supplied take

Append this to the example in place of `return p`. The lane may move along
any path: here only its 3D displacement is measured. Set `late = true` so
the vehicle moves only after the required overlap. The full departure
still has enough displacement, but the overlap is **not observed**.

```js
if (p.state === "blocked") return p;
const startMs = 10000, late = false;
const rows = p.windows.map(({spanMs:[from,to]}) => {
  const ms = (from+to)/2;
  return {ms,startMs:startMs+ms-1,endMs:startMs+ms+1};
});
const sample = f => rows.map(({ms,...stamp}) => ({...stamp,...f(ms)}));
const r = composition.audit(p, {
  clock:{startMs,endMs:startMs+2000},
  poses:sample(ms => ({poses:{
    tram:{pos:[late ? (ms>=1400 ? 9 : 0) : .01*ms,0,0]},
    reader:{pos:[-2,0,0]}
  }})),
  camera:sample(() => ({rendering:true,pos:[0,-8,1],rot:[0,0,0],fov:48})),
  framing:sample(() => ({roles:{reader:{basis:"all-corners",box:[.12,.18,.38,.9]}}})),
  probes:sample(() => ({checks:{"lens-space":true}}))
});
return {state:r.state,overlap:r.overlaps[0],manual:r.manualLanes,visibility:r.visibility};
```

Real collection is separate. Supply an **original same-script plan** and
plain copied rows. A plan returned to chat or changed and replayed as JSON
is not an audit input; reconstruct explicitly for a new take. All streams
must refer to one host monotonic clock and the same uninterrupted take.
Describe clocks with `{startMs,endMs}` and each receipt by the interval
from before its request to after its response. Use at most 120 rows per
stream. Keep the originals and isolate every restoration separately.
The auditor cannot prove shared clocks, actual identity or report origin.

| Lane | Supplied instrument | Narrow check |
| --- | --- | --- |
| `travel` | `poses` rows as exported by [continuity.frames](continuity.md). | Maximum 3D displacement from first sampled position. Rebase **inside** each overlap. No path, direction, task cause or arrival guarantee. For actual ordered stops use [journey.watch](journey.md). |
| `hold` | Same pose rows. | Radius around first usable position in the **whole** lane, including overlap audits. Not a named mark, a facing check or a promise of no between-read movement. |
| `camera` | `camera` rows: use an independent scripted camera readback for `rendering`; for a lock include `pos,rot,fov` (metres, order-2 degrees, vertical FOV in degrees). | Rendering readback, not a dispatch or timeline ownership flag. A lock keeps the original lane's baseline, including orientation and lens. For path fidelity use [dolly](dolly.md) separately, not endpoint position. |
| `frame` | `framing` rows: `roles:{reader:{basis:"all-corners",box:[l,t,r,b]}}`. | Supplied **full, unclipped** corner projections inside a normalized region. Do not label a truncated box, partial `spatial.inShot` fallback or a clipped hull as all-corners. This cannot tell whether foliage hid the reader. |
| `clearance` | `probes` rows: `checks:{"lens-space":true/false/null}` at sampled positions, independent of the camera report. | A known obstruction contradicts, unknown is missing. A probe pass is not a swept-volume check. See [sightlines](sightlines.md) for view-dependent obstruction evidence. |
| `visual` | Optional `images` rows from [capture.observe](directing.md), with `requestedMs,clockMs,image,fresh,repeated,issues,crop,window`. | Index clean, distinct stills inside an interval for manual review. A still never establishes continuous visibility; open the actual clip and compare before/during/after. |

Intervals must be fully inside the evidence window to fill it; don't use a
receipt straddling a boundary. The gap bound uses the **later receipt's end
minus the earlier receipt's start**, not point estimates. Two endpoint
samples cannot fill an unchecked middle. Keep wide, late or missing
samples inconclusive. An in-lane mechanical counterexample survives even
when another lane is missing. `not-observed` means the sampled motion did
not meet the threshold, not that it never happened.

`sampled` covers the mechanical lanes **and separately scored overlaps**,
not the visual lanes in `manualLanes`. `semanticVerdict`, `visibility`
and `clearance` remain null. Positional witnesses, reported projections,
a prepared camera and timed photographs are four different kinds of
evidence. Review the real media and check cleanup independently.

Offline: `node --test tools/tests/composition.test.mjs` includes the real
MCP stdio entry point with invented receipts and zero game/native calls.
