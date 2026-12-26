# Preview a checked set reset in an editable 3D scene

`setProxy` takes an authored [setLayout](set-layout.md) and optionally its
[setSwap](set-swap.md) reset. It connects those two tools to the existing
[proxyGlb exporter](proxy-glb.md). The result is editable boxes and animation
keys, not extracted GTA models, a video, a camera permission or a game action.

```js
const s = {
  anchors:{deck:{pos:[10,20,3],yawDeg:90}},
  assets:{rack:{model:"rack",source:"model",box:{min:[-.4,-.3,0],max:[.4,.3,1]}}},
  props:{
    left:{asset:"rack",anchor:"deck",offset:[-1,0,0]},
    right:{asset:"rack",anchor:"deck",offset:[1,0,0]}
  }
};
const options = {
  anchor:"deck", name:"Swap rehearsal",
  reset:{
    brief:{anchor:"deck",targets:{left:[1,0],right:[-1,0]},parking:{bay:[0,1.8]},
      floor:{min:[-2,-1],max:[2,2.5]}},
    speedMps:2, holdS:.5, turnaroundS:.5, reverse:true
  },
  cameras:[{id:"wide",pos:[15,20,5],target:[10,20,4],fov:48}]
};
const p = setProxy.plan(s,options);
if (p.state !== "planned") return p.reason;
const midpoint = setProxy.at(p,p.schedule[0].endS/2);
return {preview:p.encoding,moving:p.schedule[0].affected,midpoint:midpoint.roles};
```

The left stand passes through a bay before the right stand moves. Each hold is
explicit, so nothing drifts before its assigned turn. The optional reverse
returns the supplied proxy set to its first pose. If a box is supported by a
moving stand in the set layout, it receives the same displacement on the
same clock; the scene does not invent an attachment or simulate gravity.

## Save the editable GLB

Put the example `s` and `options` into a local JSON file as
`{"layout": {...}, "options": {...}}`. The standalone command refuses to
overwrite an output:

```sh
node tools/export/export-set-proxy.mjs --spec set-brief.json --out reset.glb
```

It uses the original proxy GLB encoder and reports the SHA-256 of the file.
Open the GLB in a compatible editor such as Blender to inspect the editable
box meshes, transforms, camera and timeline. `setProxy.spec(plan)` gives
the equivalent `auteur.proxy-scene/1` input for the existing
`tools/export/export-proxy-glb.mjs` workflow. Retrieve that input from the original
plan receipt in the same MCP run. Longer scenes may not fit in one MCP text
bubble; use the local command instead.

## Choose a frame, camera and timeline

- `anchor` is the exported stage origin and yaw. Poses are expressed
  relative to that anchor, even when the swap uses a different anchor.
  If provided, camera marks specify **world** `pos` and `target`,
  vertical `fov` and optional `aspect/near/far/rollDeg`. They become
  stationary perspective cameras; no cuts, tracking or lens effects are
  inferred. A vertical aim is refused rather than inventing a camera roll.
- Omit `reset` for static geometry. With a reset, provide its `brief`,
  optional `speedMps` (0.1–10), `holdS` (0–15), `turnaroundS` (0–15),
  and boolean `reverse`. The bridge rechecks both directions against
  the full supplied layout before encoding. The planned movement is
  linear, level and fixed heading. The motion times are made explicit
  in float32-compatible seconds. `setProxy.at` samples the supplied
  keys, not editor state, game ticks or captured pixels.
- The box dimensions include authored scale once and preserve each
  off-centre pivot. Mesh variants are reused per stock, scale and
  optional SDR hex color (`colours:{stockName:"#507ab2"}`). A model, an
  estimate and a placeholder remain distinguished in the handoff summary.
  These are editable proxy materials, not evidence about the real asset.
- Use `only` to choose up to 24 authored roles for the artifact. The
  omitted scenery remains in the movement checks, and omitted roles are
  listed in the result. All keep-outs are checked but intentionally not
  drawn as opaque props. The export accepts at most sixteen box variants,
  eight cameras, 32 keys per track, 400 total keys and 180 seconds.
  When all moving roles were omitted the artifact is static, even if the
  supplied reset schedule was checked.

A `planned` handoff has encoded authored proxy geometry only. It is not
proof that models stream or look right, the physical clearance matches
the boxes, game rollback works, or a take is safe to launch. The output
retains `executed:false`, `visualConfirmed:null` and `worldClearance:null`.
The portable tests are `node --test tools/tests/set-proxy.test.mjs`; they
include raw GLB checks, a disconnected MCP chain and optional headless
Blender import and key sampling.
