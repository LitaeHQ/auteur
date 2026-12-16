# Rehearse a soft prop exchange with a moving receiving hand

A gallery guide hands off a virtual foam toy through a small toss.
The receiving actor is already moving toward the next cue. A fixed
target can put the toy on today's mark but miss the authored hand at
reception, or meet it with too much relative speed. `foamPass`
solves **arrival windows** against the provided hand motion, then
checks the selected complete toy arc against the declared set.

```js
const p = foamPass.plan({durationS:1.6,
  sender:[[0,[0,0,1.2]],[1.6,[.16,0,1.2]]],
  receiver:[[0,[.65,.12,1.18]],[1.6,[.97,.12,1.18]]],
  releasesS:[.32,.42], catchS:[.8,1.1],
  preferCatchS:.937, flightS:[.32,.65]
});
if (p.state !== 'planned') return p;
return {take:p, reception:foamPass.at(p,p.catchS)};
```

In this invented shot the chosen arc meets the independently moving
receiving point at 0.937 s, without rounding the cue to a fixed
time grid. That is a geometric rehearsal, not measured reception.

## Describe the virtual exchange

- `durationS` is .35–18 s. Each `sender` and `receiver` path has
  2–12 `[atS,[x,y,z]]` linear hand-point keys in metres, spanning
  the shot. Supply 1–12 distinct `releasesS`, a `catchS` window
  `[earliest,latest]`, and optional `preferCatchS`.
- `flightS` supplies a positive flight-duration range (default
  `[.22,.85]`, within .14–1.15 s). `releaseSide` selects before
  (default) or after the release key when its sender velocity changes.
  A receiver velocity kink is excluded with a 0.4 ms guard on both
  sides of that key rather than guessing a receiving velocity.
- The virtual arc uses constant downward `gravity` (default 8),
  a soft spherical proxy `radiusM` (default .07), and a
  release-to-reception span no greater than 3 m.
  `limits.{maxSpeedMps,maxSendRelativeMps,maxReceiveRelativeMps}`
  default to 4.8, 3.9, and 3.2 and are bounded for this small
  fictional toy model. The relative hand-speed caps are independent
  of the absolute prop speed cap.
- Optional `floorZ` excludes low starts/receives. A downward
  parabola is never lower between endpoints than both endpoints.
  Optional `boxes` has up to 12 set AABBs `{min,max}`; their
  required separation from the spherical prop is `radiusM`
  plus `limits.clearanceM` (default .02 m).

For each supplied release and linear receiver segment, multiplying
out the velocity inequalities gives polynomials in positive flight
time. Their roots delimit continuous intervals of eligible reception.
Each proposed departure and arrival is rechecked in the original
model units. Obstacle clearance of a chosen arc is checked over the
**whole** curve, including interior stationary distances. If an arc
is obstructed the planner samples alternatives in the feasible
windows, up to `budget` attempts (default 120). A lack of clear
tested arcs is `inconclusive`, not proof that all continuous arrival
options are obstructed. `preferredArrivalDistanceProven` means the
chosen time attains the nearest mathematically eligible arrival
distance before considering obstacles.

`foamPass.at(p,t)` uses the original successful result in one invocation
and returns the toy centre and current receiving point during the
chosen flight. No bounce, mass, force, handed grip, launch device,
body safety, actual throw, observed catch, game state or imagery
is established.
