# Testing

There is no hosted CI: the checks need a Windows compiler and, for most of them, local data that cannot be
published. Run what your change touches and say which ones you ran and against what (offline fixtures,
the Windows simulator, or the game and its build number).

## Portable checks

From the repository root, an ordinary Node installation can run these without an addon, game files,
or an agent account:

```sh
node tools/test.mjs
node tools/bench/blind.mjs --dry
node tools/acceptance/car-from-buildings.mjs --dry
node tools/check/check-journey.mjs
```

These check the language registry, deterministic behavior and benchmark evidence rules. Mocked
readback and syntax checks do not prove a feature behaves the same in ViceHook or in an actual shot.

`node tools/test.mjs palette set-` runs only the files whose name holds one of these words. The files of a run share
what each would otherwise load or build again: a server, the built C++ helpers, a console, the indexes of the knowledge.
`--own-servers` shares nothing: use it when a test passes in one way and fails in the other. For a new test:

- A program of a test gets at most 3 GB of memory. Compare pictures, sound and long lists with `sameData`
  (`tools/lib/same-data.mjs`), which names the first difference; `assert.deepEqual` writes all of them out.
- Build a C++ helper with `buildOnce` (`tools/lib/build-once.mjs`): it is built again when its content changes.
- Wait for the thing itself, with a limit of minutes. A limit of seconds fails on a busy computer.

## Always possible

```powershell
cmd /c addon\build.bat                    # the addon compiles
node tools\check\verify-build.mjs               # native IDs (also those modules declare), signatures, overrides, PE check of the built addon
cmd /c capture\build.bat                  # the capture helper and its test window
node capture\test.mjs                     # stills, overlay, bursts, sheets, a clip with sound, against test windows of its own
```

`capture\test.mjs` captures only windows it starts itself and writes `capture\build\test-result.json`.

Both builds need Node.js too: `tools/build-cpp.mjs` decides what is compiled. It goes by the content of a source, the headers it
includes, the options and the compiler, not by dates, so a build with nothing new ends in a fraction of a second. Finished
objects are kept in `auteur-objects` in the temp folder for all checkouts on the computer (two weeks, at most 2 GB): a new
worktree copies them. `AUTEUR_FULL=1` compiles everything, as `tools\pack-release.ps1` does; `AUTEUR_OBJECTS` names another folder, or `0` for none.

## A film in another editor

`tools/check/open-film.py` plays the timeline that `film.cut` writes with `timeline: true` and compares it with the film, picture by
picture and with its sound. It shares no code with Auteur: the official OpenTimelineIO library reads the file and ffmpeg decodes the media.
uv fetches the library for the one run and installs nothing.

```powershell
uv run --no-project --no-config --python 3.12 --with opentimelineio --with numpy python -I -X utf8 tools/check/open-film.py film-edit/film.otio film.mp4
```

`apart` is the mean difference of a picture in levels of 255, `sound.restDb` what is left when the sound of the timeline is taken from that of the film.

## Without the game

The simulator (`tools/sim/`) is a stand-in `ViceHook.dll` that loads the real `Auteur.asi`. The knowledge checks
read `mcp/knowledge/data/facts.json`, a local file: run `node mcp\knowledge\build.mjs --all` once first.

```powershell
cmd /c tools\sim\build.bat                 # after addon\build.bat: it takes the addon that was built last
node tools\check\verify-sim.mjs                 # the whole of the next line, divided over several simulators at once: a minute or two
node tools\check\check-errors.mjs                # about 120 typical wrong scripts, and every everyday call with wrong values: each works, or its error has a call that runs
node tools\check\check-borrowed.mjs              # in the game, 3 minutes: the world loads as before after each kind of scene, returned, failed or dropped
node tools\check\check-options.mjs               # every option of every everyday call with wrong values: refused before the game is asked (no game, 4 s)
node tools\check\check-judged.mjs --tests         # the planning calls, each made again with every value wrong: refused or said (no game, 15 min; --only names: a minute)
node tools\check\check-names.mjs --checks         # a wrong model, clip or weapon is refused and the nearest names are said (simulator, 5 min)
node tools\check\check-errors.mjs --texts        # every error text in the source; --game: the few that only the game can show
node tools\check\verify.mjs --sim               # the language checks (core and every module's), stress tests, coverage of the reference
node tools\check\verify.mjs --sim --only garage,timeline   # only checks whose name holds one of these words
node tools\check\verify-capabilities.mjs --sim  # capabilities, leases, rollback, a second simulated build
node tools\check\verify-unknown-build.mjs      # a build Auteur does not know: what goes off, what still works, what is said
node tools\check\verify-regressions.mjs --sim   # regression checks for failures seen in real use
node mcp\knowledge\eval.mjs               # offline catalog, goal and recipe checks
node tools\replay.mjs                     # every recipe, from two starts
node tools\bench\bench.mjs                      # the scripted benchmark cases
node tools\bench\bench-perf.mjs                 # request counts and latency of representative scripts
node tools\data\mine-natives.mjs --check       # mines the local decompiled scripts, then asserts known facts and a stable rerun
```

