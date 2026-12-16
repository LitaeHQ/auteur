# Reset a modeled set between takes

`setSwap` finds the order in which to move scenery when the desired
destination poses cannot be reached all at once. A common case is two displays
swapping marks. A direct slide for either hits the other, so one needs to
step off to a parking bay first. The tool checks the full path of each
fixed-heading slide in the supplied model, not just its start and end.

```js
const s = {
  anchors:{deck:{pos:[10,20,3],yawDeg:35}},
  assets:{
    rack:{model:"rack",source:"model",box:{min:[-.4,-.3,0],max:[.4,.3,1]}}
  },
  props:{
    hero:{asset:"rack",anchor:"deck",offset:[-1,0,0]},
    double:{asset:"rack",anchor:"deck",offset:[1,0,0]}
  }
};
const brief = {
  anchor:"deck", targets:{hero:[1,0],double:[-1,0]},
  parking:{bay:[0,1.8]}, floor:{min:[-2,-1],max:[2,2.5]}
};
const p = setSwap.plan(s,brief);
if (!p.ok) return {state:p.state,first:p.first,stats:p.stats};
const forward = setSwap.check(s,brief,p.steps);
const undo = setSwap.check(p.spec,{...brief,targets:p.initial},p.reverse);
return {moves:p.steps,forward:forward.state,reverse:undo.state};
```

The example finds three moves: the hero goes to the bay, the double takes
the vacated hero mark, then the hero reaches the other side. The reverse
also passes in the destination layout. This is a geometric rehearsal, not
evidence that a prop actually moved or that rollback ran.

## Provide the stage and a finite destination catalog

- A [set layout](set-layout.md) with upright supplied boxes, and a named
  `anchor`. Positions use local right/forward metres within ±500. Supply a
  rectangular `floor` where **the whole modeled moving stack's footprint**
  must fit; it does not assert the real surface is level or load-bearing.
- `targets` maps 1–5 named support roots to destination **local pivots**
  `[x,y]`. All supported descendants retain their vertical offsets and
  orientations and translate with the root. A root keeps its world
  heading and height. Roots not in `targets`, and all declared keep-outs,
  stay fixed. Move one stack at a time.
- Up to four named, distinct `parking` points can be reused by different
  roles. These are possible interim root pivots, not guaranteed vacancies.
  Every slide goes from one of that role's initial/target/parking positions
  to another. There is no unlisted intermediate waypoint.
- The initial authored set must pass its own `setLayout` clearance. For
  slides, `clearanceM` defaults to that same value; it may be increased,
  not decreased. A positive margin adds a rectangular buffer around the
  moving and stationary outlines and half the margin at the floor edge.
  If vertical gap is below the requested margin, require the horizontal
  buffer too. This is conservative: diagonal clearance can exist even
  where the check blocks. Zero allows boundary contact within numerical
  tolerance, not volumetric overlap. Stationary pairs are not certified
  at an increased slide clearance when neither moves.

## Read and independently recheck the result

- `planned` means the planner found the fewest slides in the supplied
  catalog, not the shortest distance or best animation. Each step is
  `{role,from,to}` and is a straight, level translation. `reverse` is the
  modeled inverse list; it is **not** a capability token for live undo.
- `infeasible` means an invalid starting arrangement or no route in the
  finite catalog. More parking points or a different catalog can change
  this. `inconclusive` means the bound was hit (`maxStates` default 8192,
  range 1–8192), output exceeded 128 moves, or the end/reverse could not
  be rechecked. `first` is one diagnostic, not necessarily every cause.
- `setSwap.check` compares each step start to the current modeled mark, then
  intersects the whole path with projected obstacle slabs. A collision
  interval gives the fraction along the blocked step with overlap. A changed
  set, occupied bay, stale starting position, or missing final target
  must be rechecked. To check reverse separately, use the resulting layout
  and replace `targets` with the returned `initial` positions.
- `spec` is a destination-only plain layout. Exporting it describes a
  fresh prefab, not a way to move existing entities or preserve the
  move sequence. Keep the step and reverse lists separately.

This does not check turns, slopes, inertia, attachments, unseen objects or
any runtime interaction. `executed:false`, `visualConfirmed:null` and
`worldClearance:null` are intentional. The portable check is
`node --test tools/tests/set-swap.test.mjs`.
