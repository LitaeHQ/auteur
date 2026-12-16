# Scout an authored set in 360 degrees

Use `pano.render` when you have proxy geometry for an unfamiliar set and
don't yet know which way to look. It draws a labelled equirectangular image
from one supplied position. Unlike a gallery of narrow views, it keeps the
whole sphere in one atlas, including steep angles above and below the eye.

## Find a shot of a visible mural

This is invented scenery; it doesn't need GTA, captures or an installation.
The entrance covers the display in the forward direction. The mural is
behind the camera heading, so it appears at **both sides** of the atlas.

```js
const a=pano.render({origin:[0,0,1.3],boxes:{
  entrance:{min:[-1,-.15,-.6],max:[1,.15,.6],
    frame:{pos:[0,5,1.3],rot:[0,0,15]},colour:"#49bdf0"},
  display:{min:[-.8,-.2,-.6],max:[.8,.2,.6],
    frame:{pos:[0,8,1.3],rot:[0,0,0]},colour:"#f0ab67"},
  mural:{min:[-.9,-.15,-.4],max:[.9,.15,.4],
    frame:{pos:[0,-6,1.6],rot:[0,0,0]},colour:"#b482ed"}
}});
const rear=pano.focus(a,{role:"mural"});
if (rear.state!=="modeled") return {atlas:a,rear};
const peek=playblast.sheet({boxes:{
  mural:{pos:[0,-6,1.6],min:[-.9,-.15,-.4],max:[.9,.15,.4],colour:"#b482ed"}
},view:rear.view,width:128,height:72,frames:[{atS:0}],focus:["mural"]});
return {atlas:a,image:peek.image,look:rear.view};
```

This attaches a labelled 360 proxy and a labelled rectilinear preview.
The second example shows the mural by itself; for an occlusion comparison,
pass the original relevant boxes through to
[playblast.sheet](proxy-playblast.md), including the other props.
It uses the same eye and the chosen direction, not a physically relocated
camera. `pano.focus(a,{role:"display"})` refuses because there is no
visible display sample. It doesn't aim at the hidden box center.

## Read the atlas

- Set `origin:[x,y,z]` in metres. `headingDeg` uses camera yaw degrees
  (0 toward +Y; +90 toward -X). The atlas center has bearing 0
  relative to that heading; increasing atlas U turns right.
  `u=0` and `u=1` are the same rear seam. Atlas V is 0 at the zenith,
  .5 at the horizon, and 1 at the nadir.
- Name 1–12 boxes. Each is `{min,max,frame:{pos,rot},colour?}` with
  local metre bounds, world pivot and ZXY `[pitch,roll,yaw]` degrees,
  like `setLayout.plan(...).marks[id].box`. Optional hex colour makes
  it easier to follow a role across the image. The eye can't be inside
  or on a declared box. Clipping is radial, at .05–500 m.
- `width` is even, 144–640 (384 default); the 2:1 atlas viewport starts
  below the permanent PROXY banner at the reported `viewport.y`.
  `pano.pick(a,[u,v])` takes coordinates inside that viewport only.
  It casts a ray against the model, not the painted PNG. The result is
  `owned` (nearest role and modeled point), `tied` (no unique point), or
  `empty` (no modeled hit within the radial clipping distance).
- A role's `samples` and `steradians` use the returned column order:
  projected, visible, behind, depth-tied. Those last three partition the
  projected evidence. Pixel counts are **not** areas on the sphere:
  rows near a pole represent less solid angle than rows near the
  equator. Steradians account for that row weight. The atlas itself
  separately partitions one sphere into empty, unique and tied.
  Coincident nearest surfaces paint magenta and don't credit either
  role as visible.
- `bearing` is the smallest single arc containing sampled visible
  columns. It can wrap; it can also contain blank gaps. The elevation
  envelope likewise is not a continuous visibility guarantee.
  `pano.focus(a,{role,fov?})` chooses an actually owned sample near
  the angular center of the visible evidence and returns that camera.
  Small or thin objects can be missed by the atlas, in which case
  focus says `not-sampled`; an exact `pick` may still find them.
- Use the original report in the same `run` for `pick` and `focus`.
  Set `attach:false` for the same analysis without a PNG. A too-full
  image budget returns the metrics with `issue` rather than attaching
  an unlabelled substitute.

This is a low-resolution scout for **supplied opaque proxies**. It knows
nothing about actual mesh shapes, transparency, textures, game sightlines
or whether space exists to stand at the supplied position. No view is
executed and `visualConfirmed` stays null.

`node --test tools/tests/{pano-scout,proxy-playblast}.test.mjs` includes
a polar/equatorial area check, a depth tie, a tiny unsampled role, and a
disconnected MCP run that decodes the atlas and a rectilinear preview.
