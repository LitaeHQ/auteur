# Hide a cut behind a foreground wipe

You can let a near wall, column or display panel cover the lens at the end
of one authored take, cut to a different stage, then continue the same
screen movement out of the way. `wipeCut.plan` looks for two source-frame
windows with opaque cover and a plausible incoming/outgoing sweep. It
returns a checked normal-speed [`editTime`](edit-time.md) draft. It does not
move props, edit footage, blend pictures, or decide that a real cut is
invisible.

This draft is two invented sets using different world positions and source
frame offsets. The panel sweeps left to right on both sets. Time outside
these supplied rows is not observed.

```js
const take = (id, offset, worldX) => ({
  id, frames:25+offset, trim:[offset,25+offset],
  view:{pos:[worldX,0,1.4],target:[worldX,8,1.4],fov:48},
  box:{min:[-2.5,-.05,-1.5],max:[2.5,.05,1.5]},
  opacity:"opaque", backgroundDepthM:8,
  rows:Array.from({length:25}, (_,i) => ({
    frame:i+offset, pos:[worldX+(i-12)*.38,2,1.4],
  })),
});
const w = wipeCut.plan({fps:24,direction:"right",
  outgoing:take("market",0,0),incoming:take("gallery",13,22)});
if (w.state !== "planned") return {reason:w.reason, diagnostics:w.diagnostics};
const edit = editTime.plan(w.edit);
return {cut:w.selected.cutFrame, guards:w.selected,
  sources:editTime.sample(edit,[w.selected.cutFrame-1,w.selected.cutFrame]).rows};
```

This keeps outgoing source frame 12 and first uses incoming source frame 25
at **output** frame 13. The two guard pairs are `[11,12]` and `[25,26]` in
separate source clocks. The source cut is not moved to an approximate video
time or rounded to a preview frame. Never splice observations from different
actual sessions together as if they were one continuous take.

## Supply editable source slates

- Give two different source `id` labels, each with a total `frames` count
  and a half-open `trim:[first,end)` in **that source's** frame indices.
  The outgoing trim starts at `first`; the incoming trim runs through its
  last frame before `end`. Optional `window:[first,last]` searches inclusive
  candidate frames *within* the trim. Optional `cuts` are known original
  edit boundaries, each the first frame of a new source shot. A resulting
  source segment cannot span an original cut. This tool assumes both
  slates and output have the supplied constant `fps`; each visible output
  frame maps to one source frame at 1×. It does not infer a clip's rate.
- `box` is the proposed foreground prop's local min/max around its pivot
  (at the intended scale). Give 3–64 ordered `rows` with integer `frame`,
  world `pos` and optional order-2 `rotDeg`. A default camera `view` uses
  `{pos,target,fov}` with vertical FOV and no roll. A row can instead supply
  its own such `view`. Shared `aspect` defaults to 16/9. A changing camera
  is allowed only with its supplied poses; missing source indices are not
  interpolated. The model's appearance is a declaration: `opacity` is
  `"opaque"`, `"unknown"` or `"translucent"`. Only an explicitly opaque,
  wholly forward proxy can satisfy a covered guard.
- `backgroundDepthM` is the nearest authored depth of the competing
  background when measuring from the camera **along its optical axis**,
  not Euclidean distance. A row can override it for a different authored
  camera or background. `depthGapM` defaults to .10 m. The whole proxy box
  must be in front of this declared background and forward of the 5 cm
  near plane, or that row is unusable. This does not resolve actual nearer
  obstructions, mesh holes or material sidedness.
- `region:[left,top,right,bottom]` is normalized and defaults to the whole
  canvas. The geometry is the convex projected box polygon, not its screen
  bounding rectangle. `minCovered:1` (default) requires full geometric
  cover within numerical tolerance on every guard frame. A selected crop
  or lower coverage threshold is **partial by design**. Check `scope` and
  `fullCanvasThreshold` before calling the proposal a full-frame wipe.

## Check the edit and the movement

`guardFrames` (default 2) includes the last outgoing/first incoming source
frame respectively. All guard frames must be present on their respective
sides. `lookFrames` (default 14) searches outward **beyond** each guard for a
frame with `maxOpenCovered` or less (default .25). Those open observations
make sure an always-covered plate isn't mistaken for a useful transition.
The planner needs every authored frame between the open witness and the
nearest cut frame. It never bridges an unobserved gap to find a better row.

Movement is measured from the centre of the **unclipped projected box
rectangle** so a completely filled viewport does not freeze its tracked
centre. `direction` can be `auto`, `left`, `right`, `up` or `down`. Each
side needs enough travel (`minTravelUV`, default .25), bounded orthogonal
drift (`maxCrossDriftUV`, .25), and no step backwards larger than
`maxBackstepUV` (.025). Joining compatible sides also requires small seam
centre jump (`maxJumpUV`, .22), no excessive reset, and roughly comparable
witness-to-seam rates (`maxSpeedRatio`, 1.8). Those screening thresholds
say nothing about individual actual frame motion, ease or shutter blur.
The planner ranks strongest complete guards, then smallest modeled seam
jump and most comparable sweep rate. `alternatives` lists up to three
other modeled candidates; only the selected candidate has an exported edit.

A geometric draft can be watched in [`animatic.render`](animatic.md) using
two independent authored sources. For linear foreground motion, build one
[`motionScore`](motion-score.md) placement per source and account for its
first source frame offset; then feed both with the corresponding camera and
independent background proxy. This previews the planned timing without
reading or substituting media. Actual curtains, columns and panels may
have glass, highlights, logos or motion blur that reveal the cut. Edit and
check fresh original pictures and sound separately. `visualVerdict` stays
`null` and `executed` stays false.

`node --test tools/tests/wipe-cut.test.mjs` verifies separate clock mapping,
missing guards, opposite sweep, a diagonal mask that cannot cover its
bounding rectangle, and one real disconnected MCP proxy animatic that
keeps the incoming cut exactly on its off-grid preview boundary.
