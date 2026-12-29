# Export a fitted radial lens as OpenEXR STMaps

When compositing a clean plate or overlay into a distorted shot, undistort the
plate, work in ideal camera coordinates, then redistort the composite. Do not
treat the two directions as interchangeable: each is a **destination-to-source
lookup**, not a displacement or a pixel push.

This exporter directly reuses the radial profile, known camera intrinsics and
held-out marks from [lensWarp.fit](lens-warp.md). It does not fit a second lens
model. It accepts known projections and measured correspondences, not an
untagged image or sensor that it attempts to recognize.

| Map | Destination coordinate | Samples |
| --- | --- | --- |
| `undistort` | Ideal image | Distorted source plate |
| `redistort` | Distorted image | Ideal source image |

## Local interchange

Save a UTF-8 JSON object containing the input to `lensWarp.fit` as
`calibration`. This is the original `views` and `marks`
data, **not** an exported model or a previously returned report. Set
`format` to `"auteur.lens-stmap/1"` and `viewId` to
an original name in `calibration.views`. For example, the
[lens-warp recipe](lens-warp.md) uses the view ID `stage`.

```sh
node tools/export/export-lens-stmap.mjs --spec lens.json --mode undistort --out shot-undistort.exr
node tools/export/export-lens-stmap.mjs --spec lens.json --mode redistort --out shot-redistort.exr
```

Read the maps as **raw data**, not display color. Use R/G as UV in the
compositor's STMap node, with a matching full-frame format and no auto-resize,
color transform, or vertical flip. Feed B into a separate mask/comparison to
make the coverage decision explicit. The maps are full-resolution,
uncompressed, 32-bit float RGB OpenEXR scanline files, limited to 4,096 pixels
per side and 8,847,360 texels. They are data files, not recolored footage and
not proof that a crop or composite looks right.

- R = source `x / width`; G = `1 - y / height`. Coordinates are
  **image-edge UV**, normalized from lower left. For each output texel
  `(x,y)` in top-left integer indices, the lens is evaluated at
  `(x+0.5,y+0.5)`. An identity profile therefore maps each texel to that
  same pixel center.
- B = 1 for an in-source location at or inside the witnessed radius of the
  original fit. B = 0.5 for an in-source location beyond that radius: mathematically
  modeled but not witnessed there. B = 0 if outside usable source sample
  centers or if no inverse is supported. A modeled out-of-source coordinate
  preserves its out-of-bounds UV; unsupported inverse samples use (-1,-1).
  Mask B = 0 **before** claiming coverage; set B = 0.5 aside when only
  independently supported radii are acceptable. A corner cannot be recovered
  just by stretching the edge pixels.
- The converter refits and checks the **original** marked calibration; if it is
  blocked, there is no file. Filenames are exclusive-create, never overwritten.
  The JSON receipt provides dimensions, model, count in every coverage class,
  worst held-out error, bytes, and SHA-256.

From a pure Auteur MCP session, sample up to 32 ideal or distorted output edge
coordinates, e.g.:

```js
const p = lensWarp.fit(calibration);
return p.state === "fitted"
  ? lensWarp.sampleST(p, calibration.views.stage, "undistort", [[500.5, 500.5]])
  : p;
```

This is limited to the supported radial-only model and original calibration
assumptions (known projection, square pixels, stable lens, known principal
point). Tangential distortion, crop anamorphism, rolling shutter,
chromatic-aberration models and real footage alignment were not assessed.
Independent FFmpeg decode verifies the actual floating-point channels,
directions and corner marking, not Nuke or a specific compositor configuration.

References: [OpenEXR scanline file layout](https://openexr.com/en/latest/OpenEXRFileLayout.html),
[Foundry STMap coordinate convention](https://learn.foundry.com/nuke/15.1v4/content/reference_guide/transform_nodes/stmap.html).
