# Cut a scene around its cues

Use `coverage.edit` in **run** to choose a shot list before committing to a
camera. It searches across the whole scene. A beautiful close-up can be the
wrong first shot if the next beat needs an unbroken two-shot.

## Start with geometry and rehearsal, even offline

```js
const actor = x => ({
  min:[-0.3,-0.3,0], max:[0.3,0.3,2], frame:{pos:[x,0,0], rot:[0,0,0]}
});
const view = (x,y) => ({pos:[x,y,1], target:[x,0,1], fov:45});
const views = [view(-2,-4), view(0,-8), view(0,8), view(2,-4)];
const rehearsal = anim.rehearse({
  actors:['host','guest'], duration:4, cues:[
    {at:0, actor:'host', scenario:'greet', checkAt:1},
    {at:1, actor:'guest', scenario:'respond', checkAt:2.5}
  ]
});
const e = coverage.edit({
  boxes:{host:actor(-2), guest:actor(2)}, views, rehearsal,
  axis:['host','guest'],
  beats:[{at:0}, {at:1, join:'hold', maxOverlap:0.1}, {at:2.5, join:'cut'}]
});
if (e.state === 'blocked') return e.blocked;
return e.beats.map(b => ({at:b.at, roles:b.roles, view:b.view, cueTimes:b.cues}));
```

The scenario labels above are placeholders. Nothing is played or looked up.
The host's check and guest's start both belong to the beat beginning at 1.
The opening must therefore use the wide angle (view 1), held into beat two.
Cut to view 3 for the guest. View 2 would cross the action line.

- Supply 1–12 named boxes, e.g. `{host:await spatial.box(host), guest:await spatial.box(guest)}`.
  Names start with a letter, followed by letters, digits, underscores or hyphens
  (32 characters total). Local min/max are relative to the pivot in metres;
  include scale in these extents, once. A model box need not match a gesture.
- Use 1–12 static views, e.g. `(await cam.inspect([host,guest],{planOnly:true})).views`.
  Acquiring these inputs reads the game; the editor itself does not. Cameras
  look at world XYZ, zero roll, vertical FOV 10–130°, `aspect` defaults to 16/9.
  Supply the same aspect used for the inspection. A blocked clearance probe
  excludes a view. `requireClear:true` also excludes unknown clearance. Probes
  can go stale; check the actual shot and inspect pictures for occlusion.
- Start at zero, increasing seconds, up to 12 beats. Give `duration` (0.001–600 s)
  or a rehearsal (up to 24 batches, 24 cues per batch). Each beat covers its
  start through **before** the next start or end. Include 1–6 `roles` per beat
  counting the automatic union with its rehearsal cue actors. A role is not
  automatically carried over from a previous beat. Specify extras for reaction
  shots or to keep an actor in frame throughout a long clip.
- For motion, provide `poses` on a beat instead of the static box frames:
  `poses: continuity.frames(t, {start:3,limit:5}).map(f => f.poses)`.
  Choose samples that belong to that beat (see [continuity](continuity.md));
  each needs all subjects and axis roles as `{pos,rotDeg}`. Up to 120 snapshots
  total, counting each static beat as one. No interpolation, identity binding,
  coverage of gaps or inference that an actor reached a mark.
- Every box must clear the 5 cm near plane and fit the safe frame (`margin`:
  0–0.45, default 0.05 on all sides). Per beat, `minHeight` (default 0) rejects
  small subjects; `maxOverlap` (default 1) caps the fraction of the smaller
  projected rectangle covered by the other, for every pair. Fractions are 0–1.
  These are rectangle estimates, not silhouettes, pixels or depth order.
- Pin a zero-based `view`, or leave it open. After the first beat, `join` can
  be `'free'` (default), `'hold'` (same index), or `'cut'` (distinct pose or
  lens). Optional `axis:[a,b]` keeps the camera on one side of the directed
  horizontal line through those pivots, including across singles. A camera
  within 5 cm of the line, coincident XY pivots or a flip inside a beat blocks
  the candidate. `resetAxis:true` permits a side change at that boundary.
  This model does not check gaze, screen order or the path between cuts.

