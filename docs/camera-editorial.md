# Camera Editorial: author a scene, get a checked proxy edit and turnover

`cameraEditorial` turns a small **authored** set and its beat brief into a
complete native-rate camera edit. It joins coverage, moving delivery
crops, opaque proxy visibility checks, exact authored cue timing,
Animatic and a portable draft turnover. Pass the original plan to
preview; send the manifest and protected per-shot records to another
agent. It never binds an old APNG as captured/live media.

```js
const box = (pos,min,max,colour) => ({pos,min,max,colour});
const p = cameraEditorial.plan({
  name:"Parcel reveal", fps:24, frames:40,
  boxes:{
    parcel:box([0,0,1.3],[-.3,-.17,-.28],[.3,.17,.28],"#ef9f51"),
    sign:box([1.5,1.2,1.55],[-.18,-.045,-.25],[.18,.045,.25],"#47c798"),
    screen:box([-2,-1.7,1.3],[-.43,-.06,-.55],[.43,.06,.55],"#6298f1")
  },
  motion:{
    screen:[
      {frame:0,pos:[-2,-1.7,1.3]}, {frame:4,pos:[0,-1.7,1.3]},
      {frame:8,pos:[-2,-1.7,1.3]}, {frame:40,pos:[-2,-1.7,1.3]}
    ],
    sign:[
      {frame:0,pos:[1.5,1.2,1.55]}, {frame:13,pos:[1.5,1.2,1.55]},
      {frame:27,pos:[1.88,1.65,1.57]}, {frame:40,pos:[2.15,1.85,1.58]}
    ]
  },
  cameras:{
    front:{pos:[0,-5,1.3],target:[0,0,1.3],fov:48},
    side:{pos:[3,-5,1.3],target:[0,0,1.3],fov:48},
    detail:{pos:[1.65,-2.5,1.55],target:[1.65,1.2,1.55],fov:38}
  },
  beats:[
    {id:"reveal",atFrame:0,roles:["parcel"],height:.129,
      avoidCameras:["detail"],cues:[{id:"first_look",frame:5}]},
    {id:"signature",atFrame:13,roles:["sign"],join:"cut",
      avoidCameras:["front","side"],cues:[{id:"brand_lock",frame:22}]}
  ],
  formats:{
    wide:{raster:[192,108]},
    portrait:{raster:[99,176],maxPanUVPerS:[.32,.32]}
  }
});
if(p.state!=="planned") return p;

const packet=cameraEditorial.handoff(p);
const shot=cameraEditorial.shot(p,"signature");
const wide=cameraEditorial.preview(p,{format:"wide",previewFps:8,strip:false});
const portrait=cameraEditorial.preview(p,{format:"portrait",previewFps:8});
return {
  packet, rejected:p.failures, crop:shot.formats.portrait,
  wide:wide.artifacts, portrait:portrait.artifacts,
  markers:portrait.samples.filter(k=>k.marker==="cut"||k.marker==="cue")
};
```

The early review samples do not catch an opaque screen at frame 4.
The full-frame proxy visibility audit rejects the nominal front
camera (224 projected, 0 visible parcel pixels in wide). The next
complete editorial route uses the side angle and then cuts to detail
at frame 13. Both animated previews keep the authored off-grid cues
at frames 5 and 22. The portrait crop actually travels as the sign
moves. This demonstrates modeled self-correction, not a game take
or any guarantee about an unmodeled scene.

## What the camera compiler checks

1. **Authored master.** Build fixed-orientation OBBs, linearly move their
   pivots in world metres, and place static centered pinhole look-at
   candidates. Reject camera/depth failures or a master corner outside
   its safe frame. If an action line is supplied, independently test its
   side continuously over those translations. Never copy a declared
   fixture clearance into the plan as world evidence.
2. **Deliverable crops.** The first format is the master aspect. Each
   format solves a full-size crop of the desired aspect with
   [Reframe Track](reframe-track.md), no synthetic source pan or lens
   change. Check the actual projected 3D corner against the moving crop,
   not only Reframe Track's linear interpolation of screen-box inputs.
   Because true pinhole projection is rational in authored time and
   crop edges move linearly, multiplying by positive depth yields
   a quadratic whose continuous interior extrema can be tested.
   A crop that fits the knots but fails in between is explicitly
   rejected. A crop unsupported by the off-axis proxy renderer is
   rejected rather than previewed by turning the master camera.
