# Fit alternate stock to authored scenic marks

Use `scenicReplace` when a draft was built around one supplied stock shape
but you have several possible replacements. It compares geometry after scale,
rotation and pivot alignment, checks the entire set, and can save the
closest dimensionally valid combination. This does **not** locate or replace
an existing game object, inspect textures, or certify an equivalent rendering.

```js
const s = {
  anchors:{deck:{pos:[10,20,3],yawDeg:90}},
  assets:{base:{model:"platform",source:"model",box:{min:[-.5,-.4,0],max:[.5,.4,1]}}},
  props:{
    left:{asset:"base",anchor:"deck",offset:[-1.2,0,0]},
    right:{asset:"base",anchor:"deck",offset:[1.2,0,0]}
  }
};
const brief = {
  stock:{
    shared:{model:"other_platform",source:"model",box:{min:[-.5,-.4,0],max:[.5,.4,1]},limit:1},
    narrow:{model:"narrow_platform",source:"model",box:{min:[-.45,-.4,0],max:[.45,.4,1]}}
  },
  roles:{
    left:{choices:[{asset:"shared"},{asset:"narrow"}]},
    right:{choices:[{asset:"shared"}]}
  }
};
const p = scenicReplace.plan(s,brief);
if (!p.ok) return {state:p.state,first:p.first,stats:p.stats};
const rechecked = scenicReplace.check(s,brief,p.spec);
const prefab = setLayout.export(p.spec,{anchor:"deck"});
return {selected:rechecked.roles,used:rechecked.inventory,parts:prefab.spec?.parts.length};
```

The left stand can use either alternate, but the right needs the only
available `shared` stand. The solver tries the combos instead of exhausting
shared stock on the first role. The model strings and dimensions are
synthetic examples.

## Control what is allowed to change

- Start from a [setLayout](set-layout.md) spec. Name up to four existing
  props under `roles` and supply 1–12 bounded choices per role. Each choice
  is `{asset,scale?,yawDeg?}`. Yaw is relative to that prop’s authored yaw;
  scale defaults to 1 (not the old scale). Only values explicitly listed
  are eligible. Original assets are never renamed or edited.
- Define alternate `stock` with 1–16 new names, each using an **unscaled
  model-local box**, model string and `source:"model"` or `"estimate"`.
  One `limit` applies to every use of a stock name across all scales and
  orientations (default 32). The combined asset map still has the
  standard set layout limit.
- Each role can set `align:[x,y,z]`, where one item is `"min"`,
  `"center"` or `"max"`. Default is center/center/min. Alignment uses
  the original role's axes and the alternate's projected extrema in those
  axes. This aligns modeled faces despite displaced pivots. A mounted
  replacement keeps its existing `on` relation and its final Z is
  recalculated from the support; its fit is measured **after** that.
- Unselected authorship, anchors, attachments, static clearance and
  keep-outs cannot be changed by this patch. An untargeted prop physically
  modeled as following a replaced support can otherwise change height
  when it is resolved. `followerTolM` (default 0.001) bounds that shift;
  any nonzero measured change is reported. Use top alignment for a
  taller plinth when you need its supported prop to keep its old height,
  provided the new bottom still clears the set.
- A role must meet minimum **intersection over union** of the two supplied
  upright box volumes and stay below the maximum drift across all six
  projected faces. Defaults are `minIoU:0.7` and
  `maxFaceDriftM:0.3`, overridable per role. IoU uses the intersection of
  the actual oriented XY footprints multiplied by Z overlap, not the
  overlap of axis-aligned outlines. Face drift measures expansion or
  recession along the original frame, not texture or mesh similarity.

## Read the result before using it

`planned` finishes the finite candidate catalog and chooses the lowest
sum of `1 − IoU + 0.1 × face drift in metres`. `candidate` has an audited
solution but hit `maxChecks` (default 1024, range 1–2048).
`blocked` means the supplied catalog yielded no valid choice;
`inconclusive` means search ran out before an acceptable choice was
established. `first` is one rejection, not the explanation for every choice.

`scenicReplace.check(original,brief,proposed)` reconstructs the eligible
substitutions, checks no other part of the layout was edited, reruns
clearance and the follower tolerance, and recalculates overlap. It does not
trust a saved score. A plain prefab export describes the entire destination
set, **not** a command to delete or replace already staged entities. The
library still needs real model and appearance validation later. Estimate
consent for prefab export remains separate.

This is supplied geometry: `executed:false`, `visualConfirmed:null` and
`worldClearance:null`. The portable test is
`node --test tools/tests/scenic-replace.test.mjs`.
