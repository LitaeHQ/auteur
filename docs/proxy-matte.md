# Export a selectable object-ID and depth pass from scene proxies

Use this to give a compositor a practical **proxy** selection pass before there
is a real render. A foreground box hides the box behind it; an edge pixel can
contain both IDs at different sample coverage. The tool writes real float
OpenEXR with a Cryptomatte manifest so an editor can name the shell instead of
masking the entire bounding rectangle. It does not infer a mask from a game
image, inspect an installed add-on, or certify the shape of the real actor or set.

## Plan a pass

```js
const config = {
  format: "auteur.proxy-matte/1",
  size: [64, 48], samples: 2, ranks: 4,
  camera: {pos: [0, 0, 0], rotDeg: [0, 0, 0], verticalFov: 90},
  boxes: [
    {name: "Shell", center: [-0.4479166666666667, 3, 0], size: [1, 1, 1]},
    {name: "Wall", center: [0, 6, 0], size: [8, 1, 7]}
  ],
  witnesses: [{pixel: [32, 24], name: "Shell", coverage: [0.5, 0.5]}]
};
const p = proxyMatte.plan(config);
return p.state === "planned" ? proxyMatte.pixel(p, [[31, 24], [32, 24], [33, 24]]) : p;
```

This virtual pinhole camera faces +Y at zero rotation, with +X right and +Z up,
using the shared Auteur ZXY camera and box rotation convention. Box centers,
extents and camera distances are in metres. Pixel indices are integer
top-left. At the example's boundary their sampled shell coverage is 1, 0.5
and 0 from left to right. Optional witnesses check **modeled** name/coverage
bands; using a source frame as a control is a separate workflow.

Box names are case-sensitive stable identities, not filenames. Give pieces of
the same intended selection the same name. Distinct names that hash to one
32-bit value are refused; IDs are never silently merged. A labeled box wholly
hidden can be present in the manifest but contribute no visible samples.

## Interchange

Save the original config object as JSON:

```sh
node tools/export/export-proxy-matte.mjs --spec pass.json --out id-pass.exr
```

The file contains:

- `CryptoObject00`, `CryptoObject01`, etc. RGBA layers,
  each carrying two ID/coverage pairs. The ID bits are MurmurHash3/float32
  preserved bit-for-bit, and the EXR header embeds the name → ID manifest.
  Background is ID zero with its actual sampled weight. An unused rank has
  zero coverage.
- A top-level false-color **premultiplied preview** RGBA (not footage).
  The separate `Z` channel is the nearest occupied sample's positive
  camera-axis depth, not ray distance. Zero is the background sentinel.
  For fractional silhouettes Z is a nearest-sample hint, not a deep image
  or a substitute for the Cryptomatte coverage.
- A JSON receipt on stdout with model evidence status, coverage totals, hash,
  bounds, and lack of real-image verification.

Read the Cryptomatte channels as data. Do **not** color transform, normalize,
resize, filter or half-float-convert the encoded IDs. In an EXR-aware
compositor select the `CryptoObject` layer, then pick the exact shell
name. Extra layers carry the next ranks when a subpixel sees multiple labels.

The pass uses a deterministic box filter with 1, 2 or 4 samples per axis and
2, 4, 6 or 8 ranks; background can occupy a rank at an edge. A coplanar
nearest-hit tie between distinct names or a pixel demanding more ranks causes
an export failure rather than a made-up mask or silent coverage loss. A box
straddling the near plane also blocks the plan. No transparency, beauty pass,
lens warp, animation blur, physically correct meshes, or captured depth is
modeled. The raster is capped at 1,024 pixels per side and a bounded ray budget.

The tests exercise the local EXR reader channels and object selection
independently when the corresponding FFmpeg/Blender tools are available. See
[Psyop's open Cryptomatte specification](https://github.com/Psyop/Cryptomatte/tree/master/specification),
[OpenEXR scanline format](https://openexr.com/en/latest/OpenEXRFileLayout.html),
and [Blender's Cryptomatte image input](https://docs.blender.org/manual/en/4.5/compositing/types/mask/cryptomatte.html).
