# Give authored footsteps surface-specific sound

`footFoley.plan` translates an original successful
[`gait.plan`](gait-design.md) into a score of **supplied** footstep
recordings. A left step landing on a wood mark can use the left wood
recording, then a later tile step can use a different recording on a
different emitter. The tool preserves the authored timing rather than
retiming the gait to fit its sound library.

```js
const footsteps = footFoley.plan(walk,{
  sampleRate:24000,
  listener:[{atMs:0,pos:[0,-2,1.6]}],
  assets:{
    floor1:{file:"wood_left.wav",frames:8000,impactFrame:480,spanMs:180},
    floor2:{file:"wood_right.wav",frames:8500,impactFrame:480,spanMs:200},
    tile:{file:"tile_step.wav",frames:8000,impactFrame:600,spanMs:180},
  },
  surfaces:{
    deck:[{sound:"floor1",side:"left"},{sound:"floor2",side:"right"}],
    tread:["tile"],
  },
});
if (!footsteps.renderSpec) return footsteps.failure;
return footsteps.renderSpec;
```

Here `walk` is the original gait result in the same **run**, and
`deck` and `tread` are exact chosen support IDs from that plan.
`gait.landings(walk)` gives the original chosen time, support and
world point for each actual authored landing; a starting standing mark
does not invent a sound. The input numbers for the WAV assets above
are examples. Use the actual metadata for your own recordings.

Save `renderSpec` as JSON next to the named input WAVs and follow the
[offline renderer guide](render-foley.md):

```sh
node tools/post/render-foley.mjs --spec my-footsteps.json --out offline-footsteps.wav
```

## Keep the timing and spatial positions honest

- Each asset lists its basename `file`, full mono WAV sample-frame
  count `frames`, absolute zero-based `impactFrame`, and the retained
  slice length in milliseconds `spanMs`. `offsetFrames` optionally
  starts that slice partway into the asset. The audio files must match
  the chosen sample rate and the renderer's mono PCM16 format.
  Identify the sample that should line up with the authored landing
  yourself; the tool doesn't infer the transient from a waveform.
- Each exact support ID has one or more sound choices. A bare name
  accepts either foot; a record can specify `side:"left"|"right"`,
  integer preference `cost` (defaults to list order), `gainDb`, or
  `attackMs/releaseMs`. A candidate cannot use a fade that covers its
  declared impact. Initial leading silence and the full declared tail
  are kept. `repeatGap:1` (default) stops the same recording playing
  on consecutive authored landings, not just consecutive left steps.
- The authorized transport here is an integer-millisecond cue
  boundary. The adapter finds the closest legal start, then checks the
  declared impact's actual **output sample frame**. By default this must
  be within 0.55 ms of the authored landing. The report lists each
  signed alignment error. A failure is not fixed by sliding a gait
  key, trimming a tail, padding a too-short file, or assuming a startup
  sound before the actual score begins.
- The cue position is that step's world landing point. When cues
  overlap, even with earlier pre-roll on a later step, separate
  emitter tracks are required. A track can relocate while silent
  but cannot jump between distinct marks at a shared boundary or
  move underneath a playing tail. There are at most four tracks
  and four cues per track. The solver searches for the lowest
  authored preference cost, then fewest tracks in the result.
- Put the listener on the rendered audio clock and keep the annotated
  motion rehearsal at most 12 seconds. A moving listener must end on
  the rendered duration (rounded up to a millisecond). Optional
  `screens`, `quiet`, and `peakCeilingDb` go to the renderer
  for actual checks. The adapter chooses a compatible planning
  grid unless you pin `stepMs`; the renderer still checks actual
  samples independently.

`partial` means a complete draft was found but the bounded search
could not prove the cheapest assignment; `unresolved` means it ran out
of work without a complete draft. Inspect the reason and rejection
counts rather than silently dropping a landing or turning off a constraint.

Planning established only an authored cue and an asset declaration.
It read no waveform, did not verify real feet hitting surfaces, and
has no game-audio or subjective loudness verdict. The renderer
separately validates the supplied WAV slices and sample-level peak/quiet
limits before writing. Run `node --test tools/tests/foot-foley.test.mjs`
for both disconnected MCP planning and a synthetic PCM impulse that
lands exactly on the compiled sample.
