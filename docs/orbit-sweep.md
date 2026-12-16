# Scout one continuous circular camera arc

Use `orbitSweep.plan` when you want a virtual camera to circle a
subject without corner-cutting. It looks for eligible **circular
arcs**, not an arbitrary sequence of detours, and aims at one stationary
centre throughout. It separately screens the camera position, a
padded sight envelope, and the framing of a supplied sphere.
The result is a plan for declared boxes, not a live preview.

## Go around a divider without putting it in the shot

This invented proxy subject is partly blocked by a rotated screen.
Find a long continuous arc on the permitted ring and view a few
representative poses.

```js
const p=orbitSweep.plan({
  subject:{pos:[0,0,1.3],radiusM:.55},
  rings:{wide:{radiusM:6,heightM:1.2,fov:46,aspect:16/9,
    startDeg:0,sweepDeg:360}},
  blockers:{screen:{min:[-.18,-.75,-.6],max:[.18,.75,.6],
    frame:{pos:[3,0,1.9],rot:[0,0,10]}}},
  cameraClearanceM:.15,minArcDeg:90
});
if (p.state!=="planned") return p;
const views=[0,.5,1].map(t=>({atS:t,view:orbitSweep.frame(p,t).view}));
return {arc:p.choice,preview:playblast.sheet({frames:views,width:128,height:72,
  boxes:{
    subject:{min:[-.25,-.25,-.35],max:[.25,.25,.35],pos:[0,0,1.3]},
    screen:{min:[-.18,-.75,-.6],max:[.18,.75,.6],pos:[3,0,1.9],rotDeg:[0,0,10]}
  },focus:["subject"]})};
```

The example keeps about 301° of the full turn. It excludes a short
part of the ring where the screen enters the sight envelope, not
just where the camera position hits it. The preview is a separate
proxy check of sampled pictures, not how the eligible arc was proven.

## Supply geometry and choose an arc

- `subject:{pos,radiusM}` is a stationary world sphere, possibly radius
  zero for a point. It is the entire silhouette assumption of the
  framing check. Choose a conservative radius if your proxy fit
  matters. The sphere is centred on the optical axis, so its projected
  bounds are constant around a fixed-radius, fixed-height orbit.
  Optional normalized `safe:[left,top,right,bottom]` must contain the
  centre strictly and defaults to [.05,.05,.95,.95]. Axial clipping
  is checked at .05–500 m.
- Supply 1–8 named `rings`. Their horizontal `radiusM` and vertical
  `heightM` are relative to the subject. `fov` is vertical in degrees
  and `aspect` is width/height. `startDeg:0` starts with the camera on
  the +X side; signed `sweepDeg` of up to 360° runs counterclockwise
  if positive and clockwise if negative, viewed from above.
- Name up to 12 oriented solid proxy `blockers:{min,max,frame:{pos,rot}}`
  using world pivots, ZXY rotations and local metre bounds, as
  [setLayout](set-layout.md) returns. The camera check expands each
  box by `cameraClearanceM`. The sight check expands each by the
  sphere radius plus optional extra `sightPadM` when tracing the
  central finite segment. Expansion is conservative for an entire
  sphere's family of sightlines. Don't include the subject itself
  in blockers as if it were a wall.
- The planner takes the longest allowed arc meeting `minArcDeg`
  (default 15°). A nominal boundary that contacts a blocker is
  unsafe. `trimDeg` (.02° default) keeps chosen subarc endpoints
  inside the open safe region. It is not a physical clearance.
  A partial authored sweep does not reconnect its two ends.
  On a full turn, a clear segment that crosses the authored seam
  is kept intact. Its fractional end can lie above 1; that
  simply continues around the same circle.
- The plan lists at most six subarcs per ring and an omitted count.
  `orbitSweep.arcs(original,ringId)` returns one ring's full set,
  including when all safe subarcs were shorter than the minimum.
  `safeTppb` stores inward endpoints in billionths of the authored
  sweep fraction for portable handoff; printed decimal endpoints
  may be rounded in chat. `orbitSweep.frame(original,progress01)`
  refers to progress within the **selected** arc, not the whole ring.
  Pass its resulting `view` to [playblast](proxy-playblast.md) at
  the matching projection aspect. It does not impose a speed or
  acceleration curve.

## What makes the interval continuous?

A rotating virtual camera's coordinates in each box frame are
sinusoidal. Its boundary crossings have analytic angular events.
For a sight ray from subject centre to camera, slab entry and exit
fractions can change order only when their ratios meet, change sign
or reach an endpoint. Those events also reduce to sine/cosine
equations. The plan partitions the requested sweep at all such
events (up to floating-point tolerance). It doesn't accept
a plan just because a set of spaced angle samples were clear.

The sphere and enlarged boxes are supplied assumptions. No actual
scene mesh, rendered visibility, animated subject path, real hardware
or game movement is supported. `visualConfirmed` stays null.

`node --test tools/tests/{orbit-sweep,camera-route,sightlines,proxy-playblast}.test.mjs`
covers a between-sample tiny blocker, seam crossing in both directions,
an elevated sphere-envelope obstruction, and disconnected proxy output.
