# Release Ladder: make actual portable MP4s from a verified programme

Use this after Reel Stitch when the programme is ready to turn into a smaller, player-friendly SDR file. Release Ladder does not choose the creative cut, recrop it for different audiences, publish anywhere, or claim that a particular platform has accepted it. It makes one or two H.264 High Profile / AAC-LC MP4s with the movie header at the front for progressive playback and retains a verified WebVTT sidecar when present.

## Pin the programme and its quality requirements

Get the `programmeKey` and SHA-256 of the exact accepted `programme-proof.json` independently from the producer. Do not silently use a new digest if the file arrived changed. The MCP `releaseLadder.plan` only checks the format and thresholds; it does not open or encode files. Save its original input as a local manifest:

~~~json
{
  "format":"auteur.release-ladder/1",
  "programmeKey":"EXACT_KNOWN_PROGRAMME_KEY",
  "proofSha256":"EXACT_KNOWN_PROOF_FILE_SHA256",
  "requireSubtitles":true,
  "renditions":[
    {"id":"screen","width":960,"height":540,"crf":18,"minYPSNR":32,"minSSIM":0.95,"minAudioSNR":18},
    {"id":"mobile","width":640,"height":360,"crf":23,"minYPSNR":29,"minSSIM":0.92,"minAudioSNR":16}
  ],
  "protect":[
    {"id":"title","fromFrame":28,"toFrame":80,"rect":[0.12,0.68,0.86,0.94],"minYPSNR":34}
  ]
}
~~~

Set even dimensions at or below your actual programme raster with exactly the same aspect ratio. The cutter isn't told it may crop, pad or stretch. Choose the target before encoding: CRF is the requested video encoder quality (lower usually means less loss and a larger file); `maxBytes` optionally caps each file. AAC uses `audioKbps` 128, 192, 256 or 320, default 192. `protect` takes up to three explicit normalized rectangles and half-open output frame spans. Put them over important titles, faces, or fine details instead of relying only on a full-frame score. The comparison uses the exact enclosing even-pixel rectangle on each rendition's target grid.

~~~sh
node tools/post/release-ladder.mjs --spec release.json --programme verified-programme --out ready-mp4s
~~~

Node, FFprobe, and FFmpeg built with libx264 and zscale/libzimg are required. The source must be a verified Reel Stitch SDR programme (matched local `programme-proof.json`, `programme.mov`, `programme.wav`, and `programme.vtt` when present). The readback independently checks the exact source decoded frame-list and PCM hashes. Outputs are full-duration progressive Rec.709 limited-range 8-bit 4:2:0. An sRGB source uses an explicit inverse IEC sRGB transfer into linear RGB and then the BT.709 opto-electronic transfer before raster/chroma conversion. It is not merely retagged, and no display OOTF, white-point change or artistic grade is assumed. The target comparison is against a lossless reference after the declared resize and color/chroma conversion, so its score measures compression distortion on that target grid, not the information discarded by resizing or 4:2:0.

## What the proof means

- Every actually decoded MP4 picture frame must be present at exactly the intended rational frame clock and must pass luma PSNR and SSIM thresholds. Each protected area has its own minimum luma PSNR on every requested frame. A good overall average cannot hide a bad frame in a protected title.
- Decoded AAC is checked against the exact standalone source PCM channel by channel at zero shift. Audio presentation must start at zero and end at the exact declared sample count, with continuous packets. The container's declared priming is checked. Decoder samples after the playable interval are recorded as tail padding and not compared as audible programme content. The SNR is a technical fidelity/alignment gate, not a listening preference or a true-peak measurement.
- A present caption sidecar is copied byte-for-byte, and actual packet timing, bounds, and cue count are reopened. It remains optional unless requested. This is not a transcript check, adaptive streaming ladder, subtitle burn-in, upload, or cross-device playback certification.

All requested renditions pass before the new output directory is created. If a checked frame, protected area, audio channel, digest, or actual file fails, change the relevant encoder choice or deliverable requirements and rerun. The command never overwrites an existing release. The receipt `release-proof.json` records source/output digests, exact clock evidence and the worst measured frame for each gate.

Tools: [official FFmpeg zscale/PSNR/SSIM filters](https://ffmpeg.org/ffmpeg-filters.html), [official MP4 muxer timing options](https://ffmpeg.org/ffmpeg-formats.html).
