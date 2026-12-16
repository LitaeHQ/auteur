# Plan a take before touching the scene

Ask the MCP `help` tool for `game.plan`, then use `run` with the script below. The planner works with the game closed. It does **not** call the game, load a scene, bind actors, open a recorder, run a recipe, save a plan or produce an executable script.

```js
return await game.plan(
  "Align a sign flush against the kiosk then film an orbit around the kiosk then push in on the lettering"
)
```

This draft separates three beats. Fit the existing sign before filming. Start the recording, orbit, stop that camera handle, and only then start a push. Finish the clip **before** restoring the sign. The clip does not establish that the letters were legible: inspect the pictures. No sign, kiosk, model, offset or camera path is assumed to exist.

## From intent to a reviewable order

Use `game.routes` for broader discovery. `game.plan` accepts a brief of up to 600 characters or 1–8 reviewed dotted call names in order. Separate prose beats with “then” or semicolons. Within a beat the English router may add checks, miss a clause or offer a related operation, not a literal interpretation. A recording covers that beat and the rest of the take. Use a list to resolve ambiguity, keep intentional repetitions or place the start boundary precisely:

```js
const p = await game.plan([
  "place.fit", "materials.palette", "capture.start", "journey.watch"
])
if (p.state === "blocked") return p.blockers
return { before: p.preflight, steps: p.steps, afterMotion: p.recheck, unwind: p.finally }
```

Here the observer watches an independently driven trip. It doesn't start a driver task. Check placement again after motion, while the placement token is still valid. Finish the clip by its own ID, undo the palette, then undo the fit. Return to the baseline pose and framing before any image comparison. If that is impossible, mark the comparison unconfirmed.

- **Preflight:** the listed calls are work still to do. Verify the intended build, offline Story Mode, one controller, subject identities, required helpers and permissions. A catalog entry is not a live capability, a nearby candidate is not a match, and absence from a survey proves nothing.
- **Steps:** read `help` for the named operations, including grouped references. `before` and `need` are per-step conditions; `verify` and `proof` identify evidence to obtain, sometimes *during* a step. An empty verifier list can mean inspect the result itself. Follow `close` before advancing; `loss` marks what cleanup cannot restore. No synchronization between serial steps is promised.
- **Recheck and finally:** IDs count from one and distinguish repeated calls. Recheck before undo. In one script, track returned handles, snapshots and even partial or error tokens by step ID. Use actual `try/finally`, guard each release independently and unwind only acquired resources. Report missing evidence, pending tokens and failed restores. A hard stop can interrupt cleanup.
- **Policies:** `{ readOnly: true }` rejects proposed scene changes and recording. Reads may still require live observations or pictures; use only audited pure readers and no camera-focus or save options. `{ requireUndo: true }` excludes known non-invertible actions such as driver task replacement, weather overrides or leaving a recording on disk. A scoped undo path is **not** a guarantee that cleanup will succeed. Neither flag is an execution sandbox.
- **Blocked:** no partial action list is returned for missing required references, unsupported calls, policy conflicts or detected ambiguities. Resolve the blockers and plan again. A draft is only a static checklist: it does not validate concrete arguments, deadlines, asset availability, identity, permission, actual visibility, success or restoration.

For a quick offline-only preview of other operations, request `await game.plan(["prefab.parts", "anim.rehearse", "game.lightPlan"], { readOnly: true })`. The output describes those three operations; it does not perform them.

## Follow the same subjects through a take

“Did the couriers stay in formation?” needs more than two endpoints. If the
English brief has no route, use this explicit read-only plan in **run**:

```js
return await game.plan([
  "world.survey", "world.select", "continuity.watch", "continuity.analyse",
  "continuity.frames", "continuity.at", "world.survey", "world.changes"
], { readOnly: true })
```

`inputSteps` suggests the latest matching earlier receipts by ID. Here selection
uses survey 1; analysis, frame inspection and timestamp lookup can share take 3;
the endpoint comparison uses surveys 1 and 7, in order. These are suggestions,
not automatic bindings. Check the actual subjects, session and timing. For
[selection](world-survey.md), inspect each chosen handle before passing
`entity(handle)` to [the watch](continuity.md). Reject ambiguous identities.
Keep the original watch result in that script for `frames` and `at`. Use a
same-host capture clock for `at`, **not** the survey receipt time. Omit the
lookup when there is no timed capture.

- A pair of pedestrians can switch sides and return between surveys. Check
  relative drift throughout the take as well as travel. An unchanged endpoint
  doesn't prove they held formation.
- For a banner fitted to a turning boat, plan `["place.fit","continuity.watch","continuity.analyse"]`
  with `requireUndo:true`. The observer doesn't move the boat. Check that it
  turned, inspect sampling gaps and run the suggested `place.recheck` before
  undo. A good fit doesn't prove the banner was visible.
- With only saved observations, plan `["world.select","world.changes","continuity.analyse"]`.
  Supply full surveys and separate timed poses. Survey headings are not 3D
  rotations, and replayed poses count as provided data, not a live take.
