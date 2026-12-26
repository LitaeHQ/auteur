# Film Lab Turnover: exact DPX frame sequences and a real editable cut

Use Film Lab when an offline compositor or finishing editor needs individual native 10-bit DPX frames **plus separately available shot handles**, rather than a movie with the visible cut baked in. It creates a true DPX picture sequence for each shot and an OpenTimelineIO cut that plays only the approved middle. Each DPX is independently reopened for native RGB codes and SMPTE timecode before anything is delivered. It is not a movie retimer, scan simulator, conform-grade operation or a color-management preset.

## Prepare and pin the picture sequence

- Supply one explicitly ordered, opaque, unrotated, square-pixel, noninterlaced RGB16 PNG per requested source frame. Its numbers must already be intended for a 10-bit DPX delivery. Choose `left-justified-10` for `rgb16 = rgb10 << 6` or `bit-replicated-10` for `rgb16 = (rgb10 << 6) | (rgb10 >> 4)`; every pixel, including every handle, must match that exact source convention. No quantization is performed. If there are meaningful low bits, use a higher-precision delivery rather than removing them to make this command pass.
- Use untagged code-value PNGs, not an ICC/CICP image, sRGB/gamma-managed asset, PNG alpha or an inset/cropped layer. The DPX colorimetric/transfer descriptors are user-defined and the receipt makes no color transform claim. Agree on the intended input transform with the receiving editor; a viewer's default interpretation of untagged data is not verified.
- Each shot provides a separate image sequence name, starting filename number (often 1001), and explicit head/tail counts. The source filenames and SHA-256 digests are relative to the manifest. The same file path is not a shortcut for introducing a hold. If two frames intentionally show the same still, include their individually named pictures, preserving ownership and exact handles. The tool does not invent frames, identify cuts or assume source files are consecutive merely because their names sort that way.
- Use a single native programme clock and identify its first displayed frame with a valid SMPTE-style address. Programme labels assigned to handles are *derived editorial addresses*, not an original camera's jam-sync labels. Handles extend around their own cut and can share programme addresses with adjacent shots without sharing media identity. All addressed frames, including handles, must remain inside one day.

Program/sample example:

```json
{
  "format":"auteur.film-lab/1",
  "title":"Night arrival",
  "clock":{"rate":"30000/1001","dropFrame":true},
  "origin":"00:00:59;29",
  "raster":[1240,720],
  "packing":"left-justified-10",
  "shots":[
    {
      "id":"gate",
      "startNumber":1001,
      "head":1,
      "tail":1,
      "frames":[
        {"file":"plates/gate-head.png","sha256":"<head SHA-256>"},
        {"file":"plates/gate-a.png","sha256":"<first visible image SHA-256>"},
        {"file":"plates/gate-b.png","sha256":"<last visible image SHA-256>"},
        {"file":"plates/gate-tail.png","sha256":"<tail SHA-256>"}
      ]
    }
  ]
}
```

```sh
node tools/post/film-lab-turnover.mjs --spec film-lab.json --out fresh-lab-directory
node tools/post/film-lab-turnover.mjs --spec film-lab.json --verify received-lab-directory
```

Public MCP `filmLab.plan` only checks the manifest, separates visible/handle spans and shows how the media will be numbered. It doesn't read pictures. The local exporter writes a fresh directory only after all image evidence passes. The received-package check needs the original pinned inputs and approved manifest and makes no edit or publishing action. It rejects unexpectedly added files, symlinks or header metadata, missing frames, altered timing, different picture codes, an edit/receipt change or imprecise input without rewriting or repairing anyone's file.

## What the receiving team gets

- `seq/<shot>/<shot>.<six-digit-number>.dpx`: a bounded [SMPTE DPX v2](https://pub.smpte.org/doc/st268/20030505-pub/st0268-2003.pdf) profile, uncompressed big-endian unsigned RGB10 Method A, one progressive image and fresh header. Each file has an exact BCD programme label, native frame rate and shot-local position. Both internal header read and FFmpeg's independent DPX decode check the actual sample codes and timecode. There is no 16-bit-to-10-bit rounding, baked creative look or camera metadata copy.
- `cut.otio`: a single native-speed picture track with real [OpenTimelineIO image-sequence references](https://opentimelineio.readthedocs.io/en/latest/api/python/opentimelineio.schema.html#opentimelineio.schema.ImageSequenceReference). Each points to the whole available shot with an error-on-missing policy, while the actual clip trim selects the visible subrange at the native clock. Resolve sequence paths relative to this delivery directory. The supplied tests validate that the official OpenTimelineIO reader addresses the correct picture and handle files. A specific NLE adapter can still need its image-sequence plug-in or manual color settings.
- `film-lab-proof.json`: relationship between every source hash, native decoded code hash, shot role, file number, programme address and delivered digest. It keeps two different DPXs sharing a handle timecode separate. A viewer can still open and display only the picture pixels of a file whose timecode was altered; that does not make the file valid for this turnover.

No video/audio mix is packaged. This is native picture-only interchange, not broadcast delivery certification, preservation of a film scanner's physical metadata, proof of scene appearance, or live game verification.
