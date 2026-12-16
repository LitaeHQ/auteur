# Designing atmosphere by depth layer

Use `atmosphere.plan` to decide **where the haze belongs** in a drawn shot,
before trying to reproduce any appearance. For example, mute a distant exhibit
while keeping a near label readable in the model and keeping another camera
angle neutral. This connects authored stage marks to specific depth/color
predictions. It does not change weather, place a fog effect, or process an image.

```js
const layout = setLayout.plan({
  anchors:{stage:{pos:[0,0,0]}},
  assets:{card:{label:"mock sign",source:"placeholder",
    box:{min:[-.25,-.1,0],max:[.25,.1,1.8]}}},
  props:{
    label:{asset:"card",anchor:"stage",offset:[0,2,0],yawDeg:12},
    exhibit:{asset:"card",anchor:"stage",offset:[0,9,0],yawDeg:40},
  },
});
const patch = name => {
  const [x,y,z] = layout.marks[name].pos;
  return {points:[{pos:[x,y,z+1.3],rgb:[.4,.4,.4]}]};
};
const p = atmosphere.plan({
  views:{front:[0,0,1.3],side:[6,9,1.3]},
  subjects:{label:patch("label"),exhibit:patch("exhibit")},
  volumes:{
    shallow:{center:[0,1.7,1.3],half:[2,1.4,1],levels:[0,.12,.3],veil:[.55,.59,.65]},
    deep:{center:[0,6,1.3],half:[2,2,1],yawDeg:15,levels:[0,.18,.4],veil:[.6,.65,.7]},
  },
  goals:[
    {id:"reveal",view:"front",
      targets:{label:{maxChannelShift:.01},exhibit:{transmission:[.4,.55]}},
      relations:[{roles:["label","exhibit"],transmissionDelta:[.4,.65]}]},
    {id:"sideControl",view:"side",
      targets:{exhibit:{transmission:[.99,1],maxChannelShift:.01}}},
  ],
});
return p.state==="planned" ?
  {p,front:atmosphere.inspect(p,{view:"front",roles:["label","exhibit"]}).rows} : p;
```

This modeled score selects **deep .18, shallow 0**. It attenuates the far
front ray while leaving both the near front ray and the side view of the same
exhibit unchanged. The sources and sample colors are part of the drawing; it
hasn't checked real pixels, the sign's legibility, or whether the positions
actually appear in frame.

## Model inputs

- `views` maps one to four view names to world camera positions. Only
  finite rays from those positions to declared points are evaluated.
  Camera facing, framing and whether rays hit anything else are out of scope.
- `subjects` maps up to eight roles to one to four
  `points:[{pos:[x,y,z],rgb:[r,g,b]}]`. RGB is authored normalized **linear**
  input in the range [0,2], not display-encoded RGB and not inferred from a
  game material. Put sample points on distinct useful parts of a target.
  You can get geometry from [setLayout](set-layout.md) and check framing with
  [coverage](coverage.md), but neither implies the supplied color.
- `volumes` maps up to six names to oriented boxes with `center`,
  `half` extents, and optional `yawDeg` (default zero).
  `levels` gives one to five increasing extinction alternatives between
  0 and 4 modeled per metre; 0 switches a volume off. `veil` is the
  authored linear RGB that a homogeneous volume tends toward as its path
  becomes opaque. Optional `weight` changes the preference for lower
  density in that volume, not physics. The product of alternatives is capped
  at 1024. There can be up to 48 distinct camera-to-point rays across goals.
- `goals` contains one to eight named objectives. Direct role targets
  can set a `transmission:[min,max]` band, `luma:[min,max]` band, or a
  `maxChannelShift` from original RGB, or combine them. Luma is calculated
  with fixed linear RGB weights, not a game color/tone response. Relations
  require `roles:[first,second]` and a `transmissionDelta` or `lumaDelta`
  band measured as first minus second. Goals apply across **every supplied
  point**. For a relation, the minimum delta is smallest first minus largest
  second; the maximum uses the other extremes. A clean average cannot hide a
  conflicting companion ray.

## What the outputs prove, and what they don't

The model clips each ray to a volume's finite path interval, cuts intervals
at every boundary, and composites from the far point toward the view. For
length `d` and total extinction `k`, the interval transmission is
`exp(-k*d)`. Overlapping extinctions add and veil sources are weighted by
their extinctions. Ordered non-overlapping colored layers are composited in
order; swapping their colors can preserve total transmission but change
predicted RGB. Nothing behind the target contributes. A ray coinciding along
an active box face is treated as unknown, rather than choosing an arbitrary
sub-pixel side.

A `planned` choice satisfies every supplied point and range with the least
weighted density among enumerated candidates. `blocked` identifies a
modeled mismatch in the submitted candidates; a closest miss is a diagnostic,
not a suggested edit or proof about all possible geometry. `unresolved`
means an active ambiguous boundary prevented evaluating an otherwise possible
choice. Only successful plans can be inspected with
`atmosphere.inspect(p,{view,roles})` in the original invocation. It reports
point-indexed transmission, finite path lengths, optical depth, and modeled
linear RGB. Those numbers do not establish conditions between sample points.

The model has no mesh occlusion, diffuse illumination geometry, multiple
scattering, weather effects, color/exposure adaptation, visibility evidence,
or in-game rendering. `visualConfirmed` and `runtimeAtmosphere` are
always null. Use chosen densities as a storyboard thought experiment; a
later rendered comparison needs independent observations of the targeted
layer, the protected comparison, and the untouched angle.
