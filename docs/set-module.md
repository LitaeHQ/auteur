# Capture a scenic motif and mount it in another set

`setModule` moves selected **authored geometry**, not entities in a game.
For example, save a plinth with its two ornaments as a small payload, then
mount two copies at different orientations in a recipient set. Both copies
are checked in the complete recipient layout, including each other and the
unrelated props already there.

```js
const donor = {
  anchors:{deck:{pos:[10,20,3],yawDeg:90}},
  assets:{
    base:{model:"plinth",source:"model",box:{min:[-.4,-.35,0],max:[.4,.35,1]}},
    vase:{model:"vase",source:"estimate",box:{min:[-.07,-.07,-.1],max:[.07,.07,.45]}}
  },
  props:{
    stand:{asset:"base",anchor:"deck",offset:[0,0,0]},
    urn:{asset:"vase",anchor:"deck",offset:[.1,.1,0],on:"stand"},
    unrelated:{asset:"base",anchor:"deck",offset:[-4,0,0]}
  }
};
const recipient = {
  anchors:{display:{pos:[50,60,2],yawDeg:35}},
  assets:{base:donor.assets.base},
  props:{existing:{asset:"base",anchor:"display",offset:[-4,0,0]}}
};
const c = setModule.capture(donor,{anchor:"deck",roles:["urn"],scope:"stack"});
if (c.state !== "captured") return c.reason;
const m = setModule.mount(c.module,recipient,{mounts:[
  {id:"front",anchor:"display",offset:[-1,0,0]},
  {id:"turn",anchor:"display",offset:[2,0,1],yawDeg:90}
]});
if (m.state !== "mounted") return m;
const output = setLayout.export(m.spec,{anchor:"display",allowEstimates:true});
return {extraCapture:c.scope.added,omitted:c.omitted,copies:m.copies,partCount:output.spec?.parts.length};
```

The example captures the urn and its stand but not the unrelated donor
prop. The recipient retains its original prop, shares the existing stand
stock definition, and gets two pairs: five parts in total. These model names
and dimensions are synthetic.

## Capture only the scope you intend

- Choose a named resolved source anchor and a list of existing `roles`.
  `scope:"exact"` copies exactly the chosen roles and refuses a descendant
  whose support ancestors are missing. `scope:"stack"` captures the
  entire top-level support stack of each named role, including siblings
  and descendants. Added roles appear in `scope.added`; inspect them.
- Use `keepOut` for explicitly selected reserve names. Unselected props
  and masks appear in `omitted`; this doesn't certify removing or moving
  them. A world-fixed source reserve is refused unless you explicitly pass
  `freezeFixed:true`. That opt-in converts it into a motif-relative mask
  that travels with each copy. In the recipient, its pre-existing
  world-fixed reserves stay world-fixed.
- The portable module is a JSON object with one zero-position anchor,
  a resolved local set layout, and an identity hash. Its positions are
  relative to the selected source anchor. A changed module needs a new
  capture. The hash detects stale data during transfer; it is not signed,
  identity attestation or permission. No game handles are included.

## Mount and check before handing off

Supply one to four mounts, each with a distinct ID (up to 12 characters),
recipient `anchor`, and optional `offset:[x,y,z]` and `yawDeg` relative to
that anchor. Role and reserve names are prefixed with the mount ID. Existing
names are not overwritten and overlong combined names are refused. Shared
stock is deduplicated by definition; a conflicting stock name gets a fresh
alias, with the mapping in `stock`.

An exact layout check uses the greater of the source module's and recipient's
clearance values, and verifies that the resolved original poses are
unchanged. Raising this constraint can reject a previously valid tight
recipient arrangement; it is not silently reduced. Copies include their
local reserve masks and are checked against each other. The ordinary
setLayout caps on props, reserves and assets still apply.

`mounted` leaves a plain combined draft. Exporting it describes that
entire authored set, not a way to add to, attach to, replace, or delete an
already loaded set. Estimated stock still needs explicit export consent;
no claims are made about the appearance, runtime model availability or
physical contact. The result says `executed:false`,
`visualConfirmed:null` and `worldClearance:null`.

The portable tests are `node --test tools/tests/set-module.test.mjs`.
