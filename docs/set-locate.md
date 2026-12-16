
# Find a known scenery motif in unlabeled supplied marks

You know how an authored arch, side panel and plinth are arranged, but
a set drawing only labels them “row 11” and “row 17.” Use `setLocate`
to search for the layout's anchor without pre-pairing individual
landmarks. Unlike [stageMatch](stage-match.md), it discovers those
correspondences. Unlike [setModule](set-module.md), it does not start
with a known destination anchor. All rows here are invented.

In this example every proxy is the same stock model. A separate seal
mark must agree without being used to fit the anchor. The unmatched
row need not be an object from the pattern.

```js
const box={min:[-.09,-.08,0],max:[.11,.1,.4]};
const s={
  anchors:{deck:{pos:[0,0,0]}},
  assets:{stock:{model:"ceramic",source:"model",box}},
  props:{
    west:{asset:"stock",anchor:"deck",offset:[0,0,0]},
    east:{asset:"stock",anchor:"deck",offset:[2,0,0]},
    north:{asset:"stock",anchor:"deck",offset:[0,1.3,0]},
    seal:{asset:"stock",anchor:"deck",offset:[2.4,1.7,.32]}
  }
};
const b={anchor:"deck",fit:["west","east","north"],witness:["seal"]};
const q={sample:"rehearsal",rows:[
  {id:"row-17",pos:[30,22,4]},
  {id:"row-05",pos:[28.3,22.4,4.32]},
  {id:"row-04",pos:[30,20,4]},
  {id:"extra",pos:[21,13,4]},
  {id:"row-11",pos:[28.7,20,4]}
].map(row=>({...row,model:"ceramic",box,yawDeg:90,scale:1}))};
const p=setLocate.plan(s,b,q);
if(p.state!=="matched")return p;
const r=setLocate.rebase(s,b,q,{worldKeepOut:{}});
return {match:p.match,draft:r.state};
```

The unique supplied anchor is `[30,20,4]` at 90°. The withheld role
corresponds to `row-05`. Add another complete copy with fresh row IDs
and the result is `ambiguous`, even if one copy fits slightly better.
Nothing asserts that any row came from a live scene.

## Supply model metadata and geometry honestly

- Start from a clear [setLayout](set-layout.md) and choose a named
  `anchor`. Use 3–8 unique authored `fit` roles spread horizontally
  and 1–4 separate `witness` roles. All need explicit `source:"model"`
  geometry. Other scenery in the authored layout may still be estimated
  or a placeholder. No scale fit, mirroring, pitch or roll is supported.
- Supply a single `sample` label and up to 64 rows. A row is
  `{id,model,box:{min,max},pos,yawDeg,scale}`. The ID is your sample
  label for this row, **not** a game handle or proof of its source.
  IDs are unique ignoring case. Models use names or canonicalizable
  hexadecimal hashes. A row supplies unscaled local min/max around
  the pivot, the world XYZ pivot, yaw in degrees and uniform scale.
  Don't substitute image rectangles, world bounding boxes, requested
  scale, or incomplete pose data for the required values.
- Match candidates by model key, unscaled min/max and uniform scale
  first, then pivot and orientation. Heading is compared modulo 360°
  by default. You may declare `yawPeriodDeg:{role:180}` or 90° for
  genuinely symmetric stock. The planner will **not** infer symmetry
  from a round or square box or certify that the texture is symmetric.
- Optional `limits` are maximum fitting error `fitM` (.06 m), withheld
  error `witnessM` (.09 m), heading error `yawDeg` (5°), absolute
  uniform `scale` difference (.035), and per-bound-coordinate difference
  `boxM` (.015 m). A fitting triangle must have width at least
  max(.20 m, 4 × fit tolerance) and a baseline of at least max(.65 m,
  6 × fit tolerance). Withheld marks must be horizontally separated
  from each fitting and earlier withheld mark by at least max(.15 m,
  2 × witness tolerance). Looser tolerance does not fix a weak pattern.

## Read the result before moving the author layout

The search uses feasible stock and a well-separated fitting pair to
propose possibilities, not to choose the nearest row. Position
uncertainty bounds the seed's angular error; the remaining possibilities
are examined as different one-to-one assignments. The solver fits one
proper least-squares yaw and translation using only fitting pivots.
Each returned training role must pass its individual limits, and
distinct, unused witness rows must pass against that **unchanged** pose.
The witnesses are withheld correspondences in one supplied sample, not
an independent camera or authenticated readback.

- **`matched`** means exactly one accepted correspondence in the
  supplied rows and the search finished. It reports the destination
  anchor, fit and witness row labels and separate residuals. Use an
  independent readback if such a match is consequential.
- **`ambiguous`** means at least two accepted mappings, including
  different assignments to the same apparent spot. It shows examples
  but supplies no selected match. A better residual never breaks a tie
  between acceptable correspondences.
- **`inconclusive`** means unexamined possibilities remain because
  of the `maxWork` cap (default 8192; range 1–50000). It can report
  one tentative acceptance but never supplies it as a usable anchor.
  **`notLocated`** means no accepted mapping in this sample under the
  stated fitting model and limits. It does not show the scene is absent
  or that rows were complete.

`setLocate.rebase` reruns the search and moves the whole author layout,
including unrelated draft parts and relative reserves, as a new plain
layout after a unique match. Replace any world-fixed source keep-outs
with newly supplied `worldKeepOut` (explicitly `{}` only if you mean
none). Ordinary `setLayout` geometry then checks that draft. This
does not test the arrangement against every surveyed row, identify
objects to edit, or authorize building duplicates over the observed
motif. Use the resulting frame for measurements or additional authoring
and keep actual live identities and occupancy separate.

`node --test tools/tests/set-locate.test.mjs` covers a noisy
exhaustive-oracle check, a second copy, independent witness gates,
explicit symmetry, search exhaustion, destination conflicts and the
public disconnected MCP path. No actual identity, availability, camera
appearance, live clearance, or execution is implied.
