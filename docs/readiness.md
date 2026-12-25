# What has been checked for the proposed take?

Use `game.readiness` in Auteur’s MCP `run` tool. It does **not** perform the take or give a go-ahead. For example:

```js
return await game.readiness(["materials.palette", "cam.orbit"])
```

This checks whether the current language has the steps **and their verification and undo methods**. It checks capture-helper status, current game status and a small player survey. For this take it also reads the advertised material, camera and timeline operations and checks for a busy camera. It never acquires the camera, edits a material, invokes a recipe or captures an image.

- `await game.readiness()`: just check the connection, status and player. A launched process and a loaded plugin are not proof that the world can be read.
- `await game.readiness("Film an orbit around the sign")`: like `game.plan`, this is heuristic. Review `plan.steps` for omissions and ordering. Use an explicit list of 1–8 dotted call names for exact intent, not code.
- `await game.readiness(["world.survey"], {readOnly:true})`: reject plans that would change the scene or record. `requireUndo:true` applies the planner’s scoped recovery policy. These flags constrain the **proposed** actions. The diagnostic itself is always read-only.
- `await game.readiness(["journey.plan","game.lightPlan"])`: offline planning needs no game observations. Supply explicit coordinates and check actual inputs separately.

## Read the result

Check `state` **and** `source`. `phase` names a stage within that source. In a fixture or simulator, `player-readable` only describes supplied or simulated player data. Neither source can set `liveWorldObserved:true`. `executed:false` refers to the take. `probes` lists the diagnostic reads attempted, not the normal MCP handshake or any engine setup work.

| State | Interpretation |
| --- | --- |
| `blocked` | Stop. Read `issues`, `missing`, `plan.blockers` and `next`. Missing help, a policy refusal, an unavailable provider and an unavailable session are distinct. |
| `partial` | Evidence is missing, malformed, conflicting or inconclusive. Do not treat this as approval. |
| `offline-plan` | Language dependencies checked. No live probes requested; local data and actual argument validity are untested. |
| `rehearsal` | Simulator or supplied fixture only. No live outcome. |
| `observed` | A non-simulator session answered with matching status and a current player pose. No checked blocker was found. Not proof the action works. |

`source` describes the handshake or fixture, not a loaded-world verdict. If `phase` is `silent` or `unreachable`, process state is unknown: do not infer a crash, loading screen or missing installation. `status-only` means status was available without sufficient player evidence from that source. A lost session invalidates prior handles. Start a new run rather than retrying old actions.

`liveWorldObserved` can be true **even if a specific take is blocked**. It means the status and the player pose were observed in the same live session, not that the world is fully loaded, offline, or ready to act on. The survey requests one nearby ped within 5 m in addition to the player. Partial coverage is not evidence that the scene is empty.

Only mapped provider operations appear in `evidence.providers`. An advertisement is not a successful call; an unlisted operation is unknown, not necessarily unsupported. Helper `built` does not test capture, and `clips` counts running clips known to this worker, not other clients. A stopped on-demand helper is not the same as a missing helper. The camera check is a snapshot, not a reservation. Confirm offline Story Mode and single-controller access independently, read the full `game.plan`, recheck subjects, and collect fresh outcome and restoration evidence.

## Standalone prop motion and practical lighting

`game.plan` does not yet compose `stage.motionTake` or `practical.take`. Ask
`game.readiness("stage.motionTake")` or `game.readiness("practical.take")` for
an exact single-tool explanation. The plan stays blocked and no game probes run.
`evidence.standalone` lists documented requirements, with optional per-field
comparisons to supplied fixtures (`fits`, `conflicts`, `unknown` or
`not-required`). `fits` only describes that field; it is not a readiness
verdict, a same-session claim or permission to act. A mixed brief does not
inherit these checks.

- [Stage motion](stage-motion.md) needs an idle camera and no running job,
  not the capture helper. Jobs that have ended stay in the list and do not
  matter; an earlier count of zero does not show that none runs now. The ordinary simulator's model
  bounds still cause refusal; the isolated `stage-motion-v1` profile tests
  motion and rollback using a synthetic model, not GTA assets or footage.
- [Practical lighting](practical.md) needs your rendering, leased camera (not
  idle), a night-time site and a capture helper that can see the game window.
  A supplied pose cannot show you still hold the lease, and a built helper
  cannot show a usable window or a fresh image. The simulator cannot provide
  these images. Neither tool verifies the other tool's prerequisites.

## Replay a diagnostic without probing the game

```js
return await game.readiness("world.survey", {fixture:{
  status:{build:123, protocol:4, instance:"example", simulator:false, clock:"13:00"}
}})
```

This deliberately lacks a survey: expect `source:"fixture"`, `phase:"status-only"`, `state:"partial"` and `liveWorldObserved:false`. `next` asks for a matching fixture survey, not a live check. A complete fixture can only establish a rehearsal; it does not upgrade the source. The optional fixture fields are results of `game.status()`, `world.survey()`, `cam.status()`, `capture.status()` and `game.capabilities()` named `status`, `survey`, `camera`, `capture` and `capabilities`. Missing fields never fall back to live calls. Use synthetic data or sanitize saved records first; do not share raw captures or local paths.

Portable checks: `node --test tools/tests/readiness.test.mjs`. They exercise synthetic runtime responses and a real disconnected MCP stdio worker. Neither is in-game validation. The separate `readiness:` verifier checks only the status and player distinction on the selected runtime.
