# Fit an authored dialogue performance onto accepted body blocking

**Offline authored facial animation, not automatic lip-sync for a real
recording.** DialogueFace bridges [MouthScore](mouth-score.md) sample cues
into [FaceRig](face-rig.md) blendshape weights on independently accepted
[EnsembleCue](ensemble-cue.md) body clips. A speaker's short closed-mouth
consonant must still survive if no video frame lands inside it.
A listener can react with brow motion without acquiring the speaker's jaw
motion. No audio is read, shifted, extracted, analyzed or synchronized to a
recording by this tool. No engine face or camera is changed.

~~~js
// 'sound' is an original authored MouthScore plan, not actual WAV data.
// 'body' is the original fully staged EnsembleCue result.
const p=dialogueFace.plan(sound,body,{
  sampleRange:[0,12000],
  audioAtSceneFirst:0,
  extraFitKeys:7,
  roles:{
    guide:{
      headJoint:"aim",mouthRole:"narrator",rig:speakerRig,
      mapping:[{feature:"gap",baseMm:0,gainMm:[8,0,0,0],
        toleranceMm:.78,fitToleranceMm:.045}],
      closure:{feature:"gap",bandMm:[-.025,.05]}
    },
    guest:{
      headJoint:"aim",rig:listenerRig,
      protected:[
        {id:"silence",fromSample:0,toSample:12000,bands:{gap:[.13,.20]}},
        {id:"listening",fromSample:4050,toSample:8100,bands:{brow:[1.1,1.3]}}
      ]
    }
  }
});
if(p.state!=="authored")return {reason:p.reason,actors:p.actors};
const a=dialogueFace.sample(p,{actor:"guide",sample:5573});
const b=dialogueFace.frame(p,{actor:"guest",frame:105});
const h=dialogueFace.handoff(p,{actor:"guide",fromIndex:0,limit:6});
return {a,b,h};
~~~

## Preserve source and controls

- The audio interval uses **sample boundaries** from one original,
  reviewed MouthScore plan. Choose an exact `sampleRange`, and declare
  how many input samples have passed at the ensemble's first editorial
  frame via `audioAtSceneFirst`. For editorial frame `f`, the source
  sample is `offset + (f - firstFrame) × sampleRate × fpsDen / fpsNum`.
  The returned numerator and denominator are exact integers; never round
  to a nearest video or audio frame before fitting. Every face role needs
  an accepted body clip covering the entire requested audio range and a
  witnessed head joint for every corresponding video sample.
- Each actor's `rig` is a FaceRig marker/control/feature specification
  (in local millimetres) without targets or duration. For a speaker,
  the semantic mapping is `baseMm + dot(gainMm, [opening,spread,purse,bite])`.
  Known MouthScore cue holds become hard shape bands. Authored `closed`
  holds require an explicit second physical-landmark closure band; a
  plausible viseme name or two neighboring open sample times cannot
  stand in for modeled lip geometry. `protected` features for either
  role take inclusive `fromSample` and `toSample` boundaries.
  Listener-only actors deliberately name protected expressions or
  silence, not a mouth source.
- Fit with the existing FaceRig shared limits and control-rate bounds.
  The accepted exported weights are piecewise linear. Discover worst
  disagreement with authored smoothstep mouth ramps by testing interval
  boundaries and analytic derivative extrema of **linear minus cubic**.
  Each legal adaptive key is chosen at an actual failed sample-time
  witness, not a video-frame approximation. Independently rebuild face
  features from the exported controls and preserve hard closure or
  expression extrema; unauthored range, conflicting bands, body absence
  and a remaining tracking error are explicit refusals.

## Inspect as an animation editor, not a transcription tool

`dialogueFace.sample` gives local weights and landmark positions
for any integer audio sample boundary. `dialogueFace.frame` uses
the original accepted editorial body pose and places modeled face
markers on its unchanged head; witness position moves are returned in
world metres, not applied to the scene. The body and source mouth roles
have separate hashes. A failed trial with reconstructed keys may be
inspected, but **no** actor's keys can be handed off after another role
misses a hard requirement.

`dialogueFace.handoff` returns grouped linear control-key pages and
the exact binding, closure extrema, speech curve digest and complete
key hash. Keep the interpolation linear to preserve the proof. To
exchange an exact portable receipt through the ordinary formatted MCP
display, use `return JSON.stringify(h)`; regular display rounds
non-integer values. The modeled landmarks do not say how a real face
performs, how speech sounds, how perceived lip-sync feels or how a camera
renders the face.

The disconnected authored example holds a protected seal across samples
5470–5690; at the two surrounding 24000/1001 editorial samples the mouth
cue is not yet or no longer active. The silent listener independently
holds its brow response. With no adaptive allowance the curve refuses a
visible sub-frame ramp error despite a compliant closure. A conflicting
listener mouth-opening band and a weak speaker rig also fail closed. A
16 kHz case verifies nonintegral sample alignment, and 123 held-out
numerical cases compare the analytic check against an independent dense
oracle. Run `node --test tools/tests/dialogue-face.test.mjs` to exercise
these and the actual disconnected public MCP.
