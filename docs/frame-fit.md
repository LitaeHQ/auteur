# Frame a master for multiple deliveries

Use `frameFit.plan` in **run** if one shot has to work both across a wide
frame and in a phone crop. Instead of moving scenery to meet a fixed view
([screenStage](screen-stage.md)), give it the stage geometry and where the
camera can go. It solves the **camera position**, comparing your lenses
and orientations. It doesn't silently give each crop a different camera.

## Keep a moving card in both pictures

This offline example uses an invented display, no game data. The camera
slides 30 cm as the card moves 70 cm. Protect the card for the entire
movement, leaving at least 20 cm of spare camera translation in any
direction. Attach two [proxy previews](proxy-playblast.md) halfway through.

```js
const set=setLayout.plan({
  anchors:{stand:{pos:[0,0,0]}},
  assets:{display:{label:"mock card",source:"placeholder",
    box:{min:[-.45,-.05,-.3],max:[.45,.05,.3]}}},
  props:{card:{asset:"display",anchor:"stand",offset:[1,6,1],yawDeg:15}}
});
const p=frameFit.plan({
  aspect:16/9,
  subjects:{card:set.marks.card.box},
  stations:[{id:"floor",pos:[0,0,1],rotDeg:[0,0,0],
    halfM:[2,1,1],lenses:[25,45]}],
  formats:{
    wide:{aspect:16/9,targets:{card:[.3,.25,.7,.75]}},
    reel:{aspect:9/16,targets:{card:[.12,.15,.88,.85]}}
  },
  keys:[{atS:0},{atS:2,eye:[.3,0,0],shifts:{card:[.7,0,0]}}],
  reserveM:.2
});
if (p.state!=="planned") return p;
const s=frameFit.frame(p,1);
const tiles=[["wide",256,144],["reel",99,176]].map(([id,width,height])=>{
  const format=s.formats[id];
  const preview=playblast.sheet({boxes:s.boxes,view:format.view,
    width,height,frames:[{atS:1}],focus:["card"]});
  return {id,bounds:format.bounds.card,proxy:preview.frames[0].focusRects[0],
    image:preview.image};
});
return {choice:p.choice,attempts:p.attempts,tiles};
```

The 25° lens can't meet the requested reserve. Check `attempts[0].conflict`:
the back of the station and the left and right reel limits at opposite
ends of the move disagree. The 45° lens allows approximately 0.496 m of
translation. Increase `reserveM` to .55 to see both alternatives blocked.
A conflict lists a set of incompatible model constraints, not necessarily
the smallest set. Adjust the camera bay, optical axis, lens options,
movement or delivery layout. An unconstrained crop does not count as a
protected format.

## Input and output

- Master `aspect` and 1–4 named `formats` each use width divided by height
  (0.4–4). A delivery gets the largest crop of that ratio within the
  master. Its optional `anchor:[x,y]` (default `[.5,.5]`) positions it
  along the unused space; e.g. `[1,.5]` right-aligns a portrait crop.
  `targets` maps roles to required `[left,top,right,bottom]` rectangles
  **within that delivery**, normalized with top left as 0,0. A role can
  be essential in one crop but not another.
- Name 1–8 `subjects`, each targeted in at least one format. Use a world
  point `{pos}` or a posed box `{min,max,frame:{pos,rot}}` such as
  [setLayout](set-layout.md) returns. Local bounds are in metres; the
  frame origin is the pivot. `depthM:[near,far]` defaults to [.05,500]
  along the camera axis and applies to all subject points and corners.
- Choose 1–8 `stations`, each with a unique ID, world `pos`, camera
  `rotDeg` and `halfM` (0–100 m on each of the camera's right, forward
  and up axes). The whole eye path must stay in that oriented box.
  Zero half-extents permit locked axes but leave no 3D translation
  reserve. Rotations here and on subjects are [pitch,roll,yaw] degrees,
  order ZXY. Supply 1–8 vertical FOVs in `lenses` (10–130°) per station,
  up to 16 total tries. The widest reserve wins, preserving input order
  on numerical ties. This is not a continuous search over orientations
  or focal lengths.
- Optional `keys` (1–16) start at 0 s, increasing through at most 120 s.
  Both `eye` and each `shifts[role]` are absolute XYZ offsets in **world
  metres** from the solved base and the supplied subject, respectively.
  Missing offsets mean zero, **not** hold-last. Interpolation is linear;
  no keys means only the still at zero. `reserveM` defaults to zero.
- `frameFit.frame(p,atS,eyeOffset)` needs the original successful result
  from that same invocation. The optional world XYZ drift must have
  length at most `choice.reserveM`. It returns master `view`, `boxes`,
  `points`, and per-format `crop` in master coordinates and `bounds` in
  delivery coordinates. The per-crop `view` is suitable for a proxy with
  the matching aspect. It is null for off-center crops (a different aim
  is not an equivalent crop), or an equivalent vertical FOV below 10°.
  Use the master and crop bounds in those cases. Points are not boxes;
  they won't appear in the proxy render.

## What is actually guaranteed?

With a fixed lens and rotation and positive depth, each screen edge is
a plane constraint on the eye. Between adjacent keys every relative
corner travels on a line, so constraints at both ends cover the entire
interval. Moving each plane inward by a trial radius reserves a ball of
camera translation at **every** time. The solver eliminates right and
up coordinates to intersect the remaining forward-depth limits; it
bisects the radius in floating point. This is a geometric tolerance,
not a clearance test. An object can be completely hidden inside its
requested rectangle. There is no mesh visibility, collision, readability,
image quality, distortion, rotated motion or in-game control claim.
`visualConfirmed` and `runtimeCamera` stay null.

`node --test tools/tests/frame-fit.test.mjs` includes independent dense
projections and a disconnected MCP trip from layout through two
proxy PNGs. The previews are not game stills.
