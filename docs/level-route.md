
# Block a route through more than one scenic level

The shortest line on the floor plan can miss a ramp entrance or run the
performer through the upper deck. Use `levelRoute` to route one modeled
upright envelope between supplied platforms. Unlike a flat
[stage walk](stage-walk.md), the route has height and passes through
actual seams between modeled slabs. This is for fictional scene
rehearsal, not building design or real-world access.

This invented stage has two ramps. The shorter one has a small overhead
beam. The planner uses the side ramp and returns the precise points where
the upright envelope starts to rise and becomes level again.

```js
const b={
  anchor:{pos:[10,20,3],yawDeg:25},
  decks:{
    apron:{min:[-3,-2],max:[0,2],z:0},
    balcony:{min:[4,-2],max:[7,2],z:1}
  },
  ramps:{
    center:{from:"apron",to:"balcony",start:[0,0],end:[4,0],widthM:1.2},
    side:{from:"apron",to:"balcony",start:[0,1.28],end:[4,1.28],widthM:.9}
  },
  marks:{
    opening:{deck:"apron",xy:[-2,0]},
    last:{deck:"balcony",xy:[6,0]}
  },
  from:"opening",to:"last",
  envelope:{widthM:.6,lengthM:.5,heightM:1.7},
  blockers:{beam:{pos:[1.725,0,1.78],min:[-.018,-.35,0],
    max:[.018,.35,.15],yawDeg:15}}
};
const p=levelRoute.plan(b);
if(p.state!=="planned")return p;
const c=levelRoute.check(b,JSON.parse(JSON.stringify(p.steps)));
if(c.state!=="checked")return c;
return {steps:p.steps,path:p.localPath,
  track:levelRoute.track(b,p.steps,{speedMps:1.3,id:"balconyArrival"})};
```

## Model the stage you mean

- All input geometry is in one stage coordinate system, world scale in
  metres. +X is stage right, +Y forward, +Z up. Optional
  `anchor:{pos:[x,y,z],yawDeg}` maps the entire stage into world space
  (default origin and zero yaw); positive yaw turns right toward world +Y.
  The original geometry and route geometry are not queried from a game.
- Give 1–10 named `decks`, each an axis-aligned rectangle with
  `min:[x,y],max:[x,y],z` top elevation and optional `thicknessM`
  (.15 m default). Planar extents and elevation are within ±500 m.
  Decks remain solid for other levels: a higher deck can block headroom
  over a lower route. A floor that is not included is not inferred.
- Give up to fourteen named `ramps`. Each has `from` and `to` deck
  labels, `start:[x,y],end:[x,y]` seam centers, `widthM`, optional
  `thicknessM` (.15 m vertically), and optional `oneWay:true` to
  allow only from → to. Endpoints must lie on the appropriate opposite
  deck faces with enough width along each face. Ramps are aligned along
  stage X or Y, level across their width and slope uniformly between
  deck heights. A ramp has at least .05 m of run and .005 m of rise/drop.
  Use a different stage frame rather than silently treating a diagonal
  ramp as axis aligned. All declared ramps are solid, even when too
  narrow for the planned envelope or not on the chosen route.
- Declare 2–30 `marks` with `deck` and local `xy` and select `from`
  and `to` by mark label. Marks on different decks cannot connect
  directly, even if they have the same XY. The solver creates the
  approach/exit points for each ramp (`@rampName:from`, `@rampName:to`).
  Add interior marks around a blocker to offer detours within a deck.
  It does not invent a free path around unmarked corners.
- Supply `envelope:{widthM,lengthM,heightM,padM?,maxGrade?}`.
  Width and length are fixed along stage X and Y (0.02–12 m). The mover
  is always upright and does not rotate. For unknown heading, use a
  circumscribing square. `padM` adds space to each horizontal side and
  above (0.05 m default); no downward pad is added at the contact
  surface. A ramp must fit the padded cross-section and its grade
  `abs(rise)/run` must not exceed the modeled `maxGrade` (.35 default).
  This is a geometric constraint, not a human mobility standard.
- Optional `blockers` are up to 24 static upright oriented boxes,
  with stage `pos:[x,y,z]`, optional `yawDeg`, and `min/max:[x,y,z]`
  in local metres around their pivots. A box can describe a virtual
  header, wing, rail or set piece. The tool does not guess any of these.

## The continuous clearance and support checks

On a deck, keeping the whole padded footprint inside its rectangle at
both endpoints keeps it inside along a straight leg. At a ramp seam the
approach and exit marks hold the footprint on a supporting deck, and the
whole crossing width is inside the ramp/deck union. Through this join, the
envelope's bottom follows the **highest supplied surface under its
footprint**. The box can therefore be above parts of the sloped surface.
This bounds an upright box, not body posture or planted feet.

Static box intersections use separating axes and the vertical intervals.
A sloping slab is evaluated over the current overlapping footprint; it
is not replaced with the slab's full-height bounding box. The support
and slab height changes are piecewise linear, so collisions are checked
between every pair of knots, not merely at the marks or on a grid.
Contact without positive-volume intersection is permitted up to roughly
10⁻⁸ m numerical tolerance. A `span` in a failed report is a concrete
blocking interval in one subleg, not necessarily every blocked interval.

`planned` means a shortest path by modeled three-dimensional distance
through the finite named marks and ramp transitions. It does not mean
no other path exists if it reports `noModeledRoute`. `check` replays the
portable step list against the supplied new geometry, including the
correct start/end, seam links and directions. A level jump, a moved
beam or removed shoulder can invalidate an old plan.

`track` first rechecks the supplied step list, then returns `{id,keys}`
under `track`, with position keys `[seconds,[worldX,worldY,worldZ]]`.
It preserves all modeled slope knots at constant distance speed. Turns
and slope changes can be abrupt. Where `limbCompatible` is true the
format fits [limb.plan](limb-contacts.md); camera and limb timing are
separate. These are envelope-bottom positions, not assumed skeleton
origins. No physical traction, load, gait, actual steps, collision mesh,
navigation, game control or rendered visibility is established.

Run `node --test tools/tests/level-route.test.mjs` for rotated stages,
moving-interval blockers, a clear and blocked sloped underpass, disabled
or reversed transitions, alternative routing, edited replay rejection,
and the public disconnected MCP flow into a separate limb draft.
