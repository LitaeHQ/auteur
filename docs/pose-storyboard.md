# PoseStoryboard: fit an actor to fixed authored screen marks

Move an approved authored rig until its hand and other marked points hit a storyboard, while retaining the performer’s original context. The first two supplied drawings determine the poses. A third, separate view never participates in the fit. It must still match the resulting pose. Then the actual synthetic proxy pixels must show the marked point. A successful projection does not become a visible marker by assertion.

This is for author-supplied pixel coordinates and an original accepted virtual performance. It does not interpret real footage, establish a calibrated camera, track motion, infer marker identity or camera synchronization, verify live visibility, label a gesture, or send a game command.

## Example

`tools/tests/fixtures/pose-storyboard.mjs` contains a complete open-hand scene. The wrist and fingertip have two fixed authored drawings at each of three exact frames. A separately authored view deliberately puts the fingertip nine pixels to the right in one alternative. That alternative has the same fitted rig and the same synthetic pixels but fails the reserved drawing. A different negative inserts a proxy wall: the projected point is still correct yet the painted fingertip disappears.

```js
const person = storyCasting.audition(authoredPerformer);
const p = poseStoryboard.plan(person, authoredStoryboardBrief);
const refused = poseStoryboard.inspect(p,{board:'misread'});
if (p.state !== 'rehearsed') return refused;
const atTheBeat = poseStoryboard.frame(p,{frame:p.clock.firstFrame+8,joints:['heel','hand']});
const picture = poseStoryboard.review(p,{view:'witness'});
return {refused,atTheBeat,picture,firstPage:poseStoryboard.handoff(p,{limit:2})};
```

## Authoring inputs

- `range:[first,end)` is an excerpt of 7–32 contiguous exact editorial samples on an original all-venue StoryCasting winner. `edit:[in,out)` must leave an intact surrounding original frame on either side. Each variation in `boards` provides the same 2–4 exact frames and all markers in every view. `frameSize:[width,height]` describes the uncropped storyboard raster (64–160 by 48–100), with `[0.5,0.5]` the centre of its top-left pixel. Use a projected point with exact declared screen correspondence, not a crop coordinate.
- `views` is a map of exactly three distinct fixed upright ideal cameras `{pos,target,fov}`. `fov` is vertical degrees; pixel aspect is square. The `heldOut` view is never given to the existing `landmarks.triangulate` fit. Fit rays need positive depth, baseline, usable parallax, low paired reprojection error and bounded local sensitivity; the routine refuses rather than substituting a proposal. A separate authored reprojection check requires the realized pose to satisfy the withheld drawing. It never uses that drawing to move a joint.
- `markers` defines up to three named `{joint,offset,radiusM,colour}` witnesses. A wrist and a fingertip can be independent offsets on the same hand, allowing a drawn hand direction to carry into the fit. `controls` lists only authorized non-root local angular corrections, whose axes and tolerances go to PosePins. The root is fixed to the original. `protect` records world landmarks with position and full orientation tolerances. The solver blends only the fitted local deltas into the original pose stream; channels outside the release and the surrounding original poses remain unchanged. Deltas are checked at exact samples, not across the whole continuous path.
- Optional `proxy.boxes` and explicitly colored `proxy.parts` describe modeled opaque objects and body capsules. Marker spheres and all other proxies must have unique colours, so the existing PoseRead raster can be decoded independently: visible named pixels, visible fraction and nearest painted pixel to the drawing must pass. These counts apply to the supplied proxy raster only. A proxy picture cannot prove the true physical silhouette, read on camera, set clearance or viewer interpretation.
- `inspect` preserves distinct fit, rig, reserved view and pixel refusals. `frame` can compare posed results and use `master:true` for the unchanged original. `review` returns exact already-decoded proxy bytes in any of the three named fixed views. An unselected board needs `reviewFailed:true`, and the attachment is marked as a proxy that has not cleared the gate.
- `handoff` pages exact root/local keys after all checks pass. Preserve the original `name`, returned `clock` and `replayProxy`; join the pages until `nextIndex:null`; verify `keysSha256` on the array and each page's canonical `sha256` without its own hash field. Use the assembled `{rig,frames}` in `performanceBridge.plan`; match `performanceSha256`. Use a JSON-string MCP return to retain precise quaternions and keep pages small enough for the result channel.

Run `node --test tools/tests/pose-storyboard.test.mjs tools/tests/language-registration.test.mjs`. Includes explicit bad correspondence, constrained rig refusal, withheld drawing failure with unchanged fitted poses, occlusion despite accurate numerical projection, actual independent RGB decoding, and portable replay in a rotated/recessed stage with a nonzero 24000/1001 clock and a tilted arm.
