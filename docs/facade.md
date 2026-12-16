# Lay out a modular façade with real openings

Use `facade.plan` to previsualize modular scenery along a path with
corners. It fills stretches with a repeated pattern, reserves doorways,
and optionally fits decorative header pieces above them. This is geometric
set authoring, not a way to build, test a path, or judge a render.

```js
const model = (model, min, max) => ({model,source:"model",box:{min,max}});
const facadeSpec = {
  origin:[100,200,2], headingDeg:90,
  path:[[0,0],[12,0],[12,7]],
  assets:{
    stone:model("stone_panel",[-.7,-.02,-.15],[1.3,.16,2.25]),
    glass:model("glass_panel",[-.8,-.08,-.2],[.7,.08,2.2]),
    beam:model("lintel_panel",[-.7,-.1,-.1],[1.7,.14,.35])
  },
  jointM:.05, clearanceM:.02,
  runs:[
    {pattern:["stone","glass"],endM:.3,heightBandM:[1.7,3.8],
      openings:[{name:"entry",fromM:4,widthM:2.4,heightM:2.35,
        depthM:1.8,lintel:["beam"]}]},
    {pattern:["glass","stone"],startM:.3}
  ],
  maxParts:32
};
const draft = facade.plan(facadeSpec);
if (draft.state !== "planned") return {reason:draft.reason, failed:draft.failed,
  geometry:draft.set?.conflicts};
return {spans:draft.spans, openings:draft.openings, count:draft.partCount};
```

These example models and positions are placeholders for planning. Look up
the actual model and use its unscaled local dimensions about the pivot.
The asset schema is the same as [set layout](set-layout.md): `source:"model"`
is a caller-supplied model box, `"estimate"` describes an uncertain box,
and `"placeholder"` is geometry without a model.

- Supply 2–8 path points as stage-local `[right,forward]` metres. The
  origin is world XYZ; heading 0 points stage forward north (+Y), and +90
  turns left. Each ordered pair of points is one run, 0.1–100 m long. Panels
  are upright with local +X along the run, their box centred on the run
  centerline in depth, and their bottom at the stage floor plus that run's
  optional `baseM`. A pivot can be off-centre or below the mounting point.
  Reversing the path reverses the direction of the pattern and panel face.
- Choose one 1–8 asset pattern per run. It repeats across the solid
  stretches; an opening uses no wall bay. `phase` sets the starting
  zero-based pattern index, and `restartAfterOpening:true` restarts that
  pattern on the far side. A lintel is its own 1–8 asset pattern and
  does not alter the wall phase.
- `startM` and `endM` are setbacks. Increase them when angled pieces
  would overlap, or when the design calls for daylight at a corner. The
  planner does not miter or reshape a model. As an alternative, author
  an explicit corner piece in a separate set layout. The selected
  geometry is checked across all runs, not just within each line.
- Openings are named and ordered within each run. Give `fromM` from the
  beginning, `widthM`, `heightM` and optional `depthM` (default 1 m of
  reserved depth centred on the run). They become protected boxes in the
  final layout. Maintain `clearanceM` between them and both setbacks.
  Lintels begin at the clear height plus that clearance; their width
  is fitted over the opening. The opening is a supplied empty volume,
  not verified collision, a walkable door, or an engineered bridge.

## How a run is fitted

The solver chooses an integer count for each uninterrupted span and **one
uniform scale for every part in that span**. Each joint is fixed to `jointM`,
which must be at least `clearanceM`. Nominally a span satisfies:

```text
length = scale × sum(unscaled widths) + (bay count − 1) × joint
```

Set `scaleRange:[min,max]` per run (default 0.8–1.25, bounded 0.01–1.99).
It prefers scale 1 or the nearest permitted scale, or your explicit
`preferredScale`. A `heightBandM:[min,max]` constrains the resulting wall
bays but not lintels. The fit balances distortion across **all** spans
under one `maxParts` budget (1–32); it isn't a collection of unrelated
per-line choices. Reported bays include their run-local endpoints and
asset choices, so you can check where an entrance or pattern starts.

If no counts reach a span, `phase:"fill"` explains the number/scale/height
conflict, not missing game support. If the checked candidates overlap, or
a second run crosses an opening, `phase:"geometry"` keeps the conflicts
and returns **no** executable set spec. This is bounded preflight: up to
three histories per count/phase and up to 16 final geometry trials. It
can find alternatives to a preferred fill, but a blocked geometry check
doesn't prove no layout could work. Try another phase, larger corner
setbacks, a thinner corner asset, or a wider permitted scale band.

## Reuse the draft without starting a build

```js
const draft = facade.plan(facadeSpec);
if (draft.state !== "planned") return draft.reason;
const shifted = setLayout.rebase(draft.spec,
  {anchor:"facadeOrigin",at:[300,450,9],yawDeg:0});
if (!shifted.plan.ok) return shifted.plan.conflicts;
return setLayout.export(shifted.spec, {anchor:"facadeOrigin",name:"arcade"});
```

All three calls are offline. The opening reservations follow the authored
set. Add your own site-specific world keep-outs and recheck when you
know the destination. Keep the original facade input for reproducing the
exact solve; if you copy rounded dimensions from a display, recheck the
new numbers. Export produces a prefab input, not a spawned object or an
approval to run unattended. The conservative owned-set rehearsal remains
limited to three objects and does not execute. For models, clearance,
support, capture and teardown, separate game evidence is still required.

Offline tests: `node --test tools/tests/facade.test.mjs` exercises the
geometry solver, a corner counterexample, and the actual disconnected MCP
handoff to set layout and prefab export.
