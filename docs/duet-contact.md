# Rehearse a paired greeting without changing either actor's original blocking

**Offline authored two-performer poses.** Two plausible reaches do not
prove that the performers meet at the same marker, that their palm
directions oppose, that their feet stayed put, or that they withdraw
afterward. DuetContact refits two already staged performers against the
same authored greeting track, then independently reconstructs both
exported pose series and checks the pair at exact shared frames. It does
not drive GTA, infer actual touch or grip, change props, redo camera
choices, or issue any game action.

~~~js
// 'scene' is the original EnsembleCue result; 'guide' and 'guest' are
// the two original StoryCasting audition results that provided those clips.
const z = [{axis:[0,0,1],minDeg:-60,maxDeg:60}];
const role = sign => ({
  root:"root",hand:"wrist",normal:[1,0,0],sign,
  controls:{shoulder:z,elbow:z,wrist:z},
  protect:[{joint:"heel",positionM:.001,angleDeg:.05}],
  previewJoints:["shoulder","elbow"]
});
const p=duetContact.plan(scene,{guide,guest},{
  range:[0,12],editRange:[3,9],hold:[4,8],
  clear:[{fromFrame:0,endFrame:3,minGapM:.17},
         {fromFrame:9,endFrame:12,minGapM:.17}],
  actors:{guide:role(1),guest:role(-1)},
  options:[
    {id:"wrong_normal",center:[[4,[0,0,1.24]],[7,[0,0,1.24]]],normal:[0,0,1]},
    {id:"welcome",center:[[4,[0,0,1.24]],[6,[0,.09,1.24]],[7,[0,0,1.24]]],normal:[1,0,0]}
  ],
  limits:{fitPositionM:.011,fitAngleDeg:3,gapM:.014,maxPalmMoveM:.25,repairKeys:2}
});
if(p.state!=="rehearsed")return {reason:p.reason,attempts:p.attempts};
const meet=duetContact.frame(p,{frame:6});
const out=duetContact.handoff(p,{actor:"guide"});
return {meet,out};
~~~

## Freeze the performance except for the gesture

- Supply authentic original actor auditions and an accepted
  [EnsembleCue](ensemble-cue.md) plan that uses exactly those selected
  packages. Both have to be co-present for the 6–24 frame duet range.
  First, independently reproduce each selected world pose from its
  exported local keys; forged scorecards or packages from a different
  casting do not authorize a new gesture.
- Use the same actor skeleton and exact clock. Chair, stage, roots and
  entrance timing are not adjusted. Explicitly release only known,
  non-root local angular controls. Define an authored palm marker
  offset (optional), local normal, and opposite normal sign per actor.
  This makes meaningful opposition distinct from two close wrists.
- Ranges and holds are half-open. Put the held greeting strictly inside
  the overall clip and designate a bounded edit range. Name a measured
  hand-clear interval before and after that range; a good meeting is
  insufficient without degree-of-separation evidence after release.
  Outside the edit range original locals are rechecked individually.
  Inside it all unreleased locals, the two roots and declared world
  guard joints still stay within their bounds. Palm displacement and
  its sampled movement rate through the edit plus return to source are
  separately bounded. This is not a continuous joint-speed or collision
  certificate.
- The one to three meeting options are preauthorized world-space
  center tracks and fixed normals. Each must supply keys from first to
  last held frame. Try in author order; never substitute an undisclosed
  position or stretch a body across the set. Solve each pose through
  PosePins with the same shared target, then rehydrate both actor
  solutions through PerformanceBridge. Look for an actual missed frame
  before adding a bounded joint corrective key. An impossible arm plane,
  angular limit, speed cap, unauthorized movement, unreleased hand or
  protected foot fails closed.

## Review and hand off

`duetContact.frame` exposes the source vs. revised palms, exact gap and
axis angle, joint poses and source/revised frame hashes. Fixed-view
`duetContact.review` reuses Playblast, accepts authored per-role boxes
`{actor,joint,min,max,colour?}`, and requires `reviewFailed:true` for a
failed attempt. Those sheets are genuine proxy PNGs, not footage or
proof of physical contact, skin collision, appearance or camera framing.
`duetContact.handoff` returns each accepted actor's paged exact pose keys.
Keep the two pages bound to the same duet digest and chosen shared clock.
No original story or optical authority is inherited after editable hands
move; re-run any affected contact/sight/scene gates before reuse.

The disconnected authored greeting starts about 0.232 m apart. The wrong
vertical palm normal is incompatible with the released yaw-only rig,
even though the positional target is reachable. The chosen moving
horizontal greeting passes after revisiting frame 6, preserves both
planted heel witnesses, and restores the original approach/release shape.
Additional cases refuse an impossibly narrow release, an otherwise
reachable movement that exceeds the speed budget, or a protected elbow
that would have to move. A separately rotated fractional-clock scene
rebuilds the authored exported actor keys through a new decoder, and six
held-out hall transforms independently verify the shared point and
opposed normals. Run `node --test tools/tests/duet-contact.test.mjs`
to repeat those checks and the public disconnected MCP.
