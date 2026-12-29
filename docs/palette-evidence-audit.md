# Audit one Windows palette evidence packet offline

Use this review tool **after collecting** the evidence for the
[focused two-panel live check](material-palette.md#checks). It does not open a
launcher, game, simulator, MCP session, Windows connection or camera. It
compares an operator's supplied observations, the two pinned
`auteur.focused-check/1` receipts, and the actual bytes of up to three
explicitly named local JPEGs. Use an independently agreed candidate SHA.

## Collect in this order

1. **Launch or world observation.** Keep one Windows operator. Work in a
   clean, detached review worktree and use only a designated offline Story
   Mode test save. Inspect the ordinary known launch and prior evidence
   first. Don't repeat an unchanged stalled launch, alter the normal
   installation, or bypass security or authentication. Observe a playable,
   visible, unpaused Story Mode view independently. A process, FPS counter,
   loaded DLL or prior simulator result does not count. If no world is
   visible, record that and stop without classifying the root cause.
2. **Read-only runtime check.** From the selected checkout run
   `node tools/check/verify.mjs --one game --expect $sha --only "readiness: distinguish simulator"`.
   Keep the focused JSON line, exit status, relevant readiness reason and
   actual candidate/add-on/helper identifiers locally. A reachable pipe
   and a simulator or fixture do not pass. If a visibly playable session
   fails the runtime check, label it a bridge/add-on diagnostic, not a
   scene result.
3. **One small scene check.** Independently read the idle state first
   using `game.status()`, `game.jobs()`, `cam.status()`,
   `materials.overrides()` and `world.find({model:"ds_13_bglass02"})`.
   Confirm all reads are complete, no active camera or overrides exist, and
   no jobs or other operators are running. Then run once:
   `node tools/check/verify.mjs --one game --expect $sha --all --only "palette: game:"`.
   Retake the read-only state immediately after in the same session.
   Inspect both panels in the three ordered stills. Verify that only the
   target turned pink, the control stayed unchanged, the target restored,
   the two owned panels were removed and the separate ledger returned to
   baseline. A failed or uncertain cleanup blocks any next take. Do not
   stop or clean up another operator's session.

The existing [preview instructions](preview.md#hand-off-one-live-session)
also describe worktree isolation and evidencing restoration. The older broad
`tools/check/verify-live.mjs` is not this narrow palette experiment.

## Store the local packet

Put these fields in a private local JSON file. Do not check it in, or share
saved profiles, raw logs, machine paths or unrelated captures.

- `schema:"auteur.palette-evidence/1"`.
- `launch`: `{witness:"operator-visible",at,offlineStoryMode,visibleResponsive,paused,onlyController}`.
  These flags are manually observed. Don't set them from a readiness receipt.
- `readiness` and `palette`: the unchanged focused JSON receipts.
  `readinessExit` and `paletteExit`: actual integer process exit status.
- `before` and `after`: independent local reads summarized as
  `{at,session,build,protocol,simulator,complete,camera,runningJobs,activeOverrides,panelIds}`.
  Use the same stable opaque session label for the two records only if
  their original `game.status().instance` agrees. A changed instance must
  remain distinguishable; don't copy the prior label if it changed.
  `complete` means every query was readable and not truncated.
  `camera` carries `leaseHeld,active,rendering,ownedCamCount`; the latter
  must be zero and the flags false. `panelIds` is a distinct, bounded
  list of the relevant panel ledger identities (not a count); preexisting
  unrelated matching props must still be there afterward.
- `cleanup:{ownedDeletions,undoRestored}`: the focused test's diagnostic
  observations, separate from the before/after ledger.
- `visual:{reviewer:"operator-observed-triplet",onlyTargetPink,controlUnchanged,restoredAppearance}`:
  enter the result only after inspecting both panels in the actual ordered
  image files. If uncertain, omit it or report false. No image content is
  interpreted by this tool.

Use UTC ISO timestamps with milliseconds, such as
`2026-12-16T20:00:10.000Z`. The chronology is visible Story Mode, focused
readiness, independent baseline, palette receipt, independent final state.
The receipts don't carry a session label; the two snapshots add a reported
identity check, not a cryptographic cross-receipt binding.

```powershell
node tools/post/audit-palette-evidence.mjs $sha evidence.json before.jpg applied.jpg restored.jpg
```

Omit all three image arguments if reporting a blocker before the scene test.
Exit 0 means `review-ready` (the supplied packet is internally consistent),
1 means there is a hold or evidence gap, and 2 means invalid input. A
failed pre-dispatch gate differs from an interrupted scene test: on the
latter, treat cleanup as unresolved until the evidence shows otherwise.
The JSON summary strips local identifiers and reports `storyModeConfirmed`,
`visualConfirmed`, and `cleanupConfirmed` as null. It does not decide a merge,
establish the loaded binary, sign a receipt, decode a JPEG, guarantee a
continuous session, or establish that a fresh agent could independently
direct a different scene. Its tests use synthetic evidence, not live files.
