# Testing

There is no hosted CI: the checks need a Windows compiler and, for most of them, local data that cannot be
published. Run what your change touches and say which ones you ran and against what (offline fixtures,
the Windows simulator, or the game and its build number).

## Portable checks

From the repository root, an ordinary Node installation can run these without an addon, game files,
or an agent account:

```sh
node --test tools/tests/*.test.mjs tools/bench/review.test.mjs
node tools/bench/blind.mjs --dry
node tools/acceptance/car-from-buildings.mjs --dry
node tools/check-journey.mjs
```

These check the language registry, deterministic behavior and benchmark evidence rules. Mocked
readback and syntax checks do not prove a feature behaves the same in ViceHook or in an actual shot.

## Always possible

```powershell
cmd /c addon\build.bat                    # the addon compiles
node tools\verify-build.mjs               # native IDs (also those modules declare), signatures, overrides, PE check of the built addon
cmd /c capture\build.bat                  # the capture helper and its test window
node capture\test.mjs                     # stills, overlay, bursts, sheets, a clip with sound, against test windows of its own
```

`capture\test.mjs` captures only windows it starts itself and writes `capture\build\test-result.json`.

## Without the game

The simulator (`tools/sim/`) is a stand-in `ViceHook.dll` that loads the real `Auteur.asi`. The knowledge checks
read `mcp/knowledge/data/facts.json`, a local file: run `node mcp\knowledge\build.mjs --all` once first.

```powershell
cmd /c tools\sim\build.bat
node tools\verify.mjs --sim               # the language checks (core and every module's), stress tests, coverage of the reference
node tools\verify.mjs --sim --only garage,timeline   # only checks whose name holds one of these words
node tools\verify-capabilities.mjs --sim  # capabilities, leases, rollback, a second simulated build
node tools\verify-regressions.mjs --sim   # regression checks for failures seen in real use
node mcp\knowledge\eval.mjs               # offline catalog, goal and recipe checks
node tools\replay.mjs                     # every recipe, from two starts
node tools\bench.mjs                      # the scripted benchmark cases
node tools\bench-perf.mjs                 # request counts and latency of representative scripts
node tools\mine-natives.mjs --check       # mines the local decompiled scripts, then asserts known facts and a stable rerun
```

Run simulator commands one at a time. Set `AUTEUR_SLOT=<name>` to work beside someone else: `addon\build.bat`
writes `addon\build-<name>`, `tools\sim\build.bat` writes `build\sim-<name>`, and the simulator session uses its own
pipe, so several builds and simulators can run at once.

**What the checks are.** The core checks are in `tools/verify.mjs`; each language module in `mcp/lang/modules/`
brings its own in its `checks` export, named `<module>: <check>`. A check marked `in: ['sim']` runs only against the
simulator, `in: ['game']` only against the game, and `changes: true` only with `--all` in the game. The coverage line
counts an entry of the reference as covered when a passing check invoked it; in the simulator an entry that only a
passing check in the game invoked counts too, and is listed as covered in the game only.

**What the simulator does.** It exercises the pipe, waits, jobs, scans, the stateful engine adapters (MetaPed, looks,
body, vehicle mods, camera, scenario points, ground) and the knowledge base. Files in `tools/sim/ext/` add natives
and per-frame behaviour (`SIM_NATIVE(NAME) { ... }`, `SIM_FRAME(name) { ... }`; see the comment in `sim.cpp`): the
layered ground, interiors and blips, an inventory with ammo and equip, the garage, prefab attachment, timelines,
materials, speech. It returns zero for natives nothing implements and uses a one-pixel image for screenshot
transport. It cannot make a weapon grant itself (only what follows once a weapon is carried), so the grants and the
recipes marked `"needs": "game"` are only checked against the game, and each run says so. Its evidence lives under
`build/sim`. Set `AUTEUR_SIM_ALT_BUILD=1` for a second simulated build identifier. This tests separation of evidence,
not a second game implementation.

A clean recipe replay checks execution and the script's own assertions. Some recipes report an unmet precondition
or a soft timeout. Check the returned outcome before reuse.

The [benchmark protocol](../tools/bench/README.md) describes the agent interface and what the grader observes.

## Against the running game

```powershell
node tools\verify.mjs                     # read-only checks
node tools\verify.mjs --all               # also moves the player and spawns things
node tools\verify.mjs --all --only world3d,garage   # the game checks of some modules
node tools\verify.mjs --all --only "pilot a"        # boat and helicopter waypoint checks
node tools\verify.mjs --all --only animation:,routes:  # clip search, playback, interruption, cast and engine discovery
node tools\verify-live.mjs                # capability probes and reversible live tests, with a report file
node tools\check-help.mjs                 # what help shows against what running its query returns
```

`--all` and `verify-live.mjs` move the player and spawn things, so use a save you do not mind. `check-help.mjs`
needs the game or the simulator running. `verify.mjs` writes what passed to `mcp/data/verified-<build>.json` (local):
a run with `--only`, or without `--all`, updates the checks it ran and keeps the others; `--all` starts the
record over. A check that no longer exists is dropped from it.

Start on foot on a clear dry road. Water can prevent a driver from moving, a player from drawing an item
or a voice from speaking. Leave the game window uncovered for the HUD check. ViceHook hides the overlay when
another window covers the game. The pilot checks visit open water and a runway and return to the starting
position. Entering the airport can raise the wanted level.

`node tools\verify.mjs` and the `capabilities` tool say what holds on the machine and build in front of you.
