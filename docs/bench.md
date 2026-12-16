# Blind trials and scripted replays

A blind trial gives a fresh agent one sentence and access to Auteur. A rehearsed run uses a reference
script or a previously seen task. Compare these modes separately. Both use a live game and can change
the world. Use a disposable, idle session, with no other agents or players changing it. Full trials
refuse to start with a running game job or leased camera. Cleanup never stops *all* jobs: the
job list does not prove which agent started one. A remaining job or camera, failed deletion or
failed restore blocks a pass. Inspect the reported names and handles before trying another run.
Check-only mode inspects the current scene; it does not release a camera acquired by another script.

## Run a trial

From the repository root, use `node tools/bench/blind.mjs --dry` to validate the tasks, parser fixture
and outcome rules without starting an agent or contacting the game.

| Command | Purpose |
|---|---|
| `node tools/bench/blind.mjs --check-only <id> --cleanup` | Check the current scene. Add `--setup <js>` to prepare a positive control. |
| `node tools/bench/rehearsed/run.mjs <id>` | Run a reference script, check the scene and attempt cleanup. |
| `node tools/bench/blind.mjs --task <id> --timeout-min 15` | Start a new agent. Use `--mode rehearsed` if it has seen the solution. |
| `node tools/bench/compare.mjs --task <id>` | Compare results by mode, build, commit and model. A trailing `+` marks a dirty tree. |

Blind runs require the `claude` executable on PATH. Windows needs a directly executable command.
The harness starts the agent in an empty temporary directory with an Auteur-only MCP configuration.
It saves the raw stream there and appends a row to `.local/bench/trials.jsonl`. Keep both local.

## Interpret the evidence

Each [task](../tools/bench/tasks/blind.json) defines a check and cleanup. The harness records recent
handles before starting. A preparation script may also snapshot state for restoration. Cleanup is
best effort, especially if traffic changes or an agent starts a background job.

| Task | What the check measures | How to judge it |
|---|---|---|
| Building car | Number of new props | Inspect the shape and materials in the image. |
| Handshake | Actors with active scenes or scenarios | Check both actors, hand contact and timing. |
| Orbit | Active camera | Review the footage. The camera may have stopped before the check. |
| Street paint | Pink primary paint on at least 80% of up to 30 vehicles within 60 m | Treat this as a sample of nearby traffic. |

The first three tasks return `review` even when the automatic check succeeds. Their recorded checks
are supporting evidence. The comparison shows how many runs still require review. Other outcomes
include `pass`, `fail`, `timeout`, `launch-error`, `agent-error`, `cleanup-error`, `check-error` and `unchecked`.

The handshake reference requires an indexed setup with two direct roles. It checks the cast
during playback and waits for completion and release. A missing setup is a failed rehearsal, not
evidence that every handshake is impossible. The orbit reference releases the camera when it
finishes, so the proxy can be false even after a complete orbit.

The first-run metric (`timeToFirstUsefulMs`) measures time to the first successful Auteur run,
including read-only queries. Failed calls include tool errors and responses containing `"ok":false`,
which can include individual failures in a batch. A retry means a later invocation of the same tool
after a failure. Interventions count plain user messages. Inspect the stream for context.

For simulator prompts and request-cost measurements see the [benchmark guide](../tools/bench/README.md).

## Record a visual decision offline

Save the evidence **during** the run, before cleanup. The harness doesn't record it for you.
Put the JPEG, PNG or MP4 beside the trial log in `.local/bench/`. One image or clip can show a
building car; use a clip for handshake timing or camera movement. Inspect it yourself. A count,
a seated driver, or an active camera doesn't show that the requested scene was visible.

```powershell
node tools/bench/review.mjs --task car-from-buildings
# Substitute the printed ID and the filename of the evidence you examined.
node tools/bench/review.mjs --id <id> --verdict partial --evidence car.png --note "Body visible, but no wheels"
node tools/bench/compare.mjs --task car-from-buildings
```

- With no arguments, `review.mjs` lists pending trials, including their mode, proxy result and
  what to look for. Use `--all` to include decided trials. Both commands accept `--file <log>`.
- Choose `pass`, `partial` or `fail` based on what you saw. Only a full pass counts toward the pass
  rate. Leave ambiguous or missing evidence pending. Reopen with `--id <id> --verdict review
  --note "reason"` (no evidence), or record another decision to supersede the last one.
- Decisions append to `<log>.reviews.jsonl` without editing the original results. Each is bound
  to one trial and the evidence file's SHA-256. Missing or changed media put the trial back
  in review. File signatures and checksums can't verify the picture's content or provenance.
  Keep all three files local. Run one review command at a time.
- Older visual proxy passes **and failures** from successful runs also need review. A failed
  script, timeout, launch error, check error or unchecked run can't be promoted by review.

Run `node --test tools/bench/review.test.mjs` for the offline CLI checks with synthetic logs and
file signatures. Neither the tests nor the review and comparison commands start an agent or a game.
