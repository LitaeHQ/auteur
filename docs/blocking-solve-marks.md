# Find new marks around an aisle

[`blocking.fit`](blocking.md) moves the original formation as one group.
When only one person should move or the cast must spread out differently,
give `blocking.solveMarks` a shortlist of usable-looking spots and the
relationships each role should keep. It returns regular
`blocking.plan` input without moving or casting anyone.

Give **run** this offline example. The guest has only one allowed spot.
The solver puts the host across from the guest, and the usher steps away
from the aisle instead of closing it.

```js
const r = blocking.solveMarks({
  origin:[10,20,2],
  headingDeg:90,
  clearanceM:0.2,
  spots:{left:[-2,0,0], right:[2,0,0], aisle:[0,2,0], wing:[-2,3,0]},
  roles:{
    host:{allowed:["left","right"], prefer:[2,0,0], face:"guest"},
    guest:{allowed:["right"], face:"host"},
    usher:{allowed:["aisle","wing"], turnDeg:25},
  },
  aisles:[{from:[0,-4], to:[0,4], widthM:1}],
  spacing:[{roles:["host","guest"], minM:3.8, maxM:4.2}],
});
if (!r.feasible) return {why:r.reason, domains:r.domains, rejected:r.rejected};
return {assignment:r.choices[0].assignment, plan:blocking.plan(r.choices[0].spec)};
```

- **Spots:** one to ten named `[right,forward,up]` offsets from the stage
  origin, in metres. They describe actor origins, not floor heights.
  **Roles:** one to six. An `allowed` list names a role's spots; omitting
  it permits all supplied spots. Two roles cannot share one spot.
- **Preferences:** `prefer` is an earlier or preferred local position.
  Use `maxShiftM` with it to forbid moves past a chosen 3D distance.
  Without `maxShiftM`, preference ranks possibilities but does not veto them.
  A role can `face` a different role or set `turnDeg` relative to the set.
  Facing gives an actor heading, not a gaze, reading direction or performance.
- **Aisles and keep-outs:** aisle endpoints are local horizontal
  `[right,forward]`; width includes rounded ends. The solver leaves space
  for each actor's radius plus `clearanceM`. World `keepOut` circles stay
  put if the set is moved. Footprints are horizontal, so a different Z
  does not hide a conflict. The default actor radius is 0.35 m.
- **Spacing:** constrain horizontal centre-to-centre distance for a pair
  with `minM`, `maxM`, or both. This does not replace footprint clearance.
  A gap across an aisle does not imply a path or a clear line of sight.

The exact `feasible` count concerns only the spots and constraints supplied.
At most three choices are returned, lowest **total** 3D shift from
preferences first, then spot names in role-name order. A score of zero
without preferences means no preference was supplied, not that anybody
was already there. Inspect `domains` for rejected spots and `rejected`
for pruned assignment branches. If no joint placement works, there is
no default assignment.

Before using one of these specs on a real set, inspect the floor, actual
clearance and the intended subject/camera view again. A candidate derived
from sampled ground is not terrain, route, collision, visibility or cast
evidence. The result can feed `blocking.plan` without any game checks;
other operations require their own instructions, authorization and evidence.

Run `node --test tools/tests/blocking-solve-marks.test.mjs` for the
disconnected MCP test and the bounded search fixtures.
