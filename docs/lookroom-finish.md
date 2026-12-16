# Look-room finish: reframe a fixed cut without moving the camera

A Cut Audition option can pass camera coverage but fail delivery composition.
If its projected eyes need more look room or a smaller eye-height jump, use
`cutAudition.finish` to correct a specific delivery crop at one known cut.
A valid camera master, explicit move permission and an unchanged edit are
required. A crop cannot turn an actor, cross the screen axis, or make
gaze directions reciprocal.

```js
const options = cutAudition.plan(briefAndAlternatives);
const finish = cutAudition.finish(options,"close",{windows:[
  {enter:"answer",format:"portrait",side:"outgoing",
   spanFrames:8,holdFrames:2,maxDeltaUV:[.04,0]}
]});
if (finish.state !== "finish-qualified") return finish;
const pair = cutAudition.compareFinish(finish,"answer","portrait");
const preview = cutAudition.preview(finish,"close",{format:"portrait",previewFps:8});
return {finish,pair,artifacts:preview.artifacts};
```

To hand the edit off, return `cutAudition.handoff(finish,"close")` or its
`.turnover` **alone** from a public MCP script. The handoff remains an
`auteur.camera-editorial/1` with native half-open source windows and
missing media. Reframing changes the `packageKey`; the old camera package
and old audition remain intact. Do not copy a nested display abbreviation
or relink a proxy APNG as footage.

## Permission and proof

- `enter` is the incoming beat ID, even when correcting its outgoing
  partner. Name the exact `format` and one `side` per cut/format. The
  full supplied scene, fps, camera position, aim, lens, cut frames, cues,
  actors, axis and source clocks are held. No substitution of another
  angle, widening the gate or removing a prop. A crop that cannot fix a
  wrong projected gaze direction is refused.
- `spanFrames` is a 3–24 native frame window on that side. For an
  outgoing cut, ease linearly from the original path to the offset,
  then hold it through the boundary. For an incoming cut, hold the
  offset at its start and fade back to the original path. `holdFrames`
  defaults to 1 and must be shorter than the span. No part of a correction
  may leave the named shot. X and Y in `maxDeltaUV` bound the absolute
  source-normalized crop displacement; zero locks that axis.
- The planner uses the original exact off-axis readback and only the
  minimum directed translation to meet each look-room or eye-height
  gate, with a two-millionths output inset for stable thresholds. A
  crop cannot change the relative two eye vector directions. If the
  *other* side also needs horizontal correction, refuse rather than
  silently change the explicitly protected counterpart. The chosen
  displacement is pinned exactly, not rounded to a renderer preset.
- Camera Editorial rechecks existing crop bounds, lens representability,
  pan speed and protected corners continuously, even between keys. Each
  integer frame of every affected shot/format is rendered and its actual
  opaque proxy ownership checked. The original crop remains identical
  outside the native windows; a different shot/aspect is not touched.
- Run the existing independent cut checks again for **all** boundaries
  and formats. A local fix that violates a different protected cut,
  clears just one eye, or leaves any unresolved cut gate does not get a
  handoff. A depleted raster budget, inaccessible optical center or
  excessive pan stops instead of making a weaker pass.
- `cutAudition.compareFinish` compares the original and revised views
  at the same available frame (outgoing cut−1 or incoming cut frame).
  Its exact boundary eye readings are reported separately at the cut.
  Same view pose/optics and same world event are checked before attaching
  the synthetic PNG. It shows what moved in the delivery crop, not real
  eyes, textures, game pixels or an approval.

`cameraEditorial.reframeLocal` is the lower-level option if you already
have an original verified Camera Editorial plan and exact desired offsets.
Specify written permission as at most four `{shot,format,keys}` windows
where `keys` contains `{frame,deltaUV:[x,y]}`. Interior window ends
must return to zero shift, and windows in one format/shot cannot overlap.
Old crop knots plus new keys may not exceed sixteen per affected shot
and format. This lower-level route checks geometry and model pixels only;
use the Cut Audition finish when a handoff must also pass eyeline/motion
composition.

In the gallery dialogue proof the original wide cut passes, but the
outgoing portrait has 50.386% look room against a 55% requirement.
Authorizing a shift of 1.46% of source width only during frames 14–22
raises projected look room to 55.0002%; the incoming eye, camera, cut
and all cue frames remain unchanged. The solver must refuse the same
repair with an undersized offset permission or a pan cap that cannot
reach it in time. No game connection is involved.
