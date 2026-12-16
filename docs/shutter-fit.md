# Choose a virtual shutter for a pulsing practical

An authored practical may band across a rolling frame even though its
brightness repeats frame to frame. Or there may be no row bands while
the whole picture flickers between frames. `shutterFit.plan` treats
those as different constraints. It lets you compare shutter angles,
linear gain, and motion smear **before** trying playback. It is not
a physical light-meter reading or a recommendation about an actual
game's HDR, brightness, display or capture settings.

## Keep a modeled sign bright without long motion smear

This invented sign has a known 120 Hz sinusoidal component but an
unknown phase. The three candidates have equal baseline exposure gain.
Only the middle candidate satisfies the lighting and smear bounds.

```js
const p=shutterFit.plan({
  fps:30,frames:8,readoutS:.007,
  reference:{shutterS:1/60,fNumber:4,iso:200},
  ambient:{sign:[.1,.1,.1]},
  pulses:{lamp:{hz:120,depth:.8,mean:{sign:[.5,.4,.3]}}},
  settings:[
    {id:"sharp",angle:45,fNumber:4,iso:800},
    {id:"steady",angle:90,fNumber:4,iso:400},
    {id:"long",angle:180,fNumber:4,iso:200}
  ],
  targets:{sign:{min:[.58,.48,.38],max:[.62,.52,.42],maxBand:.02,maxStep:.02}},
  motion:{sign:{speedPxS:120,maxSmearPx:1.2,maxSkewPx:1.0}}
});
return p.state==="planned"?{p,row:shutterFit.row(p,p.choice.id,3,.75)}:p;
```

The 45° exposure is too short to average the modeled pulse. The 180°
option averages two whole cycles but smears two pixels at the supplied
rate. The 90° option averages one full cycle at approximately
8333 µs, with one modeled pixel of exposure smear and 0.84 px of
readout skew. These are synthetic inputs, not default shutter advice.

## Supply a synthetic timing and exposure model

- `fps` is 1–240, `frames` is 1–120 starting at frame 0, and
  `readoutS` is seconds from the first to last image row (0 default,
  global timing). `direction:"up"` starts at the bottom instead of
  the default top. The shutter is a uniform exposure window beginning
  at the frame's trigger plus the row's scan offset.
- `ambient` maps 1–6 patch names to steady linear RGB in your explicit
  `reference:{shutterS,fNumber,iso}` units. Pulse `mean` maps name
  contributions at that **same** reference; a missing patch contribution
  is zero. A pulse adds `mean × (1+depth×sin(2π×hz×time+phase))` with
  `depth` 0–1. `phaseDeg` is relative to frame zero's trigger, and
  omitting it means unknown but stationary phase. A positive hertz
  value is supplied by the caller, not discovered.
- Supply 1–24 ordered settings `{id,angle,fNumber,iso,ndStops?}`.
  Seconds open = angle / 360 / fps. Linear output gain is the shutter
  ratio × ISO ratio × inverse-square aperture ratio × 2^-ND. This
  simply scales the supplied linear signal; there is no sensor
  noise, tone curve, clipping or highlight recovery in the tool.
  `shutterUs` and row `openUs`/`closeUs` give integer microseconds for
  chat serialization without collapsing nearby timings.
- `targets` maps patches to linear RGB `min/max` bands and optional
  scalar `maxBand` (worst row-to-row difference in any one frame,
  per channel) and `maxStep` (worst change at the **same** row in
  adjacent frames, per channel). One frame cannot establish a frame
  step. A blocked candidate lists its first two failing limits and
  a total count. First accepted candidate wins; it doesn't infer
  which compromises you prefer.
- Optional `motion` maps named roles to `{speedPxS,maxSmearPx,maxSkewPx?}`.
  Supply a projected pixel-speed bound; the model multiplies it by
  shutter duration or readout duration respectively. It does not derive
  motion from a real camera, actual rendered frames, or the actor path.
- `shutterFit.row(p,id,frame,row01)` inspects any of the original
  settings, even one that failed. It returns a range if phases are
  unknown or a point interval if everything contributing is known or
  canceled by shutter averaging. It does not read an image.

## How strong is the result?

Uniform shutter integration attenuates a sine by
`sin(π × hz × shutterS) / (π × hz × shutterS)`. Equal-frequency
known phases combine coherently; unknown phases do not get assumed
cancellation. At each frame the model bounds each waveform over
continuous row intervals (not only a few fixed rows), then combines
independent bounds conservatively. Different frequencies may never
reach their modeled extremes simultaneously. Phase-stable row patterns
can have near-zero adjacent-frame step without being band-free.
A variable waveform, PWM, changing phase or rolling gain is outside
this contract. `visualConfirmed` and `runtimeCamera` stay null.

`node --test tools/tests/{shutter-fit,light-cue-score}.test.mjs` includes
a dense independent integration oracle and disconnected MCP rehearsal
of a modeled practical. No launcher, actual optics or game is used.
