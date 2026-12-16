# Choose a coherent set out of several prop options

A preferred sculpture and a preferred plinth can conflict even when each
fits on its own. Use `setLayout.solve` to choose one option per role while
keeping the aisle, support chain and asset limits. It uses
[setLayout.plan](set-layout.md) to check the actual candidate boxes and
does not start any building or contact the game.

## Give the solver real alternatives

Use the usual `setLayout` anchors, assets, keep-outs and optional fixed
`props`. A choice's `prop` is a complete static prop definition, not an
edit applied to the first option. A lower integer cost is preferable.
These are invented model boxes for planning, not catalog claims.

```js
const model = (model,w,z) => ({
  model, source:"model", box:{min:[-w,-w,0],max:[w,w,z]}
});
const base = {
  anchors:{floor:{pos:[0,0,1]}},
  assets:{wide:model("wide_plinth",0.9,1), narrow:model("narrow_plinth",0.3,.7),
    urn:model("display_urn",.5,.7), replica:model("replica_urn",.5,.7)},
  clearanceM:.1,
  keepOut:{aisle:{pos:[0,2,1],box:{min:[-.7,-.5,0],max:[.7,.5,2]}}}
};
const prop = (asset,on) => ({
  asset, anchor:"floor", offset:[0,0,0], ...(on ? {on,insetM:.1} : {})
});
const r = setLayout.solve(base,{
  choices:{
    stand:[
      {id:"lightweight",prop:prop("narrow")},
      {id:"stable_box",prop:prop("wide"),cost:2}
    ],
    feature:[
      {id:"original",prop:prop("urn","stand")},
      {id:"substitute",prop:prop("replica","stand"),cost:1}
    ]
  },
  inventory:{urn:0}
});
return {state:r.state,selection:r.selection,proof:r.proof};
```

The cheaper stand can't contain the vessel's box and inset. The original
urn isn't available under the supplied count limit. A complete answer
uses the wider plinth and the replica. The stock limit is your constraint,
not a verified count of game assets.

- Use 1–8 named choice roles, each with 1–6 options, and up to 16 fixed
  props. Names for fixed props and choice roles cannot overlap, even in
  a different case. Costs are whole numbers 0–10,000 (default zero).
- An optional `inventory` counts exact asset IDs, including fixed props.
  Omit a model's count for no stated limit. Use a single asset ID for all
  options meant to share one inventory limit.
- Every option for a supported role must keep the same `on` support role;
  other geometry and asset choices can differ. The support graph must be
  acyclic. Use distinct solve drafts if you want to compare two different
  support graphs. A support check models box containment and inset, not
  strength, balance, gravity or attachment. Fixed props can't depend on
  a not-yet-selected role.
- Search assigns supports before their dependents and checks every
  partial set using the normal layout geometry. Adding more props can't
  repair a conflict between already fixed poses. Cost pruning uses only
  a lower bound from the cheapest remaining options. Across equal total
  costs the first visited solution wins deterministically.

## Use the answer without building it

`planned` means the cheapest modeled combination was proved among your
finite choices. `blocked` means the fixed layout or finite domain couldn't
satisfy the model. `partial` returns the best full fit found before the
budget, without claiming optimality. `budget_exhausted` means the search
ran out of work **before** finding any full fit, not that none exists.
`maxChecks` caps partial-layout search checks (default 512, range
1–2048); initial schema checks are listed separately. The first rejected
branch is a useful diagnostic, not a diagnosis of every alternative.

Once a complete `r.spec` exists:

```js
const shifted = setLayout.rebase(r.spec,{
  anchor:"floor", at:[30,40,4], yawDeg:90, worldKeepOut:{}
});
if (!shifted.plan.ok) return shifted.plan.conflicts;
return setLayout.export(shifted.spec,{anchor:"floor",name:"gallery"});
```

The explicit empty `worldKeepOut` drops the old site's reservations.
Supply the actual new site's keep-outs instead when known. A reservation
attached to a stage anchor moves with it. Run the calls together or save
full observations; a large displayed spec can be rounded or cut by the
MCP output limit. Recheck a copied spec. Estimated and placeholder assets
still follow the ordinary export rules. The result is a draft input, not
world clearance, asset existence, rendering or permission to build.

`node --test tools/tests/set-layout-solver.test.mjs` includes an exhaustive
small-case comparator, conflicting supports and inventory, an independently
blocked destination, and the actual disconnected MCP solve-to-rebase-to-
export path with zero addon requests.
