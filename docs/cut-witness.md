# Check both sides of a planned cut

A beat can have the correct camera in one image and still enter that view
too late. [Coverage's ordinary audit](coverage.md#compare-supplied-takes-to-that-same-edit)
checks its beat and cue samples. Use `coverage.cutWindows` to plan a closer
look around a cut, and `coverage.auditCuts` to check the two witnesses.

## Plan before collecting

Pass the original `coverage.edit` result in the same **run** script. For
example, after making an edit with a cut entering beat 1:

```js
const schedule = coverage.cutWindows(edit, {beat:1, windowMs:200});
return schedule.cuts;
```

Omit `beat` to get all planned cuts. Window fields `fromMs` and `beforeMs`
are relative to `playingMs`. Start the request on or after `fromMs` and
obtain a fresh image strictly before `beforeMs`. Each side is clipped to
its own beat; the cap is 250 ms by default (20–2000 ms). A wide requested
window won't make a short beat longer. `distinguishable:false` means the
planned camera poses and lenses are already within matching tolerances.
Choose more distinct views before treating that boundary as testable.

## Check the metadata without opening the game

Use fresh [capture observations](directing.md) and their matching
`{playingMs,endedMs}` from **one** uninterrupted normal-speed take.
Use the same window and optional beat you planned. For a dense edit,
select one beat in a fresh take and keep separate results.

```js
return coverage.auditCuts(edit, {
  clock: final.clock, observation: [oldView, newView], beat:1, windowMs:200
});
```

The audit needs a completed clock envelope, complete observation reports
and at most 12 ordered pictures from the same process, window and aspect.
Both pictures must have trustworthy freshness metadata and camera reports.
A request that spans the boundary cannot stand in for the new view. A
sample within tolerance of **both** views is not a discriminating witness.
Also, two different attachment numbers with the same encoded-image digest
do not demonstrate different pictures. The audit never prints digests.

`sampled` means each requested boundary had matching supplied metadata on
both sides. `scope:"whole"` means all planned cuts, **not** a whole-take
camera pass. `scope:"beat"` means only the cut entering that beat.
`frameGapMs` is the difference between the two image timestamps, not the
duration or timing error of the actual cut. For a partial result, inspect
`cuts` and `frames` for missing, ambiguous, stale or reused witnesses.
With no planned cut, the state is `no_cuts`, not a pass.

The camera report precedes the attached image. Even this stricter audit
does not measure exact cut timing, show what happened in the gap, attest
the supplied metadata or confirm anyone appeared on screen. Check cues,
unsampled motion and the footage separately. No commands or captures are
issued by either method.

Run `node --test tools/tests/cut-witness.test.mjs` to exercise supplied
reports and the disconnected MCP entry point. No simulator or game run is
implied.
