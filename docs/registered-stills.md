# Compare two stills after a controlled registration

A difference image is useless if the two shots are a couple of pixels
apart. This workflow aligns **off-target landmarks**, validates the
result on other marked points, and checks separate off-target pixel
controls before revealing the target difference. It works on actual
local PNG bytes, not on camera pose summaries. It does not identify a
prop, character, shadow or reflection.

## Align the stills before comparing them

Save two ordinary RGB8, non-interlaced PNG stills with the same color
encoding. Put them next to `comparison.json`:

```json
{
  "format":"auteur.registered-stills/1",
  "referenceFile":"reference.png",
  "candidateFile":"candidate.png",
  "alignment":{
    "size":[64,64],
    "target":[22,22,42,42],
    "controls":[[12,12,16,16]],
    "anchors":[
      {"id":"a","ref":[4,4],"take":[6,5],"use":"fit"},
      {"id":"b","ref":[56,4],"take":[58,5],"use":"fit"},
      {"id":"c","ref":[56,56],"take":[58,57],"use":"fit"},
      {"id":"d","ref":[4,56],"take":[6,57],"use":"fit"},
      {"id":"left","ref":[18,30],"take":[20,31],"use":"check"},
      {"id":"right","ref":[46,32],"take":[48,33],"use":"check"}
    ]
  }
}
```

```sh
node tools/post/compare-take-stills.mjs --spec comparison.json --out delta.png
```

That fixture describes a two-pixel rightward and one-pixel downward
shift in the candidate. Replace the illustrative landmarks with your
actual paired markings. The command needs local FFmpeg to decode the
two PNGs. It writes one target-sized PNG with changed pixels in amber,
unsupported pixels in blue, and the reference in subdued gray
elsewhere. It never writes to the original pair.

## Keep the control comparison honest

- Coordinate pairs are pixel-center indices in their own rasters.
  Rectangles use half-open `[left,top,right,bottom]` reference pixel
  bounds. Mark fixed points on the **same plane** as the intended
  comparison. Four or more distributed fit points support a bounded
  convex hull; at least two separate check points inside that hull
  must agree. Neither group can anchor on the target or its border.
- Default `mode:"similarity"` permits shift, in-plane rotation and
  isotropic scale. Choose `"affine"` explicitly only if modest
  perspective approximations are appropriate. The tool does not
  try multiple models to rescue a failed holdout, warp an occluding
  moving subject into agreement, or establish that a scene is planar.
  Large stretch, shear or reflection is refused. The supplied point
  error limits default to 0.5 px for fitting and 0.75 px for holdouts.
- Candidate pixels are sampled bilinearly at the matched coordinates.
  Support ends at the fitted landmark hull and readable raster; missing
  pixels are never counted as unchanged. `minCoverage` defaults to
  95% for each region. Use one to three non-overlapping off-target
  pixel controls separate from the target.
- Each supported pixel contributes at most one change, if any encoded
  channel differs by `threshold8` or more (12 by default). A control
  with over `maxControlFraction` changed pixels (2% by default)
  withholds the target comparison. In the CLI, unequal embedded PNG
  color tags also block. Equal tags do not establish matched exposure
  or independent source provenance. Two byte-identical decoded rasters
  are explicitly noted, not treated as proof of two fresh observations.
- The CLI accepts local non-interlaced RGB8 PNGs, not alpha, EXIF
  orientation or animation. Use `candidateSize` (otherwise the
  reference size) for a differently cropped still. Source paths are
  bounded to the spec directory. A blocked alignment or drifting
  control writes no diagnostic (exit 2). Invalid input and existing
  destination are errors; nothing is overwritten.

In MCP, `takeAlign.plan(alignment)` takes the same alignment object and
`takeAlign.compare(originalAlignment,referenceRGB8Base64,candidateRGB8Base64)`
takes matching **raw RGB24** rasters. These public calls do not read
local files, open cameras, or perform capture. See
[paired matte](paired-matte.md) for a separate experiment that isolates
an on/off pixel effect across four aligned frames.

Run `node --test tools/tests/take-align.test.mjs` for direct geometry
and subpixel tests, an independently decoded real heatmap, and the
public disconnected MCP path. No video continuity, semantic visibility,
captured timing, alignment of a 3D scene, or live game result is implied.
