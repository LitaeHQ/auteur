# Verify an actor sees, loses and reacquires a partner in an authored blocking model

**Offline actor-to-partner geometry.** An actor facing a partner is not
evidence that a wall, pillar or moving scenic screen does not obstruct the
authored eye ray. ActorSight separates these conditions using exact
world joints already audited by [EnsembleCue](ensemble-cue.md). It
does not move the actors, the scenery or a camera. It has no evidence
about a real player, rendered transparency, human perception or live AI.

~~~js
// 'scene' is the original fully staged EnsembleCue result, in this run.
const p = actorSight.audit(scene,{
  observer:"guide",partner:"guest",
  eyes:{left:{joint:"aim",offset:[0,-.035,0],forward:[1,0,0]},
        right:{joint:"aim",offset:[0,.035,0],forward:[1,0,0]}},
  targets:{face:{joint:"aim"},hand:{joint:"hand"}},
  minVisible:1,maxFacingDeg:30,
  blockers:{screen:{
    min:[-.13,-.28,-.85],max:[.13,.28,.85],yawDeg:0,
    track:[[0,[0,1.3,1.4]],[3,[0,1.3,1.4]],
           [4,[0,0,1.4]],[7,[0,0,1.4]],
           [8,[0,1.3,1.4]],[11,[0,1.3,1.4]]]
  }},
  phases:[
    {id:"before",state:"clear",fromFrame:0,endFrame:4,linear:true},
    {id:"during",state:"blocked",fromFrame:4,endFrame:8,linear:true},
    {id:"after",state:"clear",fromFrame:8,endFrame:12,linear:true}
  ]
});
const middle = actorSight.frame(p,5);
const transition = actorSight.segment(p,{fromFrame:3});
if(p.state!=="audited") return {reason:p.reason,phases:p.phases};
return {phaseProof:actorSight.handoff(p),middle,transition};
~~~

Add the requested extra source joints as EnsembleCue `witnessJoints`
when staging the cast. The exact disconnected test fixture uses one
eye and one face marker so a probe also works without extra hand data.

## Read the two gates separately

- Up to two authored eye points and four partner landmarks are resolved
  from witnessed world pose joints plus explicit *local* offsets.
  A landmark is clear if at least one declared finite eye ray reaches it
  without an opaque modeled hit. At least `minVisible` different
  landmarks must be clear. A target can be partly obstructed even while
  another marker on the same actor is successfully acquired; a missed
  ray is not silently relabeled as whole-body occultation.
- A geometrically clear landmark is **available** only if a clear ray
  also falls inside that eye's declared angle relative to the authored
  local forward vector. If the geometry is clear but too few of those
  clear rays align, report **averted**. Blocked geometry yields **hidden**.
  An absent actor or degenerate sightline is not affirmative concealment.
  'Available' denotes these two modeled gates, not actual recognition,
  attention, vision or sensor physics.
- Declare up to twelve opaque boxes with positive local `min`/`max`
  extents, fixed world yaw and either a fixed world `center` or an
  exact-frame translating `track`. Use the same authored world basis
  as the actors. Omit transparent objects unless you intend to model
  them as fully opaque. No unsupported rotation during a chord, unknown
  alpha, reflection, volume material or environmental depth is inferred.
- Requested phases are ordered nonoverlapping exact half-open frame
  ranges. `clear` and `blocked` check geometry; `available` and
  `averted` check modeled aim plus geometry. Phases can leave gaps
  for transitions; those gaps are not included in the acceptance claim.
  Handoff requires at least one requested phase and a complete pass.

## Precisely what “between frames” means

A geometric phase with `linear:true` also checks every chord inside
its range. It interpolates supplied eye world points, target world points
and blocker centers **linearly** from each verified frame to the next,
with fixed blocker yaw. It partitions each finite ray and box by times
when a slab denominator becomes zero, crosses a ray endpoint, or swaps
order with another slab. It checks the partition boundaries and
interiors, retaining even an opaque tangent or an interior-only hit.
It does not assume the articulated game character, head rotation or a
physics simulator follows that chord. Gaze phases cannot request this
continuous option.

In the public disconnected fixture, the partner is geometrically clear
before the screen, hidden across frames 4–7 despite a correct eye heading,
and reacquired from frame 8. Moving the screen off that sightline
correctly fails the hidden phase. A different negative has two clear
exact frames but crosses behind the screen over about 39.23–60.77% of
the intervening linear model chord. A frame-only request passes; the
same uninterrupted geometric request with `linear:true` refuses it.

`actorSight.frame` ties each ray, direction, blocking identity and
entry/exit ratios to the two exact staged-source pose hashes.
`actorSight.segment` pages closed/open interval parts and their digest;
fractional boundaries are numeric fractions of a frame, not additional
sampled game poses. `actorSight.handoff` is only an authored
story-geometry receipt, not visual, native or release approval.

Run `node --test tools/tests/actor-sight.test.mjs` for both real
disconnected MCP outcomes and a held-out check of 107 ray trajectories
against an independently implemented face-intersection oracle.
