# Rehearse a light painting through a modeled set

A moving LED prop can draw a trail in a long exposure, but a post in front
of it should interrupt the line. `lightPaint` makes an offline proxy for
that shot. It clips the supplied light-centre trajectories against the
camera frustum and opaque box shadows before accumulating their color.
It does not operate a camera, create a game light, measure exposure or
infer what a real mesh will hide.

In MCP **run**:

```js
const p = lightPaint.plan({
  view:{pos:[0,0,1.5],target:[0,1,1.5],fov:48,aspect:16/9},
  tracks:{stroke:{colour:"#f6a750",radiusPx:2.5,keys:[
    {atS:0,pos:[-2,6,1.5]},
    {atS:2,pos:[2,6,1.5]}
  ]}},
  blockers:{post:{min:[-.18,3,.8],max:[.18,3.3,2.1]}}
});
return {
  windows:lightPaint.inspect(p,{track:"stroke"}),
  picture:lightPaint.render(p,{fromS:0,toS:2,width:192,height:108})
};
```

The centre ray enters the post's modeled shadow at 0.82 s and leaves at
1.18 s. There is 1.64 s of visible centre motion in the 2 s exposure.
The attached RGB PNG shows a break across that interval. Both motion keys
alone are visible, so testing only the endpoints would miss the post.
Move the post behind the light path and the same 2D silhouette no longer
occludes it.

## Supply the camera, path and modeled shadows

- `view.pos` and `view.target` are XYZ in world metres. `fov` is vertical
  degrees (12–120), `aspect` is width / height (0.5–3), and optional
  `up` sets a nonparallel roll reference. `nearM` and `farM` bound the
  frustum by forward depth (default 0.08 and 120 m).
- Use 1–5 named tracks. Each track has a fixed `colour:"#RRGGBB"`, a
  modeled `radiusPx` from 1 to 8, and 2–16 strictly increasing keys
  in 0–60 seconds. Each key supplies XYZ `pos` and optional relative
  `power` (0–4, default 1). The position and power interpolate linearly
  between keys. There is no emission before or after a track's keys.
- Model opaque geometry with up to eight named axis-aligned `min/max`
  XYZ boxes. The viewer must be outside their bounds. Boxes aren't drawn
  as scenery; they only remove portions of the light's timeline.
  Optional `background` gives the image's flat background color.
- The volume behind each box is the cone from the eye through its
  silhouette, cut by its eye-facing planes. The cone alone would
  incorrectly hide a light in front of the box. Clip each motion
  segment against these halfspaces **before** raster sampling, then
  separate outside-frustum, visible and occluded windows.
  An occluded window can name multiple boxes. Boundaries are conservative
  within the geometric tolerance.

`lightPaint.inspect` reads one track from the original same-script plan.
Page over `from` using non-null `next` and a `limit` of 1–12.
Key split points with the same classification coalesce. Windows
classify the source **centre**, not an entire prop, lens flare or glow.
A soft spot from one accepted nearby centre can extend beyond a modeled
edge; the effect isn't a pixel-perfect occlusion matte.

## Render a window

Keep the original plan in the same **run** and choose `fromS,toS`, width
32–320, height 32–192, within 3% of the authored camera aspect.
`stepMs` is a maximum time step (2–100, default 16), not a shutter
speed setting. Projective speed can require additional samples so a fast
motion near the camera doesn't leave artificial raster gaps. If a render
requires more than 24,000 samples it blocks rather than lowering the
sample rate or substituting a partial image. Shorten the exposure,
reduce the raster size or change the scene. The `gain` knob is an
artistic linear-light accumulation multiplier, not calibrated light
output, and the soft spots are not physical bokeh, bloom or spill.

Pixels never came from a live scene. The zero-visible case intentionally
produces a blank background and reports zero samples. Attachment-budget
refusal is separate from exposure time and returns no image rather than
an assumed visual result.

`node --test tools/tests/light-paint.test.mjs` compares the interval
planner to independent ray-box tests, verifies actual PNG data,
and exercises a disconnected MCP call. No game, host or real scene
was tested.
