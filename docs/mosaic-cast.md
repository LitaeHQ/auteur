# Mosaic Cast: fitted irregular pieces for a virtual set

Use Mosaic Cast to design an editable sculpture or irregular scenic shell block as an assembly instead of baking it into one object. Specify a box, optional bevel half-spaces, and a few weighted interior sites. The result is a partition of the remaining stock into individually named convex pieces, with exact dry-fit seam polygons and an optional separated visual reveal variant. This is different from [Scenic Volume](scenic-volume.md), which authors boolean masses/voids, [Scenic Loft](scenic-loft.md), which spans axial profiles, and [Scenic Strike](scenic-strike.md), which checks a disassembly order for existing separate geometry.

## Suggested first brief: a genuinely three-dimensional join

    {
      "spec":{
        "name":"LanternGem",
        "stock":{"minMm":[-1000,-1000,-1000],"maxMm":[1000,1000,1000]},
        "gapPpm":100000,
        "sites":[
          {"id":"left","atMm":[-500,-500,-500],"weightMm2":0},
          {"id":"right","atMm":[500,500,500],"weightMm2":0}
        ]
      },
      "witnesses":[{"a":"left","b":"right","expect":"shared_face","minAreaMm2":5000000}]
    }

* **mosaicCast.plan(spec,{witnesses})** gives a complete fitted assembly. Stock coordinates and sites are in the same XYZ world basis (integer mm, +Z up). A point belongs to the site that minimizes squared distance minus weightMm2. A larger weight biases that named piece outward; it is not a request for exact target volume. Sites must lie strictly inside the beveled stock; every declared piece must have real positive volume. A bevel such as **{"id":"chamfer","normal":[1,1,1],"limitMm":2400}** keeps points where normal dot XYZ is at most 2400. This limit is an integer dot product, not an ordinary radial distance. Rationally equivalent normal/limit scalings normalize to the same source.
* **mosaicCast.seam(plan,["left","right"])** gives the real paired dry-fit face, with each point represented by three millimetre numerators and its common denominator. For exact arithmetic the squared area is exported as a rational in mm⁴. Its square root is area in mm². Two pieces touching only along an edge or at a point do **not** make a shared face. An independent witness may require or forbid an actual shared face, or specify an integer minimum area. A contradicted witness prevents the accepted asset, not just a note beside it.
* **gapPpm** is an optional reveal parameter. Each butt interface retracts symmetrically: the nominal parallel-plane separation is that fraction of the distance between its two sites. The separation is not a global fixed-width grout stroke. The dry assembly remains separately available. The reveal reports the exact material-volume loss, nominal squared separation, and independently evaluated separation of the serialized OBJ vertices along the same plane normal. Plane-normal separation is a geometric lower bound, not a physical fit or minimum surface-distance certificate. A reveal that destroys a declared piece or erases an existing positive-area interface is refused.
* For the example, the dry fit conserves 8 m³ in two 4 m³ pieces. The shared plane is x+y+z=0 with a six-sided polygon of about 5.196 m². Its reveal leaves about 173.205 mm of perpendicular separation; the actual objects stay individually closed.
* **mosaicCast.page(plan,{asset:"fit",offset:0,length:4608})** supplies exact OBJ windows. Use reveal as the asset name only if that variant is present. Concatenate decoded windows and verify the SHA-256. **mosaicCast.check(spec,manifest,{witnesses})** separately rebuilds the exact source and native bytes and allows a new independent set of seam assertions. A verified asset digest does not replace inspecting the pieces in the target viewer.
* For editable local files use **node tools/export/export-mosaic-cast.mjs plan brief.json review-output** and **node tools/export/export-mosaic-cast.mjs check brief.json review-output**. Export requires a new folder. It contains fit.obj, optional reveal.obj, and manifest.json. The two OBJs are alternative versions, not both active scene layers. Import as metres, +Y forward / +Z up, split by object to retain the separate named pieces. Check compares actual bytes and refuses missing or extra files without overwriting.

The design is bounded to 12 pieces, eight beveled planes, ±100,000 mm in XYZ, and a reveal up to 25% of site separation. Minimum piece volume can be specified in mL (1 mL = 1,000 mm³), default 1 mL. Reported volumes are exact fractions. The set stock and each authored piece are convex; this is not physical segmentation, structure, fabrication, disassembly access, damage, or dynamic simulation. It neither edits the game nor confirms visible appearance.