3. **Coverage plus rendered model.** Probe beginning, midpoint,
   last integer frame and cue frames at each usable angle. Feed eligible
   candidates to [Coverage](coverage.md), preserving cut/side and costs.
   Audit every integer output frame on the selected route with actual
   [Playblast](proxy-playblast.md) opaque-box depth ownership. A
   newly detected failure removes only that shot/camera choice and
   reruns the whole route. No authorized alternative or exhausted
   work budget returns a blocker without a successful packet.
4. **Exact-time APNG.** Convert chosen source windows into native-rate
   [Edit Time](edit-time.md) segments. [Animatic](animatic.md) uses the
   original private camera/box sources, not rounded screen reports.
   Preview FPS must divide the edit clock so the normal grid is a
   subset of the audited frames. Declared hard cuts and cue frames are
   explicitly added even when off that preview grid. An optional
   static contact strip helps still-only viewers. Attachment SHAs refer
   to the exact synthetic bytes emitted in the same MCP invocation.

## Input contract and files

- The authored sequence uses integer fps 12–60 and 2–240 integer
  editorial frames, with start zero and half-open beat windows.
  One to eight beats; each needs 1–4 named protected roles.
  All beat boundaries are authored editorial cuts; use `join:"cut"`
  when the next beat also requires a perceptibly distinct master
  camera, rather than only a new source/beat record.
  `avoidCameras` names excluded masters. Up to 16 cue IDs total.
- Boxes match normal `playblast.sheet` solid proxies; animated roles
  have two to sixteen `{frame,pos}` entries at strictly increasing
  integer frames, from zero to the exclusive end. The declared box
  rotation is fixed. Articulated performance, live actor state and
  camera motion are not inferred. A beat has at most 16 relevant
  trajectory knots; split longer changing action where appropriate.
- Use one to eight static, zero-roll pinhole cameras
  `{pos,target,fov}`; no vertical optical axis. Choose one to three
  `formats`, each with `raster` dimensions 96–240 × 64–180 with
  up to 32,400 pixels. Optional `safe` overrides the normalized
  target rectangle (default [.06,.06,.94,.94]); `minProjectedPx`
  and `minVisible` default to 12 and .65. A box can geometrically
  fit while being too small, occluded or tied at sampled depth.
  `maxPanUVPerS` limits source-coordinate crop pan in X and Y.
- `cameraEditorial.shot(p,id)` reports exact clock coordinates;
  its `master.posUm`, `rotMicroDeg`, and `fovMicroDeg` are integer
  millionths of metres or degrees. Crop rectangles use
  `normalizedUvScale:1000000000` so they survive wire rounding.
  Crop interpolation is linear between the reported frame keys.
  Continuous corners and finite optical proxy samples are
  **separate** evidence rows. Published preview views are subsets of
  those audited integer frames, not a continuous visibility test.
- `cameraEditorial.preview` accepts a half-open excerpt of at most
  six seconds, optionally dropping the still strip. Camera and
  edit selection remain fixed; preview cannot invent a substitute
  if its requested cadence/range or attachment budget cannot be met.
- Save `cameraEditorial.handoff(p)` as the portable
  `auteur.camera-editorial/1` manifest. Save **its `turnover` field**
  as a standalone JSON and run the existing
  `node tools/export/export-edit-otio.mjs --spec turnover.json --out draft.otio`
  to create an editable **MissingReference** draft. Native source and
  edit clocks match, all source ranges are declared, and APNGs are
  never passed off as actual picture media. Supply real linked media
  separately through [the existing turnover workflow](editorial-turnover.md).

Everything here is synthetic authoring. It does not open the game,
test physical clearance, simulate performance, measure original
media, or establish that a scene is good enough to promote.

## Repair a blocked edit without changing the scene

A plan that is blocked by foreground overlap, framing or continuity still
needs an authoring decision. Give the original brief and the **specific
camera corrections and cut alternatives** that may be considered. Do not
remove the occluding prop or lower the subject thresholds to get an easier
pass.

