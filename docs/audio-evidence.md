# Check sound timing without claiming what made it

`audioEvidence.audit` can check whether an already recorded audio stream
has a burst in the intended window or exceeds a quiet-gap threshold. Use
it for a door closing on a beat, checking space between dialogue turns, or
finding a late audio effect. It never opens a file, records, plays, listens
to or transcribes anything. Supply **standard base64 bytes** of a PCM16
RIFF/WAV, not a path, data URL, compressed file, or clip summary.

```js
return audioEvidence.audit(wavBase64, {
  windows:[
    {id:"impact", expect:"activity", fromMs:200, toMs:440, minActiveMs:60},
    {id:"pause", expect:"quiet", fromMs:500, toMs:720}
  ],
  continuity:{fromProcessMs:800, silenceFilledMs:0, lateTrimmedMs:0},
  baseline:{fromMs:20,toMs:160},
  binMs:20, minActiveDb:-40, riseDb:8, maxQuietDb:-45,
})
```

The 800 ms continuity numbers above are **illustrative**. For a real
`capture.sound` WAV, project the matching receipt's
`fromProcessMs`, `silenceFilledMs` and `lateTrimmedMs` from `sound`. The
auditor compares their duration with the actual bytes, but does not
authenticate their source. It supports one or two channels, 8–96 kHz,
10 ms–20 seconds and at most 4 MiB of decoded data. You can measure up to
16 named intervals without returning samples or base64.

## Keep timing and absence conservative

- Without `alignment` all windows are relative to the first WAV sample.
  Specify `{earliestMs,latestMs}` only if you can bound that sample on the
  same clock as your other evidence. A reported nominal clock stamp alone
  doesn't establish synchronization or zero uncertainty. A **definite**
  bin fits the requested interval for all supplied alignments; a
  **possible** bin merely intersects it for at least one.
- Active evidence is the longest contiguous run of RMS energy bins above
  a threshold; it isn't a sum of unrelated pops and doesn't promise an
  uninterrupted waveform within a bin. Use `minActiveDb` as an absolute
  floor, or add a non-overlapping baseline and `riseDb`. A baseline with
  uncertain bin placement yields a threshold **range**. Require the high
  end for positive evidence and test the low end before reporting that
  activity wasn't observed. A noisy or untrusted baseline can be
  inconclusive, not a reason to reinterpret a failed cue.
- Quiet is a **peak** bound, not an average: a definite loud bin can
  contradict a planned pause. Quiet and `not-observed` activity require
  coverage of the entire requested window and a matching supplied
  uninterrupted capture report. Padding, late trimming, missing
  continuity and uncovered windows cannot be treated as silence.
  Positive encoded activity can be reported separately from those
  limitations. Clipping is counted independently.

## Use it alongside dialogue or picture evidence

[Dialogue timing](dialogue.md) checks accepted cue receipts and separate
role activity. Use its witness intervals or your authored audio cue windows
to choose what to measure on a shared clock, but don't convert a speech
flag into sound evidence. A simulated speaker can be sampled as active
while an independently supplied WAV has no qualifying energy in that
window and a burst in the later quiet interval. Keep both findings. Inspect
the original audio and pictures for the actual line, speaker, lip sync
and sound source; `semanticVerdict` always remains null.

`node --test tools/tests/audio-evidence.test.mjs` covers these cases using
generated WAV bytes through a real disconnected MCP. It does not record
or validate live Story Mode sound.
