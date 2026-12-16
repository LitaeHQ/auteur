# Follow authored surface points between two views

Use `flowProxy.compare` when you need to know why parts of two proxy
pictures don't line up. It follows the **same local material point**
from one authored rigid box pose into the other, instead of matching
colours or comparing box centres. It can separately report camera
motion, scene motion, new occlusion, and points you can no longer see
on a turning prop.

This isn't a solver for actual footage, a tracker that discovers
correspondences, or a motion-blur render. It works entirely offline.

## Compare a moving sign and a stationary background

In this invented scene the camera shifts right, the sign translates
farther right and turns, and the wall stays put.

```js
const a=flowProxy.compare({
  views:[{pos:[0,0,1],rotDeg:[0,0,0],fov:55},
         {pos:[.3,0,1],rotDeg:[0,0,0],fov:55}],
  boxes:{sign:{min:[-.5,-.05,-.4],max:[.5,.05,.4],
    from:{pos:[-.25,5,1],rot:[0,0,0]},to:{pos:[.5,5,1],rot:[0,0,10]}},
    wall:{min:[-2,-.1,-1],max:[2,.1,1],from:{pos:[0,8,1],rot:[0,0,0]}}}
});
const sign=flowProxy.pick(a,{uv:[.48,.5]});
return {image:a.image,legend:a.legend,forward:a.forward,reverse:a.reverse,sign};
```

The left panel is the **from** view with vectors encoded as colours from
from→to; the right panel is the **to** view with to→from. For the picked
sign point, the camera alone would send it about .033 widths to the left.
Its own movement sends it roughly .083 widths to the right in the new
view, leaving about .050 net rightward. The static wall still moves in
the picture as perspective changes, and portions of it are newly
covered by the sign. Reverse-occluded points are visible from the second
view but were covered from the first; they aren't valid correspondences.

## Inputs and outputs

- Supply exactly two camera views `{pos,rotDeg,fov,opticalCenter?}`.
  World positions are in metres, `rotDeg` is ZXY `[pitch,roll,yaw]`
  degrees, and the FOV is vertical (10–130°). The two views share the
  requested viewport aspect; either may have its own FOV and normalized
  principal point `opticalCenter:[u,v]` (centered by default).
- Name 1–10 local opaque boxes `{min,max,from,to?}`. A pose is
  `{pos,rot}` in the same conventions as
  [setLayout](set-layout.md) output. Omit `to` for a static box. Both
  ends must use the **same** local box dimensions and pivot. No actual
  texture, joint deformation, mesh motion or material change is modeled.
- The default viewport is 192×108 per leg (96–320 × 64–180 allowed).
  With `reverse:false` only the forward tile and summary are rendered;
  the model can still answer exact reverse `pick` calls. Set
  `attach:false` for metrics only. If a normal MCP image budget
  prevents attachment the metrics stay available and `issue` says why.
- Pixel colours in the matched category use neutral RGB (128,128,128):
  more red means rightward, more green means downward; blue stays at
  128. `displayUV` (default .12) sets saturation in fractions of
  viewport width/height; it doesn't affect geometry or tested thresholds.
  Unmatched states use assigned colours: see `legend.unmatched`. This is
  a directional diagnostic, not measured optical flow
  from actual footage.
- `flowProxy.pick(original,{uv,leg})` queries an exact ray in normalized
  top-left UV without snapping to a sample or reading the PNG. The
  returned `beforePoint` and `afterPoint` follow the requested leg
  (in reverse, these are the second and first poses). Pixels
  from the banner or gutter aren't UV; use the reported `tile`
  and `viewport` to map from the attached PNG.
- `vectorUV` means destination minus source. For an accepted match
  where the original world point can still project at the new camera's
  depth, it separates into `cameraUV + sceneUV`: move the camera first
  with the original point frozen, then move the material point with
  the new camera held. The intermediate camera-only projection need
  not lie on-screen. This attribution is order-dependent. A following
  camera can cancel total motion even when both terms are nonzero.
  `meanUV` can hide cancellation across pixels; the per-role
  `rmsUV`, `peakUV`, eligible decomposition count and exact picks
  make that difference inspectable.

## Treat refusals as evidence, not zero motion

Only points that still own the destination depth can become
`matched`. A point can leave the frame, fall outside .05–500 m of
optical depth, rotate out of view, be overtaken by a different box,
or coincide at ambiguous depth. Source ties have no unique role.
Destination ties, blockers and unresolved rays are not counted as
matched motion. Cropped and hidden rows may still include a mathematically
projected `toUV`; it is not an observed correspondence. A half-turned
box can keep an identical silhouette while hiding nearly all of the
old front surface.

The result depends on the authored poses, finite raster rays and box
surfaces. It proves nothing about actual pixel matching, game
visibility, the continuity between these poses, an intervening near
collision, or the behavior of moving camera hardware.
`visualConfirmed` stays null.

`node --test tools/tests/{flow-proxy,proxy-playblast}.test.mjs` includes
a decoded diagnostic PNG via the disconnected public MCP, plus independent
checks of camera-follow cancellation, forward/reverse disocclusion,
rigid material identity and ties.
