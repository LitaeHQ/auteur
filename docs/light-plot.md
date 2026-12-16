# Choose a virtual fixture mark, then draft its cue

Use `lightPlot.plan` when you have approximate stage geometry but not
yet a fixture position or dimmer setting. It models direct diffuse
transfer from authored rectangular emitters to named matte points,
taking declared boxes into account. It can rank a placement that
lights one patch without washing out another. It can then give
[lightCue](light-cue-score.md) the response coefficients for an
offline cue. No settings are sent to a game, light or display.

## Keep a background neutral while lighting the face

This invented stage and its units are purely illustrative. Each
fixture has different permitted physical placements and levels.

```js
const p=lightPlot.plan({
  patches:{
    face:{pos:[0,0,1.3],normal:[0,-1,0],albedo:[.8,.7,.6],ambient:[.03,.03,.03]},
    wall:{pos:[2,0,1.3],normal:[0,-1,0],albedo:[.7,.7,.7],ambient:[.03,.03,.03]}
  },
  fixtures:{key:{draw:1,levels:[0,.5,1],options:{
    frontal:{center:[0,-2,1.3],normal:[0,1,0],right:[1,0,0],
      sizeM:[1,1],rgb:[1,.9,.75]},
    high:{center:[-.5,-2,3],normal:[0,1,0],right:[1,0,0],
      sizeM:[1,1],rgb:[1,.9,.75]}
  }}},
  targets:{face:{min:[.12,.10,.08],max:[.24,.22,.20]},
    wall:{min:[0,0,0],max:[.09,.09,.09]}},
  contrast:[{bright:"face",dark:"wall",ratio:[1.6,4.0]}],
});
if (p.state!=="planned") return p;
const clip=lightCue.plan({...p.cueModel,durationS:4,maxDraw:p.maxDraw,
  protect:{wall:{min:[0,0,0],max:[.09,.09,.09]}},
  beats:[{id:"reveal",fromS:1.5,toS:2.5,
    patches:{face:{min:[.12,.10,.08],max:[.24,.22,.20]}}}]});
return {choice:p.choice,patches:p.patches,
  cue:clip.state==="planned"?lightCue.frame(clip,2):clip};
```

This chooses the frontal fixture at halfway and compares the projected
linear RGB range of the face and wall. A new stage could use a baffle:
supply it under `blockers` with its exact authored oriented bounds.
`lightPlot.response(p,"key","frontal","face")` can explain why a proposed
fixture was rejected, including counts for clear, shadowed and
backfacing grid samples. You can inspect responses even after a blocked
plan.

## Shape the draft

- Supply 1–6 `patches` with world XYZ `pos`, the facing `normal`,
  per-channel matte `albedo` in 0–1, and optional constant linear
  `ambient` in 0–2 (default zero). These are **points with normals**, not
  whole faces or averaged silhouettes. Mark other points if a highlight
  stripe or a protected edge matters.
- Use 1–5 named `fixtures`. Each has a relative `draw` at full power,
  1–5 increasing `levels` starting at zero, and 1–4 named `options`.
  Each option is one rectangular emitter with `center,normal,right,
  sizeM:[width,height],rgb`. XYZ and size are metres. The normal points
  **away from the emitting face into the intended scene**; `right`
  is perpendicular, and up is right × normal. RGB is a relative
  radiance scale per unit area, not lux, watts, nits or a normalized
  colour swatch. Larger area increases output at the same scale.
- `blockers` (0–12) are opaque authored `{min,max,frame:{pos,rot}}`
  boxes, like [setLayout](set-layout.md) returns. They have local metre
  bounds and a ZXY world pose. A patch inside a blocker is invalid;
  one on the surface is allowed. A fixture within .05 m of a receiving
  point is outside the model.
- `targets` gives linear RGB bands `{min,max}` by patch. Optional
  `contrast:[{bright,dark,ratio:[min,max]},...]` constrains the ratio
  of linear Rec.709-weighted luma on two different patches. An effectively
  black modeled denominator doesn't earn a ratio. Give at least one
  band or ratio. A shared `maxDraw` can cap combined dimmer draw.
- The model tests two deterministic grids over every candidate emitter,
  `samples` points per side (2–7, default 3) and `2*samples+1` per side.
  It checks both emitter and receiver cosine terms, distance-squared
  falloff, and whether an opaque box intervenes. It uses the spread
  of those two estimates per channel. A narrow band that passes only
  the coarse estimate cannot win. **Two grids are not certified
  integral bounds**: a thin obstruction can escape both grids.
- The lowest draw wins among accepted declared options, with worst
  threshold margin then sorted fixture/option names and ascending levels breaking ties.
  Blocked reports identify the dominant failed condition of the
  nearest evaluated try. Draw rejections count pruned prefixes, not
  all complete arrangements they would have generated. Exclusions
  identify geometry or coefficient ranges that cannot go into a cue.
  The exported `cueModel` uses the finer estimate, and a later
  `lightCue` is a separate cue design, not proof it remains
  within the original two-grid goals at all times.

There are no textures, indirect bounces, exposure settings, specular
responses, emissive game objects or physically measured light levels
in this tool. `visualConfirmed` and `runtimeLights` stay null.

`node --test tools/tests/{light-plot,light-cue-score,shadow-plan}.test.mjs`
covers an analytical small-emitter check, a baffle, a coarse/fine
disagreement, and a real disconnected MCP handoff to a protected cue.
