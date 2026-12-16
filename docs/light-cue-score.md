# Design a lighting change without touching the scene

A nice opening look can be impossible to fade into the next cue in time.
Use `lightCue.plan` to choose the fixture levels for the whole scene,
including the return to its original look. Give it your own linear RGB
response model for the light falling on separate points or matte patches.
It does not drive the game's lights or predict what the game will render.

```js
const p = lightCue.plan({
  durationS:6,
  base:{actor:[.16,.16,.16],wall:[.08,.08,.08]},
  fixtures:{
    pink:{levels:[0,.5,1],draw:.8,full:{actor:[.4,.09,.2],wall:[.01,.01,.01]}},
    cool:{levels:[0,.5,1],draw:.7,full:{actor:[.06,.14,.4],wall:[.02,.02,.02]}},
  },
  protect:{wall:{min:[.07,.07,.07],max:[.095,.095,.095]}},
  maxDraw:.8,
  beats:[
    {id:"pink_reveal",fromS:1,toS:2.5,
     patches:{actor:{min:[.35,.2,.24],max:[.4,.24,.3]}}},
    {id:"cool_reply",fromS:3.5,toS:5,
     patches:{actor:{min:[.18,.22,.35],max:[.21,.26,.4]}}},
  ],
});
if (p.state !== "planned") return p.failing;
return {score:p.keys, midway:lightCue.frame(p,3)};
```

The example fades between two authored tints while keeping the wall inside
its own light band. It chooses levels of 0.5 for the two holds. The
transition takes the supplied time between the end of one hold and the
start of the next. The wall is not assumed to be absolutely unchanged:
it is checked against the tighter interval you gave it.

## Supply a small lighting response model

- Give 1–6 named `base` patches: linear RGB with all fixtures zero,
  including whatever ambient response you want in this model. Give 1–5
  named fixtures with explicit `full` linear RGB **increments** for each
  patch at level 1, including zeros. Inputs are normalized model units
  (0–2 per channel for each base or increment), not nits, dimmer steps,
  sRGB screenshot values, or actual game-mixer settings.
- List 1–8 allowed `levels` per fixture (0–1) in order, at most
  1,024 total combinations. These are allowed **hold** settings; ramps
  pass between them continuously. The `draw` at full level defaults to
  one modeled unit. `maxDraw` limits the sum at each moment. `upPerS`
  and `downPerS` cap how fast each dimmer can move full-scale units per
  second; up defaults to 1, down defaults to up.
- Choose 1–8 holds with `fromS` / `toS` inside the 0.1–120 s score.
  Give each an allowed per-patch `{min,max}` RGB band and optionally a
  `prefer` value inside it and a scoring `weight`. Use a relation
  `{patches:["actor","wall"],minDeltaY:0.15}` for minimum linear Rec.709
  luma difference, or add `maxDeltaY` for exactly the contrast band you
  want. Relations and per-beat goals are hold constraints, not promises
  about the colors between them.
- Use `protect` for patch bands that must hold throughout the score,
  including baseline and ramps. Fixture levels and patch response are
  modeled linearly, so these bands and the combined draw are satisfied
  between qualifying endpoints in this model. `baseline` is a complete
  map of the initial fixture levels (defaults to all zero). Its exact
  vector must be reachable again by `durationS`. Two adjacent holds
  with no transition time cannot change any fixture level.

## Read the score, not a game verdict

The planner searches the whole bounded score. It minimizes weighted
squared difference from specified preferred RGB, then total dimmer
movement, then draw during holds. It does not choose each look greedily.
`scenes` counts locally eligible states and states reachable up to that
hold. If a cue is blocked, inspect `failing`: an invalid baseline,
unavailable look, too-short fade, and an impossible baseline return are
different problems. A look rejection is one example, not a diagnosis of
all options.

`lightCue.frame` uses the original successful result in the same script.
It shows the exact planned dimmer blend and linear model values at a time.
The small hex swatches are sRGB-encoded **approximations** of values
clipped to 0–1, with clipping flagged. They're not a rendering or tone
mapping of the supplied exposure.

Nothing is armed, dispatched, captured or restored. Real lamps may have
nonlinear response, dynamic exposure, color spill, occlusion and changing
geometry. Establish an independent calibration and separate live footage
before drawing conclusions about the actual look. If a real test is
subsequently authorized, confirm the baseline and its restoration through
a separate owned operation.

Run `node --test tools/tests/light-cue-score.test.mjs` to try the
multi-beat result, untouched control, transition and baseline counterexamples,
and a genuine disconnected MCP run with no game requests.
