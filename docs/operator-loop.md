# Direct an unfamiliar scene

Start with what a viewer must see, what must stay unchanged, and what would
prove you wrong. For “show both performers, then cut closer to the listener”,
two correct positions still fail if a pillar hides the listener. Keep the
roles, not yesterday's handles or coordinates.

## 1. Observe

Find candidates with **help** or [routes](scene-routes.md). Before staging, run
[`await game.readiness(calls)`](readiness.md) with the reviewed call list.
Check `source`, `state` and `issues`: a readable player isn't a reservation or
proof the take will work. Confirm the build, offline Story Mode and sole
control. Stop on busy resources, unclear ownership or no restore path.
Record the baseline and an untouched control when practical.

- [Survey](world-survey.md): in **run**, take `const s = await world.survey({radius:30})`.
  Filter with `world.select(s,{kind:"ped"})`. Check `s.source.runtime` and
  `s.coverage`; an empty sample isn't an empty street. Recheck each identity
  with `await entity(handle).inspect()`. A match isn't permission to move it.
- [Scout](scout.md): `await scout.scan(await me.pos(),{side:3})` samples nearby
  floors. A patch is neither a clear route nor an actor pivot. Check the
  chosen floor, headroom and obstacles at the actual marks.
- [Budget reads](observation-budget.md) with `observations.budget`. Leave
  room for detours and rechecks; cheaper grids can miss holes. [Freeze](observations.md)
  large results with `await observations.open(data)` before display. Use
  `observations.preview` to keep source, gaps and failures. Paging stays on
  the same worker and never refreshes the sample.

## 2. Plan with the game closed

Use [`game.plan`](scene-plan.md) to check order, evidence and cleanup. For
example, give **run** this observation plan:

```js
return await game.plan(["world.survey","world.select","continuity.watch",
  "continuity.analyse"], {readOnly:true});
```

Expect a draft with `executed:false`. It doesn't bind a cast or start a watch.
For draft `p`, use [`await game.contracts(p.steps.map(s => s.use))`](contracts.md)
for exact signatures, not live support. The exercise below covers blocked briefs.

Rehearse [blocking](blocking.md) and [coverage](coverage.md) together in another
**run**. These are invented boxes and a keep-out circle, **not** spawn points.

```js
const fit = blocking.fit({
  origin:[0,0,1], clearanceM:0.2,
  marks:{speaker:{offset:[-2,0,0],face:"listener"},
         listener:{offset:[2,0,0],face:"speaker"}},
  keepOut:[{pos:[2,0,1],radiusM:0.6}]
}, {shifts:[[0,0,0],[0,2,0]]});
if (!fit.ok) return fit.plan.conflicts;
const box = ({pos,headingDeg}) => ({
  min:[-0.3,-0.3,-1], max:[0.3,0.3,1], frame:{pos,rot:[0,0,headingDeg]}
});
const {speaker,listener} = fit.plan.marks;
const [x,y,z] = fit.spec.origin;
const edit = coverage.edit({
  duration:4, boxes:{speaker:box(speaker),listener:box(listener)},
  views:[{pos:[x,y-8,z],target:[x,y,z],fov:45},
         {pos:[x+2,y-4,z],target:listener.pos,fov:45}],
  axis:["speaker","listener"],
  beats:[{at:0,roles:["speaker","listener"]},
         {at:2,roles:["listener"],join:"cut",minHeight:0.5}]
});
if (edit.state === "blocked") return edit.blocked;
return {shift:fit.shift, views:edit.beats.map(b => b.view), executed:edit.executed};
```

Expect shift `[0,2,0]`, views `[0,1]`, and zero game requests. Remove the
second view: the edit should block, not silently lose the close-up. Add a
better angle rather than dropping the requirement. Use [`dolly.plan`](dolly.md)
instead for a continuous camera move around stationary subjects. A clear
projection at sampled points is not a collision check along the path.

## 3. Stage one reversible take

On a clear, loaded exterior, `await blocking.take(spec,models,callback)`
spawns a temporary cast, checks the marks before calling `callback(cast)`,
then attempts cast cleanup. Use actual ped origins and confirmed models.
Inside the async callback:

