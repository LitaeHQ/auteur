# Rehearse a staging decision through MCP

Can an agent use the observed world, not just a hard-coded cast list, to
recognise an occupied mark, find an alternative and check what really moved?
The [creative rehearsal](../tools/bench/creative-sim.mjs) uses the normal stdio
server and its `run` tool. It never issues a movement, spawn, camera, lighting
or material command. It has no live-game mode.

## Portable replay

```sh
node tools/bench/creative-sim.mjs --fixture
node --test tools/tests/creative-sim.test.mjs
```

The first command starts the real MCP server on an unused bridge address.
It expects **zero** addon requests. From a supplied survey, grid and pose
samples it selects nearby subjects, reserves the centre cell, replans the
two-edge crossing as four edges, rejects a conflicting extra and fits a new
mark one metre away. It checks the original pose against the saved survey.
The result is `source:"fixture"`, not a simulator pass. The tests also exercise
the connected script with synthetic answers, including missing collision,
inconsistent marks and a mismatched session.

## Opt in on Windows

Use a separate clean checkout at the approved full SHA, Node and the Visual
Studio C++ tools. Set `$sha` and `$sdk` as in [the preview procedure](preview.md).
Run from the checkout root **after** other tests and clients have finished.
Omit `--sdk-from $sdk` for an already checked-out, pinned ViceHook submodule.

```powershell
node tools/bench/creative-sim.mjs --windows --expect $sha --sdk-from $sdk
if ($LASTEXITCODE -ne 0) { throw 'Creative rehearsal failed; keep the error and do not advance.' }
```

This is separate from preflight. It shares the Windows preflight lock; that
lock does **not** prevent another operator using the game. If busy, wait for
the owner. The harness verifies the local SDK inputs (exports them into an
empty submodule directory if needed), builds and checks the addon and builds
the simulator in a fresh slot. Its build output and simulator data stay local.
It does not install an addon, launch a game, download data or run capture.

In addition to the portable calculations, this mode:

1. Starts the slot's own simulator, checks its PID and checks MCP sees the same
   protocol-4 simulator instance before and after the reads.
2. Uses [world.survey](world-survey.md) twice. A three-item shortlist is not
   the whole world. `completeSurvey:false` is expected. Ambient traffic may
   move, but the player must still be comparable.
3. [Scouts](scout.md) nine floor columns around the player and checks the
   route's lane and support rays, ignoring the player on horizontal rays.
   The later **inferred** detour from saved heights is not ray-tested.
4. [Copies and checks](blocking.md) the player's mark, then deliberately
   shifts only the plan by two metres. A second check must detect the miss.
5. [Watches](continuity.md) three poses. Stationarity must be observed and
   walking one metre must not be observed. A fresh MCP call replays these
   JSON frames as **provided** data, not a second take.

Require exit code zero and the last JSON line with the expected `sha`, SDK
pin, `source:"simulator"`, `reads` and `replay`. `requests` counts bridge
messages by MCP call; the server can refresh the player handle on replay.
Errors, uncertain floors, missing identities, bad samples or truncated MCP
responses stop the check. Report the failing stage, not a partial pass.

**Not verified:** rendered visibility, occlusion in actual footage, colours,
lighting, camera composition, animation performance, or action and rollback
in the real game. Those need independent offline Story Mode evidence. In
particular, **no** actor actually walked the planned route and no extra was
spawned. The harness never promotes a result to visual confirmation.

## Why the ordinary simulator cannot run the prop take

[Stage motion](stage-motion.md) has a working offline score, but no positive
`stage.motionTake` case on the ordinary simulator profile. This is a model-readback
limit, not evidence that the Windows timeline cannot move props.

