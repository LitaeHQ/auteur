# Rehearse a cue that waits for the scene

A cue at second five is not the same thing as a cue that should follow
a prop's arrival. Use `cueGraph.plan` to write the second kind as an
offline rehearsal. `cueGraph.replay` checks the resulting decisions
against an independent sampled pose trace and, optionally, separately
observed cue receipts. It will not issue any action at the chosen time.

In this example, a cart must reach its mark and stay there long enough
to arm two alternatives. The guest then takes one route. If there is a
clear winner, only that branch's follow-on cues become eligible.

```js
const p = cueGraph.plan({
  nodes:{
    arrive:{withinMs:[0,1400],edge:"rises",holdMs:150,
      when:[{kind:"near",role:"cart",to:[2,0,0],maxM:.3}]},
    north:{after:["arrive"],race:"route",withinMs:[0,1500],
      when:[{kind:"plane",role:"guest",at:[0,1,0],normal:[0,1,0]}],
      responseMs:[50,280]},
    south:{after:["arrive"],race:"route",withinMs:[0,1500],
      when:[{kind:"plane",role:"guest",at:[0,-1,0],normal:[0,-1,0]}],
      responseMs:[50,280]},
    look:{after:["north"],withinMs:[50,800],when:[
      {kind:"facing",role:"guest",to:"cart",maxDeg:15},
    ]},
  },
});
```

The `north` and `south` labels could be cutting to alternate views,
changing a practical light, or something else your real operator does.
The rehearsal does not know which and cannot stage either. Supply the
real independent observation of a cue effect if you have one. A transport
acknowledgement or the fact that your script requested the effect is not
evidence that it happened.

## Write a small set of bounded decisions

- Give 1–12 named cues. Each cue has 1–4 predicates, all required on the
  same sampled read: a 3D distance band (`near` with `role,to,maxM,minM?`),
  a signed world half-space (`plane` with `role,at,normal,minM?`), or a
  maximum forward angle (`facing` with `role,to,maxDeg`). `to` is a
  named tracked role or a fixed world XYZ point. The default `minM`
  is zero. Plane normals are normalized; plane reference points are in
  world metres. Coincident pivots make facing unknown. A pose is an entity
  pivot and rotation, **not gaze, a hand, an animation phase or a pixel**.
- A cue begins its half-open `withinMs:[lo,hi]` relative to the supplied
  take origin, or the latest of its 1–3 `after` cues. It waits for every
  parent. Cycles, references to the cue's own race, and claims that two
  alternatives of the same race are both prerequisites are rejected.
  All values are integer milliseconds, and each window fits 0–60 seconds.
- `edge:"level"` (default) accepts a true reading while armed. With
  `edge:"rises"`, first show a false sample while armed, then first true.
  `holdMs` (0–3,000 ms) requires a consecutive run of true samples
  after that onset: a bracketed dwell uses the shortest possible elapsed
  time, never an assumed fixed frame rate. A qualifying lower-bound hold
  does not establish that the scene stayed continuously true between reads.
- Race alternatives have the same prerequisites and window. Each may use
  different trigger predicates or dwell. One wins only if its first
  qualifying sample is definite **and** earlier than every other viable
  branch; overlapping timing bounds or comparable unknown prefixes remain
  undetermined. Declaration order is not a tie-breaker. Loser descendants
  remain inactive. For a real show, decide what the operator should do
  on an unresolved race separately rather than falling through blindly.

## Replay the sampled take and compare what really fired

Keep the original plan. Supply an original [continuity watch](continuity.md)
or original-order pose rows from a single take. A replayed copy is always
`source:"provided"`. The explicit `clock:{startMs,endMs}` names that
take on the same host clock, for up to two minutes. Do not mix clips,
timestamps, sessions, frozen frames or time domains. When using a real
instrument, retain the original independent source data alongside the
measurement you pass below.

```js
// 'watch' is the original independently observed take, not a command log.
// The timestamp values are examples; use your own same-host receipts.
return cueGraph.replay(p, watch, {
  clock:{startMs:15000,endMs:18900},
  receipts:[{cue:"north",kind:"measurement",atMs:[16630,16650]}],
});
```

- A `triggered` row identifies the read that definitely made the cue
  eligible, with a preceding false index for rises, true-run start,
  interval and dwell bounds. It is the first **sampled** readiness
  witness, not the physical entry time or a cue that ran. A read that
  only potentially fell after a parent or within its window cannot
  establish firstness. `maxGapMs` (default 240, 20–2,000) only tightens
  the watch's limit. Long sampling gaps and lost prefix coverage make
  decisions uncertain. A lost tail can leave an earlier, definite
  witness intact; outcomes still owed later are separate.
- `absent` means the sufficiently covered decision window had no sampled
  trigger. There may have been an unobserved one between reads. An edge
  label or effect in the game is not disproved by an empty replay result.
  `skipped` applies to a known losing alternative; `inactive` to a
  descendant whose required path didn't happen in this replay.
- Opt in to a `responseMs:[min,max]` check. A `kind:"measurement"`
  receipt belongs to a separately observed effect, with its own closed
  host interval. Delay is `[receipt.start-trigger.end,
  receipt.end-trigger.start]`. The entire range must fit to be
  `timely`. Entirely before/after counts as early/late for this model.
  An independently measured effect for a losing branch contradicts the
  authored decisions. Out-of-take, ambiguous, missing or dispatch-only
  receipts don't pass. No receipt authenticity or same-clock claim is
  independently verified by this call, even on an original watch.
- No callback, camera, entity, game or network operation is invoked.
  A timely observation doesn't show causality, semantic success, who
  triggered the action, continuous intent, cleanup or rendered state.

`node --test tools/tests/reactive-cues.test.mjs` covers the positive
sequence, ambiguous races, missed boundaries and dwell, timing
counterexamples, original synthetic watch provenance, and real
disconnected MCP with zero game traffic.
