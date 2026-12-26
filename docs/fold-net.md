# Fold Net: one editable chart, multiple bounded scenic configurations

Use Fold Net when a fictional scenic sheet should have a useful flat diagram and a consistent final folded shape. Author each flat convex panel once. Connect full edges in a rooted crease tree, offer a few signed quarter-turn choices, and use final edge closures or fixed 3D marks to select the result. The accepted assets have the same texture coordinates in both versions, not reprojected textures. This is separate from [Scenic Loft](scenic-loft.md)'s solid contours, [Scenic Canopy](scenic-canopy.md)'s curved virtual surfaces, and [Turn Stage](turn-stage.md)'s movement between actual authored virtual poses.

## Author a book-style scenic unit

Here is a complete brief JSON. It uses a flat 900 × 700 mm floor, a connected back leaf, and an independent final mark with a required height.

    {
      "name":"LanternBook",
      "root":"floor",
      "panels":[
        {"id":"floor","ringMm":[[0,0],[900,0],[900,700],[0,700]]},
        {"id":"back","ringMm":[[0,700],[900,700],[900,1300],[0,1300]]}
      ],
      "hinges":[
        {"parent":"floor","child":"back","edgeMm":[[0,700],[900,700]],"turns":[0,1,-1]}
      ],
      "marks":[
        {"id":"back_mark","panel":"back","fromMm":[450,1300],"toMm":[450,700,600]}
      ]
    }

* **foldNet.plan(spec)** tests exactly the choices provided for each crease; read the chosen turn and search evidence. Rings form one flat source chart in integer millimetres. Each full hinge edge must be common to its two panels and parallel to the chart X or Y axis. The axes use the original local chart as parents turn. A turn of 1 is +90° about the positive directed axis under the right-hand convention, -1 is -90°, 0 stays flat, and 2 is 180°. Each list preserves the author's preference order. The search walks the rooted tree; panel ordering does not affect the preferred solution.
* A **closure** joins two named full edges in the final configuration only. Provide entries **{id,a:{panel,edgeMm},b:{panel,edgeMm}}**. Both endpoints must coincide exactly, with opposite traversal by the two oriented panels. Merely touching at a single point, meeting partway along an edge, or visually looking nearly closed does not authorize a seam. A mark may sit anywhere inside its source panel and uses exact final world XYZ. Optional originMm translates the root in the folded file; the flat diagram remains in its source chart.
* The flat chart must have no overlapping interiors. In the folded configuration the solver separately checks planar overlap and the exact line segment for each pair of perpendicular panels. A validated hinge or closure authorizes only its corresponding full edge. Unapproved positive-length intersections are rejected, and an unapproved lone point is accepted only when it is a vertex of both panels. A report can pinpoint both panel planes and a fractional intersection range. All crease edges can line up perfectly while another plate still cuts into the folded shape.
* Add **requireClosed:true** when the result should be an oriented closed shell; the tool checks every folded edge and vertex neighborhood and reports exact signed enclosed volume. Open arrangements can be successful without a closed volume. A budget cutoff is **inconclusive**, not proof of no valid configuration. **foldNet.panel(plan,"back")** reads a detached chart-to-world correspondence and final panel normal.
* **foldNet.page(plan,{asset:"folded",offset:0,length:4608})** supplies exact artifact windows. Use flat, folded or diagram as the asset. Decode successive windows and verify the whole-file SHA-256. **foldNet.check(spec,manifest)** reproduces the selected source, all closure logic, choices and bytes; it does not infer a folding path or authorize any later scene changes.
* For whole editable files, run **node tools/export/export-fold-net.mjs plan brief.json review-output** and **node tools/export/export-fold-net.mjs check brief.json review-output**. Export requires a fresh folder and produces flat.obj, folded.obj, diagram.svg and manifest.json. OBJ coordinates are metres with +Z up. Use shared vertices and UV face corners (import without splitting by groups for a welded shell); named face groups indicate panels. The SVG shows the original outline, each crease, and the two edges of every closure. Check compares actual asset bytes, rejects missing/extra files, and never rewrites them.

Input is bounded to 12 panels, 16 vertices per convex ring, up to 18 marks and 18 closures, chart/anchor inputs of ±100,000 mm, and 4,096 tested configurations. This is a geometric authored pose of **zero-thickness virtual sheets only**. It does not check swept collisions between angles, folds of real material, strength, manufacturing tolerances, shading, actual imagery, or anything in the game. A pose is not a fold trajectory.
