# Solve the timing before directing the take

Use **help** for `rehearsal.solve`, then use **run**. This works with the game
closed. You bring the proposed actions and tolerances. The solver finds
consistent times for them, or identifies requirements that cannot coexist.
It never dispatches, watches or synchronizes anything.

## Find a time for a delayed gesture inside a shared shot

The turn can start 300–550 ms after a cue whose exact time is flexible.
Keep the turn and the reader together in the wide shot for at least 700 ms.
Keep some space on either side of the turn, and reserve time for recovery
after the wide. These are nominal requirements, not measurements.

```js
const spec = {
  durationMs:5000,
  phases:[
    {id:"signal", lengthMs:[0,0], startMs:[800,1100]},
    {id:"turn", lengthMs:[900,1300]},
    {id:"reader", lengthMs:[1000,1700], startMs:[800,1400]},
    {id:"wide", lengthMs:[0,5000], startMs:[1000,1000], endMs:[3400,3400]},
    {id:"restore", lengthMs:[800,1000]}
  ],
  rules:[
    {id:"react", from:"signal.start", to:"turn.start", gapMs:[300,550]},
    {id:"in-view", overlap:["turn","reader","wide"], minMs:700},
    {id:"frame-padding", inside:["turn","wide"], padMs:[100,250]},
    {id:"after-wide", from:"wide.end", to:"restore.start", gapMs:[200,300]}
  ]
};
const r = rehearsal.solve(spec);
return r;
```

The earliest turn is 1100–2000 ms; it overlaps the reader for exactly
700 ms. Change `choose:"latest"` on the same input for a different
**whole** valid assignment: the turn is now 1650–2950 ms. Between those
alternatives, its freely achievable length is 900–1300 ms. Don't mix the
latest start and earliest endpoint to make a new 350 ms gesture.

Suppose someone adds “wait for the scene to be restored **before** the turn.”
Add `{id:"wait-for-reset",from:"restore.end",to:"turn.start",gapMs:[0,5000]}`
to the same rules. The two directions cannot both hold. The result is
`blocked`, with no partial schedule. Look at `conflict`: the entries refer
to your original phase field or rule ID, and possibly the take horizon.
This is one deletion-minimal conflict: every entry in that set is needed
for *that* contradiction, not necessarily the shortest conflict or the only
reason the full draft is impossible. Change the creative requirement
deliberately, not automatically.

## Inputs and result

- **Take:** positive integer `durationMs` up to 60,000. It is the entire
  available time, not the last move's duration. Phase IDs and rule IDs
  each use distinct lowercase ASCII slugs of up to 32 chars within their
  own list. There are up to 16 phases and 32 rules.
- **Phases:** supply an inclusive `lengthMs:[min,max]` and optionally
  inclusive `startMs` and `endMs` ranges. Bounds are integers from
  0–60,000. A fixed endpoint uses equal bounds. A cue without duration
  uses `lengthMs:[0,0]`. Cross-phase rules can still block a cue.
- **Relative lag:** `{id,from,to,gapMs:[min,max]}`. Targets are exact
  `phase.start` or `phase.end`, in either order. The gap is
  `to - from`, in signed milliseconds. Positive means later.
- **Overlap:** `{id,overlap:[...phaseIds],minMs}`. At least 1 ms must
  be shared by **all** 2–6 listed phases at once: their latest start
  through their earliest end. Serial adjacency is not overlap. This
  doesn't imply independence of bodies, camera, or control resources.
- **Containment:** `{id,inside:[inner,outer],padMs:[before,after]}`.
  Keep the entire inner phase within the outer, with at least the two
  explicit guards for setup and tail.
- **Result:** `spanMs` is one full assignment. The start, end and
  length ranges are tight **individual** possibilities, not independent
  sliders you can combine. To choose another time, pin a phase or add
  a lag and solve again. Rule rows show the actual overlap, padding or
  lag in the chosen assignment, not a measured game result.

For an exclusive resource, specify the planned order with nonnegative
lag rules; this solver doesn't decide which task goes first on its own.
No randomization, callbacks, dynamic branches, clock estimation, native
calls, capture, or inferred physical feasibility.

## Run evidence separately

Take milliseconds from the **same chosen assignment** into
[`composition.plan`](composition.md) for role, camera, framing and
manual visual evidence windows. A feasible schedule means the requested
intervals can coexist numerically; sampling or capture may still be too
slow for the brief. If an actual event must start another action only
after an arrival or a restored scene, get its independent live witness
and permission first. A nominal time cannot stand in for that gate.
Don't turn a failed-evidence timeline into a permitted action.

For a separate staged-rehearsal draft, translate named marks to the
seconds and relative geometry required by the existing [prop score](stage-motion.md).
Positions, holds, collision, restored baseline, subject identity and
actual footage are independent checks. The solver produces no code or
active timeline and no live eligibility finding.

`node --test tools/tests/rehearsal-timing.test.mjs` compares the solver to
an independent small exhaustive oracle, checks conflict isolation and
feeds a solved overlap into the actual disconnected MCP composition
planner with no game or native calls.
