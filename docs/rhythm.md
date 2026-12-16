# Lock a rehearsal or edit to a supplied musical grid

A music-driven reveal can need both the downbeat and enough time before
the following turn. If you snap each cue to its nearest beat individually,
the two marks may conflict. `rhythm.plan` chooses them together on exact
video frames under an authored tempo map, meter and motion/edit timing
constraints. It does not listen to music, extract tempo, change playback,
stretch audio, edit media, or start a game timeline.

```js
return rhythm.plan({
  fps:24, durationFrames:100, subdivision:2, swing:[2,3],
  tempo:[
    {beat:0,atUs:0}, {beat:4,atUs:2000000}, {beat:8,atUs:3600000}
  ],
  cues:[
    {id:"reveal",align:"downbeat",window:[36,60],prefer:46},
    {id:"turn",align:"offbeat",window:[50,68],prefer:54},
  ],
  links:[{id:"hold",from:"reveal",to:"turn",frameGap:[10,16]}],
});
```

The reveal goes on frame 48. The offbeat nearest the turn's preferred
frame 54 is too early to keep the required hold; the whole slate uses the
next offbeat on frame 64 instead. At 24 fps the separation is 16 frames,
not an inferred delay in the game. Change the hold maximum to 12 frames
to see where this supplied grid and frame window become incompatible.

## Supply pulse and raster timing

- Use an integer FPS or exact rational `{num,den}`, e.g.
  `{num:30000,den:1001}`. The show has `durationFrames` available frames
  numbered from 0, exclusive of the duration boundary, up to 180 seconds.
  Frame instants are exact multiples of `den / num` seconds. Use the exact
  integer output frame when transferring a cue to another editor.
- Give 2–12 tempo anchors `{beat,atUs}`, starting at beat 0 and increasing
  in both fields (up to beat 80). `atUs` is an integer microsecond timestamp
  relative to the output's time origin. The first beat can start later than
  frame zero. Adjacent anchors define a constant period between them
  (40–300 beats per minute), with no phase reset at tempo changes.
  A tempo ramp can be approximated with additional authored anchors;
  the tool doesn't infer one from sound or interpolate a smooth BPM curve.
- Optional `meter` starts with `{beat:0,beatsPerBar:4}` (default) and
  changes only on a previous barline. `beat` indices are zero-based;
  result `bar` and `beatOfBar` are one-based. The beat is the musical
  pulse unit **you** chose, not a time signature read from a recording.
- Use `subdivision:1` for beat starts only, 2 (default) for straight
  halves, 3 for thirds, or 4 for quarters of a beat. With 2 or 4, explicit
  rational `swing:[num,den]` splits each pair by the supplied ratio
  (0.50–0.80). A tick's ordinal remains
  `beat * subdivision + sub` even when durations between ticks differ.

## Choose a whole slate, not isolated nearest beats

Give 1–16 distinct cue IDs and inclusive frame `window:[first,last]`.
Choose `align:"downbeat"|"beat"|"offbeat"|"grid"` (default `grid`). You
can pin a specific `beat` and/or `sub`. `prefer` is an optional frame
inside the window (default midpoint), and `weight` makes preference
deviation costlier for a particular cue. Every frame inside the supplied
snap tolerance around an allowed tick is eligible, not just the closest
frame. The default `maxSnapUs:25000` can be tightened globally or per cue
as `snapUs`. Tight limits can make a musical instant unrepresentable
on the selected frame grid. Snap admission is calculated with exact
integer rational arithmetic, including fractional video rates and swing.

Up to 32 ordered links can require signed `frameGap:[min,max]` and/or
signed `tickGap:[min,max]` from one cue to another. Positive means later.
Use both if necessary: a two-beat hold before a change in tempo need not
last the same number of frames after it. Use a frame minimum of 1 if two
cues must not land on the same frame. The tool does not invent causal or
exclusive-resource ordering.

The finite search uses consistency across links and minimizes the sum of
weighted frame-preference deviations, then weighted absolute snap error.
A `planned` result gives the chosen frame, signed output-minus-grid
`errorUs`, and musical location for every cue, plus verified model link
gaps. A `blocked` result can explain an empty cue window or lack of a
compatible full assignment. If it names one link group that emptied a cue
domain, that is a search explanation, not an exhaustive conflict core.
If the candidate/node/support-work budget is exceeded, `budget` returns
no assignment rather than treating an unexplored alternative as impossible
or an unproven candidate as optimal. Narrow the cue windows or loosen the
creative constraint deliberately. Each cue has at most 128 candidates
and the entire slate at most 1,200; `maxNodes` controls the branch budget.

## Carry the marks forward without promoting them to evidence

`rhythm.grid(originalPlan,{start,limit})` pages the same authored ideal
pulse (including when planning is blocked). The nearest in-range frame
can miss a cue tolerance or refer to music outside the show; check
`inHorizon`, `nearestErrorUs` and your edit. Neither method says that
a musical accent is in actual audio, that a player rendered a frame at
that instant, or that a motion completed in the planned time.

Feed a chosen cue's integer `frame` to an
[`editTime.plan`](edit-time.md) beat with its own independently supplied
source frame. Its `frameUs` can be converted to milliseconds for
[`rehearsal.solve`](rehearsal-timing.md), but recheck integer rounding
and the complete rehearsal constraints. Review the real audio, edit,
and action separately. An authored guide pulse doesn't stand in for
reactive confirmation, observed silence, or dispatch authorization.

Run `node --test tools/tests/rhythm.test.mjs` for exact video timing,
global constraints compared to an exhaustive test oracle, and the real
offline rhythm → edit plus rehearsal workflow. No actual music, footage
or game was used.
