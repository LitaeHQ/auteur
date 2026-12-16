# Transfer a contact performance to a different authored set

A useful source take does not make the destination handle correct.
This workflow transports the performer from paired stage marks,
then re-solves the named destination contacts rather than assuming
that a transferred pose still touches its new prop. It reuses
[StageMatch](stage-match.md), [PosePins](pose-pins.md) and
[PerformanceBridge](performance-bridge.md); it does not invent a
new animation or PNG encoder.

```js
const p = setPerformance.plan({
  name:'Gallery pickup', clock:{fps:'24/1',frames:13},
  match:{marks:pairedStageMarks}, // reserve an independent check:true mark
  source:{take:authoredPoseKeys,sockets:sourceSockets,proxy:sourceView},
  destination:{rig:destinationRigWithCorrectionAxes,
               sockets:destinationSockets,proxy:destinationView},
  contacts:[
    {id:'palm_seat',joint:'rightHand',socket:'handle',positionM:.013,
     localDirection:[1,0,0],angleDeg:2},
    {id:'heel_hold',joint:'rightHeel',socket:'heelMark',positionM:.006}
  ],
  maxRepairKeys:2
});
if (p.state !== 'planned') return p;
const h = setPerformance.handoff(p);
return {transfer:p, keys:h.retargetedKeys,
        review:setPerformance.review(p,{frames:[0,6,12]})};
```

In the included synthetic test, the target layout is turned 90° and
translated. The target arm has different link lengths and the
destination handle shifts on an authored path. The destination
refit at original keys still misses the handle by about 100 mm in
the middle. The independent all-frame review catches it; adding
the witnessed frame to the corrective solve reduces the modeled
miss there to about 3.4 mm while the heel stays fixed. All guarded
destination frames must pass, not just the corrected one.

## Describe the reusable part and each set

- `clock` uses the PerformanceBridge exact rational rate names,
  optional `firstFrame` and `sourceStartS`, and 2–100 frames.
  The supplied `source.take` is a complete `{rig,frames}` or
  joined authored PosePins export. The 2–12 source keys must
  align to exact frame centers and cover both first and last
  displayed frames. The review models intermediate values with
  linear root translation and shortest-arc local quaternions.
- `match` is a regular StageMatch spec with paired authored world
  marks and at least one held-out check. A failed or ambiguous
  registration stops before any destination pose is accepted.
  The source fixture must pass all its own contact guards first.
- `source.sockets` and `destination.sockets` use the same local
  names, with `keys:[[frame,[x,y,z]],...]` covering the whole
  requested span and optional constant world `toward` for
  orientation. Targets in each set are supplied separately.
  `maxSocketDeltaM` (default .28) limits destination drift from
  the registered source across occupied frames; `maxSocketTurnDeg`
  (default 35) bounds explicitly oriented socket directions.
  This prevents named roles providing arbitrary unrelated targets.
- A `contact` names a stable `id`, `joint`, `socket`, optional
  joint-local point `offset`, and a half-open `[fromFrame,endFrame)`
  interval (default whole take). `positionM` is required model
  proximity (default .025 m). If `localDirection` is supplied,
  an explicit `toward` in both sets and `angleDeg` (default 4°)
  define a simultaneous directional pin.
- Destination rig names, topology and bind-local axes must match
  the source; bind offsets/link lengths may differ. Declare
  `axes` where PosePins may make bounded corrections. The world
  root and its delta are registered with the reported level yaw
  while retaining the other source local-delta seeds. Optional
  `rootAdjustmentM` is a local, bounded shift from each transformed
  root (default 0, fixed). Both sets need ordinary `proxy` definitions
  for PerformanceBridge and may request optional explicit `bvh`.

## Follow the evidence

The first destination attempt contains only the registered source
seeds. If it misses, a simultaneous refit protects all active
contacts at the source-key and contact boundary frames. Its
keyframed output is submitted back to PerformanceBridge, which
independently checks every destination frame. If the authored
interpolation misses, add the worst available non-key witness
as a corrective key. `maxRepairKeys` (0–4) bounds this loop, and
the fitted sequence never exceeds PosePins' 12-key limit. A solver
failure, exhausted budget or wrong set is a blocked handoff, not
a proof about every possible performance.

`setPerformance.frame(p,frame,{side:'source'})` inspects the source;
`{attempt:1}` inspects an earlier destination attempt. The actual
negative proxy uses `setPerformance.review(p,{frames:[0,6,12],
attempt:1,reviewFailed:true})`. It carries its own byte SHA and
pose hashes, separate from a repaired review. `handoff` yields
the destination PerformanceBridge manifest and portable repaired
root/local XYZW keys; page the key bundle with `fromIndex` and `limit`.
These outputs use the original in-memory receipt, not copied state.

A successful transfer proves only those authored frame poses and
proxy artifacts under declared guards. It doesn't establish actual
landmark identity, between-frame contact, collision, appearance,
gameplay, or release approval.
