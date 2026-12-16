# Stage a hide and reveal without losing the subject

`reveal.plan` is an offline shot-design tool for a subject that should stay
in frame but disappear behind a declared foreground object, then come
back into view. A cropped subject is not concealed by a prop. A wall behind
the subject is not in front just because its silhouette overlaps.

```js
const bounds = {min:[-.5,-.5,-.5],max:[.5,.5,.5]};
const view = {pos:[0,0,1],target:[0,8,1],fov:50};
const poses = (subjectX, panelX) => ({
  figure:{pos:[subjectX,8,1]}, screen:{pos:[panelX,4,1]}
});
const report = reveal.plan({
  subject:"figure",
  boxes:{figure:bounds, screen:{...bounds,opacity:"opaque"}},
  keys:[
    {at:0,poses:poses(0,0)}, {at:1,poses:poses(0,0)}, {at:2,poses:poses(.5,3)}
  ],
  cameras:[{name:"wide",keys:[{at:0,...view},{at:2,...view}]}],
  beats:[{from:0,to:.7,minCovered:.9},{from:1.75,to:2,maxCovered:.1}]
});
return report.picked === null ? report : {
  opening:reveal.frame(report,report.picked,.4),
  reveal:reveal.frame(report,report.picked,1.9)
};
```

The opening is fully covered in the box model; near the end, the panel has
slid aside. The figure fits within the declared safe frame both times.
Change the panel to `opacity:"unknown"` and the hide should become
inconclusive, not pass or fail as if the panel’s material were known.

## How to read the model

`inFrame` is the fraction of the full subject **projected silhouette inside
the safe screen rectangle**. The rectangle excludes a margin on all four
sides (default 0.05 of each screen dimension). `covered:[lower,upper]` is the
bounded fraction of that **in-frame silhouette** covered by the declared
foreground geometry. The projection uses a convex hull of all eight
oriented box corners in front of the near plane, not a bounding rectangle,
a handful of rays, or pixels. The masks form a union, so two panels covering
the same patch do not cover it twice.

| Layer | Interpretation |
| --- | --- |
| Wholly ahead, opaque | Its overlapping mask contributes to both bounds. |
| Wholly ahead, unknown opacity | Its mask contributes only to the upper bound. |
| Interleaving camera-axis depths | The overlap may be ahead; contributes only to the upper bound. |
| Wholly behind, or no silhouette overlap | Not cover in this model. |
| Foreground crosses the near plane or cannot be resolved as a stable silhouette | Lower bound stays unchanged, and the upper bound may be the whole in-frame silhouette. |
| Subject crosses the near plane or has no usable silhouette | No cover estimate. A subject entirely outside the safe frame cannot pass the framing threshold. |

The box opacity declaration applies to the **whole supplied silhouette**.
Do not declare an entire perforated or glass shape opaque. Model solid
pieces separately if useful. Interleaving depths are deliberately
conservative: the planner does not guess which layer wins on every ray.

## Use it with other Auteur plans

- Give one subject and 1–3 declared cover boxes. Each box has local
  `min/max` in metres around its pivot. If supplying measured, already
  scaled bounds, don't apply a second scale.
- Body stations are 2–12 time keys in seconds, starting at zero, increasing
  by at least 0.05 s, and ending by 30 s. Each gives all roles’ `pos`
  and optional upright `yawDeg`. Positions use linear interpolation and
  yaw takes the shortest turn, using -180° for an exact half turn.
  Add stations to encode a different turn or path. The model does not
  simulate the actor, skeleton, surfaces or physics.
- Each of up to six cameras supplies its own 2–12 linear look-at keys
  `{at,pos,target,fov}`, covering the same duration. The field of view is
  vertical degrees. You can use the linear camera keys from
  [tracking.plan](tracking.md) as a candidate; splines, cuts and eased
  interpolation are not supported. Use [stage.motionPlan](stage-motion.md)
  to turn a prop score into supplied body stations; its `start` and each
  move's pose at `arrivalS` and `untilS` describe one draft.
- Use up to six ordered beats. Each closed `from`..`to` span gives
  `minCovered`, `maxCovered`, and `minInFrame` (default 0.98). Leave time
  **between** hide and reveal beats to move the screen. Abutting beats
  both apply at the shared endpoint. Sample grids include body and
  camera keys inside each beat and are capped at 360 samples per camera.
  Break up the shot or lower the requested sample rate rather than
  interpreting a budget failure as a geometric contradiction.
- A candidate is `sampled` only if all beat samples are in frame and the
  whole cover interval meets the requirements. A direct contradiction
  takes priority over an uncertain sample. Within candidates that pass,
  `picked` favours the greatest smallest margin from a required boundary;
  this is not aesthetic scoring. A dense `compact` report keeps every beat
  verdict and counterexample and the chosen track, but omits redundant per-beat
  aggregate metrics. `reveal.frame` scrubs an original report
  in the same script, even when no candidate fits.

The returned camera sequence is a draft, not a live action, capability
claim or clearance test. No result guarantees what happens between
samples, in the actual game, or on screen; check the world and inspect
fresh footage independently. Run `node --test tools/tests/reveal.test.mjs`
for projected geometry, timing counterexamples and the disconnected MCP
stage-score integration with zero game traffic.
