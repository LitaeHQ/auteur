# Rehearse where the sound goes in a shot

A rolling cart can swamp a line even if its cue is correctly timed. Use
`foley.plan` to position supplied moving emitters around a listener, reserve
foreground time and quiet, and find a workable set of **fixed editorial
gain trims** under a simple direct-path stereo model. This does not read a
sound asset, play or record audio, or configure the GTA mixer.

```js
const s = {
  durationMs:2000,
  listener:[{atMs:0,pos:[0,0,1],headingDeg:0}],
  sources:[
    {id:"guide",path:[{atMs:0,pos:[-2,2,1]}],cues:[
      {fromMs:200,toMs:1800,bodyDb:-24,peakDb:-18,attackMs:70,releaseMs:80}
    ]},
    {id:"cart",maxTrimDb:18,path:[{atMs:0,pos:[1,2,1]},{atMs:2000,pos:[3,2,1]}],
      cues:[{fromMs:0,toMs:2000,bodyDb:-21,peakDb:-12}]}
  ],
  focus:[{id:"guide",fromMs:300,toMs:1500,minBodyDb:-36,advantageDb:6,pan:[-1,-.2]}],
};
const mix=foley.plan(s);
return {mix,midpoint:foley.at(mix,950)};
```

These fabricated inputs put the guide on the left and recommend cutting the
cart by 12 dB. `mix.trim` values are the amount to **subtract**, not an
instruction for a provider. Set an emitter's `maxTrimDb` to zero (the default)
to keep its gain fixed. The planner will report when that version of a mix
doesn't work.

## Author the listening model

- Give 1–4 named emitters, a listener, and 100–12,000 ms total time. A fixed
  path has one key at time zero. Moving paths have 2–16 ordered keys starting
  at zero and ending at `durationMs`. Use world XYZ in metres. Listener
  yaw is in degrees, with zero looking towards +Y, positive yaw turning left.
  Position interpolates linearly; yaw uses the short arc and needs intermediate
  keys before a near-180° spin. A hard cut or changed audio-listener layout
  should be a separate slate. The camera and in-game audio listener need not
  be the same.
- Each emitter has 1–4 half-open, non-overlapping cue intervals with two
  separately **supplied** levels: representative `bodyDb` and an upper
  `peakDb` in dBFS at the declared reference distance (default 1 m). Give
  known values or label them hypothetical when communicating the result.
  The model uses capped inverse-distance amplitude falloff and optionally
  linear-amplitude `attackMs` or `releaseMs`. It doesn't infer these values
  from an asset name, a speech flag, or an arbitrary audio recording.
- Use up to eight `screens`: `{id,a:[x,y],b:[x,y],z:[low,high],lossDb}`.
  A supplied vertical segment can reduce the modeled direct ray if hit
  in its interior. Endpoint or collinear grazing gives a range covering
  **no loss** through **the declared loss**, and multiple declared losses
  add in dB. These are author-provided hypotheses, not acoustic or
  material measurements. No reflections, bounce, reverberation, directional
  microphones, wave delays, Doppler, occlusion mixing, or game audio data.
- Normalized horizontal bearing projects left (-1) to right (+1), with
  equal-power ear gains on the supplied stereo model. Front and back can
  have the same pan. A vertically aligned emitter has no defined bearing;
  it can't confirm a requested pan and is budgeted fully to either ear.
  The result is neither a listener's perception nor binaural audio.

## Protect a moment, and retain contradictions

At samples in a `focus` interval, the focal emitter must meet `minBodyDb`,
and its lower modeled body amplitude must exceed the **sum** of competing
upper body amplitudes by `advantageDb` (defaults -50 and 6 dB). Optional
`pan:[low,high]` constrains the focus source's modeled direction. Model
cancellation is not counted. Headroom uses the upper possible peak
amplitude summed per ear at every sample (`peakCeilingDb`, default -2 dBFS).
A `quiet` interval uses the same conservative per-ear sum against
`maxPeakDb` (default -48 dBFS).

Trims are one static gain per emitter throughout the score. Up to 24 dB of
trim is allowed for each; the search minimizes **total** trim, then the
largest one, on a discrete 2/3/4/6 dB grid (default 3 dB) that also includes
each allowed maximum. It doesn't invent gain boosts, dynamic side-chaining
or action commands. If each turn is individually possible but the turns
require contradictory static gains, the result reports
`incompatible-fixed-trims`; edit cue overlaps or author separate slates
rather than making up a passing mix. `individual-limit` identifies a
single bound that cannot be met even with the most favorable allowed trims.
`foley.at` lets you scrub a blocked result with untrimmed inputs for comparison;
it never silently presents those settings as a valid recommendation.

The model evaluates at most 128 grid/author points, including key times and
either side of cue, focus and quiet boundaries. The default `stepMs` is
100 ms. `planned` applies only at those submitted model samples. Use
`foley.at` with the original same-run plan to inspect another relative
time, including a fast screen crossing that the grid did not see. There
is no continuous acoustic clearance or headroom guarantee. A
`null` dB value means no modeled signal at that point, not verified silence.

## Keep the evidence separate

A rebased [motion score](motion-score.md) supplies useful candidate emitter
positions via `motionScore.at(placement, atMs).poses.role.pos`. They are
modeled positions, not independently observed sound sources. Use
[`audioEvidence.audit`](audio-evidence.md) on separately supplied PCM WAV
bytes for cue energy and quiet timing. A matching modeled focus interval
does not authenticate the sound source, and an encoded energy audit cannot
verify the timbre, apparent direction, human audibility or attachment of a
particular sound. Inspect the original audio and the scene independently.

Run `node --test tools/tests/foley.test.mjs` for direct model cases and the
real disconnected MCP case: a transported cart yields a valid Foley slate,
but its independently supplied synthetic WAV burst arrives after the
planned cue and violates the quiet window. No GTA audio, media playback,
host or Windows tests were run.