1. Ask `await cam.inspect([cast.speaker,cast.listener],{planOnly:true})`
   for two-shots. Repeat for `cast.listener` alone. These calls read the
   game without moving the camera.
2. Combine both sets of views. Rebuild the edit with `requireClear:true` and
   actual boxes from `await spatial.box(cast.speaker)` and its partner.
   If blocked, return the blocked edit. Don't play a partial shot list.
3. For this rehearsal, keep the callback read-only and await all reads.
   [Actual filming](directing.md) needs its own plan and owned camera and
   recording handles. The editor never plays a shot or releases resources.

## 4. Check the claim during the action

| Question | Evidence and limits |
|---|---|
| Did they hold their marks? | `await blocking.check(spec,cast)` measures one instant. For [continuity](continuity.md), keep `const t = await continuity.watch(cast,{samples:24,everyMs:150})` and use `continuity.analyse(t,rules)` in that script. Check source, witnesses and gaps. Stable spacing alone doesn't prove travel. |
| Was the listener visible at the cut? | Collect `await capture.observe({frames:1})` within each beat. Pass the ordered reports to `coverage.audit(edit,{clock,observation:reports})` with the original same-script edit and that take's timeline clock. Even `sampled` only matches supplied camera evidence. Inspect fresh pictures and play the clip across the cut. |
| Did the look carry across takes? | [Compare tones](tone-match.md) with `capture.matchTones(reference,[alternate],{median:10,p95:12})` on full, comparable observation reports. Check `pick !== null`. Matching luma doesn't establish colour, identity or composition. |

If you're recreating a formation at another set, [`revision.compare`](revision.md)
can separate shared stage movement from a misplaced actor using named
anchors. Its proposed offsets are not edits: recheck the actual cast and
clearance before moving anything.

## 5. Recover before retrying

Use `try/finally` and retain handles and partial undo tokens. Stop only your
own recording before undoing the scene. Unwind acquired changes in reverse
order; check each release independently. Verify `cleanup.ok`, camera, jobs
and the baseline again. Retry a remaining cast journal with
`await intent.undo(token)` only in the same worker and game session.
On uncertain cleanup, stop. Don't clear unrelated entities or start another take.

Compare reports against the same tests and watched baselines with
[`recovery.assess` and `recovery.verify`](recovery.md). They don't perform undo.
A hidden listener needs a better angle; a stale frame needs better capture.

Keep the failed attempt. Record what was observed, contradicted or unknown.
[`game.handoff(records,{source})`](handoff.md) packages a small evidence card,
not a new observation or confirmed cleanup. Keep original receipts and undo
tokens local. For a fresh agent with no prior coaching, use [transfer
trials](transfer.md) and keep earlier takes and the rubric out of its prompt.

## Exercise: keep a constraint the planner can't solve

With the game closed, give **run** this brief. Ask for the lead's patch to be
readable, not just inside the close-up.

```js
const brief = "Arrange four drummers in a diamond with a clear aisle; " +
  "cut from a master shot to the lead and keep screen direction; " +
  "then prove the patch on the lead's jacket is readable";
const p = await game.plan(brief);
const names = Object.keys(p.contractLeads ?? {});
const c = names.length ? await game.contracts(names) : null;
return {state:p.state, executed:p.executed, steps:p.steps.length, blockers:p.blockers,
  clauses:p.review.map(r => ({text:brief.slice(...r.span), leads:r.leads ?? []})),
  references:c?.available.map(({name,help}) => ({name,help})) ?? []};
```

Expect **blocked**, no steps, and zero game requests. Geometry leads can
check declared footprints and screen direction; they can't clear a real
aisle or read a patch. Inspect the references for inputs. Don't feed the
leads back as a shorter plan and lose the blocked requirements.

- **Provided:** rehearse the diamond and axis using invented marks and boxes.
  That's a geometry result, not a measured set.
- **Simulator:** a [rehearsal](creative-sim.md) can test survey and floor
  readbacks. It can't establish what a player sees.
- **Live:** readiness can confirm a matching game session and player, not
  successful staging. To claim the patch is readable, inspect fresh footage
  across the cut, check the aisle separately, and verify restoration. A camera
  pose match isn't a visual pass.

## Worked scene: transfer a gallery set and score a moving prop

