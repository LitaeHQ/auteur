# Witness a packed material in a controlled software swatch

A GLB can open successfully and still bind the wrong map to roughness,
flip the tangent Y normal, or interpret data bytes as sRGB. Material
Witness re-opens the **actual supplied Texture Pack GLB**, checks
independently authored source texels, and compares its software response
to separate known reference PNGs. It does not apply or re-export a game
material. [Texture Pack](texture-pack.md) makes the swatch; this desk
checks the asset after packing.

Ask MCP help for “verify the supplied packed GLB material and check the
normal map and roughness lighting response against these witnesses.”
Open `materialWitness.schema()` and keep the original binaries.

## Prepare independent references

1. Supply actual GLB base64 bytes and original SHA-256. Supported input is
   one canonical opaque Texture Pack swatch material with embedded RGB8
   PNGs, a standard clamp sampler and fixed TEXCOORD_0. There are no
   external URIs, material extensions, changes to geometry, animated
   maps, transmission or unsupported color metadata. Albedo must be
   explicitly sRGB; ORM and tangent normal data stay untagged/linear.
   AO binds the same packed image, using R for occlusion, G for roughness
   and B for metalness. Exported EXR is an image of the diagnostic swatch,
   not a rewritten GLB or another packed texture asset.
   [Khronos glTF metallic roughness and normal texture specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html).
2. Supply exact, non-collinear texel witnesses from the **original**
   look/source project, not by reading the same GLB to make supposed
   ground truth. Provide base RGB, ORM and actual expected **packed**
   tangent normal RGB bytes where a normal map is bound. For sources
   authored with green-down, the verified packaged normal should already
   have green-up. A tangent-space `+Y` light is not a request for the
   image row-down axis. Missing normal and AO maps use explicitly
   documented defaults, not inferred details.
3. Render independent references at native map size under the same known
   reference kernel, directions, irradiance, ambient color and preview
   exposure. The brief needs a diffuse ambient-only AO witness and two
   directional-only witnesses from opposing tangent `+Y/-Y` directions.
   A separate grazing/highlight reference helps expose roughness/metal
   swaps. Each reference is an actual separate opaque sRGB8 PNG with its
   own byte SHA plus protected pixel marks. Don't use screenshots,
   automatic exposure, unknown tonemappers, photos, or rerender the
   original **candidate GLB** and call that independent evidence.

The kernel named `ggx-height-correlated-ao-reference-v1` is a bounded
forward software diagnostic. It decodes packed albedo to linear sRGB,
reads linear numerical ORM and tangent normal, and normalizes the
resulting positive-Z tangent vector. Lights and view are unit vectors in
the same outgoing authored tangent basis. It uses a fixed GGX/Schlick
direct response with height-correlated visibility, roughness floor .07
for the diagnostic only, and the metallic mixing described in the glTF
BRDF appendix. The explicit ambient approximation is
`ambientRGB × albedo × (1 − metallic) × effectiveAO`. AO is not
multiplied into the direct contribution. The inputs aren't a measured
physical BRDF or real light intensities; engine implementations can
legitimately differ.
[Khronos glTF material BRDF appendix](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#appendix-b-brdf-implementation).

```js
const p = materialWitness.plan({
  format:'auteur.material-witness/1', kernel:'ggx-height-correlated-ao-reference-v1',
  title:'Ticket gate enamel', size:[128,96],
  source:{glb:actualBinaryGlbBase64,sha256:originalGlbDigest},
  // {id,at:[x,y],base:[R,G,B],orm:[AO,Rough,Metal],normal?:[X,Y,Z]}.
  mapWitnesses:originalMaterialAuthorSamples,
  // {id,light,view,irradiance,ambient,exposure,reference:{png OR image,sha256},
  //  marks:[{id,at:[x,y],expected:[R,G,B]}]}.
  rigs:independentNativeSoftwareRigs,
});
return {p,plus:materialWitness.inspect(p,'tangentPlus'),
  preview:materialWitness.render(p,'tangentPlus')};
```

## Read or transfer the result

- `inspect` names the first genuinely changed reference pixel, map/rig
  witnesses and clipped preview count. A failed view may have a better
  **counterfactual** such as inverting green, trading G/B, treating ORM
  as display-coded, or applying AO to direct light. Those are diagnostic
  explanations, not a chosen substitute, proof of root cause, or an edit.
- `render` attaches a true sRGB8 swatch of the original packed map
  under the specified conditions. Preview exposure is explicit and
  excessive clipping fails the proof rather than concealing a
  highlight mismatch. Failed proof may still display that swatch as
  **diagnostic-only**, but its EXR and verified handoff remain blocked.
- `linearPage` transfers an actual float32 RGB uncompressed OpenEXR with
  linear sRGB primaries before preview exposure or final code clipping.
  Decode the base64 pages and concatenate until `next:null`; check
  the returned SHA-256. `handoff` binds those bytes, preview bytes,
  originals and independent witnesses. `wirePage` transfers exact proof
  JSON, and `check(original,artifact)` recalculates from actual supplied
  originals, not assumptions about a successful import.

No arbitrary scene geometry, display calibration, in-game settings,
color grading, live tests, rights, or install decisions are inferred.
