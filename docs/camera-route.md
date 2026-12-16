# Route an aimed camera around a supplied prop

Use `camRoute.plan` when a straight dolly line crosses an authored obstacle
or briefly loses a chosen sight point. This designs a **camera-only** move
through a supplied proxy set. Unlike [tracking.plan](tracking.md), it invents
candidate detour waypoints for a stationary subject; unlike
[dolly.plan](dolly.md), you don't need to guess all the intermediate keys
first.

```js
const subject = {
  min:[-.5,-.5,-.5], max:[.5,.5,.5],
  frame:{pos:[0,8,2],rot:[0,0,0]}
};
const screen = {
  min:[-1,-1,-1], max:[1,1,1],
  frame:{pos:[0,-4,2],rot:[0,0,0]}
};
const shot = camRoute.plan({
  start:[-5,-4,2], end:[5,-4,2], aim:[0,8,2],
  boxes:{subject}, blockers:[screen],
  heights:[2], lenses:[40,50,60]
});
return shot.state === "planned" ? {
  direct:shot.direct,
  route:shot.route,
  sample:camRoute.frame(shot,1.3)
} : shot;
```

Here the straight path intersects the screen. The selected path uses the
farther side of the screen so the camera stays outside its padded box and
keeps the fixed point in view of the **proxy**. An oriented box from
`setLayout.plan(...).marks.screen.box` also works; the module tests its
declared yaw rather than silently treating it as world-aligned.

## Choose a proxy and review the result

- **Set geometry:** give 1–4 stationary framed boxes and at most four
  upright blocker boxes. A box is local `min/max` with
  `frame:{pos,rot}` in world XYZ and order-2 XYZ degrees. Blockers may yaw;
  cast boxes can have full rotation. Don't include an intentional
  occluder, such as a reveal screen that should hide the subject, in the
  sight exclusion for that beat; use the [reveal planner](reveal.md) for
  deliberate concealment.
- **Waypoints:** start and end are required. At most eight explicit
  `via` points and corners of padded blockers form the finite candidate
  graph. Corner waypoints are generated at the 1–3 explicitly supplied
  `heights`; default is the start's height. For unmodeled ceilings,
  use only elevations appropriate to the authored draft. Moving between
  supplied elevations is allowed along a straight segment. A
  `standOffM` offset puts a corner slightly beyond the padded blocker.
- **Travel and sight:** a straight camera segment is clipped against
  each blocker padded by `radiusM` along its local axes. This is
  conservative around the corners, not a physical camera model. Each
  fixed `sightPoints` point (default is the aim point) forms a triangle
  with both ends of a camera segment. Clipping that whole triangle
  against the original blocker detects even a thin obstruction between
  clear endpoint rays. Add up to five declared points. Clearing those
  fans does **not** establish that the full subject is unobstructed.
- **Framing and speed:** project all box corners at sampled positions, with
  one of 1–5 supplied vertical `lenses` for the whole track. Apply
  `aspect`, `margin` and min/max projected heights. The camera moves along
  linear segments; use `speedMps` and `maxTurnDegSec` to bound segment
  pace. A conservative derivative bound also rejects movement through
  a nearly vertical or coincident aim line. The final candidate is
  rechecked through [dolly.plan](dolly.md) with its lens pinned and its
  actual timeline timestamps. This is not a continuous frustum proof
  or a smooth acceleration guarantee. Replacing linear edges with a
  spline discards the original path and fan checks.

`direct` says why the straight shortcut failed, independently of whether a
detour succeeded. The planner searches the tested waypoint graph for a
low-duration route with at most eleven edges and the requested time/lens
bounds. A block means no route in the tested graph, not no possible route
in the level. `budgetHit` / `edge-budget-incomplete` signal incomplete
search; they do not prove an impossible shot. A resulting route in that
case still passed every check on its own tested edges.

The resulting `sequence` is a camera-only draft. Use `camRoute.frame` with
the same-script original to scrub it. Do not treat the proxy verdict, an
authored box or a clear declared sight point as permission to control a
running camera, loaded map clearance or evidence of any visible action.
Confirm actual geometry and inspect fresh footage separately.

Run `node --test tools/tests/camera-route.test.mjs` for a fictional solid
detour, a thin obstruction that both endpoint rays miss, an elevated
alternative, and the actual disconnected MCP endpoint using a set draft.
There are zero game requests in that regression.
