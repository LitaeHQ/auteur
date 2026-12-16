# Design a graphic match cut between two physical props

A texture on a small counter sign can cut to a similarly shaped mark on a
large wall sign. Copying their world pose will not line up the two pictures.
`graphicMatch.plan` uses **named matching points on supplied flat artwork
faces**. It finds a replacement model pivot for a second, fixed camera, then
checks a separate mark you did not use for the fit. It does not paint or
read an actual logo, move the camera, prove a silhouette, or edit footage.

This simple draft matches a sign in a different location. The asset name,
artwork, cameras and poses are invented; for a real draft supply your own
model bounds and face marks.

```js
const box = {min:[-.8,-.08,-.55],max:[.8,.08,.55]};
const marks = {
  high:[0,-.08,.38], left:[-.6,-.08,-.3], right:[.6,-.08,-.3],
  seal:[.22,-.08,.1],
};
const firstView = {pos:[0,-5,1.4],target:[0,0,1.4],fov:48};
const insertView = {pos:[20,-5,1.4],target:[20,0,1.4],fov:48};
const draft = graphicMatch.plan({
  reference:{camera:firstView,box,marks,face:"back",pose:{pos:[0,0,1.4]}},
  replacement:{camera:insertView,asset:{model:"new_sign",source:"model",box},
    marks,face:"back",yaws:[0],scales:[1]},
  fit:["high","left","right"], withheld:["seal"],
});
if (draft.state !== "planned") return {reason:draft.reason, fit:draft.fit,
  marks:draft.withheld, diagnostics:draft.diagnostics};
return {pose:draft.pose,marks:draft.withheld,
  buildDraft:setLayout.export(draft.spec,{anchor:"matchStage",name:"insert-sign"})};
```

The fixture enters at a different world coordinate but its predicted artwork
marks coincide in the new view. An actual cut will still differ in background,
lighting, colors, mesh outlines, actors and motion. The different scene does
not become an observation merely because the numerical match is close.

## Supply artwork and resolved cameras

- Both cameras are zero-roll world `pos,target,fov` views, aimed at least
  five degrees away from vertical. `fov` is vertical; a shared `aspect`
  (default 16/9) gives both apertures the same output proportions. Set this
  explicitly if the final edit uses another aspect. The source prop has
  the supplied `pose:{pos,yawDeg?,scale?}`, with unscaled model `box` around
  its pivot. The replacement names its model and an unscaled local box. All
  poses are upright. `source:"estimate"` still needs explicit estimate
  opt-in when exporting through `setLayout` later.
- Names in `fit` (3–8) and `withheld` (1–4) must be distinct and appear in
  both `marks` maps. The points can have different model-local coordinates
  on the two objects. The corresponding feature at each point is **your
  annotation**, not automatic recognition. Each map's marks must lie on
  one declared model face: `left`/`right` = −X/+X; `back`/`front` = −Y/+Y;
  `bottom`/`top` = −Z/+Z. Use a well-spread, noncollinear fitting set, and
  choose a withheld point away from the listed fitting marks. No folded
  canvas, UV remapping, stretch or arbitrary prop tilt is performed.
- Give distinct `yaws` (up to 24 choices in degrees) and uniform `scales`
  (up to 8, .01–1.99). Optional `preferredScale` (1 by default) breaks
  essentially equal matching scores before absolute yaw. The camera must
  face the declared flat (`minFaceCos` default .12). `depthM` limits the
  replacement pivot's **camera optical depth** (default [.25,100] m), not
  straight-line distance. If `floorZ` is set, the bottom of the upright
  replacement box is held exactly on that world level. That constraint
  is not a floor lookup, load or contact check.
- `margin` (default .04) keeps the entire model-box projection inside the
  safe viewport in both views. `fitToleranceUV` (.012) and
  `withheldToleranceUV` (.018) bound the worst normalized 2D landmark
  distance. These units are the normalized viewport, not pixels or visual
  similarity. If outline size also matters, set `maxBoxEdgeErrorUV` to
  limit any difference in the four projected bounding-rectangle edges.
  Matching that rectangle does not establish a matching mesh outline.
- Optional `keepOut` has up to 12 named world `{pos,yawDeg?,box}` records.
  `clearanceM` (default .02) uses the same supplied-box semantics as
  `setLayout`: the replacement is rechecked against these reserves. Existing
  unlocked props or camera path clearance are not inferred.

## Interpret the alignment before filming

For each listed yaw and scale, the fitting rays give linear constraints on
one model pivot. The solver eliminates the lateral coordinates and solves
optical depth, optionally enforcing the floor. It evaluates exact projected
landmark positions afterward rather than treating the linear fitting error
as a screen measurement. Bounded pose candidates that face away, cross the
frame or depth limits, flip the marks, fail bounds, or overlap a supplied
keep-out are rejected. Only training marks choose a winner. **If a withheld
mark fails, the whole plan is blocked; it does not switch to a candidate that
happens to fit that withheld mark.** Inspect the failed point before guessing
that a different fit would make a cut look right.

Two scales at different depths can legitimately yield identical projected
artwork. `diagnostics.trainEligible` counts candidates meeting the fitted
constraints, not independently proven valid poses. `boxAlignment` measures
bounding rectangles, not color or material similarity. Keep the
full-precision `draft.spec` in the same run for independent `setLayout`
verification; projected numbers rounded in chat may hide narrow errors.

To preview the cut, use `draft.proxies.reference` and
`draft.proxies.replacement` as distinct static model boxes in
[`animatic.render`](animatic.md), with each original authored view and an
[`editTime`](edit-time.md) cut between those sources. The proxy uses boxes,
not the actual graphics or pixels of either original take. Film and review
both real views separately if the production task reaches game access.
`visualVerdict` and `worldClearance` remain `null`; `executed` stays false.

`node --test tools/tests/graphic-match.test.mjs` independently projects an
oblique, pitched, fixed-floor case and uses real disconnected MCP to export
the replacement and encode a two-source proxy match-cut animatic. Its wrong
seal, wider silhouette, hidden face and clearance controls are deliberate.
