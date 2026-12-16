# Follow the cut with source-timed captions

Use `captionMap.plan` when you already know the text and its timing in
one or more **original takes**. It finds where those cues land after
an [authored edit](edit-time.md), even if the same source is used twice
or its screen timing changes within a shot. It does not listen to the
source or identify a speaker.

```js
const edit = {
  fps:24,
  sources:{wide:{fps:24,frames:96}},
  segments:[
    {id:"opening",source:"wide",outputFrames:48,
     pins:[{at:0,frame:0},{at:48,frame:24}]},
    {id:"pause",source:"wide",outputFrames:12,holdFrame:24},
    {id:"replay",source:"wide",outputFrames:48,
     pins:[{at:0,frame:0},{at:48,frame:24}]}
  ]
};
const map = captionMap.plan({
  edit,
  sourceCues:[
    {id:"line",source:"wide",from:6,to:25,text:"Wait for the light."}
  ]
});
const adapted = captionMap.layoutInput(map);
return adapted.inputs;
```

Here the text appears at 0.500–2.000 s, is suppressed on the silent
hold, and reappears at 3.000–4.500 s. The two appearances retain separate
source and segment provenance. The source cue was trimmed by both
moving clips; it was not extended beyond their media.

## Choose where text belongs

- Use `sourceCues:[{id,source,from,to,text,kind?}]` for take-relative
  captions. `from` and `to` are source frame coordinates, including
  fractional frames when useful, with an exclusive end. The tool
  intersects each cue with each used segment, then inverts the
  planned curve within that segment. It neither retimes by average
  speed nor pads captions past a cut to hit a reading target.
- `kind` is `"speech"` by default; `"sound"` follows the same timing
  policy. Both are suppressed on holds to match the silent-hold
  convention. Use `"visual"` for actual authored on-screen text that
  should stay while the picture is held on the cue's source frame.
  This is a declared choice, not a check that a sign is visible.
- Use `editCues:[{id,from,to,text,kind?}]` for text already placed on
  the final **output frame** grid, such as a separate narration
  caption or a production note. It can span cuts by explicit design
  and is not affected by source time. This is separate from captions
  regenerated from a take.
- A continuous source cue can stay together through compatible
  same-source `flow` joins. At a hard cut it is split, even if the
  same words appear on both sides. A clipped cue isn't inherently an
  editing mistake; inspect its segment and source ranges.

## Pass the result to layout

```js
if (adapted.state !== "ready") return adapted;
const styled = subtitleLayout.plan({
  ...adapted.inputs,
  frame:[1920,1080],
  style:{maxGlyphPx:24,linePx:46},
  slots:[{id:"bottom",center:.5,top:.84,width:.84}],
});
return styled.state === "planned" ? subtitleLayout.vtt(styled).text : styled;
```

If the [subtitle layout tool](subtitle-layout.md) is not in your
checkout, `adapted.inputs` still gives ordered, non-overlapping
cue ranges and cut markers for styling elsewhere. Layout handles reading
and screen placement; this tool does neither.

For longer tracks, `layoutInput(map,{fromFrame,toFrame})` selects
an excerpt of at most 24 resulting cues. The timestamps remain **absolute
edit milliseconds** so pages can share a clock. A cue cut by an
excerpt is clipped, not rebased. Cue IDs in `inputs` are local to the
excerpt; use `provenance` for the supplied cue and segment IDs.
Whole-millisecond rounding can move a boundary by at most half a
millisecond. A cue that collapses entirely is reported, not dropped.

Overlapping text blocks by default. Use `overlap:"join"` only when
you want simultaneous cues joined with a literal ` / ` and disclosed
as such in `provenance`. An excerpt that cannot fit the layout-input
bounds returns a reason. No partial track is presented as ready.

Run `node --test tools/tests/caption-map.test.mjs` to check inversion,
repeat/trim/hold behavior, overlap refusals, and the actual disconnected
MCP. With the optional layout module, the same test also checks the
public path from authored source cue through generated WebVTT timings.
Neither path tests heard words, rendered captions or synchronization in
the game.
