# Match a supplied review picture back to a native source

Use Picture Matchback when you have an actual review/proxy picture and
a short list of original sources, plausible native offsets and known
proxy reframes. It verifies source addresses rather than choosing a
source by name, image summary or apparent camera angle. It does not
search your computer, open a movie, relink an editor or replay gameplay.

Ask MCP help for “find which supplied original source matches these
actual proxy pictures and return witnessed native frame addresses.”
Read `pictureMatchback.schema()`.

## Supply real comparison inputs

1. Preserve exact original native PNG bytes, true source frame numbers
   and the shared reduced constant frame rate. Verify original movie
   PTS separately; baking new numbers, resampling, automatic grading,
   burn-ins, letterboxing, rotation, variable frame rates and unsupported
   scaling can make real shots incomparable. Source ids are supplied
   labels, not authenticated editing history.
2. Nominate finite supported candidate alternatives:
   `{id,source,offset,crop:[left,top,right,bottom],mirrorX?}`.
   Native address is always `proxy frame + offset`. A fixed source crop
   maps to the proxy by an exact uniform **integer** reduction of 1–8.
   The box filter averages in linear light and quantizes once; optional
   horizontal mirror is applied only where explicitly offered. No
   guessed camera registration, local mask fitting or timing search.
3. Give separate fit and held-out review images with distinct actual
   decoded pixels (at least two each), plus original color witnesses.
   Include distinct textured regions: one useful **signature** and a
   separate stable **control**. Exact same-person/content identity is
   not inferred from colors; the extra separate evidence is to avoid
   absorbing a changed image into a superficially similar average.
   Independent witness values must agree with the actual review PNG
   and the original's predicted proxy. Don't read back candidate output
   and reuse it as your witness.
4. Retain the original frames for **every** offered hypothesis at the
   fitting times. If candidates are ambiguous, if another original is
   missing, or if a competing offer differs only weakly/once, the tool
   refuses to choose. The unique qualified source must be distinguishable
   on signature pixels in at least two separate fit frames from every
   other candidate. Any separately withheld disagreement keeps that
   choice frozen and blocks the complete handoff.

```js
const m = pictureMatchback.plan({
  format:'auteur.picture-matchback/1', transfer:'srgb', title:'Arrival board review',
  clock:{num:24000,den:1001},
  // Actual {id,size:[w,h],frames:[{frame,use:"fit"|"withheld",
  // image:{sha256,png OR image},marks:[{id,at:[x,y],expected:[R,G,B]}]}]}.
  review:actualProxy,
  // Actual {id,size:[w,h],frames:[{frame,image:{sha256,png OR image}}]}.
  sources:allOfferedOriginalPictures,
  offers:[
    {id:'alternate',source:'takeB',offset:80,crop:[20,18,340,198]},
    {id:'reviewReframe',source:'takeA',offset:200,crop:[24,18,344,198],mirrorX:true},
  ],
  regions:[
    {id:'slateMark',kind:'signature',rect:[12,10,50,40]},
    {id:'fixedFrame',kind:'control',rect:[100,18,140,45]},
  ],
});
return {m,detail:pictureMatchback.inspect(m,314),
  native:pictureMatchback.resolve(m,314)};
```

## Handoff stays sparse

- The whole-raster check, each region and every authored point must
  agree under the frozen criteria. Color and texture-band tolerances
  are encoded sRGB8 comparisons, not embedding similarity or
  permission to change source values.
- `render(m,{frame,kind:"strip"})` attaches a true static proxy versus
  predicted-source comparison. `kind:"difference"` is raw untinted
  grayscale8 maximum RGB code delta, not multiplied for display.
  Failed native review may produce diagnostic PNGs only. An unresolved
  fitting choice cannot publish a preferred candidate's raster.
- `resolve(m,proxyFrame)` returns one exact native source id and
  address only if the entire independent proof holds and that proxy
  frame actually appeared in the brief. If you provided frames 314
  and 321, 315 remains unknown. Do not extrapolate into a continuous
  edit or infer timing between witnessed observations.
- `handoff` binds source/proxy digests, exact native frame rows and
  static diagnostic artifacts. `wirePage` transfers lossless proof
  JSON, and `check(original,artifact)` replays from exact original
  images rather than trusting a screenshot label. No source, material,
  capture, editor state, or game is modified.
