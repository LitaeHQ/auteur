# Lay out a static set before building it

Use `setLayout` for scenery: display props, plinths, partitions and deliberate
empty space. Use [blocking](blocking.md) for actors and timed tools for
a changing scene. All three calls here are read-only and can run with the
game closed. The numbers below are a synthetic studio, not spawn coordinates.

```js
const spec = {
  anchors: {
    floor: { pos:[10,20,1], yawDeg:90 },
    showcase: { from:"floor", offset:[2,3,0], yawDeg:30 },
    entrance: { from:"floor", offset:[-3,1,0] }
  },
  assets: {
    plinth: {model:"your_plinth_model", source:"model",
      box:{min:[-0.8,-0.6,-0.1],max:[0.8,0.6,1.1]}},
    vase: {model:"your_vase_model",source:"estimate",
      box:{min:[-0.15,-0.15,-0.05],max:[0.15,0.15,0.4]}},
    backdrop: {source:"placeholder",label:"Backlit paper screen",
      box:{min:[-1,-0.05,0],max:[1,0.05,2.1]}}
  },
  props: {
    base:{asset:"plinth",anchor:"showcase",offset:[0,0,0],scale:1.3},
    urn:{asset:"vase",anchor:"showcase",offset:[0.2,0.1,0],on:"base",insetM:0.1},
    screen:{asset:"backdrop",anchor:"entrance",offset:[0,-2,0]}
  },
  keepOut: {
    passage:{anchor:"floor",offset:[0,0,0],box:{min:[-0.5,-1,0],max:[0.5,1,2.2]}}
  },
  clearanceM:0.15
};
const r = setLayout.plan(spec);
return {state:r.state, marks:r.marks, conflicts:r.conflicts};
```

- Define up to 8 anchors, 32 assets, 32 props and 24 keep-outs. A world
  anchor gives `pos`, or a relative anchor gives `from` and `offset`.
  Offsets are **right, forward, up** in the referenced frame; yaw in degrees
  turns left from north (+Y). Object offsets are relative to their anchor,
  not to the previous object. No pitch, roll, stretch or reflection.
- Boxes use min/max **in model-local metres relative to the pivot**, not world
  AABBs. The pivot need not be centred. Use unscaled local min/max from a
  `spatial.box(obj)` snapshot (no scale option), or supply the numbers yourself.
  A box already scaled by `spatial.box(obj,{scale})` is refused; each prop's
  explicit uniform `scale` is applied once, about the pivot, from 0.01 to 20
  (2 to 5 are proven in the game, 10 and 20 were tried once).
  Source `model` means the caller supplied model dimensions; it is **not**
  a verification that a model exists. Source `estimate` flags a modeled
  prop with guessed bounds. A `placeholder` is a shape with no model.
- `on:"base"` aligns the child's bottom to the base's top after scale. Keep
  the child's local Z offset zero. XY still follows the chosen anchor.
  All corners of the child's footprint must fit inside the rotated base
  by `insetM` (default 0). That one top contact is exempt from clearance;
  it can't exempt other props. No gravity, load, surface or balance test.
- A keep-out with `anchor` + `offset` follows the set. One with `pos` is
  fixed in the world. The checks concern the supplied upright rectangular
  solids. A diagonal or vertical separation counts, unlike overlapping
  top-down AABBs. Negative gap is overlap depth along a separating axis;
  `shortM` is how far a pair falls short. `minGapM` excludes deliberate
  support contacts. All conflicts count, even when only the 12 largest
  are printed (support first). A placeholder reserves space too.
- Use `r.marks[name].box` as supplied geometry for `coverage.edit`,
  `dolly.plan` or `sightlines.compare`. Its bounds already include scale.
  Don't run that box through another scale operation. A plan never claims
  to have seen the object, light, glass, clip, room or usable walkway.

## Transfer the same set to a different stage

```js
const r = setLayout.rebase(spec,{anchor:"showcase", at:[30,90,4], yawDeg:5});
if (!r.plan.ok) return r.plan.conflicts;
return {spec:r.spec, anchor:r.plan.anchors.showcase};
```

The chosen anchor is the one whose world pose changes to `at/yawDeg`. All
other anchors co-move, even if they had independent world origins. Relative
keep-outs co-move too. **World-fixed** keep-outs must instead be replaced
with `worldKeepOut:{name:{pos,yawDeg?,box}, ...}`; explicitly pass `{}` only
when no such constraints are being supplied at the destination. The returned
plain `spec` holds no entity handles or carryover claims about clearance.

## Export a prefab input, without starting a build

```js
const out = setLayout.export(spec,{anchor:"floor",name:"gallery",
  omitPlaceholders:true,allowEstimates:true});
return out;  // out.spec, if ready, is the input to prefab.build
```

