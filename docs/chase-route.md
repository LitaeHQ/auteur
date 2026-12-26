# Timed Chase Route: move through a moving authored set

Use a supplied moving proxy scene to choose one **continuous
moving-camera take**. The actor is already blocked: the planner
doesn't change the source action, move a prop, cut away, or turn a
failed shot into accepted footage.

```js
const p=chaseRoute.plan({
  name:"Transfer through moving scenery",fps:24,frames:24,
  boxes:{
    parcel:{pos:[0,0,1.3],min:[-.25,-.2,-.25],max:[.25,.2,.25]},
    screen:{pos:[1.6,-1.7,1.4],min:[-.3,-.05,-.3],max:[.3,.05,.3]}
  },
  motion:{
    parcel:[{frame:0,pos:[0,0,1.3]},{frame:24,pos:[.6,.3,1.3]}],
    screen:[{frame:0,pos:[1.6,-1.7,1.4]},{frame:24,pos:[-1.6,-1.7,1.4]}]
  },
  gates:[
    {frame:0,eyes:{a:{pos:[-1,-5,1.85]}}},
    {frame:12,eyes:{b:{pos:[0,-5,1.5]},rise:{pos:[0,-5,2.8],penaltyM:.05}}},
    {frame:24,eyes:{c:{pos:[1,-5,1.85]}}}
  ],
  aim:{weights:{parcel:1}},
  sight:{center:{role:"parcel",local:[0,0,0]}},
  formats:{wide:{raster:[160,90]},portrait:{raster:[99,176]}},
  fovs:[43,49],
  limits:{speedMps:4,climbMps:4,joinDeltaMps:6}
});
if(p.state!=="planned")return p;
const native=chaseRoute.handoff(p);
const preview=chaseRoute.preview(p,{format:"portrait",previewFps:8});
return {route:p.route,packageKey:native.routeKey,artifacts:preview.artifacts};
```

## Plan or recheck the same moving shot

- The camera may only use the 1–6 expressly offered eye positions at
  each exact native gate. Supply 2–10 gates from frame 0 through the
  terminal shot frame, at least 50 ms apart. Camera center and each
  box pivot move linearly between their own supplied keys; the box
  orientation is fixed. At most 12 boxes, 4 watched roles,
  8 declared local sight points and 120 native frames are supported.
  Weight those watched roles for camera aim; the optional constant
  aim offset is in authored world metres.
- Offer legal fixed vertical FOV numbers in ascending order, and up
  to three independent delivery rasters with safe rectangles,
  `minProjectedPx` and `minVisible` thresholds. These are native
  pinhole previews at the named aspects, not a fictional cropped
  version of already-captured media. The planner tests the
  narrowest offered qualifying lens first. It then traverses the
  permitted path with minimum model distance plus optional author
  penalties `penaltyM` (metre-equivalent), preferring a smaller
  velocity jump on an otherwise tied path.
- `limits` bounds model body radius, translational speed, ascent/
  descent speed, velocity change between adjacent edges, pan,
  tilt and work. A *velocity-change limit* is not smooth
  acceleration or dolly motor behavior; no unapproved easing or
  smoothing is substituted. `edgeBudget` and `rasterBudget` can
  lower the planning effort; an unknown outcome is not called
  impossible or exported as a verified camera. Confirmed and
  inconclusive limits are distinct.
- An eye must stay outside the conservatively inflated oriented
  proxy volumes. For each fixed-rotation moving blocker, transform
  eye and target into that blocker's moving frame and check the
  entire piecewise-linear chord. A degree/rate/safe-frame audit
  independently checks all watched box corners over every edge in
  each format. Required local sight points must remain clear
  throughout; merely passing their integer renders is not enough.
  Report microframe coordinates as well as readable fractional
  frames for any analytic mid-piece refusal.
- Independently render **every** integer native frame on the
  selected path at each output raster. A declared ray can be clear
  but too much of its required box hidden at the current optical
  scale. When that happens, eliminate the exact failed edge and
  resume the graph search. Camera radius, ray clearance and
  sampled pixel coverage are separate guarded measurements.
- `chaseRoute.edge(brief,{fromFrame,from,to,fov,format,samples})`
  can render up to six diagnostic frames of a legal offered edge
  including fractional samples, regardless of whether that route
  qualified. These images only explain failures; they never become
  a successful route. `chaseRoute.check(brief,draft)` reruns all
  constraints and native images independently, using only
  the explicitly chosen eye names and authorized lens.

## Editorial handoff

The same-run original plan can be sampled at a native frame
coordinate, rendered through Animatic, or exported as
`auteur.chase-route/1`. Its native edit keeps the scene on one
single take and preserves source-coordinate cue frames. Return
`chaseRoute.handoff(original).turnover` alone if copying it through
MCP, and pass that JSON to the existing `tools/export/export-edit-otio.mjs`
CLI. The OTIO file contains intentional **MissingReference**
placeholders. No synthetic APNG is linked as actual camera footage.

The full fixture in `tools/tests/chase-route.test.mjs` lifts over
the moving screen while the wide and tall clips follow the parcel.
A deliberately adversarial control clears both native frames 24
and 25, but hides the entire parcel near 24.5. The analytic gate
refuses it, and an independently decoded three-up diagnostic shows
144, 0, and 144 visible parcel pixels. A separate moving trolley
touches the inflated eye body between the same native frames without
being treated as an optical failure. All examples are modeled
authoring, not continuous photo visibility or live clearance.
