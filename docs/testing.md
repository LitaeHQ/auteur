# Testing

There is no hosted CI: the checks need a Windows compiler and, for most of them, local data that cannot be
published. Run what your change touches and say which ones you ran and against what (the simulator, or the game and
its build number).

## Always possible

```powershell
cmd /c addon\build.bat                    # the addon compiles
node tools\verify-build.mjs               # native IDs, signatures, overrides, PE check of the built addon
```

## Without the game

The simulator (`tools/sim/`) is a stand-in `ViceHook.dll` that loads the real `Auteur.asi`. The knowledge checks
read `mcp/knowledge/data/facts.json`, a local file: run `node mcp\knowledge\build.mjs --all` once first.

```powershell
cmd /c tools\sim\build.bat
node tools\verify.mjs --sim               # the language checks, stress tests, coverage of the reference
node tools\verify-capabilities.mjs --sim  # capabilities, leases, rollback, a second simulated build
node tools\verify-regressions.mjs --sim   # regression checks for failures seen in real use
node mcp\knowledge\eval.mjs               # offline catalog, goal and recipe checks
node tools\replay.mjs                     # every recipe, from two starts
node tools\bench.mjs                      # the scripted benchmark cases
```

Run simulator commands one at a time. The simulator exercises the pipe, waits, jobs, scans, the stateful engine
adapters (MetaPed, looks, body, vehicle mods, camera, scenario points, ground) and the knowledge base. It returns
zero for many unimplemented natives and uses a one-pixel image for screenshot transport. It has no inventory:
`me.give` and the recipes marked `"needs": "game"` are only checked against the game, and each run says so. Its
evidence lives under `build/sim`. Set `AUTEUR_SIM_ALT_BUILD=1` for a second simulated build identifier. This tests
separation of evidence, not a second game implementation.

A clean recipe replay checks execution and the script's own assertions. Some recipes report an unmet precondition
or a soft timeout. Check the returned outcome before reuse.

The [benchmark protocol](../tools/bench/README.md) describes the agent interface and what the grader observes.

## Against the running game

```powershell
node tools\verify.mjs                     # read-only checks
node tools\verify.mjs --all               # also moves the player and spawns things
node tools\verify-live.mjs                # capability probes and reversible live tests, with a report file
node tools\check-help.mjs                 # what help shows against what running its query returns
```

`--all` and `verify-live.mjs` move the player and spawn things, so use a save you do not mind. `check-help.mjs`
needs the game or the simulator running.

`node tools\verify.mjs` and the `capabilities` tool say what holds on the machine and build in front of you.
