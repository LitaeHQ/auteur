# Lay out captions without covering the action

Use `subtitleLayout.plan` when you have captions, timed screen rectangles
to keep clear, and a few allowed positions for the text. It can start the
captions in the upper slot **before** the lower slot becomes unavailable,
rather than moving the text halfway through an exchange. This is a draft
on supplied data, not a way to find the speakers, subtitle audio, look at
the game, render a title, or verify readability.

In MCP **run**:

```js
const spec = {
  frame:[1920,1080],
  style:{maxGlyphPx:24,linePx:46},
  slots:[
    {id:"bottom",center:.5,top:.84,width:.84},
    {id:"top",center:.5,top:.09,width:.84,penalty:.3}
  ],
  cues:[
    {id:"opening",fromMs:200,toMs:1800,text:"Wait for the lights."},
    {id:"reply",fromMs:1900,toMs:3400,text:"Now look at the floor."}
  ],
  protect:[{id:"hands",boxes:[
    {atMs:1900,rect:[.35,.72,.55,.95]},
    {atMs:3400,rect:[.45,.72,.65,.95]}
  ]}]
};
const p = subtitleLayout.plan(spec);
if (p.state !== "planned") return p.blocked;
return {slots:p.cues.map(c => c.slot),vtt:subtitleLayout.vtt(p).text};
```

The example keeps both cues up top. Adding `cuts:[1850]` lets the opening
use the preferred lower slot and the reply use the upper slot with no
visible-between-cues movement penalty. The cut doesn't permit a caption to
move *within* its authored window.

## Decide what the model should protect

- `frame:[width,height]` is the intended output raster. All rectangle
  coordinates are normalized, with the origin **top left**. `safe`
  is `[left,top,right,bottom]`, default `[.05,.05,.95,.95]`.
- Each of 1–8 slots has an ID, horizontal `center`, vertical `top` and
  fractional `width`. Reserve the whole slot width and the actual number
  of modeled lines, including vertical `padPx`. `penalty` (0–10, default
  0) lets you discourage a slot while preserving it as an alternative.
- Cue times are integer milliseconds on one **authored output clock**,
  ordered and nonoverlapping. Supply 1–24 plain, single-line texts of up to
  240 characters. If two people speak together, author a readable cue for
  both or handle the overlapping tracks outside this tool. `slot` locks
  a cue to one slot; `prefer` adds a cost to each other slot.
- Up to eight `protect` tracks describe rectangles from a separate model,
  reference frame or authored shape. Centers or edges may move: the tool
  interpolates the **four edges** between keys, not just at keyframes. A
  conflict requires horizontal and vertical overlap at the **same time**.
  Each track applies from its first key up to, but not including, its last.
  Split absent intervals into distinct tracks; include enough keys for the
  actual change, especially at a cut. An absent guard, a path between
  sparsely supplied keys or a linear bound is not rendered evidence.
  `gapPx` (default 8) adds clearance around guards in both axes.
- The planner chooses positions collectively. A short gap below
  `quietGapMs` (default 1,200 ms) with no cut costs `jumpPenalty`
  (default 4) for a slot change; long gaps and cuts don't incur that cost.
  Check `score.visibleMoves` and `score.moves` separately. A short-gap
  move is not a transition animation or automatically a viewer problem.

## Check the text limits

`maxGlyphPx` is a supplied maximum advance for a code point without an
override; `glyphPx` gives optional per-code-point advances and `spacePx`
defaults to `maxGlyphPx`. `linePx` is the **full line height**, not the
font size. The tool chooses the fewest intact lines that fit, then balances
their estimated widths. It makes no font measurements. If a viewer uses
shaping, wide emoji, complex-script joining, a different font, outlines,
enhanced display settings or a different raster, choose conservative metrics
and inspect actual output independently.

The reading screen counts the normalized cue's code points including spaces.
`maxCps` defaults to 18, `minReadMs` to 650, `maxLines` to 2, and
`padPx` to 12. These are authoring limits, not accessibility compliance.
A blocked report returns a minimum duration, an unwrappable cue, a safe-zone
failure or the earliest modeled time a guard conflicts for that slot.
There is no partial export; address the named constraints and plan again.
Use short, specific IDs and select useful fields before returning large
reports through MCP.

## Export and preview

`subtitleLayout.vtt` needs the original successful receipt in the same
script. It emits plain escaped text and center-aligned horizontal cues
using [WebVTT line, position and size settings](https://www.w3.org/TR/webvtt/).
The model does not set the viewer's font or CSS. Validate line breaks,
positions, reading time, visual obstruction and any viewer overrides in
the actual distribution player before calling the captions done.

For a longer file, use `from` and follow each non-null `next`, checking that
all pages have one `key`. Default text budget is 5,000 characters, with
complete cues only. Page zero includes the header; append subsequent page
text without adding one. To reproduce a page in another script, rerun the
same authored inputs and confirm the same key. No files are written.

`node --test tools/tests/subtitle-layout.test.mjs` covers the model,
continuity decisions, between-key conflicts and the disconnected public MCP
entry point. A VTT parser reading timings doesn't prove the captions look
right in a player.
