# Lay out a repeated scenic row or closed ring

Use `scenicRow` to arrange mixed upright scenery along a level polyline:
an exhibit line, a run of flats interrupted around a door, or a closed ring
of alternating posts. Give it supplied model boxes, an ordered pattern,
and the arc intervals where scenery may go. Auteur considers measured part
lengths, repeat counts and several spacing phases before checking the
whole layout. Nothing is spawned or moved.

```js
const q = {
  frame:{pos:[10,20,3],yawDeg:30}, path:[[0,0],[4,0],[4,3]],
  stock:{
    post:{model:"post",source:"model",box:{min:[-.1,-.15,0],max:[.1,.15,1]}},
    rail:{model:"rail",source:"model",box:{min:[-.1,-.35,0],max:[.1,.35,1]}}
  },
  pattern:["post","rail"],
  runs:[{fromM:0,toM:3,repeats:[1,2]},{fromM:4.7,toM:7,repeats:[1,2]}],
  protected:[{fromM:3,toM:4.7,halfWidthM:.25,heightM:2}]
};
const p = scenicRow.plan(q);
if (!p.ok) return {state:p.state,first:p.first,stats:p.stats};
const rechecked = scenicRow.check(q,p.spec);
const prefab = setLayout.export(p.spec,{anchor:"rowFrame"});
return {state:p.state,partCount:prefab.spec?.parts.length,
  placedPerRun:rechecked.runs.map(r=>r.count),protectedMasks:rechecked.protectedMasks};
```

This example places four pieces before the bend and two after it. The
protected corner becomes two keep-out boxes, one for each segment.
The sample asset names and coordinates are synthetic.

## Supply geometry and define each run

- The path uses local XY metres in `frame` (0.05 m minimum adjacent
  spacing, up to 24 vertices). Its lengths are straight-line arc distances,
  not world X or Y. With `closed:true`, the closing segment is implicit;
  do not repeat the first vertex. A single run covering the entire loop
  checks the last-first gap too. If a length is not obvious, sum the
  lengths of the supplied segments.
- Each `stock` entry supplies a non-scaled local box, local model name,
  and source `model` or `estimate`. A `scale` (0.01–1.99) and a relative
  `yawDeg` are optional. Local +Y follows the segment with yaw zero.
  The tool measures the rotated full projected length, compensating for
  both off-centre pivots and sideways asset orientation. Parts have
  modeled bottoms on the frame's floor and can't straddle a bend.
- `pattern` lists 1–8 stock names in sequence. Each of 1–8 non-overlapping
  `runs` picks a complete number of repeats `[min,max]` within its
  increasing `fromM/toM` interval. Each run restarts the pattern.
  Optional `lateralM` shifts box centres to the right of that segment,
  and `edgeM` reserves each end of an open run (default 0, not used
  for a single full closed ring). All runs share a 32-part cap.
- `gapM` is the minimum projected gap along each run (default 0.15 m).
  `preferGapM` biases candidate spacing, not the physical clearance.
  `clearanceM` is the separate whole-layout box clearance; folded tracks
  can hit even when arc stations are far apart. Read these checks
  separately. `minBoxGapM` includes other panels and keep-outs.
- Empty run intervals alone are not transverse clearance. To explicitly
  reserve open space, supply up to eight `protected` intervals, each
  with positive `halfWidthM` and `heightM`. Their closed boxes use
  individual segment frames, with up to 24 masks after splitting.
  Both approaches to a bend are covered by their own segment mask.
  This does not infer a walkable path or protect unmodeled nearby space.

## Read and recheck the draft

`planned` means the finite repeat/gap/phase search completed. It chooses
the most parts, breaking ties by total deviation from preferred gap. It
tries the preference, minimum, maximum and a midpoint where applicable,
with a bounded set of phase offsets. It does not claim optimal placement
in continuous space. `candidate` reports a checked incumbent after the
`maxChecks` bound (default 1024, range 1–2048); `inconclusive` reports an
unresolved search or recheck. `blocked` means these supplied options did
not produce a layout, not that no curved pattern is possible.

`scenicRow.check(requirement,spec)` reconstructs each named panel's actual
projected station from the supplied layout. It checks full stock dimensions,
the tangent, sequence, width, gaps and regenerated protection masks. An
ambiguous repeated track is not accepted. The names `run1p1`, `run1p2`
and so on identify stable pattern slots; renaming or swapping them can
invalidate the check. A plain prefab does not retain the corridor rule;
keep the brief for later rechecks. None of these calls verify loaded meshes,
collision, level surfaces, live placement, or what appears on camera.

The evidence reports `executed:false`, `visualConfirmed:null` and
`worldClearance:null`. The portable test is
`node --test tools/tests/scenic-row.test.mjs`.
