# ADR Bridge: time a replacement dialogue take without varispeed

ADR Bridge fits **existing** isolated dialogue to authored timing anchors while retaining unresampled waveform pieces, then produces timed speech and an alternate stereo mix. It never writes words, clones a voice, guesses at the spoken content, removes dialogue from a baked mix, or certifies lip sync.

Supply an actual separate stereo music-and-effects (M&E) bed on the intended picture clock, plus your recorded mono replacement takes, all signed 16-bit 48 kHz PCM WAV. Do not supply a finished mix already containing the dialogue you are replacing. Write down sample positions from the actual source take and the desired editorial positions; 48 samples is one millisecond. Get each input WAV's known lowercase SHA-256 before handing off the spec.

## Prepare and check a line

Call `adrBridge.plan` in Auteur MCP to check a bounded plan without reading files. Save its original input locally as `dub.json`:

~~~json
{
  "format":"auteur.adr-bridge/1",
  "title":"Night arrival dub",
  "clock":{"rate":"24/1","frames":72},
  "bed":{"file":"music-effects.wav","sha256":"EXACT_BED_DIGEST"},
  "requireOtio":true,
  "phrases":[{
    "id":"greeting",
    "voice":{"file":"greeting.wav","sha256":"EXACT_VOICE_DIGEST"},
    "anchors":[{"source":4800,"at":24000},{"source":28800,"at":52800}],
    "witnesses":[{"id":"hard-consonant","source":14400,"at":35520,"maxErrorMs":10}],
    "gainDb":-4,
    "pan":0
  }]
}
~~~

- `anchors` fit the endpoints and optional intermediate boundaries **on the sample clock**. Between each pair the allowed duration ratio is 0.74–1.36; use actual trims and a new take rather than forcing an extreme replacement. Phrases cannot overlap, and there are at most eight in an up-to-18-second programme. Positive or negative gain and pan affect the replacement voice, never the M&E bed. A six-millisecond outer fade de-clicks the splice.
- `witnesses` are **independent** acoustic landmarks, not extra fit pins. Pick a clearly identifiable transient from within a line and mark where it should land on the edit sample clock. A distinctive consonant with no nearby duplicate is better than a sustained vowel. The final PCM must contain the local waveform at the expected location within the chosen tolerance, and a similar nearby competing position blocks the line. This does not compare the words, sync to a recorded mouth, or imply that passing two witnesses proves all speech timing.
- The conform uses bounded waveform-similarity overlap/add, with unscaled edge context around each authored fit interval, not a resampling speed change. It can still produce artifacts outside checked witnesses; listen to the result. If the evidence is ambiguous, don't drop the requirement just to get a render. Choose a clearer independent timing landmark, refine the authored span, or record a closer delivery.

~~~sh
node tools/post/adr-bridge.mjs --spec dub.json --out verified-dub
~~~

Node and FFmpeg are required. If `requireOtio:true` the local `python3` must also already have official OpenTimelineIO installed to reopen the actual tracks. No installation, upload or automatic replacing occurs.

## What you get

- `alternate.wav`: actual stereo lossless dialogue + M&E on the requested picture sample clock.
- `dialogue.wav`: actual full-length stereo isolated dialogue stem, silent outside the approved line windows.
- `dialogue.otio`: editable audio tracks containing `m-and-e.wav`, independently conformed `lines/*.wav` and explicit gaps. Move these together when importing. This is not a picture edit.
- `adr-proof.json`: exact source/decoded output digests, fit anchors, independent measured cue errors/confidence, line and sample ranges, clipping checks and whether official OTIO reopened the files.

The tool independently decodes the actual outputs with FFmpeg, verifies the summed waveform is exactly the untouched M&E plus the timed dialogue, and refuses digital clipping. A late/missing/ambiguous landmark, stale digest, clip overrange or unacceptable stream causes **no output folder**; all checks run first. Nothing overwrites the original cast take, bed or an existing folder. No transcript, pitch perception, source sync at recording, NLE playback, or live game outcome is claimed.

Background: [Verhelst and Roelands' WSOLA algorithm](https://sps.ewi.tudelft.nl/Education/courses/ee4c03/assignments/audio_lpc/roelands93icassp.pdf).
