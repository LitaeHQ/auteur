# Frame Trace Dailies: a visible address tied to actual picture bytes

Use Frame Trace to help an editor name the exact frame they are looking at. It turns a known silent native MOV into a new review MOV with a **separate visible right rail**. The rail prints the review label, native frame ordinal and SMPTE-style label, and carries a real QR code with the same address plus a fingerprint. The source picture stays exactly the same size, position, code values, frame count and rate. No cropping, scaling, grading, motion processing, speech review or privacy masking is performed.

A readable QR is **an address, not proof of the pixels around it**. A still can be cropped, recompressed or have a valid card copied over a different picture. Use a still scan to locate the claimed frame in the approved registry. Use the full-movie check with the pinned original source to verify the actual picture. Nothing here signs a screenshot, establishes capture sync, authenticates the upstream authority, hides confidential material, or sends a file.

## Prepare a local review turn

1. Choose one pinned silent, progressive, upright square-pixel, native-clock RGB24 PNG-in-MOV with no other streams or chapters. The input must be at least 278 pixels tall to fit a stable readable rail. The rail adds 240 pixels to the right; it does not overwrite scene pixels. Supply the actual full-range SDR transfer.
2. Enter the programme's exact native rational clock, approved picture origin and frame count. Timecode comes from this **supplied** origin; it is not guessed from media creation time or original camera identity. Drop-frame labels use the existing exact address rules, and the bounded title may not wrap midnight.
3. Pick a short **public-facing** review tag that can safely be printed. Original paths, notes and user messages are not encoded in the code. Each code has a review-instance fingerprint, frame index, exact time label and SHA-256 of headerless native RGB bytes. The machine symbol is an ordinary QR, not a bespoke file or link; scanning code never attempts to open or follow a URI.

```json
{
  "format":"auteur.frame-trace/1",
  "title":"Night arrival dailies",
  "reviewTag":"NIGHT-CUT-3",
  "clock":{"rate":"30000/1001","dropFrame":true},
  "origin":"00:00:59;25",
  "frames":13,
  "raster":[640,360],
  "transfer":"srgb",
  "source":{"file":"local/camera.mov","sha256":"<exact native source SHA-256>"}
}
```

```sh
node tools/post/frame-trace.mjs --spec trace.json --out fresh-trace-folder
node tools/post/frame-trace.mjs --spec trace.json --verify received.mov
node tools/post/frame-trace.mjs --scan received-still.jpg \
  --registry frame-trace-registry.json --sha256 <approved-registry-digest>
```

Source resolves within the manifest directory. The public MCP `frameTrace.plan` only checks the approved authoring bounds, native timeline, and widened output raster. The local exporter needs FFmpeg/FFprobe plus Python Pillow, and uses [libqrencode](https://github.com/fukuchi/libqrencode) to make the visible card and the separate [ZBar](https://zbar.sourceforge.net/api/zbar_8h.html) reader to reopen it. Nothing is sent to a recognition service.

## Keep the proof layers separate

- **Traced movie:** `traced-dailies.mov` is a real native opaque PNG-in-MOV. Every reopened original RGB row must have exactly the approved source frame fingerprint. The separately decoded rail then must contain exactly one correct code for that frame, and the complete printed rail must remain the expected pixels. An extra stream or a moved or mislabeled rail doesn't count as verified. This exact rail validation regenerates the receipt from the pinned source using the same QR/font runtime; a code may still be readable after a visual transformation without earning a whole-movie pass.
- **Address registry:** `frame-trace-registry.json` contains the exact frame/time labels and original picture fingerprints, no thumbnails or source paths. Keep the approved registry SHA-256 through your known review handoff (it is in the proof). Don't trust a registry or digest merely because it came alongside the same unknown screenshot you're checking.
- **External still scan:** A single known AFT1 code in a bounded JPEG/PNG can return `recognized-address-only` if it matches the pinned registry. The source picture remains unverified even if the code is authentic to that registry. Multiple trace cards, an unknown address, or a stale registry are refused. Choosing an altered still with the original code cannot change this verification scope.
- **Proof file:** `frame-trace-proof.json` binds exact delivered movie and registry identities, verified native frame count, complete visible-rail check, independent QR-frame count and clock. It does not contain a digital signature or physical-camera warranty.

On evidence failure the command exits 2 without a new deliverable. Existing output directories cannot be overwritten. Incorrect local paths, missing codecs/libraries or unsupported decode/setup exit 1. Do not send the original or the traced dailies unless every visible frame and the printed review tag are appropriate for the intended audience.
