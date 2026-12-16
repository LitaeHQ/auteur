# Authoring virtual footfalls

Use `gait.plan` to design which stepping marks to use and when to land.
For example, cut a performer climbing a set of uneven exhibition platforms:
the soles must fit wholly on their next marks, left and right must alternate,
the score must keep planned double-support periods, and each swing needs
enough time. The tool finds one compatible joint choice of authored marks and
times. It does not scan for platforms, extract skeletal motion, or walk an
actor.

```js
const g = gait.plan({
  durationS:3,
  supports:{
    floor:{center:[0,0,0],half:[.4,.2]},
    blue:{center:[0,.43,.18],half:[.34,.16]},
    rose:{center:[0,.78,.18],half:[.34,.16]},
    gold:{center:[-.13,1.15,.35],half:[.22,.16]},
  },
  marks:{
    l0:{on:"floor",xy:[-.13,0]},r0:{on:"floor",xy:[.13,0]},
    l1:{on:"blue",xy:[-.13,.43]},r1:{on:"rose",xy:[.13,.78]},
    l2:{on:"gold",xy:[-.13,1.15]},
  },
  start:{left:"l0",right:"r0"},
  steps:[
    {id:"blue",landS:[.55,.8],choices:["l1"]},
    {id:"rose",landS:[1.25,1.5],choices:["r1"]},
    {id:"gold",landS:[1.85,2.1],choices:["l2"]},
  ],
  limits:{maxSwingMps:3.5},
});
return g.state==="planned" ? {g,holds:gait.contacts(g)} : g;
```

## Give it ground geometry and time options

- Each of 1–16 support rectangles has a world `center:[x,y,z]` at its
  modeled top, `half:[halfWidth,halfLength]` in its yaw frame, and
  `yawDeg` (default 0, forward is +Y). Use upright top faces from
  [setLayout](set-layout.md) when you own the authored set. Mesh bounds are not proof
  of solid flat tops. Specify each of 1–32 marks by a support `on`, world
  `xy:[x,y]`, and an optional yaw (defaults to that support). An oriented
  sole must fit completely inside the support with `edgeM` inset. The
  foot's whole XY rectangle is checked, not just its mark.
- Name two initial marks with `start:{left,right}`. Provide 1–10
  step rows in intended order, each offering 1–6 alternative mark names and
  an inclusive absolute landing window `landS:[earliest,latest]`.
  `first` is left by default; subsequent rows alternate. Up to
  24 seconds, use a 0.05–0.25 s grid (default .1, max 240 intervals).
  Duration must land exactly on that grid. Allowed hold/swing durations
  must admit a grid value. The final landing leaves at least `finalBothS`
  for both feet before the take ends.
- Foot geometry (metres unless noted): `footHalf` defaults to [.065,.13],
  `edgeM` to .02, `strideM` to [.08,1.05] horizontally per same-foot
  relocation, `maxRiseM` / `maxDropM` to .32 each. Each same-foot yaw
  change is limited by `maxTurnDeg` (55). Double-plant stance checks left
  versus right with positive `stanceWidthM` (default [.16,.5]),
  `maxStaggerM` (.8), `maxPairYawDeg` (65), `maxStanceRiseM`
  (.35), and disjoint projected soles. Different heights do **not** make
  overlapping planted footprints acceptable within this model.
- Timing and swing: `bothS` defaults to [.1,.85] seconds between each
  landing and the next lift (and between time 0 and the first lift).
  `swingS` defaults to [.2,.7] seconds and `maxSwingMps` to 3
  modeled metres per second. A two-segment swing goes via a midpoint at
  the higher foot elevation plus `liftM` (default .1). Its path length
  sets the minimum allowed swing time, not just distance between endpoints.
  That apex is **not** a clearance claim. Yaw blends over the shortest angle
  but has no authored yaw-rate proof. `cadenceS` (default .6) is a soft
  preference for the elapsed time between adjacent landings, not a hard step period.

## Read the result and continue with other tools

Each valid search state retains the last two marks and the landing tick. The solver
compares entire feasible paths, minimizing squared cadence deviations plus a small
swing-length preference. A nice first step can be thrown out because the next one
can't land. Of clocks that realize a chosen landing, the witness uses a shortest
permitted swing with enough double support. This is a geometric score, not a claim
about realistic energy cost or gait appearance.

`blocked` reports invalid initial stance or the first unreachable step layer
with rejection classes. Read these as evaluated transitions, not counts of distinct
bad marks. `budget` means the bounded search stopped; it is not proof of
infeasibility. No partial score is returned in either case. Consider narrowing the
landing windows, widening a deck in the authored drawing, or offering alternate
marks rather than loosening checks without evidence.

`gait.contacts(g)` returns left and right fixed-tip hold lists ready to use
as **authored inputs** to [limb.plan](limb-contacts.md). Provide a separate
body path, offsets, link lengths and poles. Limb can still reject the holds
as unreachable from that body path. Its check doesn't fill swing gaps.
`gait.pose(g,[...times])` shows the two independent virtual feet. At exact
lift/landing, the tip is still on its corresponding mark; strictly inside a
swing it interpolates with constant linear speed along its two segments.
Both functions require the original successful result in one invocation.
For [spatial audio](foley.md) or an evidence sheet, the landing positions
and times are **cue targets**, not recorded footfall audio or proof of timing.

No real support, collision-free swing, body balance, planted limb orientation,
step animation, sole deformation, or in-game appearance is established.
`runtimeContact` and `visualConfirmed` are always null.
