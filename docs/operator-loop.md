# Direct an unfamiliar scene

Start with what a viewer must see, what must stay unchanged, and what would
prove you wrong. For “show both performers, then cut closer to the listener”,
two correct positions still fail if a pillar hides the listener. Keep the
roles, not yesterday's handles or coordinates.

## 1. Observe

Ask MCP **help** with the brief, then with exact call names. Before a live
take, check **status** and **capabilities** for the intended build and runtime.
A reference entry isn't live support; a simulator isn't Story Mode. Use one
controller in offline Story Mode. Stop on busy jobs, a busy camera, uncertain
ownership or a missing restore path. Record the baseline, including an
untouched comparison subject when practical.

- [Survey](world-survey.md): in **run**, take `const s = await world.survey({radius:30})`.
  Filter with `world.select(s,{kind:"ped"})`. Check `s.source.runtime` and
  `s.coverage`; an empty sample isn't an empty street. Recheck each identity
  with `await entity(handle).inspect()`. A match isn't permission to move it.
- [Scout](scout.md): `await scout.scan(await me.pos(),{side:3})` samples nearby
  floors. A patch is neither a clear route nor an actor pivot. Check the
  chosen floor, headroom and obstacles at the actual marks.
- [Keep large reads](observations.md): `return await observations.open(s)`
  before formatting. Follow `observations.page(next)` on the same worker.
  Paging a frozen sample doesn't refresh it or fill in missing data.

## 2. Plan with the game closed

Use [routes](scene-routes.md) to find candidates and [game.plan](scene-plan.md)
to check their order. For example, give **run** this observation plan:

```js
return await game.plan(["world.survey","world.select","continuity.watch",
  "continuity.analyse"], {readOnly:true});
```

Expect a draft with `executed:false`. It doesn't bind a cast or start a watch.
Resolve blockers first. Not every command has a reviewed planning contract;
look up individual calls rather than assuming an omitted step is safe.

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
better angle rather than dropping the requirement.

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
3. [Direct the take](directing.md). The editor never plays it for you.
   Await all work and release extra resources before leaving the callback.

## 4. Check the claim during the action

| Question | Evidence and limits |
|---|---|
| Did they hold their marks? | `await blocking.check(spec,cast)` measures one instant. For [continuity](continuity.md), keep `const t = await continuity.watch(cast,{samples:24,everyMs:150})` and use `continuity.analyse(t,rules)` in that script. Check source, witnesses and gaps. Stable spacing alone doesn't prove travel. |
| Was the listener visible at the cut? | Collect `await capture.observe({frames:1})` within each beat. Pass the ordered reports to `coverage.audit(edit,{clock,observation:reports})` with the original same-script edit and that take's timeline clock. Even `sampled` only matches supplied camera evidence. Inspect fresh pictures and play the clip across the cut. |
| Did the look carry across takes? | [Compare tones](tone-match.md) with `capture.matchTones(reference,[alternate],{median:10,p95:12})` on full, comparable observation reports. Check `pick !== null`. Matching luma doesn't establish colour, identity or composition. |

## 5. Recover before retrying

Use `try/finally` and retain handles and partial undo tokens. Stop only your
own recording before undoing the scene. Unwind acquired changes in reverse
order; check each release independently. Verify `cleanup.ok`, camera, jobs
and the baseline again. Retry a remaining cast journal with
`await intent.undo(token)` only in the same worker and game session.
On uncertain cleanup, stop. Don't clear unrelated entities or start another take.

Report **observed**, **contradicted** and **unknown** separately, with source
and cleanup status. If the poses passed but the listener was hidden, retry
from a different angle. If the frame was stale, fix capture first. Keep
the failed attempt. Use [transfer trials](transfer.md) to test whether a
fresh agent can solve a different brief without the rehearsal or reviewer hints.
