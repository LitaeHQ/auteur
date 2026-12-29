
# Compare reusable set drafts without discarding trusted offline work

Use `setPortfolio` to compare several [SetJourney](set-journey.md)
drafts against one supplied scenery survey. It locates the common
motif, checks each case in its own bounded stage area, and shows the
consequences of two agreeing replacement rows. A changed survey
does not force every earlier draft to be rebuilt, and an unchanged
file is never a substitute for rechecking a case whose input changed.

In this invented comparison there are two display areas. An unrelated
prop starts outside both. Two supplied replacement poses agree that it
has moved into the first area's suggested correction. The first area's
north repair becomes blocked and the offered south repair succeeds.
The second case retains the exact same placement JSON and proxy GLB.

```js
const box={min:[-.08,-.08,0],max:[.08,.08,.28]};
const reference={
  anchors:{deck:{pos:[0,0,0]}},
  assets:{stone:{model:"ceramic",source:"model",box}},
  props:{
    a:{asset:"stone",anchor:"deck",offset:[-3,-2,0]},
    b:{asset:"stone",anchor:"deck",offset:[-1.6,-2,0]},
    c:{asset:"stone",anchor:"deck",offset:[-3,-1,0]},
    seal:{asset:"stone",anchor:"deck",offset:[-1.55,-.9,.2]}
  }
};
const moved={id:"extra",model:"other",box,pos:[-.52,4,0],yawDeg:0,scale:1};
const survey={sample:"invented-arrival",rows:[
  ...Object.entries(reference.props).map(([id,q])=>({
    id,model:"ceramic",box,pos:q.offset,yawDeg:0,scale:1
  })),moved
]};
function authored(y,name,preference){
  return {
    preference,
    author:{name,anchor:"floor",layout:{
      anchors:{floor:{pos:[0,0,0]}},
      assets:{stand:{model:"plinth",source:"model",
        box:{min:[-.2,-.55,0],max:[.2,.55,.8]}}},
      props:{stand:{asset:"stand",anchor:"floor",offset:[-.52,y+.85,0]}},
      clearanceM:.025
    }},
    space:{
      floor:{min:[-4,y-3],max:[4,y+3]},
      walls:{wall:{min:[-.1,y-3],max:[.1,y+3],along:"y"}},
      portals:{pass:{wall:"wall",span:[y+.4,y+1.3]}},fixedKeepOut:{}
    },
    travel:{from:[-3,y],to:[3,y],
      envelope:{widthM:.5,lengthM:.5,heightM:1.75},offer:["pass"]},
    repairs:[{id:"north",moves:{stand:[0,1.05]}},{id:"south",moves:{stand:[0,-1.05]}}]
  };
}
const b={
  location:{reference,brief:{anchor:"deck",fit:["a","b","c"],witness:["seal"]},survey},
  cases:{amber:authored(0,"Amber",0),blue:authored(8,"Blue",5)}
};
const old=setPortfolio.plan(b);
const stamp=setPortfolio.stamp(old,"extra");
const next=setPortfolio.remeasure(old,{batch:"rehearsal-B",rows:[{
  id:"extra",expectSha256:stamp.sha256,
  primary:{sample:"invented-B1",row:{...moved,pos:[-.52,1.9,0]}},
  witness:{sample:"invented-B2",row:{...moved,pos:[-.52,1.903,0]}}
}]});
const b2=setPortfolio.handoff(next,"blue");
const replay=setJourney.check(setPortfolio.scope(next,"amber"),setPortfolio.handoff(next,"amber"));
return {reused:next.reused,replayed:next.replayed,
  repairs:next.variants.map(x=>[x.id,x.repair]),
  unchanged:setPortfolio.handoff(old,"blue").sha256===b2.sha256,
  checked:replay.state,runtime:next.runtime};
```

The two named readings above are deliberately synthetic values, not
capture evidence.

## Keep the global test and the local scope separate

- The common `location:{reference,brief,survey}` follows
  [SetLocate](set-locate.md) and can contain up to 64 supplied rows.
  A unique global fit with a held-out role is required **before**
  choosing a case or omitting any occupancy. Every row sharing a
  fitting or withheld motif model is always retained in every
  case. A second accepted match elsewhere therefore blocks the
  comparison rather than disappearing behind a room filter.
- Cases supply `{author,space,travel,repairs?,preference?}` using
  the ordinary SetJourney contract. Each room uses the global
  located datum. The only other rows omitted from a case lie
  wholly outside its floor rectangle expanded by authored
  clearance, using the envelope of their supplied primary and
  latest withheld footprints. All retained occupancy participates in
  the normal SetJourney check. If a necessary row set exceeds
  SetJourney's 12-row cap the case is inconclusive, not cleared.
- Checked packages compare the number of additional openings,
  summed authored repair movement, exact route length and modeled
  minimum layout gap. That is also the default ranking order,
  followed by a lower supplied integer `preference` and name
  order. Optional `policy:{requirePrefab,maxRouteM,minGapM}`
  sets eligibility gates. A checked proxy may be ineligible,
  and a modeled gap is not a measured live clearance.
- `setPortfolio.stamp` gives the exact current row digest and
  prior sample labels. A replacement packet names the earlier
  digest and supplies `primary:{sample,row}` and
  `witness:{sample,row}` for the same row ID and model.
  `witnessLimits` sets allowable `positionM` (.035 m),
  `yawDeg` (3°), `scale` (.025), and `boxM` (.018 m)
  differences. Labels must be distinct and unused for that row.
  This checking does not prove that the declared samples came
  from distinct acquisitions or a real scene.
- A valid replacement takes the provided primary row as exact
  **model input**. The second row gates agreement and can retain
  a close occupant in scope, but it does not turn the route
  proof into a certificate over every position between readings.
  Replacements are atomic validation of known rows only. Adding
  rows or changing model identity needs a new full supplied survey.
  Impossible global registration after accepted changes releases
  no new case packages. It does not erase the old comparison.
- A case whose scoped brief is unchanged retains the exact JSON
  and GLB; an affected case reruns its entire SetJourney repair
  search, not just its formerly selected repair. `deltas` names
  affected cases, prior/new repairs and occupancy changes.
  The deterministic case scope digest is separate from the
  global survey sample label.

## Give the next agent enough to replay

`setPortfolio.scope` returns the exact retained source brief for
one checked case. `setPortfolio.handoff` returns its
`auteur.set-placement/1` package. A next agent can run those through
`setJourney.check` without any omitted survey rows or a live world.
Hashes compare package contents, not authenticity.

For portable local files, save the original portfolio brief and
optionally one paired replacement packet in JSON:

```sh
node tools/export/export-set-portfolio.mjs portfolio.json new-comparison
node tools/export/export-set-portfolio.mjs portfolio.json revised-comparison replacement.json
node tools/export/export-set-journey.mjs check revised-comparison/blue.brief.json revised-comparison/blue.placement.json
```

The exporter writes the scoped `case.brief.json`, exact
`case.placement.json` and editable `case.glb` for geometrically
checked cases (not for cases with no checked draft). `manifest.json`
records eligibility, reused/replayed states, supplied row stamps and
file hashes. It writes only to a new directory. Rerunning from these
same input files is deterministic; nothing contacts a game.

There is no observed support, identity, live passage, capture,
execution, cleanup, permission or release readiness. Runtime remains
blocked. `node --test tools/tests/set-portfolio.test.mjs` includes
single- and dual-scope invalidation, global ambiguity, independent
standalone package replay, byte-identical exported reuse and the real
disconnected MCP workflow.
