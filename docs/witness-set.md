# Choose evidence that distinguishes the intended performance

A scene can look different because the intended actor moved, a
different actor moved, or the camera moved instead. Checking one
number repeatedly may not tell those stories apart. `witnessSet.plan`
chooses a small set of checks **before** the take by comparing the
predictions of the intended result and named alternatives. It is
not the [request budget estimator](observation-budget.md), a runtime
scheduler, or an approval to collect evidence.

```js
const p=witnessSet.plan({
  durationMs:2300,wanted:"carry",rivals:["frozen","wrong"],familyLosses:1,budget:8,
  probes:[
    {id:"pose",family:"geometry",window:[750,1050],cost:3,kind:"number",error:.05,
     predicts:{carry:[.9,1.1],frozen:[0,.12],wrong:[0,.16]}},
    {id:"frame",family:"picture",window:[800,1150],cost:4,kind:"label",
     predicts:{carry:["correct-handoff"],frozen:["still"],wrong:["other-actor"]}},
    {id:"extra",family:"geometry",window:[1500,1650],cost:2,kind:"number",error:.05,
     predicts:{carry:[.7,.9],frozen:[0,.12],wrong:[.7,.9]}}
  ]
});
if(p.state!=="planned")return p;
// Invented data to demonstrate the audit. It is not a recorded cue.
const a=witnessSet.audit(p,[{id:"pose",startMs:820,endMs:860,value:1}]);
return {planned:p.picked,audit:a};
```

The first two probes cost seven units and can still separate both
named rivals after losing either read family. The extra geometry
probe doesn't buy a separate family, and never distinguished the
wrong actor anyway. The example audit reports the unseen picture
as **missing** even though the supplied geometry alone eliminates
both modeled rivals.

## Describe the checks you can actually collect

- Name the `wanted` model and 1–8 distinct `rivals`. Names
  start with a letter, have up to 24 letters, numbers,
  underscores or dashes, and must differ ignoring case. These
  are explicit hypotheses, not discoveries. The result says nothing
  about alternatives you didn't name.
- Use 1–20 unique probes for one `durationMs` of 50–60000
  integer milliseconds. Each probe declares its `family`,
  inclusive `window:[lo,hi]` within the take, integer
  `cost` (1–100 in units you choose), metric `kind`,
  and `predicts`. `maxReadMs` limits the actual read bracket
  width (default 500 ms or the horizon if shorter, upper bound
  5000 ms or the horizon). This is separate from the window size.
- Numeric predictions are inclusive `[lo,hi]` on a consistent
  scale for that one probe. An authored absolute `error` (default
  zero, bounded 0–10,000) expands **both** hypotheses before
  comparison. Expanded intervals touching within numerical
  tolerance don't distinguish. Label predictions are 1–8 permitted
  exact symbolic strings, without a numeric error option.
  Supply labels manually or through a separate verified process;
  they don't turn this into a classifier. Missing rival predictions
  (omitted or null) never distinguish. The wanted prediction is required.
- At most twelve evidence families. With `familyLosses:0`
  (default), each rival needs at least one distinguishing family.
  With 1 or 2, each needs two or three distinct families respectively.
  Several probes through the same family still count as one.
  This models whole-family loss **by your declaration**, not
  measured independence. If a reader can't take two observations
  at once, use the same `exclusive` resource label on its probes;
  overlapping windows (including a shared endpoint) cannot both
  be selected. Different labels are not runtime locks.
- Search minimizes summed cost within `budget` (1–500,
  default 500), then probe count, then input order. If even the
  full candidate set lacks the required family separation,
  `blocked` reports which rivals are short. If sufficient
  families exist but budget or exclusive windows prevent a joint
  set, that is a different block. `maxNodes` limits the search.
  If optimality is unresolved, `inconclusive` returns **no**
  chosen schedule.

## Audit actual supplied reads without treating a prediction as evidence

Use the original successful result in the same **run**. Later
readings must have one chosen `id`, a same-take `startMs,endMs`
bracket and a numeric or label `value` of the planned kind. Use
null for unread. Omit a missing read. Keep read identities and
the observed clock origin separately. A bracket partly outside
its window or wider than the planned maximum is not used.

A valid read consistent with the wanted prediction eliminates a
rival only if that value falls outside the rival's known prediction.
That can be more informative than the preflight guarantee, but never
resolves an unknown prediction. A valid read outside wanted is
`contradicted` even if other reads agree. Inspect any compatible
rivals; none means the supplied value may be outside all models,
not that the tool found another explanation.

`compatible` means the accepted supplied reads support the modeled
wanted result over **every named rival**. Otherwise insufficient
coverage is `inconclusive`. The auditor never fills a window with
an imagined reading, verifies a clock, authenticates sources,
launches tests, looks at pictures or confirms a live result.