Choose the root anchor, or the first named anchor by default. Export always
rechecks the whole authored arrangement, including omission geometry. It
rejects geometry conflicts, estimates without opt-in, placeholders without
explicit omission, and modeled props resting on omitted placeholders. A
ready export lists what won't be built. It uses one invisible fixed root,
with every prop's offset and yaw expressed in its frame. Designed contacts
are only the arrangement: the vase does **not** attach to the plinth.
Assets can still fail to stream, attach, scale or look right in the game.
Check the assembly report and fresh pictures separately if you later build it.

Offline checks: `node --test tools/tests/set-layout.test.mjs` uses real MCP
for the new calls and a synthetic addon reply to check the existing prefab
input boundary. Live model, support, path and appearance validation remain
open.

## Is the real set on its marks?

A hold check proves an object stayed where it **started**, not where it was
supposed to be. Use `setLayout.check` on the original (or originally rebased)
layout. Do not shift the spec to match the observed object. This call does
not fetch a game state or search by approximate location.

```js
// A synthetic evidence packet, NOT a report about a real object.
// Use the assembly's retained object ID and handle for the expected binding,
// and independently recorded pose, model box and hit for the observation.
const example = {
  anchors:{deck:{pos:[10,20,1]}},
  assets:{base:{model:"ceramic_pedestal",source:"model",
    box:{min:[-0.5,-0.5,0],max:[0.5,0.5,0.75]}}},
  props:{pedestal:{asset:"base",anchor:"deck",offset:[0,0,0]}}
};
return setLayout.check(example, {
  bindings:{session:"fixture",roles:{pedestal:{id:"obj:8",handle:"0xC:0x9"}}},
  observation:{session:"fixture",sample:"start-1",rows:[{
    id:"obj:8",handle:"0xC:0x9",kind:"object",model:"ceramic_pedestal",exists:true,
    pos:[10,20,1],rotDeg:[0,0,0],
    baseBox:{model:"ceramic_pedestal",min:[-0.5,-0.5,0],max:[0.5,0.5,0.75]},
    scaleEvidence:{method:"collision-top",sample:"start-1",hit:"0xC:0x9",point:[10,20,1.75]}
  }]}
});
```

- Bind actual identities first. The modeled role's handle, ledger object ID
  and model must match its snapshot row. Names, similar silhouettes, matching
  model only and nearest objects are not identity. Read the actual world
  pivot and rotation in degrees, not the command you sent. Ambiguous or
  missing rows cannot pass; an explicit different identity or a confirmed
  disappearance contradicts the supplied binding.
- `baseBox` must be the observed object's unscaled model-local bounds.
  Compare to the planned asset, not the planned **scaled** box.
  `scaleEvidence` is a same-sample observation of a true top collision hit
  on that handle, supplied as a world XYZ point. The check divides the
  height above the measured pivot by the unscaled model top, and checks
  the hit falls within the resulting footprint. It is a proxy for **uniform
  collision scale**, not mesh appearance. A requested scale number,
  `spatial.box(obj,{scale})` estimate, stale hit, absent collision, hit on a
  neighbour, appreciably tilted object or model with top less than 20 cm
  above its pivot cannot establish scale. Omit missing evidence rather than
  filling it in with plan values.
- Measured-solid analysis checks the top-contact gap and footprint inset
  relative to the **observed** support. It also checks clearances to other
  measured solids and the declared keep-outs. This says nothing about
  weight, friction, geometry outside the supplied set, or whether the props
  look like they touch. Placeholders remain explicitly excluded and cannot
  serve as observed supports. A held but displaced group can preserve its
  internal contacts and still contradict its world marks.
- `sampled` means the supplied snapshot matches the modeled layout and
  checked geometry; `contradicted` reports a specific disagreement;
  `inconclusive` withholds an answer where evidence is missing. `roles`
  lists individual mark, bounds, scale and support results. `mismatches`
  and `uncertain` count individual checks; `observedConflicts` is the
  separate clearance result. `start` / `limit` page role rows, not which
  roles count. All model roles must pass, not just those on the first page.
  A blocked authored layout cannot become `sampled`.
- Session/sample labels and all measurements are caller-supplied. Keep each
  packet to one observation of the same stable set; changing a label does
  not make a stale report fresh. `runtimeTrusted` is always false, and
  `visualConfirmed` and `worldClearance` are null. Combine a genuine
  independent snapshot with a timed hold check and fresh footage to answer
  whether a shot worked. This check doesn't modify the game.

`node --test tools/tests/set-layout-readback.test.mjs` includes the
held-but-2-metres-off case in real offline MCP.

## Rehearse a scoped owned set without running a take

