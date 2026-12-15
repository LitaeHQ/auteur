# Running the benchmark

Build the addon and simulator first. Run one benchmark at a time from the repo root.

- `node tools/bench.mjs` uses the scripted baseline.
- `node tools/bench.mjs --agent` exchanges JSON lines over standard input and output.
- `node tools/bench.mjs --plans answers.json report.json` replays externally written calls. The input is an array in prompt order. Each item is an array of calls in the same format as interactive mode. Each plan is run unchanged from both starts.

In interactive mode the harness sends `{"id":1,"prompt":"..."}`. Give the agent only the prompt and the MCP tools. Submit one call per line, for example `{"tool":"help","args":{"goal":"facts.query"}}` or `{"tool":"run","args":{"code":"return await me.pos()"}}`. The harness sends `{"result":"..."}` after each call. Only help, find and foreground run are available. End the case with `{"done":true}`. The last run should return the requested JSON value directly. The harness advances to the next prompt. Exit status is nonzero for any wrong outcome or forbidden change.

The grader runs outside the agent's server. It checks ordered IDs against file records, or reads player and clock state separately. The two starts are on foot in the morning and driving at night. The fixture resets position and time for each case. The effects list names monitored differences outside the permitted changes. The monitored fields are player position, health, vehicle, seat, clock hour, active jobs, recent live spawns and inventory. Minute drift is allowed. A transient change that was reversed, damage outside those fields or an unimplemented simulator effect can go undetected. A destructive answer can invalidate the next start.

The reports contain counts and outcomes only. Calls include help and find. Requests count pipe messages sent by the agent's server during the tool call, including initial connection and player lookup. Setup and grading use another connection. Reports are local files (ignored by git). Plans written by whoever also wrote the harness are regression results, not an evaluation. The prompts are separate from recipe and goal tests. Use a fresh agent with no access to the fixtures for a blind evaluation.
