# Cross a busy stage without colliding in the draft

A guide crosses a gallery from left to right while a visitor enters from
the back. Individually, both can walk straight through center. Together,
they may need to take turns or use a different aisle. Use `stageWalk.plan`
to choose **all** the performers' routes, waits and timed marks on one stage.

```js
const p=stageWalk.plan({durationMs:4000,stepMs:250,gapM:.1,
 marks:{west:[-2,0],cross:[0,0],east:[2,0],south:[0,-2],north:[0,2]},
 links:[["west","cross"],["cross","east"],["south","cross"],["cross","north"]],
 cast:{usher:{from:"west",radiusM:.25,speedMps:2,beats:[{mark:"east",arriveMs:[0,3500]}]},
       guest:{from:"south",radiusM:.25,speedMps:2,beats:[{mark:"north",arriveMs:[0,3500]}]}}});
if(p.state!=="planned")return p;
return {routes:p.cast,interior:stageWalk.at(p,1250),body:stageWalk.track(p,"guest")};
```

On this invented set the guide walks straight through, while the visitor
waits half a second. The plan checks their closest spacing **between**
grid ticks, not just at center. Both remain at their final marks until
the curtain. If one must hold the crossing, a usable side route may be
better than waiting.

## Model the stage you mean

- Give 2–18 named `marks` with stage-local `[x,y]` coordinates in metres
  (±250) and 1–48 **directed** `links:[[from,to],...]`. Name each role and
  mark with a letter followed by up to 23 letters, digits, underscores
  or dashes. Add both directions if both are allowed. The planner will
  not connect two marks by itself. Each link is a straight line at one
  level between the marks, at least 0.01 m long.
- Give 2–4 cast roles. Each starts at `from`, has a modeled circular
  footprint with `radiusM` (0.02–3), and a maximum `speedMps` (0.1–8).
  Motion is constant-speed on each link, using the smallest whole number
  of steps that respects that speed. The model may wait at a mark but
  never halfway down a link. It can change speed and direction abruptly
  at any mark; there is no animation, acceleration model or turning limit.
- Each actor has 1–4 ordered `beats`, each with a `mark`, an inclusive
  absolute `arriveMs:[lo,hi]` window and `holdMs` (default one step;
  at least one step). Arrival here is the **start of the required hold**,
  not a guarantee of how late the actor first reached the mark.
  Holds cannot overlap for one actor. They may wait at the mark longer.
  After the last hold the actor stays at that final mark for the rest
  of the shot.
- Use `stepMs` of 100–1000 (default 250), and a `durationMs` of at most
  30000 and at most 120 whole steps. Beat windows and durations must
  be grid-aligned. Useful choices may be missed on the chosen grid.
- Optional `obstacles` are up to ten static stage-axis rectangles with
  `min:[x,y],max:[x,y]`. Each is expanded on both axes by the modeled
  performer radius plus `gapM` (0–3, default 0.08). A stationary mark
  or segment that touches that rectangle is rejected. This is
  conservative around corners; it is not an exact swept circle check
  against the obstacle mesh. Performer pairs are checked by actual
  Euclidean distance of the modeled pivots minus both radii along every
  simultaneous linear span. Tangency at pair clearance is allowed.
- Optional `anchor:{origin:[x,y,z],yawDeg}` moves the **whole** set from
  stage to world coordinates for scrubs and body tracks (default
  world origin, yaw 0; positive yaw turns stage right toward world +Y).
  Obstacles remain stage-local and move with the drawing. Nothing
  adjusts world heights or checks against a surveyed floor.

## Interpret search, then carry forward useful marks

The search first obtains each performer's earliest valid route. When
two timed moves or holds conflict, it branches on excluding one or the
other and replans that role. A successful result minimizes the sum of
beat-finish times on this finite model. It doesn't minimize overall walk
distance and does not guarantee aesthetically pleasing motion. The
search expands at most `budget` joint candidates (1–256, default 128).

`blocked` means impossible in the supplied graph and grid: an individual
cue was already impossible, fixed opening or curtain positions conflict,
or every compatible joint branch was exhausted. A reported conflict is
one representative overlapping pair, not a proof of why every path was
rejected. If there are unexplored branches when the cap is reached,
`state:"inconclusive"` says so. Change the graph or schedule only if it
still represents the intended scene.

`stageWalk.at(p,1250)` reports exact modeled world pivots and current
walk/wait/beat/curtain phases. At an interior boundary the next phase
takes precedence. `stageWalk.track(p,"guest")` exports one exact
piecewise-linear world body track with **seconds** as key times. Both
require the original successful result in one invocation. If
`limbCompatible` is true, pass that export's `{id,keys}` to
[`limb.plan`](limb-contacts.md) as a body-track candidate for a contact
hold. Longer tracks need a deliberate cut or a shorter plan; the
export does not drop motion knots.

There is no engine navigation, limb or item collision, contact dynamics,
walkability, real-world route or live game evidence. A modeled performer
arrived at a model mark; the tool never verifies arrival in the game.
