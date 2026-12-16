# Reviewing the directing preview

The preview adds ways to plan a scene, check the result and undo changes. Start with one
visible change: can Auteur turn one pane pink, leave an identical pane alone, then put the
first back? A material readback alone cannot answer that question.

## What changed

| Agent's question | Where to start | What still needs checking |
|---|---|---|
| Which commands and parts could work? | [Scene routes](scene-routes.md) and [part search](parts.md) | Read the gaps. A catalogue match may not load or fit the rendered scene. |
| Did the right actors play together? | [Rehearsal](directing.md) and [cast checks](scene-cast.md) | Inspect timing and contact in footage, not just handles or clip names. |
| Can I see the change? | [Camera inspection and corrections](directing.md), [palettes](material-palette.md) and [lighting](scene-looks.md) | Compare fresh pictures, check an untouched copy, then verify undo. |
| Did the car actually arrive? | [Journey checks](journey.md) | Look for the same occupants, ordered stops and a settled final arrival. Speed alone does not count. |

**Recorded baseline.** Revision `28c337c` (30 commits after `2c80c4d`) passed 156 portable tests
on Linux. On Windows a test server still held its temporary directory open during cleanup.
Revision `787226c` waits for it to exit. On Windows all 11 parts tests then passed three times
and the full Node run passed 156/156. Rerun the [portable checks](testing.md#portable-checks)
on the actual candidate, including both dry runs.

**Windows simulator, `787226c`.** The linked worktree lacked ViceHook. With a verified export
of the pinned `c9d87a9` source in that worktree, the addon and simulator built locally and the
focused palette check passed (1/1). This was not a full simulator run. Live appearance, camera
release and cleanup in Story Mode still need verification.

## Try it with the game closed

From the candidate checkout run `node tools/mcp-call.mjs --init` to check the server identity
and tool list. In a fresh MCP session pointing at this checkout, ask **help** for
“Compare dawn and noon, then restore the clock.” Then give **run** this script:

```js
const goal = 'Compare dawn and noon, then restore the clock.';
const { paths, gaps } = await game.routes(goal, { mode: 'commands' });
return {
  suggestions: paths.map(p => p.use), gaps,
  plan: game.lightPlan([{ time: '06:15' }, { time: '12:00' }])
};
```

Look for `game.lightStudy`, the two requested times and zero game requests from **run**.
This only plans the takes. It does not touch the clock or weather or produce any pictures.
For an automated check of the real MCP client and server, run
`node --test tools/tests/release-stdio.test.mjs`.

## Check the candidate on Windows

Use the [Windows prerequisites](install.md#requirements). Run from the review checkout root,
one step at a time. Stop on any error. A linked worktree can have an empty `upstream/vicehook`
even when the main checkout is complete. It also starts without the ignored binaries and local data.

```powershell
git rev-parse HEAD
git status --short
git submodule status -- upstream/vicehook
git ls-tree HEAD upstream/vicehook
```

Require a clean checkout at the intended commit. The submodule status must start with a space
and match the commit in the tree. A leading `-` means uninitialised, `+` a different revision,
and `U` a conflict. The simulator needs both the SDK and the native database under that
folder. Setting `VICEHOOK_SDK` alone is not sufficient.

If the linked worktree is missing ViceHook, leave the original checkout alone. For a published
candidate, substitute its branch and clone into a **new** directory outside the checkout:

```powershell
git clone --recurse-submodules --branch <review-branch> https://github.com/LitaeHQ/auteur.git Auteur-review
```

Repeat the checks above in `Auteur-review`. Don't use `--remote` to replace the pinned revision.

These commands build inside the checkout, without installing or reloading the addon in the game:

```powershell
cmd /c addon\build.bat
node tools/verify-build.mjs
cmd /c tools\sim\build.bat
node tools/verify.mjs --sim --only palette:
cmd /c capture\build.bat
node capture/test.mjs
```

The simulator checks the material operations, not the colour. The capture test uses its own
windows. Neither is the live test. If a prerequisite is missing, report the blocked step instead
of switching to a different checkout's results.

## Before merging

1. **Check the exact revision.** Record the candidate SHA, Node version, game build, loaded
   addon and capture helper. A build in the review folder does not replace the loaded addon.
   Use a compatible installation in a disposable, offline Story Mode session. If the camera is
   in use, stop. Do not use a general `--all` run for a targeted check.
2. **Verify the two panels.** Follow the [small live check](material-palette.md#checks). Keep
   all three pictures from that run. Compare before, applied and restored: only the target
   should turn pink. Check both deletions and that control of the camera returns. Compare
   `(await cam.status()).value` before and after: `leaseHeld: false`, `rendering: false` and
   `ownedCamCount: 0`. Missing pictures are inconclusive; failed cleanup blocks the next test.
3. **Match the claim to the evidence.** A passing panel test covers that edit only. To claim
   the [building car](roadmap.md#a-test-that-ties-it-together) works, review all seven stages,
   three distinct views and the filmed turn. The earlier capture lacked the shell. Keep the
   rejected and corrected takes if claiming a successful correction. A scripted run does not
   measure a fresh agent's ability to solve a new request; use [blind trials](bench.md) for that.

Hold the merge if the checks fail, the evidence is missing for a claimed effect, or a change
remains after cleanup. Report the exact command and exit code, what the game measured, what
you saw, what was restored and what you did not test. Keep pictures, clips, machine paths,
raw reports and local data [out of git](../CONTRIBUTING.md#what-is-in-git-and-what-stays-on-your-machine).
