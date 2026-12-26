# Review Press: finish a small authored edit into a real review package

Review Press takes an offline authored edit and **actual local picture and stereo sound files**. It prepares a frame-accurate lossless review movie, an editable OpenTimelineIO turn-over, and a BagIt archive whose media and proof can be checked independently. It does not obtain game captures, approve a creative choice, or turn a proxy preview into footage.

## Plan, bind, then press

1. Give the MCP `reviewPress.plan` an `auteur.review-press/1` object: a stable `revision`, output clock as a rational `rate`, `transfer` as `srgb` or `rec709`, and the ordinary **unbound** `auteur.editorial-turnover/1` spec under `turnover`. Put the edit under `turnover.edit`, not a previously emitted OTIO or a report. A camera handoff's unbound turnover is a valid starting point; its image previews are not a media binding. For a stronger end-to-end linkage use the camera mode below. Optional `fadeMs` sets the fade at moving runs, not at every output frame. `reviewPress.frames(plan, fromFrame, count)` returns 1–12 exact picture owners and half-open PCM intervals. These commands do not access files.
2. Save `{"plan": <the original plan input>, "sources": {...}}` as a local JSON manifest next to the files. Bind every source used by the authored edit exactly once by its ID; extra bindings are refused. For each moving source provide a local `picture` and an already source-aligned `sound`. For a source only used as a hold provide picture alone. Hash the original file bytes, e.g. `sha256sum` or `Get-FileHash -Algorithm SHA256` in lowercase.
3. Run **on the computer with the supplied local media** (Node and FFmpeg/FFprobe required):

~~~sh
node tools/post/review-press.mjs --spec review.json --out night-station-review.tar
~~~

Example `sources` field (replace the digest placeholders with the actual 64 lowercase hex characters):

~~~json
{
  "wide": {
    "picture": {
      "file": "takes/camera-a.mov",
      "sha256": "PICTURE_DIGEST",
      "rate": "30000/1001",
      "sourceFrame0": 0,
      "encoding": "full-rgb"
    },
    "sound": {
      "file": "takes/camera-a.wav",
      "sha256": "PCM_DIGEST",
      "firstSample": 0,
      "gainDb": 0
    }
  }
}
~~~

`sourceFrame0` maps stored movie frame zero to the authored source clock. `firstSample` does the same for sample zero on the 48 kHz source audio clock. Media timestamps must start at zero relative to each local clip and every picture timestamp and total duration must match its declared clock. Source audiovisual alignment is **declared** by the author, not inferred or measured. When there's no external sound to hear, author an actual aligned silent WAV for a moving take rather than omitting it. Hold intervals are deliberately silent. Moving retimes use the existing bounded varispeed path, so pitch can change. One explicit terminal silence sample can make the muxed audio cover a fractional last sample; the receipt records it separately.

The first version is intentionally constrained: one SDR raster, 16–960 px wide and 16–540 px high, 2–192 output frames totaling at most six seconds, up to 8 segments and 8 used sources. Source picture is bounded progressive CFR `.mov`/`.mp4` (up to 360 frames per supplied clip). `full-rgb` is opaque 8-bit RGB in the declared transfer. `bt709-limited` takes explicitly tagged limited range progressive 8-bit BT.709/Rec.709 sources on the Rec.709 path and converts matrix/range to full RGB. A conflicting asset color tag is a refusal; untagged RGB relies on the explicit manifest. HDR, alpha, rotation, VFR, aspect mismatch, time stretching without pitch change, raster scaling, and frame blending are not part of this exporter. Prepare trims/reframing separately rather than letting it guess.

## Direct camera handoff and captions

For a single named output from `cameraEditorial`, call `reviewPress.fromCamera(cameraEditorial.handoff(originalPlan), options)`. Set `options` to `{revision,rate,transfer,deliveryFormat,fadeMs?}` using a format ID declared by the handoff. The matching local manifest is `{"camera": <original cameraEditorial.handoff output>, "plan": <options>, "sources": {...}}`. The handoff supplies each shot's source clock and cue frames. Bind actual, already rendered/reframed plates for that exact selected raster. The CLI will not assume a camera proxy is a real take or apply the camera crop to a mismatched file. Multiple shot IDs can point at the same exact local take and sound; the file payload is shared while their own frame ownership and cut markers remain explicit. Same picture bytes with different authored frame origins retain separate native relink bindings. The original public camera handoff and its canonical digest are archived separately from the verified movie. That digest does not authenticate creative proof or prove the footage came from that plan.

For optional accessible captions, add `captions:{sourceCues?,editCues?,overlap?,layout}` to the ordinary plan or the camera options. `sourceCues` and `editCues` are inputs to [captionMap](caption-conform.md); `layout` supplies `style`, `slots` and optionally `protect`, `safe`, `jumpPenalty`, or `quietGapMs` from [subtitleLayout](subtitle-layout.md). Review Press supplies the actual raster and cut clock. Specify alternative safe screen slots if a character or title occupies the default one, and give readable durations. Incompatible required captions block export; no cue is silently removed to make a plan pass. The sidecar is `data/captions.vtt`, with a separate packet/content receipt bound to this exact verified movie. The parser verifies cue IDs, decoded escaped text, time, and settings. It cannot certify transcription, player line breaks/fonts, any unmeasured visibility, or a burn-in; the viewer loads the subtitle sidecar separately.

## Open the result

- `data/review.mov`: real lossless PNG-in-MOV plus signed stereo 48 kHz PCM. Every decoded RGB frame and PCM sample is compared before output; the movie's rational picture clock and contiguous audio packet spans are checked, not inferred from nominal rates.
- `data/edit.otio`: untouched-rate trims link to original local media now copied into the archive. Holds and retimes link to separately encoded/verified paths under `prepared/`. The `edit-mix.wav` track is time-aligned to the authored edit. An NLE may require an OTIO importer; its actual playback rounding, monitoring, and color management are not certified.
- `data/authoring.json`: normalized authored plan, exact copies of source media identities, non-host paths, origins, and clip clocks.
- `data/technical-proof.json`: the exact owner, original frame, file index, RGB SHA-256, and audio interval per output frame; the separate PCM hash, derivative hashes, and exact cut/sample spans; no visual acceptance or game claim.
- `manifest-sha256.txt`, `tagmanifest-sha256.txt`, and `auteur-graph.json`: standard payload/tag integrity and closed relative link dependencies. The bag validates its receipts' internal clock and frame list binding and exact actual byte identities. It cannot authenticate who supplied the original media, or prove that those clips arose from a particular run or were genuinely synchronized at capture.

The command writes a **new archive only**, after all decoding, comparison, and editorial closure succeeds. A stale source, VFR, out-of-bounds trim, invalid declaration, damaged technical receipt or failed comparison leaves no export. Existing destinations are never overwritten.
