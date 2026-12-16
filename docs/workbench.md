# Compose and repair an offline rehearsal

In MCP **run**, start with `return workbench.find("motionScore.at")`. It
lists the two producers you need, in order: `motionScore.fit` and
`motionScore.place`. Try `workbench.find("camera")` for nearby tasks or
`workbench.find()` for the whole reviewed set. Ask **help** for the exact
methods before supplying their data. This is a closed set of adapters, not
a way to run arbitrary calls, extensions, callbacks or code. A keyword hit
is a lead, not a proof a brief is supported.

## Is the bell sounding as the cart crosses its mark?

Below, the wide view freezes on source frame 2. At output frame 6 the
edit cuts to a different source. The cart pose and bell belong to the
wide view; quietly evaluating the wrong performance would be misleading.
Give **run** this script:

```js
const edit={fps:20,sources:{wide:{fps:10,frames:10},close:{fps:24,frames:30}},
  segments:[{id:"pause",source:"wide",outputFrames:6,holdFrame:2},
            {id:"reverse",source:"close",outputFrames:6,holdFrame:4}]};
const track={durationMs:1000,listener:[{atMs:0,pos:[0,0,1]}],sources:[
  {id:"bell",path:[{atMs:0,pos:[-2,2,1]}],
    cues:[{fromMs:100,toMs:300,bodyDb:-24,peakDb:-18}]}
]};
const rows=[0,.25,.5,.75,1].map((x,i)=>({startMs:i*100,endMs:i*100+10,
  poses:{cart:{pos:[x,0,1],rotDeg:[0,0,0]}}}));
const nodes=[
  {id:"pose",use:"motionScore.at",from:"mark",clock:"cue",source:"wide"},
  {id:"pan",use:"foley.at",from:"sound",clock:"cue",source:"wide"},
  {id:"cue",use:"editTime.sample",from:"timing",input:6},
  {id:"timing",use:"editTime.plan",input:edit},
  {id:"sound",use:"foley.plan",input:track},
  {id:"mark",use:"motionScore.place",from:"fit",input:{anchor:{origin:[10,5,0]}}},
  {id:"fit",use:"motionScore.fit",input:{roles:[{id:"cart",radiusM:.25}],
    frames:rows,anchor:{origin:[0,0,1]}}},
];
const a=workbench.rehearse(nodes);
const b=workbench.repair(a,{cue:5});
const pose=workbench.read(b,"pose"),pan=workbench.read(b,"pan");
return {blocked:a.repair,reused:b.reused,rerun:b.evaluated,
  source:pose.timing,atMs:[pose.report.atMs,pan.report.atMs],
  cart:pose.report.poses.cart.pos,bell:pan.report.sounds.bell.active,
  visual:b.visualConfirmed,audio:b.audioVerified};
```

- The first draft blocks `pose` and `pan`: the clock points to `close`,
  not `wide`. Read the reason with `workbench.read(a,"pan")`.
- For this question we need the last wide-view frame, not the first
  frame after the cut. Replacing the cue with **5** recalculates only
  `cue`, `pose` and `pan`; it reuses `fit`, `mark`, `timing` and `sound`.
  Both models use **200 ms** of source time, not 250 ms of output time.
  The predicted cart position is `[10.5,5,0]` and the bell envelope is active.
- This doesn't play sound, render the cart or verify that a real video
  and audio track match. It asks for two readings from supplied models.
  A frozen source cue is **not** audio retiming. Keep `visual` and
  `audio` null. Never repair a failure by silently relaxing the brief.

## Connecting nodes

Each of 1–12 nodes has a distinct short `id`, a reviewed `use` name and
usually an `input`. Order doesn't matter. A consumer's `from` is the ID
of its immediate producer. The workbench keeps the original private results
in the current run. Inputs are plain JSON, not other plans or receipts.

| Producer | Consumer | Consumer input |
|---|---|---|
| `editTime.plan` | `editTime.sample` | One output frame coordinate (not an array) |
| `motionScore.fit` | `motionScore.place` | Placement options; the draft comes from the fit |
| `motionScore.place` | `motionScore.at` | Milliseconds |
| `foley.plan` | `foley.at`, `foley.gains` | Milliseconds |
| `handheld.plan` | `handheld.sample` | One time in seconds (not an array) |
| `tracking.plan` | `tracking.frame` | Seconds |
| `rig.plan` | `rig.at` | Seconds |
| `rig.plan` | `rigShot.plan` | Shot options without `rig`; reuses the successful upstream input spec |
| `rigShot.plan` | `rigShot.frame` | Seconds |

Root `input` is the ordinary method's spec. On a time-valued consumer,
use **either** a literal numeric `input` **or** a `clock` node ID pointing
to `editTime.sample` **and** an expected `source` label. The clock maps
to source seconds, converting to milliseconds where necessary. For
`prior-only` samples it uses the earlier permitted integer frame rather
than interpolating through an edge. A `source` label doesn't authenticate
or synchronize anything: prepare all linked models in that source timebase,
with the same zero and units. Do not equate replay numbers to a game clock.

## Reading and repairing a draft

A malformed graph (including an unknown operation, absent producer, wrong
link type or duplicate ID) throws **before** any model runs. Within a valid
graph, rejected model inputs and failed checks block their branch. Dependent
steps are skipped and never receive stale results. Independent branches
still run. `frontier` links each failed node to what it held back, including
indirect dependents. One held node can appear under multiple failures.
`modeled` means the requested calculations returned their expected statuses,
not that the resulting scene is satisfactory. Inspect detailed warnings,
sample coverage and residuals using `workbench.read`.

Use `workbench.repair(report,{name:newInput})` to replace one or more
**complete** inputs, not to patch nested fields. Even a numerically equal
replacement invalidates descendants. To change wiring, an expected source
or a clock binding, make a new graph. Keep the original receipt in the same
script; a detached detail, serialized summary or edited display isn't a
replacement. Reuse plain authored input JSON across runs, not old receipts.
The graph is bounded to 16,000 input values, 160,000 text characters including
keys, depth 16, and 2,048 characters per string. Return selected fields from
large results instead of relying on the MCP text cutoff.

Run `node --test tools/tests/workbench.test.mjs` for the example and
structural guards, including a real disconnected MCP invocation. For
live prerequisites and recovery use the separate [operator loop](operator-loop.md).
