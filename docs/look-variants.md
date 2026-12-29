# Export per-instance PBR look variants in an editable GLB

Use this for an offline A/B of an authored Auteur proxy: change one hero panel
to pink glass while its initially identical control stays unchanged. It can
also carry emissive or clearcoat looks. It does not import real GTA materials,
perform a live palette edit, or confirm that glass looks right in a render.

## Author a simple comparison

Use an existing [proxyGlb scene](proxy-glb.md) as `scene` in a new
JSON spec. The scene must contain explicitly named box instances.

```js
const looks = {
  format: "auteur.look-variants/1",
  scene,
  protect: ["control"],
  profiles: [
    {
      id: "rose", colour: "#cc347e", roughness: 0.18,
      glass: {
        transmission: 0.94, ior: 1.48,
        volume: {
          thicknessM: 0.025,
          attenuationColour: "#ffd9ed",
          attenuationDistanceM: 0.3
        }
      }
    },
    {
      id: "amber", colour: "#8a4d16", roughness: 0.24, metallic: 0.3,
      emission: {colour: "#ffaa33", strength: 2.4},
      clearcoat: {factor: 0.62, roughness: 0.16}
    }
  ],
  variants: [
    {id: "pink", name: "Pink glass", bind: {hero: "rose"}},
    {id: "signalOn", name: "Amber signal", bind: {signal: "amber"}}
  ]
};
const p = lookVariants.plan(looks);
return lookVariants.inspect(p, "pink");
```

The library adds a reserved **Baseline** variant. A variant maps a *prop
instance ID* to a material, not the original shared asset ID. The exporter
keeps shared geometry and binary animation data byte-identical; it splits
only the mesh/material mappings that need different complete variant
assignments. A prop can therefore still share positions/normals/index
accessors with its control without sharing the control's material changes.

`protect` is an explicit deny-list of props that must not receive any
variant assignment. A variant does not inherit from the previously selected
variant. It includes explicit baseline fallback for every affected prop that it
doesn't change, so selecting “Amber signal” after “Pink glass” restores the hero
to its original material. Never interpret a protected prop as measured
unchanged pixels; different light interactions could change how it appears.

## Open in a renderer

Save the original `looks` as JSON:

```sh
# Original material by default; editable variant library.
node tools/export/export-look-variants.mjs --spec looks.json --out look-review.glb

# Directly select a fixed candidate for importers without the variants UI.
node tools/export/export-look-variants.mjs --spec looks.json --out rose-review.glb --variant pink
```

Import the library GLB in a viewer supporting
[KHR_materials_variants](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_materials_variants).
In Blender's glTF Variants panel, select a named look and display the variant.
A reader that ignores variants still sees the original authored materials.
A fixed GLB omits material variant mappings; it still needs support for
the active material's optical extensions to show transmission or emission.
Exporting `--variant baseline` reproduces the original proxy GLB bytes.
The CLI never overwrites an existing file.

## Material semantics and evidence

- Hex values are supplied sRGB colors and converted to linear glTF factors.
  Roughness and metallic factors are explicit linear scalars in 0–1.
- Glass uses [KHR_materials_transmission](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_materials_transmission)
  and IOR, not reduced coverage alpha. In this model, coverage stays opaque
  and transmissive materials must be dielectric. Optional volume uses
  metric thickness plus attenuation distance/color. A thickness larger than
  an attached box's smallest local dimension is refused; this is a proxy
  guard, not a physical thickness measurement.
- Emissive strength and clearcoat are optional PBR extensions. No texture
  maps, material layering graphs, displacement, lens calibration or scene
  lighting match are inferred. Transparency, reflections and emissive
  brightness still depend on renderer and lighting.
- Tests independently import a real GLB in Blender, switch between pink,
  amber and baseline, read the imported shader parameters, and check the
  control keeps its original material. This is importer/material state
  evidence, **not** evidence about a game's material or final rendered light.
