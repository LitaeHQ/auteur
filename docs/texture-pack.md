# Texture Pack: hand off an editable, textured PBR swatch

Use this when an offline material library supplies separate maps and you want one reusable glTF material in Blender or another glTF reader. Texture Pack converts the albedo transfer, packs the scalar channels, and resolves tangent-normal handedness. It does not pretend a flat color, game material name, or screenshot is a texture map. Game material replacement, relighting, UV fitting, and rendered appearance are separate.

1. Prepare matching 4–2048 pixel, non-interlaced PNG maps on **one already-registered upper-left-origin UV raster**. Base color and optional normals must be opaque RGB8/RGB16. Roughness, optional metalness, and optional ambient occlusion must be 8/16-bit grayscale. Source formats with alpha, palettes, orientation, conflicting gamma/profile, wide-gamut or PQ/HLG tags, animation, or auxiliary precision metadata are refused rather than silently interpreted.
2. Describe the source and freeze its identity. Hash the original file bytes (for example with `sha256sum`, or PowerShell `Get-FileHash -Algorithm SHA256` and use lowercase). Choose `transfer:"srgb"` for real sRGB codes, or `"linear"` for linear Rec.709/sRGB primaries. Untagged PNGs rely on the declaration; a gamma-only approximate sRGB declaration is not enough. For data maps linear means numerical codes, not sRGB-decoded luminance. Explicitly label gloss inputs `packing:"glossiness"` and Y-down tangent normals `green:"down"` for conversion. Write `"roughness"` and `"up"` for already-compatible maps.
3. Before packing, get expected values for at least three spatially separated, non-collinear swatches from your texture authoring project. Specify their integer pixel coordinates in `at` as `[x,y]` from the upper left. Values are **expected final** opaque sRGB8 RGB, ORM8 and, when there is a normal map, a unit XYZ tangent normal with positive Z after conversion. Choose asymmetric values/positions, including a slope with a known green sign. Identical all-white samples cannot catch a flip or channel swap. No tool can infer identity from labels alone.
4. Ask a fresh MCP agent for `texturePack.plan`. The real MCP call checks the plan and never accesses files or the game; it cannot report which textures actually decoded. Create the local JSON manifest `{"plan": <the original input to texturePack.plan>, "files": {...}}` and run the exporter. It refuses to overwrite an existing destination.

~~~sh
node tools/export/export-texture-pack.mjs --spec material.json --out panel.glb
~~~

`plan` contains `format:"auteur.texture-pack/1"`, `name`, `width`, `height`, `maps` and `witnesses`. Here is the logical shape of `maps` and `files` (replace the digest placeholders with the actual 64 lowercase hex characters):

~~~json
{
  "maps": {
    "baseColor": {"transfer":"srgb", "sha256":"BASE_DIGEST"},
    "roughness": {"packing":"glossiness", "sha256":"GLOSS_DIGEST"},
    "metallic": {"sha256":"METAL_DIGEST"},
    "occlusion": {"sha256":"OCCLUSION_DIGEST"},
    "normal": {"green":"down", "sha256":"NORMAL_DIGEST"}
  },
  "files": {
    "baseColor":"maps/albedo.png",
    "roughness":"maps/gloss.png",
    "metallic":"maps/metals.png",
    "occlusion":"maps/ao.png",
    "normal":"maps/tangent.png"
  }
}
~~~

For example, one `witnesses` entry is `{"at":[23,19],"baseColor":[137,188,255],"orm":[93,32,150],"normal":[0.3,0.4,0.866025403784439]}`. Tolerances are fixed at one byte per color/data channel and one degree per supplied normal witness. The normal must be local tangent-space (not a world-direction color). The packer checks every source normal for positive Z and near-unit norm, normalizes before quantizing, and reports the worst angular loss introduced by RGB8. Flat normals may use 127 or 128 in a zero-axis channel because eight bits cannot encode exact zero under the glTF signed mapping.

Omit both map and file for channels you don't have. Omitted ambient occlusion is white (and the occlusion binding is left off) and omitted metalness is zero. Omit normal vectors in the witnesses if there is no normal input. These defaults are **not** estimates.

The resulting file contains one UV-mapped plane and a core glTF 2.0 material. It embeds separate PNGs: explicitly tagged opaque sRGB base color, linear R=occlusion / G=roughness / B=metalness, and optional linear positive-Z +Y tangent normal. AO and metallic-roughness share the same packed image. Import the swatch and assign its material to geometry only after confirming its UV map fits the authored map stack. Review actual lighting and preview renders independently. [Khronos glTF 2.0 material and image conventions](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#materials).

A successful JSON report identifies the exact input and output SHA256 values and the checked witness count. A witness mismatch returns a blocked report, exit 2, and no GLB, with exactly which values failed. Other invalid input returns exit 1 and writes no GLB. The receipt proves bounded decoding, transformations and the stated witnesses. It does not authenticate the provenance of those witnesses or claim correct alignment, surface appearance, material equivalence, or a live game edit.
