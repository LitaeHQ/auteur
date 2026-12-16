# Choreograph several props or actors around a moving lead

Set one moving frame and arrange the cast around it. A banner carried
beside a turn, an unfolding line of props, or a group in a procession
does not usually move along the chords you would get by entering only
its world-space endpoints. Use `formation.plan` to author the motion,
bound that difference, and export a reusable
[motion score](motion-score.md) for a new set.

```js
const p = formation.plan({
  anchor:{origin:[12,20,1],headingDeg:30},
  roles:{
    cart:{offset:[0,0,0],radiusM:.25},
    banner:{offset:[1.5,0,0],radiusM:.2},
  },
  keys:[
    {atMs:0,offset:[0,0,0],yawDeg:0},
    {atMs:1600,offset:[2,1,0],yawDeg:90},
  ],
  maxErrorM:.08,
});
if (p.state !== "planned") return p.failure;
const mid = formation.at(p,800);
const secondSet = motionScore.place(p.draft,{
  anchor:{origin:[50,60,2],headingDeg:90},
  keepOut:[], // supply the new stage's constraints before a real rehearsal
});
return {atTheTurn:mid, secondSet};
```

The left-to-right offset between the cart and banner follows the anchor's
yaw, so the banner takes the wider curve. One role can have a zero local
offset, but a real entity does not need to be attached to a lead prop.
The moving frame can be entirely conceptual.

## Author the formation in stage coordinates

- Give 1–4 named roles. Each starts at model-pivot `offset` in metres
  relative to the moving frame, with optional local `yawDeg`. Supply a
  sphere `radiusM` that conservatively encloses the role about its
  pivot (0.01–10 m). A circle cannot substitute for a sphere if the part
  extends above it. The draft includes additional curve-error padding;
  do not strip it to get a clearance pass.
- Give 2–8 authored keys from 0 to 30,000 milliseconds, at least
  50 ms apart. At each key give the moving frame's `offset` relative
  to the stage's `anchor`. Use `yawDeg:360` after zero for one explicit
  full turn, not `yawDeg:0`. Use the narrow unwrapped rotation you
  want across a compass wrap. When omitted, the previous yaw persists.
- Change a formation at a key with
  `shape:{banner:{offset:[2,.5,0],yawDeg:-15}}`. Unspecified roles and
  fields retain the previous authored values. Between keys the moving
  frame's position and yaw and each role's local offset/yaw interpolate
  linearly. A role's world position generally follows a **curve**.
  Everything stays upright. This tool neither steers an actor nor tells
  one to face along a path automatically.
- Give the destination's modeled `keepOut` spheres with the normal
  motion-score fields. `clearanceM` defaults to 0.03 m. The existing
  placement planner checks the continuous piecewise-linear draft path
  with enough extra radius per role to contain its authored curve.
  Deliberate close contacts may need a different geometry model, not
  arbitrarily smaller declared roles.

## Read the bound and preview the result

The planner subdivides each authored interval together for all roles,
retaining every authored key. It uses a curvature bound for a linearly
spinning and shifting offset, compares the actual persisted millisecond
intervals, and includes rounding of the persisted 3D key positions.
It also limits yaw change per retained span so the exported score's
shortest-arc interpolation cannot reverse a requested full turn. It
does not use a sparse set of sample poses as proof of the error bound.

`summary.boundsM` gives the conservative modeled position error for
each role. `summary.padM` gives the radius increase used when checking
the draft. `maxErrorM` defaults to 0.08 m and `maxKeys` to 12. If
the precise curve needs too many equal subdivisions, you get a
`key_budget` reason, not a silently coarser path. Split the shot,
shorten the tether offset, reduce the angle, or choose a larger error
bound only if the resulting padding is acceptable.

With the original report, `formation.at` shows the exact chosen
formation model and baked pivots independently at any authored time,
including a draft blocked by modeled clearance. This can supply frame
poses for a [proxy playblast](proxy-playblast.md). A successful portable
draft can be re-used at another origin/heading with `motionScore.place`.
Use the same timing for the documented error bound, and always supply
the new destination constraints. Further retiming should be checked
against the intended beats and render.

The path is a reusable offline draft. Nothing is bound, attached, driven
or rendered in the game. It does not establish a pose provider, terrain,
collision meshes, acceleration, wayfinding, an intentional appearance
or actual visibility.

Run `node --test tools/tests/formation-score.test.mjs` for curves,
formation changes, full winding, collision-padding counterexamples and
a real disconnected formation-to-motion-score MCP run.
