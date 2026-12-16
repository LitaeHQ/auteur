# Compose a sign that survives more than one drawn view

A slogan that fills a straight-on board can become a thin strip in the side
camera. `signArt.plan` searches line breaks and integer pixel-font scale for
the supplied board views, then `signArt.render` emits the **actual opaque RGB
texture**. It checks projected ink geometry and authored color contrast, not
reading, focus, lighting or a game material.

In MCP **run**:

```js
const p = signArt.plan({
  text:"NORTH HALL",
  texture:[144,80],
  minStrokePx:2, minCapPx:12,
  views:[
    {id:"front",frame:[320,200],quad:[[68,58],[250,58],[250,138],[68,138]]},
    {id:"side",frame:[320,200],quad:[[110,54],[240,72],[240,140],[110,160]]}
  ]
});
if (p.state !== "laid_out") return p;
return {layout:p,art:signArt.render(p)};
```

This fits **NORTH** above **HALL** with 4 input texture pixels per font
cell. The modeled front stroke floor is 4 pixels; the side floor is about
2.51 pixels. If the side minimum is raised to 3, the tool reports the
unmet geometry instead of changing the text or claiming the sign will
be readable.

## Describe the board and what must remain clear

- `text` uses the shipped 5×7 uppercase display grid: A–Z, 0–9, spaces,
  `- / . : ! ?`. Max 96 characters and 16 words. Whitespace is
  normalized; the authored words and order are retained. The tool does
  not transliterate, abbreviate, translate, split words or substitute an
  installed font.
- `texture:[width,height]` needs 24–480 pixels per side and at most
  76,800 total. `workRect:[left,top,right,bottom]` is the writable
  inset in texture-edge pixels, three pixels inside each edge by
  default. `align` is `center`, `left` or `right`; the block remains
  vertically centered. `maxLines` is 1–4 (default 3).
- Supply 1–5 named views. Each `quad` is the board's four frame-edge
  pixel marks, in texture top-left, top-right, bottom-right, bottom-left
  order. The frame's origin is top left, and the first pixel center
  is `[.5,.5]`. These are **authored plane correspondences**, not a
  detected camera view. Folded, degenerate and near-grazing maps block.
- Each view may supply `safe`, a frame-edge rectangle the ink must stay
  inside, and up to four `avoid` rectangles for things it must not cover.
  Both use `[left,top,right,bottom]`. An ink cell touching a protected
  rectangle counts as an overlap. The **board** may extend outside the
  safe region; the **ink** may not.
- `minStrokePx` defaults to 1.5 and uses the minimum projected
  opposite-vertex clearance from each edge of every ink cell.
  `minCapPx` defaults to 8 and measures the cap-box separation from
  opposite top/bottom edges for letters and digits. Both are conservative
  geometry quantities and can be overridden per view. A passing value is
  not proof that antialiasing, video compression, texture filtering, camera
  blur, clutter, noise or lighting will preserve the marks.
- `foreground` and `background` are authored #RRGGBB colors. Default
  ink is warm cream on deep blue, with `minContrast` set to 3 using
  the ratio of relative linear luminances with an offset of 0.05.
  This is a color-pair metric, not a standards-compliance or reading test.

The planner prefers the largest bounded cell scale (up to 32 input pixels).
At each scale it tries less ragged line breaks first, then fewer lines.
If it hits its projection budget it reports unresolved, not that every
possible cut failed. A blocked report can name the first preferred
layout's unmet view constraint. An infeasible layout isn't permission
to drop that constraint, a word or a view.

## Use the artwork

Render uses the original accepted plan in the **same script**. The opaque
PNG contains the exact font ink on the declared background. The receipt
contains its SHA-256 and dimensions, not a game object or texture ID.
On an offline [Planar Insert](planar-insert.md) render, use the attachment
number as `texture:{image:art.image}`, with independently checked plane
landmarks and the matching texture size. The sign's drawn view
quads and the insertion fit are separate: neither establishes an actual
game surface or foreground mask.

`node --test tools/tests/sign-art.test.mjs` checks line breaks, protected frame
regions, different view floors, real opaque RGB bytes and a disconnected
public MCP render. It doesn't read, capture or display anything in the game.
