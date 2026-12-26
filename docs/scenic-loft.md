# Scenic Loft: sectional design for virtual sets

For an unfamiliar set, author a sequence of clean cross-sections instead of trying to line up box-shaped stock. Scenic Loft gives the agent an editable 3D solid from tapered, rotated, shifted and differently sampled convex profiles without having to invent a vertex correspondence. Make a solid silhouette or give every plane an interior profile for an open bore with a real rim and wall. This is separate from [Scenic Volume](scenic-volume.md), whose union/subtraction handles orthogonal rooms and blind recesses, and [Scenic Reveal](scenic-reveal.md), which fits trim around an opening.

## A tapered sleeve with an independently specified clear opening

Here is a complete brief JSON. Profile coordinates are integer millimetres in the two named transverse world axes. For depth along x, u/v are y/z; for depth along y they are z/x; for depth along z they are x/y. The depth coordinate is absolute along that world axis.

    {
      "spec": {
        "name":"LanternSleeve",
        "axis":"x",
        "minSkinMm":100,
        "stations":[
          {"atMm":0,
           "outerMm":[[-600,-500],[600,-500],[600,500],[-600,500]],
           "coreMm":[[-400,-300],[400,-300],[400,300],[-400,300]]},
          {"atMm":1500,
           "outerMm":[[-750,-600],[750,-600],[750,600],[-750,600]],
           "coreMm":[[0,-430],[460,0],[0,430],[-460,0]]}
        ]
      },
      "witnesses":[
        {"id":"carrier","fromMm":25,"toMm":1475,
         "minUvMm":[-150,-150],"maxUvMm":[150,150],"expect":"clear"}
      ]
    }

* **scenicLoft.plan(spec,{witnesses})** creates the loft. Profiles are ordered strictly convex polygons; clockwise or counterclockwise input is accepted and canonicalized. Stations must be in increasing depth order. Every station has a core or none does. One slab between each adjacent pair is their 3D convex hull; its planar section sweeps a weighted Minkowski sum, not a guessed correspondence between corners. Inner and outer emission are oppositely oriented and real annular rims are triangulated at both ends.
* **scenicLoft.slice(plan,750)** inspects an exact in-between section of the emitted solid. For each profile divide each u/v numerator by that profile's shared denominator to read mm. Material area and mass volume are separate rational records in mm² and mm³. Neither input coordinates nor intermediate slices are rounded to display numbers. Mesh coordinates in the output OBJ are metres (world +Z up).
* A rectangular gauge is held at a fixed transverse position and heading across the specified range. The gauge tests the entire width/height/depth prism against all relevant core facets. Touching a wall counts as blocked. A blocked gauge points to a failing corner, actual depth, slab and supporting plane. **Do not substitute the two end faces or compare width and height independently.** A midspan diagonal can obstruct the corner despite roomy ends and adequate axis-aligned spans. A contradicted expectation yields a diagnostic with no accepted mesh.
* **scenicLoft.page(plan,{offset:0,length:4608})** supplies exact OBJ windows (base64). Keep the original plan in the same MCP run and use the exact next offset; independently check the final byte digest. **scenicLoft.check(spec,manifest,{witnesses})** rebuilds the exact source and mesh receipt with independent new gauges if desired. A matching digest does not replace a gauge or renderer evidence.
* Use **node tools/export/export-scenic-loft.mjs plan brief.json review-output** and **node tools/export/export-scenic-loft.mjs check brief.json review-output** for real files. Export requires a fresh folder and produces loft.obj and manifest.json. The check refuses extra or missing files and verifies actual mesh bytes without rewriting them. OBJ import uses metres, +Y forward and +Z up.

The maximum is 12 stations and 24 vertices per strictly convex profile, with integer coordinates in ±1,000,000 mm and up to 16 supplied gauges. Hollow input defaults to a 25 mm minimum in-plane material margin unless an explicit positive minimum is provided. Since both convex contours use the same local interplane mixing, a common in-plane skin bound at both stations remains a bound throughout the slab. It is **not** normal wall thickness, real structural strength, material behavior, a fire/access clearance claim, or proof of movement by an actor. A self-crossing or concave contour is not accepted. The tool does not fit physical models, render footage, or access the game. It lays out only the supplied fictional geometry.
