# Scout a shot through more than one opening

`portalShot` answers a geometric question: **from this candidate mark, how
much of this modeled subject plane could be seen through these particular
openings, in order?** It is useful for a long hallway reveal, a window
beyond a doorway, or a shot that must retain a small sign or face behind
another set piece. It never acquires the camera or reads a rendered image.

```js
const q = {
  target:{y:10,min:[-2,0],max:[2,2]},
  portals:[
    {id:"near",pos:[0,2,0],min:[-.8,.5],max:[.8,1.5]},
    {id:"far",pos:[0,6,0],min:[-.8,.5],max:[.8,1.5]}
  ],
  views:[{id:"center",eye:[0,0,1]},{id:"side",eye:[1.5,0,1]}],
  details:{face:{min:[-.2,.9],max:[.2,1.2],minFraction:1}}
};
const p = portalShot.plan(q);
if (!p.recommended) return p.views;
const a = portalShot.check(q,p.recommended.id);
return {view:p.recommended.id,areaFraction:a.fraction,details:a.details};
```

The example keeps 52% of the subject plane from the centre mark and all of
the authored face patch. The off-axis mark misses one of the openings.
These are synthetic dimensions, not facts about a game location.

## Describe the view in a local stage frame

- Optionally give `frame:{pos,yawDeg}` for world placement. All geometry
  below it is authored stage-local X/right, Y/forward, Z/up in metres.
  If not supplied, the frame is at world origin. Candidate eye points
  and a subject centre are reported in world coordinates as references,
  not a camera travel command or necessarily an unobstructed aim point.
- `target` is a subject rectangle `{y,min:[x,z],max:[x,z]}` lying on a
  constant-Y plane. Supply up to eight named `details` rectangles within
  it, each with a minimum visible fraction (default 1). The whole subject
  has a separate `minFraction` (default 0.1). Fractions are measured
  **on the subject plane**, not in a final image.
- `portals` lists 1–8 upright rectangular openings in the intended
  crossing order. An entry has a distinct `id`, local `pos`, optional
  `yawDeg`, and `min/max` in the opening's own horizontal/vertical X/Z
  coordinates relative to its pose. The inward `edgeInsetM` (default
  0.02) reserves a lip on all four sides. A full opening must be between
  the eye and the target plane, at least 0.02 m away from each projected
  reference boundary along stage Y. If the geometry is outside that model,
  the result is inconclusive rather than projecting it behind the viewer.
- `views` holds 1–24 named, supplied eye marks. Of the views meeting the
  global and detail minimums, `plan` recommends the one with greatest
  global visible fraction. It doesn't search unspecified camera coordinates.
- `blockers` optionally names up to 16 fully opaque upright box proxies:
  `{pos,min,max,yawDeg?}` with all three local box extents and an authored
  pose. Distinct from the openings, these explicitly obstruct rays.
  Boxes wholly behind the eye or beyond the subject are not blockers.
  A box crossing the subject plane is clipped there first. A box crossing
  the near-eye plane causes an inconclusive result, not a cleared sightline.

## Inspect without claiming rendered visibility

Each opening projects into a polygon on the target plane. Intersecting them
retains a bundle of possible rays, not just the centre ray. For crossed or
angled portal planes, geometric crossing order can change across that
polygon; the planner clips to the part with the declared order.
`orderTrimmedM2` names the area removed by that check. The planner subtracts
the **union** of modeled blocker silhouettes from the resulting polygon
before checking the subject and details. It reports the remaining polygons
in subject-plane metres and stops rather than returning a partial estimate
when fragmentation exceeds `maxFragments` (default 64).

A `screened` view passes this supplied geometry model only. The tool does
not infer unmodeled wall faces, glazing, opacity, lens FOV, aperture, actual
camera clearance, movement, animation, lighting or captured pixels. A
world camera aimed at the subject centre might still miss a visible
off-centre patch. Use a separate composition and rendered check. A
`blocked` or `inconclusive` check can have `fraction:null` when no
usable remaining polygon was evaluated. Results deliberately keep
`executed:false`, `visualConfirmed:null` and `worldClearance:null`.

The portable tests are `node --test tools/tests/portal-shot.test.mjs`.
