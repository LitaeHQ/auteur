# Move the same scene to a matched set

If three marks in a new room look like the ones where you authored a scene,
don't rotate the camera and move all the props by eye. Use
`stageMatch.plan` to fit their shared local frame, then independently check
other marks. A successful match lets `stageMatch.transfer` move the set,
the route, the prop motion and the camera poses together.

```js
const fit = stageMatch.plan({
  marks:{
    apron:{from:[0,0,1],to:[30,20,3]},
    wing:{from:[4,0,1],to:[30,24,3]},
    rear:{from:[0,3,1],to:[27,20,3]},
    chalk:{from:[4,3,1],to:[27,24,3],check:true},
  },
});
if (fit.state !== "matched") return fit;
const r = stageMatch.transfer(fit,{
  layout:{spec:mySet,anchor:"deck",worldKeepOut:destinationBoxes},
  motion:{spec:myPropScore,worldKeepOut:destinationCircles},
  route:{spec:myCastRoute,obstacles:"carry"},
  views:{wide:{pos:[0,-6,3],target:[0,0,2],fov:48}},
});
if (r.state !== "planned") return r.sections;
const movedSet = stageMatch.draft(r,"layout").spec;
const movedView = stageMatch.draft(r,"views").spec.wide;
return {movedSet,movedView};
```

This example turns the scene +90° and shifts it horizontally and upward.
Camera positions and aim points move together, so authored framing is
unchanged relative to the carried set. Static prop pivots, model-local
sizes, route and prop-motion timings are not rescaled. The
example inputs are synthetic.

## Match the marks, don't guess the fit

- Enter 3–8 **fit** pairs and 1–3 `check:true` pairs. All coordinates
  are world XYZ in metres. Pair the same named feature on each set.
  Correspondences may come from reviewed
  [landmark reconstruction](landmarks.md) or another supplied survey.
  A quantitative fit cannot establish that the points really are the
  same feature or that they are still there.
- Spread the fit marks across a visibly non-collinear floor region,
  not just the two ends of a tape measure. The solver enforces
  `minSpanM` (0.75 m), `minWidthM` (0.3 m) and
  `minSeparationM` (0.12 m by default). Width is the largest minimum
  triangle altitude among the fit marks. Both arrangements must have
  the required span and width. A check mark that duplicates or is too
  close to a fit mark on either set does not establish independent
  support. Chirality of the source's best-spread triangle must agree.
- `maxFitM` (0.10 m) is the worst permitted XYZ residual for a fit point.
  `maxCheckM` (0.15 m) independently gates each unused check mark.
  No fitted pose is returned for a blocked or ambiguous match. The
  model supports one proper yaw and translation, no stretch, reflection
  or tilt. If stage dimensions differ, redesign the set rather than
  stretching the transfer.
- If necessary, `maxOutliers:1` tries omitting one **fit** mark, with
  at least five supplied and four remaining. A successful alternative
  must pass the same check marks, and the omitted observation must be
  clearly inconsistent with it. If two different exclusions remain
  plausible, the result is `ambiguous`. Check marks are never omitted.
  Keep them independent in how you obtain them too; re-marking the same
  pixel is not independent validation.

## Keep destination context separate

- **Layout:** the retained relative keep-outs co-move with your set.
  Supply `worldKeepOut` for newly measured world-fixed boxes even when it
  is explicitly empty. The rebound layout is revalidated by
  [`setLayout.rebase`](set-layout.md).
- **Prop motion:** the stage anchor and yaw move, while local pose beats
  and their duration stay unchanged. Replace old absolute exclusion
  circles with destination `worldKeepOut`; the
  [motion plan](stage-motion.md) runs its destination checks again.
- **Cast route:** set `obstacles:"carry"` only for intentional
  set-local geometry traveling with the design. To change it for a new
  site, supply destination-local rectangles (or an explicit empty
  array). [`blocking.routeCast`](cast-routes.md) replans on that basis.
- **Views:** pass 1–6 named cameras with a world `pos,target,fov` and
  optional `rollDeg`, or a world `pos,rotDeg,fov`. FOV and roll are not
  retuned. Only their transforms are checked; a new wall can still
  block the moved view.

The report gives separate downstream verdicts. If one requested part is
blocked or unresolved, the packet yields no drafts. Conversely, success
doesn't cross-check separate planners against one another: for example,
the moving prop can still intersect a separate static set. Do not copy
terrain, clearance, material, identity, live-take or lighting claims from
the source stage. No call spawns or moves anything. The destination
camera still needs world clearance and separate live footage when
available. You can compare the two designs in
[`playblast.sheet`](proxy-playblast.md) using only supplied proxies.

`node --test tools/tests/stage-match.test.mjs` exercises outliers, the
independent check, mirrored or rescaled input, destination blockers,
proxy picture invariance and a disconnected MCP chain from landmark
reconstruction to a transferred proxy PNG.
