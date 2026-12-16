# Schedule a virtual camera to settle on its marks

Use `cameraSettle.plan` when you have positions and poses, but need to
decide **when a virtual camera can arrive and hold** without a hard start,
stop or lens change. It allocates holds and moves jointly against the
arrival windows. Competing translation, turn and zoom limits stay
separate. It doesn't control a camera or claim a usable game take.

## Let an edit beat dictate the last arrival

The final mark in this invented path must land at 4.6 s. The camera
starts with a hold before its first short translation and turn.

```js
const p=cameraSettle.plan({
  keys:[
    {id:"open",view:{pos:[0,-6,1.3],rotDeg:[0,0,0],fov:48},
      holdS:[.2,.6]},
    {id:"move",view:{pos:[1,-5,1.5],rotDeg:[2,0,12],fov:55},
      arriveS:[2.2,2.4],holdS:[.3,.5]},
    {id:"finish",view:{pos:[1.5,-4,1.5],rotDeg:[0,0,22],fov:60},
      arriveS:[4.6,4.6],holdS:[.5,.5]}
  ],
  limits:{translation:[2,5,20],rotation:[30,90,600],zoom:[1,3,20]}
});
if (p.state!=="planned") return p;
const views=[0,1.2,4.8].map(t=>cameraSettle.frame(p,t));
return {keys:p.keys,legs:p.legs,views};
```

The example arrives at the middle mark at 2.2 s, holds .3 s, and
arrives at the finish on time. At 1.2 s the first move is at its
midpoint and moving fastest (acceleration is zero at that instant).
Pass its returned `view` to [playblast](proxy-playblast.md) as a
rectilinear proxy view. The camera motion having a schedule does
not mean your subject is framed; inspect those proxy frames.

## Decide the tempo and space

- Supply 2–12 named `keys`, each with `view:{pos,rotDeg,fov}`.
  World positions are metres, ZXY rotations [pitch,roll,yaw] degrees,
  and FOV is vertical (10–130°). The first arrival is time zero;
  other `arriveS:[earliest,latest]` intervals default to [0,120].
- Optional `holdS:[min,max]` defaults to [0,0]. Optional
  `moveS:[min,max]` describes the move **from** that key to the next,
  default [0,120]. The last key has no move and uses its minimum
  requested final hold. Actual schedule is inside 120 s total.
- `limits` supplies [speed,acceleration,jerk] for each of
  `translation` (metres), `rotation` (degrees on the quaternion
  geodesic), and `zoom` (stops of relative focal length). Use rates per
  second, per second squared and per second cubed respectively. This
  is not focal millimetres, FOV degrees, exposure or camera motor
  power. The model measures zoom change as the difference in
  `log2(1/tan(verticalFov/2))`.
- Optional `blockers` are 0–12 oriented local boxes
  `{min,max,frame:{pos,rot}}` like [setLayout](set-layout.md) returns.
  `clearanceM` expands each OBB half extent by that amount.
  The entire straight eye path is tested, including between sampled
  frames. This padded box envelope is conservative; it doesn't reroute
  the move, replace [camRoute](camera-route.md) or test anything other
  than the declared proxy geometry.
- The result explains one blocker or binding timing limit if no move
  fits. `legs` reports analytic peak speed, acceleration magnitude
  and jerk magnitude. `keys` reports realized arrival and hold along
  with forward-reachable arrival windows. `arriveUs` and `holdUs`
  give rounded integer microseconds for chat transport; actual
  interpolation uses the original in-memory times.
- `cameraSettle.frame(p,atS)` scrubs the original success result in
  the same run. Its `rates` arrays are speed and signed tangential
  acceleration along the authored travel/turn/zoom direction. They
  deliberately don't pretend roll, pitch and yaw are independent
  motors. Exact pole orientations may have several equivalent Euler
  descriptions; returned `rotDeg` keeps the virtual view basis.

## How the move is bounded

The shared ease parameter is (10u^3-15u^4+6u^5) with zero velocity
and acceleration at each end. The position follows its straight
segment, rotation follows the shortest quaternion path, and focal
length follows the eased log-focal coordinate. Use additional marks
for an intentional turn beyond 180°. Each pose is a true settle,
not a pass-through spline control; the profile is C², not a promise
of continuous jerk through the next hold.

The solver converts the exact derivative extrema to minimum segment
durations, intersects each feasible sum with the following arrival
window, then works backward to realize the earliest feasible finish.
This avoids greedily reaching a mark too early to hit a later beat
when the next movement has a maximum duration.

No game collision, real stability, subject visibility, physical
hardware, actual shutter/exposure or live camera action is proven.
`visualConfirmed` stays null.

`node --test tools/tests/{camera-settle,camera-route,proxy-playblast}.test.mjs`
covers independent derivative checks, constrained arrival scheduling,
a yaw seam and a pole, a thin path blocker, and a disconnected MCP
proxy sheet made from the plan.
