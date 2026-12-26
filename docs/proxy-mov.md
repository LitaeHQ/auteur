# Put the proxy edit and Foley draft into one playable file

Use `tools/post/mux-proxy-preview.mjs` to package the original animated PNG
from [`animatic.render`](animatic.md) and stereo WAV from the
[offline Foley renderer](render-foley.md) into one local QuickTime MOV.
This is useful for reviewing when an authored effect lands against a
cut. The input paths and file creation are local CLI operations,
not a game capture, playback, or MCP mutation.

If your stereo WAVs are timed to the original takes rather than the
edited preview, [conform them to the edit](conform-edit-audio.md) first.
The muxer itself never retimes sound.

Save the **original animated PNG attachment**, not a screenshot or its
static contact strip. The PNG must retain the encoded frame durations
and offline-proxy label. Then run:

```sh
node tools/post/mux-proxy-preview.mjs --video animatic.png --audio foley.wav --out draft.mov
```

By default the beginning of the WAV is the beginning of the proxy
excerpt, and the WAV must cover exactly its duration on the selected
sample grid. An audio origin is an authoring choice: a matching duration
does not establish that two sources shared an actual clock.

If the WAV is a longer preauthored mix, explicitly select the **zero-based
stereo PCM frame** that should correspond to the first picture.
For example, at 48 kHz, source sample frame 24,000 starts half a second
into the WAV:

```sh
node tools/post/mux-proxy-preview.mjs --video animatic.png --audio full_mix.wav \
  --audio-start-frame 24000 --out draft.mov
```

This is a deliberate sample-aligned excerpt. The report lists discarded
samples before and after the chosen interval. Without the start-frame
option, even surplus audio is rejected rather than silently trimmed.
Short audio is always rejected; the tool never loops, stretches,
resamples, or pads it.

## What the MOV retains

- The authored full-canvas RGB proxy pictures retain their **variable
  frame durations** on the input 50,000-tick clock. Hard cuts are not
  rounded to a coarser preview frame rate. A held picture stays held
  for its encoded duration. Every frame retains the proxy banner.
- Stereo signed PCM16 samples are copied unchanged at 24, 32, 44.1 or
  48 kHz. The final PCM interval is rounded once to the nearest
  sample frame. The signed difference from the video end (at most
  half a sample) is reported. Trim alignment doesn't move the authored
  video cuts or alter audio speed.
- The script accepts the supported **Auteur proxy** APNG structure only
  (up to six seconds and 60 full proxy pictures), not arbitrary photos
  or edited footage. It writes one new file and refuses to replace an
  existing one. The standard-library implementation needs Node but not
  an external encoder. A reader must support QuickTime MOV with raw
  RGB24 and PCM audio. Viewer compatibility is separate from verifying
  the file bytes.

This combines two supplied offline artifacts; it neither checks
observed audio/video timing nor proves visual or audio quality in the
game. Use the actual captured files and independent checks when a real
session exists.

Run `node --test tools/tests/mux-proxy-preview.test.mjs` for direct
MOV timing/offset checks, exact preservation of source samples and
pictures, explicit cropping, strict refusal cases, and optional
independent stream inspection with `ffprobe` when installed.
