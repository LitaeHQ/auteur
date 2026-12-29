# Relink Clinic: repair the recipient's editable media links without changing the cut

Relink Clinic takes an actual accepted Review Press bag and a current OTIO whose media links have gone missing or stale. It makes a checked proposal and, on a separate explicit approval, writes a **new** editable folder. It is not a timeline merge, camera edit, or in-place repair. The original delivery, current OTIO and loose replacement files are not changed.

## Declare the exact repair

Record the archive SHA-256 from the sender's accepted Review Press report, rather than recalculating it from an unexpected archive. Also record the SHA-256 of your current OTIO file. The optional `packageKey` pins the same authored package. With `requireOtio` omitted or true, the official OpenTimelineIO Python package must already be installed for `python3`; the proposal also opens the actual candidate in that reader. Choosing false skips the official reader, not the independent frame/clock/relink checks.

The planning-only MCP command is `relinkClinic.plan`. Put its original specification in a local `relink.json`:

~~~json
{
  "format":"auteur.relink-clinic/1",
  "archiveSha256":"ACCEPTED_ARCHIVE_DIGEST",
  "currentSha256":"CURRENT_OTIO_DIGEST",
  "bindings":[
    {"clip":"entrance","mode":"native-handles","file":"recut.mov","sha256":"REPLACEMENT_DIGEST"},
    {"clip":"freeze","mode":"exact-copy","file":"renamed-freeze.mov","sha256":"EXACT_COPY_DIGEST"},
    {"clip":"@mix","mode":"bundled"}
  ]
}
~~~

Each binding is a clip name from the accepted OTIO, or `@mix` for the one edit mix. Destination files must be explicit, bounded local paths under `--media-root`. This is not a scan of your projects or drives.

- `bundled`: restore the known link using the accepted package bytes. Use this when the editor only misplaced the supplied media.
- `exact-copy`: relink to a differently named local source if its actual bytes and SHA-256 exactly match the accepted media. Partial filename matches or matching durations don't qualify.
- `native-handles`: relink a native picture trim to a lossless, shorter version of the original source. Both files must have the same valid progressive rational clock, raster, and compatible color interpretation; existing explicit source color signaling must not disappear or change. Every decoded RGB frame of the replacement must match **one unique contiguous window** of the whole original take, with at least two distinct frames and every authored trim frame still available. The tool subtracts that window's original start from the native trim's source-frame offset. It does not change the duration, edit placement, cues, audio, or playback speed. An arbitrary lossy encode, ambiguous still/loop, replaced image, missing trim frame, VFR source or flattened timeline is a refusal.

## Propose, inspect, then approve

~~~sh
node tools/post/relink-clinic.mjs --spec relink.json --archive review.tar --current broken.otio --media-root copies
~~~

The proposal reopens the archive with Review Desk before trusting its media. It proves that the supplied OTIO is the **same authored edit**, with only the scoped references stale or missing. A different trim, track, effect, cue, metadata edit, alternate source, or unlisted broken link is not silently reconciled. Use the genuine current edit and get a new accepted edit package if you intended a creative change.

Review the reported `changes`. They show a bounded before/after reference receipt, exact bytes and trim offsets; old absolute paths are never followed or copied into the report. When correct, apply the exact reported `approvalKey`:

~~~sh
node tools/post/relink-clinic.mjs --spec relink.json --archive review.tar --current broken.otio --media-root copies --approve COPY_KEY --out corrected-review
~~~

Apply reruns the same proposal against the actual files. If the archive, current edit, replacement bytes, approved scope or resulting evidence changed, the key is stale and nothing is written. Open `corrected-review/edit.otio` alongside its relative media. Keep `relink-proof.json` and your original archive, current file, and spec to reproduce the before/after check. The new folder is exclusive; no originals are overwritten. Node, FFmpeg and FFprobe are required.

This verifies a technically identical native source span or a byte-identical link, not subjective visuals, location of an unverified recording, physical capture sync, playback in every NLE, or any live game result.
