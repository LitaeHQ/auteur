# Release notes

## Working tree after the preview, December 18, 2026

Not a release: the state of the working tree on `fe26dbe`, written down so the next revision starts from facts.
Nothing below is committed yet.

- **Standard ViceHook.** `upstream/vicehook` now follows `0x000NULL/vicehook` at v0.14.2 instead of the
  `larp-support` fork at v0.3.4. The fork existed only for the larp loader, which upstream has had since 0.11.0.
  The natives table is the same 6,829 entries. The addon is built against the new headers and was run live under it.
  Kerosene's data was regenerated from v0.13.1-alpha; the garage names are identical.
- **Live suite on build `1794606036`.** 197 checks, 197 pass in the latest full run
  (`mcp/data/verified-1794606036.json`). Earlier the same day the suite had 193 checks and passed twice in a row; after four
  checks were added, two full runs each had one failing picture check (a different one each time, both passing
  alone) before the clean one. 101 of them make no request to the game: they test the language's own
  arithmetic and planning and run in every suite. Getting to a clean single run took fixes to the suite, not to
  what it measures:
  - The usual stage, a racetrack infield, is a closed place: standing there makes the player wanted within a
    minute, and police then drive into the pictures. A full run now holds the wanted level at zero and puts the
    limit the game had back when it ends.
  - The game keeps the player's own saved car about ten metres away and re-parks it within half a minute of being
    deleted. A check's car that spawned onto it was knocked about and half hidden. Before each check the suite now
    parks any vehicle it did not make out of the strip ahead of the player.
  - Seven checks left a car behind or the player a few metres from the start. Those seven now clean up after
    themselves, and the suite removes what any check leaves, puts the player back, and names the check in a `note`
    line.
  - The check that compares two pictures from a fixed view used the game's own camera, which glides after a
    teleport; it now uses a scripted camera. The helicopter check's 20 s window is 40 s. Three picture limits that
    sat on an edge were moved: the pink-glass hue window (40 degrees), the share of a tint change that may fall in
    a neighbouring region's box (under half, and at least 0.4 below the glass's own), and the share of the car's
    box a repaint must change (2% and 800 pixels).
  - The checks that measure a picture set the clock but not the weather. Measured in one script, the rectangle a
    hidden car leaves in the picture sits 95% inside its projected box under a sunny sky and 85% under high
    pressure (a longer shadow), which is the limit of the check. A full run now sets the weather to sunny, keeps it
    there, and puts back the weather the game had. One full run before this change failed that check with the
    rectangle only half inside; the weather of that run was not recorded, so the light is the likely cause, not a
    proven one. The run after the change passed all 197.
  - The five-panel placement check asserted the placement only. It now also asserts the undo: all five panels
    detached, full size, and back within 5 cm of where they hung.
- **Now checked in the game, before only in the simulator or offline:** `scripts.call`, animation scenes,
  `hooks.methods`, `anim.layer`, `spatial.inShot`, `spatial.regions`, `spatial.inPicture`, `intent.correct`,
  `vision.colourIn` and `vision.diff`, `ext.define` across two processes.
- **New in the language:** `world.street` and `world.vehicles(radius, { street: true })`; `shot({ focus: [a, b] })`
  frames several entities at once, reports where each lands in the frame (`subjects`, read from the game before the
  picture is taken) and a focus it cannot use is refused instead of picturing something else; named clients
  (`AUTEUR_CLIENT`), so what one session made can be told from another's; paint names resolve to a saturated
  paint when no paint is close ("hot pink" is Paint 131, not a greyish mauve).
- **What the blind trials changed.** Three things an agent tripped over became fixes in the language:
  - `anim.pair(a, b, "handshake")` is new: two people, the game's two-person clip pair, the spacing found by
    measuring, and a result that says whether the hands met and for how long. Agents had been playing the two
    clips themselves at a guessed spacing; at 0.9 or 1.0 m instead of 1.25 m the hands miss.
  - A spawn option that does not exist is refused, with the name it has here. `spawn.ped(model, { pos })` used
    to ignore `pos` and put both actors of a handshake on the same spot.
  - `game.addressed(client)` (addon: `client.addressed`) lists the entities a named client's requests addressed
    by handle, so the harness can credit an agent that directs two passers-by instead of placing its own.
  The trial checks were corrected where they were wrong, each with a control in the game: the street paint is
  judged by where a car was when its paint changed (a wrong solution that paints a car in a lot must fail, and
  does); a handshake between two people the trial addressed counts (a second reference solution proves it); an
  orbit's steadiness is judged on the middle of the move, not on the one sample where the game's camera hands over.
  A later review of the checks found three more holes, each closed with a control that fails without the fix:
  - A pair the trial only read counted as its own. The addon now records what named each entity (which native,
    which operation), `game.addressed().directed` lists the ones something other than a read named, and the
    handshake check asks for those. Control: the harness makes two bystanders shake hands while a script that only
    reads them runs; it is refused.
  - Three touches a second apart counted as one hold. Half a second without a sample now ends a hold.
  - The street-paint check recorded forty cars within 60 m, so a car painted by mistake further out was never
    looked at. It records up to a hundred within 80 m, and the wrong-solution control paints the farthest
    standing car within 55 m, not the nearest.
  Running the longer set of controls also showed the harness kept one connection to the game per step and ran
  out of the twelve the game serves; a step's watch connection is now closed when the step ends. The handshake
  reference, a hand-tuned clip pair that failed 4 of 11 control runs, is now `anim.pair` on two placed actors.