“Keep the four corner blocks on their transferred marks while the centre
piece slides right and turns.” The placement, hold and motion are different
questions. This **run** script uses invented models and readings. It doesn't
build the set or start a timeline.

```js
const marks = {nearWest:[-3,-2,0], nearEast:[3,-2,0],
               farWest:[-3,2,0], farEast:[3,2,0]};
const spec = {
  anchors:{deck:{pos:[10,20,1],yawDeg:0}},
  assets:{block:{model:"mock_block",source:"model",
    box:{min:[-.25,-.25,0],max:[.25,.25,.5]}}},
  props:Object.fromEntries(Object.entries(marks).map(([role,offset]) =>
    [role,{asset:"block",anchor:"deck",offset}]))
};
const moved = setLayout.rebase(spec,{anchor:"deck",at:[30,40,2],yawDeg:90});
if (!moved.plan.ok) return moved.plan.conflicts;

// Invented readbacks, not the planner's marks. nearWest is 2 m off.
const read = {nearWest:[30,37,2], nearEast:[32,43,2],
              farWest:[28,37,2], farEast:[28,43,2]};
const session = "fixture", sample = "start";
const roles = {}, rows = Object.entries(read).map(([role,pos],i) => {
  const id = "obj:"+(i+1), handle = "0x"+(i+1)+":0xA";
  roles[role] = {id,handle};
  return {id,handle,kind:"object",model:"mock_block",exists:true,pos,rotDeg:[0,0,90],
    baseBox:{model:"mock_block",min:[-.25,-.25,0],max:[.25,.25,.5]},
    scaleEvidence:{method:"collision-top",sample,hit:handle,point:[pos[0],pos[1],2.5]}};
});
const absolute = setLayout.check(moved.spec,{
  bindings:{session,roles}, observation:{session,sample,rows}
});
const slate = composition.plan({durationMs:2000,lanes:[
  {id:"corner",kind:"hold",role:"nearWest",spanMs:[0,2000],metres:.1}
]});
const clock = {startMs:10000,endMs:12000};
const poses = slate.windows.map(({spanMs:[a,b]}) => {
  const t = clock.startMs + Math.floor((a+b)/2);
  return {startMs:t-1,endMs:t+1,poses:{nearWest:{pos:read.nearWest}}};
});
const hold = composition.audit(slate,{clock,poses});

const deck = moved.plan.anchors.deck;
const motion = stage.motionPlan({origin:deck.pos,headingDeg:deck.yawDeg,
  props:{piece:{model:"mock_slider",offset:[0,0,0],radiusM:.5}},
  beats:[{poses:{piece:{offset:[2,0,0],yawDeg:45}}}]
});
return {absolute:absolute.state, errorM:absolute.roles.nearWest.errors.posErrorM,
  hold:hold.lanes[0].state, endpoint:motion.moves[0].poses.piece,
  motion:motion.state, executed:motion.executed};
```

Expect **contradicted** at 2 m for the [absolute mark](set-layout.md#is-the-real-set-on-its-marks),
but **sampled** for the [hold](composition.md#reconcile-a-supplied-take). The
sampled corner stayed at its starting point, not on its mark. Set
`read.nearWest` to `[32,37,2]` and both supplied checks pass. The motion plan puts the
piece at `[30,42,2]`, yaw `135°`: the same stage-right beat now travels
along world +Y. None of these results should issue a game request.

Use [`game.contracts`](contracts.md) to review these five exact methods.
Keep the rebased spec unchanged and the original slate in the same **run**. The [prop score](stage-motion.md)
is separate from a static prefab; its runtime take only owns new props,
not existing set objects. The circle sweep doesn't test walls or a real
aisle, and the fixture audits only one of the four holds.

A [synthetic simulator rehearsal](creative-sim.md#optional-synthetic-model-profile-for-staged-motion)
can exercise scheduling, pose readback and cleanup with test shapes. It doesn't
test the combined scene. Live validation needs a loaded, independently
cleared set with real model bounds and exact bindings. Check the static
marks using fresh poses and same-sample collision-top reads. To claim the
combined effect, measure all four holds and the advancing motion on one
uninterrupted take clock; separate passing rehearsals don't show overlap.
Review fresh footage for the visible slide, turn and framing, then confirm
owned cleanup and the untouched baseline.
