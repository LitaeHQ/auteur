# Make an output-only viewing excerpt, not another editorial archive

A [Review Desk](review-desk.md) archive can include original takes, source
audio, linked editorial files, internal authoring notes and media outside
the chosen cut. A recipient who is only meant to see part of the final
review should not receive that archive. Screening Window independently
reopens the full pinned archive locally for verification, then emits only
the selected decoded window in a fresh lossless local copy with a narrowly enumerated `share/`
folder. It never sends any file.

Use `screeningWindow.plan` or supplied-source help for the contract. Provide
exact archive identity and global editorial addresses, not source clip
frame numbers:

~~~json
{
  "format":"auteur.screening-window/1",
  "archive":{"file":"review.tar","archiveSha256":"EXPECTED_ARCHIVE_SHA_256","packageKey":"EXPECTED_NATIVE_PACKAGE_KEY"},
  "rate":"24/1",
  "globalStartFrame":812,
  "frames":14,
  "from":818,
  "to":824,
  "audio":"omit",
  "captions":"omit"
}
~~~

- Both `from` and `to` are on the original review's exact global output
  clock, and the end is exclusive. This example returns six pictures from
  relative zero-based source review positions 6 through 11. The fresh
  movie starts at time zero with unchanged decoded RGB and original SDR
  transfer. It is not cropped or graded.
- Audio is absent by default, not a copied track turned down. With
  `audio:"exact-pcm"`, both picture endpoints must also identify exact whole
  48 kHz sample addresses. Only those original signed stereo samples are
  written, no resample, gain, pads or trailing soundtrack. At 30000/1001,
  relative endpoints need to be multiples of five.
- Captions are absent by default. `captions:"whole-cues"` requires exact
  original millisecond-aligned endpoints and at least one complete
  cue inside. A cue that crosses either edge is a refusal, not cropped,
  partially displayed or silently added outside the selected window.
  The selected whole cues are zero-rebased with their exact text/settings.
  This is a separate sidecar, not CC1 or a burn-in.
- The share folder contains only `screening.mov` and, when opted in,
  `screening.vtt`. No original packets, archive, source names, attachments,
  timing tracks or editor links are copied into it. The separate
  `local-proof.json` contains archive identity and original editorial
  addresses for the owner. It is **not part of the share folder**.

~~~sh
node tools/export/export-screening-window.mjs --spec screening.json --out NEW-directory
node tools/export/export-screening-window.mjs --spec screening.json --verify EXISTING-directory
~~~

Node, FFprobe, and FFmpeg are required. The commands independently reopen
the original archive, inspect the new movie's exact tracks and decoded frame
hashes, and recheck optional signed PCM and VTT packets. An invalid scope
leaves no output. Verification rebuilds the exact output from the original
source; a different encoder build can yield different container bytes and
does not silently replace the original proof. Added files, renamed files,
and altered outputs fail the allowlist. Inspect the actual selected content
before sharing: an omitted caption or a source-free container cannot remove
names, locations, speech in intentionally included audio, or sensitive
details **visible within the chosen frames**. Nothing here establishes that
distribution is authorized, anonymizes footage, alters a live game, or
approves material for publication.
