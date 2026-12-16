# Reach around a scenic edge without sending the elbow through it

A hand can travel clear of a bit of scenery while the forearm
passes through it. `reachRoute.plan` searches a small graph of
authored fingertip marks for a **virtual two-link arm**. It checks
the whole modeled arm, not just the tip or the poses at the
marks. The result is a geometric rehearsal, not a playable
animation or a real-world clearance decision.

```js
const p=reachRoute.plan({
  root:[0,0,1],pole:[0,0,1],lengthsM:[.6,.6],
  radiusM:[.025,.025],gapM:.01,
  marks:{start:[-.28,.6,1],inside:[0,.28,.9],end:[.28,.6,1]},
  links:[["start","end"],["start","inside"],["inside","end"]],
  from:"start",to:"end",
  obstacles:{screen:{min:[-.05,.39,1.17],max:[.05,.51,1.39]}}
});
if(p.state!=="planned")return p;
return {route:p.route,shortCut:p.obstructions[0],mid:reachRoute.at(p,p.distanceM/2)};
```

The fingertip's direct path misses the small invented screen,
but the forearm swings through it. Taking the inside mark
avoids that modeled conflict. Nothing here determines where
the performer actually stands or whether something is reachable
with a live game rig.

## Provide a fixed bend model and hand marks

- `root:[x,y,z]` is a fixed shoulder or hip point in world metres
  (±250). `lengthsM:[upper,lower]` gives two virtual lengths
  (0.05–3 m). `radiusM:[upper,lower]` gives a capsule radius for
  each link (0.005–0.5 m). The capsule extends beyond the
  link endpoints by its radius; input box/actor geometry is your
  own drawing, not true body geometry.
- An explicit nonzero world `pole` chooses the side of the
  elbow. The root-to-tip vector must remain at least
  `minPoleDeg` (1–80°, default 10°) away from parallel and
  antiparallel alignment. `flexDeg:[min,max]` gives allowable
  bend from straight (0.25–179.75°, default [5,153]).
  The tool will not silently flip the elbow or solve a different
  branch at a difficult point.
- Give 2–18 named `marks` with fingertip XYZ positions and
  distinct `from` and `to` labels, and 1–48 authored directed
  `links:[[from,to],...]`. Add both directions if both can
  be considered. A link is a straight line at least 0.005 m.
  The shortest certified path is chosen within `maxHops`
  (1–12, default 8), preferring fewer links on an equal modeled
  distance. The tool doesn't invent a hand mark or a curve.
- Named `obstacles` are 0–10 boxes with local `min,max`
  coordinates, optional world `origin:[x,y,z]` and fixed
  `yawDeg`. Default origin is zero and yaw is zero, so plain
  min/max can describe world boxes. Positive yaw turns local
  right toward world +Y. `gapM` (0–1, default .03) is extra
  modeled separation beyond each link radius. Obstacle and mark
  IDs start with a letter and have at most 24 letters, numbers,
  underscores or dashes.

## Keep proved clearance separate from unresolved geometry

Reach and bend limits are checked analytically along each whole
linear tip interval. At any inspected pose the capsule clearance
uses exact distance from its link segment to each supplied box,
minus the modeled radius. To screen **between** poses the planner
bounds joint motion on the interval using the length,
reach and pole geometry. A sufficient bound certifies that interval;
an insufficient estimate can be subdivided. A sampled conflict
returns a link fraction `u`, which is not the first contact time.
A witness may be reach, bend pole, upper arm or forearm. It is not
a recommendation to manipulate a real arm.

A finite depth and work budget (`maxDepth`, `maxWork`) keeps the
proof bounded. Unresolved intervals stay `inconclusive`, not
clear. A longer certified path can be usable in the model even
when a potentially shorter route was unresolved; in that case
`shortestProven:false` preserves the uncertainty. The minimum
certified gap is a conservative lower bound; it may be null if
there are no modeled obstacles.

`reachRoute.at(p,distanceM)` scrubs root, elbow and tip along
the original successful route by traveled fingertip metres, not
clock time. `reachRoute.edges(p,offset,limit)` pages edge
verdicts even when the original attempt blocked. A sharp turn at
an authored mark is not retimed or smoothed by this tool. Check
tempo, both arms, body motion, actual touch, visibility, game rig
support and cleanup separately. No call reads or changes a game
state, simulates a real person, or proves collision-free motion.
