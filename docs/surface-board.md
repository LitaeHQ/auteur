# Surface Board: lay out props on a checked irregular plane

Surface Board models a **supplied** wall, ramp or tabletop from 3D sample positions. It differs from `groundFit`, which needs a horizontal terrain grid: this tool can use a tilted or vertical plane and an irregular union of explicit triangles. It also keeps holes where triangles were not declared or a withheld check failed. It does not scan the game, join nearby geometry on its own, or approve attaching a prop.

## Prepare a surface

1. Collect distinct fit positions in a single world coordinate frame. Name a vertex to serve as UV origin. Supply an approximate outward normal and a right-direction hint; the latter is projected into the fitted plane. Local V is normal × right, not necessarily world up.
2. Declare a map of nonoverlapping triples of vertex IDs. A footprint is supported by **the triangle union**, not the convex hull of all its points. Leave doorway openings, gaps and unexamined spans as holes; don't span them with a triangle. Triangle area has no interpretation as a physical safety area.
3. For each triangle used as support, provide at least one held-out point strictly inside it with a measured outward normal. Do not reuse a fit point, duplicate a witness in a different triangle, or use one sample on a seam to confirm both sides. A witness is never fed into the plane fit. A wholly unsupported board stays blocked; a bad check in one triangle withholds only that triangle if the overall fit itself remains valid.

```js
const board = surfaceBoard.fit({
  vertices: {
    A: [0, 5, 0],
    B: [2, 5, 0],
    C: [2, 5, 2],
    D: [0, 5, 2]
  },
  faces: {lower: ["A", "B", "C"], upper: ["A", "C", "D"]},
  witnesses: [
    {id: "lowCheck", face: "lower", pos: [1.5, 5, .4], normal: [0, -1, 0]},
    {id: "highCheck", face: "upper", pos: [.4, 5, 1.5], normal: [0, -1, 0]}
  ],
  originVertex: "A", outward: [0, -1, 0], rightHint: [1, 0, 0]
});
if (board.state === "blocked") return board;
const mount = surfaceBoard.mount(board, [
  {id: "sign", uv: [1, 1], sizeM: [1.1, .6], yawDeg: 8, standOffM: .025}
]);
const projected = surfaceBoard.ray(board, {
  from: [1.5, 0, .4], to: [1.5, 9, .4]
});
return {board, mount, projected};
```

The plane is an orthogonal least-squares fit to the supplied vertices. It must have sufficient lateral spread, modest height residuals, and an orientation consistent with the supplied outward hint. Witness checks require correct in-face placement, bounded height residual, and consistent outward normal. The default guards are `minSpanM:.12` (RMS minor in-plane spread), `fitTolM:.025`, `witnessTolM:.04`, `normalTolDeg:12`, and `minWitnessInsetM:.02`. Passing a witness provides a **sample check**, not dense surface measurement between points. Inputs are limited to 32 vertices, 20 triangles and 32 witnesses; a legitimate declared hole is a missing face, not a bad fit.

## Reuse the board without erasing its boundaries

- `mount` checks the **entire area** of a rotated rectangular footprint, clipping it against every witnessed triangle. A panel with all four corners supported can still bridge empty space and is refused. It reports covered/missing area and only supplies a world-space frame/corners after full support within numeric tolerance. UV and sizes are in meters; yaw rotates right toward local V. Stand-off is outward from the board. The preview does not check the actual object box, obstacles, clipping between the face and its offset, attachment or bearing strength.
- `ray` checks a finite segment against the fitted plane and returns a point only when that projection falls on a witnessed face. It checks the front side by default. A parallel line, unknown face, undeclared gap or plane beyond the segment is **unknown**, never a real raycast miss or clear path.
- Reuse the original witnessed fit receipt from the same script. A generic oriented world frame is not automatically an upright `setLayout` pivot.

Supplied measurements can be saved stage data; the tool never authenticates them or observes current collision. All reports keep `executed:false`, `visualConfirmed:null` and `worldClearance:null`. Run `node --test tools/tests/surface-board.test.mjs` to check a rotated board, retained holes, separate witness and mount failures, and the public disconnected MCP.
