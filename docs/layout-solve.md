# Solve a set from zones and blocking rules

Use `layoutSolve` when you know what props should be present and how they
should relate, but not where every pivot should land. Give each movable support
root one or more zones and give the solver hard constraints between named props.
Unlike a fixed placement recipe, it can backtrack when the first fitting mark
leaves nowhere for a second role. It produces another [setLayout](set-layout.md)
spec; it does not place props or send commands to a game.

```js
const set = {
  anchors:{deck:{pos:[10,20,3],yawDeg:90},
    tilted:{from:"deck",offset:[0,0,0],yawDeg:-90}},
  assets:{
    plinth:{source:"model",model:"stand",box:{min:[-.4,-.4,-.1],max:[.4,.4,1]}},
    vase:{source:"estimate",model:"vase",box:{min:[-.05,-.05,-.1],max:[.06,.08,.2]}}
  },
  props:{
    hero:{asset:"plinth",anchor:"deck",offset:[0,0,.1]},
    double:{asset:"plinth",anchor:"deck",offset:[0,0,.1]},
    vase:{asset:"vase",anchor:"tilted",offset:[-.2,.1,0],on:"hero",insetM:.01}
  },
  clearanceM:.1
};
const brief = {
  zones:{row:{anchor:"deck",min:[-2,-1],max:[2,1],points:[[-1,0],[1,0]]}},
  roles:{hero:["row"],double:["row"]},
  rules:[{a:"hero",b:"double",frame:"deck",x:[1,3],y:[-.1,.1],distanceM:[1,3]}]
};
const p = layoutSolve.plan(set,brief);
if (!p.ok) return {state:p.state,first:p.first,stats:p.stats};
const read = layoutSolve.check(p.spec,brief);
const out = setLayout.export(p.spec,{anchor:"deck",allowEstimates:true});
return {state:p.state,placements:p.placements,checks:read.state,parts:out.spec?.parts.length};
```

The two stands start at the same mark. The hero ends up at local `[1,0]`, the
double at `[-1,0]`, and the vase stays above the hero in the same relative
pose despite its different anchor. The layout is rechecked and exports three
parts. The asset names are placeholders for examples, not claims about game
content. An estimated box still needs explicit export consent.

## What you supply

- Zones are local XY rectangles of one named level layout anchor. A zone
  has strictly increasing `min/max` pairs within ±500 m. List 1–96 distinct
  `points` inside it, or use `stepM` (0.01–100 m) to sample the grid from the
  lower bound along both axes. Grid generation does not always hit the
  far boundary. Define up to 12 zones.
- `floorM` is the height relative to that anchor, default 0. The root
  asset's modeled bottom is aligned to this height, not its pivot.
  No terrain was sampled. Give 1–8 distinct `yawDeg` offsets from the
  zone anchor (default `[0]`). The result's `headingDeg` is world yaw.
- The envelope of the whole stack must fit in XY. Roots may move and turn;
  their supported descendants translate and turn with them, preserving
  the authored relationship, and are rechecked by `setLayout`. Only true
  support roots can be listed under `roles` (1–6). All other stacks are
  fixed. Name at least one candidate zone per role. The total number of
  declared role/point/heading choices must not exceed 384.
- For a rule, `a` or `b` may be any prop, including a fixed prop or a
  descendant. `x` and `y` constrain the pivot of **a minus b** in the named
  `frame` (positive X is right, positive Y forward). `distanceM` constrains
  planar pivot distance. Every supplied range is inclusive. A distance-only
  rule has no `frame`. Use up to 24 rules. Relations do not measure box
  gaps; the separate `setLayout` clearance checks those.

## Understand the result

Cost is the sum, over movable roots, of 3D pivot displacement in metres
plus the smallest absolute turn in degrees times `turnWeightMPerDeg`
(default 0.01). A lower cost preserves more of the original arrangement.
Planning does not interpolate between layouts. `maxNodes` limits the
number of attempted partial assignments (default 4096; range 1–8192).

- `optimal`: lowest-cost arrangement within the supplied catalog (not
  continuous space). The whole arrangement was checked again before return.
- `candidate`: a checked arrangement was found; available search budget
  did not prove its cost optimal.
- `infeasible`: exhausted this catalog, or a hard failure such as a
  collision between fixed props rules out every choice. Inspect `first` and
  `stats`; the first recorded conflict is not necessarily the only cause.
- `inconclusive`: no usable arrangement established within the search
  budget. Try fewer candidates, a larger budget, or more appropriate zones.

Call `layoutSolve.check(spec,brief)` after manually editing the result. It
checks complete set clearance, floor height, heading, zone containment and
pivot rules. It does **not** insist on the planning lattice: an off-grid
manual adjustment can still fit. The zones and relationship rules are
not carried into the plain layout or prefab; keep the brief separately.

This is supplied geometry only: no footprint acquisition, slopes, navigation,
weighted realism, live ownership, staging, movement or visual verification.
See `executed:false`, `worldClearance:null`, and `visualConfirmed:null`.
The disconnected check is `node --test tools/tests/layout-solve.test.mjs`.
