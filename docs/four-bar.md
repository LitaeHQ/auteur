
# Rehearse a closed scenic linkage

When a virtual display folds open, the handle and the opposite
hinge should stay joined. Animating its pieces as unrelated
transforms can make the structure stretch or disconnect.
`fourBar` derives those pieces from a single authored input angle
and a closed planar linkage. It checks virtual envelope clearance
and can choose a supplied branch that puts an artwork tip at a
stated rehearsal mark. This is not hardware design or physical
rigging guidance.

In this fictional display the first offered drive cannot reach the
small tip target at the end. The second reaches it on the right
branch of the linkage.

```js
const b={
  durationS:2,
  pivots:{drive:[0,0],fixed:[2,0]},
  lengths:{crank:1,coupler:2,rocker:1},
  drives:{first:[[0,40],[2,50]],second:[[0,70],[2,60]]},
  bodies:{
    crank:{widthM:.11,layerM:0},
    coupler:{widthM:.12,layerM:.14},
    rocker:{widthM:.11,layerM:.28}
  },
  tip:[2,0,.03],
  goals:[{id:"seal",atS:2,to:[1.5,-Math.sqrt(3)/2],withinM:.015}]
};
const p=fourBar.plan(b);
if(p.state!=="planned")return p;
const a=fourBar.check(b,p.draft);
if(a.state!=="checked")return a;
const first=fourBar.at(p,0), last=fourBar.at(p,2);
const frames=[0,1,2].map(atS=>({
  atS,poses:Object.fromEntries(Object.entries(fourBar.at(p,atS).links)
    .map(([id,k])=>[id,{pos:k.pos,rotDeg:k.rotDeg}]))
}));
const preview=playblast.sheet({boxes:first.links,frames,
  view:{pos:[1,-4,4],target:[1,0,0],fov:48}});
return {draft:p.draft,check:a.state,tip:last.tip.plane,proxy:preview.image};
```

## Model the loop and the offered motions

- Place the fixed pivots `pivots.drive` **A** and `pivots.fixed`
  **D** in one virtual plane, as local `[u,v]` metres. The three
  `lengths` are AB (input `crank`), BC (`coupler`), and DC
  (`rocker`) in metres. The optional world `frame:{pos,rotDeg}`
  orients that plane (default world XY), using Auteur's fixed ZXY
  angles. World XYZ output doesn't change the planar kinematics.
- Give 1–6 named `drives` in preference order. Each has 2–16
  ordered `[atS,angleDeg]` keys spanning 0 through `durationS`
  (0.05–60 s). The crank angle from stage +U is **unwrapped** and
  interpolates linearly. This is a geometric input; authored
  angular speed can jump between legs.
- `branches` defaults to `["left","right"]`. These mean which side
  of the oriented line B → D the moving pin **C** lies on. A
  branch remains fixed through a take. The solver won't cross a
  pin alignment to switch assembly mode. At each drive angle,
  the same three bar lengths close the triangle BCD.
- Each `bodies` entry supplies `widthM`, optional
  `thicknessM` (.05), `layerM` (0) along the plane's normal, and
  optional `trimM` (.012) at each end. These are rectangular
  **virtual** link proxies, from the starting pin along the
  link: crank A → B, coupler B → C, rocker D → C. A trim removes
  envelope near a pin, not part of the mathematical linkage
  length. Declare separate layers where appropriate rather than
  pretending overlapping flat proxies pass each other. Pins,
  fasteners and other undrawn parts are not collision shapes.
- Optional `blockers` are up to 14 opaque boxes in this plane's
  frame, with `pos:[u,v,normal]`, `min/max` around that pivot
  and `yawDeg` in the plane. `clearanceM` in `limits` (.015
  m) expands every tested box by half the value on each of its
  local faces. A padded-envelope conflict is conservative and
  need not mean the underlying unpadded proxies overlap.
- Optional `tip:[along,across,normal]` is mounted in the coupler
  frame at B (normal offset relative to its layer). Up to eight
  `goals` can name `{id,atS,to:[u,v],withinM}`. These constrain
  the modeled tip position at those explicitly stated times
  only. They are not captures, touch events or continuous holds.

## How closure, speed and collisions are checked

The changing distance `|D−B|` has exact extrema at the ends of an
angle span and any intervening alignment with the base line.
The tool checks those extrema against the triangle's valid interval
with an extra closure guard `minGapM` (.008 m). The transmission
angle follows from the same distance. The default `transmissionDeg`
(9°) rejects folded or straightened near-toggles. A drive can have
legal endpoint poses and still fail in its interior.

Differentiating the closed loop gives modeled speeds of pins **B**
and **C**. Default limits are `maxDriveDegS:260` and
`maxPinSpeedMps:5`. The collision check tests every pair of drawn links
and each supplied blocker. It uses separating axes in the plane,
separate local normal layers, and conservative motion bounds between
poses. If a bound is loose, it subdivides and checks actual interior
poses. A sample by itself cannot certify the interval. Settings
`maxDepth` (default 9) and `maxWork` (12,000 interval/candidate checks)
bound the search.

`planned` selects the first proved drive and branch in supplied order.
`firstByPreference:false` warns that an earlier candidate was unproved.
`blocked` means the supplied drives failed a modeled constraint, and
`inconclusive` means a motion enclosure or work cap remains. A
record of `{drive,branch}` is portable; `fourBar.check` independently
replays it against the current geometry. `fourBar.at` needs the
original successful plan inside that invocation and exposes the
pins, model-tip positions and proxy box poses for preview.

No driving force, actual mechanism, motor, structural stability,
physical contact, gameplay, image capture or rendered set behavior
is established. Run `node --test tools/tests/four-bar.test.mjs` to
check both branches, closure extrema, a hidden collision, derivative
agreement and actual disconnected MCP proxy output.
