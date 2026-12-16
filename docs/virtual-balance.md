# Rehearse a virtual prop stack

A rectangle from a top-down sketch can touch two pedestals and still leave a
declared centre of mass outside the usable contact areas. Conversely,
rejecting each pedestal on its own can wrongly veto a bridge resting on
both. Use `balance.plan` to decide which authored **fictional** scene
arrangement merits a closer look. It never simulates or builds the set.

## Compare an overhang and a centred stack

In **run**, supply virtual geometry and relative weight guesses, not real
load or construction data.

```js
const cube = (x,z) => ({
  weight:1,
  box:{min:[-.5,-.5,-.5],max:[.5,.5,.5],frame:{pos:[x,0,z],rot:[0,0,0]}}
});
return balance.plan({
  floor:{z:0,rect:[-5,-5,5,5]},
  bodies:{base:cube(0,.5),top:cube(0,1.5)},
  supports:[["base","floor"],["top","base"]],
  alternatives:[
    {id:"overhang",shifts:{top:[.6,0,0]}},
    {id:"centered",shifts:{}}
  ]
});
```

The first alternative has some top contact but it cannot balance the
authored centre. The centred alternative is selected. If you describe a
long virtual beam, give it both supports (`["beam","left"]`,
`["beam","right"]`) and give the pedestals their own supports as well.
Different contact placements can agree numerically, so inspect the
candidate and don't read the witness as a unique distribution.

## What to supply

- `floor`: world Z and an axis-aligned finite
  `[left,bottom,right,top]` XY contact rectangle in metres.
- `bodies`: 1–8 upright yaw-only authored boxes. Use local bounds and
  world `frame:{pos,rot}` such as
  [`setLayout.plan`](set-layout.md) marks' `box` records. Bounds
  already include any scale; don't scale twice. Give a **fictional
  relative** `weight` (0.01–1000, no units) and optional local
  `com:[x,y,z]` inside that box. Default to the centre of its bounds,
  not a measured centre of mass.
- `supports`: 1–18 explicit `[upper,lower]` pairs. Use the reserved
  `"floor"` label for the floor. Both body extents lie within the scene
  model and the lower declared contact must actually be below the
  supported body. A touching but undeclared object supplies **no**
  reaction. The solver doesn't infer or form attachments.
- `alternatives`: up to 8 labels with per-body world XYZ translations
  in `shifts`. Omit to use the authored poses only. A translation of a
  support does not automatically move its upper props. The first
  fitting label is chosen; positions, weights and choices remain your
  own input.
- `insetM` (default 0.02, range 0–1) shrinks the two supplied
  rectangles before taking their contact intersection. It is an
  authored edge margin, not a safety factor. `zTolM` (default
  0.005, maximum 0.01) allows small disagreement in modeled height
  but doesn't snap or move anything.

A declared support must have a nonempty contact patch after inset.
Supplied box interpenetration, floor crossings, and geometric height
mismatches are separate vetoes. A prop can pass that geometry check
and still fail the model. The solver assigns nonnegative vertical
reactions over the contact polygons and checks each prop's own vertical
force and both horizontal moments together, including loads passed
downward. It reports an equilibrium witness or a checked incompatibility.
A pivot or numerical limit is **inconclusive**, not proof of failure.
A body may have several supports. For each chosen contact, the virtual
`loadFraction` is relative to the **total fictional weight of all
bodies** and its `at` is the world XY resultant. Loads passed through
multiple levels are reported at each level, not counted once globally.

This simple stage-design model has no physical handling, material strength,
friction, dynamics, lateral force, breakage, actual model geometry or
game-world collision. It must **never** be used to judge a real load,
structural safety, or whether people can stand under something. No
support, rendering, movement, actual identity or execution is verified.
Describe interesting alternatives, inspect the real game geometry
separately before staging, and use independent visual and cleanup
evidence for any later authorized take. Some stable-in-model
configurations are not expressible as a single `setLayout.on`
arrangement; nothing here exports or applies a scene build.

`node --test tools/tests/virtual-balance.test.mjs` checks analytic fictional
load cases and a real disconnected MCP cross-tool example. It rotates
a supplied two-pedestal arrangement and distinguishes one support
from two, without calling the game or simulator.
