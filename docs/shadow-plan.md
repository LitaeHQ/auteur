# Design and test a cast-shadow composition offline

“Join the shadows of two props, but leave a control patch alone” describes
a scene; it isn't yet a test. Give `shadow.plan` the receiving surface,
model-space caster boxes, candidate light hypotheses, and the areas you
want to measure. It doesn't select a real sun or lamp setting.

## Choose a candidate whose shadows overlap

In **run**, use invented geometry for the first pass:

```js
const cube = (x,z) => ({
  min:[-.5,-.5,-.5], max:[.5,.5,.5],
  frame:{pos:[x,0,z],rot:[0,0,0]}
});
const spec = {
  receiver:{center:[0,0,0],right:[1,0,0],up:[0,1,0],sizeM:[12,12]},
  casters:{arch:cube(-1,1),post:cube(1,2)},
  lights:[
    {id:"overhead",kind:"directional",direction:[0,0,-1]},
    {id:"raking",kind:"directional",direction:[-1,0,-1]}
  ],
  goals:[
    {id:"join",overlap:["arch","post"],areaM2:[.95,1.05]},
    {id:"control",clear:{rect:[1,-1,2,1]}}
  ]
};
return shadow.plan(spec);
```

The raking ray projects both boxes onto the same plane, giving a
one-square-metre modeled intersection while avoiding the control.
The overhead ray leaves the projected shadows separate and lands partly
in the protected area. Add `inspect:"overhead"` to see that losing
candidate's geometry without changing which candidate was chosen.
Tighten or move the control to `[-1.9,-.4,-1.3,.4]`: now both candidates
fail. Don't drop the control just to get a selection.

## Supply geometry, not game claims

- The receiver has a metre-valued world `center`, perpendicular unit
  `right/up` axes, and `sizeM:[width,height]` (0.05–1000 m).
  Its lit face points along `right × up`. A horizontal receiver has
  an upward normal in the example; wall axes change that face.
- Supply **1–8** named boxes. Min/max are model-local around the pivot in
  metres. Their scale is already applied; do not scale twice. Frame
  rotation is order-2 XYZ degrees. Use e.g.
  `setLayout.plan(spec).marks[name].box` as supplied geometry, or the
  `min/max/frame` fields of a separately checked box. A box is not a
  mesh silhouette. A box touching the receiver from its lit side is
  valid; crossings are unresolved.
- Supply **1–12** light candidates. `directional` uses a nonzero
  `direction:[x,y,z]` in the direction the light **travels**. `point` uses
  a world `pos`. A near-parallel ray, light behind the face, caster
  crossing the receiver, or a caster at a point light's depth may not
  produce a well-conditioned footprint. Those results are unresolved,
  not zero. A caster entirely outside the lit interval has no modeled
  projection on that receiver.
- Supply **1–16** goals. To measure a caster's area on the receiver, use
  `{id,area:caster,areaM2:[min,max]}`. For two shadows, use
  `{id,overlap:[a,b],areaM2:[min,max]}`. To protect a patch, use
  `{id,clear:{rect:[left,bottom,right,top],roles?}}`. The rectangle is
  in **receiver-plane metres**, relative to the centre, not pixels.
  A nonzero intersection in the model fails the control. Omit
  `roles` to check all casters. Edge contact alone is zero area.
- Projection uses the convex hull of all eight projected box corners,
  clipped to the receiving rectangle. Areas and intersections concern
  **only** that projected hull. `inspection` shows polygons in local
  plane metres for the selected or explicitly requested candidate, plus
  the checked areas and any control intersections. Numbers are rounded
  for display; constraints use unrounded geometry. `chosen` is the first
  supplied candidate passing all goals; `null` means inspect the
  alternatives and conditions without an action suggestion.

This cannot choose an in-game time from a desired solar direction.
It has no information about exposure, weather, caster meshes, material,
light falloff, fixture reach, or other objects. Even a control free of
modeled shadow can still change in actual footage. A
[practical lamp mark](practical-layout.md) locates a **fixture pivot**,
not the emitter itself; do not assume it is a point light at that
coordinate. Use actual independently sampled light/camera conditions and
fresh images when a setup permits. Compare a focus region and an
unchanged control separately, and check cleanup if you staged anything.
`visualConfirmed` and `lightControl` always remain null.

`node --test tools/tests/shadow-plan.test.mjs` checks analytic point,
directional and rotated-wall cases and the real offline MCP entry point
with an authored set and a negative control. No game, renderer,
or simulator evidence is implied.
