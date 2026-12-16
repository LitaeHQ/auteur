# Stage a moving cast and frame it in one shot

A cast route can clear every modeled obstacle and still be awkward to
film. Use `procession.plan` to connect a [cast route](cast-routes.md) to
[tracking camera planning](tracking.md) and an optional
[proxy contact sheet](proxy-playblast.md). This example makes the second
role briefly wait, frames both as they cross on the same set, and produces
a contact sheet without opening the game.

```js
const ext = {min:[-.18,-.18,0], max:[.18,.18,1.3]};
const stage = {
  origin:[0,0,1], durationTicks:32,
  marks:{west:[-3,0],east:[3,0],south:[0,-3],north:[0,3]},
  edges:[["west","east"],["south","north"]],
  roles:{
    host:{from:"west",to:"east",speedMps:2},
    guest:{from:"south",to:"north",speedMps:2,departTicks:[0,6]},
  },
};
const p = procession.plan({
  stages:[{id:"crossing",stage}],
  lead:"host", boxes:{host:{...ext,colour:"#ef6c43"},guest:ext},
  camera:{offsets:[[0,-10,2],[0,-13,3]],lenses:[55,65],minHeight:0},
});
if (p.state !== "planned") return p.stages;
const secondTwo = procession.frame(p,2);
const board = playblast.sheet(procession.preview(p,[0,1,2,4,6]).spec);
return {guest:secondTwo.cast.guest, image:board.image};
```

The guest stays at the south mark until tick 6 (1.5 s), without slowing
the host. Each role's waiting, motion and final hold follow the chosen
route's modeled time. The camera's offsets are relative to the lead's
authored yaw; all framed boxes stay upright at stage heading plus their
optional local `yawDeg`. The plan does **not** make a prop steer or a
character look along the route. Choose sufficiently conservative boxes,
whose horizontal extent must fit within the role's route footprint.

## Compare candidate stagings

- Give 1–3 `stages`, in order of preference. Each supplies its ordinary
  `blocking.routeCast` input plus optional `windowTicks:[first,last]`.
  For example, try staggered entries at two different aisle layouts or
  start the shot after the first turn. The first workable modeled take
  wins; a later stage is not tried once you have one that works.
- `lead` names the camera reference, and `boxes` names the 1–4 roles
  the camera needs to frame. Each needs local `min/max` metres around the
  actual pivot; optional `colour` is for the preview. Unframed cast still
  participates in routing. All departures, corners, arrivals and holds
  inside the filming window are preserved. If this exceeds 12 exact
  stations, the planner asks for a shorter window rather than drawing a
  chord across a missed turn. Returned scrub times use window-relative
  seconds, not the original route clock.
- Camera settings are the normal `tracking.plan` options except
  `lead/boxes/keys` (which this tool fills in); the default sample rate is
  16 per second. Candidate camera position and zoom stay within configured
  tracking rates. In addition, the planner checks each camera segment
  against same-time motion of the cast proxies between stations. For a
  framed role this is its upright box conservatively expanded by the
  camera radius. For an unframed role it is the horizontal route radius
  extended vertically, so flying over an unframed extra can be rejected
  even if a real camera would clear them.
- Inspect `stages` for problems in the route, window, framer or
  camera-versus-cast check. If the least-motion camera candidate intersects
  the cast, the planner can also try each fixed offset. This is not a
  search of every alternate route or possible moving camera path. A
  camera framer rejects the chosen route only; it cannot establish that
  no other path for that cast could work. A covered budget, unresolved
  route or candidate collision must not be reported as a successful shot.

## Inspect without playing anything

`procession.frame(p, atS)` returns the modeled cast world poses and a
camera forecast at an exact requested time. Off-grid framing can still
be blocked. `procession.preview` accepts 1–6 selected times and gives a
ready-to-render proxy spec that preserves camera aspect (within 0.002)
when that aspect fits the supported dimensions. It previews the **framed**
boxes, not all set obstacles or unframed people. Call
`playblast.sheet(preview.spec)` to attach the proxy PNG.

Nothing here drives an actor, moves an entity, starts a camera,
opens the game or verifies actual visibility, gait, terrain, physical
clearance or aesthetics. The result is a reproducible rehearsal.
Use later authorized observation for the actual take. No preview has
a live authoring or capture verdict.

`node --test tools/tests/procession.test.mjs` checks the combined route
and camera, exact rotated/cropped geometry, intervening cast conflicts,
fallback offset selection, and a real disconnected MCP preview.
