# Rehearse an exploded assembly

Use `breakdown.plan` to decide how pieces of a fictional set can move
apart for an exploded view, or back together for an assembly shot.
Starting from an authored [set layout](set-layout.md), it moves just
one upright supplied box at a time. A plinth must stay under its
supported sculpture until the sculpture is lifted away. A box already
taken out of the set still occupies its new parking mark and can block
another route.

This synthetic sculpture uses an authored top-support relationship:

```js
const box = (min,max) => ({source:"placeholder",box:{min,max}});
const layout = {
  anchors:{deck:{pos:[0,0,0]}},
  assets:{
    base:box([-.8,-.8,0],[.8,.8,1]),
    top:box([-.3,-.25,0],[.3,.25,.35]),
  },
  props:{
    plinth:{asset:"base",anchor:"deck",offset:[0,0,0]},
    crown:{asset:"top",anchor:"deck",offset:[0,0,0],on:"plinth"},
  },
};
const p = breakdown.plan({layout,anchor:"deck",moves:{
  plinth:[{park:[-3,0,0]}],crown:[{park:[3,0,1.3]}],
}});
if (p.state !== "planned") return p;
return {order:p.steps, halfway:breakdown.at(p,p.durationS/2)};
```

The crown lifts vertically at fixed yaw without sliding along or through
the top of the plinth. Only then can it route to its park; after that
the plinth goes the other way. Supply a wall, different park candidates,
or a different anchor to find a different credible staging. Nothing
builds or moves these props in the game.

## Give alternate routes and park positions

- Give an ordinary `layout` with 1–12 scenery props. Bounds are taken
  from its resolved marks, **already scaled once** around the true
  model pivots. Each supplied keep-out stays in its authored
  stage-relative or world-fixed position. Together there can be up to
  16 obstacles per moving part. Placeholder or guessed bounds stay
  whatever the caller supplied; they are not actual shapes.
- Name the subset of 1–6 props you want to move. Each `moves[part]`
  has 1–3 candidate paths, each with a required `park:[r,f,u]`,
  optional ordered `via:[...]` (up to four), and optional
  `parkYawDeg`. These offsets are **pivots** in the specified layout
  `anchor` frame, not floor marks. An omitted `parkYawDeg` keeps the
  original world heading. Stage-relative `yawsDeg` allows up to six
  extra headings; omit it to try quarter turns around the initial
  heading. Use `yawsDeg:[]` to try no extra headings. Modes translate
  at constant yaw and turn in place at authored marks. No banking.
- Direct top supports are modeled by `on` in the layout. Parent
  parts wait for all their modeled children, including children not
  selected to move. The one authorized exception for a supporting box
  applies only to the exact face contact at the start of the straight
  upward release (`liftM`, default .12 m). All other boxes, including
  overhead obstacles, are checked during the whole lift. The parent
  becomes an ordinary obstacle for travel. The lift must exceed
  `clearanceM` (default .03 m) by at least 5 mm.
- For each path, [maneuver](prop-maneuver.md) checks fixed-yaw
  translations continuously through their interior and proves turns
  with conservative rotation enclosures. There is no assumption that
  endpoints alone establish a route. Fixed and parked boxes are both
  included. The specified rate caps price the modeled time
  (`speedMps`, `turnDegSec`), not dynamics or acceleration.

## Read the proof and replay the reverse

- **`planned`:** all moved roles have continuous, collision-screened
  geometry routes in the model. `steps` lists the chosen candidate
  index, times, park poses and separate vertical-release duration.
  `fastestProved` concerns only the supplied finite search; it stays
  false if any turn or route budget leaves a potentially faster choice
  unproved.
- **`blocked`:** no complete breakdown exists in the supplied search
  and model, or the initial set layout is already invalid. Inspect
  the diagnostic examples for a supported child not in the move list,
  a rejected release, or a proposed park blocking a later route.
- **`unresolved`:** a turn enclosure or search budget prevents a
  conclusion. Reduce the candidate set, adjust obstacles, or raise
  `routeBudget` (max 240 candidate paths) / `turnBudget` (max 1,200
  interval checks per maneuver). Missing proof does not make an opaque
  or obstructed path acceptable.

Keep the original plan. Call `breakdown.at(p, atS, {reverse:true})`
to scrub the exact opposite movement sequence, starting from the parked
view and finishing with the original authored layout. This is a geometric
reverse, not a reconstruction that can recover dropped props or state.

For an offline [proxy playblast](proxy-playblast.md), use one result's
`boxes` as the base geometry, and supply just the pose for each boxed
part at each requested time:

```js
const boxes = breakdown.at(p,0,{reverse:true}).boxes;
const frames = [0,p.durationS/2,p.durationS].map(atS=>({
  atS, poses:Object.fromEntries(Object.entries(breakdown.at(p,atS,{reverse:true}).boxes)
    .map(([id,b])=>[id,{pos:b.pos,rotDeg:b.rotDeg}]))
}));
return playblast.sheet({boxes,frames,view:{pos:[0,-10,5],target:[0,0,1],fov:48}});
```

Nothing establishes physical assembly, attachment, stable parks,
fasteners, the ability to lift an object, reaction from the actual
world, runtime control, cleanup, or real footage. A support here is
only the supplied box geometry; a park may be floating.

`node --test tools/tests/assembly-breakdown.test.mjs` covers the
order/park counterexample, roof clearance during release, rotate-to-fit,
same-geometry reverse, and a real disconnected MCP attachment of an
offline proxy contact sheet with zero game traffic.
