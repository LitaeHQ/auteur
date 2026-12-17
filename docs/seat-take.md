# Rehearse a stand–sit–stand beat on an authored bench

**Offline authored character and set proxies.** Seeing a hip near a
bench is not proof that the actor found the seat, planted both feet,
stayed inside the authored support region or stood without sending a leg
through the apron. SeatTake builds the lower-body transition on the
accepted [StoryCasting](story-casting.md) actor and verifies its
reconstructed poses. It does not move scenery, game actors, cameras or
real bodies, and it does not prove physical balance, support or contact.

~~~js
// accepted is an original StoryCasting winner; leg axes are authored
// releases on its existing rig, not a substitute.
const p = seatTake.plan(accepted,{
  venue:"hall",range:[0,12],editRange:[3,11],seated:[6,8],
  root:{joint:"root",forward:[0,1,0]},
  feet:{
    left:{joint:"soleL",half:[.09,.17]},
    right:{joint:"soleR",half:[.09,.17]}
  },
  center:{joint:"root",offset:[0,.08,0]},
  controls:releasedLowerBodyAxes,
  chairs:[
    {
      id:"bench",origin:[0,-.16,.65],half:[.29,.29],floorZ:0,
      feet:{left:[-.16,.16],right:[.16,.16]},
      obstacles:[{id:"rear_brace",min:[-.28,-.35,-.65],max:[.28,-.22,-.13]}]
    }
  ],
  limbs:[
    {id:"left_thigh",a:"hipL",b:"kneeL",radiusM:.026},
    {id:"left_shin",a:"kneeL",b:"ankleL",radiusM:.024},
    {id:"right_thigh",a:"hipR",b:"kneeR",radiusM:.026},
    {id:"right_shin",a:"kneeR",b:"ankleR",radiusM:.024}
  ],
  limits:{footM:.018,seatM:.01,rootM:.006,repairKeys:5},
  preview:actorReviewProxy
});
if(p.state!=="rehearsed")return {reason:p.reason,attempts:p.attempts};
return {
  held:seatTake.frame(p,{frame:6}),
  end:seatTake.frame(p,{frame:11}),
  keys:seatTake.handoff(p,{fromIndex:0,limit:6})
};
~~~

## Author the constraint, not the verdict

- The accepted single-venue actor keeps its original joint names, bind
  transforms and local rotations except where explicitly released.
  Choose 6–24 exact editorial frames and half-open edit/seat windows
  with room for approach, descent, held pose, rising and release.
  The original root orientation stays fixed to its accepted body stream.
  Only the bounded root translation and named non-root axes may change.
  Interpolated motion is carried by portable actor keys, not hidden poses.
- Each of up to three permitted chair layouts declares a world surface
  origin, fixed yaw, XY half-extents, a desired local pelvis contact point,
  absolute stage floor Z and two chair-local floor pad XY points. A
  pelvis root marker can have an authored local offset. The feet must
  already agree with the floor pads before and after the edit; moving the
  chair marks cannot silently move the original actor's feet. The sampled
  root lowering, held height/orientation and rebound are constrained;
  wrong seat-facing does not pass merely because its height is right.
- The model requires a separate center marker. For each phase it uses
  the two measured planted sole patches and, **only during a verified
  seated hold**, a bounded chair contact patch below the pelvis.
  The reported signed margin checks the authored center's XY projection
  against that convex hull in chair coordinates. It does not measure
  forces, mass, center of pressure or real-world stability.
- Optionally supply fixed chair-local obstacle boxes. Each sampled limb
  proxy is the entire world segment between its named joints, screened
  against boxes inflated by the declared segment radius. This is a
  conservative proxy: it can flag extra corner risk and says nothing
  about unsampled motion or unmodeled body parts. Intentional seat surface
  contact is tested separately, not inferred from absence of an obstacle.
- PosePins fits the original lower body to two locked floor witnesses
  along the prescribed descent/rise. Then PerformanceBridge independently
  reconstructs the exported actor poses and checks every exact frame.
  If measured root/sole gates fail away from a fitted key, add bounded
  corrective keys, up to 12 total actor keys. An unsupported center,
  obstacle hit or failed fit is not cured by relabeling the attempt.
  The original StoryCasting decision remains separate; it is not
  automatically inherited by a changed performance.

## Review and hand off

`seatTake.frame` links the original and revised pose digests to the
measured seat, sole, support and leg witnesses. `seatTake.review`
reuses the existing authored pose proxy preview; use
`reviewFailed:true` for a refused attempt. If you choose a scenic
proxy in `preview`, it was declared by the author, not modeled as new
scenery by SeatTake. `seatTake.handoff` only releases accepted portable
actor pose keys in pages, tied to the chosen chair and reconstructed
performance package.

The authored gallery reader refuses a bench whose floor pads were moved,
then sits and stands on the registered bench after fixing a sampled sole
drift. Independently staged negatives refuse a front apron intersecting
the leg proxy, a sideways chair despite aligned pads and correct height,
and a projected center outside the modeled support region. A rotated
24000/1001 hall reconstructs the same accepted pose from exported keys;
121 held-out convex fixtures agree with an independent analytic support
oracle. Run `node --test tools/tests/seat-take.test.mjs` for those checks
and the actual disconnected MCP outcome with authored PNG bytes.
