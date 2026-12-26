# Hand off articulated motion as an editable BVH

Use `tools/export/export-marker-bvh.mjs` to take supplied joint-center
trajectories into Blender as a fixed-length animated armature. It
derives joint rotations from a declared rest skeleton, an aim marker
and an explicit secondary direction. A single link direction does not
determine twist, so the exporter refuses to invent that missing input.

## Export a short bend

Save `markers.json`:

```json
{
  "format":"auteur.marker-bvh/1",
  "name":"Two-sample bend",
  "frameRate":"24/1",
  "joints":[
    {"id":"Base","offset":[0,0,0],"basis":{"aim":"Middle","up":[1,0,0]}},
    {"id":"Middle","parent":"Base","offset":[0,0,0.5],
      "basis":{"aim":"Tip","up":[1,0,0]}},
    {"id":"Tip","parent":"Middle","offset":[0,0,0.5],"end":[0,0,0.15]}
  ],
  "frames":[
    {"points":{"Base":[0,0,1],"Middle":[0,0,1.5],"Tip":[0,0,2]},
      "twist":{"Base":[1,0,0],"Middle":[1,0,0]}},
    {"points":{"Base":[0,0,1],"Middle":[0,0.3,1.4],"Tip":[0,0,1.8]},
      "twist":{"Base":[1,0,0],"Middle":[1,0,0]}}
  ]
}
```

```sh
node tools/export/export-marker-bvh.mjs --spec markers.json --out bend.bvh
```

In Blender choose **File → Import → Motion Capture (.bvh)**, Armature,
**Forward -Z**, **Up Y**, scale 1, and native rotation order. See the
[Blender BVH importer reference](https://docs.blender.org/manual/en/4.2/addons/import_export/anim_bvh.html).
Select the scene or importer FPS to match the supplied BVH clock.
This writes a skeleton and motion only, not a weighted mesh or a
complete actor.

## Supply explicit geometry and sample time

- Use one named root with zero rest offset. Each other joint names its
  parent and fixed nonzero offset in the undeformed **parent** axes.
  Points in each sample are joint centers in Auteur world
  metres (`+X` right, `+Y` forward, `+Z` up). Samples must already be
  uniformly spaced on the chosen `frameRate` (e.g. `24/1` or
  `24000/1001`), starting at zero. The exporter never estimates missing
  times or resamples sparse reads.
- Each non-leaf joint has a `basis.aim` naming an immediate child.
  Use `basis.across` for a second distinct, non-collinear child. With a
  single usable child, give an authored rest `basis.up` vector and a
  matching per-frame world direction under `twist` for that joint.
  A nearly parallel or antiparallel direction is ambiguous even if
  the joint centers alone fit; the default minimum angle is 8°.
- Each leaf has a local `end` offset for the unmeasured End Site.
  Its orientation is unobserved and inherits the parent's animated
  axes. If terminal orientation matters, provide another observed
  child or a more detailed skeleton. The report lists these leaves.
- Every modeled parent must reproduce all of its children's supplied
  markers within `toleranceM` (default 4 mm). There is no scaling,
  moving markers to fit, or per-frame translation on non-root bones.
  Consecutive local rotations beyond `maxJointStepDeg` (default 120°)
  block; dense samples reduce ambiguity but do not recover unobserved
  motion. The result is checked against the actual rounded hierarchy
  and `Zrotation Yrotation Xrotation` channels in the file.

In disconnected MCP, `markerBvh.plan(spec)` previews the reconstruction
report and `markerBvh.pose(originalPlan,index)` recovers one exported
sample in Auteur axes. For example, sample a [virtual limb](limb-contacts.md)
on the target output clock and supply its modeled hip, joint and tip
positions along with the required twist axes. Neither the planned
limb nor this export corresponds to a captured or retargeted game actor.

Run `node --test tools/tests/marker-bvh.test.mjs` for exact
reconstruction, Euler branch behavior, impossible-length/twist
refusals, disconnected MCP and optional headless Blender import of
the **actual** BVH file. This does not claim motion between samples,
skinning quality, physical contact or live behavior.
