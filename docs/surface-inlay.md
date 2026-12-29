
# Carry a virtual finish across a folded set

Use `surfaceInlay` when a patterned scenic finish must line up across
panels, turn a modeled corner, or continue around cutouts. It works
over supplied polygons rather than rectangular stock pieces or one
projected camera view. It finds the actual cut islands in the pattern
plane, preserving genuine holes and distinguishing one oddly shaped
piece from several disconnected ones. This is a fictional finish
draft, not installation or cutting guidance.

In this setup a vertical riser and a horizontal deck share an edge
at world Y=0, Z=0. Their common unfolded surface uses the same
two-colour pattern without re-starting it at the seam.

```js
const b={
  faces:{
    riser:{
      outer:[[0,0],[2,0],[2,1.3],[0,1.3]],
      holes:[[[.7,.45],[1.3,.45],[1.3,.95],[.7,.95]]],
      frame:{pos:[0,0,0],rotDeg:[90,0,0]}
    },
    deck:{outer:[[0,-1],[2,-1],[2,0],[0,0]],frame:{pos:[0,0,0]}}
  },
  seams:{fold:{a:{face:"riser",edge:0},b:{face:"deck",edge:2}}},
  pattern:{
    tile:[.5,.4],joint:[.02,.02],
    palette:{warm:"#B47858",sand:"#C6B893"},
    motif:[["warm","sand"],["sand","warm"]]
  },
  phases:{unfold:[0,.15]},
  limits:{strict:false}
};
const p=surfaceInlay.plan(b);
if(p.state!=="planned")return p;
const a=surfaceInlay.check(b,p.draft);
const v=surfaceInlay.pieces(p,{face:"riser",limit:1});
const sheet=surfaceInlay.svg(p);
return {phase:p.draft.phase,check:a.state,shared:p.totals.sharedPatternCells,
  piece:v.pieces[0].id,editableSvg:sheet.svg.startsWith("<svg")};
```

All geometry in this example is invented. Opposite sides of a
pattern cell on different faces may share its colour and grid
location while still being separate planar pieces.

## Supply coherent outlines and seams

- Give 1–6 named `faces`. Each needs a simple ordered
  `outer:[[u,v],...]`, with up to 28 vertices in local metres.
  It may be concave and it may have up to six simple `holes`,
  each strictly inside and disjoint. Don't repeat the first vertex,
  include collinear successive vertices, or allow outlines to touch
  or cross. A missing hole is not inferred.
- Each face's optional `frame:{pos,rotDeg}` maps the right/forward
  plane to world XYZ (default XY). Its optional
  `uv:{origin:[u,v],yawDeg}` rotates and translates that local
  face into a common unfolded **pattern** plane (default unchanged).
  World and pattern orientations are separate. No stretch or skew
  is used. Unfolded face interiors must not overlap.
- A named `seam:{a:{face,edge},b:{face,edge}}` declares two complete
  boundary edges, with `edge` the zero-based original start
  vertex of an outer edge. The tool matches the endpoints either
  way around, checks physical coincidence inside `seamTolM`
  (.001 m default, only within the model), and requires their
  corresponding unfolded endpoints to agree to about 2 × 10⁻⁷ m.
  The faces must unfold on opposite sides, not stack in the same
  atlas space. A seam cannot be silently re-used on a third face.
- `pattern.tile:[width,height]` plus optional
  `joint:[horizontal,vertical]` sets the lattice pitch. A
  rectangular `motif` grid repeats named `palette` colours
  (`#RRGGBB`). Optional `rowOffsets` supplies repeating
  fractions of a horizontal pitch, e.g. `[0,.5]` for running bond.
  Row and colour repetition also work for negative pattern indices.
  Each of 1–8 named `phases` gives a shared pattern origin shift
  `[u,v]`, affecting every face together.

## Read and export the cut geometry

The planner clips true convex portions of each face and removes the
hole regions before counting material. Within one face and one tile
cell, pieces that share a nonzero edge join into a connected island.
Point contact does not join disconnected pieces. Triangulation
fragments inside one island are not separate cuts, seams or waste.
`negativeSpaceM2` is the part of the modeled finish surface not
covered by material, including deliberate joints; excluded holes
are not counted in the finish surface at all.

`limits.minPieceAreaM2` (.008 m² default) and `minWidthM` (.035 m)
flag slivers using each island's area and shorter pattern-axis
bounding span. This span does not certify every local neck
or acute corner. The planner minimizes sliver count, then number of
cut islands, then maximizes the material area. `strict:true`
(default) refuses a winning phase that has any slivers.
`strict:false` keeps those flags but permits the virtual draft.
The search only compares offered phases; it is not automatic nesting
or cutting-stock optimization. A per-phase tile-cell cap (`maxCells`, default 600)
or island cap (`maxPieces`, default 1600) can make a result inconclusive, or leave
`objectiveProven:false` if another complete phase still passes.

`surfaceInlay.check` recompiles a stored `{phase}` against the
current brief. `pieces` requires the original successful result
within a script, pages by `face,from,limit`, and returns both UV
and world-space vertices for every convex fragment of each cut
island. `svg` makes an editable unfolded vector draft with hole
outlines, material colours and optional seam marks. For an actual
local vector file from a JSON copy of the brief:

```sh
node tools/export/export-surface-inlay.mjs brief.json new-finish.svg
```

The exporter refuses to overwrite an existing destination. No game
assets, texture application, actual surface measurements, physical
installation, real material waste/yield, collision, or rendered
appearance are verified. Test the positive and negative geometric
cases and public disconnected workflow with
`node --test tools/tests/surface-inlay.test.mjs`.
