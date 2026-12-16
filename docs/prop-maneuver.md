# Turn a bulky prop through a set

Use `maneuver.plan` to figure out where a solid scenic piece has to turn
before it crosses a doorway or passes under an overhang. A path clear for
a person's origin or a rectangle viewed from above is not enough. This
tool checks the supplied upright solid at the pose required to move it
between your marks. It works offline and emits no command that moves it.

This synthetic two-metre display must turn edge-on outside a 1.2 m opening:

```js
const obstacle = x => ({space:"stage",pos:[x,0,0],
  box:{min:[-1,-.2,0],max:[1,.2,3]}});
const p = maneuver.plan({
  anchor:{origin:[0,0,0]},
  prop:{min:[-1,-.28,0],max:[1,.28,1]},
  marks:{start:{at:[0,-3,0]},door:{at:[0,0,0],turn:false},finish:{at:[0,3,0]}},
  links:[["start","door"],["door","finish"]],
  yaws:[0,90,180,270],
  start:{mark:"start",yawDeg:0},end:{mark:"finish",yawDeg:0},
  obstacles:{left:obstacle(-1.6),right:obstacle(1.6)},
});
if (p.state !== "planned") return p;
return {route:maneuver.legs(p).legs, inDoor:maneuver.at(p,4.5).prop};
```

The rigid display turns to 90° at the start, slides to and then out of the
door without steering, and turns back to 0° at the finish. Each reported
yaw is relative to the stage; the scrubbed pose is in the world frame.
For a set that only needs the outcome, consider leaving out the second
turn by specifying the wanted arrival yaw directly.

## Give the planner real candidate space

- The stage anchor is world `origin:[x,y,z]` and optional `yawDeg`.
  Marks are stage-local `[right,forward,up]` in metres; +90° turns left
  from world +Y. Use 1–12 distinct named marks and up to 24 authored
  bidirectional links. A link translates the prop along a straight 3D
  path, keeping yaw constant. Marks are **pivots**, not floor points or
  bounds centres. Turns are allowed in place unless `turn:false`.
- Give 1–8 candidate stage-relative `yaws`, normalized modulo 360°.
  At a turn mark, a transition can go clockwise or counterclockwise
  between adjacent headings on the circle. Passing through an intermediate
  heading is permitted if both consecutive arcs are clear there. No
  simultaneous translation and rotation, pitch, roll, or deformation.
  `start` and `end` each name one mark and exact candidate yaw.
- Give the moving `prop` unscaled or already-scaled **model-local**
  `min/max` around its pivot, at the exact scale you want to test.
  Don't inflate it twice. Up to 16 upright solid `obstacles` each
  take `{space:"stage"|"world",pos,yawDeg?,box:{min,max}}`
  (default space is world). Use separate boxes for a shaped opening;
  a single outer box fills it completely. Do not model a traversable floor
  as a contacting obstacle if the prop is intended to rest on it.
- `clearanceM` defaults to .03 m (0–3). A gap counts only when at least
  one of the model SAT axes separates the boxes by more than that amount.
  A diagonal clearance can therefore be rejected conservatively. A
  horizontal overlap is not a contact when positive vertical separation
  meets the margin. A model shape cannot prove terrain support.

For a [set layout](set-layout.md) result `layout`, convert each wanted
static mark to an obstacle without losing its actual rotation or scale:

```js
const {min,max,frame} = layout.marks.myWall.box;
const wall = {space:"world",pos:frame.pos,yawDeg:frame.rot[2],box:{min,max}};
```

## Read the evidence and rehearse the shot

- **Translations:** For each supplied obstacle the planner intersects
  the time ranges when its lateral, depth and vertical projected
  intervals are too close. The intersection finds a blocker along the
  continuous segment, including between valid endpoints. `along` in a
  rejection witness is the fraction range on the examined direction,
  not a captured moment or an assertion of mesh contact.
- **Turns:** At an exact midpoint pose, a failed margin is a numerical
  counterexample. Otherwise, each point on the moving model lies within a
  known displacement of the midpoint solid for that angle interval. A clear
  midpoint **and** sufficient extra separation for that displacement
  prove clearance for that full interval. Tighter turns subdivide as needed;
  reaching the resolution or `turnBudget` (default 2,400, 1–8,000)
  without proof leaves the edge unresolved. A sample with no exact
  counterexample alone is not certified.
- **`planned`** uses only clear edges. The objective is least modeled
  time under constant `speedMps` (default 1) and `turnDegSec`
  (default 60). If unknown turns could make a faster route,
  `fastestProved:false` preserves that distinction even with a
  usable result. **`unresolved`** has no fully proved route but one
  might exist using unknown edges. **`blocked`** cannot be solved even
  with unknown edges in this supplied graph and motion model. Add a
  candidate mark, relax an overestimated box, or plan a different motion
  instead of treating it as a claim about all physically possible routes.

Keep the original plan in the same script. `maneuver.legs` returns the
sequence in pages (`{start,limit}`, at most 12); `maneuver.at` gives the
exact model pose at one second in the plan. To compose a shot, hand that
pose and the independently modeled scenery to [proxy playblast](proxy-playblast.md)
with camera poses you choose. The proxy uses invented solid geometry.
Neither tool verifies mesh, actual obstacles or support, camera footage,
game control or cleanup. Nothing starts or tests the game.

`node --test tools/tests/prop-maneuver.test.mjs` covers synthetic interior
translation and rotation counterexamples, headroom and slope, conservative
budget vs proof, reusing static authored scenery as route obstacles, and
a real disconnected MCP preview with zero addon requests.
