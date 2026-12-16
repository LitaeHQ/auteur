# Stage a stereoscopic proxy shot

Use `stereoRig.plan` when you want two perspectives of the same take, not
two separately aimed cameras. It solves a left/right separation and screen
plane that preserve your geometric framing and depth limits for the whole
declared movement. Then `stereoRig.preview` renders both eyes on one labelled
[proxy contact sheet](proxy-playblast.md). It isn't a stereo display, full
editor, physical camera recommendation, or substitute for game footage.

## Check the foreground and background separately

Run this entirely offline. The sign moves closer as the camera slides
forward. The plinth should retain negative disparity, but the sign may
have more positive disparity. Supply your own signed bounds; the numbers
below are illustrative constraints, **not viewing-comfort targets**.

```js
const p=stereoRig.plan({
  view:{pos:[0,0,1],rotDeg:[0,0,0],fov:48,aspect:16/9},
  subjects:{
    card:{min:[-.3,-.05,-.3],max:[.3,.05,.3],
      frame:{pos:[-.25,3,1],rot:[0,0,20]}},
    plinth:{min:[-.4,-.3,-.5],max:[.4,.3,.5],
      frame:{pos:[.3,9,1],rot:[0,0,0]}}
  },
  keys:[{atS:0},{atS:2,eye:[0,.3,0],shifts:{card:[.3,-.8,0]}}],
  baselineM:[.04,.24],convergenceM:[2,12],disparity:[-.012,.025]
});
if (p.state!=="planned") return p;
const f=stereoRig.frame(p,1);
const a=stereoRig.preview(p,1,{focus:["card","plinth"]});
return {choice:p.choice,bounds:f.bounds,order:a.eyeOrder,proxy:a.review};
```

This finds a baseline of about 0.126 m and a convergence distance of
3.877 m. At the end, the nearest sign corner bounds positive disparity;
the farthest plinth corner at the start bounds negative disparity. If
you set the minimum baseline to 0.15 m, the tool reports the conflict
instead of going ahead at a smaller baseline or dropping the plinth.
At the midpoint sample above, the model has a read-through difference:
the sign fully covers the plinth in the left eye, and leaves part exposed
in the right eye. Both poses still satisfy the geometric frame and depth
bounds. Looking only at `stereoRig.frame` projections would miss that.

## What to supply

- One centered master `view:{pos,rotDeg,fov,aspect}`. Coordinates are
  world metres, rotations are ZXY `[pitch,roll,yaw]` degrees, the FOV
  is vertical (10–130°), and the ratio is width/height (0.4–4).
  Both eyes share rotation; there is no toe-in.
- 1–8 named `subjects`: world points `{pos}`, or positioned local
  boxes `{min,max,frame:{pos,rot}}` like [setLayout](set-layout.md) returns.
  Each may require a shared `rect:[left,top,right,bottom]` in both eyes,
  in normalized top-left image coordinates. The default is the whole
  image. Boxes keep their declared orientation throughout.
- Optional `keys` (1–12, starting at 0 s, strictly increasing through
  120 s) give `eye` offsets and per-role `shifts` as world translations.
  They are absolute offsets from the supplied master/subject, with
  zero for omissions, not hold-last. Interpolation is linear; no keys
  describes a still at 0.
- `disparity:[min,max]` means `uLeft-uRight` as a fraction of image
  width, negative behind the convergence plane and positive in front.
  The range must include zero and be inside [-.25,.25]. This is a
  maximum permitted envelope, not a requirement that every scene
  uses the whole range or that a named subject has a given sign.
  `baselineM:[min,max]` (default [.04,.24]) allows 0–2 m with a positive
  maximum. A zero minimum can produce a degenerate mono pair.
  `convergenceM:[min,max]` (default [.5,50]) allows .05–500 m.
  `nearM` and `farM` default to .05 and 500 m and constrain every
  corner, in optical depth. These are geometric planning limits;
  the proxy raster's clipping remains .05/500 m.

## Read the result before you render

The parallel eyes move apart on the master's right axis. The principal
points shift in opposite directions, giving zero disparity at
the chosen screen plane with no vertical disparity. For a fixed rig,
perspective and horizontal disparity inequalities reduce to plane
constraints; checking corners at each end of a linear interval covers
the whole interval. The solver maximizes baseline (within floating-point
precision), then centers the optical shift in its remaining feasible
interval. It doesn't optimize display comfort or apparent physical scale.

Use `stereoRig.frame(p,atS)` with the original successful plan from the
same invocation. It returns world views, posed boxes, and independent
bounds for each eye plus signed disparity min/max for each subject. A
blocked plan returns constraint witnesses and can report a maximum
feasible baseline lower than your minimum. A crop or clip failure in
the master cannot be rescued by opposite horizontal shifts.

Use `stereoRig.preview(p,atS,{width,height,focus,attach})` for one
side-by-side proxy sheet (left then right). Defaults are 256×144
per eye; choose dimensions within the playblast limits with exactly
the authored aspect. Points don't paint. A drawable role can still be
hidden. To preview different authored samples over time, call this at
those times and inspect the separate sheets. Direct `playblast.sheet`
also accepts the returned `view` with its optional normalized
`opticalCenter:[u,v]`; leaving it out stays centered at [.5,.5].

No actual visibility, game operation, motion clearance, stereo hardware
settings, or comfort is certified. `visualConfirmed` and `runtimeCamera`
stay null. Tests compare independent projections and decode the two
eyes in an actual disconnected MCP PNG:
`node --test tools/tests/{stereo-rig,proxy-playblast}.test.mjs`.
