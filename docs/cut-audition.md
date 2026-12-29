# Cut Audition: choose between authored camera schedules

Two camera edits can both keep the subject visible while cutting badly.
Use **Cut Audition** to evaluate explicit alternative schedules on the
same authored scene, without modifying the performance, cues, framing
criteria or delivery aspects to make one edit pass.

```js
// brief is a complete Camera Editorial specification. Its axis names
// two roles in a directed order, and all entering beats use join:"cut".
const audition = cutAudition.plan({
  brief,
  axisSide:"right",
  schedules:{
    balanced:{cameras:{announce:"wide",approach:"side",reply:"speaker"}},
    closer:{cameras:{announce:"wide",approach:"tight",reply:"speaker"}},
    earlier:{cameras:{announce:"wide",approach:"side",reply:"speaker"},
      cuts:{approach:15,reply:26}}
  },
  cutWindows:{approach:[12,16],reply:[25,30]},
  marks:{
    parcel:{role:"courier",local:[0,0,.1]},
    courier_eye:{role:"courier",local:[0,0,.43]},
    greeter_eye:{role:"greeter",local:[0,0,.43]}
  },
  checks:{
    approach:{action:{mark:"parcel",spanFrames:2,maxResize:1.55,
      maxSpeedFactor:4}},
    reply:{eyeline:{out:"courier_eye",in:"greeter_eye",minRoom:.32,
      outDirection:"right"}}
  }
});
const issue = cutAudition.cut(audition,"closer","approach","wide");
if (!audition.qualified.includes("earlier")) return {audition,issue};
const handoff = cutAudition.handoff(audition,"earlier");
const portrait = cutAudition.preview(audition,"earlier",{format:"portrait",previewFps:8});
return {audition,issue,handoff,portrait:portrait.artifacts};
```

1. **Freeze the authoring brief.** Each option pins a master camera for
   each beat. Optionally select different integer boundaries inside a
   supplied `cutWindows` range, at most 24 frames on either side of the
   original cut. No change to cues, roles, boxes, motion, duration or
   saved camera definitions is allowed. A cue must remain in its original
   half-open beat. A renamed or negligibly different camera does not make
   a separate alternative. The fixed side is defined looking along the
   given ordered action axis: a positive XY cross product of axis and
   first-role-to-camera vectors is left. Mirroring an entire program to
   the other side is not permitted, even if it is internally consistent.
2. **Independently compile each camera option.** It must pass Camera
   Editorial from first to last frame and in every format. Capture
   artifacts and separately authored tracks are not accepted as model
   inputs. Geometry/coverage refusal is distinct from a composition
   issue on an otherwise compiled cut.
3. **Check the exact boundary through both crops.** The outgoing and
   incoming cameras read the same native boundary time and the same
   authored point, via their own solved off-axis crops. Then inspect
   explicitly bounded motion before and after the boundary. All declared
   checks must hold in every format. A shared world trajectory need not
   have readable or consistently directed *screen* motion. A wide cut
   with look room can be an editorial rejection in portrait.
4. **Inspect where it breaks.** `cutAudition.cut` shows fixed-point
   optical coordinates and witnessed violations with specific next
   actions. Optional side-by-side Playblast pixels are actual native
   frames at cut−1 and cut, not two samples masquerading as one exact
   boundary. Same-time geometry and adjacent-frame authored pixels are
   kept separate. Even a camera-qualified option with an editorial
   failure can generate a diagnostic pair, but not a qualifying
   handoff or timed preview.
5. **Export one explicitly named option.** The tool does not silently
   pick a best edit. Qualified options retain the original
   `auteur.camera-editorial/1` handoff, native source trims and cues.
   Feed its `turnover` to `tools/export/export-edit-otio.mjs --spec` to get a
   draft with missing-media references. For another program or a file,
   return the handoff or its `turnover` **alone** in a public MCP run.
   Do not copy a nested copy of several manifests from one display: MCP
   can shorten nested output. A compact `return JSON.stringify(handoff)`
   preserves every number for a small handoff. The timed APNG is proxy
   material, not captured footage or a file to relink as a take.

## Checks and boundaries

- `action` needs a marker inside a role protected in both beats. Compare
  its exact boundary-position jump, full projected box height ratio,
  motion direction and image-travel ratio over each equal native time
  bracket. A near-zero world movement or near-zero image movement is
  independently refused; no confident direction is inferred from a
  dwell. Every bracket must fit its own actual source window. Sample
  every integer step of both brackets, withholding a match if a reverse
  step is hidden inside a positive net chord (over 1 mm in authored
  world travel or .0005 picture heights on screen). This is finite
  sampled evidence, not proof about subframe motion. Defaults:
  span 2 frames, max jump .15 picture heights, max size ratio 1.8,
  max direction change 35°, max screen-speed ratio 2.5, minimum world
  travel .015 m and minimum image travel .006 picture heights. Use
  `maxJump`, `maxResize`, `maxAngleDeg`, `maxSpeedFactor`,
  `minWorldTravelM` and `minImageTravel` to pin other limits.
- `eyeline` uses protected outgoing and incoming eye marks, looking at
  the counterpart's projected mark. Each speaking eye must be on
  screen, but the counterpart may be outside the crop at positive
  depth. Require opposite unambiguous horizontal directions, room in
  front of both eyes and maximum vertical eye-position jump. Defaults:
  `minSide:.04`, `minRoom:.22`, `maxHeightJump:.12`,
  `outDirection:"either"`. These are face/target **geometry** checks,
  not a claim that the performer looks that way.
- Per-cut proof includes integer UV nanounits, travel in micrometres,
  and angle in millionths of a degree. UV values use top-left origin
  and the actual delivery aspect/crop. For jump/travel angles, X is
  scaled by aspect so the metric is expressed in picture heights.
  Pixel counts in a diagnostic pair are separate solid-proxy ownership
  readbacks; they do not prove a specific eyelid or a marker texture
  was visible.
- Compare 2–4 exact schedules, 2–8 beats and no more than 720 planned
  format frames across the compared options. Missing, blocked or
  unrepresentable source coverage is not silently substituted by a
  centered crop. The original in-script receipt is required. Public
  output is an authored model artifact, never release approval or live
  Story Mode evidence.

The Gallery Delivery fixture starts with a moving courier and cuts to
a greeter. Two choices qualify. A tight angle breaks the courier's
size/speed match in both formats. Another alternate cut keeps 34.3%
minimum room in wide but only 17.8% in portrait, below the same 32%
gate; the rejected cut remains inspectable. Both qualifying schedules
preserve cue frames 5/20/31, yet place cuts at 13/28 or 15/26. The
reviews are backed by independent APNG decoding and editable draft
metadata in the demo; there is no connected game evidence.
