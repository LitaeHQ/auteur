# Privacy Cut Desk: opaque, picture-only redaction for dailies

Use Privacy Cut when a local review picture contains known pixels that should not appear in the shared copy, such as private tool UI, an access badge, an unreleased name or an on-screen token. It applies an opaque constant RGB replacement to authored picture regions at the native clock and tests the result against a separate, per-frame witness. It starts a fresh silent movie from the altered RGB pixels instead of adding a removable annotation layer or copying the input container.

It **does not detect secrets, names, faces or unmarked sensitive content**. A pass cannot make a release decision. A witness can be wrong, stale, incomplete or annotate the wrong edition; review the true audience and both the pixels and their implications before sharing. The tool does not contact anyone, and does not modify the source.

## Prepare picture and independent witness

1. Prepare one exact, upright, progressive, square-pixel, zero-start CFR RGB8 PNG-in-MOV track. This desk works at the stated native clock, with no interpolation or resize. The source may have sound and ancillary tracks; these are not relayed. Pin the source file by SHA-256 and explicitly choose the known full-range SDR transfer.
2. In a separate pass over the **entire** actual source, create an RGB8 mask with the same raster/rate/count and no extra tracks. Pure red `[255,0,0]` marks every pixel that must be removed, including moving edges, aliases/reflections you actually want hidden, and the known object behind a transition. Pure green `[0,255,0]` marks independent context that must be preserved; use at least 32 pixels per frame away from the planned cover. Pure blue `[0,0,255]` means unresolved, and prevents export. Black means no claim. The marks are exact binary data; anti-aliased red/green marks, conflicting channels and any blue pixel block. Do not generate the witness by simply rasterizing the same rectangle tracks you want to test; it would not catch omitted pixels. The command can check distinct bytes and identities, not witness authorship.
3. Author half-open raster rectangles `[left,top,right,bottom]` with [0,0] at the top left. Each track needs both active endpoints (last key at `toFrame-1`); use additional keys or new tracks at cuts and motion changes. Every active track must intersect at least four required witness pixels on every frame. Positive padding expands the cover. The accepted margin is around each marked red pixel in the **union** of covered pixels, clipped only to the actual raster. Green marks cannot be covered. The separate maximum area budget guards against hiding the whole picture.

Here is a small example for a moving status badge. Replace the illustrative SHA-256 values with the actual byte digests.

```json
{
  "format":"auteur.privacy-cut/1",
  "title":"Night arrival review",
  "clock":{"rate":"24000/1001","frames":24},
  "raster":[320,180],
  "transfer":"srgb",
  "source":{"file":"local/camera.mov","sha256":"<exact source SHA-256>"},
  "witness":{"file":"local/private-masks.mov","sha256":"<exact binary witness SHA-256>"},
  "borderPx":2,
  "maxRedactionPct":25,
  "fillCode":24,
  "tracks":[
    {
      "id":"statusToken",
      "fromFrame":4,
      "toFrame":19,
      "paddingPx":3,
      "keys":[
        {"frame":4,"rect":[22,16,75,31]},
        {"frame":18,"rect":[57,25,110,40]}
      ]
    }
  ]
}
```

Source and witness paths resolve inside the manifest's local directory. If you have binary witness PNGs numbered from zero, a matching 23.976 carrier can be made without scaling them:

```sh
ffmpeg -framerate 24000/1001 -start_number 0 -i 'mask-%05d.png' -map 0:v:0 -an -sn -dn \
  -c:v png -pix_fmt rgb24 -threads:v 1 -video_track_timescale 24000 local/private-masks.mov
node tools/post/privacy-cut.mjs --spec privacy.json --out fresh-redacted-review
node tools/post/privacy-cut.mjs --spec privacy.json --verify received.mov
```

Use public MCP `privacyCut.plan` to validate bounds and see the requested redaction spans. That plan reads no pixels and does not certify anything about privacy. Use the local exporter for the actual media check.

## Verify the delivery, not a crop or screenshot

Every frame of the actual output is reopened independently. Covered pixels must be exactly the selected gray RGB code in all three channels. Every pixel outside the cover must have identical code values to the source, not a scaled approximation of a clean control. The delivered file must contain one opaque silent PNG video track, no inherited chapters or extra metadata fields, and the exact native clock. The output is re-encoded from scratch, with no source audio, ancillary data or camera path available to the encoder.

A received candidate also needs to match the byte-identical fresh canonical encoding in the same local build: extra opaque container bytes can carry unwanted data without altering any displayed pixel. A differently encoded or tagged movie may visibly match and still be refused. Report the visible and container checks separately instead of assuming a clean FFmpeg preview is sufficient.

The only review file is `for-review/silent-redacted.mov`. Keep `keep-local-proof.json` local: it records source/witness names, digests and evidence coordinates. The tool never sends either file. An evidence failure exits 2 and leaves no new review directory; setup or decoder errors exit 1. If your witness coverage is uncertain, do not use the output as a substitute for checking the intended audience or the underlying content.
