# Reconstruct a static stage landmark from several marked views

`landmarks.triangulate` lets an agent turn corresponding image marks from
calibrated cameras into a candidate **world coordinate**. Unlike
[screenStage.plan](screen-stage.md), it doesn't need a floor plane or a model
box. Unlike [patch tracking](patch-track.md), it reasons about world depth,
but only if the camera poses and image marks are actually compatible. It
does not find the matching pixels for you.

```js
const imageSize = [1000,1000], fov = 90;
const result = landmarks.triangulate({
  views: {
    left:  {pos:[-2,0,1],rotDeg:[0,0,0],fov,imageSize},
    right: {pos:[ 2,0,1],rotDeg:[0,0,0],fov,imageSize}
  },
  marks: {pivot:{left:[600,500],right:[400,500]}}
});
return result.points.pivot;  // fitted position: [0,10,1]
```

This fixture uses two separated, parallel cameras. Try changing the mark
locations to `[500,500]` in both views: the rays are parallel and there is no
reliable position. Two pan angles around the **same optical centre** also
don't create a baseline. To reduce depth uncertainty, change the camera's
position and mark the same **stationary** detail from another view.

## Supply calibrated views and exact correspondence

- Give 2–8 named cameras. Each view takes world `pos`, the **vertical** FOV
  in degrees, and the image `[width,height]` in pixels. Supply either
  `rotDeg:[pitch,roll,yaw]` in engine order 2, or a world `target` for upright
  look-at rotation without roll. The camera assumes an ideal pinhole and
  square pixels. Use the actual image raster with no perspective crop,
  letterbox padding or resize unknown to the recorded camera. A resize is
  only compatible if the projection is unchanged and marks refer to the
  declared raster. The tool does not calibrate or correct lens distortion.
- Mark 1–12 labeled stationary world points, each with corresponding
  `[x,y]` in any subset of the views. Coordinates are continuous from the
  top-left edge of the uncropped image; a click on the center of the first
  pixel is `[0.5,0.5]`. Marks are supplied evidence, not identities or
  media. A window corner and a reflection of it need not be the same point.
  Keep dynamic objects and actors still, or use a different tool to track
  their motion. Only give view choices that truly depict the same landmark.
- The solver first fits the bearing rays, then refines against actual
  reprojection in pixels. It screens both camera separation
  (`minBaselineM`) and ray parallax (`minAngleDeg`, the acute separation of
  directions). Negative/near-camera depth or depth past `maxDepthM` cannot
  confirm a fit. All supporting views must agree within `maxErrorPx`;
  a small residual alone doesn't imply accurate depth.
- `linearizedMPerPx` is a local sensitivity diagnostic from the fitted
  projection Jacobian: a bound for one pixel of **combined** residual
  perturbation near the solution, not a probability or a certified bound
  on calibration error. A poor value past `maxMPerPx` withholds the position
  even if reprojection is small. Check the per-view residuals and take
  another separated view when geometry is weak.

## Decide what to carry forward

By default **all** marked views of a point must agree. Set `maxOutliers` to
1 or 2 only if disagreement is expected. An actual omission requires at
least three supporting views whose centres are pairwise separated by
`minBaselineM`. A renamed or turned camera at the same centre isn't
another optical viewpoint that can outvote a disagreement.
The solver tries bounded subsets, reports excluded view names and their
reprojection errors, and prefers the largest compatible group. Two
equally supported estimates farther apart than `ambiguityM` remain
`ambiguous` with proposals for review and no accepted position. A mistimed
camera read or a moving landmark can still mimic a plausible fit.

Each point is `fitted`, `inconsistent`, `ambiguous` or `inconclusive`.
Only `fitted` gives a `pos`. A `closest` candidate shows errors to explain a
rejected hypothesis; it isn't a position to act on. `points` always contains
every verdict, while `rows` pages the larger per-view diagnostics with
`start` / `limit` / `next`. A dense page may return fewer than the requested
maximum so no detail record is cut.

You can pass a reviewed position as `at` to
[setLayout.rebase](set-layout.md) to draft a set around that anchor. An
authored set does not prove a surface, room, navigation route, object
identity, or usable camera view. Use independent world reads and footage
before any real take. The output always leaves visibility, clearance, and
semantic verdict unknown. No screenshot is fetched or interpreted.

Run `node --test tools/tests/landmarks.test.mjs` for exact and conflicting
fictional views, ambiguous depth, paged detail and a disconnected MCP
handoff into a staged draft. It sends zero requests to the game.
