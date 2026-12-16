# Refit a virtual performance around several protected landmarks

A mirrored take can use correct bind axes and still miss a prop handle
because the opposite arm is longer. `posePins` starts from the authored
root and local rotations, solves the allowed joint corrections, then
checks the pose rebuilt from its portable export. The shoulder, elbow
and wrist are solved **together**. A position pin and a palm direction
pin can both bind the same joint at the same key.

```js
const axis=[0,0,1];
const rig={
  root:{parent:null},
  shoulder:{parent:'root',offset:[0,0,0],axes:[{axis,minDeg:-100,maxDeg:100}]},
  elbow:{parent:'shoulder',offset:[.4,0,0],
         axes:[{axis,minDeg:0,maxDeg:145,preferDeg:20}]},
  hand:{parent:'elbow',offset:[.35,0,0],axes:[{axis,minDeg:-160,maxDeg:160}]}
};
const pins=position=>[
  {id:'mark',joint:'hand',position,positionM:.004},
  {id:'palm',joint:'hand',toward:[0,1,0],angleDeg:1}
];
const p=posePins.rehearse({rig,frames:[
  {atS:0,root:[0,0,0],pins:pins([.58,.2,0])},
  {atS:1,root:[0,0,0],pins:pins([.50,.27,0])}
]});
return p.state==='planned'?posePins.keys(p):posePins.at(p,1);
```

In that invented rig the palm direction isn't inferred from the wrist
point. It is an independent hard target. If the end position lies
beyond the arm's maximum span, changing preference weights won't
manufacture a pass. Inspect the offending pin, choose an intentional
new mark and rerun only its authored inputs:

```js
const corrected=posePins.retry(p,1,{pins:pins([.53,.22,0])});
return corrected.state==='planned'?posePins.keys(corrected):posePins.at(corrected,1);
```

`retry` rebuilds the whole acceptance gate with warm starts; the
other keys' authored requirements don't loosen, and the original
receipt remains unchanged.

## Reuse a mirrored or existing authored scene

Use [`rigMirror`](rig-mirror.md) or another supplied keyed rig as
the starting pose. If a RigMirror take returns `needs-retarget`,
`rigMirror.at(mirror,index)` still exposes each
`expectedMirroredPosition` and `localDeltaXYZW`. Copy the desired
positions into explicit `pins`, use the mirrored local deltas as
`rotations` and the mirrored root as `root`, and add only the allowed
correction axes on relevant joints. A pin never comes from a claim
about a live game read; supplied authored world targets are the source.
`posePins.keys` returns the neutral `rig` and the accepted root/local
rotation frames in the same convention as RigMirror input.

## Inputs and proof limits

- `rig` needs 2–18 named joints with one `parent:null` root,
  bind `offset` for each nonroot, and optional unit XYZW `restQuat`.
  Add up to three ordered `{axis,minDeg,maxDeg,preferDeg?}`
  `axes` per joint (24 total). Corrections are applied after the
  authored local delta, not instead of it. A joint without axes
  retains its base local delta.
- Give 1–12 ordered `frames` with `atS`, world XYZ `root`,
  `rotations` (sparse authored local deltas; missing is identity),
  and up to 14 named `pins`. Optional `rootBounds:{min,max}`
  permits constrained movement around that key's root.
- A pin names a `joint` and optional joint-local `offset`. Use
  `position:[x,y,z]` and `positionM` for a world point constraint,
  or `toward:[x,y,z]`, `localDirection` (default +X) and
  `angleDeg` for a direction cone. A pin can use both. Moderating
  `weight` and `directionScaleM` influences the numerical search;
  it does not waive any individual tolerance.
- The bounded iterative solver uses an analytic kinematic Jacobian,
  damping, projected control ranges, multiple starts and previous
  keys as warm seeds. A target past the declared chain span can
  be `blocked`. An unmet pose within the analytic bound is
  `needs-refit`, not proof that no allowed pose could exist. Use
  `posePins.at` to see per-pin residuals and near-limit controls.
- Only a rehearsal with every key accepted can export. Supply
  `fromIndex` and `limit` to page `posePins.keys`; preserve the
  source ordering and key times. Forward kinematics on exported
  keys is checked, not the motion between them.

No authored axis is inferred from anatomy or the game. There is
no force, grasp, interpolation guarantee, mesh collision, live
pose binding or visual acceptance. Use a separate rehearsal to
validate the transitions and rendered take.
