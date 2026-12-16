# Design a matched shot and reverse shot

Use `eyeline.plan` when two performers have fixed marks, but their cameras do
not. It generates both camera poses and selects them **as a pair**, so one
well-composed portrait cannot hide a reverse that changes side or is much
larger. Start with a two-actor scene such as a dock worker asking another
worker a question and cutting to the answer. The coordinates and portraits
below are invented; neither actor needs to exist in the game to run it.

```js
const portrait = {min:[-.28,-.16,1.28], max:[.28,.16,1.83]};
const actor = (x, yaw) => ({
  frame:{pos:[x,0,0],rot:[0,0,yaw]}, eye:[0,0,1.66], portrait,
});
const draft = eyeline.plan({
  axis:["host","guest"], cast:{host:actor(0,-90),guest:actor(2,90)},
  duration:4, beats:[{at:0,role:"host"},{at:1.4,role:"guest"},{at:3.1,role:"host"}],
  keepOut:{
    divider:{frame:{pos:[0,.4,1.7],rot:[0,0,0]},
      box:{min:[-6,-.15,-3],max:[8,.15,3]}},
  },
});
if (draft.state !== "planned") return draft;
const edit = coverage.edit(draft.coverage);
return {side:draft.side, shots:draft.shots, match:draft.match, edit, windows:coverage.cutWindows(edit)};
```

This selects the **right side** of the directed horizontal line from `host`
to `guest`, and projects the host's intended look to screen right and the
guest's to screen left. The wall rejects the left approach. Forcing
`side:"left"` blocks the design; deleting the box to get a plan is not a
clearance check. Reversing the `axis` list renames the sides without moving
the wall. The two camera placements are static singles, not a path and not a
command to aim or move a character. A dialogue slate or realized camera
setup still needs its own review.

## What to supply

- Give exactly two distinct roles in `axis` and `cast`. `frame` is the proposed
  world pivot with rotation-order-2 `rot` in degrees. `eye` and `portrait` are
  in **that performer's** frame. The eye is a point strictly within a head or
  head-and-shoulders bounding box, not a bone query or measured pupil pose.
  The eyes must be separated by 0.18–60 m horizontally. `body` optionally gives
  a larger local box containing the portrait. Without it, `body[role]` in the
  result is `portrait-proxy`, so a conforming clean single can still contain
  an unmodelled shoulder or body. Using a full standing-body box for `portrait`
  designs a full-figure frame, not a close-up.
- `side` is `"left"`, `"right"` or `"either"` (default). `duration` is 0.1–600 s;
  the 2–12 `beats` start at zero, must be strictly ordered and must show both
  roles before the end. Default is two one-second beats. Consecutive beats of
  the same role use one held camera. There is no crossfade or timed game action.
- `framing` controls `aspect` (width/height, default 16/9), normalized `margin`
  (default .05), `eyeY` from the top (default .38), and `leadX` (default .62).
  The eye gets `leadX` in the right half when looking left, and `1-leadX` for
  the reverse. `height` of the **projected portrait box** defaults to [.28,.75]
  of frame height; `preferredHeight` defaults to .48 clamped to that interval.
  `minLeadRoom` (.16 by default) measures unoccupied **frame width from the
  portrait edge toward the intended look**, inside the safe margin. It does
  not mean that blank space contains no objects. `maxBodyTurnDeg` (180 by
  default) can bound the 3D difference from the supplied model-forward (+Y)
  to the other eye, a planning constraint rather than observed head ability.
- `keepOut` accepts 0–12 named `{frame:{pos,rot}, box:{min,max}}` boxes in world
  frames. A lens must be at least `minLensGapM` (.12 m by default) from each,
  and from the available body proxies. Lines from the lens to the selected
  portrait eye and four nearby points (left/right/up/down) cannot cross a
  keep-out or the counterpart body proxy. These are geometry samples, not
  actual space or renderer queries. `cleanSingles` (true by default) also
  rejects any positive projected footprint of the counterpart's supplied box
  inside the viewport. Set it false to permit a possible foreground intrusion;
  `counterpartFootprint` then describes the clipped projected envelope if one
  exists. This does **not** make a planned over-the-shoulder view.

## Tune and inspect a blocked design

`candidates` can replace the grid of `offsetDeg` (up to 5 from 8–79° away from
the other eye in XY), `distanceM` (up to 6 from .25–20 m horizontal),
`heightM` (up to 4 from −3 to +3 m lens rise relative to the eye) or vertical
`fov` (up to 4 from 10–110°). Each entry must be unique. At 480 poses per role
and side, the search is exhaustive **only over those candidates**. It solves
camera yaw/pitch from the requested eye pixel at each candidate; changing
subsequent FOV, eye placement or camera angle invalidates the plan. A
counterpart can be behind the lens; screen direction is the signed direction
of the perspective image immediately along the intended look ray at the eye,
not the raw projected coordinates of a point with negative depth.

`matching` constrains the pair after each single passes: `maxHeightDelta`
(default .10 of frame), `maxAngleDeltaDeg` (12° angle between the intended look
and the lens position), `maxElevationDeltaDeg` (12° difference in lens rise
angles), and `maxFovDeltaDeg` (18°). `preferredAngleDeg` is 32° by default.
Within those bounds the score favors preferred size and angle, smaller rise
angles, and pairs alike in size, look angle, elevation and lens. A coincident
pair cannot count as a cut even when desired look directions are opposite.
Inspect `diagnostics` to tell apart no valid single, a lens or sight ray
through a supplied obstacle, a counterpart entering frame, and two good
singles that cannot satisfy the pair constraints. Per-candidate counters
report the **first** rejection, not an exhaustive explanation of every pose.

Pass the full-precision `draft.coverage` to `coverage.edit` **in the same
MCP run**, or preserve it as unrounded data before reusing. The portable
boxes are recentered at each eye without changing their world corners; this
makes the coverage continuity axis the same line used to design the pair.
Keep its views marked with unknown world clearance. Separately check the
actual space and captures, and review whether the performers face and look
where intended. No actual sightline, actor identity, visual continuity,
rendering, contact, game support or simultaneous performance is established.
`gazeVerdict`, `visualVerdict` and `worldClearance` remain null.

`node --test tools/tests/eyeline.test.mjs` exercises the real disconnected MCP
with both valid and intentionally blocked drafts, and independently projects
the corners of pitched, rotated and asymmetric synthetic portraits.
