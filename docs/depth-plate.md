# New virtual views from supplied RGB and axial depth

A still can support a modest camera move if you also know how far its
surfaces are. Near and far objects then shift differently. One source
cannot supply the parts of a wall hidden behind a prop; a second source
can recover only the regions it genuinely supplies. `depthPlate`
triangulates the supplied opaque image grids and re-renders them at a new
calibrated pinhole viewpoint. Unsupported pixels stay transparent.

```js
const p=depthPlate.render({
  sources:{
    left:{
      view:{pos:[-.5,0,0],rotDeg:[0,0,0],imageSize:[40,32],fov:60},
      rgb8:leftRgb, depth16le:leftAxialMillimeters, surface8:leftSurfaceIds
    },
    right:{
      view:{pos:[.26,0,0],rotDeg:[0,0,0],imageSize:[40,32],fov:60},
      rgb8:rightRgb, depth16le:rightAxialMillimeters, surface8:rightSurfaceIds
    }
  },
  target:{pos:[.4,0,0],rotDeg:[0,0,0],imageSize:[40,32],fov:60},
  maxJumpM:.12, maxJumpFrac:.035, depthTieM:.025, maxColorDiff:20
});
if(p.state==="blocked") return p;
return {image:p.review.image, coverage:p.review.counts, detail:depthPlate.pick(p,[20,16])};
```

The general technique is depth-image warping; see
[Shade et al., *Layered Depth Images*](https://grail.cs.washington.edu/projects/ldi/)
for the motivation. This implementation uses caller-supplied single-layer
source grids and a conservative triangle mesh, rather than estimating
geometry, doing general layered reconstruction or splatting across gaps.

## Input and geometry

- Each source takes a **complete** row-major, tightly packed **sRGB** color
  raster as `rgb8`, an unsigned **little-endian** 16-bit depth raster as
  `depth16le`, and optionally one unsigned byte per sample of local surface
  IDs as `surface8`; each payload is canonical base64. Zero depth is
  missing; if a surface mask is supplied, zero also means missing.
  Nonzero surface IDs constrain triangles inside that source only; IDs
  aren't presumed to be cross-view identities.
- Depth is **optical-axis depth**, not slant range, in `unitM` per code
  (default .001 m). Use a larger supplied unit for distances beyond the
  65.535 m default encoding range. Both input and target need calibrated
  `pos`, Auteur `rotDeg`, and `imageSize`. Choose vertical `fov` for a
  centered pinhole, or `intrinsics:[fx,fy,cx,cy]` in the exact raster.
  Pixels are centered at `[x+.5,y+.5]`. The optional `clipDepthM` on
  each camera defaults to [.05,500].
- Use 1–3 sources from a common world and still moment; the first is the
  primary for reporting. Each raster is at most 320 pixels on either side
  and 76,800 pixels total, with at most 130,000 source samples overall.
  The tool does not read a capture handle, screenshot, file path,
  calibration receipt or depth buffer from an external system.
- Adjacent source pixels form triangles only where all vertices have
  valid depth, the same authorized local surface ID, and a depth range no
  larger than `maxJumpM + maxJumpFrac × nearestDepth`. Choose the local
  diagonal which retains more usable triangles, preferring the smaller
  depth jump on ties. Across an edge discontinuity, allow a hole rather
  than stretched foreground/background color. Disallow target-backfacing
  triangles instead of making originally visible surfaces two-sided.
  Triangles that cross the target clipping range, degenerate, or exceed
  `maxEdgePx` in the target are skipped; a max-work bound stops before
  any partial output if too much rasterization would be needed.
- Vertex colors are interpolated in linear light with reciprocal
  target-depth weights. Each source makes its own nearest-surface
  z-buffer. In the final merge, samples farther than `depthTieM` from
  the nearest sample are occluded behind it; near-tied sources can
  support a pixel only if every encoded RGB channel range is no
  greater than `maxColorDiff`. Select the nearest compatible source,
  preserving primary order on exact depth ties rather than averaging
  uncertain colors. Record an explicit conflict otherwise.
- Read `review.counts.recoveredWithoutPrimary` as “a non-primary source
  supplied a valid visible sample where the primary mesh had none,”
  not a guarantee of how many holes are caused by real-world occlusion.
  Output may be `rendered`, `partial` or `unresolved`. The real RGBA
  PNG preserves the model's valid colors and uses transparent pixels for
  both uncovered and conflicting locations. Set `attach:false` for metrics
  only; `depthPlate.pick` on the original output distinguishes either
  type from owned depth. Pick takes zero-based integer output indices
  and returns the supporting source ID, continuous source pixel,
  target axial depth and modeled world point.
- This is a geometric preview from explicitly authored or already
  supplied depth. Incomplete grids, pose errors, view-dependent light,
  specular surfaces, transparent materials, unsupported stretching and
  true disocclusions may leave holes or source disagreements. No inpaint
  or unseen surface is manufactured, and nothing verifies the original
  data, capture, or game world.