Run the other simulator commands one at a time. `verify-sim.mjs` gives each of its simulators a pipe and folder of its own,
keeps the checks of one module together, and evens the parts out by how long the checks took last time. Set `AUTEUR_SLOT=<name>` to work beside someone else: `addon\build.bat`
writes `addon\build-<name>`, `tools\sim\build.bat` writes `build\sim-<name>`, and the simulator session uses its own
pipe, so several builds and simulators can run at once.

**What the checks are.** The core checks are in `tools/check/verify.mjs`; each language module in `mcp/lang/modules/`
brings its own in its `checks` export, named `<module>: <check>`. A check marked `in: ['sim']` runs only against the
simulator, `in: ['game']` only against the game, and `changes: true` only with `--all` in the game. The coverage line
counts an entry of the reference as covered when a passing check really made that call, and lists the ones left; a name in
a test's text counts for nothing. In the simulator an entry that only a passing check in the game made counts too, and is
listed as covered in the game only. The planning calls are exercised by the offline tests: `node tools\data\offline-calls.mjs`
runs those and records every call they make, and a record counts until its test or its module changes. `--shard 1/8` runs a
part of them, `--owed` only those whose record does not count any more. `proofs.mjs` holds the tables of small calls that no other check shows by their effect.

**What the simulator does.** It exercises the pipe, waits, jobs, scans, the stateful engine adapters (MetaPed, looks,
body, vehicle mods, camera, scenario points, ground) and the knowledge base. Files in `tools/sim/ext/` add natives
and per-frame behavior (`SIM_NATIVE(NAME) { ... }`, `SIM_FRAME(name) { ... }`; see the comment in `sim.cpp`): the
layered ground, interiors and blips, an inventory with ammo and equip, the garage, prefab attachment, timelines,
materials, speech. It returns zero for natives nothing implements and uses a one-pixel image for screenshot
transport. It cannot make a weapon grant itself (only what follows once a weapon is carried), so the grants and the
recipes marked `"needs": "game"` are only checked against the game, and each run says so. Its evidence lives under
`build/sim`. Set `AUTEUR_SIM_ALT_BUILD=1` for a second simulated build identifier. This tests separation of evidence,
not a second game implementation.

A clean recipe replay checks execution and the script's own assertions. Some recipes report an unmet precondition
or a soft timeout. Check the returned outcome before reuse.

The [benchmark protocol](../tools/bench/README.md) describes the agent interface and what the grader observes.

These programs need no game:

```powershell
node tools\data\coverage.mjs                    # which calls a check or test has really made, from the records of earlier runs
node tools\data\audit-setters.mjs --check       # every option that changes something has a class, a row and a passing run
node tools\data\audit-setters.mjs --list        # the classes and rows alone, without the runs
node tools\check\check-discovery.mjs             # does help name the right call for requests in ordinary words
node tools\check\check-plain-goals.mjs           # how often the expected call comes first, over every area; a third of the goals is held back
node tools\check\check-player-asks.mjs          # 300 requests the way players type them, half held back, and 518 written later; --why "..." shows how one is read
node tools\check\check-lookups.mjs --round 4 --first  # does help's first answer to a request name the calls; without --first it asks fresh agents (about 1 minute, costs tokens)
node tools\check\check-callables.mjs --sim --part 1/4   # runs the examples and holds every method on what calls give back against the names help finds; without --sim the calls that need no game
node tools\check\check-release.mjs <zip> --vicehook <ViceHook.dll>   # installs a packed release the way a newcomer does
```

## One check at an exact revision

The ordinary verifier updates **cumulative** coverage. A green entry from an
older run is not evidence that the current candidate passed. For a release
receipt use `--one`, a single unambiguous `--only` name fragment and the
approved lowercase 40-character commit (not a branch or a short ID).
Start in a clean, separate checkout. The candidate must still match at the end.

