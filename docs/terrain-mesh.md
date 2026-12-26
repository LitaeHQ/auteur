# Terrain Mesh: export a checked adaptive terrain OBJ

Export a supplied height lattice as an editable surface mesh, keeping holes where the source had no triangle. The tool reduces planar areas and refines curved or rough ones. Unlike an arbitrary low-poly simplifier, it checks the actual stitched triangles against the full piecewise-linear height surface before it returns bytes. Unlike `proxyGlb`, this is a single static terrain sheet with no cameras, animation, textures or game assets.

## Input and workflow

Supply a square height grid with 3, 5, 9, 17 or 33 vertices per side. The ordinary `{origin:[x,y],stepM,heights}` shape is the same as the authored ground grid; rows run in increasing world +Y order and use meters. Known source vertices are finite heights. Unknown points are `null`. The two possible source triangles in each cell split along the lower-left to upper-right diagonal; either triangle is omitted if any of its vertices is unknown. A square 5, 9 or 17 vertex excerpt from `reliefSheet.terrain` can be used directly, with its zeros and nulls unaltered.

```js
const check = terrainMesh.plan({
  terrain: sourceGrid,
  maxErrorM: .025,
  maxWitnessErrorM: .040,
  witnesses: [
    {id: "ridge", xy: [12.4,23.1], heightM: 1.07, role: "refine"},
    {id: "upperCheck", xy: [13.1,24.3], heightM: 1.24, role: "verify"}
  ]
});
if (check.state !== "planned") return check;
return terrainMesh.page(check, {offset: 0, length: 2048});
```

All witness measurements are world XY/meters at distinct **off-lattice** positions; they never replace the source height samples. Optional `role:"refine"` heights can force more resolution in the relevant leaf if the coarse rendering exceeds their tolerance. `role:"verify"` is the default and at least one is required. Verification-only heights can veto delivery, but are never used to change the mesh. Use `toleranceM` on an individual observation to demand a limit stricter than `maxWitnessErrorM`. A held-out point in a hole cannot confirm it. If even the full-resolution grid cannot meet a check, the result stays blocked.

For an actual OBJ file, the portable CLI writes one bounded local spec to a new explicit output file (no overwrite):

```sh
node tools/export/export-terrain-mesh.mjs --spec terrain.json --out terrain.obj
```

Or combine the public MCP pages: decode each `base64` payload separately, append bytes in offset order, and stop at `next:null`. The included SHA-256 covers the **entire** OBJ, not a local header or paraphrased report. Each page requires the original usable plan from the same script. OBJ uses local metric Y-up coordinates `[worldX-originX, worldZ-originZ, -(worldY-originY)]` and includes the original world origin as a header comment and in the plan report. Texture coordinates are included for the authored grid; no texture is assigned.

## What was checked

The quadtree begins with coarse leaves in complete regions and refines whenever the candidate surface exceeds the allowed difference. Neighboring leaves share the same exact grid vertices along their common subdivided boundary. After stitching, the mesh rechecks the exact height difference on every source/mesh triangle intersection: a height difference is affine inside that clipped polygon, so the worst absolute value occurs at one of its vertices. This catches errors along crossed triangle edges that checking only the grid samples would miss. Stitching or a refinement probe may trigger another round. The report distinguishes native source triangles, output triangles, spatial refinement and maximum modeled deviation; processing that exceeds the bounded work budget is refused instead of passing a partial proof.

All limits concern the **supplied** height grid and measured witness inputs. Trimmed holes are not real collision holes, and a passing mesh does not certify performance, materials, physical terrain, live support, safe movement or renderer results. The output says `executed:false`, `visualConfirmed:null` and `worldClearance:null`.

Run `node --test tools/tests/terrain-mesh.test.mjs` to check silhouette holes, uneven refinement and welded seams, analytic planar error, off-lattice refusal and exact public OBJ page hashing with no game traffic.
