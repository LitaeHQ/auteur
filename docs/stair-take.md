# StairTake: block a complete articulated take over an uneven fictional stage

An approved footfall is not yet a playable performance. A low shoe trace can pass at the start and end while hitting a bar midway. A high trace can clear all modeled scenery but ask a particular rig for an impossible pose. StairTake distinguishes both from a fitted take whose two soles and original untouched channels also pass at every exact editorial frame.

Use this for **authored offline rehearsals only**. All pads, obstacles, body geometry and directions are supplied by the author. No survey, in-game movement, collision readback, body balance, support force, mesh clearance or perceived visual success is claimed.

## Example workflow

`tools/tests/fixtures/stair-take.mjs` gives a complete input. It rehearses three progressively higher pads from a two-venue StoryCasting selection. The low swing strikes the supplied orange bar halfway through, an excessive lift passes continuous intent geometry but the virtual leg cannot make the key, and the next authorized lift allows the performer to finish on both final pads.

```js
const person = storyCasting.audition(authoredActor);
const p = stairTake.plan(person, unevenStageBrief);
const why = stairTake.inspect(p, {});
if (p.state !== 'rehearsed') return why;
const onBar = stairTake.frame(p,{frame:p.clock.firstFrame+8,joints:['soleL','soleR','torso']});
const picture = stairTake.review(p,{frames:[p.clock.firstFrame,p.clock.firstFrame+8,p.clock.firstFrame+42]});
return {why,onBar,picture,firstPage:stairTake.handoff(p,{limit:1})};
```

## Inputs and proof

- `venue` selects an already accepted original StoryCasting performance, not a copied summary. `range:[first,end)` keeps its exact rational editorial clock, including nonzero origins. Use 10–54 frames and an original rig with no more than 18 joints. XY are world metres and +Z is up. The authored sole joint has local +X as its toe and +Z as its normal; `offset` may move the witness center to the bottom of the modeled shoe. `halfM` is half length, half width and half sole-box thickness.
- `terrain:{id:{min,max}}` names 1–13 modeled rectangular solids. A moving or standing foot's mark names one pad and the exact XY centre and yaw on its top. `initial` names both starting marks. For each of 1–4 alternating `moves`, give a unique ID, `foot`, `fromFrame`, `landFrame`, `to`, and 1–4 `takes:{id,liftM,liftFrames,dropFrames,pitchDeg?,viaXY?}` in preference order. The takeoff and landing coordinates are held marks, and interior frames are airborne. Require at least one held frame before the other foot takes off, not overlapping airborne windows. A solid enclosing the fixed partner shoe is included as a blocker in each continuous nominal sweep.
- `rootTrack` supplies 2–18 exact frame/pelvis pairs covering the excerpt, interpolated linearly. `controls` explicitly authorize ordered angular corrections for known joints on only one foot's ancestry, never shared ancestors. The fixed nominal trajectory is handed to PosePins; independently reconstruct original world joints from exact source keys and check unchanged locals (including the upper body) and corrected local sample rates. Edited root displacement and sample velocity are separately bounded. Preserved local rotations do not mean world-space positions are unchanged: the pelvis travels through the authored stage.
- First, `soleTransfer` continuously proves each **intended** whole-shoe trajectory has a separating-axis buffer around provided solids, and reports blocked/inconclusive alternatives separately. Next, try bounded combinations, fitting position and two independent directions of **each** sole simultaneously on each exact frame. Independent PerformanceBridge playback measures realized foot positions and angles, actual foot/terrain and foot/foot separating axes, all four planted corner heights and insets, plus the frozen local channels and rates. A small explicit touch-pad penetration tolerance is for numeric authoring; no permitted penetration into other terrain. Neither the sampled realized rig nor its contact between those exact frames is certified. Disclose `realizedBetweenFrames:null` rather than relabelling the intended proof as runtime evidence.
- `inspect` preserves continuous geometry refusals, simultaneous solver failures, and realized sample failures; only the last may retain a fitted proxy for diagnostic `reviewFailed:true`. `frame` exposes authored phase, sampled world shoe geometry and which pads are designated holds. Use the same `proxy` in positive and negative pictures. These are authored proxy boxes, not game or rendered character footage.
- Portable handoff is available only after the complete sequence passes. Join `take.frames` pages, maintain the stated exact `clock`, verify the canonical `keysSha256` on the combined frame array and each page's `sha256` without its own hash field. Use the same brief `name` and authored `proxy` when reopening `{rig,frames}` in `performanceBridge.plan`; match `performanceSha256`. Use a JSON-string MCP return to preserve quaternion precision and small page limits to fit the result channel.

Run `node --test tools/tests/stair-take.test.mjs tools/tests/language-registration.test.mjs`. Includes authored geometry and actual public disconnected rendering, independent playback on a different 90-degree stage at 24000/1001 with nonzero origin, an analytic solid-separating oracle, turning and pitched soles, and separate missing clearance/pose/rate refusals.