```powershell
# Windows, simulator already built here. Select just its palette check.
node tools/check/verify.mjs --sim --one sim --expect $sha --only "palette: materials palette previews"

# Separate session: only after independently establishing offline Story Mode
# and sole access. This check reads; it does not stage or film a scene.
node tools/check/verify.mjs --one game --expect $sha --only "readiness: distinguish simulator"
```

All modes reject unknown flags, repeated options and blank comma-list items.
In ordinary mode `--only` still means **any** matching substring, including
spaces. In focused mode the name must identify exactly one registered check
*before* runtime filtering. Missing language modules stop the run. Use
`--sim --one sim` for the newly started simulator, `--one game` for the
running game. Only add `--all` for a reviewed check that changes the scene.

A check that finds it cannot prove its claim in the game it meets returns `{ notApplicable: "why" }`: the HDR checks do in a
game that draws SDR and was not started for HDR frames. That is neither a pass nor a fault. The last line counts and names
these apart, what the check showed before stays on record, a run in which nothing else ran ends with exit code 2, and
`node tools/data/coverage.mjs` lists them with their earlier proof or `NEVER SHOWN`.

The one-check path reads [readiness](readiness.md) and status around the
check in a single language script. The source must match and player evidence
must be available before dispatch. The status at both boundaries must match
on runtime, instance, build and protocol. This does not reserve a session,
prove continuous identity, identify the installed addon binary or confirm
Story Mode. Verify the setup, other users and restoration separately.

Keep the command, exit code, diagnostics (stderr) and final JSON line
(stdout) together locally. Do not pipe the result into the tracked tree.
These receipts never merge or update the ordinary verifier's cumulative credits.

- Require exit 0 and `auteur.focused-check/1` with the expected `revision`,
  `check`, `runtime`, `boundariesMatched:true` and `passed:true`. A successful
  **sim** receipt describes only the simulator. The ID, time bounds, SHA-256
  of the registered script body and ordered attachment digests distinguish
  runs. These are local records, not signed attestations.
- `stage:"before"` stopped before the selected check. `"after"` lost a
  required observation after it ran. `"checked"` means both boundaries
  matched; check `passed` separately. On any failure, missing receipt or
  `"unknown"` stage, do not assume there were no effects. Reconcile state
  in the original session before retrying.
