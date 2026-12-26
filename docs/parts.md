# Find a part before building it

`prefab.parts` searches local catalog boxes without spawning, streaming, measuring
or recolouring anything. It works with Story Mode closed. For example, find a
windowed panel about 2 m wide and 1 m high, at most 20 cm thick:

```js
const request = {
  query: "wall", material: "glass", size: [2, null, 1],
  max: [null, 0.2, null], tolerance: 0.1
};
const plan = await prefab.parts(request);
if (!plan.matches.length) return plan;
const pick = plan.matches[0];
return {
  proposed: { ...pick.part, name: "screen", against: "front" },
  expectedM: pick.sizeM, deltaM: pick.deltaM, evidence: pick.evidence,
  alternative: (await prefab.parts({ ...request, exclude: [pick.part.model], limit: 1 })).matches[0]
};
```

Pass `proposed` in the `parts` array of `prefab.build`. Use the selected
rotation directly: the `walls` shortcut adds its own turn. Check the assembly
report, `spatial.box(panel)`, `await panel.materials()` and a picture before
calling it a success. If a candidate won't spawn or looks wrong, exclude its
model instead of repeating the same attempt. Save the **request** and the
**part** separately: a different catalog can change the ranking.

## What counts as a fit

- Coordinates are metres in the parent frame: X right, Y forward, Z up.
  `size` needs at least one target. A null axis does not affect the score.
  Optional `min` and `max` impose hard bounds even on null axes.
- `orient`: `fixed` keeps the original; `upright` (default) also tries 90°
  yaw; `any` tests all six axis orders, including laying the model on its side.
  This predicts box dimensions, not the outward face, pivot or collision.
- One uniform `scale` must satisfy every hard bound. The default range is
  [0.001, 1.99], adjustable up to 20 (2 to 5 are proven in the
  game, 10 and 20 were tried once). Scales are multiples of 0.001 so copying
  the returned JSON back into a script cannot round the scale through a limit.
- `tolerance: 0.1` permits a relative miss of at most 10% **on each target**.
  Each model contributes its best orientation and scale. The smallest worst
  error wins, then nearest placement if applicable, least scaling, exact
  model name, and alphabetical order. `deltaM` is predicted minus target.
  `matched` counts all passing catalog rows; `limit` returns the best 1–12.
- `material: "glass"` requires a reflection slot, not a model name. This is
  a clue, not proof of windows or of a writable shader. `"emissive"` requires
  an emissive texture slot; `"light"` requires an actual light-source marker.
  Unknown values don't qualify. These fields require local asset data.
- The default kind is `"object"`. For a map piece, use e.g.
  `await prefab.parts({ kind: "building", size: [2, null, 1], near: [x,y,z], within: 200 })`.
  Optional `near` searches actual recorded placements, not just one position
  per model. The horizontal radius is 1–1000 whole metres (default 250).
  Supply coordinates, not an entity. Even a close placement does not prove
  the model is loaded. The placement's own map scale is not a prefab scale.
- `state: "unavailable"` flags missing catalog/index evidence, not an empty
  world. `"no-match"` reports counts by first rejection. When possible,
  `closest` shows how far a model obeying all hard bounds missed tolerance;
  it is deliberately not a buildable `.part`. `"estimated"` is never visual
  confirmation. See [data sources](knowledge.md) for catalog coverage.

## Check it

- Offline: `node --test tools/tests/parts.test.mjs`. Synthetic facts, placement
  grid, real MCP help/run via an isolated endpoint, prefab preflight with
  intercepted dispatch, and a seeded comparison against exhaustive scale search.
- Windows with local facts: run `node tools\check\verify.mjs --sim --only prefab_parts:`
  first, then `node tools\check\verify.mjs --only prefab_parts:` in Story Mode.
  The read-only check requests a catalog prop at native dimensions, scale
  [1,1] and tolerance 0, then excludes its model and requires that it not
  return. Record build, model, dimensions, scale, errorPct, excluded count
  and request count. Expect zero error and zero requests by the planner.
- Optional read-only live cross-check: for an already present, identified
  glass panel, compare the selected model's `originalM` (not `sizeM`) against
  `(await spatial.box(panel)).size`. Report per-axis differences, the catalog
  glass marker and `(await panel.materials()).shaders.map(s => s.role)`.
  Report a missing panel as untested. Do not infer visible glass from either
  readback. The offline checks do not establish live placement or appearance.
