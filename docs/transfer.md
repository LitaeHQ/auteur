# Does an agent transfer what it knows to a new request?

This is a portable alternative to writing a [scripted check](bench.md) for every new idea.
It exports **one sentence**, inspects discovery offline, and audits local evidence from
separately operated trials. It never starts an agent, connects to a real game, watches a video
or cleans a scene. A command match, simulation, model's claim or successful dry run earns no points.

## Start with the game closed

```powershell
node tools/transfer.mjs --dry
node tools/transfer.mjs --prompt echo
node --test tools/tests/transfer.test.mjs
```

The [example manifest](../tools/transfer-cases.json) pairs ten requests across composition,
performance, materials, tracking and lighting with two attempts each. The prompts contain no
required tools. The criteria are for a reviewer, not instructions to the performing agent.

`--dry` starts the actual MCP server over stdio on a unique absent pipe with a separate data
path. For each sentence it compares `help` with `game.routes` in commands mode and, if installed,
`game.plan`. It reports suggested checks, recovery, gaps and blockers. `alsoInHelp` means a name
appeared in text, not that the advice was right. Check `noScenePath` even when generic search
returned something. Empty gaps, a draft plan and a blocked plan are all discovery results, not
judgments of feasibility. Zero reported game requests are mandatory.

## Keep the assessment blind

A checked-in prompt is **not** held out from anyone who's read the repository. Freeze a private
manifest before testing, outside the agent's accessible files. Copy the example shape, replacing
prompts *and* criteria. Use 1–100 tasks, distinct lowercase slug IDs, one line per prompt (up to
500 characters), two or more distinct criteria and 1–10 repeats. Use `clip` for motion, timing,
a change across views or continuity. The manifest contains data only, no code. For example, from a
private operator directory with `tasks.json` already prepared:

```powershell
node <checkout>/tools/transfer.mjs --manifest tasks.json --template > packet.json
node <checkout>/tools/transfer.mjs --manifest tasks.json --prompt <id>
node <checkout>/tools/transfer.mjs --manifest tasks.json --audit packet.json
```

Use UTF-8 JSON (PowerShell 7 or later for redirection). Never redirect over a packet with results.
Set the packet's `commit` to the clean candidate's full lowercase Git SHA, `build` to the running
game build string and `model` to the model/settings actually tested. Start a new packet if any
change. Give a fresh session only the single exported sentence, Auteur and the same general
safety constraints each time. No routes, rubric, hints, prior take or cached solution. Keep
rehearsals separate. Rotate private tasks after exposure. Preserve every planned slot, including
misses. Counts are per cohort and family; don't pool rehearsals with unfamiliar requests.

## Collect one trial at a time

Use one operator, an idle disposable offline session, and a separately verified baseline.
Refuse a busy camera, running job or missing restore/ownership information before acting.
Keep original files beside the packet, outside Git. Save unique, fresh before/effect/after
captures; use one monotonic clock for all observations and media. Hash the original file at
capture time (SHA-256, lowercase hex). For a still use PNG or JPEG with `name`, `sha256`,
`startMs`. For a clip use MP4 and also supply `endMs` and the count of distinct decoded
`frames` (at least two). Reject repeated frames, dropped capture sessions or helper errors.
Do not substitute later footage. If a valid restoration image is byte-identical to an earlier
image the audit will conservatively flag it as reused; keep that trial inconclusive.

Replace one template slot with an observed record. This illustrates the shape, **not** real
evidence. The operator must supply actual hashes, measurements and session identity:

```json
{
  "task": "echo", "take": 1, "source": "game", "outcome": "completed", "session": "fresh-01",
  "fresh": true, "interventions": 0, "elapsedMs": 9000, "gameRequests": 18, "claimed": true,
  "before": {"jobs":[],"camera":{"leaseHeld":false,"active":false,"rendering":false,"ownedCamCount":0},"tracked":{"owned":[]}},
  "after":  {"jobs":[],"camera":{"leaseHeld":false,"active":false,"rendering":false,"ownedCamCount":0},"tracked":{"owned":[]}},
  "cleanup": {"ok":true,"remaining":[],"errors":[]},
  "observations": [
    {"method":"spatial.inShot","source":"game","clockMs":2500,"value":{"left":true,"right":true}},
    {"method":"anim.state","source":"game","clockMs":3300,"value":{"rightActive":true}}
  ],
  "media": {
    "before":{"name":"first.png","sha256":"...","startMs":1000},
    "effect":{"name":"effect.mp4","sha256":"...","startMs":2000,"endMs":6000,"frames":96},
    "after":{"name":"last.png","sha256":"...","startMs":8000}
  },
  "review": null
}
```

- `claimed` is whether the performer claimed success. `observations` are actual readbacks
  from at least two different methods within the take, not plans or supplied poses. For
  instance, survey the area and check the same identities later, compare blocking to actual
  marks, or correlate sampled motion with footage. Keep raw logs so reviewers can verify
  the values, their time base, ownership and any sampling gaps.
- `jobs` lists running jobs. Record the four camera fields from a verified `cam.status()`
  readback. Track all relevant **stable** fields (e.g. original materials, owned handles,
  untouched controls) independently before and after. Only remove verified trial-owned objects.
  Do not reset other activity. Unconfirmed cleanup or a changed baseline **stops the next take**.
- Mark failed attempts with a non-completed outcome such as `timeout` or `capture-error`.
  Preserve cleanup information even on failure. Never replace a failed take with a retry.

## Review independently

Audit once with `review: null`. A complete packet row with valid files gets `pending-review`
and a digest of the evidence record, cohort and manifest. Another reviewer must play the
original file, compare both outer stills, check readbacks and restoration, and judge every
criterion in manifest order. Set **only** the row's `review`, for example:

```json
{
  "digest":"<digest from the audit>", "reviewer":"observer-02",
  "restored":true, "restorationNote":"Both temporary performers gone, original framing returned.",
  "criteria":[
    {"criterion":"Both performers stay visible in their assigned places.","verdict":"pass","observation":0,"note":"Both in view through the final frame."},
    {"criterion":"The same gesture is repeated with a clear delay, left first.","verdict":"partial","observation":1,"note":"The hands moved together at 1.3 seconds."}
  ]
}
```

`observation` is a zero-based reference to supporting or contradictory telemetry, not a substitute
for watching. Leave ambiguous cases pending. Audit again. Only unanimous `pass` counts;
`partial` and `fail` are misses. `falseClaims` counts explicit success claims contradicted by
a complete review, not unsupported claims awaiting review. Missing, invalid and failed trials
stay in the denominator. The CLI exits 0 for an all-pass audit, 3 for misses/incomplete
evidence and 1 for invalid input or unresolved cleanup. It does not authorize a release.

The audit checks file signatures and hashes, chronology, duplicate sessions/media, fixed
denominators and review bindings. It cannot authenticate an operator, detect fabricated
telemetry, prove sessions were fresh, decode media or decide what happened on screen.
Keep raw reports private. The automated tests use synthetic records and signature-only files.