- **Blind trials.** Fresh agents were given the orbit, handshake and street-paint sentences. The table is in the
  [benchmark guide](bench.md#results-so-far). The building-car sentence was not run blind.
- **Simulator suite.** 221 pass. The coverage rule fails: 672 of the 987 reference entries are not called by any
  passing check of the verify suite, in the simulator or in the game. Nearly all of them belong to the offline
  planning modules, which are tested by `node --test` instead; the rule does not count those tests.

## Developer preview, December 2026

This is a developer preview. It is not a finished release. It adds the directing, evidence and planning tools
from the `auteur-next-validation` review branch to `main`. Its tip is `36a634d`, 128 commits after
`2c80c4d`. It also adds three Windows fixes made on top of that tip. Several of the new tools are
still checked only offline or in the simulator. One part of the roadmap's acceptance test still needs
a person to approve how it looks. The tables below give the exact status of each.

The addon (`addon/`) and capture helper (`capture/`) source are unchanged from `2c80c4d`. The live runs below
used an `Auteur.asi` that was already installed. Its source revision was not established, so a live result
here shows how this checkout's MCP code behaved with that binary. It does not certify a binary built from
this tree.

### Windows fixes in this preview

- **Python on Windows.** Tools and tests no longer call `python3` directly. On Windows that name usually
  opens the Microsoft Store stub. They now use the first working Python 3 from `python`, `py` or `python3`.
  `AUTEUR_PYTHON` overrides this ([tools/python.mjs](../tools/python.mjs)).
- **FFmpeg 9.** The fixes cover three things FFmpeg 9 changed or removed:
  - `-vsync` was removed; the tools use `-fps_mode` instead.
  - The no-op EXR `-apply_trc`/`-gamma` decoder options are gone.
  - FFmpeg 9 ignores `-color_primaries`/`-color_trc` when the frames carry no colour properties. PNG-in-MOV
    encoders and the tagged H.264 test fixtures now set those properties with `setparams`. Before this, those
    files were written with unknown primaries and transfer.
- **Building-car acceptance script**
  ([tools/acceptance/car-from-buildings.mjs](../tools/acceptance/car-from-buildings.mjs)):
  - **Pieces.** It tries pieces whose glass and scale can both be confirmed on build `1794606036`, starting
    with `prop_am_shopfront_01b`.
  - **Driving.** It hands the driver the car as a typed `Vehicle`.
  - **Twin check.** The second instance is compared with the texture the fitted parts had before
    recolouring. Before this fix it was compared with the probe deleted in stage 1, whose texture
    address changes when the model reloads.

### What passed live

Each run used build `1794606036`, protocol 4, in its own disposable offline Story Mode session on Windows.
Each run first passed the read-only check
`node tools/verify.mjs --one game --expect <sha> --only "readiness: distinguish simulator"`.

| Check | Revision | Result | What it does not show |
|---|---|---|---|
| [Two-panel palette check](material-palette.md#checks) | `a5eff16` | Focused receipt passed. A reviewer inspected the three stills: only the target turned pink, the twin did not change, and undo restored the target. Separately, cleanup was confirmed, the camera was idle and no overrides remained. | Optical focus was not measured; `opticalFocusVerified` stays `null`. |
| [Stage motion](stage-motion.md), one `stage.motionTake` | `36a634d` | `observed`. Both holds were within tolerance, the twin was unchanged at both holds, and cleanup was ok. A separate watcher saw the spawn, slide, lift and removal. The clip decoded with no errors. | The props were a few pixels wide, so the turn was confirmed only from readback. This was a single small take. |
| [Building car](roadmap.md#a-test-that-ties-it-together), all seven stages | `0d1638d`, the same code as this preview | All seven mechanical stages passed and the run ended `pending_visual_review`. The car drove 53 m and turned 30°, with all five parts attached and 0.18 m drift. The pink was per instance and the twin kept its original glass. The 250-frame clip decoded with no errors. A separate check found no spawned models left over, an idle camera and no jobs. | **No visual pass.** See below. |

### Visually pending: the building car

The mechanical stages pass, but the result does not yet look like a car made of buildings. The shell is visible
from three angles, the windows are clearly pink and the shell stays with the car through the turn. But:

- **It reads as a cage.** The five pieces look like pink shopfront frames rather than a closed body.
- **The sides are mostly open.** Uniform "fit" scaling covers only about 40% of each side.
- **The roof stands upright.** `place.fit` stands a top or bottom piece upright, the same way prefab walls are
  placed. The script does not pass a `rot` to lay the roof flat.

Until a reviewer accepts the look from the stills and the driving clip, the roadmap's acceptance test stays
open. The script's `pending_visual_review` exit (3) is the expected result.

### Checked offline only

- **Portable suite on Windows.** `node --test tools/tests/*.test.mjs tools/bench/review.test.mjs` with
  Node 26 and FFmpeg 9.0.1: no failures.
- **Simulator or fixtures only.** Everything in the
  [new directing tools](status.md#new-directing-tools-offline-and-simulator-evidence) table, and every
  status row marked *Simulator* or *Dry run*, has no live run in this preview.

### Skipped on Windows when optional tools are missing

These tests report themselves skipped rather than passing. Each one needs a tool this preview does not install:

| Needs | Tests |
|---|---|
| Blender | 8 independent mesh, glTF and EXR import checks |
| tesseract with a Latin font and PIL raqm | 3 [credit roll](credit-roll-bench.md) checks |
| zbar and qrencode | 2 [frame trace](frame-trace.md) checks |

Some tests that pass also skip an extra cross-check when OpenTimelineIO (Python) or Blender is absent. The test
log names each one. Their own assertions still run.
