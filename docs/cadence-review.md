# Review a recovered cut without moving the original addresses

An older editorial note may identify a motion or hold by sample number in a
3:2-delivered movie, not by an index in the recovered native picture. Treat
those clocks as different. **Cadence Review** carries the original delivered
sample ranges through Pulldown Desk, Take Witness and the local native review
archive. It will not snap a bad cut to an adjacent frame or use interpolation.

1. Prepare and independently review the [original Pulldown Desk recipe](pulldown-desk.md).
   Keep the exact original silent source and the expected SHA-256 of its
   resulting `pulldown-proof.json` file. Do not hash an unexplained substitute
   just to meet this check. Each run retained in the cut needs an independent
   RGB-frame witness from the held-out portion, **inside** the retained cut.
2. In an `auteur.cadence-review/1` spec, give a title, revision, original
   inline `pulldown` input, `pulldownProofSha256`, and half-open `from`/`to`
   on the **original delivery sample** clock. The `witness` is the
   Take Witness title, target/limits, fixed controls and ordered windows,
   **without** its `format` or `clip`. Every window's `from`/`to` is also
   on that original clock. It still needs empty bookends, a measured signed
   movement, and before/motion/recovery all inside the requested cut.
3. Give `sound:{file,sha256,firstSample}` for the separately provided
   48 kHz stereo PCM WAV and its declared sample origin. The origin is an
   authored link, not proof of synchronization at capture. Use
   `requireOtio:true` if official Python OpenTimelineIO is mandatory.

The actual source and native clock origins are both zero. Whole held
59.94 input preserves a native boundary only when the old sample address is a
multiple of five (e.g. original `[5,90)` → native `[2,36)`).
For hard-woven 29.97 the ratio is 4:5, so a multiple of five old samples
is also required (e.g. `[5,45)` → native `[4,36)`). Success still requires
that **all** actual decoded fields/repeats owned by each retained native frame
are inside the intended old range; just getting an integer is not proof.
Coverage is checked for the cut and each individual witness window.

Use `help({scope:"supplied",goal:"Use original delivery sample addresses after 3:2 pulldown to make a witnessed native cut"})`
or `cadenceReview.plan(input)` for the clock map before opening any media.

```sh
node tools/export/export-cadence-review.mjs --spec cadence-review.json --out NEW-review
node tools/export/export-cadence-review.mjs --spec cadence-review.json --verify NEW-review
```

The local commands reproduce the exact trusted original recovery receipt and
restored MOV, independently decode every motion-window witness, and reopen
the native media, exact WAV range, and linked OTIO with Review Desk.
`review.tar` is the ordinary native review archive. The other files bind the
Pulldown Desk, Take Witness, and Witnessed Cut receipts to the original sample
ranges and the native/PCM proof, with `cadence-review.json` written last.
`--verify` does not trust a rehashed sidecar, or even an archive from
the same movie with a different cut. Exact receipt/encoded-media equality is
required; if different encoder versions produce different bytes, that is
not the pinned proof. No source or existing output is overwritten.

There is no cleanup, optical focus, creative signoff, game-state or capture
authenticity claim. This is a local, supplied-material workflow. A target
colour appears in separately sampled frames, not necessarily every moment.
