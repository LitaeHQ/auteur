# Blind trials and scripted replays

A blind trial gives a fresh agent one sentence and access to Auteur. A rehearsed run uses a reference
script or a previously seen task. Compare these modes separately. Both use a live game and can change
the world. Use a disposable session and check cleanup before another run.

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
| Orbit | Active camera or job | Review the footage. The camera may have stopped before the check. |
| Street paint | Pink primary paint on at least 80% of up to 30 vehicles within 60 m | Treat this as a sample of nearby traffic. |

The first three tasks return `review` even when the automatic check succeeds. Their recorded checks
are supporting evidence. The comparison shows how many runs still require review. Other outcomes
include `pass`, `fail`, `timeout`, `launch-error`, `check-error` and `unchecked`.

The first-run metric (`timeToFirstUsefulMs`) measures time to the first successful Auteur run,
including read-only queries. Failed calls include tool errors and responses containing `"ok":false`,
which can include individual failures in a batch. A retry means a later invocation of the same tool
after a failure. Interventions count plain user messages. Inspect the stream for context.

For simulator prompts and request-cost measurements see the [benchmark guide](../tools/bench/README.md).
