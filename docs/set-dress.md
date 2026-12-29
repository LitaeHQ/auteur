# Dress an irregular virtual set without losing its clear aisle

**SetDress** adds authored scenery to an existing [SetLayout](set-layout.md).
It does more than repeat a row: different convex patches share a limited
stock catalogue, each patch has an exact count and optional total footprint
coverage target, and all additions must leave a named, continuous aisle
clear. A seed gives editable, repeatable alternative arrangements without
moving any existing prop.

    const brief = {
      anchor:"deck", seed:"green-room",
      grid:{stepM:.46,origin:[0,0],jitter:.28},
      clearanceM:.027,spacingM:.52,
      zones:{
        north:{polygon:[[-3.4,.15],[-.2,.30],[-.55,2.1],[-3.25,2.6]],
          z:0,count:3,uses:["crate","plant"],fill:[.105,.22]},
        south:{polygon:[[.15,-2.6],[3.3,-2.5],[3.5,-.35],[.25,-.2]],
          z:.08,count:3,uses:["crate","plant"],fill:[.041,.16]}
      },
      stocks:{
        crate:{asset:"crate",headings:[0,34,75],minCount:2,maxCount:2,colour:"#d18e42"},
        plant:{asset:"plant",headings:[11,52],minCount:4,maxCount:4,colour:"#8fbd71"}
      },
      lanes:{release:{path:[[-3.4,0],[.5,.1],[3.5,0]],radiusM:.47,z:[0,1.8]}}
    };
    return setDress.plan(layout,brief);

Supply ordinary **SetLayout** assets. A stock entry is a named combination
of an existing asset, optional uniform scale and an explicit set of headings
relative to the stage's **anchor**. Set **minCount** and **maxCount** across
the *entire* added set, not per zone. The optional RGB colour appears in the
editable proxy, not the underlying game's or application's assets. Existing
props and keep-outs remain fixed and are considered when screening additions.
All bounds, even a modeled stock, remain supplied authoring assumptions.

## Exact packing and aisle promises

- Each zone uses an explicit convex polygon, a supplied bottom height,
  a fixed count and optional allowed projected **fill:[min,max]** ratio.
  Fill is the sum of nonoverlapping added footprint areas divided by the
  zone's area. It is not a visual density or composition score. The tool
  does not infer a floor, support material, scenery height or world limits.
- A seed deterministically jitters finite lattice centers and orders the
  offered stock/headings. **grid.jitter** is a fraction of the lattice step,
  bounded at 0.4. The catalogue tests **entire rotated boxes**, not just
  center marks. The bounded scene search enforces per-zone targets and
  shared inventory together. It does not silently drop hard quantities.
- A lane is an authored XY polyline with a radius and a **[low,high]**
  height band in stage coordinates. It reserves a continuous capsule around
  every segment. For a relevant-height item the tool checks the nearest
  point of its oriented footprint to the whole segment, with the declared
  added geometric clearance. A center at 0.76 m can look clear of a 0.38 m
  radius, but a long prop rotated 90° can intrude with a corner or face.
  SetDress rejects that arrangement rather than merely reserving center
  points. A fixed prop already blocking a reserved lane is a hard refusal;
  the tool never moves it out of the way. Lane records disclose the closest
  part/segment and source-modeled margin, not any runtime passage.
- **spacingM** optionally requires an additional center separation between
  newly dressed pieces. The box check remains mandatory; its projected
  separation is conservative when angled objects are close. Whole
  **SetLayout** is rebuilt as a final independent gate.
- **maxCatalogue**, **maxStates**, and **maxPairChecks** bound finite work.
  If a cap is reached the outcome is **inconclusive**. **blocked** means
  invalid original constraints or no complete solution after the
  supplied finite catalogue was exhaustively ruled out, not that no
  continuous or differently authored arrangement is possible.

## Transfer & verify

**setDress.handoff(plan)** contains the exact seeded cell addresses, selected
stock/headings, rebuilt authored layout, independent fixed-prop/aisle proof,
and native editable proxy input. **setDress.check(layout,brief,handoff)**
reconstructs candidate coordinates and independently tests the submitted
selection rather than merely comparing a seed or returning the original
plan's count. The exact native GLB has one editable node for every proxy prop.

    node tools/export/export-set-dress.mjs plan INPUT.json new-review-folder
    node tools/export/export-set-dress.mjs check INPUT.json new-review-folder

INPUT.json holds **{layout,brief}**. The output folder contains
**dressed.layout.json**, **dressing.glb**, and **handoff.json**. Keep the
original input to replay the proof. Neither an accepted arrangement nor
its editable preview is a rendered scene, observed asset, actual terrain,
actor route, real collision/clearance certificate, or authority to stage
anything in a game.
