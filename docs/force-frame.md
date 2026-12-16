# Forced-perspective camera alignment

`forceFrame` finds a camera position that makes foreground and background
marks line up despite their real separation. Use it to scout a miniature
against a larger backdrop, find the eye where two set pieces meet
visually, or discover whether the permitted rail can line up all the
marks at once. The result is a continuous interval, not a series of
sampled camera positions.

```js
// Design three corresponding points on two physical set layers.
// The points are synthetic; use authored set-survey coordinates in practice.
const intendedEye=[1.1,-.8,1.3];
const match=(near,multiple)=>({
  near, far:near.map((x,i)=>intendedEye[i]+multiple*(x-intendedEye[i]))
});

const p=forceFrame.solve({
  rail:{
    start:[-.4,-1.7,1.3],end:[2.6,.1,1.3],
    allowed:[[0,1]]
  },
  camera:{rotDeg:[0,0,0],fov:48,raster:[1920,1080]},
  pairs:{
    sill:match([.5,4.2,1.2],3),
    lintel:match([-.3,4.3,1.7],3),
    flag:match([1.5,4.6,2.1],2.65)
  },
  tolerancePx:[1.5,1.5]
});
if(!p.best) return p;
const at=forceFrame.frame(p);
const proof=forceFrame.preview(p,{pair:"lintel"});
return {
  status:p.state, eye:p.best.pos, spots:p.matchingRail,
  offsets:at.pairs, proxy:proof.review.image,
  visualConfirmed:proof.visualConfirmed
};
```

The example finds the eye at halfway along a 3.50 m rail. At 1.5 px
per-axis tolerance it can vary by only about 19 mm **total** along that
rail before one of the model marks stops lining up. The proxy contact
sheet shows near/far separately at a reference eye in the top row and
the corresponding marks at the chosen eye in the bottom row. Keeping
the plates separate deliberately avoids the near marker hiding the far
marker and being mistaken for a rendered match.

## Contract

- The camera translates from `rail.start` to `rail.end` in world metres
  at fixed `rotDeg` (degrees) and vertical `fov` (degrees). The raster
  determines aspect ratio and pixel units. Rail fraction `t` denotes
  position, not time. Independent `allowed` intervals can omit rails or
  mark authorized stations; the solver won't bridge gaps. It doesn't
  infer whether a physical route is safe.
- Each of 1–16 pairs needs two distinct world positions, `near` and
  `far`. Both marks must fit inside the supplied normalized `safe`
  rectangle (default full frame) and the configured `depthM` interval
  (default .05–500 m along the optical axis). The distance between their
  forward depths must be at least `minLayerGapM` (default 0.1 m).
  `tolerancePx:[horizontal,vertical]` applies in source pixels and can
  be overridden per pair. This is intentionally a rectangular pixel
  tolerance, not radial distance.
- Optional `protect` is a named map of oriented boxes with `pos`,
  local `min/max`, optional `rotDeg` and `safe`. Every corner must be
  within the box's authored safe frame and clip range, so an alignment
  that cuts off nearby set dressing can be refused even if the matched
  marks remain inside.
- `validRail` covers the structurally eligible spans after applying depth,
  safe frame and author limits. `matchingRail` is the subset meeting all
  pixel tolerances. `best.score` is the worst absolute axis error divided
  by its tolerance; roughly 1 is the threshold. `best.witness` names the
  limiting pair, and `preferT` chooses between numerically tied solutions.
  If not all tolerances intersect, an allowed compromise may still exist
  but `state` is `blocked`, not a pass.
- `frame` returns the exact projection on either layer and the signed
  difference `near - far` in pixels. Both `frame` and `preview` need
  the original plan object in the same invocation, and won't inspect
  positions outside the structurally safe rail. Preview needs a pixel
  aspect matching `camera.raster` and uses two modeled opaque **marks**,
  not a pair of finished pieces. The optional `referenceT` picks the
  comparison eye; by default it uses the eligible endpoint farthest
  from the chosen eye.

## Why interior solutions are not missed

A projected coordinate is affine in rail fraction divided by positive
affine forward depth. Subtracting the coordinates of two fixed world
marks cancels the quadratic numerator term: both marks experience the
same camera translation. The signed difference therefore has an affine
numerator and a positive quadratic denominator. Multiplying each
per-axis pixel inequality by this denominator gives two quadratic
constraints. Solve their sign intervals and intersect all axes, depth,
framing and eligible rail spans; a binary feasibility search locates the
minimum worst normalized error. Safe frame and depth constraints are
linear, and positive-depth box extrema are attained at corners.

This certifies alignment only in the declared pinhole model. It says
nothing about actual seam visibility, matching materials or light,
surface shape, actor motion, occlusion between models, lens distortion,
gimbal access, playable game cameras, or rendered/live results.
