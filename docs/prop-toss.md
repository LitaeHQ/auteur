# Rehearse a soft scenic prop toss or bounce

Use `propToss.plan` to design the screen action of a soft ball, flower,
or other ordinary scenic prop reaching a catch mark. Give one or more
candidate catch times and optional bounce marks. The tool solves the
fictional path, checks the entire spherical proxy against your boxes,
and tells you which version fits. It does **not** make a real object or
a game object move.

This invented example reaches a small floor mark before the catch:

```js
const p = propToss.plan({
  start:[0,0,.7], catch:[1.175,0,.3560125],
  radiusM:.1, timesS:[.65],
  bounceMarks:[{id:"nearMark",near:[.8,0],withinM:.02}],
  bounce:{vertical:.65,horizontal:.75},
});
if (p.state !== "planned") return p;
return {
  bounce:p.events[0],
  before:propToss.at(p,p.events[0].atS,{side:"before"}).velocityMps,
  after:propToss.at(p,p.events[0].atS).velocityMps,
  catch:propToss.at(p,p.durationS).pos,
};
```

Here the model reaches `[.8,0,.1]` at 0.4 seconds and catches
the prop at 0.65 seconds. Other mathematical trajectories can arrive
at the same time and place but miss the authored bounce mark.

## Declare the fictional model

- Give world XYZ **centre** coordinates for `start` and `catch`, a
  sphere `radiusM` (.02–.5 m), and 1–8 candidate `timesS`
  (.15–3 s). Endpoints must be at least .05 m and at most 8 m above
  the proxy's floor-contact centre (`floorZ + radiusM`). The
  horizontal start-to-catch distance is capped at 12 m.
- An empty `bounceMarks` list means no bounces. Supply one or two
  rows to require exactly those counts. Each row may name an `id`,
  `near:[x,y]` with `withinM` (.001–2 m), and a
  `windowS:[from,to]` in take seconds. An omitted `near` permits
  any position for that bounce. `floorZ` is one flat supplied
  plane; no ramps, edge rebound, moving surfaces, or rolls.
- `gravity` defaults to 9.81 m/s² and can model a stylized scene
  (range 4–14). `bounce.vertical` is the declared fraction
  of vertical speed retained with reversed sign, while
  `bounce.horizontal` retains that fraction of horizontal motion
  in the same direction. They default to .65 and .8 and are not
  observed material properties. `maxSpeedMps` bounds all modeled
  segments and `maxCatchSpeedMps` caps the last pose; both are
  bounded to this ordinary low-speed scenic workflow.
- Supply up to 12 oriented obstacles as
  `{pos,rotDeg?,box:{min,max}}`, using model-local metres around each
  pivot and order-2 orientation. `clearanceM` is requested Euclidean
  gap between the model sphere and those supplied boxes. If a box
  represents the catcher or a floor, do not include an intended
  internal catch contact or duplicate the allowed bounce plane as an
  obstacle. The planner checks no bones, grip or floor support.

## How to read the result

For a fixed catch time the tool solves release and subsequent impact
times on the declared plane. It checks every retained root for the exact
bounce count and order, its marked timings and positions, the catch
and speed limits, and obstacle distance. Exact interpolated curvature,
not just endpoints or a bounding rectangle, matters: for each
segment the tool finds the extrema of squared sphere-centre-to-box
distance between the times when the closest box face can change.

`planned` chooses the lowest peak modeled speed among usable
trajectories for the supplied catch times, and then the earlier catch.
`events` gives the computed bounce times, centres and before/after
velocities. `closestObstacle` is the modeled minimum separation for
the chosen trajectory. `blocked` means no supplied time and inverse
solution met every requirement in this model; inspect
`search.examples` before shortening a path or changing a prop radius.
This is not a claim about all conceivable paths or actual contact.

Keep the original plan. `propToss.at(p, atS)` scrubs the predicted
centre. At an impact the default side is after; the before side has
the same position and different velocity. Use these times to place
draft editing or sound cues, and separately collect actual evidence
if one is later available. For an offline [proxy playblast](proxy-playblast.md)
use the predicted centre to move a radius-sized box; that display
illustrates the trajectory and does not render even the actual sphere
or game mesh.

The tool models neither mass, drag, spin, propulsion, material response,
real object handling, nor actual movement or visuals. It starts no
game or external process.

`node --test tools/tests/prop-toss.test.mjs` covers planted single and
double bounces, a rotated interior obstacle, independent Euclidean
corner clearance, speed limits, and real disconnected MCP pose reports
and a synthetic PNG with zero game traffic.
