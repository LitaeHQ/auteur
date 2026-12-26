# Credit Roll Bench: real end titles checked against approved wording

Use Credit Roll Bench to turn an authored two-column roster into an actual fixed-clock end-credit movie. It uses a pinned font to measure and draw the glyphs, checks how long each complete line fits inside the viewing aperture, then decodes the movie and **independently reads each role and name at two different visible frames**. The resulting review timeline has exact native markers for the measured fully visible intervals. Nothing is written to the delivery directory unless the picture and wording checks pass.

This tool does not write or assign credits, recognize performers, certify attribution or readability for every audience, transcribe audio, or infer the desired house style. In particular, approved wording is a supplied separate record, not inferred from the planned rows or proof that someone holds a role.

## Inputs

- Place the credit design JSON, a separately approved wording JSON and the licensed TTF you intend to use in the same local directory tree. Pin the font and approval bytes by SHA-256. The export does not copy the font or the approval document.
- Use one fixed native video rate. Supply a half-open safe rectangle enclosing the intended viewing aperture. Give the two columns independent font sizes, a divider, clear gutter and row pitch. The raster test uses actual shaped glyph ink, not character-count or idealized width. It won't silently shrink or truncate a name to fit a column.
- Pick a positive integer native pixels-per-frame motion, black leader/tail frame counts, and the minimum number of frames during which each entire role/name pair must be inside the aperture. The first scroll frames can naturally clip letters entering the aperture; those are not used as proof. Two separate frames within the measured complete interval are sent to the receiving reader.
- Use stable row IDs and explicit text. This first proof profile uses simple LTR nominally Latin credits, a single TTF, FreeType/RAQM via Pillow, fontTools for glyph presence, and local Tesseract English reading. No font fallback, rewrite or transliteration is permitted. OCR can fail on valid names or an ornate font, so a failed scan is not evidence that the author misspelled a name. Use a stronger raster size or an approved clearer design rather than overriding the letters.

```json
{
  "format":"auteur.credit-roll-bench/1",
  "title":"Night arrival credits",
  "clock":{"rate":"24000/1001"},
  "raster":[640,360],
  "safe":[32,36,608,324],
  "design":{
    "rolePx":25,"namePx":32,"linePx":58,"gutterPx":24,"dividerX":286,
    "speedPx":5,"headBlank":3,"tailBlank":3,"minFullyVisibleFrames":21
  },
  "font":{"file":"fonts/review.ttf","sha256":"<font byte digest>"},
  "approved":{"file":"approved-credits.json","sha256":"<approved wording byte digest>"},
  "rows":[
    {"id":"director","role":"DIRECTOR","name":"ADA WELLS"},
    {"id":"editor","role":"EDITOR","name":"DAN REED"}
  ]
}
```

The separately pinned approval file contains no font or styling request:

```json
{
  "format":"auteur.approved-credit-roster/1",
  "rows":[
    {"id":"director","role":"DIRECTOR","name":"ADA WELLS"},
    {"id":"editor","role":"EDITOR","name":"DAN REED"}
  ]
}
```

```sh
node tools/bench/credit-roll-bench.mjs --spec credits.json --out fresh-credit-review
```

The public MCP `creditRollBench.plan` only checks authoring bounds and the nominal native movie length. It does not open the font/approval, shape text, read frames or promise a pass. The local exporter reads only the pinned approved files inside the manifest directory. It needs Python with Pillow including RAQM and fontTools, FFmpeg/FFprobe, and Tesseract with English trained data. The tests can also reopen the marker timeline with official OpenTimelineIO.

## What you can hand off

- `credit-roll.mov`: fresh opaque lossless native PNG picture only, with no imported audio, voice, masks, compositing layer or metadata. It has the exact authored leader/tail and safe-aperture behavior; every RGB picture was reopened after encoding.
- `credits-review.otio`: a real reference to that same movie, with editable review markers spanning each row's measured complete safe window. It does not cut up or retime the movie. Each marker identifies its two externally read frames.
- `credit-proof.json`: native movie and timeline SHA-256, bounds, exact interpreted role/name from the decoded frames, measured exposure and black unsafe pixels. The two measured readbacks certify this supported profile and wording only, not a human viewer's reading speed or aesthetic judgment.

If a displayed surname doesn't match the approved roster, a real ink extent exceeds its cell, the motion moves a row out of view too soon, or a pinned byte identity differs, the tool refuses the entire handoff (exit 2, no fresh folder). Invalid setup or missing runtime tooling exits 1. Do not copy a draft or someone else's approval into this workflow to turn a rejection into a pass.
