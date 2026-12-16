# Survey Atlas: keep context across saved world surveys

`world.survey` gives one shortlist of loaded entities, and `world.changes` compares two endpoints. Survey Atlas indexes several original public survey reports so a fresh agent can distinguish a **reported position**, a **later sample that did not list it**, an **unsampled area**, and an **identity it shouldn't reuse**. It can suggest where to take the next read-only survey. It never calls the game.

## Index and ask what the saved pages support

Pass 1–12 original `auteur.survey/1` pages in strictly increasing receipt order. They must report one known session, build and runtime (`simulator` or `game`). Stripped row lists, ambiguous order, and contradictory list/count bookkeeping are refused. Saved page metadata is caller-supplied even if the runtime field says `game`; the atlas cannot authenticate acquisition or establish current Story Mode readiness. Equal normalized pages are flagged, not declared to be either forged or independent.

```js
const atlas = surveyAtlas.build(savedSurveys);

const locations = [
  {id: "door", pos: [20, 10, 3], kinds: ["ped", "object"]},
  {id: "upperWalkway", pos: [20, 10, 12], kinds: ["object"]}
];
const scope = surveyAtlas.area(atlas, locations, {ttlMs: 3000});
const objects = surveyAtlas.find(atlas, {
  near: [20, 10, 3],
  radiusM: 12,
  kind: "object",
  owner: "auteur",
  includeHistorical: true
});
const next = surveyAtlas.plan(atlas, {
  points: locations,
  centers: [
    {id: "door", pos: [20, 10, 3]},
    {id: "upper", pos: [20, 10, 11]},
  ],
  radius: 5,
  maxSurveys: 2
});
return {scope: scope.counts, objects: objects.rows, proposed: next.suggested};
```

All three operations require the original atlas for this script. `asOfMs` defaults to the last saved receipt time, **not the current clock**. To age old observations, explicitly pass a reference time at or after the last page. `ttlMs` defaults to 3000 and can be set within 1–300000. These bounds are age relative to stored pages, not an attestation of live freshness.

## Scope, identity and follow-up are different things

- **Scope:** per point and kind, the tool checks the latest applicable nominal XYZ center/radius. A floor below or a type the survey didn't query is not automatically covered. “Reported complete” means the supplied flags, received/shown counts and listed positions agree for that **loaded** scope. It does not mean the world region is empty or clear. Engine limits, capped lists, unavailable sources or a position beyond the applied radius are partial. A newer partial sample takes precedence over an older stronger one. Old scope is aged; no matching footprint is not sampled.
- **Identity:** the latest reported row can be keyed by the same handle, ledger ID, kind and known model across distinct normalized pages. Duplicates don't promote a single sighting. Same handle/model alone is unlinked; changed model, kind or ledger ID, or one ledger ID across different handles, is ambiguous. By default `find` withholds ambiguous rows, aged positions, and positions in scope of a later page that did not list them. Opt into historical/ambiguous rows to diagnose; the report does not call those objects removed, alive, unchanged, seated, still visible, or safe to move. A visible handle always needs a fresh identity and pose inspection before a live action.
- **Follow-up:** `plan` greedily chooses only from the supplied candidate centers, with an explicit page limit and budget (maximum six suggestions). Each uses one kind filter when possible and reports exactly which gaps its nominal footprint addresses. Gaps without a candidate remain explicit. Suggestions are compatible `world.survey` arguments, not a path, visibility guarantee or authorization to mutate anything. Taking a suggested read does not guarantee that its loaded scope is complete.

`absenceProven:false`, `liveConfirmed:null` and `executed:false` always remain independent from report completeness. Run `node --test tools/tests/survey-atlas.test.mjs tools/tests/world-survey.test.mjs` to check geometry/counts, ID changes, explicit age, duplicates, and both actual module-shaped synthetic pages and the disconnected public MCP workflow.
