# Build a draft wall around real empty openings

`scenicWall` is an offline drafting tool for a virtual set. Instead of
starting with a featureless flat, specify the scenic wall, the exact cells
a doorway or window must leave empty, and the stock you can use. Auteur
fits complete panel boxes without cutting, stretching or arbitrarily resizing
them, then checks the result against the same brief before returning it.

```js
const brief = {
  frame:{pos:[10,20,3],yawDeg:35},
  cellM:.5, widthCells:6, heightCells:4,
  coreM:.08, maxDepthM:.2,
  openings:{door:{x:2,z:0,w:2,h:3}},
  stock:{
    flat:{model:"flat",source:"model",box:{min:[0,-.05,0],max:[1,.05,1]},limit:4},
    rail:{model:"rail",source:"model",box:{min:[0,-.05,0],max:[1,.05,.5]},limit:4}
  }
};
const draft = scenicWall.plan(brief);
if (!draft.ok) return {state:draft.state,first:draft.first,stats:draft.stats};
const verified = scenicWall.check(brief,draft.spec);
const prefab = setLayout.export(draft.spec,{anchor:"wallPlane"});
return {state:draft.state,cover:verified.coveredCells,door:verified.portals[0],
  parts:prefab.spec?.parts.length};
```

This packs four flats and one rail into a 3 × 2 m wall. All 18 required
cells remain covered and the six doorway cells are empty. The reported
portal has four world-space corners for a camera or a separate layout
check. The asset names are examples, not evidence that these game models exist.

## Wall frame, openings and stock

- The frame origin is the wall's low X/Z corner, at its centre in depth.
  Local X runs along the wall, local Z runs up, local Y is thickness. A
  yaw rotates the frame on the stage. A cell is 0.05–4 m on each side.
  The grid can be at most 24 cells on either axis and 288 cells total.
- An opening is a nonempty integer cell rectangle `{x,z,w,h}` contained
  in the wall. Up to 16 can share edges but not overlap. The remainder
  must contain at least one solid cell. `floorOpening` means its lower
  edge is at the wall origin's height, not that anybody can use it.
- Supply 1–16 stock names with a model string, `source:"model"` or
  `"estimate"`, and an **unscaled local** upright object box. The centre
  of every part's Y extent is placed on the wall's Y=0 plane, so all
  parts cover a common `coreM` thickness. The full part may not exceed
  `maxDepthM`. A pivot can be off centre.
- `limit` counts available instances (default 32) of one stock name
  across every allowed scale. You may allow up to six explicit uniform
  scales per stock (default `[1]`, range 0.01–1.99), with 48 stock/scale
  combinations total. A variant whose width or height does not match an
  integer number of cells to 0.000000001 m is ignored and reported.
  This planner does not turn a panel sideways, assume a box has a solid
  mesh throughout, or perform structural design.
- All tiles must fit within 32 parts. Choose a grid and stock compatible
  with both the opening dimensions and fixed panel sizes. Using finer
  cells doesn't create smaller pieces.

## Read the result and recheck after edits

The solver minimizes the number of panels in the **declared finite catalog**.
`optimal` means that count was proved within this model; `candidate` has a
valid solution but didn't prove the minimum within `maxStates` (default
16,000; 1–32,000). `infeasible` means the catalog and stated constraints
did not permit a cover. `inconclusive` means search ran out before finding
one, or an exact independent check could not certify the draft. Inspect
`first` and `stats.ignored`; the first reported cell is not always the only
reason.

Pass any edited draft to `scenicWall.check(brief,spec)`. It reprojects the
resolved boxes from the supplied layout back to the wall's frame, checks
stock and inventory independently, tests depth, heading and edges, then
counts holes and multiply covered cells. It does not trust a cached tile list.
The pose recheck uses a 0.0000001 m numerical tolerance. A prefab export does
not retain the opening or coverage brief.

This only establishes supplied geometric coverage and open modeled space.
There is no proof that the panels render, collide, look seamless or stay
put, or that a route through an opening is traversable. `executed:false`,
`visualConfirmed:null` and `worldClearance:null` are deliberate. The portable
check is `node --test tools/tests/scenic-wall.test.mjs`.
