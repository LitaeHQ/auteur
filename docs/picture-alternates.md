# Alternate Picture Master: keep several approved picture choices in one native movie

Use Alternate Picture Master after editorial has already assembled two to four silent picture versions at the **same native clock**. It packs them into one QuickTime MOV with one explicitly enabled picture track and the others in the same exclusive alternate group. Each picture remains individually recoverable. The default may be the second or later track; placing it first is not what makes it the default.

This is picture-only interchange. It does not choose the best edit, solve camera synchronization, shift one version, infer missing picture, grade, encode a change to any RGB sample, or help hide unreleased alternates. **Everyone who receives the group gets every contained picture track**, even tracks not initially shown. Use the single-version extraction for anyone who should see only one version; review before sharing. Neither command sends anything. Stream copy preserves ancillary bytes inside the picture packets too. This is not a privacy wipe; sanitize a picture before packing it if you need that separately verified.

## Prepare equivalent clocks and honest proof anchors

- Supply independently identified silent PNG-in-MOV versions: one native progressive RGB24 track per file, upright square pixels, same raster/count/rational frame rate, same zero start, full-range SDR with the allowed declared transfer. There may be no hidden sound, caption, poster, rotation, or chapter data. The command keeps original PNG packets, not newly compressed pictures. This isn't for mixed orientation, formats or speed ramps.
- Supply the exact local SHA-256 for each picture, and state your chosen default explicitly. Order is the serialization order, not a way to control default viewing. Versions can start on the same slate: automatically selected picture is checked over **all** frames.
- Choose at least three **external known timing pins** that genuinely should look identical at the designated frame and ROI in all versions: for example a native timecode patch that changes each frame, or a timed graphic intentionally unchanged across editorial options. Use an early, interior and late pin. Hash headerless RGB24 bytes in top-to-bottom, left-to-right row order over the given half-open `[left,top,right,bottom]` ROI of the **independently prepared approved frame**, not TIFF/PNG file bytes and not a hash copied from a version that you suspect slipped. Each pin must differ from both adjacent frames in every version; a frozen slate is not evidence that a version is aligned to the intended frame. These are bounded alignment checks, not proof of capture sync or of all motion between anchors.

```json
{
  "format":"auteur.picture-alternates/1",
  "title":"Night arrival versions",
  "clock":{"rate":"24000/1001","frames":24},
  "raster":[640,360],
  "transfer":"srgb",
  "defaultId":"wide",
  "tracks":[
    {"id":"detail","file":"renders/detail.mov","sha256":"<exact source checksum>"},
    {"id":"wide","file":"renders/wide.mov","sha256":"<exact source checksum>"}
  ],
  "pins":[
    {"frame":2,"rect":[12,12,34,24],"sha256RGB":"<known native ROI hash>"},
    {"frame":12,"rect":[12,12,34,24],"sha256RGB":"<known native ROI hash>"},
    {"frame":22,"rect":[12,12,34,24],"sha256RGB":"<known native ROI hash>"}
  ]
}
```

```sh
node tools/post/picture-alternates.mjs --spec alternate-spec.json --out fresh-alternate-directory
node tools/post/picture-alternates.mjs --spec alternate-spec.json --verify received.mov
node tools/post/picture-alternates.mjs --spec alternate-spec.json \
  --from received.mov --extract detail --out fresh-selected-directory
```

Each input path resolves within the manifest directory. The receiver and extraction checks need the same approved local source files and manifest. They don't mutate a received master. Public MCP `pictureAlternates.plan` only exposes the nominated order, default and pins, with no picture I/O.

## What's in the delivery and what was checked

The output `picture-alternates.mov` has the explicit [QuickTime alternate group](https://developer.apple.com/documentation/quicktime-file-format/track_header_atom/alternate_group). The intended default is the only one with the enabled flag, as described in [Apple's alternate-track note](https://developer.apple.com/documentation/Technotes/tn3177-understanding-alternate-audio-track-groups-in-movie-files). Both the movie and track durations use the exact native ticks, not a fraction rounded to milliseconds.

The tool independently reopens **every** track and verifies coded sample hashes, decoded exact RGB, actual per-sample presentation/duration and timing pins. It checks the real header and stream disposition, then decodes the whole movie with the receiver's ordinary automatic picture selection and compares those bytes to the declared default. The report binds packet/frame-list identities, group IDs and default very specifically; it does not certify track menus in a particular NLE, player or device.

Extraction repeats the verification on the source group, then creates `selected-picture.mov` with one enabled independent track (not a file that happens to hide the other tracks). No visual effect is applied. The actual choice is proven through exact PNG packets and expected native decoded RGB. The proof stays local; when sharing a selected version, send that movie rather than the multi-track master or proof with local source names.

A bad source identity, a same-duration version that disagrees at a known frame, ambiguous adjacent timings, unexpected streams, a damaged default/group, or any mismatch on reopen blocks the deliverable. Evidence failures exit 2 with no fresh output, and setup/unsupported codec-envelope errors exit 1. This is a technical picture comparison/mastering aid, not authorization to deliver every variant or an in-game result.
