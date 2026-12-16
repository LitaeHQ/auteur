# Rehearse a display piece across more than one plinth

`scenicRest` is an offline geometry check for **fictional scenery**.
It covers designs such as a display top that spans two modeled bases, where a
single `setLayout.on` parent would not describe the arrangement. It never
resolves game model data, mutates a set, attaches the piece, or predicts
whether it will stand up in real life or in game physics.

```js
const set = {
  anchors:{deck:{pos:[10,20,3],yawDeg:35}},
  assets:{
    base:{model:"plinth",source:"model",box:{min:[-.4,-.4,0],max:[.4,.4,1]}}
  },
  props:{
    left:{asset:"base",anchor:"deck",offset:[-1,0,0]},
    right:{asset:"base",anchor:"deck",offset:[1,0,0]}
  }
};
const brief = {
  anchor:"deck", supports:["left","right"],
  piece:{name:"display",assetName:"artistStock",model:"artwork",source:"model",
    box:{min:[-1.6,-.3,-.05],max:[1.6,.3,.2]},balance:[0,0]},
  poses:[{at:[0,0]},{at:[.6,0]}],
};
const p = scenicRest.plan(set,brief);
if (!p.ok) return {state:p.state,first:p.first,tried:p.tried};
const audit = scenicRest.check(p.spec,brief);
const addOnly = setLayout.export(p.pieceSpec,{anchor:"deck"});
return {pose:p.selection.pose,contacts:audit.supportCount,marginM:audit.balanceMarginM,
  addedParts:addOnly.spec?.parts.length};
```

The example finds two authored contact patches with a marked point 0.30 m
inside their combined convex footprint. The part selected for export is the
display alone. The stock names and measurements are synthetic examples.
An empty region between the patches can be inside their convex hull: that
does **not** make the region a modeled contact or a traversable surface.

## Supply in the brief

- A valid upright [set layout](set-layout.md) and its named analysis
  `anchor`. Use `clearanceM:0` or leave that field out: nonzero automatic
  clearance would forbid deliberately coincident faces and is not
  silently removed. Exact supplied-box overlaps and all declared
  keep-outs still block planning. Include unsupplied scenery as props or
  keep-outs before relying on the draft.
- Between one and eight distinct `supports` already named in the layout.
  Their modeled top faces are the only contact candidates. Other objects
  can still block a pose. `minSupports` defaults to 2; explicitly set 1
  when rehearsing an isolated base.
- A `piece` with **fresh** `name` and `assetName`, a model or estimate
  source, an **unscaled stock box** and optional uniform `scale` from
  0.01 to 1.99. The required `balance:[x,y]` is a marked point in that
  asset's unscaled local plane, not a center of mass inferred from the
  box. It follows the stock pivot, scale, and heading.
- For planning, 1–64 explicit local pivot positions `{at:[x,y],yawDeg?}`,
  with XY in the anchor's right/forward frame (metres). Relative yaw
  defaults to 0. The proposed bottom height is one of the declared
  support tops; the pivot may be above or below that bottom.
- `contactBandM` (0–0.02, default 0.001) is the biggest modeled vertical
  gap that may count in this near-contact approximation. Inspect
  `contacts[].gapM`; a positive gap remains a gap. Face penetration
  is not counted. `minAreaM2` (default 0.02) sets how large each XY
  intersection must be to count. Coincident contact areas from separate
  supports are rejected as ambiguous.

## Read and recheck the draft

`scenicRest.plan` chooses the screened candidate with the largest signed
distance from the marked point to the nearest convex footprint edge.
The candidate must clear `insetM` (default 0.05). Use a negative reported
distance on a blocked check to see that the point is outside; the distance
is measured to the most violated edge line, not necessarily the nearest
finite polygon edge segment. Choices tie in supplied pose/support order.
The solver tries no poses outside that catalog.

The result includes a combined static `spec` and a separate `pieceSpec`
containing **only** the proposed new piece, so exporting it doesn't recreate
the plinths. Neither spec grants a runtime action or attaches the piece.
Run `scenicRest.check(editedSpec,brief)` after editing or rotating the combined
layout. It uses actual supplied pose and box data and does not require the
original candidates; add-only geometry no longer contains enough information
to check the supports.

This is a fictional proxy check. Independent surface shape, mass distribution,
friction, flex, stability under acceleration, attachment, stability in a
running game, and rendering are not evaluated. See `executed:false`,
`visualConfirmed:null` and `worldClearance:null`. The portable test is
`node --test tools/tests/scenic-rest.test.mjs`.
