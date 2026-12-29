# Witnessed Screen Playback

Insert timed artwork into an actual supplied filmed monitor while the
physical screen changes perspective and somebody passes in front of it.
Each **native source frame** has a separate move/fit/protection decision.
An attractive image is not the acceptance test: independently recorded
bezel marks, real foreground colors and declared artwork samples must all
remain consistent. Failure on one frame blocks delivery of the entire shot.

## Prepare the original and the artwork separately

1. Set the exact original/native rational frame rate and publish every
   consecutive source frame in your selected half-open range. Supply
   undecorated full-size opaque SDR PNGs, not contact sheets or a thumbs-up
   frame chosen after reviewing the edit.
2. On the planar practical display, use four distinct compact color marks
   at its physical corners **in artwork top-left, top-right, bottom-right,
   bottom-left order**, and 2–6 other independently placed colored marks on
   the bezel. Declare each bezel point's full screen UV and preserve it
   outside the active insert rectangle. Source pixels are recorded through
   the screen motion; a single copied fit is not a native take.
3. Declare the active UV rectangle inside the display, and distinct old
   screen and foreground reference colors. Supply a binary 0/255 full-raster
   source mask on each original to hold out any foreground. 255 never
   changes. An actual, recognizable foreground pixel in the interior
   whose mask omitted it is a hard failure. Unknown source colors are
   always preserved; too much unknown content or too much masking of
   recognizable open screen is also a refusal.
4. Supply separate, opaque SDR artwork frames and 2–8 known local-UV/color
   probes per artwork sample. Probes must match the actual decoded art, not
   just its file label. In the actual composite, a visible probe must
   project to touched original screen pixels and reproduce the expected
   code value; a point hidden by independently seen and protected
   foreground is explicitly occluded, not counted as passed. Declare
   recognizable color/tolerance from the controls, not post hoc from a
   pleasing result.
5. Declare `hold` or `native` cues. A hold uses one exact artwork sample.
   Native playback takes one artwork sample per source frame at the
   **same exact rational** rate. Cue windows cover the source once and in
   order; no unannounced skips, padding, crossfades, time warp or missing
   artwork.

## Local file setup

Use `format:"auteur.screen-playback-brief/1"`. This example shows row and
cue structure; use all four corners, several actual frames and their
complete probe sets in a real brief.

```json
{
  "format":"auteur.screen-playback-brief/1",
  "source":{
    "size":[128,84],"rate":[24000,1001],
    "frames":[{"sourceFrame":410,"pngFile":"native/410.png","protectFile":"native/410.mask8"}]
  },
  "art":{
    "size":[48,32],"rate":[24000,1001],
    "frames":[{"artFrame":50,"pngFile":"art/50.png","probes":[
      {"id":"logo","uv":[0.21,0.23],"rgb":[230,193,39],"tolerance8":2}
    ]}]
  },
  "corners":[{"id":"nw","rgb":[249,25,43]}],
  "bezel":[{"id":"top","rgb":[28,226,223],"uv":[0.50,0.057]}],
  "activeUV":[0.13,0.14,0.87,0.86],
  "cues":[{"id":"hold_logo","startFrame":410,"exclusiveEnd":412,"artStartFrame":50,"mode":"hold"}],
  "signatures":{"oldScreen":[[31,83,104]],"foreground":[[184,60,37],[139,38,25]],"tolerance8":3},
  "limits":{"minForegroundPx":20,"minVisibleProbes":2,"maxWitnessPx":0.8}
}
```

```sh
node tools/export/export-screen-playback.mjs --spec inputs.json --out NEW_review --frame 413
```

The optional frame argument selects exact original/insert/support PNGs;
omit it to inspect the first refused or first supplied frame. Local file
references are explicit regular PNGs and raw `.mask8` files under the
specification directory. The CLI uses FFmpeg and ffprobe. It refuses to
overwrite an output directory. Exit 0 means the whole shot was rendered and
independently decoded; 1 means a checked refusal without a movie; 2 means
malformed inputs, unavailable encoding tools, or invalid output setup.

Successful output contains a lossless PNG/RGB24 QuickTime movie with one
decoded frame at each input frame rate tick, no sound, resampling, or
retiming. Exact rational clock checks and byte-for-byte re-decode validation
are required; the MOV starts at local zero and
`native-frame-map.json` links those display samples to the actual source
and artwork frame IDs, digests and cues. A refusal keeps original diagnostic
PNG and report, not a secretly incomplete partial movie.

## MCP without file access

Use `png` (or `rgb8`) canonical base64 for each raster and `protect8` base64
for the exact binary source mask, instead of local file names. Frames:
2–24 originals, 1–24 artwork samples. Viewports 16–480 pixels per side,
artwork 8–480 pixels per side, either at most 76,800 pixels. Keep profile
and pixel aspect fixed and prepare rectilinear SDR stills first.

```js
const p = screenPlayback.plan(spec);
if (!p.clock) return p;
const nativeFrame = p.failedFrames[0] ?? p.clock.firstFrame;
const f = screenPlayback.frame(p,nativeFrame);
const pack = screenPlayback.handoff(p);
return { state:p.state, reason:f.reason, nativeFrame, images:f.images,
  handoff:pack.state };
```

Use the earlier trusted `renderKey` in a later `spec.expectedKey` to replay the
frozen original/art files, masks, timing, markers and thresholds. Displaying
a saved JSON handoff does not rerun the check. `attach:false` inspects a
specific frame without its PNG diagnostics. The composite uses existing
premultiplied-linear/pixel sampling on an **opaque** artwork plate; it does
not estimate optical blur, rolling shutter, motion between source frames,
soft or transparent foreground, material reflections, exposure profiles,
identity, provenance, film continuity, or game behavior.

The complete fixture runs with `node --test tools/tests/screen-playback.test.mjs`.
