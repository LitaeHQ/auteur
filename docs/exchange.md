# Stage a prop exchange

An actor standing beside a case after a take doesn't say how it got there.
Plan three distinct phases with `exchange.plan`: the prop follows the
giver's mark, the two marks meet, then the prop follows the receiver's
mark. Use `exchange.audit` to check independently recorded samples.
Neither call issues a task, binds the cast or touches the game.

## Place the rendezvous

A socket here is a **supplied offset from an entity origin**, not a hand
bone or an installed attachment. Define a different socket for each role
if their posture or the held prop requires it. This invented setup uses
two actor marks a metre either side of the meeting point.

```js
const spec = {
  roles:{giver:"seller",receiver:"guest",prop:"case"},
  sockets:{
    giver:{offsetM:[1,0,0],rotDeg:[0,0,0]},
    receiver:{offsetM:[-1,0,0],rotDeg:[0,0,0]}
  },
  windows:{giving:[0,600],meeting:[600,1200],receiving:[1200,1800]}
};
const p = exchange.plan(spec,{
  seller:{pos:[-1,0,1],rotDeg:[0,0,0]},
  guest:{pos:[1,0,1],rotDeg:[0,0,0]}
});
return p.rendezvous;
```

With those supplied poses, both sockets meet at [0,0,1]. Move or turn one
actor and the preview shows the new gap. `commonPivot` is a position
suggestion inside both tolerance balls, not a pose, safe actor placement,
or proof a physical object fits. It stays null if the requested socket
positions or orientations cannot agree. Omit the poses for just the
phase contract.

Local offsets are [right,forward,up] in metres, within ±5 m. Optional
`rotDeg` specifies the prop rotation relative to that actor's whole frame,
using order-2 XYZ degrees. Omit it if there is no meaningful orientation
target. The preview does not model hands, skeletons or grasping.

## Review independently sampled poses

Keep the original [continuity watch](continuity.md) with all three role
names. Use the same host clock origin as the planned windows, or omit
`originMs` deliberately to start the clock at the first pose read's start.
For supplied/replayed pose rows use the same API. A copied watch summary
isn't a receipt. A common origin is an input, not a synchronization check.

```js
// 'take' is an original watch result from this script, not a timeline receipt.
return exchange.audit(p.spec, take, {originMs:takeStartOnHost});
```

The three windows are half-open, in relative milliseconds, strictly ordered
and disjoint. Gaps between windows are allowed but unaudited. Only reads
whose whole interval fits in a window are compared; edge-straddling reads
are counted but don't qualify. For each phase inspect the source, sampled
range, reason, and first counterexample. Every eligible read must fit:

- **Giving:** the prop is within `positionM` of the giver's socket and at
  least `separationM` from the receiver's. If requested, its relative
  orientation is within `angleDeg` of the socket.
- **Meeting:** it fits both supplied sockets at once in the same reads.
  Two separate visits don't qualify.
- **Receiving:** the receiver matches and the giver is distinct again.

Defaults: 0.12 m position, 8° orientation, 0.3 m separation (raised if
the position tolerance requires it), 150 ms minimum dwell per phase,
and 0.4 m net travel for **both** the carrier and prop in each carry phase.
Override by phase with `dwellMs:{giving,meeting,receiving}` and
`travelM:{giving,receiving}`. A zero travel threshold means no movement
was required; do not describe that result as a moving carry.

At least two reads per phase must be available close to both edges
(`edgeSlackMs`, default 220) without excessive gaps (`maxGapMs`,
default 350). Dwell credits only the shortest possible elapsed time
between the first and last eligible read. If only the longest plausible
interval fits, the result stays inconclusive.

A mismatch can contradict a phase even when the take is incomplete.
`not_observed` means the supplied complete samples missed a dwell or
travel threshold. `observed` does **not** prove a handover actually
occurred, that a role owned the prop, that it was held between samples,
or that a viewer saw the exchange. Compare the original footage and
perform separate identity, attachment, recovery and clearance checks
when using a real set.

Portable checks: `node --test tools/tests/prop-exchange.test.mjs` uses
invented poses and an original synthetic continuity receipt. The real
disconnected MCP test makes zero addon requests.
