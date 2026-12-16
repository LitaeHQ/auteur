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

## Choose evidence that answers the question

Try a new goal in **help**, then compare the leads with a rehearsal plan in
**run**. Neither of these calls directs a performance.

```js
const goal = 'Survey the concourse for pedestrians then track their spacing through the turn';
const { paths, gaps } = await game.routes(goal, { mode: 'commands' });
const { state, blockers } = await game.plan(goal, { readOnly: true });
return { paths, gaps, state, blockers };
```

- **Find candidates.** A nearby search leads to `world.survey`. Check coverage
  before using `world.select`; left and right use the anchor's heading.
  A saved survey can be filtered offline. `world.changes` compares two complete,
  same-session surveys, not the journey in between. An absent driver link is
  not a seat check.
- **Test a moving relationship.** Resolve fresh, distinct entities before
  `continuity.watch`; do not pass survey rows as handles. Inspect gaps before
  trusting distances, turns and drift. Require the lead to travel too.
  Keep the original result in the same script for `continuity.frames` and
  `continuity.at`. `continuity.analyse` on copied pose rows is replay only.
  No pose sample establishes gaze, uninterrupted screen identity or contact.
- **Check a site and a layout.** When installed, `scout.scan` samples a loaded
  patch; `scout.plan` only works from supplied heights. `blocking.plan` and
  `blocking.fit` work from declared footprints. Copy an existing arrangement
  with `blocking.copy` or measure a cast against marks with `blocking.check`.
  These do not place a prop, move an actor or certify a clear path.
- **Keep the evidence.** For large plain JSON results, ask to “page the full
  report”. Use `observations.open` before returning data. A next-page request
  uses `observations.page`; filtering a frozen snapshot uses
  `observations.read`. These preserve the input, including its limitations.
  Never treat a JSON copy as a live receipt.

A physical constraint can leave useful paths but block a heuristic plan.
For example, “recolour only the trim” needs evidence of a separate binding;
a palette edit may affect a shared surface. To resolve a gap, establish the
missing condition or split the request into explicitly reviewed calls.
An unsupported module is not silently replaced by a recipe with the same name.

## Check

`node --test tools/tests/scene-routes.test.mjs tools/tests/scene-discovery.test.mjs` runs offline with an isolated
temporary recipe registry and a private absent pipe, including a real MCP worker.

Small Windows check (not run): in offline Story Mode, ask `help` for exactly the
goal above, then pass the code above to `run`. Record the build, returned path
names, gaps and request/native counts (omit local recipe details). With all
modules installed, both should mention `anim.rehearse`, `cam.inspect`,
`capture.stop` and `intent.undo`. No clip, camera move or recipe should start.
This verifies discovery only, not a successful shoot.
