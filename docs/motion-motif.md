# Find a rehearsal motion in a differently paced take

A performer may walk or turn while repeating a gesture, or take more
time on the back half. Comparing world XYZ at equal timestamps makes
that repeat easy to miss. `motionMotif.find` searches **supplied**
landmark sequences in their own body frames, then checks separately
withheld landmarks. It doesn't watch footage or decide whether a
person is waving, saluting, speaking or making contact.

```js
const xs=[-.24,-.04,.24,.31,.02];
const template=xs.map((x,i)=>({
  atMs:i*120,body:{pos:[0,0,0],yawDeg:0},
  markers:{hand:[x,.46,1],wrist:[x*.8,.4,.95]}
}));
const trace=template.map((r,i)=>({
  atMs:[100,240,395,560,780][i],
  body:{pos:[i*.25,2,1],yawDeg:90},
  markers:{hand:[i*.25-.46,2+r.markers.hand[0],2],
           wrist:[i*.25-.4,2+r.markers.wrist[0],1.95]}
}));
const p=motionMotif.find({template,trace,fit:["hand"],holdout:["wrist"]});
if(p.state!=="matched")return p;
return {windows:p.windows,positionOnTemplate:motionMotif.map(p,0,450)};
```

These invented rows are translated, rotated and nonuniformly retimed.
The hand supplies alignment; the wrist is checked afterwards. Trace
time 450 ms maps to template time 280 ms on that selected alignment.
That is an edit or rehearsal coordinate, not a reconstructed pose
or observed event at 450 ms.

## Supply two traces on their declared clocks

- Give 4–16 `template` rows, starting at zero and ending within
  30 s, and 4–100 `trace` rows within 0–60 s. Each array is
  independently ordered in integer milliseconds at least 10 ms
  apart. A row is `{atMs,body:{pos,yawDeg},markers:{...}}`. XYZ
  points use world metres. Body yaw is upright degrees; +90 turns
  local +X toward +Y. The algorithm subtracts each row's supplied
  body pivot and rotates into its local coordinates. It doesn't
  infer the body frame or synchronize clocks.
- Supply 1–6 `fit` names and optionally 0–4 disjoint `holdout`
  names, eight overall. Every template row needs every named
  landmark. A trace marker can be omitted or null; zero is a
  position, not missing evidence. Give independently associated
  landmarks if you started from measurements. Names alone do not
  authenticate the actor or the measurement.
- `scale` (0.4–2.5, default 1) is an explicitly supplied uniform
  scale from template to trace body coordinates. It is not
  estimated. Optional `mirror:{pairs:[["left","right"],...]}`
  tests both direct and reflected candidates. The reflection
  negates template-local X and exchanges the named members of
  disjoint pairs. Unpaired points only reflect. Pair swaps cannot
  cross between fit and held-out partitions. With equivalent
  mirror/direct training support in a suppressed overlapping
  window, the reported orientation is ambiguous.
- `timeRatio:[min,max]` (bounds 0.25–4, default [0.55,2.1]) is
  elapsed trace time per template time, not playback speed. Each
  aligned interval independently respects those bounds. A larger
  interval than `maxGapMs` (10–500, default 240) between
  consecutive trace rows cannot be crossed. Template keys
  describe linear local point paths, not independently observed
  continuous source motion.

## Compare the motion, not just its start and finish

The monotone search pairs every template row with a different
increasing trace row. Every measured interior trace point must fit
the piecewise-linear **authored local template** under that time
map. `tolM` (0.005–0.5 m, default 0.085) is the fit position
tolerance; `holdoutTolM` defaults to the same value. For a template
landmark leg of at least 0.035 m after scale, observed motion must
cover at least 30% of that leg and point within `maxDirDeg`
(default 40°, 1–85) of its direction. If none of the fit markers has
at least `minMotionM` (default 0.11 m) of separation somewhere in
the entire template, the tool cannot identify a moving motif.

The search ranks candidate time maps by fit RMS, with a preference
for the original overall duration on ties. Near-duplicate windows
overlapping more than 55% of the shorter duration are suppressed.
This is a way to avoid filling the report with alternatives from
the same beat, not proof of how many times the motion occurred.
At most `maxMatches` windows are kept (1–8, default 4);
`maxWork` caps the bounded search work. An exhausted budget reports
`inconclusive` and no partial matches.

Withheld markers **cannot choose a different time map**. Once
the fit winners are fixed, each model leg is checked against them.
A measured conflict is `contradicted`, a missing witness without a
conflict is `inconclusive`, and `sampled` supports only the supplied
points. With no holdout the window explicitly says `not-requested`.
A report can contain both matched and contradicted windows: inspect
each result. `not-found` means no supported match in the evaluated
data and hypothesis, not proof that the action never happened.
Missing reads elsewhere can make a no-match report inconclusive.

`motionMotif.map(p,windowIndex,traceMs)` requires a matched window
in the original same-run result. It interpolates a time coordinate
on the selected affine segment and returns the two paired anchors,
not an interpolated observed landmark, clip boundary, or game clock.
No rig lookup, footage, movement, contact, continuity between reads,
camera visibility or actual recognition is verified.
