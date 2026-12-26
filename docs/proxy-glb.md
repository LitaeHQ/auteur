# Open an Auteur proxy scene in a 3D editor

`tools/export/export-proxy-glb.mjs` writes an actual single-file glTF 2.0
proxy. It keeps authored boxes, pivots, colors, moving props and
perspective cameras editable instead of flattening them into an image
sequence. It uses no game assets or textures. This is a geometric
handoff to Blender or another compatible editor, not evidence that
anything looked that way in GTA.

## Export a moving crate and camera

Save `proxy-scene.json`:

```json
{
  "format":"auteur.proxy-scene/1",
  "name":"Parcel blocking",
  "assets":{
    "crate":{"min":[-0.5,-0.4,-0.3],"max":[0.5,0.4,0.3],"colour":"#e58145"}
  },
  "props":[{
    "id":"hero","asset":"crate",
    "keys":[
      {"atS":0,"pos":[0,0,1]},
      {"atS":1,"pos":[1,0,1],"rotDeg":[0,0,30]}
    ]
  }],
  "cameras":[{
    "id":"wide","fov":48,"aspect":1.7777778,
    "keys":[
      {"atS":0,"pos":[0,-6,2],"target":[0,0,1]},
      {"atS":1,"pos":[1,-5,2],"target":[1,0,1]}
    ]
  }]
}
```

```sh
node tools/export/export-proxy-glb.mjs --spec proxy-scene.json --out parcel.glb
```

In Blender use **File → Import → glTF 2.0**. Choose the `wide` camera
and select the imported `Authored proxy motion` animation in your
editing workflow. Import placement and which camera is active are
choices made by the recipient application, not encoded as cuts here.

## Preserve the authored coordinates

- Box bounds are local to the prop pivot, in metres. Props sharing an
  asset ID share one box mesh and keep separate transforms. Hex colors
  are converted from SDR sRGB codes to linear base colors. They are
  editable diffuse material inputs, not final-lit pixel values.
- Positions and `rotDeg` use the same metre and pitch/roll/yaw convention
  as other Auteur models. In glTF, world coordinates are
  `[x,z,-y]`, and the local lens is forward along `-Z`. The conversion
  retains handedness, radians for vertical `fov`, pivot offsets and valid
  triangle winding; the GLB holds little-endian 32-bit float data.
- Camera keys use a `target` and optional `rollDeg`, or explicit
  `rotDeg`. Supply rotation for a vertical aim. Each camera keeps one
  declared `fov`, `aspect`, `near` and `far`; lens changes or camera
  switches are not authored into GLB. The camera is aimed at the target
  at its keys only. Between keys it interpolates the orientation and
  position, not a continuously tracked target.
- Each track starts at 0 seconds. A single key is static. Two or more
  can use linear translation and shortest-arc rotation (`LINEAR`) or
  an explicit `STEP`. Use intermediate keys for a spin intended to
  go the long way. If two times round to one float32 value, the
  exporter rejects the keys rather than silently dropping a pose.
- Supply up to sixteen box assets, twenty-four props, eight cameras
  and four hundred keys, with up to 32 keys per track. The file is
  self-contained, references no external media, and refuses to replace
  an existing artifact.

In MCP, `proxyGlb.plan(spec)` builds the same offline representation in
memory and reports size and track counts. `proxyGlb.key(originalPlan,id,index)`
lets you inspect one key in the export coordinate system. For example,
sample `rig.at` or a modeled camera at chosen times, copy those actual
positions and rotations into the authored spec, and run the local CLI.
Clearance and visibility need separate tests before using a pose.

See the [Khronos glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)
for container and camera conventions. Run
`node --test tools/tests/proxy-glb.test.mjs` for direct geometry and
binary checks, the disconnected MCP rig-to-export path, and optional
headless Blender import. Those checks do not certify another editor,
capture, rendered appearance, or live game behavior.
