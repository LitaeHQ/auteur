# Status and limits

Developed against one game build: GTA VI Xbox Series 1.0.2.1, build `1794606036`. Everything that touches engine
internals checks the build and the first bytes of each routine before use and reports itself unavailable otherwise.

| Capability | Status |
|---|---|
| Pipe protocol 4, capabilities, leases, stats, session ledger | Checked in the game |
| Direct ped spawning, formations, grounded calm formations | Checked in the game |
| MetaPed inspection and strip, appearance-preserving heal | Checked in the game |
| Looks (enumeration, model-level, streamed wear), body controls | Checked in the game |
| World discovery, entity pools, ground probe | Checked in the game |
| Camera director | Checked in the game |
| Native hooks, direct native calls, memory workbench | Checked in the game |
| Script threads and type reflection, script and clip search | Checked in the game |
| Protagonist switch, suspicion inspector and stealth level | Checked in the game |
| Animation dictionary loading, AnimScene creation and pinning | Checked in the game; `bind`, `start`, `stop` and `PLAY_ENTITY_SCRIPTED_ANIM` report `unsupported` |
| Ground-aware teleport with rollback | Simulator only |
| Per-vehicle mods, presets, paint, snapshot and restore | Simulator only |
| Giving a weapon | Not simulated; `tools\verify.mjs --all` checks it against the game |

`node tools\verify.mjs` and the `capabilities` tool say what holds on the machine and build in front of you.

## Limits

- Goal reading uses field names, units, catalog vocabulary and a small English grammar. Examples include
  “vehicles between 120 and 200 km/h”, “cars under $100000 with at least four seats” and “interiors near Vice Beach”.
  Ambiguous origins show candidate IDs. A partial query names gaps. Check those before acting. Repeated bounds,
  alternatives, secondary rankings and arbitrary descriptions can require a hand-written query.
- `node tools/check-help.mjs` compares the printed query's IDs, groups, matched and ranked counts against
  execution. For live-only fields help defers the answer to the query and the test compares it with cached
  observations. Seat slots can include unusable seats.
- Models are never loaded in bulk to measure them. Explicit single-model measurement and its retry path have only
  been exercised in the simulator.
- The verification file records successful invocations inside passing checks. Some operations confirm only a return
  shape or dispatch. A HUD job cannot prove its text was visible. A notification cannot prove anyone saw it.
  `check` and `expect` should assert the particular outcome requested.
- Driving checks speed, with one retry for a stalled car if the driver is still seated and the vehicle is intact.
  Speed does not prove a route exists. Check arrival separately.
- A plane near the ground is lifted 900 m before handoff. Boats and helicopters remain unverified.
  Scans cover AI lists and their neighbours, which can miss entities. ViceHook's mission commands are unavailable.
- Shop items and engine weapon definitions stay separate. The local catalogs have no verified common ID.
- The catalog names fewer ped models than the game has, and gives clothing no readable category
  (see [knowledge.md](knowledge.md)).
- Nothing in the game switches the addon off: it serves any local client while the game runs. Take `Auteur.asi`
  out of the mods folder to stop it.
- Stopping a script cancels its parked requests. It cannot undo completed actions or interrupt a single native
  call. Independent game jobs continue until their own deadline, condition or stop. A JavaScript loop that blocks
  the worker can force a thread restart and end other routines.