A take allows `radiusM` up to 2 m and requires that radius to cover the
farthest model-box corner from the pivot, plus 0.01 m. The simulator's
[GET_MODEL_DIMENSIONS](../tools/sim/sim.cpp) assigns generic dimensions to
**every** model: at least 1.6 m wide, 3.5 m long and 1.2 m tall, with the
pivot at the bottom centre. Even this lower bound needs
`hypot(0.8, 1.75, 1.2) + 0.01`, about **2.28 m**. If the take reaches
this check, it must refuse before starting the timeline, even with
`radiusM:2` and a prop that is small in Story Mode. Do not loosen the guard
or use plausible-looking fixture data to claim a simulator pass.

```sh
node --test tools/tests/stage-motion-simulator-gap.test.mjs
```

This checks a 90° rebase and two refusal paths through real MCP stdio (no
addon), and feeds an oversized box through the real language's native
decoder with a synthetic bridge. It requires a precise refusal, zero
timeline operations and cleanup restricted to the two trial-owned objects.
It is not a run of the Windows simulator. The read-only Windows command above
still checks staging, poses and continuity, not prop animation.

Use the named, isolated synthetic profile below for a positive control.
Rendered visibility, interpolation and cleanup in Story Mode remain a
separate check even after that passes.

## Optional synthetic model profile for staged motion

The ordinary Windows simulator still has the model-bounds limit above.
A separate **opt-in** rehearsal uses the simulator's `stage-motion-v1`
profile. Its fixture prop uses the reserved synthetic key `0x53494D50524F5031`.
The profile supplies a fixed, small box and an entity type for that test
object, and starts with no ambient traffic. Neither answer is GTA model
data. The standard simulator profile, stage admission checks and game
addon are unchanged.

Use a separate, clean checkout and a local SDK pin, as above. Run alone
after other Windows tests have stopped:

```powershell
node tools/bench/stage-motion-sim.mjs --windows --profile stage-motion-v1 --expect $sha --sdk-from $sdk
if ($LASTEXITCODE -ne 0) { throw 'Synthetic simulator stage rehearsal failed.' }
```

Omit `--sdk-from $sdk` for an already checked-out, pinned submodule.
This command builds a new private slot and requires the profile banner,
compiled simulator PID, addon's instance and protocol, and measured fixture
box before running the score. There is no live mode and there is no
fallback pipe. It shares the Windows preflight lock; it is not part of
preflight. It tests the actual addon/timeline through the ordinary MCP
server, not a fake animation driver.

It requires the undersized-radius control to refuse and clean up before any
timeline starts. Two scores then slide, turn and lift a prop beside an
unchanged twin at stage headings 0° and 90°. The receipt must show advancing
playhead around both hold samples in each take, independent position and
yaw readback, timeline stop, both starting poses restored, and exact
trial-owned removal. A passing run ends with JSON that names the exact
commit, `source:"simulator"`, `profile:"stage-motion-v1"`,
`syntheticModel:true`, and `visualConfirmed:null`.

This checks the compiled control path with synthetic shapes, not physical
contact, real model dimensions, every frame, or rendered motion. Story
Mode still needs a separately approved clear test set and footage.
`node --test tools/tests/stage-motion-sim-cli.test.mjs` checks the CLI and
receipt gate on other hosts; it does not start the simulator.

Each take's `poseEvidence.samples` keeps separate target and observed rows
for both props at the start, the two timed holds and after the timeline
stops. Each vector is **[right, forward, up, yaw]** relative to the stage, in
metres and degrees, rounded to three decimal places. Positive yaw turns
left and displayed yaw is wrapped to −180°…180° (180° displays as −180°).
Both stage headings therefore use comparable units without recording a
world origin or player identity. The observed rows are native readbacks,
not timeline keys.

The pass still requires the position and rotation checks (under 0.15 m
per coordinate and 3° per angle at the marks; 0.08 m and 2° after stop),
bracketed hold windows, scoped stop, verified restoration and owned
removals. The
`twinVsStart` and `restoredVsStart` distances are comparison numbers derived
from sampled readbacks. They are not independent acceptance criteria or
the largest deviation between samples. `playerDeltaM` is the magnitude
checked by the existing stationary-player gate, not a path trace. Nothing
in the receipt confirms a frame was rendered.
