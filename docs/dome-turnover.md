# Dome Turnover: an actual HDR environment from verified faces

Use Dome Turnover to move a lit set into an IBL or background handoff when you already have six **same-center, same-exposure, same-time** overscanned perspective plates and separate known-camera perspective reference plates. It produces an actual scene-linear floating-point OpenEXR environment, with typed projection and primaries metadata. It tests original overlapping source pixels before it blends anything and uses different reference views to challenge the assembled and independently reopened sphere.

This is not a capture tool, a camera or parallax solve, tone mapping, or a method for filling missing sky. [Pano Scout](pano-scout.md) is a preview of authored proxy geometry and has a different sampling convention. Dome Turnover is for actual supplied image pixels and follows the OpenEXR convention below.

## Prepare the real source plates

1. Place the single optical center at the intended environment origin. Keep exposure, RGB space, lens model, scene state and time fixed. Supply six rectilinear square views with the same horizontal and vertical FOV between 100° and 118° so their actual rays overlap. Don't point two viewpoints from different physical positions at the same object. The tool does not fit camera yaw, stitch parallax, remove a tripod or object, exposure match, or recover cropped pixels.
2. Use centered, zero-origin, full-resolution scanline **RGB HALF or FLOAT OpenEXR**, linear Rec.709/sRGB primaries with D65 white. All six faces must share their exact declared raster. Independently authored witness views can be rectangular. The B/G/R values must be finite and within [0,65504]; no negative color, alpha, tiled multipart layout, flat latitude-longitude input, shifted crop windows, or Y/chroma packing. Existing chromaticities must agree. For sources without a tag, the manifest's color declaration is the only basis for treating them as Rec.709; that is reported, not inferred from the image.
3. Orient the source films as follows. "Image up" means top of the raster, not another look-at target.

| Face | Optical forward | Image right | Image up |
|---|---|---|---|
| front | +Y | +X | +Z |
| right | +X | −Y | +Z |
| back | −Y | −X | +Z |
| left | −X | +Y | +Z |
| up | +Z | +X | −Y |
| down | −Z | +X | +Y |

4. Render or otherwise obtain 3–8 **independent rectilinear reference plates**, not crops made from this output. Give their known camera orientations and horizontal FOV. In this manifest, positive yaw turns from +Y toward +X; positive pitch aims up; positive roll rotates image-right toward image-up. Each needs actual pixels from at least two major cube faces, and together they must cover all six faces with enough samples and changing luminance. Unvarying flat color or repeated identities don't certify direction. Use above/below diagonal views and include any lighting feature that particularly matters in the handoff.
5. Pin source digests as lowercase SHA-256. Paths are relative to the manifest and must stay within its actual directory. Keep a distinct original of the witnesses. The tool can enforce distinct bytes and identities, not authenticate how a purported independent reference was produced.

```json
{
  "format":"auteur.dome-turnover/1",
  "title":"Night arrival",
  "color":"linear-rec709",
  "faceSize":192,
  "faceFovDeg":108,
  "outputWidth":512,
  "faces":{
    "front":{"file":"faces/front.exr","sha256":"<front SHA-256>"},
    "right":{"file":"faces/right.exr","sha256":"<right SHA-256>"},
    "back":{"file":"faces/back.exr","sha256":"<back SHA-256>"},
    "left":{"file":"faces/left.exr","sha256":"<left SHA-256>"},
    "up":{"file":"faces/up.exr","sha256":"<up SHA-256>"},
    "down":{"file":"faces/down.exr","sha256":"<down SHA-256>"}
  },
  "witnesses":[
    {"id":"frontUp","file":"checks/front-up.exr","sha256":"<SHA-256>","view":{"yawDeg":30,"pitchDeg":29,"fovDeg":84,"raster":[128,90]}},
    {"id":"rearUp","file":"checks/rear-up.exr","sha256":"<SHA-256>","view":{"yawDeg":210,"pitchDeg":29,"fovDeg":84,"raster":[128,90]}},
    {"id":"leftDown","file":"checks/left-down.exr","sha256":"<SHA-256>","view":{"yawDeg":300,"pitchDeg":-28,"fovDeg":84,"raster":[128,90]}},
    {"id":"rightDown","file":"checks/right-down.exr","sha256":"<SHA-256>","view":{"yawDeg":125,"pitchDeg":-28,"fovDeg":84,"raster":[128,90]}}
  ]
}
```

```sh
node tools/post/dome-turnover.mjs --spec dome.json --out fresh-probe-directory
```

Use public MCP `domeTurnover.plan(manifest)` first if you need to check input bounds and orientation conventions. It has no file access and makes no media verification claim. The local command writes a fresh result only after all gates pass.

## Open the output with its orientation intact

`dome.exr` is a standard 2:1, scanline FLOAT RGB [OpenEXR latitude-longitude environment](https://openexr.com/en/rb-3.1/ReadingAndWritingImageFiles.html#environment-maps). The typed `envmap` attribute is lat-long; longitude runs from +180° at the left toward −180° at the right. First/last rows represent the north/south poles and the rear seam columns agree exactly. Preserved linear HDR values aren't clipped to SDR. Your DCC world/node may have different axes: the explicit transform for this artifact is **OpenEXR XYZ = Auteur [-X,+Z,+Y]** (Auteur +Y front, +Z up). This is a rotation, not a reflection: for Auteur glTF coordinates [X,+Z,−Y], rotate directions 180° about glTF +Y to sample this environment. Apply that convention to look-at/reuse rather than stretching an arbitrary screenshot. It is not the orientation of Pano Scout's proxy atlas.

The report contains 12 measured source overlaps, a reopened float-byte digest, held-out rectilinear pixel comparisons and face support, exact artifact identity, and a solid-angle-weighted light summary. Diffuse integrals are relative decoded radiance times a cosine weight, not calibrated lux. The whole partial render is discarded if a required seam lacks overlap, the local color/geometry evidence disagrees, independent frames fail, or decoded output bytes differ. Those evidence failures exit 2 without an output folder; CLI/setup errors exit 1.

Source seams use sampled pixel comparisons before local feathering. Matching edges alone do not prove the face's interior; the separate witness check catches this failure. All comparisons use relative RGB difference with a .15 linear denominator floor. Set an optional bounded `gate` with `seamP95`, `seamWorst`, `witnessP95`, `witnessWorst` to tighten an acceptance contract. The defaults are .04/.12 and .055/.17 respectively. This is pixel evidence at the supplied views, not proof of every optical detail or physical units. Do not loosen a failed witness because its error happens to sit in shadows: check face rotation, pose, crop, exposure and witness independence instead.
