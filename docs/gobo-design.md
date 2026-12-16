# Design a stencil for one ideal stage light

A logo projected onto an oblique plate may need a narrow trapezoid at the
lamp, not a tracing of the final shape. `gobo.plan` works backwards: it maps
the supplied receiver drawing through a point lamp to a fixed stencil
plane. It can keep a dark central window in the drawing and check where
a small lamp offset would let light leak through it. This is ideal ray
geometry for offline authoring, **not** a game light, shader, mesh, real
fixture or prediction of how the light will look.

In MCP **run**:

```js
const spec = {
  light:[0,0,0],
  gate:{origin:[0,2,0],u:[1,0,0],v:[0,0,1],size:[2,2]},
  receiver:{origin:[0,8,0],u:[.8,.6,0],v:[0,0,1],size:[7,4]},
  loops:[
    {id:"outer",points:[[-2,-1],[2,-1],[2,1],[-2,1]]},
    {id:"window",points:[[-.5,-.4],[.5,-.4],[.5,.4],[-.5,.4]]}
  ],
  checks:[
    {id:"logo",at:[1.2,.25],want:"open"},
    {id:"window",at:[0,0],want:"closed"},
    {id:"outside",at:[2.35,0],want:"closed"}
  ],
  lamps:[{id:"left",at:[-.04,0,0]},{id:"right",at:[.04,0,0]}]
};
const p = gobo.plan(spec);
if (p.state !== "planned") return p;
return {stencil:p.stencil,draw:gobo.svg(p,{view:"receiver",lamp:"right"})};
```

The two edges at equal distances from the final drawing's centre land at
different distances from the centre of the stencil: about -0.471 and +0.348
metres. The opening, inner dark window and outside mark pass against all
three supplied source positions. The receiver SVG shows the same aperture
from a slightly displaced source; the cutout is not re-solved.

## Describe the geometry

- Both planes have an XYZ world-space `origin`, perpendicular unit vectors
  `u` and `v`, and `size:[width,height]` in metres centered on the plane
  origin. U is horizontally right in the SVG, V is up. Receiver and gate
  coordinates are local metres, not fractions, pixels or metres along a
  scene surface that wasn't supplied.
- Supply 1–6 simple closed polygon rings (3–12 vertices each, at most
  60 vertices total). Leave off the repeated closing vertex. The rings
  must not touch or cross. Fill is even-odd: a nested ring is a hole,
  and a ring inside a hole opens a new island. Winding direction doesn't
  matter. Shape vertices must fit the receiver.
- Every design ray must pass through the stencil **before** its receiver
  point. Bad order, grazing incidence, projection outside the gate's
  frame margin, or a nearly collapsed stencil blocks the draft rather
  than clipping silently. `gateMarginM` defaults to 0.005 m; the
  `minIncidence` cosine defaults to 0.08. The round-trip residual
  compares planned vertices from the same model, not an external check.
- Supply 2–12 named check marks, including both an opening and a dark
  mark. `lamps` adds up to eight point positions in world XYZ, as
  **sampled hypotheses** without weights or intensity. The main lamp
  remains included. Rays missing the gate are unresolved, not safely
  dark. A check within `edgeM` (default 0.003 m in stencil coordinates)
  of a contour is a boundary read and does not pass.

## Test a shifted lamp without redoing the stencil

Keep the original plan in the same **run**. The second sample here lets
light leak into the window even though the same stencil passes at the
original point:

```js
return gobo.audit(p,{
  checks:[{id:"dark_test",at:[0,0],want:"closed"}],
  lamps:[{id:"shifted",at:[.35,0,0]}]
});
```

Check the exact point and lamp that rejected the design. You can perform
further audits on a geometrically valid draft even if some marks failed.
An SVG export requires the original passing draft. It is an actual vector
diagram with a white aperture and dark closed area, not irradiance. The
stencil export uses the gate dimensions; the receiver export uses the
chosen planned lamp and reports `clipped` if its projected geometry
extends past the drawing view. A clipped viewport doesn't modify the
stencil or justify a real-world claim.

A sampled pass doesn't certify a continuous area source or a real
penumbra. This model has no light transport, distance falloff, obstacles
apart from the plane, diffraction, surface response, safety margins,
fabrication or game/material support. Use `gobo.audit` for explicitly
chosen extra marks and directions; don't count it as a render inspection.

`node --test tools/tests/gobo-design.test.mjs` includes the oblique geometry,
light-spill and projection guards, plus SVG export through a real disconnected
public MCP process.
