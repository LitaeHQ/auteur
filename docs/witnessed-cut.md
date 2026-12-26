# Keep observed motion tied to a real native review cut

Use **Witnessed Cut** after [Take Witness](take-witness.md) if you need a
playable local review and editable timeline, not just measurements from a
movie. It takes the original supplied bytes, full authoring brief and a
trusted expected decoded witness receipt. It refuses to delete a failing
before, effect or recovery window to make the edit look good. It does not
select shots, alter media, run a game or issue any cleanup commands.

## Lock the original review and a native range

Read `witnessedCut.plan` in MCP for the exact structure. `witness` is the
unchanged Take Witness input, **not** its display report. Record the trusted
report's `sha256` as `witnessSha256` separately. Declare a native reduced
`rate`, `from`/`to` as half-open movie presentation-frame indices, and one
trusted separate stereo signed 16-bit 48 kHz WAV, with its SHA and
`firstSample` (source clock address represented by the WAV's first sample,
0 by default). This is an authored source clock alignment, not an observed
recording-sync measurement.

```json
{
  "format":"auteur.witnessed-cut/1",
  "title":"Loading bay rehearsal",
  "revision":"review-01",
  "witness":"REPLACE WITH THE ORIGINAL TAKE WITNESS JSON OBJECT",
  "witnessSha256":"REPLACE WITH TRUSTED DECODED WITNESS REPORT SHA",
  "from":5,"to":25,"rate":"30000/1001",
  "encoding":"bt709-limited","transfer":"rec709",
  "sound":{"file":"original-track.wav","sha256":"REPLACE WITH TRUSTED WAV SHA","firstSample":0}
}
```

All witness windows need to fit inside the proposed cut. The media must
already have its exact native zero-based constant-rational frame stamps;
a valid variable-picture-time Take Witness report cannot be silently
turned into CFR. Both the video trim and PCM endpoints must fit the
native clocks **exactly**. For 30000/1001 the source endpoints must be
multiples of five frames. No source frames are duplicated or dropped,
no fades, silence padding, gain change or audio resampling. A source may
be lossless `full-rgb` (`srgb` or `rec709`) or genuinely tagged
`bt709-limited` (`rec709`). Unknown or mislabeled colour metadata is not
corrected by retagging. Review Press limits still apply (one bounded
media source up to 960×540, 2–192 output frames and no more than six
seconds; the original video cannot exceed 360 frames in this bridge).

An authored witness-window start that falls on a whole PCM sample becomes
an editable marker. Any other start remains an exact annotation in the
receipt so it does not silently introduce audio resampling. The native
cut itself remains contiguous and unchanged.

## Build and independently reopen

With Node, FFmpeg and FFprobe installed, keep the same original files
alongside the spec and choose a new output directory:

```sh
node tools/export/export-witnessed-cut.mjs --spec review.json --out NEW-review
node tools/export/export-witnessed-cut.mjs --spec review.json --verify NEW-review
```

`review.tar` is an ordinary native Review Press delivery with actual
media. `take-witness.json` is the independently reproduced source witness.
`witnessed-cut.json` binds both, the actual cut clock, every witnessed
source-to-output frame owner, and an exact hash of the independently
checked original WAV trim. The receiver reopens the lossless reference,
editable OTIO links and actual PCM cut through Review Desk. Set
`requireOtio:true` if the official Python OpenTimelineIO reader should
be mandatory; a default local structural check is not that reader or a
playback test in an NLE. For lossless full-RGB, each reviewed witness
frame also matches the emitted RGB digest. For tagged YUV, the declared
BT.709-to-RGB conversion is explicit: the witness and review have the
same encoded source and frame owner, not necessarily the same RGB bytes.

No existing output is overwritten; acceptance is written last. If any
source hash, witness, frame owner or sample trim disagrees, no accepted
file is written. `--verify` re-decodes the original, reopens the same
archive and checks both receipts; it cannot bless a rehashed different
cut. Media verification does not establish scene/cast identity, a live
world, optical focus, in-camera synchronization, physical cleanup,
subjective quality or release approval.
