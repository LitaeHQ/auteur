# Verify what a retake changed, not just whether it opens

Two technically sound Review Press archives can still disagree outside the
one requested retake. Edition Guard opens **both independently** and checks
the actual lossless reviewed pixels, signed stereo PCM and caption sidecar.
It never applies a patch, amends either archive, or approves an edition.

Keep the separately trusted SHA-256 and package key for **each** archive.
Write a local `auteur.edition-guard/1` spec next to the named media:

~~~json
{
  "format":"auteur.edition-guard/1",
  "title":"Hallway sign correction",
  "baseline":{"file":"original.tar","archiveSha256":"EXPECTED_BASELINE_SHA","packageKey":"EXPECTED_BASELINE_KEY"},
  "candidate":{"file":"retake.tar","archiveSha256":"EXPECTED_RETAKE_SHA","packageKey":"EXPECTED_RETAKE_KEY"},
  "globalStartFrame":812,
  "rate":"24/1",
  "frames":14,
  "raster":[112,108],
  "transfer":"srgb",
  "picture":[{"id":"sign","from":6,"to":8,"rect":[21,20,30,25],"minChangedPixels":90,"minChangedFrames":2}],
  "sound":[{"id":"quiet-fader","from":13031,"to":13034,"channels":["left"],"minChangedSamples":3}],
  "pinUnchangedPictureOwners":true,
  "requireSubtitles":true
}
~~~

- Both editions must have the same exact native output start, rational
  frame rate, duration, raster, SDR transfer, and sample clock. Comparison
  is not resampling, offset alignment, stretching, cropping or color conversion.
- Picture scope is zero-based **output** frames and top-left raster pixels,
  with exclusive end edges. The example changes only output frames 6 and
  7, corresponding to editorial addresses 818 and 819. Count actual pixels
  whose RGB tuple changed, not their channel count. At least the required
  pixels/frames must change. Every other pixel is compared exactly.
- Audio scope is zero-based 48 kHz signed PCM **sample addresses within
  this review**, not source WAV sample numbers or bytes. One allowed channel
  never grants the other. The exact declared terminal padding is not
  writable. A requested change that didn't happen is a refusal.
- Caption sidecars must be byte-identical wherever present. A newly added,
  omitted or changed caption will fail even if the remaining pictures and
  audio pass. `requireSubtitles` makes a sidecar mandatory in both editions.
  This doesn't certify subtitle legibility or player rendering.
- Outside authorized picture time windows, `pinUnchangedPictureOwners`
  (default true) also compares exact source file digests, source origins
  and frame ownership. This detects a technically different rebind even
  where the decoded picture happens to be the same. Disable it explicitly
  only for a pixel/PCM-only comparison. It doesn't establish cast or
  physical ownership.

Rules must not overlap on the same pixel/frame or the same channel/sample.
Use `editionGuard.plan` or supplied-source help for the exact contract; no
MCP planning call opens files. The local verification command uses Node,
FFmpeg and FFprobe. Set `requireOtio:true` if official Python OpenTimelineIO
checking is mandatory for each accepted archive.

~~~sh
node tools/check/check-edition-guard.mjs --spec edition.json --out NEW-proof.json
node tools/check/check-edition-guard.mjs --spec edition.json --verify EXISTING-proof.json
~~~

Both archives are reopened through Review Desk first. Frames found
byte-identical by each independently verified decoded hash need no extra
pixel decode; differing frames are re-decoded as exact RGB and compared
per pixel. A refusal reports the unexpected addresses and values, with
finite diagnostics and counts, and writes no accepted proof. Success
can be replayed against the original pinned inputs without overwriting.
This is a scoped technical review, not contextual actor identity, player
appearance, optical focus, in-camera synchronization, creative approval,
or game/live evidence.
