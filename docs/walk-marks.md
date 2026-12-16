# Check whether an actor reached their mark

Auteur can plan and review one short, straight leg between two actor origins.
It **cannot send an actor to an arbitrary mark**: no reviewed movement provider
is installed. `blocking.walkPlan` returns `state:"blocked"` and
`provider.state:"unsupported"`. It never schedules a task, moves an entity or
binds a role to an actor. A game-authored scenario point is not an arbitrary
mark; neither a coordinate write nor a raw task request proves a walk.

## Rehearse a simple leg with the game closed

In MCP **run**:

```js
const p = blocking.walkPlan({role:"lead", from:[0,0,1], to:[3,0,1]});
const frames = [0,.5,1,1.5,2,2.5,2.98,3.02,3.01].map((x,i) => ({
  startMs:250*i, endMs:250*i+20,
  poses:{lead:{pos:[x,0,1],rotDeg:[0,0,0]}}
}));
return {plan:p.state, proof:blocking.walkCheck(p.spec,frames)};
```

This reports `plan:"blocked"`, `proof.state:"observed"`,
`source:"provided"` and zero game requests. It tests the measurements on
invented positions, not the game. Change the second position from `.5` to
`3`: the lower bound on speed should now contradict a walk. Keep the
stationary poses but remove the last sample: the hold should be too short.

The marks are actor origins in world metres, not floor points. Use a horizontal
distance of 1–12 m and at most 0.5 m rise. The start and arrival zones have the
same `radiusM` (0.3 m default) and can't touch. `corridorM` (0.55 m default)
bounds 3D distance from the finite segment. The default `holdM` (0.12 m)
bounds the last poses' displacement from the final pose. `maxGapMs` limits
the upper bound on the time between reads (400 ms default). Adjust those
tolerances to the shot before collecting data, not after a miss.

## Read the witnesses

Supply the original [continuity watch](continuity.md) from the same
script, or validated pose rows. A JSON copy of a watch summary isn't a
receipt. Replaying rows exported by `continuity.frames` is always
`provided`, even if the original was from the game. No game reads or writes are
made while planning or checking.

- **Start and progress:** The actor must start on the assigned mark and
  be sampled in the middle half of the segment after measurable progress. A
  sample outside the corridor or a displacement whose *lowest possible* speed
  exceeds 3.5 m/s contradicts the plan.
- **Arrival and hold:** The take must end in the destination zone. The hold
  uses a consecutive suffix that stays near the final pose, not merely a
  previous visit. The default dwell is 400 ms and the deadline is 10 seconds.
  Host request intervals establish only a range; speed, dwell and deadline
  use conservative bounds, not packet timing treated as simulation ticks.
- **Interpretation:** `contradicted` points to a direct counterexample.
  `not_observed` means the supplied complete samples didn't show a required
  witness. Missing reads, sampling gaps or ambiguous time bounds yield
  `inconclusive` absent a direct counterexample. None of these reports
  can establish the actor's gait, footing, an uninterrupted route,
  collision clearance, rendered visibility or task ownership.

This is not a live authorization. [Scout](scout.md) can test sampled
clearance, but its result isn't an executable path or an assurance the
game will follow it. `visualConfirmed` stays null; review original footage
for what actually appeared and verify any real workflow's cleanup separately.
