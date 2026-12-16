# Passing one prop through a cast

A courier hands a festival lantern to an usher who passes it to a dancer.
The usher must be able to use **the same hand on the same grip** from the
first exchange to the second. Solving each exchange independently can put
the usher on incompatible grips, or quietly leave nobody holding the prop.

Use `gripRelay.plan` in **run** to choose an entire relay. It uses
[two-link contact geometry](limb-contacts.md) on supplied marks and a shared
clock, not clip names or a live actor. The movements below are invented.

```js
const arm={offset:[0,0,0],pole:[0,0,-1],lengthsM:[.46,.45]};
const role=(id,x)=>({id,body:[[0,[x,-.4,1]],[3000,[x,-.4,1]]],
  hands:{right:arm},choices:[["right","west"],["right","east"]]});
const p=gripRelay.plan({
  prop:{keys:[[0,[-1,0,1]],[3000,[1,0,1]]],grips:{west:[-.12,0,0],east:[.12,0,0]}},
  cast:[role("first",-1),role("middle",0),role("last",1)],
  transfers:[{receiveMs:[500,900],overlapMs:200},{receiveMs:[1900,2300],overlapMs:200}]
});
if(p.state==="blocked")return p.frontier;
return {holds:p.holds,pass:gripRelay.at(p,800),after:gripRelay.at(p,901)};
```

The west/east/west sequence overlaps at 700–900 and 2100–2300 ms.
Two modeled hands hold the lantern at 800 ms and one at 901 ms. Restrict
the last performer to `choices:[["right","east"]]` and the solver changes
**both earlier grips** to keep a complete solution. Restrict the first
performer to the west grip too and no solution remains on those choices.

## Describe the shot

- Time is integer milliseconds since shot start, not seconds. Prop and
  body tracks are increasing `[atMs,[x,y,z]]` from zero through the same
  150–30000 ms duration. Use 2–8 prop keys and 2–12 body keys per performer.
  Translation between keys is linear in world metres. Keep prop coordinates
  within ±9990 m and body marks within ±10000 m. There is **no rotation**.
  Supply 1–6 named, constant world offsets in `prop.grips` (±10 m). Use the
  actual desired pivot and offsets, not just approximate visual bounds.
- List 2–6 performers in passing order, each once. Each `id`, hand or grip
  name should start with a letter, contain at most 24 letters, digits,
  underscores or dashes, and be distinct ignoring case within its map.
  Give each performer one or two `hands`. Supply `lengthsM`, world-space
  shoulder `offset` from that performer’s body mark, and a stable bend
  `pole`. As in `limb.plan`, optional `flexDeg` defaults to [5,155] and
  `minPoleAngleDeg` to 8. Offer 1–4 ordered `[hand,grip]` choices per
  performer. The selected hand cannot change while carrying.
- Supply a transfer for each adjacent pair. The incoming hand receives the
  prop at one instant in `receiveMs:[earliest,latest]`. Candidates start
  at earliest and repeat by `stepMs` (25–1000, default 50); latest is
  included even if off-grid. At most 16 choices per window. The outgoing
  hand releases after `overlapMs` (at least 20). Both grips stay engaged
  through both endpoints, at least `separationM` apart (0.001–5, default
  0.08). Every performer, including first and last, gets at least `soloMs`
  without another assigned holder (20–30000, default 100). This excludes
  overlapping exchanges involving three people.
- Clipping each hold keeps internal prop and body knots. The solver checks
  reach, flex and pole alignment **between** them too. It retains the best
  prefix per outgoing time and hand/grip choice, minimizing total absolute
  receive-time error from `preferMs` (default rounded window centre), then
  the sum of zero-based choice indices, then maximizing worst reach margin.
  The result only covers the finite times and choices offered. A blocked
  `frontier` names the first role with no viable prefix, counts rejected
  transitions at that step and gives examples. Reach errors use metres;
  a pole counterexample uses degrees. Geometric counterexamples can occur
  at fractional milliseconds.

## Review a take without turning a plan into evidence

Inspect `gripRelay.at(p,atMs)` on the original successful result. Its
positions are a rehearsal, never independent samples. Keep the **input** to
rebuild the plan in another script, not a copied response. To audit, supply
independent simultaneous readings, manually registered to the shot clock.
This one example deliberately shows just a partial trace:

```js
// In the script above, before returning:
const observed=[{atMs:800,prop:[-.467,0,1],
  tips:{first:{right:[-.587,0,1]},middle:{right:[-.347,0,1]}}}];
return gripRelay.audit(p,observed); // inconclusive: no other phases
```

Give at most 360 strictly increasing rows with the measured prop pivot and
selected hand positions, not other hand labels or orientations. Every row
checks the prop against the path (`pathTolM`, default 0.06) and active
fingertips against their assigned offsets from the **measured** pivot
(`gripTolM`, default 0.045). During the middle half of each solo, include
the preceding and following performers’ selected fingertips where those
neighbours exist. They must be at least `clearM` (default 0.10) from
their own grip positions. That tests withdrawal from those marks, not
separation from the entire prop. Both tolerances range from 0 to 1 m;
`clearM` must exceed grip tolerance and lie between 0.001 and 3 m.

Each solo and overlap needs a complete sample in its middle half. Gaps
within a phase, including from its edges, must not exceed `maxGapMs`
(10–2000, default 150). Boundary samples are checked but don't count as
interior coverage. A measured contradiction wins over missing data;
otherwise gaps or any incomplete required row yield `inconclusive`.
`sampled` supports only these geometric comparisons. Clocks, independent
origin, identities and unlabeled free-hand movement are not authenticated.
No call controls the game, simulates balance or collisions, infers true
ownership, proves load-bearing hand contact, or confirms how it looks.
