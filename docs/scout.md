# Scout a floor before placing a cast

`scout` looks for staging space and short on-foot or dolly paths. It never
moves the player, places props, asks the game to load a location or starts a
task. A map label from `facts` isn't evidence a room exists at that height.
Start near the set on the intended floor. For more than one possible floor,
read `world.surfaces` and choose the centre Z deliberately.

```js
// What looks like a level patch? Can a dolly cross it from left to right?
const p = await scout.scan(await me.pos(), {
  side: 5, stepM: 1, from: [0,2], to: [4,2], ignore: me
});
return { coverage: p.coverage, marks: p.patches, route: p.route, limits: p.limits };
```

Indices are **[column,row]**, starting at zero. `heights[row][column]` is Z in
world metres or null. `origin` is the XY position of [0,0]; +X across, +Y down
the rows. At spacing 1, the example covers a 4 m span on each axis. Omit
`from` to start at the middle sample. Omit both endpoints for floor scouting
alone (no route rays). Coordinates in `patches[].at` and `route.points` are
**world floor [x,y,z]**, not actor pivots, camera poses or relative offsets.

## What was measured?

- `source: "addon-samples"` means reads via the add-on interface, which can
  also be a simulator. `columns` describes each stack's chosen surface or why
  it was skipped. `coverage` counts usable, excluded and unknown samples.
  Only the nearest layer within 1.5 m of centre Z is considered. Ambiguous
  layers, incomplete stacks, unknown collision, unloaded interiors, missing
  headroom and stand-*beside* fallbacks are not counted as usable. A candidate
  requires a standable floor, normal within 30° of up and room for `heightM`.
  Even "interior" means a covered layer inside the bounds, not a room ID.
- `patches` is an **inference** from these heights. Up to five centres are
  ranked by the largest surrounding square with no missing samples and total
  vertical range at most `maxStepM`, then least relief, then closeness to the
  centre. `spanM` is between outer sample centres, not the width of a clear
  floor. Zero means only the individual mark qualified. A partition may
  divide a patch. Patches are not filtered by reachability.
- With `to`, a shortest **grid** path follows four neighbours with no step
  over `maxStepM`. For each edge, three lanes (centre and ±`radiusM`) test
  horizontal rays 0.35 m and `heightM - 0.1` m over the floor and a downward
  midpoint support ray. Horizontal rays use all collision flags, optionally
  skipping one entity; support uses map and objects. A hit across a lane,
  missing support, inconsistent heights, or uncertain ray excludes that
  edge and starts a fresh search. Successful directed edges are reused only
  within this scan. `route.rejected` gives the first six exclusions, including
  the lane and lift (null for support); `rejectedCount` gives the total.
- Only `route.state === "sampled"` returns a path from a scan. Every edge on
  it passed those nine samples. `none` means no candidate survived on this
  grid, not that no route exists. `incomplete` means the ray budget ran out;
  never follow a prefix as if the route were complete. Connection and
  unsupported-operation failures throw rather than inventing measurements.

These are sequential samples over `elapsedMs`, not a swept volume, navmesh
or simultaneous snapshot. Gaps between samples, side clearance at turns,
doors, moving traffic, object shape, different storeys and camera sight
lines need separate checks. Inspect the shot using `cam.inspect`, then review
fresh frames. Read actual positions during a rehearsal; a proposed path
never proves an actor followed it.

## Rehearse offline

```js
// Test whether two marks might connect around a missing sample.
const p = scout.plan([[4,4,4],[4,null,4],[4,4,4]], {
  origin:[10,20], stepM:1, from:[0,1], to:[2,1]
});
return p.route; // inferred: five floor points, no game requests
```

`scout.plan` accepts rectangular grids up to 17×17. Replaying a scan's
`heights` with its `origin`, `stepM` and `maxStepM` is still **supplied**
data. The planner does not inherit the scan's rays or know about blockers
between samples. Its path may differ from the live candidate.

Both calls accept `stepM` 0.25–3 m and `maxStepM` 0–0.4 m. For a scan,
`side` is 3, 5 or 7, `heightM` 1.7–4 m, `radiusM` 0.05–1 m and
`rayBudget` an integer 9–144 when a route is requested.

## Budget a scan

`route.minRays` is the minimum for a complete route before obstacles:
nine times the sum of the horizontal and vertical steps between endpoints.
The default is the larger of 90 and that minimum. On a 7×7 grid, [0,0]
to [6,6] needs at least 108 rays. A caller-supplied 90 stays 90: even
on a clear floor the route will be incomplete. No probes are skipped to
fit a budget. Each of the 9–49 `world.surfaces` calls itself does multiple
probes, **outside** that route budget. Start small, not in a per-frame loop.
See [observation budgets](observation-budget.md) for offline estimates.

If `route.state === "incomplete"`, `route.retry.candidateRays` estimates
the total budget to repeat the scan and finish the current candidate if
earlier results repeat and remaining edges pass. This includes rejected work
and counts successful directed edges only once. `route.retry.rayBudget` is
that value if allowed, otherwise **null**: choose closer endpoints instead
of passing null or exceeding 144. A retry is a fresh scan, not a continuation;
it can encounter new blockers or cost more. Scout never reruns a scan automatically.

Offline checks: `node --test tools/tests/scout.test.mjs tools/tests/scout-budget.test.mjs`
exercises MCP stdio, exhaustive small grids, budget bounds and synthetic
bridge responses. No game run or visual outcome is implied.
