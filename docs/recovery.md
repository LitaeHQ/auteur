# Recover after a take

`game.plan` helps **before** the take. `intent.correct` can run your own guarded
fixes. Use `recovery.assess` **after** observing the results: it recommends one
next check, even when instruments disagree. Neither recovery call runs a check,
edits the scene, executes a callback or invokes undo.

## Ask the same question twice

Paste this into MCP **run**. The first take missed a beat. The next one reached
the distance but violated the upper bound. Changing the goal to accept it would
hide the regression.

```js
const performance = x => continuity.analyse([0,x].map((n,i) => ({
  startMs:100*i, endMs:100*i, poses:{lead:{pos:[n,0,0],rotDeg:[0,0,0]}}
})), {
  always:[{role:'lead',metric:'travelM',max:4}],
  sequence:[{role:'lead',metric:'travelM',min:2}]
});
const first = recovery.assess({cross:{use:'continuity.analyse',report:performance(1)}});
const second = recovery.verify(first,{reports:{cross:performance(6)}});
const third = recovery.verify(second,{reports:{cross:performance(3)}});
return [first,second,third];
```

The decisions are `retry`, `retry`, `retain`. The distances are supplied
data, not evidence from a running game. Use real reports for a real review.
Each result describes **only** the declared tests, never how the scene looked.

- **check**: evidence missing or incomplete. Obtain better measurements before
  changing anything. **retry**: counterexample or unwitnessed beat. Inspect
  the failure and reassess a bounded alternative; don't blindly replay a write.
  `next` highlights one priority. A check or retry consumes one of the 0–3
  follow-ups (default 2) when passed to `verify`.
- **revert**: a protected value drifted, a previously passing test is now
  contradicted, or the budget ran out with a failure. Only proposed with an
  exact open, nonempty intent journal and watched baselines. **stop** if no
  such journal is available, cleanup is uncertain or the question changed.
- **retain**: the supplied tests held. Still review the actual footage and
  finish cleanup. Neither `retain` nor `stop` is a ticket for further retries.

Pass the **original** check, retry or revert once within this **run**. JSON
copies don't carry the private criteria. For a check or retry return new raw
reports under **all** the same names, and all watched values in `readings`.
Omitted items lose their pass. Inspect `lost` and `gained` separately. Don't
pool a passing pose from one take with a passing image from another.

## What counts?

Supply 1–8 named `{use,report}` stages. Use plain data, not entities or promises.
Names (also for watches) are unique, 1–32 letters/digits/underscores/hyphens
starting with a letter. Limit inputs to 30,000 values, depth 20 and 500,000
string characters. Use the original uncut report where possible.

- `continuity.analyse`: a sampled counterexample survives even a gap.
  `not_observed` means an ordered beat lacked a witness, not that it never
  happened. Gaps and ambiguous timing are inconclusive.
- `blocking.check`: measured errors or clearance conflicts are different
  from unreadable roles. `blocking.take` also needs `callback` set to the
  method name whose report the callback **directly** returned (any other
  method here). A completed wrapper cannot rescue a failed callback. Absent
  or uncertain cleanup stops the loop. If the callback result contains a
  JavaScript Error, recovery treats the result as unreadable. It does not expose
  the exception or reuse the callback's measurements. Reconcile any uncertain
  cleanup before another edit, or assess a fresh take independently if teardown
  was reported clean. Never infer ownership from a tag.
- `sightlines.compare`: a sampled candidate for review, not rendered visibility.
  Supplied boxes alone or unstable bounds are inconclusive.
- `capture.observe`: reported fresh helper frames, not a visual verdict. A
  repeated successful observation must advance the final capture clock.
- `capture.colourChange`: isolated gain in measured regions. Drift in the
  control or a reported restoration failure stops the loop. A two-frame
  gain alone doesn't check recovery.

A contradiction takes precedence over missing data, then a witnessed sample
set with no matching beat. Inspect the individual stages even when the next
step is to resolve missing evidence first. Every report is `source:"supplied"`;
`reportedSource` is only what a stage said. Rechecks compare available criteria
(e.g. motion rules, subject handles, capture settings). Reports don't encode
every argument, identity or timestamp. Independently confirm the same subjects,
thresholds, current session, fresh observations and authority to act.

## Confirm the observable effects of undo

Offline example with local variables. The requested value changed but so did a
protected control. Notice that the **caller**, not recovery, performs undo.

```js
let level = 1, control = 'original';
const journal = intent.journal('offline comparison');
journal.add('levels', () => { level = 1; control = 'original'; });
level = 2; control = 'unexpected';
const rows = [0,2].map((n,i) => ({startMs:100*i,endMs:100*i,
  poses:{lead:{pos:[n,0,0],rotDeg:[0,0,0]}}}));
const report = continuity.analyse(rows,{sequence:[{role:'lead',metric:'travelM',min:2}]});
const p = recovery.assess({move:{use:'continuity.analyse',report}},{
  watch:{level:{before:1,now:level,target:2,tol:0.01},control:{before:'original',now:control}},
  journal:{token:journal.token,changes:journal.entries()}
});
if (p.decision !== 'revert') return p;
const undo = await intent.undo(journal.token);
return recovery.verify(p,{undo,readings:{level,control}});
```

Use up to 12 watches. Omit `target` to protect a control. Compare finite
numbers or 2D/3D vectors within `tol` (absolute or Euclidean, default 0), or
strings and booleans exactly. Use null for an unavailable reading, not a
baseline. Watch all affected values **and** independent controls.

Capture baselines and record restores **before** any edit. For real work,
first confirm no pending writer, unchanged identities and that the exact
journal covers these edits only. Matching the local token and entry names
does not establish coverage. Never use `"all"` or a token guessed from an
envelope. Other undo families need their own verification.

`baseline_matched` requires a closed matching journal, complete reverse replay
receipt and all supplied values back within baseline tolerance. A known mismatch
yields `baseline_missed`; otherwise missing evidence yields `unconfirmed`.
This can't authenticate a supplied reading, prove rollback caused it, inspect
unwatched effects or guarantee callbacks restored what they claimed.

`node --test tools/tests/{recovery,recovery-input}.test.mjs` exercises fixtures,
a disconnected MCP server and the real take workflow with scripted addon I/O.
It doesn't establish live game behavior.
