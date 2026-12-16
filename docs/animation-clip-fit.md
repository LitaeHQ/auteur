# Fit visual clips to a beat

You have a plan for **when** two actors should react. The available clips
may have different lengths and their accents may fall in different places.
`anim.fitClips` can choose clips and propose playback speeds, then run
the resulting draft through [`anim.rehearse`](directing.md). It never
loads a dictionary, starts an animation or binds actors.

Use this example in **run** with the game closed. The clip names and phase
values are illustrative, not claims about installed assets.

```js
const p = await anim.fitClips({
  duration:4, actors:["lead","guest"], maxDictionaries:1,
  cues:[
    {id:"raise", actor:"lead", window:[.25,2.25], accentAt:1.25,
      candidates:[{dict:"shared_gestures",clip:"lead_raise",seconds:1.6,accentPhase:.5}]},
    {id:"answer", actor:"guest", window:[.5,2.5], accentAt:1.25,
      candidates:[{dict:"shared_gestures",clip:"guest_answer",seconds:1.5,accentPhase:.4}]},
  ],
});
return p.state === "planned" ? {choices:p.choices,rehearsal:p.rehearsal} : p;
```

The two nominal accents land at 1.25 seconds even though the clips start
at different times. That follows from the lengths and the accent phases
you supplied, not from observing an actual motion.

## Choose a clip

- Give 1–6 named actor roles and 1–6 cues, a scene duration up to 60
  seconds, and a time window in seconds for each cue. A role's own
  windows may not overlap. Another role may act at the same time.
- Give up to six exact `candidates` per cue with `dict`, `clip`,
  and `seconds`. An unknown duration is not guessed. Alternatively give
  a `query` to shortlist named assets from the local clip index
  (`anim.clips`). That search can run with the game closed. A name match
  does not prove that the clip does what its name suggests. The candidate
  list is bounded, not an exhaustive catalogue search.
- Use default `align:"start"` to begin at the window's opening or
  `align:"end"` to finish at its closing. A shorter clip need not fill
  the remaining window. To synchronize an accent instead, set
  `accentAt` in scene seconds and provide each candidate's known
  `accentPhase` in normalized clip time. A local name search does not
  produce accent phases; for a synchronized accent supply the annotated
  clips explicitly. A phase describes a pose or moment you have already
  identified, not a phase to send to the engine.
- `minRate` and `maxRate` default to .75 and 1.25, and `blendS`
  to .08 seconds. The fitter preserves the nominal full play time rather
  than cutting a clip to make it fit. It reserves a check inside the
  modeled duration and outside both blends. `maxDictionaries` limits
  the combined distinct dictionary requests for the whole draft.

Inspect `assets` to see the candidates inspected and why any were
rejected. The fitter tries all fitting combinations within the supplied
shortlists and dictionary budget, preferring the least total change from
normal playback speed, then fewer dictionary requests, then input
candidate order. A blocked score has no draft: widen a window, add a
different clip, check an unknown duration, or make the bank budget larger
rather than substituting an unspecified gesture.

A planned result returns plain `draft` input already accepted by
`anim.rehearse`, not a command that has been run. `checkAt` names times
to check that the exact clip is playing; it does not check the intended
accent, eye line, synchrony on a rendered frame or physical contact.
The game could blend, refuse or cut short a clip, and actual timing and
rate need separate verification. Nothing here proves asset availability,
actor compatibility, playback, or visibility. Any future live use needs
a fresh, explicit cast and independent evidence.

Checks: `node --test tools/tests/animation-clip-fit.test.mjs` uses
supplied data, synthetic catalogue responses, and the normal MCP stdio
server with no game connection.
