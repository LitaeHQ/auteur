# Stage objects for a fixed composition

Use `screenStage.plan` when you know what belongs in the picture but do
not yet know where to put it in the world. You supply one exact camera,
prop boxes, and desired image marks; Auteur solves the prop positions,
not a new camera. This is offline model-box geometry, not footage.

```js
const plinth = {model:"plinth_model", source:"model",
  box:{min:[-.4,-.4,-.1],max:[.6,.4,1.9]}};
const r = screenStage.plan({
  camera:{pos:[0,-9,1], target:[0,0,1], fov:48},
  assets:{plinth},
  subjects:{
    statue:{asset:"plinth",uv:[.33,.55],height:[.25,.42],depthM:[4,14]},
    echo:{asset:"plinth",uv:[.72,.47],height:[.13,.25],depthM:[9,20]}
  }
});
if (r.state !== "planned") return r;
return {marks:r.subjects, checked:setLayout.plan(r.spec).state};
```

These numeric examples are supplied models and locations, not requests to
spawn anything. Normalized UV uses `[0,0]` at the top left. The UV mark is
the centre of the **projected box**, not the origin or a visible eye,
face, or silhouette. Off-centre pivots and the nearest and furthest box
corners matter. The example solves .335 and .19 picture-height fractions
respectively, without changing the lens.

## Control depth, floor and visual relationships

- `camera` uses world XYZ pos/target, 10–130° **vertical** FOV, and an
  optional width/height aspect (default 16:9). It is fixed and roll-free;
  no vertical or coincident aim, no moving target. Supply the actual aspect
  you will frame for. Every corner must be in front of the 5 cm near
  plane and at least `margin` from all four image edges (default .05).
- Give 1–8 named subjects and up to 12 set-layout assets. Use unscaled box
  min/max around the local pivot. `depthM:[min,max]` bounds distance
  along the lens's forward axis, not Euclidean range to the camera. It can
  be a single exact depth as `[n,n]`. `height:[min,max]` is the allowed
  **fraction of image height**, not model height in metres. `preferHeight`
  defaults to the middle of that band. `yawDeg` is world yaw (default 0);
  `"camera"` turns the prop front toward the fixed camera axis, not to
  meet the camera's eye at every individual position. Each subject can
  supply up to six allowed `scales` (0.01–1.99), default `[1]`.
- Without `floorZ`, the design can float above or below the ground. Add
  `floorZ` to put the **bottom of the model box** at a supplied world Z.
  That can change the vertical composition. The solver tries the grounded
  position near the requested UV, accepting only `uvTolerance` error
  (distance in normalized UV, default .015, at most .15). Real terrain,
  ground contact and stability are separate.
- A layer rule is `{front:"screen",back:"statue",gapM:0.3,overlap:[.15,.4]}`.
  The **entire** front box must end at least .3 forward-axis metres before
  the back box starts. `overlap` is the fraction of the **back box's
  rectangle** covered by the front rectangle, not pixels or a silhouette.
  Use it to propose partial covering, or `[0,0]` to keep boxes clear
  while preserving depth order. `requiredGapM` and `gapM` in the output
  distinguish requested from found separation. No rule means no automatic
  screen-overlap restriction.
- World `keepOut` boxes are named `{pos,yawDeg?,box:{min,max}}` records.
  Every proposed complete layout is checked by `setLayout.plan`, including
  real 3D separations between supplied boxes and the declared keep-outs.
  `clearanceM` defaults to .02 m. A prop can slide to another depth if the
  preferred composition intersects a keep-out; the camera stays fixed.

## Inspect or reuse, without staging anything

```js
const proposed = screenStage.plan(myBrief);
if (proposed.state !== "planned") return proposed;
return setLayout.export(proposed.spec,{anchor:"cameraOrigin",name:"plinth-study"});
```

The inverse solve finds exact height candidates at the band boundaries and
preference for ungrounded subjects; the grounded solver also tests crossings
of the mark and height limits. Both retain a bounded log-spaced depth grid
(`depthSamples`: 4–24, default 14) for alternatives. The joint search
compares layer relationships across all roles, not a series of independent
“best” poses. It is still bounded: at most 96 retained candidates per role,
`maxNodes` candidate visits (default 12,000, at most 16,000) and 160 complete
set checks. `tested` exposes the limits encountered. A found layout is valid
in the supplied model, not an optimal global continuous solution. A
blocked or bounded run returns **no** set spec and does not prove a solution
is impossible. Inspect which constraint class failed rather than quietly
widening a height band or removing a role.

Keep the original authoring inputs or the exact same-script spec. Copied,
rounded offsets should be rechecked. If you move the camera, rerun the
inverse plan; relocating only the props does not preserve the picture.
Set export still refuses estimated bounds or placeholders without the
usual explicit handling. Actual framing, occlusion, paths, safe staging
and asset appearance need independent live checks. `visualConfirmed`
and `worldClearance` are null.

Offline tests: `node --test tools/tests/screen-stage.test.mjs` independently
reprojects solved boxes, checks a pitched-camera floor constraint and
cross-role depth ordering, and exercises the real disconnected MCP tools.
