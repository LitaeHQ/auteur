# Follow authored action with an editorial crop

The same master may need a portrait crop that follows a subject
instead of centering the whole image. `reframeTrack.plan` uses
supplied screen-space boxes to move a crop while protecting other
requested regions and respecting pan-rate caps. It looks ahead
rather than discovering too late that the next composition can't
be reached. It doesn't analyze, crop or edit footage itself.

## Keep a moving sign in the portrait safe area

This invented master is 16:9. The preferred beginning is farther
left than the pan cap allows if the crop is going to reach the next
mark. The outgoing plan compromises that preference, not the
protected safe area.

```js
const a=reframeTrack.plan({
  sourceAspect:16/9,outputAspect:9/16,retained:[1,.8],
  maxPanUVPerS:[.14,.14],
  shots:[{id:"walk",protect:{sign:[.18,.15,.82,.85]},keys:[
    {atS:0,prefer:[.2,.5],boxes:{sign:[.22,.35,.34,.65]}},
    {atS:2,boxes:{sign:[.45,.32,.56,.64]}},
    {atS:4,boxes:{sign:[.6,.33,.72,.69]}}
  ]}]
});
if (a.state!=="planned") return a;
const f=reframeTrack.frame(a,1);
const off=reframeTrack.view(a,1,{pos:[0,0,1.3],rotDeg:[0,0,0],fov:48});
return {a,crop:f,proxyView:off};
```

The crop uses the full height and about .316 of the source width.
It starts centred horizontally near .272 instead of the .2
preference. Its mid-move horizontal pan peaks at .14 source-image
widths per second. The protected sign stays in its authored
portrait safe area throughout the modeled interpolation. The
optional compatible `proxyView` is an off-axis view, not a swivel
toward the new centre.

## Specify the trim, protect zones and cuts

- `sourceAspect` and `outputAspect` are width/height (.4–4).
  `retained` is an ordered list of 1–8 fractions, each relative to
  the maximum crop of the desired output aspect that fits the source.
  The first feasible size wins and remains fixed through the edit.
  It is an output-size choice, not a source-camera zoom.
- Give 1–6 `shots`, each with `id,protect,keys`. Protected role maps
  name 1–8 roles and their destination-normalized increasing
  `[left,top,right,bottom]` safe zones. At each key give
  `{atS,boxes}`, one required source-normalized rectangle per
  role. The first shot starts at zero seconds; every later shot's
  first key is exactly the previous shot's last key. The same
  cut clock may have different incoming and outgoing roles.
- Optional `prefer:[u,v]` (default mean role centre) is a soft crop
  centre in the **source** picture. Optional `pin:[u,v]` is hard.
  `maxPanUVPerS:[x,y]` caps movement per source-image width/height,
  not a Euclidean magnitude or physical angular speed. The cap
  applies **within a shot**, not to the jump at a declared cut.
- `ease:"smooth"` (default cubic smoothstep) or `"linear"` applies
  to both the authored box track and crop centres. Reconstruct the
  timing of your supplied boxes appropriately. True box motion
  between sparse marks is not measured. Smooth mode has zero
  pan at each key, without an acceleration continuity claim.
- `reframeTrack.frame(a,atS,side)` returns the crop and transformed
  boxes. At a cut use `"left"` to inspect the outgoing shot; the
  default `"right"` chooses the incoming shot. Pan is null at
  a cut, and at internal keys of a linear track where the rate
  may jump.

## Preview a crop without moving the eye

For invented pinhole cameras, `reframeTrack.view` derives a
cropped optical centre and vertical FOV from a supplied
`{pos,rotDeg,fov,opticalCenter?}`. The geometry is the crop of
the original view; pose is untouched. Pass that result to
[playblast](proxy-playblast.md) at the returned output aspect.
If the optical centre falls outside the crop or its new FOV is
outside the renderer range, the virtual preview explicitly refuses.
That does **not** make the 2D crop invalid for your own image editor.
It won't quietly use an equivalent-looking but different camera.

Each safe zone gives an interval for the crop centre at each key.
The planner propagates reachable intervals under the per-axis
speed caps, works backward to avoid future dead ends, then selects
near the preferences. Between keys, the transformed containment
inequalities are affine in the shared interpolation parameter,
so the declared boxes stay inside without a sparse sample assumption.
That proof is conditional on supplied tracks. It does not establish
actual subject visibility, held continuity, scene content outside
the boxes, unpainted source margin, or any real camera movement.
`visualConfirmed` stays null.

`node --test tools/tests/{reframe-track,frame-fit,image-stabilize,proxy-playblast}.test.mjs`
covers look-ahead, cut handling, camera projection equivalence and one
disconnected test with actual wide and portrait proxy PNGs.
