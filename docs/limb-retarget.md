# Reuse a gesture on a differently proportioned performer

An authored reach can become too long on a different cast model. A
plain scale preserves an elbow shape but no longer reaches the same
rail. `limbRetarget.plan` transfers supplied **three-point samples**
to new limb lengths and body marks. You can preserve the original
bone directions in free motion, then smoothly approach a planted
target and leave it, without silently choosing the opposite elbow.

```js
const trace=Array.from({length:11},(_,i)=>{
  const t=i*100,x=.57+i*.012;
  return {atMs:t,pos:[0,0,0],yawDeg:0,
    limbs:{arm:[[0,0,0],[x/2,0,Math.sqrt(.25-x*x/4)],[x,0,0]]}};
});
const target=(id,y)=>({id,keys:[[0,[2,y,1],90],[1000,[2,y,1],90]]});
const p=limbRetarget.plan({
  trace,targetTracks:[target("back",2.4),target("near",3)],
  limbs:{arm:{sourceLengthsM:[.5,.5],lengthsM:[.55,.5],offset:[0,0,0],
    contacts:[{id:"rail",acquireMs:100,fromMs:300,toMs:700,releaseMs:900,
      point:[2,3.8,1.05]}]}}
});
if(p.state!=="planned")return p;
return {picked:p.picked,approach:limbRetarget.at(p,200),hold:limbRetarget.at(p,400)};
```

All positions are invented. The first proposed performer mark makes
the hold unreachable; the second keeps the tip on the rail in the
modeled lock rows. The earlier sample is only halfway into the
contact ramp, not an independent observation of a hand touching it.

## Supply a trace and candidate body marks

- Give 3–80 `trace` rows, each with integer `atMs`, world body
  `pos:[x,y,z]`, `yawDeg` (-1080..1080), and
  `limbs:{role:[root,joint,tip]}` in world metres. Read or author
  these points yourself. The adapter does not know where the
  shoulder, elbow or fingertip is in a live skeleton. Time begins
  at 0, advances by at least 10 ms and ends within 30 seconds.
  A gap larger than `maxGapMs` (20–500, default 180) is
  `inconclusive`, not a pose inferred between the rows.
- Give 1–3 limbs with declared `sourceLengthsM` and target
  `lengthsM`, each two lengths from 0.05–3 m. Source segment
  discrepancies greater than `sourceTolM` (0.0001–0.15,
  default 0.025) block. The source root, measured in the source
  body frame, must stay close to the first sample's root to within
  `sourceRootTolM` (0.001–0.4, default 0.075). Those checks reject
  some inconsistent readings; they do not prove identity,
  read provenance or a person's actual anatomy.
- Supply 1–6 `targetTracks` in preference order, with
  `{id,keys:[[sourceMs,worldBodyPos,yawDeg],...]}`. Each needs
  2–16 keys spanning the source clock, separated by 10 ms or more.
  World pivot and unwrapped yaw interpolate linearly. Use
  positive yaw to rotate local +X toward +Y; enter the intended
  narrow or wide rotation explicitly. Right, forward and up are
  world-aligned when yaw is zero. Each target limb's body-local
  root `offset` (±5 m per axis) rotates with the pivot.
- `timeScale` (0.25–4, default 1) changes duration and reported
  sample-to-sample rates, not which contacts or poses belong to
  each source row. Placed duration may not exceed 60 seconds.
  Reported times are milliseconds, with fractional sample times
  when scaled. Choose source-clock keys before retiming.

## Lock only the contacts you actually want

In free motion, the adapter preserves both source bone directions in
the actor's local yaw frame, then uses the new lengths. A `contact`
is an explicit **world** point plus
`{id,acquireMs,fromMs,toMs,releaseMs}`. Use at most eight disjoint
ordered windows per limb. All four boundaries must be source rows,
and any nonzero acquire or release ramp needs an interior source
sample. A zero-length ramp is an intentional cut, still subject to
the sampled rate check. The hold itself lasts at least 10 ms and is
inclusive at both endpoints. Moveable support is a different tool.

At sampled ramp times, smoothstep blends the tip from free motion
to the authored point. At hold samples, the tip uses the exact point.
The two-link solve chooses the bend side closest to the carried source
bend direction, projected perpendicular to the new root-to-tip line.
If the source bend or transferred side is ambiguous, the tool
rejects rather than guessing; `minBendDeg` (1–40, default 6)
governs both perpendicularity tests.

Each selected track must also fit `flexDeg:[min,max]`
(default [3,165], supported range 0.25–179.75, measured from
straight), `maxJointRateDegPerS` (15–1440, default 450) and
`maxTipSpeedMps` (0.1–20, default 5). Those rates are shortest
bone direction changes in the target body's yaw frame divided by
the sample interval, and world tip endpoint distance divided by
that interval. They are **not** instantaneous velocity limits,
twist measurement or guaranteed smooth motion between samples.

Use `limbRetarget.at(p,sourceMs)` on an exact source row, or
`limbRetarget.track(p,role,firstRow,count)` to export 1–12 modeled
rows at a time. Both need the original successful result in one
invocation. Inspect the first counterexample for each blocked
alternative. For a tool that checks reach continuously between
authored linear keys, use [limb planning](limb-contacts.md) as a
separate model; never pass a sparse solved limb trace off as an
observed take. This transfer cannot check skeleton limits,
surfaces, collisions, ownership, contact forces, rendered
appearance or actual motion in the game.
