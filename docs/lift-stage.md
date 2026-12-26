# Lift and settle virtual scenery onto another modeled support

**LiftStage** starts with an ordinary [SetLayout](set-layout.md). It drafts
a continuous authored path to transfer an existing fictional display and
everything supported by it from one static modeled support to another.
It gives a fresh agent the destination layout, exact path and inverse, and an
editable animated GLB. This is virtual scene authoring, **not** guidance for
operating real equipment, checking actual load-bearing capacity, or controlling
the game.

    const brief = {
      anchor:"deck", role:"tray",
      volume:{min:[-3.3,-1.7,0],max:[3.3,1.7,2.7]},
      to:{support:"upper",at:[2.4,0],insetM:.07},
      clearanceM:.025
    };
    const plan = liftStage.plan(layout,brief);
    return plan;

The selected root must have an existing named support. The destination must
be another fixed authored prop, never a descendant in the carried stack.
**to.at** sets the desired root pivot XY in the declared stage datum
(*not* the shelf surface center unless they coincide). SetLayout independently
resolves destination support height and inset. Descendants keep their own
anchors, turns and offsets relative to the moving stack; unselected props and
all modeled keep-outs remain fixed. Positive XY travel is required in v1.

## What is actually checked

1. Rebuild both exact endpoint layouts, including authored shape bounds,
   support inset, height and unchanged staged items. Compare resolved names,
   box extents and pose of every member of the carried stack.
2. Scan a bounded set of useful single cruising heights between authored
   obstruction events. From each, test the entire vertical departure and
   descent, not just the exposed endpoints. Authorized contact applies
   only to the moving root and its designated old or new support on that
   contact's vertical endpoint segment.
3. At a viable height, construct a route graph around conservative projected
   keep-outs and actual fixed scene boxes. For each candidate piecewise
   segment, intersect affine oriented-box projection intervals in XYZ. This
   catches thin reservations crossed between endpoints without sampling the
   motion. Read the recorded **role**, **obstacle** and **interval** if a
   saved segment fails fresh replay.
4. Recheck the reversed path separately with the destination support as the
   departure and the original support as landing. Export explicitly keyed
   virtual waypoint tracks and a destination hold. Existing proxy GLB
   float32 pivot roundoff is read back and bounded in the receipt.

Clearance is a conservative padding criterion for supplied fixed-heading box
models. It is not a physics, visibility, load or render claim. **blocked**
means there is no checked transfer in this scoped model/search or an endpoint
is invalid; it does not prove a move is impossible in a broader model.
**inconclusive** means a height, graph, geometry or key budget cut off the
bounded search. The tool does not explore simultaneous rotation, arbitrary
vertical movement while traversing, articulated support, unknown geometry or
occluded real obstacles.

**clearanceM** cannot weaken existing SetLayout clearance. Optional
**waypoints** are up to 12 alternative XY nodes, **maxBands** bounds height
search, **travelMps** is an animation scale only, and **holdS** gives a
separate modeled pause at the destination before replaying the inverse.
Use at most 5 carried roles and 16 scene props. Keep-out boxes constrain
motion but are not rendered as scenery in the exported GLB. This avoids
mistaking an authoring reservation for a placed visual asset.

## Transfer & verify

    node tools/export/export-lift-stage.mjs plan INPUT.json new-review-folder
    node tools/export/export-lift-stage.mjs check INPUT.json new-review-folder

INPUT.json holds **{layout,brief}**. The fresh output folder contains
**handoff.json**, **destination.layout.json**, and **virtual-transfer.glb**.
Open the GLB in a 3D editor for the independently editable props and tracks,
or feed the destination layout into the existing authoring work. The original
layout is unchanged. The check command regenerates the scoped placement,
independently tests the *saved* continuous path and inverse, and checks the
exact proxy bytes and destination file. No teleported keys, live calls,
playthrough confirmation, geometry recovery, or permission to operate a
real session are implied.
