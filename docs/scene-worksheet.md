# Rehearse a part without losing the brief

A scene request can mix geometry, timing and things that must be judged
on screen. A safe model can help with one without proving the others.
`game.worksheet` keeps those distinctions against the **unchanged** brief.
Nothing connects to the game, samples it, records it, makes a plan executable,
or clears a blocker. No fixture or brief text appears in the output.

## Identify the separate obligations

With the game closed, ask `help` for `game.worksheet` and give **run** this:

```js
const brief = "Stage three singers in a row with an open aisle; then show their badges are legible";
return await game.worksheet(brief);
```

Look at `clauses`. Its offsets refer to `brief.slice(...span)`. The leads
are the original planner's suggestions, not a workflow; some need live
data. `unassigned` is the part of a clause not covered by any caller-assigned
span. It says nothing about meaning: a missed connector might be harmless, or
an unchecked word like *throughout* might change the entire take.

Mark an exact span for each obligation yourself. Multiple obligations may
overlap. A span cannot cross a clause boundary; if an obligation spans the
whole brief, explicitly keep the relevant text in each clause instead.

```js
const brief = "Stage three singers in a row with an open aisle; then show their badges are legible";
const span = text => [brief.indexOf(text), brief.indexOf(text)+text.length];
const model = {
  origin:[0,0,0], clearanceM:0.25,
  marks:{first:{offset:[-2,0,0]}, middle:{offset:[0,0,0]}, last:{offset:[2,0,0]}},
  keepOut:[{pos:[0,0,0],radiusM:0.65}]
};
return await game.worksheet(brief,{obligations:[
  {id:"layout",span:span("Stage three singers in a row"),
   check:{method:"blocking.fit",args:[model,{shifts:[[0,0,0],[0,2,0]]}]}},
  {id:"aisle",span:span("open aisle")},
  {id:"badges",span:span("show their badges are legible")}
]});
```

The test considers two supplied positions and finds one that fits the
circle model. The real aisle and badge readability are still open, as is
the real cast layout. Remove the second shift and the layout check will
report `outside-model`. Add it back and only that reading changes.
Ask `game.plan` with the original brief for the full blockers. Switching
to the solver's method name alone loses important creative requirements.

## What the worksheet can check

Each check is opt-in. The worksheet never calls a method selected by the
brief, a recipe, a live result handle or a callback.

| `check.method` | `check.args` | What `within-model` does **not** establish |
|---|---|---|
| `blocking.plan` | `[spec]` | That anyone has been placed, or that a route is walkable. |
| `blocking.fit` | `[spec,{shifts,turnsDeg?}]` | That you sampled all usable positions or that a found shift is safe. |
| `coverage.edit` | `[editInput]` | That actors were visible or that a cut preserved real eyelines. Check `unknownClearance` and inspect actual shots. |
| `capture.matchTones` | `[reference,candidates,tolerances]` | That the reports are authentic, align to the same subjects, or match colour or legibility. |

The full contracts are in [blocking](blocking.md), [coverage](coverage.md)
and [tone matching](tone-match.md). Args are bounded plain JSON data;
omit properties that would be undefined. Omit `args` to create a
`needs-inputs` row. Omit `check` for a `manual` row. The displayed
counts describe only the supplied model. `invalid-inputs`, `unavailable`,
`inconclusive` and `outside-model` are never upgraded to observations
of the game. Use the existing tool directly to inspect a detailed miss.

Return the worksheet alone. The hash identifies the exact original
JavaScript string, including whitespace; it neither authenticates the
brief nor protects its confidentiality. A draft `planState` is not
readiness or permission. Every obligation remains open even if the
model checks fit. Keep the actual evidence, phase and cleanup with the
operator; [handoff](handoff.md) and [recovery](recovery.md) cover the
separate post-take workflow.

Portable check: `node --test tools/tests/worksheet.test.mjs` uses invented
layouts, camera guesses and incomplete tone fixtures through unit tests
and real stdio on an absent pipe. No game or visual validation.
