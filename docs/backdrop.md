# Fit one backdrop to several shots without blanking a window

A background flat that covers an actor from the master camera can drift out
from behind them in the reverse angle. A larger flat can solve that and still
erase the doorway you wanted to keep. `backdrop.plan` fits **one physical
upright box** from a supplied model to several specific viewpoints and
subject poses. It returns checked stage geometry, not an instruction to
modify the world, a compositing operation, or proof of a smooth green screen.

This draft puts a panel behind an imaginary performer. It slides the panel
right because a camera-left detail must remain clear. The units are synthetic
world metres and the panel asset name is invented.

```js
const figure = {
  min:[-.4,-.2,0], max:[.4,.2,2], frame:{pos:[0,0,0],rot:[0,0,0]},
};
const p = backdrop.plan({
  panel:{model:"fabric_wall",source:"model",box:{min:[-2,-.08,-2],max:[2,.08,2]}},
  scales:[1],
  planes:[{id:"rear",pos:[0,3,1],envelope:[-5,-4,5,4]}],
  shots:[{
    id:"wide", view:{pos:[0,-5,1],target:[0,0,1],fov:48},
    subjects:{figure}, preserve:{doorway:[.30,.30,.36,.70]},
  }],
});
if (p.state !== "planned") return {reason:p.reason,diagnostics:p.diagnostics};
const prefabDraft = setLayout.export(p.spec,{anchor:"backdropPlane",name:"window-flat"});
return {panel:p.panel, shots:p.shots, prefabState:prefabDraft.state};
```

Both calls are offline. The export can be ready without establishing that a
model exists, can be built safely, has the expected projected rectangular
mesh, uses the intended material or is visible in the game. Keep `p.spec` in
full precision when rechecking; rounded MCP summaries can lose a narrow
margin. For more than one view use a separate shot row for each camera and
pose, even when some subjects are unchanged.

## Describe the set and the cameras

- The panel uses one exact model name or hash and an **unscaled** local
  `[min,max]` box around its real modeled pivot. Its local X is width, Y
  thickness, and Z height. `source:"model"` or `"estimate"` describe the
  supplied geometry, not readback. An estimate can produce a drawing;
  independent `setLayout.export` still blocks unless you explicitly accept it.
  The draft chooses one of 1–8 supplied uniform scales (0.01–20; 2 to 5 are
  proven in the game, 10 and 20 were tried once), smallest
  first. Default: `.5, .75, 1, 1.25, 1.5, 1.8`. No pitch, roll, stretch or
  duplicate panels are authored.
- Give 1–8 candidate `planes`, each with `id`, world `pos`, optional `yawDeg`,
  and `[left,bottom,right,top]` `envelope` in metres in its local X/Z chart.
  The final solid is centered at Y=0 in that chart; its model pivot need
  not be at its geometric centre. Optional `bottomM:[min,max]` constrains
  the flat's lowest point in the chart. Equal bounds pin its height, not
  support, terrain contact or clearance beneath it. `face:"same"` (default)
  requires all cameras to be on one side of the panel. `"positive"` and
  `"negative"` allow that local-Y side only. `"either"` permits using both
  sides in the plan, without any information about material sidedness.
- Give 1–6 `shots` with zero-roll, nonvertical `view:{pos,target,fov,aspect?}`.
  `fov` is vertical and `aspect` defaults to 16/9. Each shot has 1–6
  `subjects` in the same form as supplied `spatial.box` data projected to
  `{min,max,frame:{pos,rot}}`. Use the intended model bounds and exact pose
  per shot. A cast proxy extending outside the viewport after padding is
  a blocker rather than a silently cropped target.
- `padUV` (default .025) expands each projected subject box on all four
  edges. `include` adds up to four explicitly named photo regions behind
  that shot's **farthest supplied subject**. `preserve` names up to four
  regions that must not intersect the panel projection. Both take
  normalized `[left,top,right,bottom]` rectangles. A region requested as
  both covered and preserved is blocked, even if the overlap is just at
  an edge. A clear reserved window here means no intrusion by this panel,
  not that other scene geometry, sky or props are clear.
- Up to 12 world `keepOut` rows `{pos,yawDeg?,box:{min,max}}` block the
  solid itself, independently of camera reservations. `clearanceM` defaults
  to .02. `depthGapM` defaults to .15 and measures separation along the
  camera's optical depth, not a physical closest distance to the actor.

## Evidence and limits

Each target rectangle casts a bundle of camera rays at the panel's **near
face**, not its midpoint. For forward intersections the plane denominator
is affine across the rectangle, so the four corner rays bound its footprint
and minimum optical depth. That minimum must be farther than the farthest
point of that target's supplied subject box by the required gap. The real
thickness of the supplied panel is included. The full model's projected
convex footprint is checked separately against preserved picture windows.
Then `setLayout.plan` independently checks the exact pivot and world boxes.

Inspect `diagnostics` to distinguish an invalid viewing face, an impossible
ray intersection, a panel in front of the cast, an undersized chart, a screen
intrusion, and a supplied world keep-out. The coverage constraints give a
continuous centre interval, but the remaining pose search tries a bounded
set of centres including suggestions along protected-window edges. Widen an
envelope, try another scale or plane, or remove **only false assumptions**
after independent review. `searchTruncated` means `maxChecks` (default 1800,
range 64–8000) was reached. It does not mean that no feasible layout exists.

Use `p.proxy` as a scaled box in [`playblast.sheet`](proxy-playblast.md) to
review the planned view, not as evidence of actual appearance. The tool
only reasons about snapshots: it never checks the view in between camera
samples, actual ground/rigging, lighting, texture, pixel color/keying,
mesh coverage, material opacity or world navigation. `visualConfirmed`
and `worldClearance` remain `null`. Preserve the original real capture
separately if you later check the take.

`node --test tools/tests/backdrop.test.mjs` independently tests 121 rays per
subject rectangle on an angled two-shot set and uses real disconnected MCP
to export and render a proxy while preserving the photographed window.
