
# Find the part of a moving shot that stays clear

A moving foreground flat can hide a character for a fraction of a
second even when the first and last rehearsal poses look clear.
`viewWindow` checks named proxy landmarks for the whole required
beat, including between the action keys. It works with translating
cameras, subjects and oriented blocker boxes. It does not interpret
footage or certify that a real character will be visible.

In this invented set a slim wing crosses the straight-on camera's
view of the face. The sideways camera keeps that one marker clear
through the line, while changing its position during the beat.

```js
const b={
  durationS:2,
  views:{
    straight:{pos:[0,0,1.3],rotDeg:[0,0,0],fov:60},
    side:{keys:[[0,[3,0,1.3]],[1,[3.2,.12,1.4]],[2,[3,0,1.3]]],
      rotDeg:[0,0,0],fov:60}
  },
  targets:{actor:{pos:[0,6,1.3],marks:{face:[0,0,0]}}},
  blockers:{wing:{keys:[[0,[-1,3,1.3]],[2,[1,3,1.3]]],
    min:[-.09,-.1,-.5],max:[.09,.1,.5]}},
  beats:{line:{fromS:0,toS:2,must:["actor:face"]}}
};
const p=viewWindow.plan(b);
const detail=viewWindow.audit(b,{view:"straight",beat:"line"});
return {selected:p.view,straight:detail.windows,failure:detail.beats[0].firstFailure};
```

The blocked interval on the straight-on camera is 0.908–1.092 s,
including contact at both boundaries. This is a geometric reason to
prefer the side camera, not an opinion about its composition.

## Describe the view, marks, and blockers

- Set `durationS` to .01–180 seconds. Each camera, target or blocker
  has either static world `pos:[x,y,z]`, or 2–16 strictly increasing
  `keys:[[atS,[x,y,z]],...]` spanning exactly 0 to the duration.
  Positions in metres are interpolated linearly. There is no
  extrapolation or automatic search for new camera positions.
- Supply 1–6 named `views` in preference order. Each has fixed
  `rotDeg:[pitch,roll,yaw]` in Auteur's ZXY convention (default
  `[0,0,0]`, looking along +Y), vertical `fov` of 10–130°, optional
  `aspect` (default 16/9), `nearM` (.08 m), `farM` (300 m) and
  `safe:[left,top,right,bottom]` (default whole image).
  The view can truck or rise, but it does not pan, roll or zoom between
  keys. Framing is an inclusive normalized rectangle and axial depth.
- Give 1–6 named `targets`, each with up to 8 distinct `marks`
  in local XYZ metres (24 marks total). A target's optional fixed
  `rotDeg` carries all its local marks. For example, on a supplied
  performer pivot, add head and two hands as separate markers.
  Refer to them in the beat as `performer:head`, etc. This is not a
  skeleton or a projection of complete subject silhouettes.
- Optional `blockers` are up to 12 named opaque oriented boxes with
  local `min/max` about a declared pivot, static `rotDeg`, and the
  same position track format. They can translate simultaneously with
  a camera and target, but they cannot rotate or deform during the
  shot. `padM` (default .002, up to .5) expands every blocker side.
  Do not describe a transparent pane as an opaque blocker if the
  argument depends on seeing through it.

## Ask for a beat, not a few isolated poses

Each named `beat` has inclusive `fromS,toS`, with equality allowed for
a single cue. Every mark in `must` must stay framed and unobstructed.
An optional `pool` sets alternatives, with at least `minPool` visible
at every instant (default the entire pool). One pose can satisfy the
pool using a different landmark from another. A constraint requiring
the same landmark throughout belongs in `must`. No mark may be
listed twice in one beat.

Between consecutive motion knots, camera-relative landmark and box
coordinates are affine. Frustum boundaries are linear in time.
A finite landmark ray meets a moving blocker via slab fractions with
affine numerators and denominators. Their order can change only at
isolated linear or quadratic events. The planner partitions the
beat at those events and checks the open intervals and the boundaries
separately, within floating-point tolerance. Testing only keyframes or
frame samples would miss some of these events. A grazing box contact
on the finite ray is blocked, even if it is an isolated instant and
does not lower the visible duration. A box beyond the landmark does
not block the finite ray; being inside a modeled box does.

`planned` selects the first authored view meeting all closed beats.
It is not a composition ranking, and later views are not evaluated.
`blocked` means no supplied view passed these constraints. An
`inconclusive` result hit `maxWork` (default 160,000; maximum 500,000)
and does not recommend an unchecked view. Shorten the required beats,
cut irrelevant blockers, or test each camera separately.

`viewWindow.audit` reruns one authored view against the current
geometry. Include `beat` to page that beat's `windows` with
`from,limit` (1–16 windows). `includesFrom/includesTo` describe
open or closed boundaries; an exact instantaneous obstruction has
equal ends. Integer `fromNs/toNs` preserve small modeled windows when
seconds are rounded in chat; they do not represent measured clock precision.
A visible window means the **beat rule** passed there,
not that every optional mark was visible. `firstFailure` identifies
sampled model causes and separately labels a frame-edge failure or an
occluding box. Return compact fields from large calls. Recheck any
change to camera, geometry, timing or the beat policy.

No meshes, pixels, lens distortion, evolving camera orientation,
runtime observations or game actions are established. Keep actual
appearance and who/what was seen separate. Verify the math and public
disconnected flow with `node --test tools/tests/view-window.test.mjs`.
