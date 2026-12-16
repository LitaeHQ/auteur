# Rehearse a rolling prop's painted reveal

A painted stripe on a rolling display sphere needs to face the camera
when the performer reaches a mark. A location match is not enough:
two equally long floor routes with different turn order can leave the
sphere in different orientations. `rollProp` plans that reveal using a
fictional rigid sphere and one supplied plane.

```js
const d=Math.PI/4;
const p=rollProp.plan({radiusM:.5, speedMps:1,
  marks:{start:[0,0],east:[d,0],north:[0,d],finish:[d,d]},
  links:[['start','east'],['east','finish'],
         ['start','north'],['north','finish']],
  from:'start',to:'finish',
  stamp:{local:[0,0,1],toward:[0,1,0],withinDeg:2}
});
if (p.state !== 'planned') return p;
return {route:p.route, reveal:rollProp.at(p,p.durationS)};
```

In this invented scene a route north and then east ends with the
painted +Z mark toward world +Y. East and then north instead leaves
it toward +X. The final centre and total distance are identical.

## Describe the plane, prop and purpose

- `radiusM` is .025–1.5 m and `speedMps` is .08–4. A unit XYZW
  `startQuat` (default `[0,0,0,1]`) maps the painted object's local
  directions to world. `stamp` optionally declares a nonzero `local`
  direction, a world direction `toward`, and an acceptance cone
  `withinDeg` (default 8). The cone constrains the final painted mark,
  not its lighting or actual visibility.
- Supply 2–18 named `marks` as `[u,v]` positions in metres and
  1–55 directed `links:[[from,to],...]` of 0.008–15 m. There
  are no implicit links. `from`, `to`, and an optional ordered
  `via` list (up to five) select the course. Routes may revisit a
  mark because their orientation can differ. The length limits
  `minLinks`/`maxLinks` default to 1/10, and `maxDurationS` defaults
  to 35 s.
- `surface:{origin,normal,right}` defaults to the world XY plane.
  Nonparallel directions define the normal, the projection of
  `right` onto the plane, and their cross product defines the
  other plane axis. The sphere centre is always one radius along
  the supplied normal from the calculated planar contact point.
- Optional `columns` supplies up to 12 named local rectangles
  `{min:[u,v],max:[u,v]}` extending through the plane's working height.
  `clearanceM` (default .02) adds to the sphere's circular footprint.
  Each link uses its exact minimum 2D swept circle-to-rectangle
  clearance for this model, including internal corner approaches.

On a straight segment, the world-space rotation axis is the plane
normal crossed with the direction of travel. The angle is distance
divided by radius, with no added twist about the surface normal.
The planner composes those rotations in path order, retaining the
changed orientation even after a return to the start. It uses
shortest-route search for the bounded declared graph. A cutoff
(`budget`, default 5000) is `inconclusive`, not proof of failure.
Direction and angular velocity can jump at the authored corners.

`rollProp.at(p,t)` returns world centre, the modeled plane contact
point and XYZW rotation. `rollProp.compare(p,{samples,positionM,
angleDeg,maxGapS})` accepts supplied `{atS,centre,quatXYZW}` rows.
It checks both position and orientation, tolerates quaternion sign
equivalence, and rejects a sphere that slides without the modeled
rotation. A sampled-model match needs opening, finish, interior
and junction evidence at bounded intervals; it isn't continuous
observation or proof of authenticity. Both calls need the original
successful same-invocation plan.

This model has no friction, inertia, forces, surface transitions,
collision response, engine pose, contact sensor, animated rig or
actual painted-pixel visibility. It does not verify game physics.
