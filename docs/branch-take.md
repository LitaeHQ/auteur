# BranchTake: alternate acting inside one locked master

A director can rehearse two or three different acting choices inside the same passage without redoing the lead-in or aftermath. This is an offline authored animation workflow, not interactive branching, game playback, an editorial file, or evidence that a gesture reads to an audience. It reuses original all-venue StoryCasting selections and rebuilds every resulting pose through PerformanceBridge and separate forward kinematics.

## Example: gallery guide, left invitation versus right invitation

Audition a quiet master and two distinct reactions with the same rig. Provide the original returned handles, not copied summary JSON. Between frames 4 and 16 the guide may only turn their wrist. The heel and the look anchor are protected in world space; the cuff and wrist are audited for excess sampled speed and a lurch at either join. In this example the cuff signals a different direction in each valid option. The initial left choice starts its source too early, another left choice moves too abruptly at the join, and the trusted left choice lands on frames 8–9. The right choice lands on 9–10. Neither choice may accidentally play the other choice's marker cue. The held scene before frame 4 and from frame 16 is identical to the master.

Use `tools/tests/fixtures/branch-take.mjs` as a complete input example, or use your own original auditions and brief:

```js
const master = storyCasting.audition(authoredMaster);
const left = storyCasting.audition(authoredLeft);
const right = storyCasting.audition(authoredRight);
const p = branchTake.plan(master,{left,right},directingBrief);
if (p.state !== 'rehearsed') return p;
const wrong = branchTake.inspect(p,{branch:'left',trial:0});
const cue = branchTake.frame(p,{branch:'left',frame:8,joints:['heel','cuff']});
const picture = branchTake.review(p,{branch:'left',frames:[3,8,16]});
return {wrong,cue,picture,firstPage:branchTake.handoff(p,{branch:'left',limit:1})};
```

## Contract

- `clock.fps` is an exact supported rational rate. All auditions must already be on that rate. `range:[first,end)` is an 8–32 frame excerpt in the master clock; `edit:[in,out)` must leave two unchanged guard frames on either side. Each source is an accepted selected venue with the exact same joint IDs, parents, bind offsets and bind quaternions. Source clocks are not time-stretched. A trial supplies `{start,enter,leave}`: its `start` source frame plays on the first frame of the splice, with the two lengths choosing how many sample frames ramp on or off. There must be a fully alternate frame between ramps. Give up to five explicitly permitted choices per branch, ordered by preference.
- `channels:{wrist:65}` releases only that local rotation and only up to the supplied change (in degrees versus the master at that frame). The root translation stays byte-for-byte unchanged unless `limits.maxRootDeltaM` is nonzero. Unlisted local joints always keep the master keys. Within ramps, positions are linearly mixed with smoothstep phase weights and the released joint quaternions take that same weight along the unique shortest arc. An ambiguous half-turn, unsupported rig, unaccepted source or missing exact frame does not become an invented pose.
- `protect:[{joint,positionM,angleDeg},...]` compares protected world positions and orientations to the sampled master on every frame, rather than assuming holding an ancestor will preserve a descendant. `watch:[...]` applies sampled speed (`maxSpeedMps`, `maxAngularDegS`) and seam change versus the matching master edge (`seamSpeedMps`, `seamAngularDegS`) at the first editable frame and the first preserved frame after the splice. Changes to other world points are not proven safe unless the brief protects or watches them. Results do not prove continuous acceleration, contacts, clearance or perception.
- `cue:{joint,target,window,holdFrames,positionM,minMasterM}` names a joint center and an authored world mark, an exact half-open frame window and the hold length. A branch counts its own cue only on fully alternate frames whose marker is within tolerance and differs sufficiently from the original master. The search then tests every selected branch against each rival target for that rival's full hold, even through an ease ramp. If any branch also plays a rival cue, the search tries another approved combination or reports `no-mutually-distinct-branch-set`.
- `inspect` preserves failure measurements; `frame` can compare exact before/during/after samples. `review` yields a matched Playblast proxy PNG under exactly the authored stage and view supplied in `proxy` (PerformanceBridge format). Refused or unselected trials require `reviewFailed:true`, are explicitly annotated as uncleared, and cannot be handed off.
- `handoff` requires a fully verified choice set. Join the exact JSON key pages until `nextIndex` is null, checking `keysSha256` on the merged frame array and each page's canonical `sha256` without its own hash field. Keep the matching original authored proxy and brief name; pass the assembled `{rig,frames}` plus `clock` and that proxy to `performanceBridge.plan` in a separate invocation. The resulting package must match `performanceSha256`. Use a JSON string return for precise quaternions and keep pages small enough for MCP output. The top-level choice receipt binds each option’s source, resulting pose stream, and exact keys; matching a digest is not a claim about a game or another production's stage.

Run `node --test tools/tests/branch-take.test.mjs tools/tests/language-registration.test.mjs` locally. The tests include off-phase, excessive entry change, wrong rig, protected-position and rival-choice refusals, global backtracking, analytic rotated/pitched held-out geometry in three rational clocks with nonzero origins, and real MCP stdio PNGs from a disconnected process. No game calls, host changes, runtime contact or live validation.
