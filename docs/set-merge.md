# Combine two authored scenic revisions without inventing a third pose

`setMerge` compares or combines **three provided setLayout drafts**, not
Git branches or live scenes. It is useful when two workers edit parts of
the same modeled set. It detects a conflict even when their JSON changes
were written under different keys: moving an anchor or changing the height
of a support can alter a descendant that only the other worker touched.

```js
const base = {
  anchors:{deck:{pos:[10,20,3]}},
  assets:{rack:{model:"rack",source:"model",box:{min:[-.4,-.3,0],max:[.4,.3,1]}}},
  props:{
    left:{asset:"rack",anchor:"deck",offset:[-1,0,0]},
    right:{asset:"rack",anchor:"deck",offset:[1,0,0]}
  }
};
const left = {...base,props:{...base.props,left:{...base.props.left,offset:[-2,0,0]}}};
const right = {...base,props:{...base.props,right:{...base.props.right,offset:[2,0,0]}}};
const merged = setMerge.plan(base,left,right);
if (merged.state !== "merged") return merged.conflicts;
const impact = setMerge.diff(base,merged.spec);
return {spec:merged.spec,authored:impact.authoredCount,resolved:impact.resolvedCount};
```

The example keeps both moves. If the two valid moves instead put the racks
in the same place in the combined draft, the geometry gate refuses it. No
file, branch or source spec is edited.

## Compare authored data separately from its resolved geometry

`setMerge.diff(original,edited)` counts directly changed authored records
and independently resolved poses. An anchor edit may be one authored
change and several geometry changes. Its resolved summaries include world
position, heading, scaled local box, and applicable model or support. A diff
can describe a geometrically blocked draft: read `layoutStates`. Use
`{start,limit}` to page through `changes`; `next:null` means the list ended.

`setMerge.plan` requires each input draft to pass its own modeled layout
check. It compares records by stable names in `anchors`, `assets`,
`props`, and `keepOut`, as well as the static `clearanceM`. One unilateral
edit, or matching bilateral edits, can combine. Different edits to the same
record are a conflict; independent subfields of that record are **not**
auto-merged. Cross-draft case aliases or invalid references block the merged
shape before it can return a spec.

The merge then resolves all anchors, prop boxes and keep-outs again. It
expects each resulting pose to match the branch that changed it, or the
same pose both branches authored. It rejects inherited disagreements and
a novel resolved pose. Changing the height of a plinth in one branch while
adding a vase on it in the other can therefore require explicit restaging
even when all final solid boxes would fit. A final exact static geometry
check rejects new collisions, bad support or keep-out interactions.
Neither geometry nor appearance was read from the game.

## Make an explicit, pinned resolution

The report includes the canonical data fingerprints for the original
`base`, `left` and `right` drafts. These are sorted normalized data hashes,
not Git refs, signed receipts or permissions. Pass them back as `expect`
when selecting one of the three versions of a conflicting record:

```js
const competing = {...right,props:{...right.props,left:{...base.props.left,offset:[-3,0,0]}}};
const first = setMerge.plan(base,left,competing);
return setMerge.plan(base,left,competing,{
  expect:first.identities,
  resolve:[{path:"props.left",take:"left"}]
});
```

Use a `pose.` path only when the conflict report names it. A resolved-pose
choice asserts that the combined result really matches that branch's
geometry at this role; it does not force the layout to a value or accept a
third pose. For example, choosing an anchor's left change can require
separately acknowledging exactly the left branch's inherited pose for a
specific prop. A choice for a new geometry that neither branch shows is
not available. Edit and resubmit a draft instead. Stale or unnecessary
decisions prevent the tool claiming a merge.

The returned `spec` is a plain checked draft suitable for separate
`setLayout` tools. It has no game identities, path to an executable command,
or claim about live placement, render quality or world clearance.
The portable test is `node --test tools/tests/set-merge.test.mjs`.
