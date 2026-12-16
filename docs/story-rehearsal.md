# Repair a late authored story beat without sacrificing a passing take

**This is an offline authored-key edit.** It does not launch GTA or certify
a live pose, actual grip, continuous motion, physical clearance or a
finished cut. It uses [StoryCasting](story-casting.md) for all contact,
story timing, stage registration and second-reconstruction gates.

A fresh assistant can take a StoryCasting comparison that explains which
cue was late, release just the correct rotation channel, and ask for the
smallest allowed edit that survives the whole original audition. It does
not move a cut or shift an entire shot around a failed performance.

~~~js
// auditionInput is the same authored input that was given to StoryCasting,
// not its compact scorecard or a T3/game artifact.
const p = storyRehearsal.repair({
  audition: auditionInput,
  take:"late",
  phases:[{
    id:"raise", joints:["signalPivot"],
    fromFrame:0, anchorFrame:8, toFrame:12, shifts:[-4,-3,-2,-1]
  }],
  protect:[
    {id:"grounded_heel",joint:"heel",positionM:.001,angleDeg:.1},
    {id:"anchored_body",joint:"root",positionM:.001,angleDeg:.1}
  ],
  maxTrials:4
});
if (!["repaired","already-qualified"].includes(p.state)) {
  return {state:p.state, reason:p.reason, tried:p.search, attempts:p.attempts};
}

const before = storyRehearsal.inspect(p,{attempt:"baseline",venue:"right",cue:"reveal"});
const after = storyRehearsal.inspect(p,{venue:"right",cue:"reveal"});
const rejected = storyRehearsal.review(p,{
  attempt:"baseline",venue:"right",frames:[5,6,9],reviewRefused:true
});
const fixed = storyRehearsal.review(p,{venue:"right",frames:[5,6,9]});
const deliver = storyRehearsal.handoff(p,{venue:"right"});
return {
  before:before.comparison.cue.endFrame, after:after.comparison.cue.endFrame,
  limits: after.protection.rows,
  negativePng:rejected.sheetSha256, winningPng:fixed.sheetSha256,
  applied:deliver.applied, retimeSha256:deliver.retimeSha256
};
~~~

## What this intentionally can and cannot change

- A phase lists its editable *local rotation* channels, fixed start/end
  frames, one interior time anchor and up to five explicit nonzero anchor
  offsets. At most two disjoint channel groups may be searched together.
  An unchanged option for either group is always included. The retime is
  a piecewise-linear map of source time before and after the anchor,
  not a new local rotation. Every root sample, every non-released local
  channel and every sample outside a released window is checked against
  the original source keys.
- Construct a shared exact-frame key track, keeping original keys for
  frozen channels plus the retime boundaries and mapped breakpoints.
  Refuse any off-grid breakpoint or a result requiring more than
  twelve authored keys. Do not silently round a neighboring key or
  shorten the approved interval to fit a budget.
- A protection describes a world joint, a half-open frame range
  (default entire take), and displacement/orientation tolerances.
  The protected reads must be available from independent reconstructed
  poses on **every** original venue before a new candidate can be
  compared. Missing baseline contact/geometry is a different repair
  problem; it is not permission to move unobserved parts.
- Rerun the same audition for each variant, with the original contacts,
  cues, alternate candidates and venues. The chosen candidate must finish
  every required cue, remain the StoryCasting winner, and achieve
  `minHeadroomFrames` optional deadline headroom. Once-passing cues
  on any venue may not be lost or lose margin beyond
  `maxHeadroomLossFrames` (default zero). Unchecked, late and
  regressed outcomes are distinct from protected-world-pose drift.
- Evaluate cheaper total authorized offsets first and use a stable
  ordering to break ties. If a candidate already qualifies, make no
  edit. An exhausted `maxTrials` budget is not a proof of
  infeasibility. No result or partial case can authorize a handoff.

In the disconnected gallery trial, the left venue passes initially; the
right venue finishes the reveal at frame 9 instead of by frame 6. Moving
the signal anchor by one or two frames does not solve it. Moving it from
8 to 5 passes the reveal and the next dependent cue on both venues and
keeps the original root and heel at zero measured displacement. A separate
case refuses exactly that edit when the signal itself is protected. A
different alternate timing that fixes the right hall is refused if the
left hall loses a formerly-passing beat.

Use `inspect` and `review` for page-bounded diagnostic
views of a failed or accepted variant. Refused visual comparisons require
an explicit negative request even if the underlying StoryCasting poses
passed; attachment labels and receipts retain that distinction. Handoff
includes the paged **new source keys** and a separate **accepted venue
pose package** (target paging: `destinationFromIndex` /
`destinationLimit`), with the retime scorecard and unchanged
original StoryCasting audit keyed by digest. To reuse the source in another
audition, join all source pages first. A synthetic proxy could look
unconvincing despite exact timing and contact; none of these methods
confers optical approval or publication custody.

Run `node --test tools/tests/story-rehearsal.test.mjs tools/tests/story-casting.test.mjs` for
the disconnected public MCP case, two-track variant, real prior-cue
regression, explicitly blocked world drift and negative/accepted PNG bytes.
