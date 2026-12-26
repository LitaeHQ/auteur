# Basin Take: author a waterline from a virtual scene volume

Basin Take turns a supplied, bounded virtual terrain mesh into disconnected authored frame states with a known allowance of modeled liquid, including editable watertight OBJ geometry. It is an authoring tool for a set pool, decorative courtyard, or wet-vs-dry art direction. It does not discover real terrain, run a hydraulic model, infer a fluid transfer across frames, or predict appearance. For reflected rays and authored ripples see [Ripple Preview](ripple-preview.md); for adaptive terrain export see [Terrain Mesh](terrain-mesh.md).

## Author and inspect a small pool

Terrain rows increase in world Y; columns increase in world X. The world XY origin, regular XY spacing, and Z heights are integer millimetres. Choose the grid diagonal; the default sw_ne splits every cell southwest to northeast. The other accepted diagonal is se_nw. The input must be a complete heightfield; do not fill unknown data with guessed heights. Pick an interior lowest vertex as the seed, in [column,row] order. Equal-height vertices can belong to separate depressions; only the seeded one starts connected. The sample below is a complete brief JSON.

    {
      "terrain":{
        "name":"LanternCourt",
        "originMm":[0,0],"stepMm":[1000,1000],
        "seed":[1,1],
        "heightsMm":[[800,800,800],[800,0,800],[800,800,800]]
      },
      "clock":{"num":24,"den":1},
      "shots":[
        {"frame":0,"volumeMl":0,"toleranceMl":0},
        {"frame":24,"volumeMl":5000,"toleranceMl":500}
      ],
      "witnesses":[
        {"id":"near_prop","frame":24,"xyMm":[1000,1000],"expect":"wet","minDepthMm":130},
        {"id":"edge","frame":24,"xyMm":[0,1000],"expect":"dry"}
      ]
    }

* **basinTake.measure(terrain,levelsMm)** queries exact rational volume below a proposed level in the seeded connected portion. Test both sides of any art-defined sill. The strictly wet region is below the waterline; zero-depth touching does not connect pools. The diagnostic **justAbove** is the one-sided limit just after raising the level infinitesimally. A sudden increase in modeled volume at this limit means another low region has become connected; that increase is not a time-resolved transfer. **openBoundary** marks non-containing query geometry. Any logged volume beyond an open boundary is explicitly **clipped_grid_only**, not retained water.
* **basinTake.plan(spec)** inverts requested millilitres to the nearest supported integer millimetre waterline. The given tolerance is in integer millilitres, defaults to zero, and controls how much volume delta is allowed. Reported volumes and deltas are exact rational cubic millimetres (1 mL = 1,000 mm³). A floor-level shot can be dry, and it has no OBJ rather than an invented surface. A native clock and exact frame label identify each asset. The intervening frames are **not_modeled**, not linearly animated; separately approving two snapshots does not approve any transition between them.
* Do not treat a disconnected depression as water already delivered there. If a desired uniform waterline falls strictly between the before and just-above volumes of a saddle, **spill_transfer_required** refuses it. An exterior outlet has a separate containment limit: the first authored boundary connections determine spillAtMm, and plan reserves freeboardMm (default 1 mm) below that. Exceeding capacity, no headroom, insufficient millimetre precision, conflicting witnesses, and a non-manifold zero-depth shore are all different refusal reasons.
* Witness points use exact integer world XY and check the supplied terrain triangle and seeded snapshot, with an optional minimum modeled depth. A dry reading in a separate depression means the chosen pool did not reach it; it does not rule out differently staged water there. No artifacts are approved when a witness disagrees.
* **basinTake.page(plan,{frame:24,offset:0,length:4608})** supplies a bounded window of the real OBJ. Continue with the returned offset, concatenate the decoded bytes, and verify SHA-256. **basinTake.check(spec,manifest)** reproduces the pinned source, frames, clock and outputs. A pin is not evidence that the scene appears a certain way.
* For whole files run **node tools/export/export-basin-take.mjs plan brief.json review-output** and **node tools/export/export-basin-take.mjs check brief.json review-output**. Plan requires a fresh folder. Every wet frame has a separately editable water-FRAME.obj (metres, +Z up) and dry frames have no file. The manifest maps assets to native frame and clock and pins the exact bytes. Check independently rebuilds and compares retained files and refuses extra/missing artifacts without rewriting.

The XY grid is bounded to 3–17 rows/columns, heights to ±100,000 mm, and the brief to 12 shots and 18 physical-position assertions about the authored model. The wet geometry is cut only from a shared, immutable piecewise planar heightfield; the upper surface is flat in authored coordinates. There is no flow, force, viscosity, collision, reflection, real-world water or drainage assessment, game-side action, or visual confirmation.
