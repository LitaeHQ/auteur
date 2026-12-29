# Review Desk: independently accept and reopen a delivered edit

Use Review Desk on the **receiving** machine after someone sends a Review Press archive. It verifies the exact delivery, decodes its media again, and optionally writes a clean folder with a genuinely relinkable OpenTimelineIO edit. It is not a creative approval, a capture-authentication tool, or a way to rewrite an editor's existing project.

## Record what you're expecting

Get the archive SHA-256 from the sender's accepted Review Press report (or your own trusted checkpoint), **separately from the archive bytes**. Do not compute a new hash from an unexpected archive just to get past the check. If the sender also gave you a Review Press `packageKey`, include it to pin the authored revision. The MCP `reviewDesk.plan` only checks these expectations and does not read anything. Put the original input in `acceptance.json`:

~~~json
{
  "format":"auteur.review-desk/1",
  "archiveSha256":"REPLACE_WITH_EXPECTED_64_LOWERCASE_HEX_DIGEST",
  "requireSubtitles":true,
  "requireCameraHandoff":false,
  "requireOtio":true
}
~~~

Set `requireSubtitles` or `requireCameraHandoff` when you were promised those artifacts. Even if optional, present subtitles and camera provenance are still checked. `requireOtio:true` also requires the official Python OpenTimelineIO package already installed for `python3`; absence or import failure blocks acceptance instead of falling back silently. Without it, the tool checks the supported closed OTIO document and exact link ranges using its own reader, and explicitly reports that the official reader was not requested. No packages are installed by this command.

~~~sh
# Verify without exporting a folder.
node tools/post/reopen-review-bag.mjs --spec acceptance.json --in review.tar

# Or verify and reopen in a new directory.
node tools/post/reopen-review-bag.mjs --spec acceptance.json --in review.tar --out accepted-review
~~~

Node, FFprobe, and FFmpeg are required. The tool accepts the bounded, plain USTAR BagIt profile created by Review Press, not general tar files or draft deliveries. It verifies all of the actual bytes and both manifests before following any media. Links must be relative and close inside the bag; external files, extended tar records, executable payloads, and unsupported archive forms are not a relink strategy. Output starts only after successful acceptance, never overwrites an existing folder, and writes the acceptance receipt last. On a disk/write failure, a newly started folder can be incomplete and has no receipt. The source archive is never modified.

## What to open

- `accepted-review/media/review.mov`: checked reference movie.
- `accepted-review/media/edit.otio`: editable native trims, plus bounded prepared movie segments for retimes and holds. Relative links point to the verified placed media files, not filenames from the sender's computer. Move the entire `media` folder together. If your editor asks for relinks, match the relative links in `acceptance.json` and use this folder rather than hunting for likely names.
- `accepted-review/media/captions.vtt`, when present: verified sidecar for the same movie. Load separately in a compatible player.
- `accepted-review/acceptance.json`: archive/authoring identity, exact independently checked frame/sample counts and artifact digests, link map, and whether the official OTIO reader was run.

The recipient check reconstructs the authored cut, re-decodes the selected original takes, verifies the lossless reference movie and individually prepared segments, checks its continuous PCM and equality with the archived edit mix, and verifies that held shots and declared terminal padding are silent. It checks native and prepared trim start/length, available ranges, authored cues, and the original frame-relative link targets rather than just checking that similarly named files exist. A changed native trim, original frame, or edit mix can therefore fail even if someone repacked it with valid BagIt checksums. Caption timing, text and display settings are compared at the packet level, not assumed from the extension.

This proves consistency of the exact supplied media, play clock, and editorial links. It doesn't authenticate who recorded the original material or prove its sounds were aligned at capture, reproduce sound design or color management decisions, approve the creative cut, certify playback in a particular NLE, or claim anything happened in a live game.
