# Release notes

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
