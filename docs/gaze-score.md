# Stage a shared look, reaction or reveal

Give the cast something deliberate to look at. In this example the
host and guest notice each other, then have room to turn toward a
parcel. `gazeScore.plan` solves the attention cues together instead
of choosing each look independently. It is an offline virtual score,
not a GTA actor task or proof of eye contact.

```js
const p = gazeScore.plan({
  durationS:3,
  cast:{
    host:{eye:[0,0,1.6]},
    guest:{eye:[0,2,1.6],bodyYawDeg:180},
  },
  targets:{parcel:[.8,1,1.2]},
  beats:[
    {id:"notice",fromS:0,toS:1,
     looks:{host:["guest"],guest:["host"]},mutual:[["host","guest"]]},
    {id:"reveal",fromS:1.75,toS:2.5,
     looks:{host:["parcel"],guest:["parcel"]}},
  ],
});
if (p.state !== "planned") return p.failure;
return {looks:p.choices, inTheTurn:gazeScore.at(p,1.4)};
```

At 1.4 seconds the two actors are in modeled turns, not looking at
either exact target. The parcel is a supplied XYZ mark; its location
and the eyes in this example are not game observations.

## Describe the blocking

- Supply 1–4 named cast roles, and optionally up to eight other named
  targets. The `eye` point of a cast role is itself a possible target
  for the other actors, never for that same role. All points are
  world XYZ metres. For a moving eye or landmark, use
  `{keys:[{atS:0,pos:[x,y,z]}, {atS:durationS,pos:[x,y,z]}]}`
  with 2–12 keys covering the whole scene. Positions between those
  keys are straight model segments. Choose a stable eye offset or
  mark at each position; the module doesn't infer any from a body
  pivot or animation.
- Each actor's `bodyYawDeg` is a fixed level torso reference through
  the score. Positive yaw turns left from +Y. Optional `yawDeg` and
  `pitchDeg` are ordered angular ranges in that reference (defaults
  ±70° yaw and ±45° pitch). `maxTurnDegPerS` limits total virtual
  angular speed, default 160. These are authored geometry constraints,
  not verified anatomy.
- Supply 1–8 ordered holds. Each hold has 1–3 target choices for
  every cast role under `looks`, either a target name or
  `{target,cost}`. Cost defaults to list order, so the first entry
  is preferred. `mutual:[["host","guest"]]` requires both roles to
  choose the other one's eye; include these targets in their lists.
  `distinctTargets:true` prevents both actors selecting the same
  target within that beat.
- Optional opaque `obstacles:{name:{min,max}}` are supplied world
  axis-aligned boxes. `sightPadM` inflates them, and `minDistanceM`
  keeps a target away from the eye singularity. Do not supply an
  actor's own body proxy as an intervening obstacle.

## Read the modeled behavior

Each hold is screened over every whole linear interval between its eye
and target keys. The pitch and angular-rate limits are checked at
interior extrema, not just at the ends. For possible occlusion, the
test uses a conservative hull containing every sightline between its
two end rays. An overlapping obstacle may be a false positive; it is
reported as a potential obstruction over an interval, not a proven
occlusion or its exact time.

Between holds, the model checks the constant-speed shortest turn and
its intermediate yaw/pitch. No gap means the two directions must
already agree. Turns carry orientation only and intentionally don't
check sightlines to either target during the neutral transition. Give
the actors more turning time or another target choice when a transition
cannot fit. The solver minimizes supplied preference cost across the
scene, then total turning angle. For example, it can pick an early
glance at a less preferred target to avoid an impossible fast swing
on the next cue. A failure result gives a representative blocked
candidate, not every possible explanation.

Keep the successful original report in the same script and call
`gazeScore.at(p, atS)`. At a hold it gives the selected target and
virtual direction. Between holds it gives the moving direction
without asserting attention to any object. Before the first hold and
after the last, the gaze is unassigned. Use the resulting beat list
when rehearsing a shot, or plan [matched cameras](eyeline.md)
separately after confirming the real actors and their poses.

No actor, camera, eye, bone or target is bound or changed, and no
actual gaze, face, occlusion, ground, renderer bit or physical
movement is verified. That requires an independently observed take.

Run `node --test tools/tests/gaze-score.test.mjs` to exercise mutual
glances, timing choices, interior extrema, sight fan obstruction,
continuous moving targets and disconnected MCP.
