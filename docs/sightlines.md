# Which view should I inspect first?

Use `sightlines.compare` before moving a camera when a centre probe isn't
enough. It compares stationary views of **one** subject. Add `through` when
you *want* a particular object in front, for instance a screen between an
interviewer and the lens. A box can span a hole, and collision can be
missing or invisible. Only footage can answer what the shot looks like.

## Try it offline in MCP run

Both views point at the same box. Only the first looks through the proposed
divider. The second sees past its edge, even though its aim hasn't changed.

```js
const frame = y => ({pos:[0,y,0],rot:[0,0,0]});
const subject = {frame:frame(10), min:[-1,-1,-1], max:[1,1,1]};
const divider = {frame:frame(5), min:[-1,-0.05,-1], max:[1,0.05,1]};
const views = [0,4].map(x => ({pos:[x,0,0],target:[0,10,0],fov:60}));
return await sightlines.compare(subject, views, {through:divider});
```

This returns `source:"supplied"`, `state:"planned"`, `reviewOrder:[0]` and
zero rays. Supply actual `spatial.box` snapshots for the same calculation;
bounds are local metres and frame rotations are degrees. Even if the box
carries an entity, this mode never refreshes it.

## Ask about a loaded scene

For a stationary subject, use one to eight world-space look-at views
(`pos`, `target`, vertical `fov` of 10–130°; no roll or vertical look).
Or reuse a `cam.inspect` plan. This example requires existing named entities;
neither call moves the camera.

```js
const subject = await entity("interviewee");
const divider = await entity("screen");
const aspect = 16/9;
const draft = await cam.inspect(subject, {planOnly:true, aspect});
return await sightlines.compare(subject, draft.views, {through:divider, aspect});
```

Pass the same width/height `aspect` (0.25–4, default 16/9) to each call.
Omit `through` to look for uninterrupted probes instead. Use actual entities
in both slots for addon reads. Each prop can instead be `{entity,scale}`
for a supplied uniform size estimate about the pivot, never a measurement.
The report pins the handles used for the samples, not identities across runs.

## Read the evidence

- Each view gets a clipped model-box `screenBox` and `silhouetteCoverage`
  (fraction of the viewport, **not pixels of the mesh**). Samples are an
  interior point, left, right, up and down along chords of the clipped
  convex polygon. `uv` is normalized from top left; `depthM` is distance to
  the first intersection with the box on that ray. Near-plane cuts and
  offscreen views aren't sampled. Clipped views can be diagnostic, but
  don't make the shortlist.
- With `through`, `layer` compares the foreground box on that particular line
  with the subject's first surface: `ahead`, `overlap`, `deeper`, `miss`
  or `at-lens`. A foreground box deeper than the front surface isn't
  necessarily behind the whole subject. Offline `result` is `not-probed`.
- With entities, each ray uses `world.raycast` (all flags), ignoring the
  subject, ending **3 cm before** the subject box. `miss` means no reported
  collision on that segment. `intercept` means an unexpected hit at
  `hitM`; `by` is its handle, or null if unassigned. No attempt is made to
  infer surface type or opacity from a collision material.
- If the expected entity is hit at `layerM` within its predicted depth range,
  repeat the segment ignoring **only that entity**. `layer-only` means the
  repeat missed. `layer-plus` reports a further collision, not necessarily
  farther away: these are sequential reads. Neither proves a view through
  the object. An absent collision on a pane isn't evidence of clear glass.
- `reviewOrder` is a list of zero-based indices for **review**, not a safe
  camera path. It requires a full projected box and five matching samples:
  geometry alone for supplied boxes, all misses with entities, or all
  `ahead` and `layer-only` for a live foreground. A supplied clearance
  failure excludes the view except when that foreground itself blocked
  the approach probe (`expectedApproach`); the failure stays reported.
  Supplied positive clearance sorts first, then larger projected area.
  Missing clearance is null. Check lens placement independently.
- Up to 80 sequential ray requests; no loading, capture or camera control.
  Incomplete, unloaded or contradictory replies give `unknown`, not a miss.
  `partial` flags unresolved or indistinguishable samples, near-plane cuts,
  or a live request with no rays. A changed model
  or corner drift above 2 cm between initial and final reads voids the
  entire shortlist. Lost sessions or read errors can abort the call.
  A matched endpoint check cannot rule out motion between reads. Probe
  loading is local to the hit or endpoint, not the whole segment.
  `sampled` describes the read, not success; even an empty shortlist
  may be fully sampled. Check `source` (simulator vs game) separately.

For a proposed cut, check the actual pose and framing with `spatial.inShot`
and review fresh `capture.observe` images. For moving shots use timed footage
and separate `continuity.watch` samples. Don't infer identity across an
obstruction from two static views. `semanticVerdict` always stays null.
