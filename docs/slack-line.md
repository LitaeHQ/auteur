# Rehearse a flexible scenic line between moving supports

A gallery has a fabric display hanging on a deliberately sagging cord.
As the two scenery stands move closer, the cord can droop onto a
foreground object even when both endpoint positions look fine.
`slackLine` chooses an offered virtual length, models each instant as
a catenary, and checks whether the whole modeled line clears the floor
and declared obstacles. No physical load or actually hung line is
measured or implied.

```js
const p = slackLine.plan({durationS:2,
  a:[[0,[-1,0,1.4]],[2,[-1,0,1.4]]],
  b:[[0,[1,0,1.4]],[2,[1,0,1.4]]],
  lengthsM:[2.8,2.2], floorZ:.45,
  boxes:{display:{min:[-.18,-.15,0],max:[.18,.15,.82]}}
});
if (p.state !== 'planned') return p;
return {length:p.lengthM, guide:slackLine.at(p,1,{count:17})};
```

In this invented stage, the 2.8 m line drops into the display's
clearance envelope. The 2.2 m one still has sag but passes above it.
`slackLine.at` provides a point guide you can use in offline set
planning. It doesn't create a prop or a physics object.

## Describe the set

- `durationS` is 0.12–22 s. Each of `a` and `b` is 2–10
  `[atS,[x,y,z]]` world XYZ keys in metres, covering both shot
  boundaries. At most 14 combined distinct times, 4 ms apart.
  Between keys each support translates linearly.
- `lengthsM` is 1–12 distinct candidate lengths from .07 to 18 m,
  tried in preference order. Length must cover the straight support
  span at every time. Horizontal separation must stay at least
  .06 m; approaching a vertical-line singularity is outside this
  model. Exactly taut support is modeled as a straight line.
- Optional `floorZ` sets the floor height. Up to 12 `boxes`
  `{min:[x,y,z],max:[x,y,z]}` are actual authored AABBs in the
  proxy set. The declared radius (`radiusM`, default .012) and
  clearance (`clearanceM`, default .02) add together. The floor is
  raised by that amount for a centreline check; all boxes expand by
  it along each axis (conservative around corners). This is not
  exact swept-tube distance near a rounded corner. The same rules
  apply at both endpoints; use clearance zones that deliberately
  leave room at your attachments.

The support-span maximum between time keys is a convex distance
bound; minimum horizontal separation is checked at its possible
interior critical point. For the catenary clearance, interval
arithmetic encloses the **whole** curve over time and along its
horizontal parameter. Clear boxes can be eliminated, and the
remaining rectangles subdivide in time or along the line. A blocked
candidate can give a sampled witness. Close to a threshold the
certificate can remain `inconclusive`; it doesn't silently mark
near tangency as a pass. A decision budget is optional
(`budget`, default 18,000 inspected rectangles).

`slackLine.at(p,t,{count:9})` exports 3–33 equal-arc-length samples
of the chosen virtual curve and its analytic lowest point. It needs
the original successful result in one invocation. Interpolation
between exported points is only a downstream proxy; the certificate
was for the modeled catenary itself. In failure reports
`lineFraction` is horizontal progress, not the arc-length fraction.

No attachment identity, tension, load, fasteners, stretch, moving
dynamics, wind, material thickness beyond the clearance proxy,
model collision, game call or rendered visibility is verified.
This isn't guidance for hanging or supporting real objects.