```js
// brief is your original Camera Editorial input, not a plan or render.
const r = cameraEditorial.repair(brief, {
  variants: {
    sidestep:{parent:"front",offset:[2.8,0,0],cost:18,onlyBeats:["reveal"]},
    narrow:{parent:"front",fovDelta:-17,cost:22,onlyBeats:["reveal"]}
  },
  cuts:{signoff:[9,10,11,12]},
  frameCost:3
});
if (!r.plan) return r;

const pair = cameraEditorial.compareRepair(r, {
  beforeCamera:"front", format:"wide", atFrame:4
});
const preview = cameraEditorial.preview(r.plan,{format:"portrait",previewFps:8});
const draft = cameraEditorial.handoff(r.plan);
return {
  baseline:r.baseline, changes:r.changes, repairKey:r.repairKey,
  pair, preview:preview.artifacts, draft
};
```

- A variant is a new static camera from a named original camera. Its
  optional `offset` is right, **horizontal** forward, world up in metres;
  the old target stays fixed unless `aim` supplies a world XYZ delta in
  metres. Translation and aim each allow up to 5 m in magnitude;
  `fovDelta` is an additive change of at most 35° to vertical FOV. Each
  variant requires a positive integer `cost`; `onlyBeats` optionally
  restricts where it can be used. The existing camera's exclusion applies
  to every derived variant; renaming an excluded view does not unlock it.
  The original candidates remain available. No game camera is moved.
- Name a cut by the **incoming** beat ID. Give at most five additional
  absolute native frame positions within 24 frames of its authored
  position. The original boundary is still allowed. No start, end,
  duration, cue frame, cue owner, subject set, action line, proof
  threshold or delivery format is changed by the search. `minShotFrames`
  adds a 1–24 frame minimum hold (default 1). Half-open beat windows must
  still contain all their own cue frames.
- The planner first tries the original camera/timing domain. If that
  cannot qualify, it searches the permitted graph for the lowest total
  intervention cost: camera cost per affected beat plus `frameCost`
  (default 4) times the absolute number of moved cut frames. Ties prefer
  fewer moved boundaries, fewer changed beat cameras, closer authored
  subject heights and deterministic input order. It audits each candidate
  route's every frame and format, and drops only the exact failing
  camera-and-window option. Every returned edit is also checked with
  Coverage's normal transition gate. This is the best **eligible
  modeled** route among the finite authorized choices, not a guarantee of
  a good artistic cut or the best unlisted position.
- `state:"unchanged"` and `state:"repair-planned"` contain an original
  in-script `plan` receipt. Keep that object through `shot`, `frame`,
  `preview`, and `handoff`. If blocked, inspect the named witnesses and
  resource counters rather than passing a partial repair downstream.
  `exhausted:true` means the deterministic search or raster budget ran
  out; a solution has **not** been ruled out. `maxTiles` can set a lower
  raster budget (1–1,000). Geometry and route-attempt ceilings are also
  reported/handled separately.
- A before/after comparison uses the explicit original camera at the
  same integer event and both views' own exact solved aspect crops. It
  shows the old camera as a **hypothesis**, not as accepted original
  footage. Its left panel is the original brief's relevant beat; right
  is the repaired edit's beat. The beat or subjects may differ at a
  moved cut, so only roles required in that panel receive a pass flag.
  An excluded or geometrically invalid old view is refused rather than
  compared to a substitute. `sha256` hashes the actual attached PNG,
  which is marked proxy-only. The existing portable handoff remains
  `auteur.camera-editorial/1` with exact clocks and missing media.

In the platform proof fixture in `tools/tests/camera-repair.test.mjs`,
the original lead is completely hidden at frame 4. A 2.8 m sidestep
restores 120 visible pixels there, but a second obstruction reaches the
lead at frame 11. Moving the cut to frame 11 leaves the new angle and
its subject in view. Neither fix alone works, and an earlier candidate
cut is blocked by the incoming subject's own foreground screen. The
wide and tall previews, two cue frames and editable draft all share the
same underlying 40-frame, 24 fps clock. This is a graded authored proxy
with no live evidence and no promotion of preview bytes as footage.
