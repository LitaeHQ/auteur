# Running the benchmark

Build the addon and simulator first (with `AUTEUR_SLOT` set, the benchmarks use that slot's simulator). Run one benchmark at a time from the repo root.

- `node tools/bench.mjs` uses the scripted baseline.
- `node tools/bench.mjs --agent` exchanges JSON lines over standard input and output.
- `node tools/bench.mjs --plans answers.json report.json` replays externally written calls. The input is an array in prompt order. Each item is an array of calls in the same format as interactive mode. Each plan is run unchanged from both starts.

In interactive mode the harness sends `{"id":1,"prompt":"..."}`. Give the agent only the prompt and the MCP tools. Submit one call per line, for example `{"tool":"help","args":{"goal":"facts.query"}}` or `{"tool":"run","args":{"code":"return await me.pos()"}}`. The harness sends `{"result":"..."}` after each call. Only help, find and foreground run are available. End the case with `{"done":true}`. The last run should return the requested JSON value directly. The harness advances to the next prompt. Exit status is nonzero for any wrong outcome or forbidden change.

The grader runs outside the agent's server. It checks ordered IDs against file records, or reads player and clock state separately. The two starts are on foot in the morning and driving at night. The fixture resets position and time for each case. The effects list names monitored differences outside the permitted changes. The monitored fields are player position, health, vehicle, seat, clock hour, active jobs, recent live spawns and inventory. Minute drift is allowed. A transient change that was reversed, damage outside those fields or an unimplemented simulator effect can go undetected. A destructive answer can invalidate the next start.

The reports contain counts and outcomes only. Calls include help and find. Requests count pipe messages sent by the agent's server during the tool call, including initial connection and player lookup. Setup and grading use another connection. Reports are local files (ignored by git). Plans written by whoever also wrote the harness are regression results, not an evaluation. The prompts are separate from recipe and goal tests. Use a fresh agent with no access to the fixtures for a blind evaluation.

## Request-cost and latency benchmark

`node tools/bench-perf.mjs` runs a fixed set of representative scripts (from real sessions and the verification checks) against the simulator and reports wall time, script requests, pipe messages, elapsed game frames and native calls, plus cold-start, fixed per-script overhead, `help` / `find`, large-batch and parked-wait costs.

- `node tools/bench-perf.mjs --save tools/bench/perf-before.json` records a baseline.
- `node tools/bench-perf.mjs --compare tools/bench/perf-before.json` prints a before/after table.

## Blind trials

`node tools/bench/blind.mjs` gives a fresh headless agent only a task's sentence and the Auteur MCP server, then records time to first successful run, total time, calls, retries, interventions and the outcome in `.local/bench/trials.jsonl`. `node tools/bench/compare.mjs --task <id>` compares runs across builds, commits and modes. `--dry` validates the task files and the stream parser in seconds. For a visual trial, add `--record` to save fresh media locally before cleanup; the capture does not decide the result. See [the trial guide](../../docs/bench.md).

Of the supplied tasks, only `orbit-camera` currently supports an external agent or `--check-only`.
The shared spawn list cannot prove who created a prop or actor, and the MCP text result can truncate
the street-paint snapshot. The CLI refuses these cases before setup, even with `--mode rehearsed`.
For a scripted reference run use `node tools/bench/rehearsed/run.mjs car-from-buildings` or
`peds-shake-hands`. It counts and deletes only spawns returned directly to that run, after checking
the game instance and ledger identity again. Keep other clients idle: inspection and deletion are
separate game operations. If a timeout loses the receipts, cleanup fails rather than guessing;
inspect the disposable session manually. Dry runs and historical reviews remain available.
