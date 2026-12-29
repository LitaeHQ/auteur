# Witnessed Split Edit Desk

Make a verified picture/sound split edit without changing the visual cut.
A **J-cut** starts the incoming 48 kHz stereo track before the new picture;
an **L-cut** keeps the outgoing sound after that picture cut. Both tracks
remain separately editable and linked to the original supplied bytes.
The desk does not stretch a word, move a picture beat, generate audio,
insert silence, repair a click, or decide semantic intelligibility.

## Author an exact split

1. Supply consecutive native picture samples on the same rational rate
   and raster, plus separately supplied classic stereo signed 16-bit
   PCM at 48 kHz for both takes. Explicitly state the original native
   sound sample zero for each file. Picture and audio of each supplied
   take must already share the same originating clock. Relabeling two
   arbitrary sources cannot establish acquisition sync.
2. Lock the output timeline start/end, picture cut, and outgoing/incoming
   first used original frames. The native source audio alignment is
   derived from those addresses, not from a guessed music beat. Exact
   output bookends must fall on whole 48 kHz samples. Every used picture
   frame and its next boundary must use the same source/output PCM phase;
   otherwise this no-resample tool refuses the brief. The picture cut's
   sample reference uses floor on the declared global rational grid.
3. Offer a small set of signed audio offsets around the locked picture
   cut, in samples, with explicit preference (lower wins). Negative
   for J, positive for L. The audition checks actual PCM discontinuity,
   slope and near-seam level plus fitting cues. It must keep entire
   declared original cue windows inside the allowed output sample span.
   It verifies sample values, not the identity of a voice.
4. Freeze the first fit-passing choice. Only then check separate
   measured cues, disjoint held-out room windows outside the fitting
   seam, and actual pixel guards on both picture sides. The held-out
   room comparison measures RMS level, stereo balance and DC. Room
   windows that touch an authored protected cue are invalid observations.
   A failed independent observation vetoes the whole edit rather than
   selecting another plausible offset after learning the holdout.

## Local file setup

Use `format:"auteur.witnessed-split-edit-brief/1"`. This example shows row
shape, not all the required original media. All frame numbers and source
sample bounds are native, with exclusive ends.

```json
{
  "format":"auteur.witnessed-split-edit-brief/1",
  "name":"Sound leads the picture",
  "kind":"j","size":[120,80],
  "output":{"startFrame":900,"pictureCut":906,"exclusiveEnd":915},
  "picture":{"outStart":100,"inStart":206},
  "out":{"rate":[30000,1001],
    "frames":[{"sourceFrame":100,"pngFile":"out/100.png"}],
    "sound":{"sampleRate":48000,"sample0":156956,"wavFile":"out/original.wav"}},
  "in":{"rate":[30000,1001],
    "frames":[{"sourceFrame":206,"pngFile":"in/206.png"}],
    "sound":{"sampleRate":48000,"sample0":318718,"wavFile":"in/original.wav"}},
  "options":[{"id":"leading_room","offsetSamples":-1800,"preference":0}],
  "cues":[
    {"id":"outgoing_cue","side":"out","phase":"fit","sourceSamples":[167520,167630],
      "allowedOutput":[7340,7490],"minRms16":270,"minPeak16":490}
  ],
  "room":[{"id":"room_after","before":[-265,-45],"after":[45,265],
    "maxLevelDeltaDb":4.7,"maxBalanceDeltaDb":4,"maxDcStep16":250}],
  "pictureGuards":[
    {"id":"before_slate","side":"out","outputFrame":905,"rect":[10,6,29,18],"rgb":[228,157,48],"minPixels":150},
    {"id":"after_slate","side":"in","outputFrame":906,"rect":[10,6,29,18],"rgb":[84,214,226],"minPixels":150}
  ]
}
```

`cues.sourceSamples` are on the original absolute source WAV clock;
`allowedOutput` is relative to the first sample of the output edit.
An optional `pcmSha256` restricts the cue to the exact expected little-endian
interleaved PCM slice. `room.before/after` are signed relative to the
candidate's audio splice. They cannot overlap the close-seam fitting window.
Pixel guards use the actual supplied RGB values inside half-open top-left
pixel rectangles. No picture detection or motion estimation is performed.

```sh
node tools/export/export-split-edit.mjs --spec inputs.json --out NEW_review --frame 906
```

File paths are explicit regular PNGs and WAVs under the specification
directory. The CLI uses FFmpeg and ffprobe. It refuses to overwrite an
output directory. Exit 0 means the edit and independent re-decode passed;
1 means a checked refusal without a movie or editable timeline; 2 means
malformed inputs/output setup or unavailable encoding tools.

- `split-timeline.otio` has two picture clips and two **separate native
  audio clips** linked to the original unresampled handle files.
  Standard markers identify the two cuts and retained measured PCM cues.
- `split-review.mov` is actual lossless PNG/RGB24 picture plus original
  signed stereo PCM. `split-stereo.wav` is the same decoded PCM on its own.
  The CLI checks the movie's picture presentation times, the native stereo
  sample count, and bitwise re-decode of both streams.
- `native-split-map.json` pins original source frame/sample addresses,
  the exact sample splice, protected cues and content hashes. Picture rate
  is rational in the sidecar even if the receiving editor displays a
  decimal. The movie starts at local zero; OTIO retains the authored origin.
- A refusal produces a diagnostic source still and report without publishing
  a partially passed timeline, silent substitute, or candidate recut.

## Disconnected MCP

Use `png` (or `rgb8`) canonical base64 for each picture and `pcm16le`
canonical base64 for interleaved stereo signed 16-bit audio, no WAV header
in this field. Do not send local file paths into MCP. Supported limits:
two to 36 source pictures per take, 16–480 pixels per side, 76,800 pixels
per frame, up to 48 output frames and 5 MiB aggregate encoded data.
Files and bytes stay supplied/read-only.

```js
const p = splitEdit.plan(spec);
if (!p.clock) return p;
const observed = splitEdit.inspect(p,{frame:p.clock.pictureCut});
const ready = splitEdit.handoff(p);
return { selected:p.selected, reason:p.reason, handoff:ready.state, observed };
```

Pin the earlier trusted `editKey` in `expectedKey` to replay the same
source samples, pictures, permitted offsets, clock and held-out gates.
This does not certify speech, lip sync, original recorded timecode,
physical room/acoustics, game behavior, an NLE GUI import, or release.

Run the included actual encoded-source fixture and independent native
reconstruction with `node --test tools/tests/split-edit.test.mjs`.
