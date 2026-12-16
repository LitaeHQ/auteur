# Rehearse mouth timing against an authored sample clock

A spoken scene can look wrong even if the line starts on time: a
required lip closure gets missed, another pose changes too abruptly,
or the mouth keeps moving through the pause. Use `mouthScore.plan`
to lay out a **schematic** performance from independently authored
line/shape marks. It works with the game shut and never accesses
actual audio.

```js
const p=mouthScore.plan({sampleRate:24000,frames:36000,roles:{speaker:[
  {id:"open",within:[4500,6500],holdFrames:1200,shapes:["open","small"]},
  {id:"close",within:[8800,11100],holdFrames:720,shapes:["closed"]},
  {id:"round",within:[14500,17000],holdFrames:1200,shapes:["round"]}
]}});
if (p.state!=="planned") return p;
const t=p.roles.speaker.holds[1].fromFrame;
return {holds:p.roles.speaker.holds,pose:mouthScore.at(p,t),sheet:mouthScore.draw(p,t)};
```

These are invented timings. At the second cue the proxy's opening is
exactly zero, including fractional video-frame offsets: a forced hold
isn't rounded to the closest rendered frame. If the broad open pose can't
close quickly enough, offer a narrower option or change the authored timing
rather than silently skipping the close.

## Author segments with no sample-clock guessing

- `sampleRate` (8,000–96,000 Hz) and `frames` define a shared sample
  clock of 0.15–15 s. Zero is the start boundary; `frames` is the end
  boundary. Supply any real audio-to-shot offset independently before
  entering these values. No video time base, dropped frame compensation,
  device drift or realtime clock synchronization is implied.
- Name 1–4 roles with 1–12 **ordered** cues each. Cue and role names
  start with a letter, contain up to 24 letters, numbers, underscores
  or dashes, and are distinct ignoring case within their map. A cue
  needs `within:[a,b]` and `holdFrames`: the entire hold must fit in
  that window with no overlap into the next cue. Cue windows can
  overlap but their starts strictly increase for one role. Different
  roles can overlap intentionally.
- Try hold starts from `a` plus increments of `stepFrames`
  (default rounded 10 ms in sample frames), and always include the
  last possible start `b - holdFrames`. Give no more than sixteen
  start candidates per window. `preferFrame` can set the target
  start instead of the rounded midpoint of the allowed start range.
- Supply 1–4 preferred `shapes` per cue. Built-ins are `rest`,
  `closed`, `open`, `small`, `wide`, `round` and `teeth`.
  These are authored mouth labels, **not inferred phonemes**.
  You can add 0–12 distinct new names in `shapes:{label:[opening,
  spread,purse,bite]}` with coordinates in [0,1] at 0.001 precision
  and `spread+purse <= 1`. Built-ins stay unchanged. `bite` just
  draws a schematic tooth line; it doesn't solve lip contact.
- Both shot boundaries use the built-in rest shape. Inside a short
  gap the shortest permitted smoothstep blend is centered, with
  zero velocity at both ends. Per-coordinate limits use modeled
  units per second and per second squared: `rates` defaults to
  [14,11,11,12] and `accel` to [300,240,240,260]. A complete blend
  must fit `maxBlendFrames` (default rounded 190 ms).
- A gap at least `idleGapFrames` (default rounded 430 ms) instead
  returns to rest after the preceding hold and leaves it again
  before the next hold, with at least `idleHoldFrames` (default
  rounded 90 ms) actually spent at rest. This is a declared **proxy
  rule for unassigned time**, not audio-verified silence. If such a
  gap cannot fit release, idle, and preparation, the score blocks.
  Shorter gaps do not imply rest.

The search solves each role across the entire shot, minimizing summed
distance from preferred starts, then shape preference cost, then total
blend duration. It does not choose an independently convenient pose
only to strand a later mandatory closure. A blocked `frontier` names
the first cue with no compatible prefix (or the final return to rest)
and returns example reasons. It only rules out your named options
and set of starts.

## Preview and export, without claiming a render or lip-sync pass

- `mouthScore.at(p,t)` scrubs one integer sample boundary on the
  original same-run plan. `mouthScore.draw(p,t)` produces an SVG
  contact sheet of simple colored shapes, not a likeness or actual
  capture. In particular, a closure between rendered frames may
  not be represented at that delivery frame rate.
- `mouthScore.curve(p,role,fromFrame?,toFrame?)` exports original
  full intervals that intersect the requested sample span. To
  materialize the curve outside Auteur, use normalized
  `u = (frame-fromFrame)/(toFrame-fromFrame)`. For `smoothstep`,
  blend weights are `u*u*(3-2*u)`; for a hold the endpoints match.
  Don't crop a segment and re-ease it. Request smaller windows
  for long curves rather than treating truncated text as a score.
  All pose values are schematic parameters, not Facial Action Units.
- Watch a separately captured take or listen to the real delivery
  to evaluate sync and expression. [Dialogue planning and audit](dialogue.md)
  handles speech activity and dispatch evidence separately. This
  module can't identify an actor, infer mouth shapes from a voice,
  create audio, retime a file, change a rig, or verify game speech.
