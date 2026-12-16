# Find the moving body behind an authored pair of foot tracks

The feet can follow their intended marks while the pelvis moves in a
way that leaves no support or folds the swinging knee. `rootShift`
takes the existing tip paths and planted phases and **finds** a motive
body track, rather than evaluating a body track that another artist
already guessed. It is a slow-staging geometric rehearsal: an
authored projected centre of mass stays over the appropriate model
support polygon throughout the shot.

```js
const p=rootShift.plan({durationS:2,feet:{
  left:{keys:[[0,[-.17,0,0]],[.4,[-.17,0,0]],
              [.7,[-.17,.23,.09]],[1,[-.17,.46,0]],[2,[-.17,.46,0]]],
        plants:[[0,.4],[1,2]],offset:[-.15,0,0],pole:[0,1,0],lengthsM:[.5,.5]},
  right:{keys:[[0,[.17,0,0]],[1.3,[.17,0,0]],
               [1.55,[.17,.23,.09]],[1.82,[.17,.46,0]],[2,[.17,.46,0]]],
         plants:[[0,1.3],[1.82,2]],offset:[.15,0,0],pole:[0,1,0],lengthsM:[.5,.5]}
},root:{heightsM:[.79,.84]}});
if (p.state !== 'planned') return p;
const x=rootShift.track(p);
return {transfer:p.supportPhases,halfway:rootShift.at(p,.7),body:x.bodyTrack};
```

Here the pelvis goes over the right shoe while the left tip swings,
then transfers across while both are planted, arriving over the left
shoe before the right swings. Fast unconstrained motion is deliberately
not modeled as flying or recovering balance.

## Describe the character

- `durationS` is .12–24 s. Give `left` and `right` `keys` of
  `[atS,[x,y,z]]` world tip positions in metres, 2–12 per role,
  each covering both boundaries. `plants` gives 1–6 ordered
  `[fromS,toS]` intervals where the authored tip must stay exactly
  fixed. Their union with the tip keys may use at most 16 distinct
  times, at least 4 ms apart.
- `lengthsM` is two leg link lengths; `offset` is pelvis-local hip
  offset and `pole` the pelvis-local bend direction. `flexDeg`
  defaults to [5,155]° from straight and `minPoleAngleDeg` to 8.
  With `root.yawDeg` these local directions rotate together.
  `soleHalfM:[x,y]` defaults to `[.085,.15]` and `yawDeg` on
  each foot gives its sole heading in world coordinates. Sole
  rectangles are projected horizontally at planted tip marks.
- At each clock time the search makes XYZ candidates from each foot's
  XY and their midpoint, with optional world `root.shiftsM`
  (default `[[0,0],[0,-.045],[0,.045]]`, up to six). Candidate
  elevations add each `root.heightsM` (default `[.84,.77,.91]`)
  to mean tip height. Add up to four heights. The first is preferred,
  and too coarse a lattice can miss a good root.
- `root.comOffsetM` is a supplied pelvis-local XY offset (default
  `[0,0]`), not inferred mass or physical support.
  `supportMarginM` (default .025) insets the convex hull of active
  sole rectangles. `maxSpeedMps` (default 2.6) caps root motion;
  `travelPenalty` (default .25) trades centre preference for shorter
  total movement on the finite lattice.

Every connected pair of candidate roots certifies both complete
linear relative leg spans, not just the two poses. Closest/farthest
reach and worst pole alignment can occur between their endpoints.
The support hull is constant within each open phase and convex:
its endpoint support tests enclose the entire linear root
segment. At a contact change the continuous root must lie in both
adjacent allowable support regions. Flight phases are unsupported.
`blocked` can mean missing authored support or no compatible root
in the supplied finite lattice, not that no continuous pose exists.
A capped search (`budget`, default 20,000 edges) is `inconclusive`.

`rootShift.at` returns the modeled pelvis, hips, knees, foot tips
and support margin. `rootShift.track` exports the original body
track and, only if size limits permit, a ready
[`limb.plan`](limb-contacts.md) spec. Its whole-shot foot target
tracks describe geometry even during swing, **not** sole support.
The full body track is still returned if too long for `limb.plan`.
Both calls need the original successful result in one invocation.

This doesn't estimate force, inertia, acceleration, body or sole
collision, actual contacts, engine animation, physical balance
or appearance. For a virtual shoe envelope near risers, run a
separate `soleTransfer` rehearsal against the intended geometry.
