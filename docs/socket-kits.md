# Build a draft set from matching sockets

Use `kit.plan` when you know where two prop parts should meet, but don't
want to calculate every model pivot yourself. A kit positions the actual
supplied box envelopes using named sockets. If several models or scales
could fill a role, the solver tries the combinations, checks every closing
seam and sends the resulting solids through [`setLayout.plan`](set-layout.md).

This fictional four-corner arrangement leaves an open gap between pieces.
Each next corner is derived from the one already placed. A cheaper variant
with a longer socket cannot close the final seam, even though its first
link looks right.

```js
const corner = {
  model:"corner_model", source:"model",
  box:{min:[-.2,-.2,0],max:[.2,.2,1.6]},
  sockets:{
    arrival:{offset:[-.2,0,.75],yawDeg:90,profile:"wall"},
    exit:{offset:[0,.2,.75],yawDeg:0,profile:"wall"},
  },
};
const long = {...corner,sockets:{...corner.sockets,
  arrival:{...corner.sockets.arrival,offset:[-.4,0,.75]}}};
const link = (a,b) => ({ends:[[a,"exit"],[b,"arrival"]],gapM:1});
const p = kit.plan({
  anchor:{pos:[0,0,1]}, root:"a", assets:{corner,long},
  roles:{
    a:[{asset:"corner"}], b:[{asset:"corner"}], c:[{asset:"corner"}],
    d:[{asset:"long"},{asset:"corner",cost:2}],
  },
  links:[link("a","b"),link("b","c"),link("c","d"),link("d","a")],
});
if (!p.spec) return p;
return {chosen:p.selection,closingLinks:p.joints.filter(j=>j.check==="loop"),
  draft:setLayout.export(p.spec,{anchor:"kit_origin",name:"courtyard"})};
```

These example models and sockets are authored numbers, not data verified
against the game. `draft.spec` is separate prefab input, not a build receipt
or permission.

## Author the kit

- Supply 2–8 roles and 1–12 assets. Each asset has an ordinary layout
  `model/source/label/box` description with **unscaled** bounds, plus
  1–6 sockets. Each socket is `{offset,yawDeg,profile,sizeM?}`. Its
  offset is local `[right,forward,up]` in metres from the model pivot.
  Its yaw points **out of the connector**; yaw zero faces the model's
  forward axis. Only upright rotation about Z is supported.
- Both ends must have the same supplied profile. For dimensional
  matching, give `sizeM:[width,height]` on both sockets. Dimensions and
  offsets follow the candidate part's uniform scale. Width and height
  are compared after scaling, within `profileTolM`. If both sizes are
  absent, the profile match is a label, not a dimensional check.
- Give 1–6 part choices per role using `{asset,scale?,cost?}`. Root is
  staged at the supplied anchor, and each other role must link back to
  it. A socket can connect once. A `gapM` of zero means sockets at the
  same point with opposite facing. Positive gap is outward along the
  connector axis. Use part variants, not inferred pitch or roll, for
  handed transitions or corners.
- Links used to place the parts are marked `tree`; other links are
  marked `loop`. Loop checks must independently close to
  `toleranceM` (0.02 m default) and `toleranceDeg` (2° default).
  The plan doesn't nudge all the parts into a compromise or ignore the
  last seam. Even an aligned seam does not exempt two whole boxes from
  clearance. Interlocking or irregular solids can overrun conservative
  box proxies and be rejected.
- Optional `inventory` counts exact asset IDs, and `keepOut` uses normal
  layout boxes. For an anchored keep-out use the only plan anchor,
  `kit_origin`. `clearanceM` applies to model proxies as usual. This is
  geometry only, not a test of material strength or part support.

## Read the result before handing it on

`planned` means a least-cost complete combination was found in the
supplied finite choices. `partial` gives a complete checked layout,
but the search budget was reached before optimality was established.
`blocked` means no modeled option passed; `unresolved` means the search
budget ran out before finding any complete layout. The first rejection
is an example; counts separate stock, missing sockets, incompatibility,
closure and solid geometry. Exact asset stock and socket shape in the
game were not checked.

The model can be shifted with `setLayout.rebase` and independently
inspected with plan views or proxy previews. The draft does not attach
any part physically, ensure a stable base, move existing props or
prove the frame looks right. Use separate authorized operations and
readback to establish what is actually staged.

Run `node --test tools/tests/socket-kits.test.mjs` for the closed loop,
rotated frame, reused sockets and disconnected graphs, scaled profile, invalid geometry,
inventory and search-budget cases, plus a real disconnected MCP
socket-to-prefab-draft run with zero addon requests.
