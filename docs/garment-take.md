# Rehearse a costume panel on a turning authored performer

**Offline authored cloth and body proxies only.** A scarf or cape can look
fine as a wire grid while the surface actually cuts through a body
proxy between four clear vertices. GarmentTake binds an existing
[Fabric](fabric.md) simulation to two witnessed performer marks on an
accepted [EnsembleCue](ensemble-cue.md) blocking plan, then separately
checks **whole triangle interiors** against moving authored body
envelopes. It neither changes the performer nor touches actual cloth,
costume meshes, game physics or a camera.

~~~js
// 'scene' is an original accepted EnsembleCue plan. Ask for the two
// shoulders and any body sphere joints in that plan's witnessJoints.
const p=garmentTake.plan(scene,{
  actor:"courier",
  pins:{left:{joint:"shoulderL"},right:{joint:"shoulderR"}},
  cloth:{size:[.36,.55],grid:[4,5],stepMs:10,dampTailMs:40,maxStretch:.30},
  spheres:{
    torso:{actor:"courier",joint:"root",offset:[0,.16,.16],radiusM:.13},
    other:{actor:"conservator",joint:"root",offset:[0,0,.2],radiusM:.12}
  },
  limits:{maxPinErrorM:.021,clearanceM:.004}
});
if(p.state!=="garment-checked")return {reason:p.reason,fit:p.anchor,body:p.bodyScreen};
return {
  exactEditorialMesh:garmentTake.mesh(p,{editorialFrame:64}),
  handoff:garmentTake.handoff(p,{fromIndex:0,limit:2})
};
~~~

## Bind a costume without silently making the performer fit it

- Choose a half-open editorial `range` of 2–40 exact source frames or
  use the whole accepted ensemble range if short enough. Every requested
  actor and body joint must actually be witnessed across that range.
  Two authored shoulder marks can include explicit local offsets.
- A model rectangle has a fixed horizontal top edge and one declared
  length. Recover the witness midpoint and unwrapped yaw, then find the
  least key count on the allowed integer-ms Fabric clock whose pin errors
  stay below `maxPinErrorM` at **every editorial time and solver grid
  time**. Vertically skewed or changing-width pins are not projected away
  without measuring that approximation error. A half-turn ambiguity,
  out-of-domain coordinates, or a request that needs more keys than
  Fabric accepts will refuse.
- The uniform simulation grid uses 10–20 ms steps; choose an interval
  long enough to make 4–150 steps. The selected editorial range begins
  at model time zero; map each frame by `1000 × fpsDen / fpsNum`.
  No frame-to-ms nearest-point shift is allowed. At a requested
  editorial frame the tool synthesizes a linearly interpolated proxy
  between the adjacent garment solves and returns both exact rational
  milliseconds and the bracket. Optional `dampTailMs` explicitly
  holds the last modeled body during a cloth settle period. The small
  additional rounding-to-grid padding also holds that last body and is
  separately reported in `heldPaddingMs`. Neither hold is additional
  witnessed performer motion.
- Cloth wind is an optional constant illustrative acceleration
  `airMps2`. Physical behavior is that of the existing Fabric proxy;
  no real garment inference, stress grade or body collision response is
  implied.

## Read the independent body test and evidence

A body sphere uses one accepted actor-joint point plus its calibrated local
offset and declared radius. Include as many supplied envelope spheres as
needed for the rehearsal (maximum eight); they do not imply an anatomical
surface. Their centers follow the **linear chords** of the exact source
frames, not inferred articulated motion. Garment vertices follow linear
chords of the simulated meshes. The screen splits at every editorial
and Fabric key boundary, so each such joint segment is inside an actual
piecewise-linear region.

For each triangle, the minimum distance to the center includes the face
interior and the edges. A conservative Lipschitz bound derived from the
largest relative vertex movement proves a clear interval or subdivides
it. A measured overlap is a negative result with the time, envelope
sphere, triangle index and barycentric closest point. If depth or work
runs out, the result stays **inconclusive** rather than assuming a clear
continuous sweep. Garment self-collision, undeclared body parts and other
sets or materials remain unspecified.

`garmentTake.mesh` returns exact solver meshes or explicit editorial
interpolations and their hashes. `garmentTake.review(p,{gridIndex,view})`
reuses the existing schematic SVG; a failed take needs
`reviewFailed:true`. The SVG depicts cloth only, not the actual body
collision observation. `garmentTake.handoff` returns paged exact cloth
positions with one verified topology and digest only after the two-pin,
Fabric and moving-body screens pass. For full-precision transport through
the ordinary formatted MCP display, use `return JSON.stringify(page)` and
keep the page length small; the display normally rounds numbers.

The disconnected authored outfit follows a moving, turning performer at
24000/1001. A separate narrow sphere intersects the cloth face despite
every vertex being over 0.20 m away; the gate rejects it. A moving case
also reaches an interior triangle between two clear endpoints. Another
case refuses tilted shoulder endpoints that cannot fit a fixed-width
horizontal top edge. A rotated analytic oracle tests 101 held-out
hit/clear configurations. Run
`node --test tools/tests/garment-take.test.mjs` for those checks and
the real disconnected public MCP workflow.