- The attachment hashes describe decoded file **bytes**, not decoded pixels
  or a visual verdict. Compare the files from this invocation in order.
  Story Mode, visual and independent cleanup verdicts remain `null`.
  [Two-panel example](material-palette.md#checks).

`node --test tools/tests/verify-selection.test.mjs` uses synthetic responses,
including a temporary Git checkout with a fake host. It cannot certify the game.

## Test games: profiles and lanes

`pwsh tools\game.ps1 start -Wait` starts the game under Tequila's native engine and waits until the player is in the world.
It starts in the background and stays behind your other windows; `-Front` starts it the ordinary way. Each test game runs in a
**lane**: its own settings, saves, mods folder, caches, log and pipe in `.local\lanes\<n>`. Tequila's launcher settings and your
saves are read, never written, and `stop` closes only what this script started. Lane `own`, with the profile `film`, is
[Auteur's own game](setup.md#a-game-of-auteurs-own), the one agents film in; the numbered lanes are for tests.

| `-Profile` | For | Picture | Rest |
|---|---|---|---|
| `look` (default) | Every check that takes a picture, a clip or a color | 2560x1440, DLSS quality, ray tracing | Series X textures, 40 fps, draw distance 80%, crowds and traffic 65% |
| `state` | Checks that read the game and take no picture | 1280x720, DLSS performance, ray tracing: coarse, not to be judged by | Series S memory, 30 fps (the game's own rate), draw distance 60%, crowds and traffic 40% |

Both leave out generated frames, HDR, motion blur, vignette and overlays. `-Resolution`, `-FrameRate` and `-RayTracing on|off` change one start. `AUTEUR_PICTURE="frame_generation=2x; motion_blur=on"` starts one with picture settings a player may have, and `AUTEUR_RESOLUTION=3440x1440` with another window. A key that begins with `LARP_` is given to the launcher as a switch of that start.
A second checkout uses lanes that are prepared already with `AUTEUR_LANES=<that checkout>\.local\lanes`; never start one lane from two checkouts.

```powershell
pwsh tools\game.ps1 start -Wait                              # lane 1, look: every tool finds it as it is
pwsh tools\game.ps1 start -Lane 2 -Profile state -Wait       # a second game; it prints the AUTEUR_PIPE and AUTEUR_DATA to set for its tools
pwsh tools\game.ps1 status                                   # memory, frame rate and pid of each lane
pwsh tools\game.ps1 reload -Lane 2                           # the addon that was built last, without a restart
pwsh tools\game.ps1 stop                                     # every lane; -Lane 2 stops one
```

A start is refused when too little memory is free, or when a game runs that no lane started. The first start of a lane copies
Tequila's compiled pipelines (3.4 GB). `prepare` does that ahead of time. `reset` gives a lane fresh saves and caches.

A lane is **silent**: the game hands Windows silence, and `capture.sound`, `capture.clip` and `capture.hear` have its sound all
the same (they take it before that; `soundFrom: "windows"` hears nothing). `start -Wait` stops a game that turns out not to be
silent. `-Sound` lets it be heard. Windows' volume mixer is left alone, because it remembers a program's volume for its next start.

Measured on December 26, 2026 with Tequila 0.7.1 and ViceHook 0.35.0 (RTX 5090, Ryzen 7 9800X3D, 64 GB):

With ray reconstruction in `look`, as it was then:

| Running | In the world after | Frame rate | Processor (whole PC) | Private memory |
|---|---|---|---|---|
| one `look` | 21 to 24 s | 40, its limit | 29 to 31% | 18.5 GB |
| one `look`, two `state` | 22 and 42 s for the `state` ones | `look` 27, `state` 30 | 78% | 18.4 + 14.8 + 14.6 GB; 8 GB of memory left |

So two at once is the working number beside somebody who uses the computer. Both profiles have ray tracing on. Under 0.7.1 the native
engine ended while it started without it (eight of eight starts). Under 0.8.1 it starts (one of one), and `state` at 30 fps, beside one
other game, took as much either way: 14.2 GB private without and 14.4 GB with, 2.5 and 2.6 processor cores. Eight picture checks passed
without it, but at night the shadows of lamps are missing. Ray reconstruction is off in both: with it a
new color on a thing that stands still showed for more than three seconds as a mix with the old one (a white car painted red: red 97 of
255 after half a second, 161 after 1.5 s, 215 after 3.5 s), without it the first picture was right. Evidence before that date comes from games under Vodka.

## Every check in one run

```powershell
node tools\check\suite.mjs run                  # begins a run over two test games, or goes on with the one that was stopped
node tools\check\suite.mjs run --new            # begins a new one for the code as it is now
node tools\check\suite.mjs run --only garage,film --times 5   # some checks, five times each: how a chancy one is looked into
node tools\check\suite.mjs status               # how far it is
node tools\check\suite.mjs report               # what did not pass and why, what was left behind, where the time went
```

It starts its own test games (lanes 2 and 3; `AUTEUR_SUITE_LANES`), one in `look` for the checks that take a picture and one in `state`
for the rest, and works in turns of 12 minutes (`--minutes`). Where games are shared, `AUTEUR_SUITE_GAME` holds the command that gets one,
with `{profile}` and `{minutes}` in it. It may be stopped at any moment and goes on where it was. It checks a copy of the code made when it
began, so files can be edited meanwhile; only a newly built addon ends it. Results, logs and the report are in `build/suite/<run>/`.

- **One light, one place.** The run holds sunny weather at noon, no traffic, no stars and no saves, and puts the player on a level street corner.
  A check says `place: "track"` or `profile: "look"` when its text does not show what it needs.
- **What a check leaves is a result.** The world is read before and after each check: the player's place, health and stars, weather and its hold,
  the hour, the camera, a tint, things made, jobs and effects left running. What differs is named, counted as `leak`, and put back, so that it cannot decide a later check.
- **Nothing is tried again.** Only a check whose game was closed from outside gets a second turn, and the report names it.

The run of December 29 took 50 minutes for 581 checks in two games: 554 passed at once, 24 did not, 3 do not apply on this computer
([what became of the 24](status.md)).

A finished run with nothing left out writes the record that `verify.mjs` and the coverage read. `verify.mjs --only` stays the short way to one check
in a game that runs already.

## A check that does not depend on luck

A check that passes on the second try has a cause, and it is one of three. The call answers before the game has done the thing: repair the call.
The check looks too early or in a restless place: change the check. The game is simply so: ask for the effect, not for the moment. Trying again until
it passes repairs none of them, and hides the first. The rules, each from a check that failed by chance:

1. **Wait for what has to be true, not for a time.** `until(async () => ...)`, a `settle`, `cam.steady()`. A fixed wait is right only to show that something does
   *not* happen, or lasts; then the check says so: `waits: "nobody may get in for nine seconds"`.
2. **Read in one request what belongs together.** A part and the car under it, read one after the other while the car dropped onto its wheels, were 0.67 m apart.
3. **`await cam.steady()` before a picture that is compared**, after another hour, weather, place or camera. From night to noon the light settles for nine seconds, for one hour or other clouds five.
4. **Hold still what is measured.** Somebody who only stands moves an arm by up to a metre now and then. `anim.play(ped, dict, clip, { rate: 0, durationMs })` stops that, and a pose still works on top.
5. **Take a fresh subject for each question.** Somebody who was drunk a moment ago falls; a car may come with a door in another color, a person with a hat.
6. **Name the thing, not the chance of meeting it.** The script that calls most is there in the next window as well; the one with two calls is not.
7. **Leave the world as it was**, in a `finally`, the hour, the weather and the player's place too. ``code: tidy(`...`)`` (`mcp/lang/check_tidy.mjs`) does it for what a check made and where the player stood.
8. **Ask nothing that depends on what ran before.** A hook, a loaded library, a memory of a person: put in or read by the check itself, or allowed for by name.
9. **Take pictures that are compared with `fresh: true`.** Without it `shot` gives the newest frame there is, and on a busy computer that can be from before the change. A guard that takes the second picture the same way gets the same frame and agrees with it: 79 of 79 pairs did.

`node tools\lib\check-luck.mjs` finds the first and the third in the text of the checks. `tools/tests/check-luck.test.mjs` refuses a new check that has them. Those that
had them already are listed in `tools/lib/check-luck-known.json`; the list can only become shorter (`--lower` after a repair).

## Against the running game

```powershell
node tools\check\verify.mjs                     # read-only checks
node tools\check\verify.mjs --all               # also moves the player and spawns things
node tools\check\verify.mjs --all --only world3d,garage   # the game checks of some modules
node tools\check\verify.mjs --all --only "pilot a"        # boat and helicopter waypoint checks
node tools\check\verify.mjs --all --only animation:,routes:  # clip search, playback, interruption, cast and engine discovery
node tools\check\check-adapt.mjs                # as after an update of the game: the built-in description is withheld, game.adapt() makes one, every part is checked on it
node tools\check\verify-live.mjs                # capability probes and reversible live tests, with a report file
node tools\check\check-help.mjs                 # what help shows against what running its query returns
node tools\check\check-examples.mjs             # runs the documented example of every core call in the game, about 15 minutes; an expression picks some: check-examples.mjs "^law", --part 1/8 a part. One that says less than it asked for needs its reason in tools\check\examples-may.json
node tools\check\verify.mjs --all --only proofs:          # one row for each small call, by its effect (this takes live_proofs along)
node tools\check\verify.mjs --all --only live_proofs:     # what else was only shown offline: assemblies, cuts and cues, dolly zoom, clip sound, boat and helicopter
```

Some things cannot be shown by one script, because they are about losing a client, reloading or pausing. Each has a program:

| Program | What it shows |
|---|---|
| `node tools\check\check-pause.mjs 5 menu` | Work of one client goes on after a pause of 5 seconds that another one made. `0` is the control, `dialog` puts a page up. |
| `node tools\check\check-pause-shared.mjs` | One client cannot end another's hold on the saves or change its choice about dialogs. |
| `node tools\check\check-save-hold.mjs <saves>` | The save files are the same before and after a job of many separate connections, the hold ends by itself, and then the game saves. `tools/tests/save-hold.test.mjs` runs it in the simulator. |
| `node tools\check\check-camera-held.mjs` | A camera call names the client that has the camera, and works again once it is free. Also with `--sim`. |
| `node tools\check\check-sim-truth.mjs` | How far [the simulator](simulator.md) answers like the game, against the game's recorded answers. Needs no game. |
| `node tools\check\check-camera.mjs` | The player's camera comes back after a client is lost, in four ways. |
| `node tools\check\check-stopped-starts.mjs` | A script that ends while its shot is just starting leaves nothing behind. Also with `--sim`. |
| `node tools\check\check-behavior.mjs --all` | Whether `help` tells how the game behaves for requests that run into it. No game needed. |
| `node tools\check\check-unseen.mjs` | Somebody hidden for a picture is visible again when the client dies. Also with `--sim`. |
| `node tools\check\check-scale-reload.mjs`, `node tools\check\check-paint-reload.mjs` | A grown prop and an exact paint across a reload of the plugins. |
| `node tools\acceptance\materials-reload.mjs` | Coloured things are deleted while the addon is loaded again, and nothing new is drawn with their materials. |
| `node tools\acceptance\person-look-after-close.mjs` | Somebody keeps the colour they were given after the client that gave it is gone. |
| `node tools\bench\judge-compare.mjs --set <truth.json>` | How often `vision.judge` is right, on recorded takes whose truth is written down. Needs no game. |
| `node tools\bench\judge\record.mjs --part tune\|test\|fresh`, then `node tools\bench\judge\score.mjs --part tune\|test\|fresh` | How often `vision.check` is right: 78 scenes and 66 newer ones (`fresh`), each made right and made wrong in a believable way. The first builds them in a test game, the second judges the recordings without one. `--repair` builds the wrong ones again and runs the repairs. Limits are set on `tune` only; `test` and `fresh` have each been counted once and repaired after, so the next count needs new scenes. |
| `node tools\bench\judge\count.mjs write`, `build`, `record`, `look`, `score`, `repair`, `after` | The same count on scenes nobody who works on `vision.check` has seen. Fresh agents write the requests with their truth, build the scenes and answer the question about the picture; none of them knows what the others know. Only `record` and `repair` need a test game. A scene that did not come about is counted apart. `--dir` keeps a set by itself. Writing, building and the questions have been tried; a whole count has not been run with it yet. |
| `node tools\check\check-story.mjs` | Starts, fails, leaves and passes missions. **Only with a save that may be thrown away.** |

[Status and limits](status.md) says which of these have passed.

A run with `--all` in the game looks after its own scene, and says so in `note` lines:

- The run goes to a stage of its own, a quiet crossroads with level ground around it, and takes the player back at the end:
  near a bar the game allows no weapons, near water a car drives in. `AUTEUR_STAGE=here` keeps it where the player stands.
- Traffic and passers-by are held off for the run and let back when it ends. A check that needs an empty lane clears it
  itself, since cars that were already waiting stay.
- The player's wanted level is held at zero for the run (the limit the game had is read first and put back when the run ends). Some stages are
  closed places where standing still brings the police.
- The weather is set to sunny and kept there for the run, and the weather the game had is put back when the run ends.
  The checks that measure a picture set the clock themselves; the weather used to be whatever the game's cycle
  had, and under a hard sky a car's shadow is long and dark enough to be counted as the car.
- Before each check, a vehicle the suite did not make that stands in the strip ahead of the player (where checks
  spawn and place things) is parked behind the player. The game re-parks the player's own saved car nearby on its own.
- The ground is solid only within about 120 m of the player. A check that flies or lands stands next to where it happens.
- After each check, what the check made and left is removed and the player is put back where the run began, facing
  the same way. `note  left behind by: <check>` names the check; it is not a failure, but it is a leak to fix.
- `note  the game window is covered`: ViceHook hides its overlay then, and the capture helper draws the text of `game.hud`
  into the pictures itself. The HUD check tests that way in a covered game and ViceHook's own in one that is in view.

`--all` and `verify-live.mjs` move the player and spawn things, and the story checks of `--all` start and pass missions. Auteur
holds the saves after such a change, which was shown once. So still **use a save you do not mind losing**, never the one you play. `check-help.mjs`
needs the game or the simulator running. Outside `--one`, `verify.mjs` writes what passed to `mcp/data/verified-<build>.json` (local):
a run with `--only`, or without `--all`, updates the checks it ran and keeps the others; `--all` starts the
record over. A check that no longer exists is dropped from it.

Start on foot on a clear dry road. Water can prevent a driver from moving, a player from drawing an item
or a voice from speaking. The game window may lie behind others. The pilot checks visit open water and a runway and return to the starting
position. Entering the airport can raise the wanted level.

`node tools\check\verify.mjs` and the `capabilities` tool say what holds on the machine and build in front of you.
