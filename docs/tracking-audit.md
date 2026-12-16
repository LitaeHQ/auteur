# Did the moving shot frame the cast, or just move the camera?

A good camera readback does not establish a good composition. With
[tracking.plan](tracking.md), the original draft describes where boxes and
camera were **supposed** to be. `tracking.auditTake` instead projects
independently measured cast poses through independently measured camera
poses. It then uses the authored plan to distinguish the camera from the
cast's projected geometry.

```js
// Keep these original inputs from the design, not a respec fitted to the outcome.
const result = tracking.auditTake(originalSpec, {
  camera: statuses, // chronological samples from the same timeline status stream
  final,            // its normal, non-looping completion
  cast: {
    takeId: final.id, // your declaration that these two streams describe one take
    rows: continuity.frames(watchReceipt, {start:0,limit:120})
  }
});
return result;
```

This analyzes supplied records only. The method does not start a timeline,
take control of a camera, save pictures, touch entities or run a correction.

## What the three checks tell you

| Check | What was actually compared |
| --- | --- |
| `camera` | Read-back world camera position, full 3D orientation and vertical lens against the planned camera at the playhead. |
| `cast` | The **observed** cast boxes projected through the **planned** camera. Tests all box corners, safe-frame margin, projected height and maximum screen-edge displacement from the planned box. |
| `framing` | The observed boxes through the **observed** camera, with the same composition checks. This is projection geometry, not footage. |

When the camera agrees but `cast` and `framing` fail, verify the subject
marks, bindings, timing and model bounds before changing the lens. When
only `camera` fails, recheck the rendered camera and camera ownership.
If both camera and cast move the same way, their errors can cancel:
`framing` can match while the other columns contradict the draft. The
audit does not infer a cause or choose a fix. Two different shapes or poses
can project to the same rectangle.

A bad row shows the role and reason, where available. Its screen margin and
edge deviation are fractions of the normalized 0–1 image dimensions, not
pixel distances. The default `screenTol` is 0.04, and frame/height bounds from
the plan apply independently even if the rectangle is close to its target.
The comparison uses full observed rotations and the exact local box bounds
from the supplied original design; those bounds can be wrong or omit an
animation deforming the mesh. It does not read them again.

## Use matched streams, not a nearest-time guess

- Camera receipts must share a timeline ID and clock, be chronological,
  active, verified and rendering, and keep the same camera ID and lease.
  A partial status is unresolved. The final receipt must complete normally,
  without a loop, and agree with the planned duration. A matching duration
  and status still don't authenticate the take.
- Cast poses use nonoverlapping `startMs`..`endMs` request brackets from
  [continuity.frames](continuity.md). Match them on the same host's
  monotonic clock. For a camera sample, both `playingMs + seconds * 1000`
  and `nowMs` must fall in one cast bracket; that bracket must be entirely
  inside the take and no wider than `maxPairMs` (default 60 ms).
  `maxLagMs` (50 ms) limits the difference between the two camera timestamps.
  Each pose bracket can be used once; missing brackets are **not**
  interpolated. The returned `pair` is bounded alignment, not an assurance
  that camera and cast were actually sampled at the same instant.
- Paired reads must cover the take within `maxGapMs` (250 ms), including both
  ends. A direct, verified camera mismatch remains visible even if it can't
  be paired to a pose. A malformed clock or missing evidence cannot pass.
- `sampled` means the supplied pairs match at those reads.
  `contradicted` keeps direct negative comparisons; `inconclusive` covers
  a missing scope, time, identity field or paired sample. `blocked` means
  the original design cannot be replayed as a planned tracking move.
  Page detailed rows with `start` / `limit` (1–12); totals and first
  counterexamples cover all supplied reads.

No supplied label proves runtime identity, shared clock origin, actual
camera operation, uninterrupted casting, model extents, clearance,
occlusion, visibility, cleanup or the timing of a rendered pixel. Check
actual footage for those visual claims. Do not mix streams from a replay,
simulator or different take to fill missing reads.

Run `node --test tools/tests/tracking-audit.test.mjs` for fabricated clocks,
camera-vs-cast disagreement, and the real offline MCP tool. It sends zero
game requests; it does not demonstrate capturing matching runtime reads on
Windows.
