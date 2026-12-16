# How much evidence fits?

Use **help** for `observations.budget` before collecting, and
`observations.preview` before returning a large result. Both work offline.
They measure different costs: requests to the addon and space in **run**'s
displayed return value. Neither proves coverage or makes a live observation.

## Keep the marks, vary the spacing

Suppose the shot crosses opposite corners of a six-metre square. Allow 120
addon requests for one survey, a floor and path scan, and a short take:

```js
return observations.budget({
  surveys:1, scout:{side:7, from:[0,0], to:[6,6]},
  watch:{samples:12, everyMs:50}, maxRequests:120
});
```

The requested plan is **blocked**: 49 floor columns plus at least 12 edges
of nine rays each, plus 13 other reads. Even with no obstacles it needs 170.
The alternatives preserve the XY footprint and both marks at the same centre:

| side | stepM | from → to | minimum rayBudget | total at minimum |
| --- | --- | --- | --- | --- |
| 5 | 1.5 | [0,0] → [4,4] | 72 | 110 |
| 3 | 3 | [0,0] → [2,2] | 36 | 58 |

These are different samples. The coarser one can miss a hole. Neither
minimum leaves rays for detours. If a 5×5 grid is sufficiently dense, use
`rayBudget:82` to spend the remaining ten on possible retries and recheck
the budget. Otherwise split the work, defer a separate take or raise the cap.
Apply the chosen grid to [scout.scan](scout.md) yourself, keeping any other
options (height, radius, step tolerance, ignore). Inspect coverage and
`route.state`; never follow an incomplete route.

- **Model:** up to 12 [surveys](world-survey.md), one optional scan (3, 5
  or 7 wide, 0.25–3 m in whole millimetres) and one optional
  [watch](continuity.md). Only pass the cost-related keys shown in help.
  A survey is one discovery even at limit 12. A watch is one batch per
  sample even at six roles. Fewer subjects mean fewer native calls and
  smaller results, not fewer batches. Planned sleeps alone take
  `(samples-1)*everyMs`; add latency when setting `timeout_s`.
- **Scope:** `fits` checks request count only. Default `maxRequests` is 325,
  the sum of supported maxima. Sequential collection, fixed handles and a
  known centre; reserve extra for setup, player refresh, lookups, retries
  and follow-up checks. A surface read can do many probes internally.
  A refused or incomplete read can cost less than the minimum for a full
  sample. No runtime enforcement or promise of a path.
- **No silent changes:** the requested grid stays visible even if blocked.
  Alternatives use minimum route rays, never move marks to the nearest
  cell, and never cut the take short. No exact fit means no suggestion.

## Keep uncertainty visible

Freeze the unformatted data **inside** the collecting run. Return the preview
alone. In this example `survey`, `site` and `take` are earlier results of
`world.survey`, `scout.scan` with endpoints and `continuity.watch`:

```js
const frames = continuity.frames(take,{limit:120});
const p = await observations.open({survey,site,take,frames});
return await observations.preview(p.snapshot,{
  maxChars:2400,
  keep:[["survey","coverage"],["site","coverage"],["site","route","state"],
        ["take"],["survey","source"],["site","limits"]],
  prefer:[["site","columns"],["frames",0],["survey","nearby"]]
});
```

Select 1–24 paths in total. Numbers index arrays, strings name own fields,
`[]` selects the entire input. Missing is distinct from null. Any missing or
oversized **keep** field blocks all details. Check `blockedBy` for the first
problem. **prefer** fields are attempted
in order, skipping those that don't fit. `missing` and `omitted` are indexes
into `[...keep,...prefer]` starting at zero. A projection only describes selected
paths; choose relevant guards explicitly. Keep source, failures and gaps,
not just a positive measurement. Read `value` or parse `json` for exact
values where normal display would round or truncate.

`maxChars` (768–13000) caps only the displayed return value in UTF-16 units,
not logs, transport bytes, tokens or elapsed time. The same [snapshot](observations.md)
supports another preview, local filtering with `observations.read`, or full
pages starting at `observations.page(snapshot)`. None resamples the game.
A saved take is not a same-script watch token.

Run `node --test tools/tests/observation-budget.test.mjs` to compare synthetic
addon counts and actual offline stdio result sizes. In the 7×7 fixture the
170-request result cuts when returned directly. The preview fits in 2400
characters, retains the incomplete survey warning, and leaves all rows on
the worker. No live timing, visual result or Windows validation is implied.
