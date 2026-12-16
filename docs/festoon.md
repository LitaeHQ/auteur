# Design a hanging row of lanterns, signs or decor

`festoon.plan` lays out static decoration marks along an **authored cable
curve** between two supplied supports. That gives a row spaced by metres of
cable, even when it sags and one support is higher. It can revise spacing to
keep a decoration away from a protected podium, reject a cable that would
cross a narrow obstruction between preview points, and export the final
scenery pivots. It does not create, attach, light, animate or load anything.

This draft is an invented scene. The artwork box is unscaled and the socket
is deliberately offset from the model pivot.

```js
const p = festoon.plan({
  anchors:{arch:[0,0,4],tower:[8,2,4.5]},
  assets:{lantern:{model:"lantern_model",source:"model",
    box:{min:[-.18,-.18,-.34],max:[.18,.18,.04]},socket:[.11,-.06,.04]}},
  spans:[{id:"market",from:"arch",to:"tower",slackM:.45,hang:{
    counts:[5,4], preferredCount:5, preferredSpacingM:1.6,
    pattern:[{asset:"lantern",dropM:.18,yaw:"across",yawOffsetDeg:15}],
  }}],
  floorZ:0,
});
if (p.state !== "planned") return {reason:p.reason,diagnostics:p.diagnostics};
return {curve:p.spans,marks:p.marks,
  draft:setLayout.export(p.spec,{anchor:"festoonOrigin",name:"market-row"})};
```

This exports only the lantern pivots, headings and scales. There is no cable,
mount, electrical operation, constraint or physical attachment in the prefab
input. An export also needs the normal separate model checks and realization
safeguards. Output from an estimated box needs explicit estimate acceptance
in `setLayout.export`; the planner does not grant that acceptance.

## Describe a row

- Give 2–12 named **world XYZ supports**. Give 1–6 named spans, each with a
  `from` and `to` support and either `lengthM` or `slackM`, never both.
  `lengthM` is total length; `slackM` is extra cable beyond the straight
  3D distance (default .30 m). The horizontal run must be .25–160 m and
  direct separation at most 200 m. Cable length may not exceed 1.8× direct
  separation. Zero slack is a straight span (near numerical equality also
  uses that limit). `radiusM` defaults to .024 m. The low point may lie at
  an endpoint on a steep span. Reversing the supports reverses arc distance,
  the pattern order and its default heading.
- Give 1–12 named `assets`, each with a precise model name/hash, `source`
  `"model"` or `"estimate"`, and positive unscaled local `box` bounds. A
  `socket` is a point on the top face, or defaults to its centre. Fixtures
  stay upright: `"along"` points local +Y toward the second support and
  `"across"` adds 90°; `yawOffsetDeg` adds a separate twist. A uniform
  `scale` applies about the actual pivot, then the socket is aligned **below**
  its cable mark by `dropM` (default .18 m). A modeled socket is not a game
  bone, a spatial contact read, or engineering information about the object.
- Omit `hang` for a bare authored cable. Otherwise supply 1–4 entries in
  `pattern` and optionally `counts` (up to six distinct candidates between
  1 and 12; default `[3,4,5]`). `preferredCount` defaults to the largest
  requested count and must be one of them. `spacingM:[min,max]` (default
  `[.55,5]`) is uniform arc spacing between neighbors, not XY spacing.
  `preferredSpacingM` defaults to 1.6. `edgeM:[start,end]` reserves arc
  setbacks from each support (default `[.45,.45]`). `shiftsM` (default
  `[0,-.25,.25]`) tries moving the center of the whole row from the usable
  midpoint. A single decoration has no neighbor spacing. Each count and
  shift tries the achievable preferred spacing and bounded alternatives;
  the complete result favors requested counts, preferred spacing and small
  shifts while respecting `maxProps` (default 24, maximum 32).

## Space the design and check it separately

`floorZ` optionally supplies a **flat reference level**. `floorGapM` defaults
to .12 m. The analytic cable minimum, minus cable radius, and every fixture's
pitched-free box bottom must stay above this buffer. This is not a terrain
query. `keepOut` accepts up to 12 oriented world boxes `{pos,yawDeg?,box}`.
A cable's horizontal projection is a line. Intersect that line with the
protected box inflated by its radius and `cableClearanceM` (default .035 m),
then check the exact extrema of its height over that interval. Narrow boxes
cannot fall between coarse preview chords. Inflating each local axis is
conservative and can reject some marginally clear round-cable poses.

All modeled cables are checked against the selected fixture boxes, and
vertical hanger lines against supplied keep-outs and other selected props.
The hanger's own top-socket endpoint is intentional. Fixture boxes also go
through `setLayout.plan` with `clearanceM` (default .035) for independent
world keep-out and prop/prop geometry checks. `diagnostics` distinguishes
an intersecting cable, floor violation, a colliding fixture, an obstructed
hanger, unusable spacing and a part or search budget. Search stops after
`maxChecks` candidate attempts (default 500); `searchTruncated` means the
returned complete candidate is not necessarily best, or that a blocked
result may have untried layouts. It is not a guarantee of buildability.

## Preview the curve without pretending it exists

```js
// Keep the original result p in the same MCP run.
const rows = festoon.sample(p,"market",[0,p.spans[0].lowArcM,p.spans[0].lengthM]);
const cable = festoon.proxies(p,"market",{chords:5});
return {rows, cable};
```

`sample` uses metres along the analytic curve. `proxies` makes 2–10 straight
box chords, with a bound on centerline interpolation error based on curve
curvature. These fit [`playblast.sheet`](proxy-playblast.md) along with
converted `setLayout` fixture boxes, up to 12 combined boxes. The true model
curve remains the input to clearance checks, not the chord approximation. A
bare authored cable can be previewed even though its `spec` is null. A dense
report may need a small result projection or `observations.open` rather
than returning the full report.

The modeled shape is not a physical forecast: no support strength, loaded
sag, elasticity, wind, motion, rigging, cable–cable separation, actual world
geometry or visual result is established. `loadVerdict`, `worldClearance`
and `visualConfirmed` are all null. Use the same-run plan precisely or
replan from original authored inputs at another site.

`node --test tools/tests/festoon.test.mjs` includes independent numerical
arc integration and a narrow rotated keep-out, plus a real disconnected MCP
export and depth-proxy preview. The proxy never substitutes for game footage.
