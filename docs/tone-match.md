# Match the tones of alternate takes

Does a second view keep the midtones, shadow detail and bright-area share of
an approved view? A similar median alone could hide a washed-out frame.
`capture.matchTones` compares the **summaries** already returned by
`capture.observe`. It doesn't open pictures, move the camera or contact the game.

## Compare saved observations

In **run**, let `reference`, `wide` and `close` be complete observation reports,
not individual frames. They can come from different scripts. Keep the original
images alongside each report. Choose tolerances before comparing:

```js
const result = capture.matchTones(reference, [wide, close], {
  p05: 6, median: 10, span: 15, nearWhitePct: 1.5
});
return result;
```

- `p05`, `median`, `p95` and `span` (p95 minus p05) use 1–255 whole 8-bit
  luma steps on the **encoded** picture, after any tone mapping.
- `nearBlackPct` and `nearWhitePct` are tolerances in **percentage points**
  (0.01–100, up to two decimals) on the area at or below 8 or at or above 247.
  Going from 2% bright area to 3.5% uses exactly 100% of a 1.5-point allowance.
- Select at least one tolerance. Omitted metrics don't affect the score.
  These numbers aren't nits, stops, proof of clipping or a colour comparison.

Each candidate uses **one frame from the reference burst**. For every possible
reference frame the matcher finds the largest absolute drift divided by its
tolerance, across the entire candidate burst and every selected metric. It uses
the reference frame with the smallest such error. This rejects a take that
matches the shadows of one frame and highlights of another but never both.
To insist on one particular reference, collect it with `frames:1`.

`usedPct` is the worst error as a percentage of its allowance, rounded up.
A value of 120 is 20% over the limit. `worst.median`, for example, identifies
the offending candidate `image`, the target, actual value and signed drift
(candidate minus target). Image numbers are one-based within the original
script. Inspect those pictures. An overbright patch could be a reflection,
a sky-heavy composition, a passing vehicle or a change in exposure.

`pick` is the zero-based candidate index with lowest **unrounded** error within
tolerance; exact ties use input order. Check `pick !== null`: zero is valid.
No choice if every take is outside or if even one comparison is inconclusive.
A partial comparison preserves usable rows. Read `reference.reason` or the
candidate's `reason` and, when present, its zero-based `frame` in that burst.

## Collecting comparable reports

For each view, hold the shot and run this separately in offline Story Mode with
the capture helper. Unlike matching, **collecting** calls the game.

```js
return await capture.observe({
  frames: 3, everyMs: 300, maxWidth: 640, overlay: false,
  region: [0.2, 0.25, 0.8, 0.75]
});
```

Supply one reference and 1–6 candidates. Use the same source and captured
dimensions, measured pixel rectangle (at least 16 pixels) and HDR settings.
Incomplete, flagged, untimed, repeated or inconsistent samples cannot substitute
for missing evidence. A candidate sharing a frame clock with the reference is
inconclusive. Don't splice frames into a report. A compact frame from
[game.lightStudy](scene-looks.md) lacks the full capture metadata.

`source` is always `provided`, even for reports from this script. The matcher
cannot authenticate a saved report, prove views align or tell what occupies
the region. `semanticVerdict` stays null. For an isolated tint change in a
fixed view use `capture.colourChange` instead.

Offline check: `node --test tools/tests/tone-match.test.mjs` uses synthetic
pictures and a separate MCP stdio replay. Neither tests a game or display.
