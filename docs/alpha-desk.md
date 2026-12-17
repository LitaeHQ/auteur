# Check and normalize supplied premultiplied layers

A rendered PNG halo can come from interpreting multiplied RGB as straight
alpha, or from the original render itself. Alpha Desk verifies that
distinction **only** when you can supply original RGBA bytes and actual,
matching opaque reference composites on sufficiently different backdrops.
It does not generate an alpha channel or inspect an editor project.

Ask MCP help for “check whether these supplied RGBA PNGs are straight or
premultiplied, with actual composites on separate backdrops”. Start with
`alphaDesk.schema()` and keep the original exports alongside the handoff.

## Freeze the interpretation before withheld review

Offer two or three hypotheses. For supplied stored RGB8 and alpha8 code
`A`, use one consistent convention across the family:

- `straight-srgb`: RGB8 already represents unassociated sRGB color.
- `linear-associated-srgb`: the exporter multiplied the **linear** sRGB
  color by coverage `A/255` and then encoded sRGB RGB8.
- `code-associated-srgb`: the exporter multiplied the **encoded RGB8**
  code by coverage `A/255`, then rounded it to an RGB8 code. This is
  included as a known interchange mismatch, not recommended for new art.

A PNG stores independent color and alpha samples; a file with associated
RGB bytes may come from an exporter or a wrongly labeled intermediate.
Do not infer its interpretation from a file name or from dark-looking
zero-alpha pixels.

1. Supply 1–3 fitting layers and one or more **different** withheld RGBA
   sources at the same native size. Each fitting layer needs at least two
   allowed opaque pairs. A pair is the exact background by itself and a
   separately supplied actual opaque composite with that same layer over
   it, aligned, no grade change, and blended in linear light. Don't
   calculate the observed reference from a hypothesis you are trying to
   prove. Use at least two withheld pairs; one or more must witness each
   separately supplied withheld source.
2. Keep a small textured control patch in the same position in every
   picture, with zero alpha from every supplied layer. Similar backgrounds
   do not establish an independent check: each withheld reference needs
   enough actual color changes **under the fractional alpha** against every
   fitting backdrop. Code-perfect texture in the control is evidence
   limited to the patch, not automatic image registration.
3. Frame/view position, exposure, transfer, editorial processing, content
   and original capture are your declarations. Supply exact original PNG
   SHA-256 values; duplicates by decoded pixels are blocked. No profiled,
   HDR, animated, resized, URI or external path inputs are accepted.

```js
const a = alphaDesk.plan({
  format:'auteur.alpha-interchange/1', transfer:'srgb',
  title:'Cyan glass lettering', viewport:[320,180],
  hypotheses:['straight-srgb','linear-associated-srgb','code-associated-srgb'],
  // 2–5 actual {id,role:'fit'|'withheld',image:{sha256,png OR image}}.
  layers:originalRgbaPlates,
  // 4–10 actual {id,role:'fit'|'withheld',layer,background:{sha256,png OR image},
  // observed:{sha256,png OR image}}. These opaque inputs are independent.
  pairs:originalBackgroundAndReferencePairs,
  controls:[[13,13,39,37]],
});
if (a.state !== 'straight_rgba_proof_ready') {
  const failed=a.reasons.find(r=>r.pair);
  return {a,first:failed?alphaDesk.inspect(a,failed.pair):null};
}
return {a,straight:alphaDesk.render(a,{kind:'layer',id:'outputGlass'}),
  preview:alphaDesk.render(a,{kind:'preview',id:'nearBlueWitness'})};
```

The fit is withheld-blind: a candidate must produce in-range storage
values and match the actual **rounded straight export** on all fitting
pictures, and each losing admissible candidate must be distinguished by
enough measured fractional-alpha pixels. If more than one candidate
qualifies or only a handful of pixels distinguish them, there is no
lock. After a lock, reference comparisons use the same normalized RGB8
export in linear light over each original opaque background. A single
out-of-tolerance checked pixel, noisy control, reused or underpowered
backdrop, or mixed convention on a held-out layer blocks the entire
interchange family. Fitting is not repeated on the withheld plates.

`inspect(a,pair)` records independent reference identities, texture and
background novelty, exact first failed pixel, error by alpha class, and
whether storage values were impossible before export. `render(a,...)`
emits actual PNGs only if everything qualifies. Exported alpha codes
are **byte-exact** copies of input alpha, with original RGB unchanged
at full opacity. Hidden RGB at alpha zero is intentionally set to black
and counted; no one can recover original hidden color from a composited
zero-alpha pixel. Near-zero premultiplied RGB can also have unrecoverable
precision loss. The proof covers resulting composites only under the
supplied thresholds; it does not pretend to reconstruct original colors.

`handoff(a)` records actual source and export byte hashes and checked
reference pairs. `wirePage(a,{offset,length})` transfers lossless proof
JSON; `check(original,artifact)` replays from exact original input
bytes, not recollected numbers or a modified headline. It does not import
into your editor, test arbitrary effects, recover a physical matte or
claim that a game/editor approved this asset. To recover an unknown
alpha channel from controlled paired images, use [Dual Matte](dual-matte.md)
instead; that is a different question.