`setLayout.rehearse(spec,{anchor,name})` limits the draft to one to three
modeled objects plus its own anchor, with no inherited entity or environment
edits. It refuses placeholders, estimated bounds, a blocked layout, and
props whose model top is less than 20 cm above the pivot (no meaningful
collision-top scale proxy). It pins the exact draft; it makes unit scale
explicit too because the prefab receipt only probes a scale it was asked for.
The `draft` is for inspection. **`execution` stays `blocked`**, even if the
static layout has no problems.

Why this isn't an unattended `take`: `prefab.build` can fail or time out after
starting to make parts, and the public wrapper does not retain per-object
receipts on that failure. Parts get final assembly tags only once the build
settles. A name match or nearby ledger difference cannot reconstruct fresh
ownership. `assembly.delete` removes its assembly record before its
absence check finishes; a partial deletion can leave no retryable assembly
record. A guarded take needs a recoverable, operation-scoped receipt as each
object is created, including interrupted requests, and identity-checked
teardown with a retry record until absence is established. This module
does not bypass those requirements with wider deletion.

### Audit a separate, independently recorded rehearsal

```js
// All four evidence packets must come from separate observations of one take.
// This checks supplied data only; it does not call prefab.build or delete.
const r = setLayout.rehearse(spec, {anchor:"floor",name:"studio"});
return setLayout.auditTake(r, {before,build,staged,after});
```

| Packet | Required evidence |
| --- | --- |
| `before` | `{session,atMs,complete:true,basis:"whole-ledger-including-gone",rows:[{id,handle},…]}`. The ledger snapshot precedes the request and covers existing and already gone identities, not just nearby or live entities. |
| `build` | `{session,atMs,assembly,name,root,state,ofParts,made,attached,parts}`. Keep the actual prefab reply including each part's name, parent, kind, model, handle, ID, made/existence, attachment, and scale readback. The anchor must be the new root from this same receipt, not a pre-existing root. The root's hidden and noncolliding settings must read back; freeze has no getter. |
| `staged` | `{session,atMs,sample,rows}` of the root and every part, independently read **after** the build. Each row has the corresponding ID/handle and actual model, `owner:"auteur"`, `source:"assembly"`, and exact assembly/root/part tags. Give the independently read attachment parent (`attachedTo`, an ID or handle), object mark, unscaled model box and collision-top observation as above. The anchor's absolute pivot, yaw, visibility and unattached state are also checked. |
| `after` | `{session,atMs,sample,rows:[{id,handle,exists:false},…]}`, with a new sample ID, explicitly checking absence of every original receipt identity after teardown. An empty lookup, incomplete receipt or vanished assembly name is not enough. |

Keep `atMs` increasing on one supplied clock. Even a partial **build receipt**
can support a reconciliation when it contains every scoped identity plus all
needed readbacks; a partial or lost list cannot. Identity checks need both
the receipt and the readback. They cannot authorize cleanup. A wrong prop
mark, bad top contact, disagreeing scale read or remaining object can
make the supplied take `contradicted`. Closed cleanup does not erase a staging error.
`sampled` means the supplied evidence agrees, not that any object was built
or gone in the game. Scope, marks and cleanup are reported separately;
restoration outside the scope and actual visibility remain unverified.

Offline regression: `node --test tools/tests/set-layout-rehearsal.test.mjs`
uses the real disconnected MCP tools with synthetic staged and cleanup receipts.

### Can the final stack be measured from above?

`rehearse(...).witnessPlan` tells you what to check **before** electing a
reviewed manual build. `supportOrder` lists the constructive layers, base
first. An `on` relation lets the design set one solid on another, but is
not an attachment instruction: the draft still attaches every prop to the
new common anchor, never to an existing entity.

For each required prop, the preflight looks for an exposed patch of its
top face. It removes the padded top-down footprints of props or declared
keep-out masks at or above that face. `probePadM` (0.005–0.3 m, default
0.04 m) stays away from each edge of the target and masks this extra margin
around possible occluders. `candidate` gives one interior world point on
the largest remaining patch, with the predicted top Z and exposed area.
These are **supplied box geometry**, not rendered transparency, physics,
scene clearance or a collision result.

A geometrically valid stack can still return `needs-review`: a plinth top
covered by its ornament has no direct first-hit window in the final layout.
Read `occluders`. A suspended keep-out is a conservative mask, not a measured
object. A missing window may require a different layout or other independent
measurement. A pre-cover scale reading is **not** final same-sample proof.
Conversely a candidate can hit a different layer, a map surface, or
nothing in the loaded game. Only a same-sample hit on the exact intended
object can contribute scale evidence, even if a different object was hit
at the predicted height. The before-build ledger, full build receipt,
independent staged snapshot, and later per-object absence are still separate
requirements. A geometry lead changes none of the execution blockers.
