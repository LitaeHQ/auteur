# Spline Ribbon: editable thick virtual scenery along a real 3D guide

Author a curved spatial strip, decorative suspended form, or freestanding scenic band from a few tangent-continuous cubic Bézier guides. The result is a watertight, UV-bearing native OBJ with a detached section trace. In contrast with [Scenic Reveal](scenic-reveal.md) or [Scenic Canopy](scenic-canopy.md), it follows an independently supplied, possibly nonplanar path. Unlike [Scenic Loft](scenic-loft.md), the section stays the same shape while its local frame turns and rolls.

## Draw the guide, reserve space, then test the native strip

This complete brief is a short twisting virtual accent. The floor is a separate supplied world-axis reservation, not inferred scenery.

    {
      "name":"LanternRibbon",
      "profile":[[-0.12,-0.04],[0.12,-0.04],[0.12,0.04],[-0.12,0.04]],
      "up":[0,0,1],
      "segments":[
        {
          "id":"arc",
          "controls":[[0,0,1],[0.5,0,1],[0.9,0.25,1.15],[1.3,0.55,1.3]],
          "roll":[0,40]
        }
      ],
      "keepOut":[{"id":"floor","min":[-1,-1,0],"max":[2,2,0.75],"clearanceM":0.02}]
    }

* **splineRibbon.plan(spec)** checks the authored guide and emits the native body only when all checks pass. The transverse profile must be strictly convex and surround its origin. Coordinates are metres. Supply cubic controls in traversal order. Adjacent axes share the end/start point and tangent direction, and their roll values must join without a jump. The initial up is a directional control for the first section, not continuously imposed world-up. Subsequent rings use minimal tangent transport followed by the authored roll. Roll is linearly interpolated in each cubic's parameter, not inferred from motion or curvature.
* Keep-out certification is a whole-guide bound. Each subdivided cubic lies within the maximum distance of its controls from its chord. The profile fits within its exact enclosing-radius construction, and the corresponding native triangles are formed inside the chord envelope expanded by that radius and a native serialization guard. The reported lower margin subtracts the requested clearance as well. **guide_enters_reserved_region** names a confirmed modeled center point in a reservation; **clearance_envelope_unproven** means the conservative radius cannot certify it (not proof that a narrow ribbon actually intersects). A ring or exact intersection budget cutoff is also inconclusive.
* The quantized native triangle geometry is separately tested for unauthorized triangle intersections. Expected shared vertices and edges are allowed, but overlap beyond them is not. The closed mesh has welded positional indices and a separate UV corner at the wrap; the side strip maps around the perimeter and along accumulated native chord length. Both ends are capped and have their own planar UV coordinates. The output is useful as an editable scene asset, not a render.
* **splineRibbon.ring(plan,index)** reads a modeled local frame, center, roll and source parameter. The trace file retains all admitted rings, the guide/chord length bracket and each conservative box result. **splineRibbon.page(plan,{offset:0,length:4608})** supplies exact OBJ windows; verify the whole digest after concatenating decoded windows. **splineRibbon.check(spec,manifest)** independently rebuilds the native mesh, trace and safety decisions for this authored asset. No scene appearance or observed source is implied by a matching receipt.
* For whole editable assets, use **node tools/export/export-spline-ribbon.mjs plan brief.json review-output** and **node tools/export/export-spline-ribbon.mjs check brief.json review-output**. Plan requires a fresh folder and produces ribbon.obj, trace.json and manifest.json. The latter pins both exact files. Check refuses altered or missing outputs without rewriting. Import the native OBJ as metres, +Y forward and +Z up.

The bounds are eight cubics, eight perimeter vertices, up to 16 supplied boxes, 256 rings, and 400,000 exact triangle pair checks after bounding filters. Defaults are 1 mm chord tolerance, 0.20 m maximum chord step, 144 rings, and 190,000 exact pair checks. Bounds on authored dimensions and quantization do not certify physical loads, curvature of real material, collision response, any camera route, real installations, or game geometry. No motion is performed and nothing in a game or live renderer is observed.
