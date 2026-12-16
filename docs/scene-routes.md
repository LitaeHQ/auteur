# Find a route from a scene request

Give MCP `help` the goal in plain English. For a method, use its full name: e.g.
`capture.stop` finds the recording entry; `intent.undo` finds the journal.
For the structured version, use MCP `run`:

```js
const goal = 'Rehearse two dancers and film each from three angles then restore everything';
return await game.routes(goal, { mode: 'commands' });
```

- `paths` groups complementary leads. Look up `before` and `use` first, plan what
  to `verify` and read each `note`. Save tokens **before** attempting recovery.
  An `undo` entry covers only what its documentation says, not the whole scene.
  These are not ordered steps: start filming before action, then stop in
  `finally`. Shots, fresh frames and measurements support different claims.
- `commands` gives the reference signatures in commands mode. `limit` (1–10)
  caps each candidate list, not the number of scene paths. Default mode
  (`"all"`) retains examples and the local native and script searches.
- `recipes` searches the current local names, tags and summaries without
  invoking saved code. Results include matching words and compatibility,
  not recipe source or private notes. Inspect `ext.source(name)` before reuse.
  An author's check, even on this build, does not prove a visual result.
- `gaps` can flag missing commands, missing recovery, or unrecognised clauses
  separated by “then” or semicolons (first eight clauses). A keyword match
  does not establish support. This English heuristic cannot parse arbitrary
  constraints or exclusions. Read the original request; an empty list of gaps
  is **not** evidence of completeness. Search unmatched pieces separately.

Discovery does not run candidates or change the scene. The MCP host can still
check its connection, and natural-language help includes current surroundings
when available. Test the actual outcome separately.

## Check

`node --test tools/tests/scene-routes.test.mjs` runs offline with an isolated
temporary recipe registry and a private absent pipe, including a real MCP worker.

Small Windows check (not run): in offline Story Mode, ask `help` for exactly the
goal above, then pass the code above to `run`. Record the build, returned path
names, gaps and request/native counts (omit local recipe details). With all
modules installed, both should mention `anim.rehearse`, `cam.inspect`,
`capture.stop` and `intent.undo`. No clip, camera move or recipe should start.
This verifies discovery only, not a successful shoot.
