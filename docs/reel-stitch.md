# Reel Stitch: assemble an actual editable programme from verified chapters

Use Reel Stitch when several short chapters already have real Review Press deliveries and you want to assemble the **explicitly ordered** programme without flattening their editorial trims. Reel Stitch does not choose between takes, infer a better cut, render a camera preview, or approve any creative work.

1. For each desired chapter, get its Review Press archive SHA-256, exact `packageKey`, and integer picture frame count from the trusted delivery result. Put these in the programme manifest **in the intended order**, next to the explicit local archive files. All must have the same rational rate, declared transfer, and verified raster.
2. `reelStitch.plan` can check the planned chapter clock in MCP without reading media; use its original input as `programme.json`. Node, FFmpeg and FFprobe are needed for actual assembly. By default, the official OpenTimelineIO Python package installed for `python3` is also required, so the finished links are opened in the actual reader. Set `requireOtio:false` to skip only that official reader; Reel Stitch then says it did not perform that check.
3. Build the programme in a **new** directory:

~~~sh
node tools/post/reel-stitch.mjs --spec programme.json --out verified-programme
~~~

Example plan (substitute your actual lowercase SHA-256 values and package keys):

~~~json
{
  "format":"auteur.reel-stitch/1",
  "title":"Night arrival",
  "revision":"assembly-03",
  "rate":"24000/1001",
  "transfer":"srgb",
  "requireSubtitles":true,
  "chapters":[
    {"id":"arrival","file":"arrival.tar","sha256":"ARCHIVE_SHA_A","packageKey":"PACKAGE_KEY_A","frames":89},
    {"id":"meeting","file":"meeting.tar","sha256":"ARCHIVE_SHA_B","packageKey":"PACKAGE_KEY_B","frames":93}
  ]
}
~~~

Reel Stitch independently accepts each chapter with Review Desk before making anything. It accepts two or three supported short chapters, up to 18 seconds total, on one SDR raster. Joins must fall on a whole 48 kHz sample: at 24 or 24000/1001 every edit frame does, at 30000/1001 internal joins must land on a five-frame grid. It rejects a fractional join instead of secretly shaving a sample, adding a click, or re-timing a chapter. The last chapter can keep the explicitly proved sub-frame tail already delivered by Review Press. There are no overlaps or crossfades in this tool.

## Open what you actually assembled

- `programme.mov` is the lossless reference. The PNG picture streams are re-muxed without rendering the cut; the actual resulting picture is re-decoded and compared frame-for-frame, including every chapter boundary. The stereo PCM is joined on the same global clock and re-decoded byte-for-byte, with actual packet continuity checked.
- `edit.otio` remains editable. Each accepted native or prepared picture clip and per-chapter audio clip preserves its source trim while getting an unambiguous `reels/<chapter>/...` relative relink. Marker names are namespaced and exact frame positions are moved onto the programme clock. Move this file together with the `reels` directory. Actual playback behavior in an arbitrary NLE is separate from reopening the links in the official OTIO reader.
- `programme.wav` is the exact continuous stereo PCM inside the reference movie.
- `programme.vtt`, when any chapter contains captions, preserves their text and display settings and offsets the cues onto the programme clock. The chapter's millisecond offset is rounded down by less than a millisecond to stay inside the exact picture span. Cue IDs are namespaced. With `requireSubtitles:true` every chapter must have a verified sidecar. Actual assembled cue timestamps, escaped text and positioning settings are checked by an independent parser; player layout, transcription, or rendered readability are not inferred.
- `programme-proof.json` records the ordered input archives, chapter frame/sample spans, actual boundary RGB fingerprints, complete frame-list and PCM hashes, reopened links, output artifact digests, and the programme key. It is an acceptance receipt for these byte identities, not an attestation of capture, synchronization at recording, artistic intent, or live game behavior.

The command does not overwrite existing output. All verification runs before the output folder is created and the acceptance proof is written last. This is post-delivery composition: retain the original review archives for independent source provenance.
