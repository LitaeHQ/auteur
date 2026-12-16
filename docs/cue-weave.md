
# Rehearse when scenic cues can overlap

Two fictional scenic flats can each make their move safely in isolation
but collide if they share the same cue. One flat can also remain in
the way after it has moved. Use `cueWeave` to choose among authored
start times while retaining the actual turn, slide and hold for each
scenery stack. It compares moving **supplied box envelopes**, not prop
pivots or guesses about in-game collisions.

In this invented stage, starting both translations together creates
a crossing collision. The side flat can leave 850 ms later instead.

```js
const s={
  anchors:{deck:{pos:[0,0,0]}},
  assets:{flat:{model:"flat",source:"model",
    box:{min:[-.25,-.25,0],max:[.25,.25,1]}}},
  props:{
    west:{asset:"flat",anchor:"deck",offset:[-2,0,0]},
    south:{asset:"flat",anchor:"deck",offset:[0,-2,0]}
  }
};
const b={
  anchor:"deck",durationMs:3100,
  cues:{
    cross:{roots:["west"],startsMs:[0],
      keys:[[0,[0,0,0],0],[2000,[4,0,0],0]]},
    pass:{roots:["south"],startsMs:[0,850],
      keys:[[0,[0,0,0],0],[2000,[0,4,0],0]]}
  }
};
const p=cueWeave.plan(s,b);
if(p.state!=="planned")return p;
const a=cueWeave.check(s,b,JSON.parse(JSON.stringify(p.draft)));
if(a.state!=="checked")return a;
const start=cueWeave.at(p,0);
const boxes=Object.fromEntries(["west","south"].map(id=>
  [id,{...s.assets.flat.box,...start.poses[id]}]));
const frames=[0,1350,2900].map(t=>({atS:t/1000,poses:cueWeave.at(p,t).poses}));
const preview=playblast.sheet({boxes,frames,view:{pos:[0,-8,5],
  target:[0,0,0],fov:48}});
return {starts:p.startsMs,failed:p.diagnostics[0].reason,
  check:a.state,phase:cueWeave.at(p,1350).phases,proxy:preview.image};
```

This contact sheet is a separate offline proxy result. It cannot
establish how models actually move or appear.

## Describe the set, cue shapes, and offered starts

- Start from a clear [setLayout](set-layout.md). A named `anchor`
  gives the stage-local right, forward and up axes. Bounds include
  modeled uniform scale and any off-centre pivots. Unchanged props,
  anchored reserve boxes and world-fixed reserve boxes stay put.
- Set `durationMs` to 100–120,000 integer milliseconds. Give 1–5 named
  `cues`, each selecting 1–8 distinct top-level scenery `roots`.
  Include at most 18 props total across the moving stacks. Every
  authored `on` descendant follows the same rigid change as its
  root. The same stack cannot belong to two cues. A cue cannot lift
  a single child off its unchanged authored parent.
- Each cue provides 2–12 ordered integer-ms
  `keys:[[relativeMs,[right,forward,up],yawDeg],...]`. The first
  key must be `[0,[0,0,0],0]`. Each position is a translation in
  the stage frame, and yaw is an unwrapped rotation about a fixed
  named `pivot` anchor (default the stage anchor). The rotation is
  applied before translation. Translation and yaw interpolate linearly
  between keys. There is no hidden shortest-turn or speed change.
- Offer 1–10 distinct `startsMs` in preference order for each cue,
  all fitting inside the shot. A cue waits at the original pose before
  its start, keeps any stationary intervals inside its keys, and
  remains at the final pose after its last key. Those poses still
  occupy space. There is no automatic disappear, reset or cleanup.
- Optional `links:[{before,after,minGapMs?,maxGapMs?}]` constrain the
  second cue's start minus the first cue's finish. The default minimum
  is zero; a negative minimum can allow overlap. A timing link is
  checked separately and never waives geometry.
- `clearanceM` defaults to the layout's modeled clearance and can
  be raised. It expands each interacting box by half the requested
  value on each of its local faces. This padded box envelope is
  conservative near diagonal corners. Two parts of the same rigid
  stack retain their authored spacing; raised clearance applies only
  to interacting moving-vs-moving or moving-vs-fixed envelopes.
  Existing stationary and within-cue relations are not recertified
  against the increased padding.

## Why this catches the gap between rehearsed marks

Absolute cue knots partition the entire shot into intervals, including
waits and final holds. With fixed yaw the two boxes translate linearly
relative to one another; the solver intersects all horizontal and
vertical separating-axis intervals. It checks the full overlap interval,
including vertical clearance, not just marks. When yaw changes, it bounds
each padded box's full rotation about its actual authored pivot and
the **relative** translation. It recursively subdivides intervals whose
bounds are loose. Positive-volume overlap in the padded model blocks;
touch is allowed within numerical tolerance.

The planner looks for the first safe ordered combination of offered
starts. `firstByPreference:false` means an earlier investigated
choice was unproved, not that the chosen geometry is unproved.
`blocked` means no safe offered schedule under the model.
`inconclusive` means rotation could not be bounded at
`limits.maxDepth` (default 9) or work hit `limits.maxWork`
(default 16,000 interval/search checks). A failed padded envelope
does not necessarily mean the original, unpadded shapes intersect.

`cueWeave.check` independently recomputes a saved `{startsMs}` draft
against the currently supplied schedule and set. `cueWeave.at` needs
the original successful plan in the same invocation; it returns
world prop poses alongside `waiting`, `moving`, `cueHold`, or
`held` phases, never an executed move.

No actual machinery, reach, support strength, acceleration, hardware
interlock, mesh collision, camera occlusion, or rendered appearance
is established. The tool does not move props or actors.
`node --test tools/tests/cue-weave.test.mjs` checks joint timing,
the held tail, between-mark conflicts, rotation proof, support-stack
transforms, a separate dense geometry oracle, and disconnected MCP.
