# Stereo Finish: bounded finishing of an actual left/right video pair

Use Stereo Finish on two already synchronized, progressive local stereo eye clips. It estimates a small **vertical** correction from real decoded colored fiducials, applies an explicitly authored convergence ramp, and exports a real **full-width, left-then-right** lossless side-by-side MOV. It does not choose a camera baseline, infer depth from ordinary scene pixels, reconstruct a large calibration error, correct rolling shutter, or claim that a particular display or viewer can fuse the result comfortably.

It complements `stereoRig` (an authored camera model) and `stereoPlate` (dense depth from already calibrated stills plus withheld viewpoints). This is a different actual-video preflight and delivery; no camera is created, and no depth map is exported.

## Supply eye identity and independent marks

1. Supply two exact local `.mov` or `.mp4` eyes and pin each known SHA-256. Use the same dimensions, exact rational frame rate, frame count, full-range opaque RGB8 and SDR transfer. Choose `srgb` or `rec709` according to the supplied plates. Explicit incompatible color metadata, frame irregularity, bad hashes, duplicated eyes, or a size mismatch block. Matching file clocks are not proof that the original capture devices were synchronized.
2. Provide a common crop `[x,y,width,height]` within the source raster. All four crop corners are checked in both eyes **on every output frame** after the model. The program refuses to synthesize missing borders or silently change the crop. Each lossless output eye retains this exact pixel width; the side-by-side frame is twice that width.
3. Identify small, isolated, visible colored marks on the actual plates. Give each mark its RGB code and search box in each eye as `[x,y,width,height]` at the named source frame. Boxes are true search windows, not declared center positions. The local decoder detects connected pixel components under a bounded encoded-code distance. It refuses missing, multiple, clipped, oversized or incoherent marks. Use at least four differently colored training marks spread across both axes. Calibration marks can remain visible; this does not remove any pixels.
4. Reserve **disjoint marker IDs and colors** for validation. Each check frame needs at least one signed near disparity and one signed far disparity, with checks covering the start, interior, and finish. `disparity` means **left x minus right x**, in pixels per eye, after the authored convergence. For example, a known near mark might use `[5, 9]` and a far mark `[-9,-5]`; these are supplied target observations, not the program guessing depth or comfort. If your other tool uses the opposite disparity sign, translate it before supplying bounds. An eye reversal can preserve vertical alignment and still get blocked by these independent signed checks.
5. Declare `convergence` keys from the first to last frame; the output disparity is the original horizontal disparity minus the interpolated `px` value. Horizontal shifts are symmetric across the eyes. Tune on an appropriate actual display later if needed; this purely mathematical step is not a perceptual assessment.

Call `stereoFinish.plan` in Auteur MCP to check a candidate specification without reading media. Save the original plan input as `pair.json`, with the local video files relative to it:

~~~sh
node tools/post/stereo-finish.mjs --spec pair.json --out verified-stereo
~~~

Both clips must fit the bounded preview scope: up to six seconds and 192 frames, eye raster 64–480 pixels wide by 48–270 high; this first tool is for small stereo editorial previews, not a feature-length 4K master. Node, FFprobe, and FFmpeg are required.

## What you get

- `stereo-sbs.mov`: actual lossless tagged RGB PNG-in-MOV with exact rational timestamps. Set your review player to **full-width left/right side-by-side** explicitly; the file and proof do not claim automatic stereo display detection.
- `stereo-proof.json`: exact source and output digests, model coefficients, crop footprint, ordered eye slots, per-frame RGB digest list hash and measured held-out disparities for both the checked input and the actual independently reopened movie.

The fitted model only corrects a bounded vertical offset, mild vertical shear and slight vertical scale difference in the right eye. Subpixel motion uses bilinear interpolation of encoded RGB; it is not a radiometric reconstruction. Large errors, late drift, sign inversion, ambiguous markers, unsupported crop, or failed re-decode leave no output folder. Held-outs are direct checks of those marked locations on the supplied validation frames, **not** per-pixel proof, guaranteed temporal correspondence between unmeasured frames, or display safety. The programme has no audio and never alters the supplied originals.

Background on the difference between measured image offsets and viewing comfort: [ITU-R BT.2021-1, §4](https://www.itu.int/rec/R-REC-BT.2021-1-201502-W/en).
