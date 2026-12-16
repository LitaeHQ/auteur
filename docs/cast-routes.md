# Stage a cast crossing or detour

Two individually useful routes can collide when the cast takes them at the
same time. Use `blocking.routeCast` to choose between the aisles and departure
beats you can actually direct. It returns world-space marks, timing and the
closest modeled encounter. It does not send actors anywhere.

For a delivery cart and a guest on perpendicular paths, the first two
departures for the guest are too close. The third lets them share the
crossing without waiting until the cart leaves the wider set:

```js
const r = blocking.routeCast({
  origin:[100,200,1], headingDeg:90, tickS:0.25, durationTicks:40,
  marks:{west:[-3,0],east:[3,0],south:[0,-3],north:[0,3],booth:[-2,2]},
  edges:[["west","east"],["south","north"]],
  roles:{
    cart:{from:"west",to:"east",speedMps:2},
    guest:{from:"south",to:"north",speedMps:2,departTicks:[0,1,6,9]},
    host:{stay:"booth"},
  },
  observe:{corridorM:0.35,radiusM:0.3},
});
if (r.state !== "planned") return {reason:r.reason, conflict:r.conflict, domains:r.domains};
return {cart:r.routes.cart, guest:r.routes.guest, closest:r.closest};
```

The guest's movement starts 6 ticks (1.5 s) into the take. A moving role
stays at its starting mark before departure and at its destination through
the requested take. A stationary role counts for clearance throughout;
it receives no fake departure, arrival or trail.

- **Build a small set graph.** Give 2–12 named local horizontal
  `[right,forward]` points and 1–24 undirected links between pairs of
  different marks (0.2–100 m each). One supplied world XYZ origin gives
  the common pivot height; the heading rotates the entire layout. A link
  may cross another link even without a waypoint at the crossing.
- **Author the traffic choices.** Up to four named roles. A moving role
  has `from`, `to` and optionally up to three ordered intermediate `via`
  marks. Each route is simple (no revisits), with `maxLegs` from 1–5
  (default 5), and between 1–8 allowed `departTicks` (default `[0]`).
  `arriveBy` defaults to the full `durationTicks` (2–180). Each leg gets
  whole ticks using `speedMps` as a cap, not a gait or throttle command.
  `tickS` is 0.1–1; waiting between legs, easing and turn dynamics are not
  modeled. Stationary roles take only `stay` and optional `radiusM`.
- **Describe what is in the way.** Each `radiusM` (0.05–5, default 0.35)
  must enclose the subject's horizontal footprint for the directions
  you'll need. Supply up to 12 local rectangles as
  `obstacles:[{min:[r,f],max:[r,f]}]`. An edge must miss every rectangle
  expanded by the subject's radius and `clearanceM`. This expansion is
  conservative around corners. Two roles must clear their summed radii
  plus that clearance; the solver checks the mathematical minimum
  distance inside every overlap, including halfway between ticks. Their
  actual motion, width, or height could differ.
- **Read the result.** It seeks the earliest joint finish, then shortest
  total length, then earliest sum of departures. `search.complete` says
  whether it exhausted or safely pruned this bounded search. A feasible
  `planned` route from an incomplete search is not claimed optimal.
  `blocked` means the supplied choices cannot work (or a role has no
  possible path); `unresolved` means a search budget prevents that
  conclusion. `domains` exposes per-role search and obstacle counts.
  `conflict`, when present, is one example rejection, not a proof that
  that one choice uniquely caused the blockage. `closest.gapM` is
  surplus over the combined required distance in the supplied model.

## Rehearse and check separately

Optional `observe:{corridorM,radiusM}` asks [`trail.plan`](trail-evidence.md)
to check each route for a usable **separate** pose witness. Give
`trail.audit(r.routes.cart.witness.spec, watch)` an independently collected
same-run watch that starts on the cart's start mark and covers its final
dwell. A blocked witness may need a narrower measurement corridor or
different observation marks, even when the spatial plan is usable.
Trail evidence can check sampled route arrival, dwell and motion, but does
not verify the actors' joint clearance or the authored release times.

No game input, floor/ground slope, navigation, ownership, real collision or
visibility is established. An arbitrary-mark actor movement provider
remains unsupported. Camera placement, actor tasks and test authorization
are separate. The plan stays useful offline for composing beats, comparing
two staging layouts and choosing what to inspect on a real take.

Run `node --test tools/tests/cast-routes.test.mjs` for the synthetic
crossing, wall, deadline, stationary-extra, budget and trail fixtures,
plus a disconnected MCP call with zero game requests.
