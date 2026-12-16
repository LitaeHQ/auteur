# Rehearse a reflected shot over drawn water

A flat mirror layout answers whether the sign can be seen in a fixed
aperture. A moving puddle can bend that reflection or make the ray hard to
verify. Use `ripplePreview` to see what the supplied wave geometry does to
a virtual shot. It renders small RGB proxy images and gives the reason when
a ray couldn't be resolved. It does not read a game, create a water material,
drive a camera, take screenshots or reproduce actual lighting.

In MCP **run**:

```js
const p = ripplePreview.plan({
  view:{pos:[0,-6,3],target:[0,1,.6],fov:48,aspect:16/9},
  water:{bounds:[-5,-2,5,8],level:0,tint:"#152f3c",
    waves:[{amplitudeM:.11,wavelengthM:2.6,angleDeg:90,speedMps:.9}]},
  props:{sign:{min:[-1,2,1],max:[1,2.4,2.8],colour:"#f58c54"}},
});
return ripplePreview.sheet(p,{times:[0,.5,1.0],mask:true});
```

The cells run from left to right with the supplied times. The orange proxy
sign can reach the camera directly and can appear through the reflected
ray. The same geometry with `waves:[]` makes a flat finite mirror; a
static scene then gives identical cells. The legend distinguishes dark
sky, gray direct geometry, blue water reflecting sky, teal water
reflecting a named prop, and amber unresolved rays. In the color image,
amber is a diagnostic choice, not a modeled water color.

## Keep the supplied geometry explicit

- Camera `pos,target` are world XYZ in metres, `fov` is vertical degrees
  (10–110), and `aspect` is width / height (0.5–3). Optional `up` sets
  a nonparallel roll reference. The camera must be above the maximum wave
  height and outside proxy boxes.
- Water is horizontal apart from ripples, confined to XY
  `bounds:[minX,minY,maxX,maxY]`, and has a constant `level` before
  displacement. Add 0–4 waves. Each uses metres for `amplitudeM`
  and `wavelengthM`, degrees from +X toward +Y for `angleDeg`, and
  optional `speedMps` and `phaseDeg`. The bound on total amplitude is
  0.75 m and the bound on total slope is 1.5 in the model. The scalar
  `fresnel` (0–0.7, default 0.08) changes the **artistic** facing-angle
  mix between `tint` and the proxy reflected color.
- Supply 0–10 opaque axis-aligned `props` as XYZ `min/max` with
  `colour:"#RRGGBB"`. They must be wholly above the highest modeled
  wave, so there is no partly submerged geometry to resolve. These
  are fitted boxes, not game assets or a test of material properties.
  Optional `sky:{horizon,zenith}` gives the two supplied sky colors.
  `farM` limits each traced segment to 1–400 m (default 80).
- A sheet takes 1–4 increasing `times` in 0–60 seconds. Width is
  32–320, height is 32–192, and the pixel ratio must be within 3% of
  the declared camera aspect. It attaches an actual PNG, not a
  fixed-rate movie. The timestamps, tile positions, category counts,
  and reflected prop IDs are separate from the images.

## Probe the ray before blaming the scene

In the same script, keep the original plan:

```js
return ripplePreview.probe(p,{atS:.5,points:[[.5,.4],[.5,.67],[.5,.75]]});
```

The first point hits the sign directly. The second intersects the finite
water surface before the sign and redirects to the sign. The last has a
grazing reflected direction: this model cannot exclude that it reaches the
water again, so it remains unresolved. Each resolved reflection can show
the exact surface point, normal, outgoing direction and the hit point on a
supplied box. Supply normalized screen `[x,y]` with the origin at top left;
the grid used by the PNG evaluates each pixel center.

The renderer clips a ray to the patch and the total wave-height envelope.
For an incident ray, an upper bound on the derivative of height difference
must be negative before bisection; this establishes order over that ray, not
just at sampled endpoints. A reflected ray must provably separate from any
later water surface using the corresponding lower bound. Entry from below
a finite patch side and uncertain boundary precision aren't silently treated
as top hits. Try a steeper look angle or a gentler wave rather than
recoloring uncertain rays. There is no multiple reflection, below-water
prop, glint, scattering, shadow, Fresnel measurement, capture or visibility
claim.

`node --test tools/tests/ripple-preview.test.mjs` checks analytic and
occlusion cases, CRC and exact rendered pixels, plus both attachments from
a disconnected public MCP process. All scene values are authored fixtures.
