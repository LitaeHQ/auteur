# Rehearse a rider on a moving scenic platform

A gallery guide steps onto a revolving stage at the first wing, rides an
off-centre mark through the shot, then alights at the second wing. The
important constraint isn't the positions at either end: while aboard,
the performer has to follow the *moving deck*, not a fixed spot in the
room. The dismount also has to start without snapping their body heading
or cutting through a declared scenic column.

```js
const p = platformRide.plan({
  durationS:6, boardS:.8, exitS:.8, minRideS:1.2,
  departuresS:[0,1.5], leavesS:[3,4], joinReachM:1.2,
  stage:{from:[0,0,0], to:[2.5,0,0]},
  platform:{start:[-2,0,0], velocityMps:[1,0],
    yawDeg:0, spinDegPerS:18, halfM:[.8,.7], markM:[0,.2]}
});
if (p.state !== 'planned') return p;
return {schedule:p.schedule, middle:platformRide.at(p,3)};
```

In this invented scene a departure at 0 s misses the moving dock, as
does the proposed 3 s dismount. The plan boards at 1.5 s, attains the
deck-local mark at 2.3 s, starts dismounting at 4 s, and reaches the
final fixed mark at 4.8 s. The actor moves in world space even during
the locked ride. Their yaw follows the deck during that phase.

## Describe the deck and joins

- `durationS` is the shot length (1–25 s). Give 1–12 distinct
  `departuresS` (start of boarding) and `leavesS` (start of dismount).
  `boardS`, `exitS` (0.15–4 s) specify transition lengths and
  `minRideS` (0.15–20 s) is required locked time. Branches are tried
  by earliest dismount, then earliest boarding; dates/times elsewhere
  in the production schedule don't enter the model.
- `stage.from` and `stage.to` are fixed XYZ marks at the deck's exact
  stated level. Optional `fromYawDeg` and `toYawDeg` are headings
  (default 0). The actor waits at the opening and closing marks.
  `joinReachM` bounds dock distance from the respective fixed mark
  at latch and release (0.08–4 m; default 1.2 m).
- The deck's `start` is the XYZ centre at 0 s, and `velocityMps` is
  constant world XY translation, up to 3 m/s per axis. `yawDeg`
  (default 0) and `spinDegPerS` (default 0, ±90) define rotation about
  its centre; positive yaw turns +X toward +Y. `halfM` is each
  half-dimension, `markM` is the deck-local XY lock position, and
  `markYawDeg` is the deck-local facing (default 0).
- `performer.radiusM` (default .24 m) and `gapM` (default .04 m)
  give a circular proxy footprint and buffer. Their sum must fit on
  the deck at the lock mark. `maxSpeedMps` (default 3) and
  `maxTurnDegPerS` (default 250) bound authored root motion. Optional
  `columns` supplies up to 12 named, static stage/world rectangles
  `{min:[x,y],max:[x,y]}`. Treat them as full-height through the
  performer; omit scenery that does not occupy that height.

Each transfer blends the relevant fixed pose with the *current* deck
pose on a quintic envelope. The position and yaw (mod 360°) match at the
joins, as do the first and second time derivatives. The model certifies
speed, yaw rate and circular proxy clearance continuously by bounding the
change between evaluated poses. A witnessed violation blocks the
candidate. Tangency or a threshold too close to certify can instead be
`inconclusive`. A selected certified pair may have an earlier unresolved
candidate (`optimalAmongSuppliedTimes:false`). An unsuccessful search
does not say anything about different timings or layouts.

## Check a supplied record without mistaking it for live evidence

`platformRide.at(p,t)` returns the original authored world pose and
platform frame at time `t`. At an exact boundary it reports the next
phase. `markLock` exists only while riding; neither transfer claims
support, contacts, step locations, or playable motion.

`platformRide.compare(p,{samples,maxGapS:.25,positionM:.08,yawDeg:5})`
compares up to 160 ordered rows with `atS`, performer `position`,
performer `yawDeg`, and separately supplied `platform:{position,yawDeg}`.
It checks both world poses and rider offset/heading expressed in the
supplied deck frame. Small separate world deviations can still give a
wrong relative lock. A sampled-model match requires coverage of the
curtain, all three phase interiors and boundaries, and a bounded
largest gap. Any measured mismatch takes priority over missing samples.
Generating rows with `at` is a synthetic positive control only.

Both calls need the original successful result in one invocation. There
is no rig, motion clip, balance, walkability, deck edge crossing check
during transfers, physics, moving-object collision, pathfinding, image
or live game evidence. It does not certify anything about people or
equipment on a real platform.
