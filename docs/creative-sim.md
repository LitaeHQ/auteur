# Rehearse a staging decision through MCP

Can an agent use the observed world, not just a hard-coded cast list, to
recognise an occupied mark, find an alternative and check what really moved?
The [creative rehearsal](../tools/creative-sim.mjs) uses the normal stdio
server and its `run` tool. It never issues a movement, spawn, camera, lighting
or material command. It has no live-game mode.

## Portable replay

```sh
node tools/creative-sim.mjs --fixture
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
node tools/creative-sim.mjs --windows --expect $sha --sdk-from $sdk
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
