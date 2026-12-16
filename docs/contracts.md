# Check your call list in one read

Use `game.routes` to discover tools, `game.plan` to think through order and cleanup,
and `game.contracts` when you have exact names but still need the call shapes.
These examples are scripts for the MCP **run** tool. Neither performs the proposed work.

```js
return await game.contracts([
  "cam.lookAt", "cam.frame", "capture.start", "cam.set", "capture.stop", "cam.release"
])
```

Six names share two reference entries, `cam` and `capture.clip`. Reading the latter
once gives the start and stop options, but **not** a promise that starting returns
the final video report. Keep the start result's clip ID, and inspect the file
and frames after stopping. Releasing a camera isn't proof of a good shot.

```js
const p = await game.plan(["world.survey", "world.select", "continuity.watch"])
if (p.state === "blocked") return p.blockers
return await game.contracts(p.steps.map(s => s.use), { maxChars: 6000 })
```

- Pass **1–8 names**, without parentheses, arguments or scripts. Repetitions
  collapse in first-seen order; use the plan itself for repetitions and ordering.
- **available** means a static reference **and** a function binding in this
  language worker. `help` links each name to one entry in **references**.
  `instance: true` means call the method on a suitable object, not a global
  class. For example, look up `Entity.pos` and call `await prop.pos()`.
  `via` identifies inherited methods such as `me.pos` via `Entity.pos`.
- **unresolved** is not proof of missing game support. Check spelling
  (`cam.ORBIT` is not `cam.orbit`), non-callable groups, and unavailable or
  indirect bindings. Dynamic recipes, native proxies, private class prototypes
  and shorthand not indexed in the reference may not resolve. Use **help** or
  inspect trusted local recipes separately. Suggestions never replace a call.
- **required** lists presence checks for primary results, not success criteria.
  **guide** gives the planner's evidence and recovery advice for that name
  alone, or its blockers. A method can exist without a reviewed plan. Do not
  infer read-only behaviour, an undo path, or safe combinations from omissions.
  Review the whole plan for conditions spanning steps.
- Return the bundle **alone**. `maxChars` (default 7000, range 4096–13000)
  budgets the formatted JSON, not the surrounding MCP message. Names and
  misses stay visible. Signatures and result descriptions take priority, then
  guides, summaries and examples. A reference's **omitted** list or a guide of
  `"omitted"` means request fewer names, raise the budget or use **help**.
  Examples belong to their entire reference and are not executable instructions.

This lookup needs no game, casts no actors and invokes no candidate. The normal
MCP session startup still applies. It doesn't check arguments, live availability,
permissions or outcomes. Read the actual evidence before reporting success.
