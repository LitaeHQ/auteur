# Audition an authored story performance across different sets

**Offline authored rehearsal, not story-mode testing.** StoryCasting answers
a question a successful contact recipe cannot: which of these performances
still hits its story cue on time when the target set changes? A candidate
that keeps both hands and feet within their guard bounds but misses the reveal
is not eligible for handoff.

Start with [SetPerformance](set-performance.md) for the shared source prop sockets, a
complete PosePins-compatible take for each performance variant, and the same
source landmark IDs for two to three independently authored target sets. Use
[the exact disconnected fixture](../tools/tests/fixtures/story-casting.mjs) for a fully-specified gallery example.

~~~js
// Each take is authored elsewhere. A complete posePins.keys() result works;
// combine all pages and set nextIndex:null before passing a paged result.
const p = storyCasting.audition({
  name: "Gallery reveal",
  clock: {fps:"24/1", frames:13},
  marks: sourceLandmarks, // {floor:{point:[...]}, reserved:{point:[...],check:true}, ...}
  source: {sockets:sourceSockets, proxy:sourceProxy},
  takes: {early:earlyKeys, late:lateKeys},
  contacts: [
    {id:"palm_seat",joint:"hand",socket:"handle",positionM:.013},
    {id:"heel_hold",joint:"heel",socket:"heel",positionM:.006}
  ],
  cues: [
    {id:"reveal",joint:"signal",fromFrame:1,byFrame:6,holdFrames:2,positionM:.045},
    {id:"linger",joint:"signal",fromFrame:3,byFrame:9,holdFrames:2,positionM:.045,after:["reveal"]}
  ],
  venues: {left:leftHall, right:rightHall},
  limits: {maxRepairKeys:2, maxSocketDeltaM:.14}
});
if (!p.selected) return {state:p.state, reason:p.reason, cases:p.cases};
return {selected:p.selected, ranking:p.ranking, scorecard:p.sha256};
~~~

## Author the trial, not the verdict

- All packs share one exact rational rate and 3–64 integer frames. Default
  origin is frame 0, source time 0. Specify `firstFrame` and `sourceStartS` when
  reusing a take with a different origin. All poses must cover this span.
- Supply 2–4 candidate takes, 2–3 target venues and at most eight
  candidate–venue comparisons. Every take must expose the same joint IDs.
  Candidate data cannot change the central contact/cue limits.
- Each venue is `{marks,sockets,proxy,cueMarks,rig?}`.
  `marks` maps the same IDs to world triples on that set. StageMatch uses
  at least three fitting marks and at least one held-out check. Rig is
  optional, with the same constraints as SetPerformance. Cue marks are
  explicit world triples for precisely the declared cue IDs. Newly named or
  relocated copies of the same cues and exact-frame contact trajectories
  do not count as separate evidence: audition refuses copies within 1 mm
  once both are brought back through their respective registrations.
- Contact guards are SetPerformance contact recipes and can specify
  position, orientation and half-open active windows. A story cue describes
  a joint center that must hold near the venue's cue mark at consecutive
  sampled exact frames. The cue hold must **finish** on or before its
  inclusive `byFrame` (landing on the deadline is insufficient if more
  samples are owed). `after` names earlier declared cues; the next cue
  cannot begin until all named predecessors have completed. Late successful
  holds still appear in the evidence but fail the original deadline.
- One failed venue excludes the entire candidate. Included candidates
  rank by highest weakest cue deadline headroom, then fewest total repair
  keys, then stable ID. A candidate is never ranked on a pretty render or
  a good average that conceals a failed protected mark.

## Inspect, compare and hand off

Keep the original audition in one MCP `run` invocation. Repeat the
same authored input on a later invocation. Values returned to outside
callers are compact receipts, not live internal handles.

~~~js
const miss = storyCasting.inspect(p, {
  take:"late",venue:"left",cue:"reveal",fromFrame:6,limit:4
});
const negative = storyCasting.review(p, {
  take:"late",venue:"left",frames:[5,6,9],reviewRefused:true
});
const winning = storyCasting.review(p, {
  take:p.selected,venue:"left",frames:[5,6,9]
});
const out = storyCasting.handoff(p,{venue:"left",fromIndex:0,limit:4});
return {
  lateHold:miss.cue.endFrame, lateDeadline:miss.cue.deadlineFrame,
  rejected:negative.state, winning:winning.state,
  negativePng:negative.sheetSha256, winningPng:winning.sheetSha256,
  scorecard:out.scorecardSha256, performance:out.performance.sha256
};
~~~

The gallery's early take reveals at frames 4–5 and holds again at 6–7 on both
sets. The late performance passes contact transfer on both sets but reveals
at 8–9, past its frame-6 deadline. Review keeps those pixels as negative
evidence. When no destination pose exists, negative inspection can show
the source, explicitly identified as such. Handoff supplies only the winner's
accepted destination PerformanceBridge package and saved keyed poses, and
only after a complete two-or-more-venue pass. That package is upstream of
camera choices, editorial cut audition and release custody.

Each passing transferred pose is rehydrated from paged handoff keys in a
separate PerformanceBridge plan. The exact clock, every declared contact
read and the protected world pose are then compared against the transfer's
readbacks. Story cues are evaluated from the rehydrated plan, and hashes
bind both exact pose reads to each timed comparison. Independence here
means a second reconstruction from exported data and distinct authored
target geometry, not a second solver or live oracle. Genuine PNG attachments
come from the existing proxy Playblast renderer. These report modeled samples
only; no proof of between-frame contact, rendered game visibility, transfer
to any unseen game environment, runtime motion or visual approval.

Focused check: `node --test tools/tests/story-casting.test.mjs`. It uses a fresh disconnected
public MCP daemon for the selected/negative comparison and binds the PNG
hashes to the returned evidence. It does not start the game.
