
# Compose an authored moving shot before opening the game

Use `framingFollow` when you have a camera rail and moving subject
proxies but still need to choose where to aim throughout the take.
It chooses fixed-lens framing and pan/tilt from an authored bank of
aim presets. It checks every corner of each needed proxy box across
the whole beat, not just at the key poses. It does not infer a better
composition from the footage or operate a camera.

In this invented exchange the first actor must be framed through
0.9 s and the second from 1.1 s. The planner uses that intervening
time to pan. A tighter pan-speed cap would make the shot fail.

```js
const b={
  durationS:2,
  eye:{pos:[0,0,1.3]},
  subjects:{
    west:{pos:[-3,6,1.3],min:[-.3,-.17,-.55],max:[.3,.17,.55]},
    east:{pos:[3,6,1.3],min:[-.3,-.17,-.55],max:[.3,.17,.55]}
  },
  presets:{favorWest:{weights:{west:1}},favorEast:{weights:{east:1}}},
  fovs:[44],
  limits:{panDegS:400},
  beats:{
    answer:{fromS:0,toS:.9,subjects:["west"],safe:[.4,.25,.6,.75]},
    reply:{fromS:1.1,toS:2,subjects:["east"],safe:[.4,.25,.6,.75]}
  }
};
const p=framingFollow.plan(b);
if(p.state!=="planned")return p;
const a=framingFollow.audit(b,p.draft);
if(a.state!=="checked")return a;
const frames=[.8,1,1.2].map(atS=>({atS,view:framingFollow.at(p,atS).view}));
const preview=playblast.sheet({boxes:b.subjects,frames,width:128,height:72,
  focus:["west","east"]});
return {choices:p.choices,transitions:p.switches,proof:a.state,
  preview:preview.image};
```

The two roles are only colored proxy solids in that contact sheet. No
rendered game appearance or camera access is implied.

## Supply rails, subjects and beats

- Set `durationS` to .05–120 seconds. Give `eye` and 1–5 named
  `subjects` each a static world `pos:[x,y,z]`, or 2–16 strictly
  increasing `keys:[[atS,[x,y,z]],...]` from zero through the duration.
  Positions in metres move linearly between keys. The camera path is
  supplied, not planned around obstacles.
- A subject is a box with unscaled local `min/max:[x,y,z]` relative
  to its declared pivot and optional fixed `rotDeg:[pitch,roll,yaw]`.
  Its proxy centre is computed from its corners, not presumed to be
  the pivot. The whole box translates. A posed rig, moving limb or
  turning object needs new conservative proxy bounds, not a claim that
  this model includes its changing shape.
- Supply 1–6 named `presets` in preference order. A preset's
  `weights:{subject:positiveWeight,...}` makes its aim point the
  weighted centre of those proxy boxes plus an optional world
  `offset:[x,y,z]`. Equal weights can hold a duo, and a height
  offset can aim toward a subject's upper body. Aim choices may
  change at the merged motion/beat knots. At most 44 merged knots
  are allowed, with at least 1 ms between each.
- Offer 1–6 ascending vertical `fovs`, 10–130°; the selected lens
  stays fixed for the entire take. Optional `aspect` (16/9 default),
  `nearM` (.08 m) and `farM` (300 m) set a rectilinear projection.
  `safe:[left,top,right,bottom]` is an inclusive normalized screen
  region, default [.05,.05,.95,.95]. Set preview dimensions to that
  same aspect if you want to compare it to the certificate.
- Specify 1–10 named `beats`, each with inclusive `fromS,toS`
  (at least .005 s), watched `subjects`, and optional `safe` box.
  Overlapping beats enforce both requirements. Gaps need no framing,
  but the camera rate limits still apply. The model has zero camera
  roll. Pose is continuous at the knots; its angular velocity can
  change abruptly. No acceleration control is claimed.

## What the between-key proof does

Within each merged interval the eye, subject corners and unnormalized
look direction are affine. The camera aims along the normalized look
direction and chooses a zero-roll basis. Analytic minimum direction
lengths keep the aim away from its pivot and the vertical pole. Pan
speed has an analytic maximum; tilt speed and changes of frame basis
are conservatively bounded. Those frame bounds enclose the projection
halfspaces for **every** proxy corner throughout each interval. When a
bound is loose the tool bisects the interval, checks actual interior
poses for contradictions and retries the enclosure. Samples alone
never provide a pass.

`limits:{panDegS,tiltDegS,headingM,aimM,maxDepth,maxWork}` controls
this test. Defaults for pan/tilt are 62°/s and 50°/s. The look direction
must have at least `headingM` horizontal length (.04 m) and
`aimM` total length (.15 m). The default bisection depth is 6
(range 0–10), and the work cap is 16,000 interval checks. Exhausting
one of those safeguards does not convert an unproved shot into a pass.

The search prefers the narrowest offered lens **with a certified
path**. At a given lens, it prefers fewer preset switches, then lower
sum of authored preference indices. `narrowerUnproven` means an
earlier lens remained uncertain; `objectiveProven:false` means an
unproved edge may hide a cheaper sequence. The picked shot still
requires proved edges everywhere. `blocked` means no offered framing
sequence satisfies the model; `inconclusive` means unresolved geometry
or budget. Failed diagnostics can name a subject, corner, beat, frame
edge and a concrete modeled timestamp.

`framingFollow.audit` rebuilds the exact certificate for the saved
`{fov,aims}` input against the given current brief. It does not accept
an old receipt in lieu of geometry. `framingFollow.at` needs the
original successful result in one invocation and returns a standalone
preview `view:{pos,rotDeg,fov}`; aspect accompanies the view separately.

This does not check occlusion, lens/focus behavior, camera collision,
runtime controls, live subject identity, mesh pixels or appearance.
The proxy render is a separate illustrative output, not proof.
`node --test tools/tests/framing-follow.test.mjs` checks analytic
between-key violations, an independent dense corner sweep on a valid
moving shot, view gates, and actual disconnected MCP proxy output.
