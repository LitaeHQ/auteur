# Brief the next agent on a take

`game.handoff(records, options)` turns **supplied** results from one take into a
small, copyable evidence card. Use it at the end of the [operator loop](operator-loop.md).
It does not call the game, load files, execute a recipe, save a card or send it anywhere.
Copy only the returned JSON, **not** a whole MCP response with pictures or logs.

This example runs with the game closed. The subject moved two metres, then
returned to the start. The next agent should learn **which sample broke the
limit**, not just that the final pose looked right.

```js
const frames = [0,2,0].map((x,i) => ({
  startMs:i*100, endMs:i*100, poses:{lead:{pos:[x,0,0],rotDeg:[0,0,0]}}
}));
const result = continuity.analyse(frames,{
  always:[{role:"lead",metric:"travelM",max:1}]
});
return game.handoff([{method:"continuity.analyse",result}],{source:"fixture"});
```

Look at `records[0].firstProblem`: rule 0, sample 1, travelM 2 versus max 1.
The envelope says `contradicted`, not “the actor definitely moved in game.”
Its data came from provided intervals. Review `gaps` and choose the relevant
readbacks in `next` before another take. Those are suggestions, not a script
or permission to control a session. A clean list of gaps is not a pass.

## Inputs and privacy

Give 1–8 ordered `{method,result}` records. Pass original result objects
before formatting, not promises, the MCP text wrapper, a clipped printout,
an observation page or an entire saved script. For a frozen copy of a record
array, use `game.handoff(observations.read(snapshot))` on the same worker
([snapshot limits](observations.md)). The card works entirely from its inputs.
It does not reopen a previous worker's state.

| Exact method | What travels |
| --- | --- |
| `game.readiness` | Reported phase, source, build, issues count and busy resources. Never a lease. |
| `world.survey`, `world.changes` | Query scope, sample counts, omission and identity warnings. No coordinates or bindings. Not resampled does not mean gone. |
| `continuity.watch`, `continuity.analyse` | Sampling limits, gaps, first problem, first witnessed and missing beats. Witnesses index samples, not video. |
| `capture.observe`, `capture.colourChange` | Region, freshness window, reported frame timings and issues, comparison settings, integer gain and drift counts, return claims, links to observation rows. |
| `coverage.audit` | Camera sample issues, matched/required window counts, and the original index of the first missing beat. Scoped results keep their pass index and count. The report lacks frame hashes; no image-number join is attempted. |
| `blocking.check`, `blocking.take` | On-mark and clearance reports, cleanup uncertainty and whether a token was reported. Include callback evidence as separate records. |
| `intent.expect`, `intent.correct`, `intent.undo` | Check counts, attempts, selected round and undo counts. Up to 64 correction rounds are reviewed for unrecorded edits and rollback problems; more require reviewing the original. Callback names and data stay local. |
| `materials.palette`, `materials.undoPalette` | Binding and control summaries, restoration and pending counts, and whether a temporary swatch was reported. No swatch reference or proof of appearance. |
| `stage.motionTake` | First failed or missing beat, sampled pose errors, scoped timeline stop, starting-pose restoration, removal count and uncertainty. |
| `practical.take` | Off/colour/off timings, gain and return readouts, fixture absence and whether scoped undo was left. Timing stamps do not identify images in other reports. |
| `blocking.walkCheck` | Arrival, dwell or failed sample indices and measured distance, drift/speed, and timing bounds. An observed arrival cannot supply the missing walk provider. |
| `setLayout.plan`, `setLayout.export` | Numerical clearance or support counterexample, estimated bounds and omitted props. A ready export is still just a build specification. |
| `setLayout.check` | Supplied absolute-mark check, independent of timed hold: modeled vs. measured counts, absolute mismatch kind and scalar error when available, observed clearance contradictions and page scope. No coordinates or bindings. |
| `setLayout.rehearse` | Draft prop count and blocked execution. No assembly specification, role names or permission is carried forward. |
| `setLayout.auditTake` | Supplied build/staged identity scope count, phase outcomes and independent post-take anchor state and part counts. Retained or unknown parts keep their zero-based ordinals where the detail is present. No receipts, entity identities or original coordinates. |
| `prefab.build`, `Assembly.delete` | Pass the Assembly or its `.report` for the first; pass the deletion result for the second. Build and removal readbacks stay separate, including part counts and attachment error. |
| `composition.audit` | Whole-lane and overlap outcomes stay separate, with relative timing and observed displacement. Any visual lanes still require separate review. |

