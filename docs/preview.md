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
focused palette check passed (1/1). The capture helper passed its separate self-test on test
windows. Neither was a live game run. Appearance, camera release and cleanup in Story Mode
still need verification.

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

## Fetch the exact candidate on Windows

Use [PowerShell 7 and the Windows build tools](install.md#what-you-need). Get the approved
branch and full commit ID from the release owner. In an existing Auteur checkout with
`origin` pointing to the project and an initialised ViceHook submodule, run from the root:

```powershell
$branch = Read-Host 'Approved review branch'
git check-ref-format "refs/heads/$branch"
if ($LASTEXITCODE) { throw 'Invalid branch name' }
$sha = (Read-Host 'Approved 40-character commit SHA').Trim().ToLowerInvariant()
if ($sha -notmatch '^[0-9a-f]{40}$') { throw 'Need the full commit SHA' }
$sdk = Join-Path $PWD 'upstream/vicehook'
git fetch --no-tags --no-recurse-submodules origin "refs/heads/$branch"
if ($LASTEXITCODE) { throw 'Fetch failed' }
$tip = git rev-parse --verify 'FETCH_HEAD^{commit}'
if ($LASTEXITCODE -or $tip -ne $sha) { throw 'Branch moved or candidate unavailable' }
$review = Join-Path $PWD "../Auteur-review-$($sha.Substring(0,12))"
if (Test-Path -LiteralPath $review) { throw 'Choose a new review directory' }
git worktree add --detach $review $sha
if ($LASTEXITCODE) { throw 'Worktree creation failed' }
Set-Location -LiteralPath $review -ErrorAction Stop
```

This does not pull into `main`. If the branch moved, confirm the new SHA before testing it.
With a fresh recursive clone already at that revision, just set `$sha` to the approved
full commit ID and omit `--sdk-from $sdk` below. Never substitute the newest ViceHook revision for the pinned one.

## Run the offline preflight

For candidates with [the preflight tool](../tools/preflight.mjs), run from the review root:

```powershell
node tools/preflight.mjs --windows --expect $sha --sdk-from $sdk && node capture/test.mjs
```

Stop on any error. The Windows preflight checks the exact clean commit at the start and
end. It reads pinned SDK headers and the native database from local Git objects into an empty
worktree submodule folder, or verifies existing inputs instead of overwriting them. A missing
pin or mismatched input blocks the build.

The tool runs the portable tests, journey checks and two dry runs, builds and checks the
addon, builds the simulator, runs only the palette simulator check and builds the
capture helper. It does not install or reload anything in the game. The **separate** capture
self-test uses its own windows. Neither step verifies the colour of the glass in the game.

The temporary lock covers **Windows preflight only**, not the capture self-test or live game.
If busy, check the reported lock file's PID and wait for its owner; never steal the lock.
For just the portable checks, run `node tools/preflight.mjs --expect <full-sha>` with the
approved SHA substituted. For older commits without this tool, use the [manual checks](testing.md).

## Hand off one live session

Assign one operator (for example, one Astra agent) the terminal, approved SHA and one test.
Wait for the previous operator to finish and confirm that no other client is sending commands.
Do not start a second game or stop someone else's jobs. Keep the same worktree and commit
through cleanup. Use only a designated offline test save.

First confirm playable **offline Story Mode** independently, then make the
[read-only focused check](testing.md#one-check-at-an-exact-revision) with
`--one game` on this revision. A loaded add-on or a window alone does not
prove a player is readable. If that check fails, keep the exact blocker.
Do not start a take or substitute a simulator result.

Before and after the [two-panel check](material-palette.md#checks), independently record
`game.status()` (same build and instance, not a simulator), `game.jobs()`, `cam.status()`,
`materials.overrides()` and the panel handles from `world.find({ model: "ds_13_bglass02" })`.
This is a ledger query, not a scan of all visible props. Require no running jobs, no active
camera and no shared overrides before starting. Check that jobs, overrides and panel handles
return to baseline. If a read fails, is truncated or leaves cleanup uncertain, stop and
report the gap rather than starting the next trial.

Keep the command, exit code, focused receipt, readings and three same-run JPEGs together in a private run
folder outside version control. Match the ordered JPEG hashes against the receipt; if another reviewer needs
the evidence, transfer only these test artifacts privately and check the hashes on receipt.
Hand back the terminal only after confirming cleanup or explicitly reporting a blocked session.

## Before merging

1. **Check the exact revision.** Record the candidate SHA, Node version, game build, loaded
   addon and capture helper. A build in the review folder does not replace the loaded addon.
   Use a compatible installation in a disposable, offline Story Mode session. If the camera is
   in use, stop. Do not use a general `--all` run for a targeted check.
2. **Verify the two panels.** Follow the [small live check](material-palette.md#checks). Keep
   all three pictures from that run. Compare before, applied and restored: only the target
   should turn pink. Check both deletions and that control of the camera returns. Compare
   `(await cam.status()).value` before and after: `leaseHeld: false`, `active: false`,
   `rendering: false`, `ownedCamCount: 0`. Missing pictures are inconclusive; failed cleanup
   blocks the next test.
3. **Match the claim to the evidence.** A passing panel test covers that edit only. To claim
   the [building car](roadmap.md#a-test-that-ties-it-together) works, review all seven stages,
   three distinct views and the filmed turn. The earlier capture lacked the shell. The run at `0d1638d`
   showed it, but as a cage of frames with an upright roof, so it is still pending visual review. Keep the
   rejected and corrected takes if claiming a successful correction. A scripted run does not
   measure a fresh agent's ability to solve a new request; use [blind trials](bench.md) for that.

Hold the merge if the checks fail, the evidence is missing for a claimed effect, or a change
remains after cleanup. Report the exact command and exit code, what the game measured, what
you saw, what was restored and what you did not test. Keep pictures, clips, machine paths,
raw reports and local data [out of git](../CONTRIBUTING.md#what-is-in-git-and-what-stays-on-your-machine).
