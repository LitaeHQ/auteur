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

## Keep evidence for one role and moment separate

A driver task starting, a sampled move and a person seeing the subject
in a clip answer different questions. Give an obligation a **witness**
to state what it needs. It still stays open; a witness is a label for
evidence you evaluate elsewhere.

```js
const brief = "Film the baggage tram rolling past while keeping the clock face visible";
const start = brief.indexOf("tram rolling");
const obligations = [{
  id:"departure", span:[start,start+"tram rolling".length],
  witness:{role:"tram",spanMs:[500,1500],channel:"travel"}
}];
const w = await game.worksheet(brief,{obligations});
return w.obligations[0].witness;
```

Ask `game.contracts` about **only** the relevant `consult` names (1–8 per
request). Travel could use a [journey watch](journey.md) for a vehicle, or
[continuity](continuity.md) for a tracked prop. A route plan, a successful
task dispatch and a continuity report aren't interchangeable. A
[composition audit](composition.md) checks sampled timing and framing
but can't see the scene. The supplied interval is the scope you intend
to review, not certification that a sample covered it.

After judging an independent result, copy the exact `ref`, `role`,
`spanMs` and `channel` from the row. For example, an invented fixture
contradiction would be:

```js
const w = await game.worksheet(brief,{obligations});
const {ref,role,spanMs,channel} = w.obligations[0].witness;
return await game.worksheet(brief,{obligations,receipts:[{
  ref,role,spanMs,channel,source:"fixture",take:"rehearsal-a",
  kind:"measurement",verdict:"contradicts"
}]});
```

- **Witness:** a short role label, one half-open relative millisecond
  interval within `0..60000`, and one channel: `travel`, `hold`,
  `mark`, `framing`, `appearance` or `cleanup`. Numeric indices here are
  **time**; the obligation's separately supplied `span` is brief text.
- **Receipt:** 0–16 total; use short local pseudonyms for `take`. Label
  provenance `provided`, `fixture`, `simulator`, or `game` and report
  `supports`, `contradicts`, or `unknown`. Every label is unverified.
  Keep original files and result objects with your operator.
- **Comparison:** only `kind:"measurement"` qualifies for a mechanical
  witness. Appearance needs `kind:"manual"`, an independent review of
  the original media, not image metadata or inferred visibility.
  `kind:"dispatch"` never qualifies. Incorrect scopes and references
  are counted in `unlinked`; earlier references from a changed brief or
  policy are not silently copied. Reports from different sources or
  takes remain separate. Opposing labels for one take both appear.
- **No upgrade:** matching references do not check the actual report,
  timing, provenance, coverage, independence, authorization, subject or
  restoration. `runtimeTrusted` is false and every obligation stays
  open. At most 13,000 printed characters; narrow the question rather
  than losing unresolved obligations to output truncation.

`node --test tools/tests/worksheet-evolution.test.mjs` uses twelve
separate disconnected MCP requests for one invented brief across
discovery, typed lookups, disagreement and a late revision. It is a
transport/workflow regression, not live verification or an agent benchmark.
