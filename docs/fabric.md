# Give a scarf or banner some follow-through

A scarf stuck rigidly to an actor's pivot looks wrong when the actor
turns, stops or steps into the breeze. `fabric.plan` makes a **fictional
cloth patch** with a pinned edge and a freely moving lower edge.
Compare an idea before building a live shot. It doesn't load a
wardrobe mesh, touch a player model or play an animation.

```js
const p=fabric.plan({durationMs:1800,stepMs:20,size:[.48,.65],grid:[5,6],
  anchor:[[0,[0,0,1.5],0],[400,[0,0,1.5],0],
    [1000,[0,.9,1.5],75],[1800,[0,.9,1.5],75]],
  air:[[0,[0,0,0]],[800,[0,2.4,.15]],[1800,[0,0,0]]]});
return {decision:p.summary,frame:fabric.draw(p,1000,"oblique")};
```

At the turn the pinned corners are on the authored shoulder line.
The free edge lags and bends before settling. The returned SVG is
a schematic of the computed mesh and holds the same viewing box at
each time, so animation comparisons aren't masked by rescaling.

## Describe the proxy, not a real costume

- Give `durationMs` ≤6000 and a `stepMs` of 10–40 (default 20),
  making 4–300 exactly whole steps. Specify `size:[width,length]`
  (0.08–4 authored metres each), and a `grid:[columns,rows]` of
  2–8 vertices per side (default [5,6]). Vertices are indexed by row
  starting from the top left. The initial mesh hangs straight down
  from the first anchor; no earlier wind, folds, contact or motion
  are assumed.
- The `anchor` is 2–12 increasing `[atMs,[x,y,z],yawDeg]` keys
  spanning the shot, at least one solver step apart. World positions
  interpolate linearly. The top edge is kept at exact declared width,
  centered at each sampled anchor, with positive yaw rotating local
  right toward world +Y. Angles are unwrapped (±1080); use a rising
  360 at the next key for one full turn. Pivot speed is capped at
  20 authored m/s and key-to-key yaw at 600°/s. Faster arrivals
  would make this little preview misleading.
- Optional `air:[[atMs,[x,y,z]],...]` is a supplied **acceleration
  proxy**, not a wind-speed measurement or fluid solve (each component
  ±20 modeled m/s²). It uses the same key-time bounds, sampled at
  step midpoints. The preview also adds gravity -9.81 on Z.
- The solver integrates free vertices and iterates pinned, distance
  and diagonal constraints. Optional `drag` (0–25, default 3.5)
  damps velocity; `flex` (0.000001–0.015, default 0.00008)
  softens longer bending distances; `iterations` (4–24, default
  12) changes how closely constraints settle per step. Values are
  **proxy settings**, not coefficients fitted from real garments.
  There is no flutter spectrum, self-collision, seams, air drag
  based on shape, or pressure.

## Distinguish the preview from an actual clearance check

Optional `floorZ` (±100) clamps **free vertices** against a horizontal
modeled plane plus `radiusM` (0–0.1, default 0.012). It does not move
the top pinned row, and starting through the plane or pinning below
it flags a contradiction. This floor is not the game surface; no
bounce, floor friction or true suspended loads are modeled.

Optional `keepOut` holds up to ten named static boxes
`{id,min:[x,y,z],max:[x,y,z]}`. Inspect the **chord between
consecutive solved vertex positions** against each box expanded on
all axes by `radiusM`. A touch records a reason, vertex, modeled
time and box. This check is conservative around box corners and
does not represent any continuous motion of actual cloth between
samples. Triangles, edges spanning two safe vertices, the body
and other unmodeled objects are not checked. Boxes are screeners,
not colliders that change the mesh.

`maxStretch` (0.005–0.5, default 0.12) is a maximum fractional
length error in either direction for the model's grid and shear
edges at sampled steps. A blocked score still supports inspection:
`firstConflict` gives the first contradiction; `summary.peak`
separately says where distance fit was weakest. Floor samples count
vertex-time contacts, not time or force. A numerical failure is
`inconclusive`, not a pass and not an inspectable mesh.

Using the original result in the same **run**, inspect
`fabric.mesh(p,atMs)` for vertices and triangles or
`fabric.draw(p,atMs,"front"|"side"|"oblique")` for SVG. Both require
an exact solver-grid time and return only proxy evidence. The mesh
uses world XYZ; triangle indices are zero-based. If the motion
is important, inspect alternative solver steps and a separately
captured scene. Nothing here confirms a real garment design, body
clearance, actual cloth safety, renderer behavior or game state.
