# Anamorphic graphics across a virtual set

A hero shot can make a painted stripe on two different walls look like one
continuous shape. `projectionMap.plan` computes those physical fragments once.
`projectionMap.preview` moves the **view of those same fragments**, not the
paint, so a second camera can reveal parallax, gaps and modeled obstruction.
It is for planning things such as a match mark around a corner, an intentionally
anamorphic logo, or a floor graphic spanning raised platforms.

Both calls are offline. They use authored opaque plane faces and a perspective
camera, not the game render, material system, mesh, real projector or capture
helper. They never paint anything or change a camera. They are not tests of
readability, actual visibility, occlusion by objects you did not supply, light,
or decal support.

```js
const hero = {pos:[0,0,0], target:[0,1,0], fov:90, aspect:1};
const spec = {
  hero,
  surfaces: {
    left: {use:"receive", outline:[[-5,5,4],[0,5,4],[0,5,-4],[-5,5,-4]]},
    right: {use:"receive", outline:[[0,9,5],[6,9,5],[6,9,-5],[0,9,-5]]},
  },
  art: {headline:[[.25,.25],[.75,.25],[.75,.75],[.25,.75]]},
};
const heroMap = projectionMap.plan(spec, {region:"headline", limit:8});
const alternate = projectionMap.preview(spec, {
  ...hero, pos:[2.5,0,0], target:[0,7,0],
});
return {heroMap, alternate};
```

- **Camera:** world-space metres, vertical field of view in degrees (10–130),
  aspect width over height, optional `up` and `nearM`. Defaults are 16:9,
  world +Z up and a 5 cm near plane. A vertical view needs a nonparallel
  explicit `up`.
- **Stage:** 1–12 named strictly convex opaque planar polygons with 3–8 ordered
  world vertices each; winding is immaterial and both sides are considered
  opaque. The first three vertices must define a well-conditioned plane.
  An outline labelled `receive` can take the graphic; a `block` outline can
  hide it but never receives it. An OBB supplied by `setLayout.plan` is a
  starting point for authoring a particular planar face, not evidence that
  the object's full model mesh is flat or sufficiently large.
- **Graphic:** 1–8 named non-overlapping strictly convex polygons, 3–8 source UV
  points each, `[0,0]` top-left, `[1,1]` bottom-right. UVs from −1 to 2 can
  express deliberate overscan. Break a concave design into adjacent convex
  pieces. This maps flat regions, not text, alpha layers or pixels.
- **Plan result:** `mapped`, `blocked`, `ambiguousDepth`, `uncovered` and
  `offFrame` are fractions of the original region, before viewport cropping.
  They partition that region (within numerical precision). A coplanar
  overlap is ambiguous, not resolved in array order. A nearer third face
  can hide a tie. Tilted planes can change depth order even inside a single
  region; those fragments are clipped at the crossover, rather than choosing
  one depth for the whole region. A partial plan repaints only mapped parts.
- **Mesh:** with `{region,offset,limit}`, page up to eight triangles of one
  region at a time; follow `nextOffset`. Triangles give the receiver,
  original screen `uv`, world vertices and hero-camera forward `depthM`.
  Flat filled triangles reproduce the modeled painted regions. For a renderer
  that consumes a textured mesh, use projective coordinates: at each vertex
  turn `[u,v]` and `d` into `[u*d,v*d,d]`. Interpolate that triplet in
  world space (or as perspective-correct vertex attributes), then divide by
  its third component. Direct interpolation of the vertex UVs alone distorts
  artwork on receding surfaces. Use the same specification for every page;
  keep precise geometry inside the MCP script or use the observation transport
  for reuse rather than copying rounded console numerals.
- **Preview:** `shownViewArea` and `offTargetViewArea` are fractions of the
  second frame, not of the source graphic. `targetAgreement` is visible paint
  inside the desired original UV outline divided by original design area;
  `targetInFrame` is how much of that desired area fits the frame at all.
  `inFrameIoU` is the painted/desired intersection over union inside that
  frame; an empty union is null. It measures geometric placement agreement,
  not perceived quality. The supplied faces occlude independently in the
  second camera. No lost or invisible painted area is silently reauthored
  to suit it.

The compositor clips geometry against the near plane and frustum before
perspective division. It uses affine reciprocal forward depth to compare
planar intersections, so coverage is not a ray grid estimate. Faces passing
through the optical centre project to lines, and very small cells below
numerical tolerance do not count as measurable paint. Anything in front of the
near clipping plane, transparent or curved geometry, omitted blockers, and
rendering effects are outside this model. If the bounded polygon operation or
fragment budget is exhausted the result is `incomplete` with no partial metrics
or mesh to treat as a pass. Evidence fields for real visuals remain null.
