# Recast a local recipe without replaying it

A camera recipe might work on **a driver, their vehicle and a sign just ahead**.
Yesterday's handles, coordinates and camera angle don't explain how to pick those
three subjects today. A recipe card names the relationships. It contains neither
a script nor the old cast. A different machine still needs the same inspected
local definition. Neither call below invokes a recipe, saves anything or asks the
game for a new observation.

## Describe the parameters once

Use `ext.list("driver")`, then `ext.source("routeView")` in **run**. Suppose the
local recipe takes `(sign, driver, car, zoom, angle, cover)` in that order. The
first three are handle **strings**, not Entity objects. Check its actual code,
dependencies, prerequisites, limits and cleanup notes first. The recipe is an
example, not a built-in.

```js
return game.recipeCard("routeView", {
  car:    {kind:"vehicle"},
  driver: {kind:"ped", driverOf:"car"},
  sign:   {kind:"object", owner:"auteur", from:"car", side:"ahead", withinM:3},
  zoom:   {kind:"number", min:0.5, max:3},
  angle:  {kind:"choice", choices:["high","low"]},
  cover:  {kind:"boolean"}
})
```

Keep the returned JSON, not the results of a cast. The digest covers the recipe's
name, argument order, body, check text, summary, tags, prerequisites, cleanup and
the normalized parameter rules. Reordering object keys is fine. If the local
definition or rules change, inspect the new source and rebuild the card. The
digest detects drift, not trust or compatibility. It doesn't capture downstream
dependencies, the game build, changing world state or author-check results.

- Describe every argument exactly once. Use 1–8 distinct simple argument names
  (up to 40 characters, excluding Object prototype names and `toJSON`).
- Include 1–4 distinct roles of kind `ped`, `vehicle` or `object`. Optional
  `owner` is `auteur`, `user` or `ambient`; `model` is an exact survey hash.
  A kind or owner does **not** establish semantics. The example's "sign" might
  be a chair. Inspect the model and images, or require a known model hash.
- `withinM` is inclusive 3D centre distance in metres. `side` is `ahead`, `behind`,
  `left` or `right` in heading coordinates, not in the camera view. Both use
  the player unless `from` names another role. Missing anchor heading cannot
  support a side constraint. `driverOf` on a ped requires both reports for
  **that** vehicle, not just any driven vehicle. Relationships may be cyclic.
- Other arguments must be finite numbers in an inclusive declared range,
  booleans or one of 1–8 exact labels (1–40 characters, ASCII letter first,
  then letters, digits, spaces, underscores or hyphens). No coercion or defaults.

## Cast against a different sample

Here `card` is the JSON above and `s` is the full result of a previous
[world.survey](world-survey.md), including source and coverage, not a screen
excerpt. The source must report `op: "world.discover"`; a scan or an unlabeled
list of poses isn't a survey. This checks the declared format, not provenance.
Replaying saved JSON works with the game closed. Asking for a **new** survey
separately requires a connected addon and is not part of casting.

```js
const values = {zoom:2, angle:"high", cover:false}
const result = game.castRecipe(card, s, {values})
return result
```

The matcher counts **all** assignments supported by the sample (at most
12 × 11 × 10 × 9). It excludes the player and candidates without a known
model, recomputes relationships from the supplied rows and never assigns one
handle to two roles. It never picks the first or the closest by default.

- `assignments` counts joint casts, independent of scalar errors. With no
  solution, inspect `blockers`, headings, driver reports and coverage. Try
  a better sample. Missing does not mean absent.
- With several solutions, `viable` lists the handles per role that participate
  in at least one full solution. Different roles' choices may be incompatible!
  Inspect the intended candidates and pin only those you can distinguish.
  For example, after choosing a particular sign handle in this sample:

  ```js
  const pins = {sign:result.candidates[chosenHandle].pin}
  return game.castRecipe(card, s, {values, pins})
  ```

  A pin binds a candidate to this card and survey context. Changed receipts,
  sessions, positions or candidate identities invalidate it. It is not a
  persistent entity ID, a credential or proof of freshness.
- With exactly one supported cast and valid scalar inputs, `draft.args` is
  the ordered **data** for review. Otherwise `draft` is null. Malformed
  contracts, missing local recipes, definition drift and invalid survey
  structure throw instead of returning partial arguments.

Even a unique draft is scoped to the supplied rows. The sample may be incomplete,
stale, simulated or fabricated. `localCheck` is the local recipe's author-check
compatibility with the current language session, not a test of the supplied
survey or new arguments. `executed` and `verified` are always false. A card
doesn't audit recipe code or satisfy its prerequisites. Check the actual cast,
permission and current identities again before any action. Use [game.plan](scene-plan.md)
on the underlying reviewed calls, not the extension, to plan independent effect
checks and recovery. Obtain fresh evidence and confirm restoration on each take.
Do not seed a [blind trial](transfer.md) with a prior solution.

Run `node --test tools/tests/recipe-cards.test.mjs` for synthetic survey and
real MCP transport checks. These demonstrate offline matching only.
