# Design a slow reveal, a hold and a cut on an edit timeline

`editTime.plan` lets you decide where a moment in an authored take should
land in a new edit. It does not change animation playback, play a timeline,
read video, stretch audio, interpolate pictures or edit files. Start with
source frame counts, frame rates and known edit boundaries that **you**
provide. A source may represent several synchronized channels, but the
planner does not check synchronization or alignment with actual footage.

This draft uses two imaginary sources. It makes the wide reveal hit a named
beat before inserting a different view. The frame counts and source marks
are not claims about the game.

```js
const p = editTime.plan({
  fps:24,
  sources:{wide:{fps:60,frames:241},closeUp:{fps:24,frames:84}},
  rates:{minRate:0,maxRate:3,maxAccel:12},
  segments:[
    {id:"approach",source:"wide",outputFrames:72,
      pins:[{at:0,frame:0},{at:72,frame:120,rate:1}]},
    {id:"slow-in",source:"wide",outputFrames:24,join:"flow",
      pins:[{at:0,frame:120,rate:1},{at:24,frame:150,rate:0}]},
    {id:"hold",source:"wide",outputFrames:12,join:"flow",holdFrame:150},
    {id:"detail",source:"closeUp",outputFrames:36,join:"cut",
      pins:[{at:0,frame:12},{at:36,frame:48}]},
  ],
  beats:[{id:"screen-clears",segment:"approach",atFrame:48,sourceFrame:75}],
});
if (p.state !== "planned") return p;
return {span:p.segments, beat:p.beats, cut:p.cuts,
  sample:editTime.sample(p,[0,48,95.75,96,107,108]),
  where:editTime.find(p,"wide",150)};
```

The named mark maps source frame 75 of the 60 fps wide shot to frame 48
of the 24 fps output: 1.25 s source time at 2 s on screen. The amount of
hold is 12 output frames, not 12 source frames. `find` returns the full
half-open hold interval `[96,108)`, not a guessed representative frame.
At output frame 108 the detail starts at its own source frame 12. Neither
camera movement nor audio is inferred across this cut.

## Describe the source and edit

- Use 1–8 source IDs with numeric constant `fps` from 1 to 240 and
  integer `frames`. The source frame range is `[0,frames)`. Optional
  `cuts` (up to 24, increasing) list the **first frame of each new source
  shot**, not the previous shot's last frame. Cuts inside a moving trim
  force an explicit split. Cuts not supplied are not discovered. For VFR
  footage, use a separately established constant-rate reference instead.
- Choose output `fps` and up to 12 ordered segments covering at most
  180 seconds. Each segment has unique `id`, `source` and positive integer
  `outputFrames`. A segment that uses `holdFrame` freezes one available
  source frame. Otherwise provide 2–12 increasing `{at,frame,rate?}` pins.
  `at` is a **segment-local** integer output frame offset. Start at zero
  and end at `outputFrames`. Every source `frame` is an integer; move
  forward strictly. The final pin is an **exclusive boundary**, so it may
  equal the source frame count. A hold may not use that boundary.
- The first segment starts the edit; each later segment defaults to a
  `"cut"`. `join:"flow"` requires the same source, the same source time at
  the junction and a shared instantaneous rate. It cannot mask a source
  cut. Either side can fix the shared `rate`; unequal explicit rates are
  blocked. Without a fixed rate, a moving-to-moving junction uses a
  bounded preference from its two neighboring secants. A flow to or from
  a hold uses rate zero. Set `rates.minRate:0` to allow a moving ramp to
  meet that hold; a separate abrupt freeze uses `join:"cut"` instead.
- Up to 16 `beats` add exact constraints on the **global** output frame
  grid. A beat pins a source moment inside one declared `segment`. Beat
  constraints do not reorder the source, extend the trim or stretch the
  output segment to fit. Assign compatible marks or extend the intended
  edit window instead. A freeze can carry a beat only for its held frame.

## Read and use the plan

Rates are source seconds per output second, so `1` means normal speed even
when source and destination FPS differ. A moving curve is piecewise cubic;
its first derivative agrees at every pin, and acceleration can step there.
`rates.minRate`, `maxRate`, and `maxAccel` default to .05, 4 and 12; the last
is rate change per output second. The planner checks exact polynomial rate
extrema **inside** each interval and acceleration at both ends, rather than
only the pinned rates or a frame sample. It searches a finite set of
implicit tangents around neighboring secants and the bounds. A blocked
result reports the first unreachable interval or conflicting beat/join,
not proof that no mathematical curve can ever satisfy a different edit.
Allow more frames, relax the requested speed bounds, or supply another
rate at a pin. No implicit reverse playback or duplicate frame hides a
monotonicity failure.

`editTime.sample(p,[...])` maps 1–12 (possibly fractional) **output frame
coordinates** in the half-open edit. `mode:"bracket"` offers two available
source frame indices and a fractional coordinate, **not permission or an
instruction to blend their pixels**. `exact` and `freeze` have one source
index; `prior-only` means only the preceding source index is allowed. The
following index may lie across a declared source cut, outside the selected
trim or beyond the source. A source frame returned with `sourceS` is a
coordinate, not evidence that a capture or decoded frame exists.
An interval whose two tangent rates exactly equal its secant is affine.
Its native sample positions are evaluated directly, including fractional
FPS like 24000/1001. Neighboring genuinely fractional queries are not
rounded onto an integer frame or past an exclusive trim. Receipts from an
older implementation remain evidence of what that revision checked;
re-render and re-open a longer native trim if current source-frame checks
disagree with the original review.
`editTime.find(p,source,sourceFrame)` deliberately returns every appearance
across reused clips. Inverse moving coordinates can lie between output
frames. Preserve the original `p` in the same MCP run; to reuse elsewhere,
save the authored input and replan, not a rounded display or the report.

You can use `sourceS` to evaluate an original offline rig, motion plan or
camera track, then draw that pose at the row's **output** `atS` in
[`playblast.sheet`](proxy-playblast.md). For example, the same modeled
sliding screen pose can land on a slower reveal beat and repeat exactly
through a freeze; the hard insert uses a separate authored source pose.
The real disconnected MCP test exercises this with a screen, sign and
separate insert. Proxy images remain proxy images, not game capture.
`mediaVerdict` is always null and `executed` is always false.

Run `node --test tools/tests/edit-time.test.mjs` for curve, cut, freeze,
invalid input and real disconnected MCP playblast regressions.

To carry source sound through this edit offline, pass the same authored
input to [the stereo audio conformer](conform-edit-audio.md). It writes
a local WAV with varispeed pitch changes and silence on holds. The MCP
planner itself still reads no media.
