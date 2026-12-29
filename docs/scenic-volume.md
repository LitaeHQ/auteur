# Scenic Volume: from authored 3D masses to editable set geometry

Use Scenic Volume when an agent needs a virtual model of a new set, not just positioned stock items. Combine several solid blocks into one continuous mass; carve out a hall, a stair volume, a lightwell, or a blind recess. Export a watertight OBJ and orthographic SVG sections from the same material boundary. Keep this separate from [Scenic Wall](scenic-wall.md) (stock panels), [Room Map](room-map.md) (planar topology and its own route rules), and [Scenic Reveal](scenic-reveal.md) (shaped trim and fitted opening profiles).

## Draw, challenge, deliver

Author positive boxes in the shared fictional scene frame, then author cutters. All are world-axis-aligned with integer millimetre boundaries and +Z up. The result is the union of all solids minus the union of all cutters, regularized to closed material surfaces. A fully shared solid face is an ordinary join; an edge-only or vertex-only weld is not. Deliberately separate objects need a positive gap (or an actual joining volume). Face-connected air reaching outside is reported differently from a sealed pocket; that does not make the air volume traversable by a sized object.

Here is a complete brief JSON. It defines a shell, a hall and its mouth, an intentionally sealed pocket, and two independent questions about room and portal rather than deriving them from the drawing:

    {
      "spec": {
        "name": "LanternWing",
        "solids": [{"id":"shell","minMm":[0,0,0],"maxMm":[4000,3000,3500]}],
        "subtract": [
          {"id":"hall","minMm":[500,500,250],"maxMm":[3500,2500,3000]},
          {"id":"entry","minMm":[1500,-100,250],"maxMm":[2500,600,2450]},
          {"id":"well","minMm":[600,750,3150],"maxMm":[1000,1300,3350]}
        ],
        "sections":[{"id":"entry_cut","axis":"x","atMm":2000,"side":"positive"}]
      },
      "witnesses":[
        {"id":"passage","gaugeMm":{"minMm":[1650,-200,350],"maxMm":[2350,800,2300]},"expect":"clear"},
        {"id":"sealed_pocket","pointMm":[800,1050,3200],"expect":"enclosed_void"}
      ]
    }

* Call through public MCP help and run: **scenicVolume.plan(spec,{witnesses})**. An **authored** result means the mesh is manifold and all supplied witnesses agree; **not_supplied** means there were none. A positive authored result is not live or independently observed unless the supplied probes were actually collected independently; to test an overlooked recess, give a separate gauge crossing its full proposed depth, not merely a point at its mouth.
* **scenicVolume.page(plan,{id:"mesh",offset:0,length:4608})** returns a base64 window; repeat with its exact next offset, concatenate decoded bytes, and check the returned SHA-256. Use a section ID instead of mesh for an SVG. Keep the original in that same run; use the CLI for normal whole files. **scenicVolume.check(spec,manifest,{witnesses})** separately rebuilds exact bytes, verifies the source/asset pins, and applies new witnesses without reauthoring.
* The matching file workflow is **node tools/export/export-scenic-volume.mjs plan brief.json review-output**, followed by **node tools/export/export-scenic-volume.mjs check brief.json review-output**. The folder must be fresh for export. It contains mesh.obj, manifest.json, and one section-ID.svg per plane. Check verifies actual bytes, rejects extra or missing files, and never rewrites the export. Open the mesh in an OBJ-capable editor as metres, +Y forward/+Z up. The mesh contains ordinary welded quad boundaries, not instructions to execute or apply anything.
* A point reports solid, exterior_void, enclosed_void, or boundary. A gauge checks the whole closed axis-aligned rectangular volume against closed material; an exactly grazing brush with a face, an edge or a corner is **blocked**, not clearance. Its contactDimension distinguishes volume overlap (3) from face (2), edge (1), or point (0) contact and exposes one exact intersection from the strongest class. A failed witness is returned with its measured result and prevents asset export from that plan.
* To cut on a step or on a shared grid plane, choose the negative or positive side explicitly. The section samples the one-sided limit; it does not draw an ambiguous union of the two faces. From a plan you get its horizontal and up axes, integer coordinates, and exact area totals; SVG charcoal is modeled material and teal is enclosed air. At a roof step, sections with the same coordinate can legitimately differ.

The exact coordinate arrangement is bounded to 72 combined boxes, 80,000 3D cells, 38,000 emitted quads, eight sections, 24 witnesses, and 4,000,000 bytes per asset. Coordinate pairs must be within ±1,000,000 mm and each box must have positive extent along all axes. Area and volume are decimal strings in mm² and mm³ so large exact counts do not round. Box and section IDs are content-bound; reordering them does not change the result. A bound exceeded is **inconclusive**, not proof of no solution. Empty material, a non-manifold seam, a contradicted witness, and a mismatched receipt have distinct refusal reasons.

This authors abstract virtual geometry only. It does not infer a site from images, plan a character route, certify real structural or fire clearance, load assets into the game, predict visibility in recorded footage, or measure game state. Retain the renderer/importer evidence as a separately named check if actual delivery or appearance is important.
