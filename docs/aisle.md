# Leave room for a moving cast or cart

Use `aisle` for a **flat** stage and a rectangular envelope that translates
without rotating. The set may be unfamiliar: supply a [setLayout](set-layout.md)
spec, an anchor-relative floor rectangle, two marks and the space to reserve.
The planner does not use a game, ask for models or move anything.

```js
const s = {
  anchors: {deck:{pos:[10,20,3],yawDeg:30},rackFrame:{from:"deck",offset:[0,0,0],yawDeg:-90}},
  assets: {
    shelf:{model:"shelf",source:"model",box:{min:[-.25,-1.5,0],max:[.25,1.5,1.2]}},
    vase:{model:"vase",source:"estimate",box:{min:[-.1,-.1,-.05],max:[.1,.1,.35]}}
  },
  props: {
    shelf:{asset:"shelf",anchor:"deck",offset:[0,0,0]},
    vase:{asset:"vase",anchor:"rackFrame",offset:[0,0,0],on:"shelf",insetM:.01}
  }
};
const t = {anchor:"deck", floor:{min:[-4,-2],max:[4,2]},
  from:[-3,0], to:[3,0], widthM:.8, lengthM:.6, heightM:1.9};

const direct = aisle.check(s,t,[t.from,t.to]);
const initial = aisle.plan(s,t);
const fix = aisle.refit(s,t,[{shelf:[0,.49]},{shelf:[0,.1]},{shelf:[0,.45]}]);
if (!fix.ok) return fix.attempts;
const recheck = aisle.check(fix.spec,t,fix.route.path);
const original = aisle.check(s,t,fix.route.path);
return {first:direct.failure, initial:initial.state, choice:fix.choice,
  moved:fix.moves, path:fix.route.path, rechecked:recheck.state, original:original.state};
```

The straight move crosses the shelf even though both endpoints are clear.
No detour was found in the initial arrangement. Of the proposed moves, a
10 cm shift leaves too little room, a 45 cm shift permits a detour and the
49 cm alternative costs more. The winning choice is index 2. The vase
follows the shelf even though it uses a different frame. Reusing the new
path on the old spec is blocked. These asset names are examples, not claims
about game content.

## What is checked

- All XY pairs are in the named anchor's right/forward frame, metres, ±500.
  The anchor's Z is the floor. `from`, `to` and every `path` waypoint are
  **centres at the bottom** of the envelope. `worldPath` is the world XYZ
  equivalent. Width runs along local X, length along Y. All three dimensions
  are 0.01–50 m. Heading stays at the anchor yaw throughout, **not** along
  each segment. Use a circumscribing square if orientation is unknown.
- The floor rectangle constrains the whole moving envelope, not just its
  centre. `marginM` (0–10 m, default 0.1) adds padding on each horizontal
  side and above. An extra 0.00001 m guard keeps tangencies away from
  actual contact (numerical tolerance 0.00000001 m). Geometry ending at or
  below the floor is ignored for traversal. `layout.clearanceM` is a
  separate static layout constraint, not a substitute for `marginM`.
- Props (including estimates and placeholders), absolute keep-outs and
  anchored keep-outs are solids. A keep-out named “passage” **also** blocks
  travel. Model a region reserved for these travelers with `floor`, not a
  keep-out. Include independent obstructions explicitly. Floor support
  and occupancy in unsupplied space are not inferred.
- `aisle.check(s,t,path)` checks 2–96 ordered local XY points with both exact
  endpoints. Each leg is tested continuously by clipping its centre line
  against upright box footprints expanded by the moving rectangle. A
  blocking `failure.leg` is zero-based; `span` is the fractional interval
  along that leg from 0 to 1. Check again against any changed layout.
- `aisle.plan(s,t)` tries the straight segment, then a shortest path through
  a finite visibility graph of expanded obstacle vertices and inset floor
  corners. `blocked` reports a concrete violation such as an occupied
  endpoint or invalid static fit. `inconclusive` means no route was found
  within the search and output limits; it does not prove impossibility.
  Return compact fields from large results to avoid MCP text clipping.

## Recover a layout rather than moving through an obstruction

`aisle.refit(s,t,alternatives)` prioritizes the unchanged layout. Supply
1–8 alternatives; each maps 1–4 top-level prop names to allowed nonzero
`[dx,dy]` shifts in the travel anchor frame, each component within ±50 m.
It tries the lowest total root displacement first, ties by input order. All
supported descendants move with their root; every moved footprint must fit
the floor, and the entire set, supports, clearances and new route are
rechecked. Existing anchors, unrelated props and keep-outs stay fixed.
An unchanged result has `choice:null`; failed searches have `spec:null`.
The original is never edited. Use a successful `fix.spec` as a plain
`setLayout` input; a later prefab export does not retain travel constraints.

This is a destination layout, **not** a swept path for moving the scenery
between arrangements. It does not check turns, slope, navigation meshes,
actual cast extent, real-world clearance or what appears on screen.
`executed:false`, `visualConfirmed:null` and `worldClearance:null` are
intentional. The disconnected checks run with
`node --test tools/tests/aisle.test.mjs`.
