# Rehearse where both eyes look in a close-up

A passing object can be visible and close to the right eyeline, yet a
character looks cross-eyed or stops tracking when their head remains
fixed. `binocularGaze` splits that work between a modeled neck
and two separate eye rays. It keeps both eyes on a caller-supplied
focus point, without inventing a game rig, target, or captured read.

```js
const p = binocularGaze.plan({durationS:2,
  head:[[0,[0,0,1.6]],[2,[0,0,1.6]]],
  target:[[0,[2,-1,1.8]],[1,[2,0,1.8]],[2,[2,1,1.8]]],
  neck:{yawsDeg:[-25,0,25],pitchesDeg:[0,8],
        maxRateDegPerS:[90,80]},
  eyes:{limitsDeg:[17,14],maxRateDegPerS:[100,100]}
});
if (p.state !== 'planned') return p;
return {head:p.keys,gaze:binocularGaze.at(p,1.25)};
```

In this invented shot the neck turns from -25° through 0° to +25°.
The two eye yaw values differ by convergence. At every instant, the
left and right rays each start at their own moving eye origin and
point toward the same authored target. The test is geometric; it
doesn't establish whether a viewer would find that gaze believable.

## Describe the authored shot and rig

- `durationS` is 0.12–20 s. `head` is the world XYZ path of the
  head rotation pivot, and `target` is the focus point path. Each
  is 2–10 `[atS,[x,y,z]]` keys, spanning the complete shot. Their
  union can have up to 12 times, with at least 4 ms separation. Use
  metres and one scene coordinate frame. Between keys both paths
  are linear. The tool doesn't track an actual face or object.
- `neck.yawsDeg` and `neck.pitchesDeg` are authored grid values
  from -165…165° and -65…65° respectively; choose up to seven
  values for each, and at most 28 pairs. Local +X is forward, +Y
  left, +Z up. Positive yaw turns from +X toward +Y; positive pitch
  looks up. This is a fixed yaw-then-local-pitch orientation; roll
  and spine movement aren't modeled. Neck angles vary linearly
  between selected key values. `maxRateDegPerS:[yaw,pitch]` defaults
  to `[100,80]`. Angular accelerations at keys are not bounded.
- The eye sockets are placed relative to the head from `eyes`:
  `separationM` (default .064) across the head, `socketForwardM`
  (default .075), `socketHeightM` (default .045). These numbers are
  customizable proxy dimensions, not measured anatomy.
- The eyes' symmetric `limitsDeg:[yaw,pitch]` (default `[22,18]`)
  and `maxRateDegPerS` (default `[120,100]`) apply independently to
  both eyes. `maxVergenceDeg` (default 24) bounds their horizontal
  convergence. `minTargetM` (default .14) and `minForwardM` (default
  .035) require the target to be sufficiently distant and ahead of
  each socket. Targets behind the rig are not reassigned.

The planner evaluates links between allowed neck poses at consecutive
times and chooses a whole sequence. Its preference is less eye
eccentricity at the path keys and smaller head turns. Angular and
rate limits are checked **between** keys as well: the exact local
target derivative plus an acceleration bound enclose unsampled eye
motion. It distinguishes a measured violation in the model from a
near-limit interval too tight to certify. `budget` (default 12,000
inspected subintervals) and finite angle grids are intentional.
`inconclusive` isn't a gaze verdict. A successful sequence can be
valid even if a different candidate couldn't be certified
(`optimalAmongSuppliedGrid:false`).

`binocularGaze.at` needs the original plan in the current invocation.
It returns the head, target, both world origins and fixation rays,
local ocular angles/rates, and convergence. At an interior track
knot it reports the outgoing rate, at the end the incoming rate.
These are predicted ray and rotation curves, not a blink schedule,
watch of in-game eyes, evidence of attention, or verified occlusion.
Use a separately calibrated rig or a captured performance for those
checks. [Gaze Score](gaze-score.md) instead handles authored gaze
story beats and attention routing before a head rig is chosen.
