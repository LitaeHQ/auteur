# Cross a moving set without writing a physical controller

A moving gallery panel can sweep through a mark that was clear at
the start. It can also create a brief opening that an actor reaches
too early. `scenicCross.plan` combines authored translating scenic
proxies, directed body paths, candidate paces and timed marks.
It never moves an actor, reads a game door, or tests a real passage.

```js
const p=scenicCross.plan({
  durationMs:4000,stepMs:100,
  marks:{west:[-2,0],east:[2,0]},links:[["west","east"]],
  actor:{from:"west",radiusM:.22,speedsMps:[2],
    beats:[{mark:"east",arriveMs:[0,3600],holdMs:200}]},
  blockers:{screen:{half:[.25,.5],
    keys:[[0,[0,0]],[900,[0,0]],[1400,[0,2]],[4000,[0,2]]]}}
});
if(p.state!=="planned")return p;
return {route:p.schedule,midpoint:scenicCross.at(p,1125),body:scenicCross.track(p)};
```

With those invented dimensions the model waits 400 ms, crosses the
level stage as the screen moves away, and remains at the destination
until curtain. A moving flat can also make **waiting** unsafe; this
isn't a rule to always delay the performer.

## Provide the graph, pacing and independently authored motions

- Choose 2–18 named `marks` with level stage-local [x,y] metres
  (±250) and 1–48 **directed** `links:[[from,to],...]`. Add the
  reverse link if desired. Each straight link spans at least 0.01 m.
  The tool never invents a shortcut. Blocker and mark names start
  with a letter and use up to 24 letters, numbers, underscores or
  dashes.
- `actor` gives the starting mark `from`, the modeled disc
  `radiusM` (0.02–3), and 1–4 distinct `speedsMps` (0.1–8).
  Motion is constant-speed on a link and cannot stop halfway.
  Each speed implies the smallest number of whole `stepMs`
  intervals that stays at or below it. The order of distinct
  paces is used as a tie preference; equivalent grid durations
  don't create new movement choices.
- Use 1–5 ordered `beats:{mark,arriveMs:[lo,hi],holdMs?}` in
  the actor's list. The inclusive arrival window and positive
  dwell are grid-aligned. Arrival means the start of the required
  dwell, not necessarily the instant the performer first reached
  that mark. Once the final dwell is complete the actor remains
  at that mark to the end of the modeled take.
- `stepMs` is 50–1000 (default 100), with at most 120 whole
  steps and a `durationMs` of at most 30000. Moving scenery
  **keys need not align to the actor grid**. Up to eight
  `blockers:{id:{half,yawDeg?,keys}}` have rectangular half
  widths/lengths (0.02–30 m), a fixed yaw (-360..360°, default 0)
  and 2–14 increasing `[atMs,[x,y]]` center keys, spanning
  both shot endpoints, at least 20 ms apart. Positive yaw turns
  +X toward +Y. Centers interpolate linearly. A constant center
  represents a static placeholder. The solver doesn't handle
  moving **rotation**, different floor levels, or obstacles
  that are absent from this supplied model.
- Optional world `origin:[x,y,z]` translates exported actor
  and blocker coordinates (default [0,0,0]). It doesn't rotate
  the scene or validate an actual floor. `gapM` (0–3, default
  0.08) is additional modeled spacing beyond the disc radius.

## Clearance over more than the endpoint samples

Between each pair of blocker keys the position of the moving disc
relative to that blocker is a straight line. The tool computes
closest distance to the blocker in its local frame, considering
face crossings and the interior minima for rounded disc clearance.
It checks complete motion intervals, waits, held marks, and the
final curtain hold. Close misses around a rounded corner are not
treated like hits on an expanded rectangular box. Reported witness
time is a closest-approach sample in one conflicted span, not the
exact instant an obstruction first starts.

The finite search aims for earliest finish, then lower summed
pace-choice rank and less total walking. `blocked` means the fixed
start conflicted or the supplied graph, clocks and paces gave no
compatible schedule. A representative conflict can explain one
rejected movement without claiming to explain every route. If
`budget` is reached first (1–36000, default 18000 sweeps),
`inconclusive` returns no selected route.

The original successful result supports `scenicCross.at(p,atMs)`
at any modeled time in the take. `scenicCross.steps(p,offset,limit)`
pages the movement schedule, with consecutive waits condensed.
`scenicCross.track(p)` exports the actor's world XYZ body keys in
**seconds** and says whether those exact keys fit the
[`limb.plan`](limb-contacts.md) key budget if you want to test
separate contact geometry. It doesn't remove movement to fit.

This level geometric model has no game geometry or navigation,
vertical clearance, dynamic pathfinding, mesh collision, actor
identity, feet, body rotation, inter-actor motion, pressure or actual
visibility. The timing coordinates and clearance values are
synthetic. Verify independent evidence before making any claim
about a running game or a captured take.
