# Designing handheld motion with protected framing

Use `handheld.plan` when a shot should retain some authored handheld
variation without losing a narrow composition requirement. It tries
ordered gain profiles (raw, a roll lock, a restrained version, and so on)
against **every instant** of the declared protection windows. It checks a
drawn camera and supplied target geometry, not footage.

```js
const set = setLayout.plan({
  anchors:{stage:{pos:[0,0,0]}},
  assets:{
    card:{label:"mock sign",source:"placeholder",
      box:{min:[-.25,-.07,0],max:[.25,.07,.45]}},
    bust:{label:"mock exhibit",source:"placeholder",
      box:{min:[-.22,-.18,0],max:[.22,.18,.9]}},
  },
  props:{
    title:{asset:"card",anchor:"stage",offset:[-.55,6,1.18],yawDeg:12},
    exhibit:{asset:"bust",anchor:"stage",offset:[1.5,9,.9],yawDeg:28},
  },
});
const z=[0,0,0];
const p=handheld.plan({
  durationS:2,
  camera:{pos:[0,0,1.4],target:[0,1,1.4],vfovDeg:45,aspect:1.78},
  track:[[0,z,z],[2,[.15,.3,0],z]],
  shake:[[0,z,z],[1,[.15,.05,0],[10,0,5]],[2,z,z]],
  styles:[
    {id:"rough",translate:1,rotate:1},
    {id:"restrained",translate:.3,rotate:[.25,.25,0]},
  ],
  subjects:{title:set.marks.title.box,exhibit:set.marks.exhibit.box},
  windows:[{id:"read",fromS:0,toS:2,targets:{
    title:{rect:[.35,.32,.52,.65]},exhibit:{rect:[.4,.28,.84,.72]},
  }}],
});
return p.state==="planned" ?
  {p,frames:handheld.sample(p,[0,1,2]).frames} : p;
```

The rough variation clips the modeled title. The restrained choice
retains a small movement but removes the authored shake roll; it does not
change the push's baseline endpoint. Both boxes remain inside their
declared image regions in the model. The boxes are still not evidence of
readable letters or a visible exhibit.

## Input and coordinate conventions

- The camera starts from supplied world `pos` and `target`, optional
  `up` (default +Z), fixed vertical FOV in degrees, and aspect ratio.
  Target and up must define a nondegenerate frame. For a vertical shot,
  supply an up direction that is not parallel to the viewing direction.
- The shot lasts .05–120 seconds. Optional `track` is the nominal
  authored movement; required `shake` is the secondary movement.
  Each contains 2–12 ordered keys of the form
  `[seconds,[right,forward,up]_offset_m,[yaw,pitch,roll]_degrees]`,
  and must cover both shot endpoints. To model no shake, supply two zero
  keys. Offset axes are fixed to the baseline input camera. Angular channels
  are Euler components, with yaw-positive left and pitch-positive up; the
  posed camera is formed by the local Z-X-Y order. Track and scaled shake
  components add before rotation. Component interpolation is linear;
  no shortest-angle substitution or implicit change of winding is made.
- Supply 1–8 styles in preference order. `translate` and `rotate`
  are each a scalar in [0,1] or per-axis triples in the corresponding order.
  Zero yaw, pitch, or roll gain removes only its shake component. In
  particular, requesting shake roll zero is **not** leveling the horizon
  of an already tilted camera or removing nominal roll from the track.
- Subjects are up to eight static world points `{pos}` or already
  posed oriented box descriptors `{min,max,frame:{pos,rot}}` such as
  [setLayout](set-layout.md) mark boxes. Each of 1–8 windows defines
  its time range and a map of target-specific normalized
  `rect:[left,top,right,bottom]` inside [0,1], where image Y goes
  down. `nearM` is positive and defaults to .05 m. Different windows
  can overlap. A role is not protected outside its declared windows.
  No moving target or mesh silhouette is inferred.

## What the proof covers

For each continuous interval split at authored keys/windows, the screen edges
and near-distance limit become planes through or in front of the camera.
Each posed box is inside its requested frustum exactly when all its corners
satisfy those plane tests. The tool bounds how far its plane distances can
change under the **whole** piecewise-linear translation/Euler motion;
subdivision tightens that bound when needed. Passing sampled endpoints
is not sufficient: two opposite roll keys may both fit a wide flat sign
while the wider intermediate angle clips it. A known lateral translation
doesn't count as an arbitrary forward perturbation when proving depth.

A `planned` choice is the first preferred style with a complete modeled
certificate. `blocked` means the supplied alternatives each have a
geometric counterexample; the attempt shows a window, role, time and edge.
`unresolved` means some attempted geometry could not be certified, for
example when the margin was too tight at the bounded subdivision depth or
search budget. It is not proof of a hit. Try a wider authored ROI, a smaller
authored offset, or a separately specified pose. The reported certificate is
a lower bound on **geometric plane distance** in metres, not pixel padding.

`handheld.sample` scrubs the same original successful result by time
within one invocation. It reports active target projection bounds and camera
pose; small batches group at most 32 target rows. This is separate from
[camera clearance](camera-route.md) or [coverage](coverage.md), and from
any independent image review. The planner changes no camera, doesn't
model lens distortion, stabilization of filmed frames, obstruction,
visibility, movement through the world, or rendered appearance.
`visualConfirmed` and `runtimeCamera` are always null.