The editor minimizes the sum across beats of mean absolute error from desired
screen `height` (default 0.6), one quarter of worst overlap, 0.25 for unknown
clearance and `cutCost` (default 0.15, range 0–10) for changing view index.
It returns the least-cost complete list, **not** a partial solution. On
`blocked`, inspect the first unreachable beat and per-view reasons. Change
the composition or gather more views rather than discarding an actor silently.

## Compare supplied takes to that same edit

Keep the original `e` and independently obtain a completed uninterrupted
normal-speed take and [capture observations](directing.md). In the same run:

```js
return coverage.audit(e, {
  clock: final.clock, observation: [first, second], cueWindowMs: 200
});
```

Here `final.clock` is the timeline's host-clock `{playingMs,endedMs}` and
`first`, `second` are ordered `capture.observe` reports from that take. A
single report also works. Repeat with another take's own reports and clock to
compare the same cuts. Do not mix sessions, clocks or images across takes,
or use pause, seek or loop. The editor does not drive playback, attach images
or check that these assumptions hold.

A `sampled` result means the **provided** reports are complete and agree with
the static shot plan at the sampled times. Each beat needs a matching image.
Each cue batch needs a request starting at or after the cue, with the picture
within the window (0–2000 ms) and before the next cue or beat. Separate cue
times cannot share a picture. At most 12 images fit in an audit, and the capture
helper may hit its byte budget earlier. The scripted camera must match within 5 cm, 0.5° FOV and
1° each for forward and right. Check `frames` for mismatches and `beats` for
missing cue images. An early end, partial observation, stale frame, changed
window or request straddling a cut leaves the result `inconclusive`. Read
`evidence.matchedWindows` to see how much is covered. `complete` only says the
provided reports were complete and the clock reached the planned end; it is
not a coverage result.

### Dense cuts: budget the evidence before filming

The edit still plans the entire scene. Its `evidence.minImages` counts one
window per cue batch and an additional one for each beat without cues. If
`evidence.needsPasses` is true, the full audit cannot fit this scene's evidence
in 12 images. Instead of dropping cues or breaking the shot list, plan passes:

```js
const sampling = coverage.samplePlan(e, {maxImages:6, cueWindowMs:150});
return sampling;
```

The passes partition all required windows in chronological order. Within a
pass, find the expected camera by `view` (the index in your input views).
Start the capture request at or after `fromMs` and obtain a fresh picture
strictly before `beforeMs`, both relative to that playback's `playingMs`. At
a cue, the picture must also be no more than `cueWindowMs` after `fromMs`.
Windows for close cues can be tighter than this setting. They are requested
times, not guarantees that your capture setup can meet them. Warm up before
the take, allow extra attachment room by reducing `maxImages` (1–12), and
space out cues if timing is too tight. A zero-length cue window is blocked
because a fresh frame has to arrive after its request.

Run the full edit from time zero at normal speed for each pass you shoot,
sampling **only** that pass's windows. In a separate MCP run for each pass,
recreate the same edit and sample plan, then audit that retake's clock and
observations with the original pass object from that run:

```js
const sampling = coverage.samplePlan(e, {maxImages:6, cueWindowMs:150});
return coverage.audit(e, {
  clock: final.clock, observation: reports, pass: sampling.passes[passIndex]
});
```

`pass_sampled` means the supplied camera evidence covered that subset.
`passIndex` and `passCount` identify it. Multiple successful passes are
samples from different retakes, **not** a single covered take. No audit
stitches clips, combines clocks, verifies pauses/holds or fills gaps. Inspect
each take and its pictures separately.

This is bookkeeping, not live verification. Reports can be edited. Camera
status precedes the picture, and actual cue dispatch can be late. Compare the
animation checks, motion evidence, and images themselves. Never treat a
camera match as proof that the subject appeared or the intended action happened.

Run `node --test tools/tests/coverage.test.mjs` for offline checks, including
the real MCP entry point. No live game or visual result is implied.

For the handoff between two views, use [cut witnesses](cut-witness.md).
A matching frame in each beat does not by itself establish what was
sampled near their boundary.
