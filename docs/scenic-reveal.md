# Make a volumetric virtual arch or recessed opening

**ScenicReveal** authors editable closed trim solids around a modeled opening.
It is useful for a doorway or window with a projecting face, deeper lining or
decorative rebate. A front aperture can look open while an inward lip deeper
in the reveal blocks the same cross-section. The tool checks all depths in an
explicit supplied gauge, not a front photo, a camera ray, or endpoints alone.

    const brief = {
      frame:{pos:[17,32,1],yawDeg:33},
      outline:{
        kind:"arch",centerU:0,bottomZ:0,springZ:1.8,
        halfWidthM:1.8,riseM:1.1,toleranceM:.004
      },
      layers:{
        frame:[[.05,-.24],[.24,-.24],[.24,-.06],[.05,-.06]],
        recess:[[-.18,.10],[.06,.10],[.06,.24],[-.18,.24]]
      },
      gauges:{
        front:{rect:[-1.65,.27,1.65,1.55],depth:[-.23,-.12],marginM:.01},
        throat:{rect:[-1.53,.29,1.53,1.55],depth:[-.25,.25],marginM:.04}
      },
      layerGapM:.012,maxMiterFactor:3
    };
    return scenicReveal.plan(brief);

The opening-plane coordinates are **[U,Z]**, and exported local OBJ
coordinates are **[U,depth,Z]**. The optional shape choice is either the
elliptical **arch** shown above, or **{kind:"polygon",points:[…]}** for an
exact convex loop. Supply no repeated closing point. A bounded inscribed
facet construction approximates the ellipse and reports its maximum nominal
curve-to-base-outline deviation. Gauges use the **exported faceted geometry**,
not the ideal ellipse or an unverified physical opening.

Every layer is one closed, simple cross-section in **[offset,depth]**. Do
not repeat its first point as a last point. **Positive offset** is away from
the opening; negative offset projects into it. A simple concave cross-section
is allowed. The cross-section and outline both wrap to form a truly closed
trim solid with distinct layer objects and separate UV seams. Validate two
end offsets of the nested parallel loops, their miter limits and thicknesses
before making faces. A collapsed inward loop, acute unbounded miter or
interfering pair of section polygons cannot produce an accepted mesh.

## Depth gauges, not visual or world approval

A gauge describes **rect:[minU,minZ,maxU,maxZ]** extruded perpendicular to
the opening across **depth:[from,to]**. For each cross-section, find the most
inward point in that interval from its vertices and exact edge crossings
with the depth bounds. Then evaluate every gauge corner against the most
constraining loop's edges. This certifies the complete specified rectangle
and thickness for the modeled trim; it is not a route sweep for a moving or
angled actor.

In the example, the front has about 0.20 m of modeled margin. The deep
flange at depth 0.10 m shrinks the opening from nominal half-width 1.8 m to
1.62 m. Expand the deep gauge to ±1.65 m and it fails by 0.03 m despite the
identical front section still passing. **noModeledLayerInSlice** reports that
none of the authored trim intersects the slice, not that any other object,
world geometry, doorway or playable route is verified.

The optional **layerGapM** prevents touch or overlap between separate
decorative layers. Along the valid parallel rings, the signed offset is the
maximum of unit-normal half-plane residuals; that scalar varies by no more
than planar distance. Combining it with depth gives a conservative
modeled separation from the cross-sections. No installation tolerance,
materials, real structural load or fabrication instruction is inferred.

## Editable artifact and replay

Use **scenicReveal.gauge(plan,"throat")** for one exact witness, or
**scenicReveal.handoff(plan)** for the profiles, outline, margins and digest.
A blocked gauge emits its specific recess/edge witness but no accepted
artifact. **scenicReveal.check(brief,handoff)** regenerates the exact
authored geometry and bytes.

    node tools/export/export-scenic-reveal.mjs plan BRIEF.json new-review-folder
    node tools/export/export-scenic-reveal.mjs check BRIEF.json new-review-folder

The folder contains **reveal.obj** and **handoff.json**. A modeler can import
the OBJ with Y-forward/Z-up and split layer names for independent edits.
Geometry closes at both wraps while UVs split at the nominal perimeter and
cross-section seam. The proof never opens game assets, calls a runtime,
plays motion, checks a real location, or treats a proxy as footage.
