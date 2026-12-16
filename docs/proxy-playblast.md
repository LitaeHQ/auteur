# See a draft shot before the game is open

`playblast.sheet` attaches a labelled PNG contact sheet of **solid box
proxies**. Use it to compare a reveal, a moving view or different positions
around a set. Instead of drawing rectangles on top of each other, it
renders the nearest supplied box surface at each pixel. This helps answer:
“Does that screen still hide the parcel from the second camera?”

```js
const p = playblast.sheet({
  view:{pos:[0,-8,2],target:[0,0,1.5],fov:48},
  boxes:{
    panel:{min:[-1,-.15,-1],max:[1,.15,1],pos:[0,-2,1.5],colour:"#508af0"},
    parcel:{min:[-.5,-.4,-.5],max:[.5,.4,.5],pos:[0,0,1.5],colour:"#f69b41"},
  },
  frames:[{atS:0},{atS:1,poses:{panel:{pos:[3,-2,1.5]}}}],
  focus:["parcel"],
});
return {image:p.image, palette:p.palette, counts:p.counts, frames:p.frames};
```

The blue panel hides the orange parcel in the first tile. In the next
tile, only the panel's position changes. The palette lists the role names
in the same order as the compact per-frame count rows:
`[projected, visible, behind, depthTied]`. Projected is the proxy's pixel
count if all other subjects were removed. The other three counts
partition those pixels. Equal nearest depths display in bright pink and
don't credit either role. No projected pixels is different from real
modeled occlusion: the subject could be outside the viewport or clipping
range. The returned `focusRects` are normalized visible pixel bounds
for up to four requested roles, in your order. A fully hidden role has
no visible rectangle.

## Review a moving shot or an articulated set

Pass a normal [rig spec](prop-rig.md) as `rig`. Each tile evaluates the
actual joint geometry through `rig.at`; it does not interpolate world
positions between two painted frames. Optional `rigColours` gives named rig
parts different colours. Pass other named boxes to supply a background wall
or an unmodified control. A blocked rig can be pictured to diagnose the
problem; the picture does not overrule its conflict report.

With an original [rig shot](rig-shot.md) that reached a camera candidate,
copy that shot's interpolated view at each wanted time:

```js
const times = [0, 0.5, 1, 1.5, 2]; // inside this authored rig's keys
const frames = times.map(atS => ({atS,view:rigShot.frame(shot,atS).view}));
return playblast.sheet({rig:myRigSpec, frames, width:256, height:144, focus:["gate"]});
```

Match the viewport aspect to the original shot. The tool reads only the
camera pose and vertical FOV you supply, so a different aspect changes
framing. You can compare two cameras at the same time, or hold the default
camera and change only a static box's pose. Angles are order-2
`rotDeg:[pitch,roll,yaw]`. A view uses `pos,target,fov` with optional
`rollDeg`, or `pos,rotDeg,fov` for explicitly oriented cameras; use the
latter for a straight-up or straight-down view.

- Supply up to 12 combined boxes and rig parts, 1–6 frames with
  nondecreasing `atS`, and viewport sizes from 96×64 to 320×180. Each
  position is a world-space **pivot**. Box extents are model-local metres;
  supply them at the scale you want to study.
- Simulated depth clips at 0.05 and 500 m along the optical axis. If a
  camera starts in a box, the atlas shows its exit surface and separately
  reports that role under `cameraInside`. Don't read that tile as a
  plausible camera on the actual set.
- Set `attach:false` for metrics only. If the script's image budget is
  exhausted, the counts remain available and `issue` says why the PNG
  could not be attached. The method itself makes no game or file calls.

The permanent **PROXY** banner and PNG label distinguish these images from
game capture. They contain no actual mesh, texture, lighting, animation,
terrain, transparency, or game-recognized visibility. `visualConfirmed`
is always null; these images cannot serve as original `capture.observe`
evidence. The useful next step is to revise your offline marks, proxy shapes
and camera choices, then check separate real-game footage when available.

`node --test tools/tests/proxy-playblast.test.mjs` decodes the rendered
PNG, checks depth order and ties, compares a genuine articulated shot in
disconnected MCP, and verifies that capture colour analysis rejects the
synthetic receipt.
