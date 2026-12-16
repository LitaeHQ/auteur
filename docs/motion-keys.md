# Reduce a performance track without losing the action

An authored actor and their parcel may look fine at the beginning and
the end, yet a shortcut between them can introduce hand slip or cut out
a brief intended pause. `motionKeys` finds the smallest **shared**
set of keys that meets the time, geometry and rate tolerances supplied
for the shot. Use it when a procedural score or dense pose worksheet
needs to fit a smaller track accepted by another authoring tool.

```js
const p = motionKeys.plan({
  timesS:[0,.25,.5,.75,1,1.25,1.5],
  roles:{
    hand:{poses:[[0,0,1],[.25,0,1],[.5,0,1],[.6,0,1],
                 [.7,0,1],[1.1,0,1],[1.5,0,1]],positionTolM:.07},
    parcel:{poses:[[.1,0,1],[.35,0,1],[.6,0,1],[.7,0,1],
                   [.8,0,1],[1.2,0,1],[1.6,0,1]],positionTolM:.07}
  },
  pairs:{grip:{a:'hand',b:'parcel',positionTolM:.015}},
  keepS:[.5,1],maxKeys:5
});
if (p.state !== 'planned') return p;
return {keys:p.keysS, track:motionKeys.track(p,'hand')};
```

In this invented score .5 and 1 s are hard cue boundaries. Both tracks
keep those times. The independent tolerance says how far each marker
may move relative to its original path; the pair tolerance limits how
far the *displacement between two markers* may change. The latter
can force a key even when both independent errors are acceptable.

## Describe the source and what the shot must preserve

- `timesS` is a common sequence of 2–96 increasing source times
  starting at 0 (2 ms minimum separation, ending by 90 s). Give
  1–6 named `roles`, each with one `[x,y,z]` or
  `[x,y,z,unwrappedYawDeg]` pose per source time. Values are in world
  metres and explicit degrees. A role's yaw is either present on all
  poses or absent from all. +360° remains an extra turn and is never
  treated as an alias for 0°.
- Each role may set `positionTolM` (default .03), `yawTolDeg` when
  yaw is supplied (default 1), and optional `velocityTolMps` and
  `yawRateTolDegPerS`. Rate tolerances compare one-sided linear
  segment slopes; they don't enforce acceleration or jerk.
- `pairs` names up to ten relative pose checks `{a,b,positionTolM,
  yawTolDeg?}`. It preserves their world displacement vector, with
  optional unwrapped yaw difference when both tracks have yaw.
  This isn't a claim about a rotated socket or contact normal.
- `keepS` preserves up to 24 exact cue times, including in-between
  times. Up to 12 `pins` name `{id,role,relativeTo?,withinS,offsetM,
  positionTolM?,maxSpeedMps?}`. The expected XYZ is `offsetM` in
  world space, or that offset from the authored translated position
  of `relativeTo`. The pin is a requirement rather than a measurement.
  Both ends become exact keys; a zero-length pin is allowed. The
  source must itself satisfy the pin. A source contact failure
  blocks instead of being edited into a good-looking result.
- There are at most 120 total distinct candidate times after adding
  cue and pin boundaries. Added times split existing linear sections
  and must be separated by at least 0.1 ms from other distinct times.
  `maxKeys` is the required output budget, default 12.

For any proposed shortcut, both the original and the replacement are
piecewise linear. Between successive source times their error is a
linear vector, so its largest norm is at an endpoint, not unseen
in the middle. Slopes are constant on the original pieces and each
replacement chord; speed and yaw-rate error limits can be checked
on each overlap. A finite path search finds the minimum key count
among allowed times, preferring less peak normalized error among
equal-length choices. It doesn't guess new motion or cue times.

`needs-more-keys` reports the genuine minimum when it exceeds the budget.
The plan remains inspectable; the module doesn't silently loosen a guard
or truncate a curve. `motionKeys.track` provides exact key pages and
optional yaw data. `bodyTrackCompatible` means the complete returned
XYZ track fits the simple [`limb.plan`](limb-contacts.md) key shape;
pass only `{id,keys}` and do not assume that `limb.plan` interprets
the accompanying yaw. `motionKeys.at` compares both versions at a
requested time. Use the original same-invocation reduction for each.

This certifies only errors relative to supplied linear data, at
numerical tolerance. Cubic interpolation, ground or body collisions,
actual timing, force, live animation, contact and rendering are not
verified. If your destination changes interpolation, check it again.
