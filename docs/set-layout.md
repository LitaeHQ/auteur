# Lay out a static set before building it

Use `setLayout` for scenery: display props, plinths, partitions and deliberate
empty space. Use [blocking](blocking.md) for actors and timed tools for
a changing scene. All three calls here are read-only and can run with the
game closed. The numbers below are a synthetic studio, not spawn coordinates.

```js
const spec = {
  anchors: {
    floor: { pos:[10,20,1], yawDeg:90 },
    showcase: { from:"floor", offset:[2,3,0], yawDeg:30 },
    entrance: { from:"floor", offset:[-3,1,0] }
  },
  assets: {
    plinth: {model:"your_plinth_model", source:"model",
      box:{min:[-0.8,-0.6,-0.1],max:[0.8,0.6,1.1]}},
    vase: {model:"your_vase_model",source:"estimate",
      box:{min:[-0.15,-0.15,-0.05],max:[0.15,0.15,0.4]}},
    backdrop: {source:"placeholder",label:"Backlit paper screen",
      box:{min:[-1,-0.05,0],max:[1,0.05,2.1]}}
  },
  props: {
    base:{asset:"plinth",anchor:"showcase",offset:[0,0,0],scale:1.3},
    urn:{asset:"vase",anchor:"showcase",offset:[0.2,0.1,0],on:"base",insetM:0.1},
    screen:{asset:"backdrop",anchor:"entrance",offset:[0,-2,0]}
  },
  keepOut: {
    passage:{anchor:"floor",offset:[0,0,0],box:{min:[-0.5,-1,0],max:[0.5,1,2.2]}}
  },
  clearanceM:0.15
};
const r = setLayout.plan(spec);
return {state:r.state, marks:r.marks, conflicts:r.conflicts};
```

- Define up to 8 anchors, 32 assets, 32 props and 24 keep-outs. A world
  anchor gives `pos`, or a relative anchor gives `from` and `offset`.
  Offsets are **right, forward, up** in the referenced frame; yaw in degrees
  turns left from north (+Y). Object offsets are relative to their anchor,
  not to the previous object. No pitch, roll, stretch or reflection.
- Boxes use min/max **in model-local metres relative to the pivot**, not world
  AABBs. The pivot need not be centred. Use unscaled local min/max from a
  `spatial.box(obj)` snapshot (no scale option), or supply the numbers yourself.
  A box already scaled by `spatial.box(obj,{scale})` is refused; each prop's
  explicit uniform `scale` is applied once, about the pivot, from 0.01 to 1.99.
  Source `model` means the caller supplied model dimensions; it is **not**
  a verification that a model exists. Source `estimate` flags a modeled
  prop with guessed bounds. A `placeholder` is a shape with no model.
- `on:"base"` aligns the child's bottom to the base's top after scale. Keep
  the child's local Z offset zero. XY still follows the chosen anchor.
  All corners of the child's footprint must fit inside the rotated base
  by `insetM` (default 0). That one top contact is exempt from clearance;
  it can't exempt other props. No gravity, load, surface or balance test.
- A keep-out with `anchor` + `offset` follows the set. One with `pos` is
  fixed in the world. The checks concern the supplied upright rectangular
  solids. A diagonal or vertical separation counts, unlike overlapping
  top-down AABBs. Negative gap is overlap depth along a separating axis;
  `shortM` is how far a pair falls short. `minGapM` excludes deliberate
  support contacts. All conflicts count, even when only the 12 largest
  are printed (support first). A placeholder reserves space too.
- Use `r.marks[name].box` as supplied geometry for `coverage.edit`,
  `dolly.plan` or `sightlines.compare`. Its bounds already include scale.
  Don't run that box through another scale operation. A plan never claims
  to have seen the object, light, glass, clip, room or usable walkway.

## Transfer the same set to a different stage

```js
const r = setLayout.rebase(spec,{anchor:"showcase", at:[30,90,4], yawDeg:5});
if (!r.plan.ok) return r.plan.conflicts;
return {spec:r.spec, anchor:r.plan.anchors.showcase};
```

The chosen anchor is the one whose world pose changes to `at/yawDeg`. All
other anchors co-move, even if they had independent world origins. Relative
keep-outs co-move too. **World-fixed** keep-outs must instead be replaced
with `worldKeepOut:{name:{pos,yawDeg?,box}, ...}`; explicitly pass `{}` only
when no such constraints are being supplied at the destination. The returned
plain `spec` holds no entity handles or carryover claims about clearance.

## Export a prefab input, without starting a build

```js
const out = setLayout.export(spec,{anchor:"floor",name:"gallery",
  omitPlaceholders:true,allowEstimates:true});
return out;  // out.spec, if ready, is the input to prefab.build
```

Choose the root anchor, or the first named anchor by default. Export always
rechecks the whole authored arrangement, including omission geometry. It
rejects geometry conflicts, estimates without opt-in, placeholders without
explicit omission, and modeled props resting on omitted placeholders. A
ready export lists what won't be built. It uses one invisible fixed root,
with every prop's offset and yaw expressed in its frame. Designed contacts
are only the arrangement: the vase does **not** attach to the plinth.
Assets can still fail to stream, attach, scale or look right in the game.
Check the assembly report and fresh pictures separately if you later build it.

Offline checks: `node --test tools/tests/set-layout.test.mjs` uses real MCP
for the new calls and a synthetic addon reply to check the existing prefab
input boundary. Live model, support, path and appearance validation remain
open.
