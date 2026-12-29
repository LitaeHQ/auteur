# Read a modeled set as a vector blueprint

`stagePrint` draws a supplied [setLayout](set-layout.md) as an orthographic
sheet. Use it when vague positions in a scene brief make it hard to see
which prop is forward, which part is hidden, or whether the corridor you
modeled is actually clear in the drawing. It never requests game state,
capture, or image analysis. It is not a game screenshot.

```js
const set = {
  anchors:{deck:{pos:[10,20,3],yawDeg:30}},
  assets:{rack:{model:"rack",source:"model",box:{min:[-1,-.2,0],max:[1,.2,1.8]}}},
  props:{
    foreground:{asset:"rack",anchor:"deck",offset:[0,-1,0],yawDeg:25},
    background:{asset:"rack",anchor:"deck",offset:[.7,1,0],yawDeg:-25}
  }
};
const options = {anchor:"deck",view:"front",hidden:true};
const sheet = stagePrint.render(set,options);
const probe = stagePrint.at(set,options,[0,1]);
return {sheet:sheet.svg,area:sheet.surfaces,front:probe.front,layers:probe.layers};
```

At the marked sheet coordinate, the foreground rack covers the background
rack; farther right, part of the background rack can still be seen.
The result explicitly lists each modeled projected area. If the set itself
has spatial conflicts, its blocked layout state stays in the report: the
blueprint is still useful for diagnosing overlapping supplied geometry.

## Choose a view

| View | Sheet u | Sheet v | Looking from |
|---|---|---|---|
| `plan` | Anchor right (+X) | Anchor forward (+Y) | Above |
| `front` | Anchor right (+X) | Anchor up (+Z) | Anchor front face (−Y) |
| `right` | Anchor forward (+Y) | Anchor up (+Z) | Anchor right (+X) |

Coordinates in `stagePrint.at` are these sheet coordinates in metres, not
SVG pixels or a camera angle. A greater camera-depth value is farther away.
For a plan, `cutM` makes a horizontal section at an anchor-relative height:
it shows only boxes whose modeled bottom-to-top range includes that plane.
Intersecting boxes in that plane are marked equal-depth; no occupant is
invented for a tie.

Each upright box projects with its actual local bounds, scale, off-centre
pivot and yaw. In an elevation, the closest face can change along one
overlap. The renderer splits at projected corners and line crossings,
then resolves depth in each region. It does not choose one global prop
sort order. `shownAreaM2` excludes tied regions. `ambiguousAreaM2` attributes
the equal-depth region to each tied role, so ambiguous areas should **not**
be summed across roles to infer physical coverage. `coveredAreaM2` is the
remaining projected area. A boundary hit in `at` is explicitly flagged.

Dashed red keep-outs are annotations, never depth blockers. `hidden:true`
adds dashed outlines of the complete projected boxes; this outlines **all**
boxes, not an automatic hidden-edge-only style. `showKeepOut:false` hides the
masks in the sheet, but the point inspector still reports them. The SVG has
axis labels and model role names, not an absolute scale bar.

## Save a larger sheet locally

Put the example `set` and `options` into a small JSON file as
`{"layout": {...}, "options": {...}}`. The standalone command runs the
same planner locally and refuses to overwrite an existing output:

```sh
node tools/post/stage-print.mjs brief.json new-sheet.svg
```

For a large model the normal MCP reply can be shorter than the whole SVG.
Return `surfaces` and `bounds` separately, or use the standalone command.
An `svgSizeLimit` result keeps the modeled areas but withholds the vector.
If the sweep's arrangement exceeds its cell budget (default 3600, up to 8000),
the result withholds partial surfaces and the image. Complex surfaces can
be drawn in smaller sections. The command accepts no more than 256 KiB of
JSON and writes a single new SVG. There are no embedded external resources.

Nothing here establishes rendered visibility, usable clearance, material
opacity, model identity, or collision. The evidence says `executed:false`,
`visualConfirmed:null` and `worldClearance:null`.
The portable tests are `node --test tools/tests/stage-print.test.mjs`.
