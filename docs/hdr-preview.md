# Make a technical SDR review still from PQ HDR

Use this to give a collaborator a tagged SDR still from a known HDR capture or
render. It holds a chosen diffuse-white anchor, compresses highlights, and
reports gamut compression and above-peak samples. It is not a creative grade,
an HDR monitor calibration, or a recommendation for in-game HDR sliders.

## Convert a tagged file

The input must be **opaque, full-range BT.2100 PQ RGB in BT.2020**, stored as a
non-interlaced 16-bit RGB PNG with PNG `cICP` bytes **9, 16, 0, 1**
before its IDAT data. Untagged, HLG, 8-bit, RGB with alpha, animated PNGs,
orientation metadata, and competing color profiles/tags are refused. Do not
retag an unknown file to force import. The converter reads the tag; it cannot
authenticate how the samples were made. Source mastering/light-level metadata
does not override the explicit values below.

Save a JSON configuration:

```json
{
  "format": "auteur.hdr-preview/1",
  "peakNits": 1000,
  "diffuseNits": 203,
  "sdrDiffuseNits": 72,
  "maxAbovePeakPercent": 0
}
```

```sh
node tools/export/export-hdr-preview.mjs --in tagged-pq.png --spec preview.json --out sdr-preview.png
```

The example maps 203-nit HDR diffuse white to 72 nits in a **100-nit
reference sRGB viewing condition**. That does not set the brightness of a
particular screen. Choose domain anchors from the authored/captured master, not
from display OSD preferences. Output is a same-size, color-tagged sRGB 16-bit RGB
PNG. It does not overwrite existing files and it copies no source metadata.
Up to 4,096 pixels per side and 8,847,360 total texels are supported.

The JSON receipt includes source/output SHA-256, maximum input **luminance**
and separately maximum decoded **RGB component**, mean reference output
luminance, affected gamut pixels, and above-peak counts. It refuses to write if
the above-peak fraction exceeds the explicit budget (default zero). To avoid
calling a rounded nominal peak an error, the threshold is one PQ16 code above
the declared peak. When you allow over-peak pixels, those samples still map to
the ceiling; the count is evidence of sacrificed detail, not permission to
claim an unclipped preview. Note that a colored pixel can have a component
above the declared peak while its luminance stays below it.

## Inspect without opening media

```js
const p = hdrPreview.plan({
  format: "auteur.hdr-preview/1",
  peakNits: 1000, diffuseNits: 203, sdrDiffuseNits: 72
});
return hdrPreview.swatches(p, [[0, 0, 0], [38055, 38055, 38055], [49271, 0, 0]]);
```

The output reports modeled luminance, encoded sRGB RGB16 codes, gamut chroma
scale and above-peak status from the original same-run transform receipt. It
does not accept image bytes or use the game connection.

## What the transform does

1. Apply the absolute PQ EOTF to each BT.2020 RGB channel. Use the BT.2020
   luminance weights in linear light.
2. Scale luminance linearly up to the diffuse anchor. Fit a continuous,
   concave rational shoulder from diffuse white to declared peak. The
   first derivative at the diffuse anchor matches the low segment. Reject
   contradictory anchors rather than inventing another tone curve.
3. Convert linear BT.2020 RGB to linear sRGB at shared D65. If necessary,
   reduce chroma along a single line toward the luminance-neutral point until
   RGB is in gamut. This preserves post-tone-map luminance and linear-RGB hue
   direction, not perceptual hue or the exact appearance of wide-gamut colors.
4. Quantize with the sRGB transfer and tag the actual output PNG as sRGB.

This is a fixed per-pixel transform for a still. No adaptive or spatial
grading, HDR10+ dynamic metadata, alternate transfer functions, video, audio,
or display validation. Independent FFmpeg/FFprobe tests check the actual file's
decoded samples and encoding, not any display panel. See
[ITU-R BT.2100](https://www.itu.int/rec/R-REC-BT.2100/en),
[W3C PQ signaling for PNG](https://www.w3.org/TR/png-hdr-pq/Overview.html), and
[W3C RGB conversion reference](https://www.w3.org/TR/css-color/).