A `pass_sampled` row carries `coverage-subset-only` even when every window in
that pass matched. It is not a failed pass or proof of a whole take. Incomplete
passes also carry `coverage-incomplete`. Keep different retakes in separate cards.

Unknown methods are rejected. Missing fields are not invented. The
`auteur.handoff/1` projection uses bounded numbers, fixed labels and optional
Git revision and check times. It excludes free text, media, paths, arbitrary
field names, entity/session identifiers and actual undo tokens. This is
**not** a redactor for unrelated logs. Keep original receipts and recovery
tokens with the operator; resolve uncertain cleanup before trying again.
Even a successful undo report is not linked to an earlier edit by position.

## Hand off a new scope without inheriting the last result

For a transferred set and an actor cue, include the new `setLayout.export`,
the original `blocking.walkCheck` result, and `composition.audit` for the
take. Keep a materialized set separate by also passing
`{method:"prefab.build",result:assembly.report}` after a build.
An overlap's failed travel can coexist with a sampled whole travel lane;
look at `overlapProblem.lane` and `wholeLaneState`. Arrival evidence is an
independent measurement, not task dispatch or proof of gait.

Include the actual `setLayout.check(originalSpec,{bindings,observation})`
result as its own record. A sampled hold can coexist with a 2 m absolute
mark error. A card preserves the overall mismatch and uncertainty counts
even when the first counterexample is on another role page. Its ordinal
is zero-based within the original modeled-role sequence. If that role's
row isn't in the supplied page, the ordinal is null and no measurement is
invented. Clearance here covers only the supplied solids and obstacles.
Neither check confirms placement now, visual success, or cleanup.

For an owned-set rehearsal, also pass `{method:"setLayout.auditTake",result:audit}`
after [auditing the original rehearsal](set-layout.md#rehearse-a-scoped-owned-set-without-running-a-take).
This differs from separate build and deletion receipts: the audit compares
which supplied identities were observed before, during and after one take.
The card records only the resulting counts and whether the anchor, each
retained part, or each unobserved part was accounted for. A missing read is
`unknown`, not absence. Part ordinals exclude the anchor. An unavailable
after packet has no per-part detail. A complete `sampled` result is still
provided evidence; execution remains blocked, and no cleanup authority,
ambient restoration, or present state transfers with it.

Use `stage.motionTake` or `practical.take` after a temporary action. Check
`cleanup` separately from the result's readout. A stopped timeline does not
imply baseline restoration; a measured lamp does not imply removal. Keep
any scoped retry token in the original operator's session, never in the card.
Role and part ordinals are local to the supplied report, not transferable
bindings. The card does not try to authenticate matching build, delete,
camera or actor identities between reports.

## Match pixels without shipping pictures

With original [capture reports](directing.md) and a measurement already in hand:

```js
return game.handoff([
  {method:"capture.observe",result:before},
  {method:"capture.observe",result:after},
  {method:"capture.observe",result:restored},
  {method:"capture.colourChange",result:comparison}
]);
```

`observationRows` uses zero-based card indices. For the example expect
`[0,1,2]`. Each reference needs an earlier, complete helper report ending
with the same attachment number, clock and SHA-256. A duplicated tuple,
nonfinal still or suspect timing leaves a null link. The digest is compared
locally, not exported. A link means matching supplied metadata only; even a
perfect match does not authenticate a picture, align clocks across sessions
or prove a shared subject. Never combine different scripts to fill a gap.

## Optional provenance

- `source`: caller label `game`, `simulator`, `fixture` or `provided` (default).
  `revision`: caller's 7–40 hex Git revision for the take. Neither is verified.
- `verification`: optionally pass a parsed format-2 report from
  [tools/check/verify](testing.md). The card counts checks by exact `invoked`
  method and runtime, including failures and latest timestamps. It ignores
  success-only `entries`, method mentions, paths, notes and check names.
  An invoked method may not have caused a failure or even been asserted.
  Missing rows mean no matching evidence **in this input**. The report
  does not bind tests to the declared revision. Select at most 1,024 checks.
- Return the card alone. If pretty JSON exceeds 12,000 characters, narrow
  the input rather than losing part of the evidence. Keep linked observations
  and comparisons together. Normal MCP number rounding still applies.

`currentState`, `cleanupConfirmed` and `semanticVerdict` are always null.
Recheck identities and permissions, measure new effects and inspect fresh
footage yourself. Run `node --test tools/tests/handoff.test.mjs` to exercise
the projection and the real offline MCP entry point.
