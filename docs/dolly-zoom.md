# Design a dolly zoom from the background change you want

A dramatic pullback can hold the hero's apparent size while letting
the backdrop loom larger. [dolly.plan](dolly.md) starts with a
supplied camera path. `dollyZoom.solve` works from the other end:
give it the **backdrop size change**, and it solves the camera
distance and focal change together. It emits authored virtual views,
not a real or in-game camera move.

## Make the display grow while the hero holds

This is invented stage geometry. The hero is a sphere, the display
is a flat frontal patch, and neither moves.

```js
const a=dollyZoom.solve({
  opening:{pos:[0,-6,1.3],fov:48,aspect:16/9},
  hero:{pos:[0,0,1.3],radiusM:.55},
  layers:{display:{pos:[0,8,1.3],sizeM:[2,1.5],safe:[.16,.16,.84,.84]}},
  driver:"display",keys:[{atS:0,factor:1},{atS:3,factor:1.28}],
  travelRangeM:[3,14],fovRangeDeg:[25,80]
});
if (a.state!=="planned") return a;
const views=[0,1.5,3].map(atS=>({atS,view:dollyZoom.frame(a,atS).view}));
return {a,preview:playblast.sheet({frames:views,width:320,height:180,
  boxes:{display:{min:[-1,-.01,-.75],max:[1,.01,.75],pos:[0,8,1.3]}},
  focus:["display"]})};
```

The displayed patch gets 28% taller in the model. The camera retreats
from 6 m to about 9.666 m and narrows from 48° to about 30.822°. The
modeled hero stays at about 20.7% of image height. This particular
proxy preview isolates the backdrop; it doesn't turn the sphere into
a rendered character. A smaller requested factor instead moves
closer and widens the lens.

## Control the move and the setting

- `opening:{pos,fov,aspect,rollDeg?}` fixes the original camera
  position and lens. It aims at `hero.pos` and keeps that orientation
  while translating along its own optical axis. FOV is **vertical**
  and aspect is width/height; optional roll is [−180°,180°].
  `hero:{pos,radiusM,safe?}` is a static sphere in world metres.
  A normalized `safe:[left,top,right,bottom]` (default
  [.05,.05,.95,.95]) must contain its projected rectangle.
- Use 1–8 named `layers:{pos,sizeM,safe?,heightRange?}`; each is a
  static rectangular patch **behind** the sphere's centre plane,
  parallel to the image plane. Sizes are [width,height] in metres.
  The optional safety rectangle and apparent height range are in
  normalized image coordinates. Choose one `driver` layer. Other
  layers can cause a refusal if they crop or grow beyond tolerance;
  their constraints are never silently dropped.
- Supply 2–16 `keys:{atS,factor}`, starting at 0 s, factor 1.
  `factor` is the driver patch's height divided by its opening
  height, not zoom ratio, subject movement, focal millimetres, or
  an absolute NLE scale. `ease:"smooth"` (default) or `"linear"`
  shapes interpolation **in that factor**, not in world distance.
- `travelRangeM` gives the allowed distance of camera from sphere
  centre. `fovRangeDeg` gives authored lens limits (default 10–130°).
  The opening must satisfy both. The result gives reachable
  `factorRange` after lens and modeled depth limits, before
  optional layers, speed and blocker checks.
- Optional `maxTravelMps` and `maxZoomStopsS` cap conservative
  continuous bounds on position and log-relative focal length rates.
  An overlarge upper bound is a refusal, not proof that the actual
  modeled peak has that value. Lengthen the move or ease the key
  changes; this tool does not move your authored beats. It doesn't
  certify acceleration or a physical zoom actuator.
- Optional oriented `blockers:{min,max,frame:{pos,rot}}` use local
  box extents and world pivots like [setLayout](set-layout.md).
  The total eye segment is checked against the boxes expanded by
  `clearanceM`. If `heroSight` is true (default), it also checks
  the longest eye-to-hero segment using a conservative sphere-radius
  expansion. Use false only if you deliberately don't want that
  proxy sight check. Neither check reasons about actual surrounding
  terrain, shadows or the visibility of the background layers.

## Why the lens curve is not a straight interpolation

Holding a sphere's normalized height fixes the tangent of half the
vertical FOV at every camera distance. That makes each farther
frontal patch's modeled height a strictly increasing function of
eye distance. Within the allowed positive depth interval the solver
inverts that function. It uses the intermediate **factor** to calculate
the camera and lens at every evaluation; directly interpolating the
returned distance and FOV keys generally changes the hero size.

Because the factor and corresponding per-layer rectangle are
monotone between each pair of authored keys, endpoint checks cover
the declared in-frame and height bands along the whole move. This
does not extend to an object rotating or moving during the take,
or a background not parallel to the view. Choose the simplest proxy
that matches what you're trying to compare. `visualConfirmed`
stays null.

`node --test tools/tests/{dolly-zoom,dolly,proxy-playblast}.test.mjs`
covers independent geometry and rate differences, a secondary-layer
refusal, clipped paths, and an actual disconnected proxy contact sheet.
