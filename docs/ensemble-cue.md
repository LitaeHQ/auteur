# Stage two separately authored performances together

**Offline authored blocking only.** An actor that hits its own marks is not
proof that a partner is present, facing it, safely spaced at sampled frames,
or reacting at the intended point in the scene. EnsembleCue puts
independently selected [StoryCasting](story-casting.md) actor clips onto one
authored shared frame clock and checks those relationships together.

The handles below must be **original** StoryCasting results created in the
same MCP `run` invocation. If resuming another day, reconstruct each actor
from its own authored brief. An approved actor may come from the source
keys produced by [StoryRehearsal](story-rehearsal.md), auditioned again.
A text scorecard, fake handle, nonwinner or non-rechecked pose is not enough.

~~~js
const guide = storyCasting.audition(guideBrief);
const guest = storyCasting.audition(guestBrief);
const p = ensembleCue.plan({guide,guest},{
  name:"Museum introduction",
  clock:{fps:"24/1",firstFrame:20,frames:21},
  actors:{
    guide:{venue:"hall",sourceSpan:[0,12],starts:[20],root:"root",aim:"aim",forward:[1,0,0]},
    guest:{venue:"hall",sourceSpan:[0,12],starts:[22,24,26],preferred:26,root:"root",aim:"aim",forward:[1,0,0]}
  },
  minSeparationM:.4,
  beats:[
    {id:"intro",actor:"guide",partner:"guest",fromFrame:22,byFrame:25,holdFrames:1,
      distanceM:[1,3],actorFacingDeg:4,partnerFacingDeg:4,actorSourceSpan:[2,6]},
    {id:"answer",actor:"guest",partner:"guide",fromFrame:23,byFrame:30,holdFrames:2,
      distanceM:[1,3],actorFacingDeg:4,partnerFacingDeg:4,actorSourceSpan:[1,7],
      after:[{id:"intro",minGapFrames:1,maxGapFrames:1}]}
  ]
});
if (p.state!=="staged") return {reason:p.reason, first:ensembleCue.attempt(p,0)};
return ensembleCue.handoff(p);
~~~

- Each of 2–3 actor entries names a **winner** venue, the half-open
  source clip span and 1–6 exact entrances the director permits. Chosen
  source poses keep their absolute modeled world coordinates and do not
  retime, collide, push, move game characters or transform the set.
  Put every source venue in the same authored world coordinate system
  before auditioning. Neither identical venue labels nor this tool certify
  cross-file registration. Use the already-registered venue marks in
  the StoryCasting inputs. Each source clip must share the exact rational
  frame rate with the output; an absent role is not held at an edge pose.
- `root` names a world anchor used for simultaneous **XY** spacing.
  `aim` names a pose joint whose world location and orientation drive the
  3D partner-distance and facing checks. `forward` is the declared local
  forward vector of that aiming joint (default `[0,1,0]`). Add at most
  eight `witnessJoints` per actor if comparison proxies need other joints.
- A beat needs both named actors co-present for a consecutive hold
  finishing by its inclusive deadline. Optional source phases constrain
  exactly which part of each actor's own phrase qualifies. Facing
  tolerances separately constrain each actor. A dependency's gap is the
  number of full shared frames **strictly between** the predecessor's
  last frame and the successor's first frame. Earlier declared beats
  may be delayed within their legal windows to satisfy later dependencies.
- Candidate entrances are ordered by smallest summed shift from preferred
  entrances, then stable numeric choices in sorted role order. For each
  candidate, solve compatible causal holds jointly rather than committing
  the first individual cue. Never pass on a partial cue schedule or
  allow a short beat to hide a too-close sampled cast interval elsewhere.
  Report a search-budget stop separately from no feasible schedule.

## Audit the result

- `ensembleCue.attempt(p,0)` inspects the preferred start vector,
  listing eligible beat intervals, the first refused phase, and any
  protected-spacing miss. A positive beat can still be incompatible with
  the required gap before another beat.
- `ensembleCue.frame(p,{frame:25})` binds the shared clock, source
  editorial frame and original/reconstructed pose hashes for each actor.
  It keeps authored 3D orientation estimates and XY spacing distinct.
- `ensembleCue.review(...)` reuses the supplied proxy Playblast with one
  fixed authored viewpoint. Supply ordered frames, a selected attempt
  (or default winner) and `proxy:{view,roles}`, where a role describes
  `{actor,joint,min,max,colour?}`. Only explicitly requested source
  joints can be rendered. Refused comparisons require
  `reviewFailed:true`; choose a co-present subset if an original
  actor is absent at the failed frame. Never invent invisible actors or
  claim this ruling proves camera visibility or costume quality.
- `ensembleCue.handoff(p)` is only available after complete staging. It
  supplies exact selected shared spans, actor source spans, independent
  pose-package identity, nominated cue intervals and a digest of every
  sampled shared frame. It is not a cut, export of game assets, native
  actor command or release approval.

In the disconnected museum fixture, the preferred guest entrance is too
late. A two-frame change makes introduction frame 24 and answer frames
26–27 compatible. A separate moving-track case refuses contemporaneous
entrances at 0.24 m against a 0.4 m limit, then finds a later entrance
whose minimum sampled clearance is 0.68 m. Forty-eight independently
enumerated timing cases exercise rotated positions, different clock
origins and a 24000/1001 frame rate. Run
`node --test tools/tests/ensemble-cue.test.mjs` to rerun these
and the real disconnected MCP. This verifies synthetic sampled poses
only, not contact, visibility or motion between samples.
