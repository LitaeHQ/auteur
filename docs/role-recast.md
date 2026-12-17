# Recast an accepted authored performance onto a different skeleton

**Offline authored rehearsal, not a game skeleton binder.** A believable
recast may have different bone names, lengths and intermediate joints.
Copying the old local rotations to the new rig can miss a grip or twist
a prop even when the source actor's test passed. RoleRecast uses selected
[StoryCasting](story-casting.md) world pose reads and an explicit semantic
landmark map instead of pretending those joint catalogs are interchangeable.

~~~js
// accepted is the original selected StoryCasting result, in this MCP run.
// substituteRig and substituteProxy use the NEW joint names.
const p = roleRecast.plan(accepted,{
  venue:"left",
  root:{sourceJoint:"root",targetJoint:"pelvis",maxPositionM:0,maxOrientationDeg:.35},
  rig:substituteRig,
  preview:substituteProxy,
  maps:[
    {id:"palm_seat",source:{joint:"hand",forward:[1,0,0]},
      target:{joint:"glove",forward:[1,0,0]},positionM:.009,angleDeg:1.6},
    {id:"planted",source:{joint:"heel"},target:{joint:"sole"},positionM:.002},
    {id:"pennant_turn",source:{joint:"signal",forward:[1,0,0]},
      target:{joint:"pennant",forward:[1,0,0]},positionM:.009,angleDeg:2}
  ],
  seed:{rotations:substituteNeutralLocalBends},
  repairKeys:4
});
const reading=roleRecast.frame(p,{frame:p.clock.firstFrame});
if(p.state!=="recast") return {reason:p.reason,attempts:p.attempts,reading};
const result=roleRecast.handoff(p,{fromIndex:0,limit:6});
return {reading,checks:result.verification,keys:result.substituteKeys};
~~~

## Supply exact semantics

- A source must be the genuine winner of its original audition, scoped
  to one independently rechecked chosen venue. The optional half-open
  `range` is an excerpt of that exact source clock (2–40 frames). No
  unsafe guessed cast, malformed or failed source can seed a substitute.
- The substitute has 2–18 named joints, one root, its own neutral bind
  rotations and fixed offsets, and at most 24 explicit local control
  axes. Its joint names, limb proportions, shells and branch layouts may
  differ from the source. `root.adapterQuat` deliberately supplies an
  XYZW rotation applied after the original world root orientation if a
  modeled body uses different world-facing axes. The destination's own
  neutral root rotation is removed before storing the new local delta.
  Root rotation has no solve axes; optional small root translation remains
  independently limited. The exact sampled root is audited even when no
  mapped limb is active.
- Map each semantic role ID to one source and one target local point.
  Optional offsets specify the contact/prop marker away from the joint
  origin. Provide both local forward vectors for an oriented hold: the
  source's **changing** world heading is checked against the new actor
  at every mapped frame. A good point match cannot cover a failed heading.
  A role can have its own active half-open window; exclusive `endFrame`
  releases that obligation without falsifying the other simultaneous holds.
- Give non-root seed bends and, optionally, exact authored key frames.
  First, last and all role boundaries are mandatory. The initial neutral
  attempt is retained as negative evidence. PosePins refits the target
  under its authored controls, then exact exported poses are reconstructed
  in PerformanceBridge. Measured misses between fitted keys may add the
  most severe witnessed frame, within the explicit repair budget and a
  total of twelve exact keys. An ambiguous half-turn, impossible reach,
  failed solve or exhausted corrective budget never becomes handoff keys.

## Inspect and deliver a substitute

Keep the original plan object in one invocation. `roleRecast.frame`
compares source and substitute points, dynamic headings and root measurements
with exact source and destination frame hashes. `roleRecast.review`
can render the selected source or a substitute attempt via the **existing**
proxy Playblast; a failed target attempt explicitly needs `reviewFailed:true`.
Handoff provides the substitute rig, paged local keyframes,
a canonical page hash, the exact performance package and the independent
frame verification digest. Join all key pages before reusing them.

The gallery fixture rebuilds an actor with a longer arm, renamed joints
and an inserted intermediate link. The initial key fit misses motion within
the interval. Repair preserves the planted sole, moving palm and turning
pennant across thirteen exact frames: 39 mapped positions, 26 dynamic
headings and 13 root poses. The shorter substitute cannot reach the palm
target; a separate position-capable substitute cannot turn its hand as
required. Another venue rotates the performance, gives the substitute a
different neutral root quaternion, and independently reconstructs and
remeasures the exported limb lengths.

Run `node --test tools/tests/role-recast.test.mjs` for the positive both-venue
checks, genuinely rejected morphology, and a production disconnected MCP
call with measured, pose-bound synthetic PNG bytes. These are authored exact
samples, not a verified between-frame hold, rendered GTA visibility,
physical effect, costume fit, or runtime skeleton binding.
