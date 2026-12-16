# Rehearse a shot through a finite mirror

`reflection.plan` helps choose an authored camera view when a virtual
prop should appear in a mirror, but not directly in frame. A good
ordinary camera angle may see the target **past** the mirror. This
offline model checks the mirror aperture and direct framing separately.
It cannot discover a game material that reflects or verify what the
game actually renders.

## Choose a camera for a reflection-only shot

Ask **help** for `reflection.plan`, then use **run**. The box is behind
both camera positions; only the second can see its modeled reflection
through the narrow opening.

```js
const spec = {
  mirror:{center:[0,6,1],right:[1,0,0],up:[0,0,1],sizeM:[1,2]},
  subjects:{
    bust:{min:[-.5,-.5,-.5],max:[.5,.5,.5],frame:{pos:[2,-2,1],rot:[0,0,0]}}
  },
  views:[
    {id:"centred",pos:[0,0,1],target:[0,6,1],fov:48},
    {id:"offset",pos:[-1.5,0,1],target:[0,6,1],fov:48}
  ],
  goals:[
    {id:"reflection-only",role:"bust",minReflected:.9,minFrameArea:.001,maxDirect:0}
  ]
};
return reflection.plan(spec);
```

The centred view misses even though the virtual box projects somewhere
on screen: the rays don't meet the finite opening. The offset view
fits the authored goals. Add `inspect:"centred"` to see the losing
view without changing the choice. Move the actual subject in front of
the camera and a reflection might remain, but the **direct** condition
may now fail. Looking through a planned mirror is not an occlusion test.

## Inputs and outputs

- **Mirror:** `center` is world metres. `right/up` are perpendicular unit
  world directions defining an upright, horizontal, or angled plane.
  Their cross product points to the reflecting side towards the
  camera and subjects. `sizeM:[width,height]` is 0.05–30 m. Only a
  finite, rectangular, single ideal planar bounce is modeled.
- **Subjects:** supply 1–6 oriented boxes with local `min/max` around
  the pivot and world `frame:{pos,rot}` in metres/XYZ order-2
  degrees. A [layout mark](set-layout.md) can provide an authored
  box. Use its already-scaled extents once. A subject crossing or
  touching the mirror is unresolved in this model; wholly behind the
  reflecting side gives no modeled reflection.
- **Views:** use 1–8 distinct IDs, world `pos,target` and vertical
  `fov` of 10–130°. Optional `aspect` (0.25–4, default 16/9)
  affects projection. For a vertical or deliberately rolled shot,
  supply a world `up` vector not parallel to the look direction.
  A mirror crossing the near plane or a camera too close to the
  wrong side yields no usable aperture, not a visibility failure.
- **Role goals:** choose any of `minReflected`, `minFrameArea`,
  `maxDirect`, or a `region` normalized rectangle (default
  `minInRegion:1`). These are fractions 0–1.
  `reflectedFraction` compares the portion inside mirror **and**
  safe frame to the complete projected virtual box silhouette.
  `frameArea` compares that surviving area to the entire image.
  `directFraction` is the part of the ordinary box projection inside
  the safe frame. It is not a self-occlusion judgment. If the
  direct silhouette straddles the near plane, it is unresolved.
  `inRegion` means the fraction of surviving reflection inside that
  screen region. Thus a small bright fragment inside a region cannot
  satisfy a separately specified large minimum reflected fraction.
- **Pair goals:** `{id,pair:[a,b],maxOverlap}` limits the ratio of
  intersecting reflected outlines to the smaller surviving outline.
  Both shapes must exist. It says nothing about which meshes occlude
  one another. Keep the 1–16 explicit goals separate.
- **Result:** the safe rectangle subtracts `margin` from all four
  normalized edges (default 0.05). Use `inspection` to see its
  intersection with the projected mirror, subject outlines and a
  single centre ray intersection in mirror-plane metres. No centre
  ray proves the rest of the outline. The chosen qualifying view
  has the most room to its tightest declared condition; ties keep
  author order. Results without a feasible modeled candidate remain
  blocked, with individual misses and unresolved evidence indicated.

Before a real scene, check the actual surface supports the intended
reflection, clear camera paths, both ray legs, mesh positions, camera
framing and pictures. Reflection probe approximations, portals, tinted
glass, curved mirrors, Fresnel behaviour and multiple bounces are
outside the model. A screen-space reflection can omit off-camera objects;
a reflection-only draft does not establish that its real surface supports
such a shot. The tool uses unrounded geometry for constraints; displayed
outlines are rounded. `visibility` and `reflectivityConfirmed` are always
null. Neither the plans nor the outlines operate a camera or claim a
visible reflection.

`node --test tools/tests/reflection-plan.test.mjs` exercises the analytic
cases and a real disconnected MCP cross-tool layout. No game, actual
reflection material, or rendering is checked.
