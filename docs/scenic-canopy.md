# Make a curved virtual canopy with a real opening

**ScenicCanopy** authors a curtain-like overhead skin from explicit rail
profiles. It is an editable polygonal scene object with separate panels and
authored UVs, not a row of flat boxes. An aperture removes mesh faces rather
than hiding them with paint. The tool can certify a modeled coverage region,
find the lowest sag over a passage, or fit a limited reduction in sag to an
authored headroom target.

    const brief = {
      frame:{pos:[17,32,1],yawDeg:33},
      y:[0,4],
      knots:[
        {x:0,frontZ:3.2,backZ:3.6,sagM:.8},
        {x:4.5,frontZ:3.42,backZ:3.72,sagM:.81},
        {x:8,frontZ:3.55,backZ:3.5,sagM:.9}
      ],
      panels:{west:[0,4],east:[4,8]},
      openings:{skylight:[3,1,5,3]},
      regions:{
        passage:{kind:"clearance",rect:[0,0,2.4,4],minZ:2.55},
        hole:{kind:"open",rect:[3.2,1.3,4.8,2.7]},
        shell:{kind:"cover",rect:[.2,.15,2.8,3.8]}
      },
      meshToleranceM:.004
    };
    return scenicCanopy.plan(brief);

The rails lie at the supplied local Y coordinates. At each increasing X
knot, supply both heights and nonnegative sag in local metres. They vary
linearly between knots. The surface height at normalized rail-to-rail
coordinate t is the interpolated rail height minus **4 × sag × t × (1−t)**.
That is an authored parabolic profile, **not** a prediction of cloth
mechanics, tension, load, or a real rig. Named panel ranges exactly tile the
X interval; OBJ geometry shares seam positions and uses panel-local U and
rail-to-rail V. The world datum rotates the local XY axes and adds its
position; the OBJ stays in compact right-handed local XYZ.

Rectangles use **[minX,minY,maxX,maxY]**. All checks stay inside the authored
rail bounds. Openings are separate, explicitly inset rectangular cuts; they
may cross panel seams. **open** and **cover** refer to projected interiors.
A cut edge is a boundary and has zero projected area. **clearance** proves
only the canopy's lowest modeled Z over covered parts of the rectangle.
Where the authored opening leaves no sheet, the witness is **null**, not
a claim that the real world is empty.

## Why this differs from checking the mesh by eye

The analytic proof splits at knot, seam, aperture and check boundaries. At
each fixed rail fraction, height is affine in X within the knot interval,
so its minimum occurs on an X end plane. At each of those planes the
rail-to-rail profile is an exact quadratic; check both bounds **and the
stationary point**, whenever it is inside the interval. Report the lowest
panel, local/world position and whether it is an interior sag.

For the illustrated left rail, the ends are 3.2 m and 3.6 m, but the
interior drops to **2.5875 m** around Y=1.75 m. A 2.65 m headroom brief
therefore fails despite all edge heights passing. Add **fit:{minScale:.9}**
only if the author permits the tool to reduce each sag by the **same**
fraction. It bisects the known monotone feasibility bracket and reports the
accepted and rejected sides. It will not flatten beyond the explicit lower
bound, change the rails or cut a new opening.

Mesh cells preserve all aperture and check boundaries. Tessellation bounds
the difference of the analytic curve and its triangles as the sum of the
quadratic rail-to-rail interpolation error and the mixed-corner term of
splitting a bilinear cell into triangles. The exported proxy geometry's
minimum Z in a covered check is separately read from its in-region
vertices. **maxCells** bounds refinement; **inconclusive** means the
requested mesh tolerance or precision could not be attained, not that the
analytic panel is known to satisfy any world clearance.

## Export and verify

- **scenicCanopy.sample(original,[x,y])** returns the exact authored
  local/world surface point, seam/boundary status, or named open interior.
- **scenicCanopy.handoff(original)** captures the rails, panels, aperture
  map, analytic witnesses and file digest. **scenicCanopy.check(brief,handoff)**
  independently rebuilds them and the actual mesh.
- Export a new folder; never overwrite existing review files:

      node tools/export/export-scenic-canopy.mjs plan BRIEF.json new-review-folder
      node tools/export/export-scenic-canopy.mjs check BRIEF.json new-review-folder

The folder contains **canopy.obj** plus **handoff.json**. Open the OBJ in
Blender or another modeler with local XYZ and split panel objects for
editing. The export does not confer any real installation, capture, game,
actor, playback, load-handling or rendered appearance authority.
