# Compare two versions of a scene

Use **run** to ask which marks changed when a formation moved to another set.
Here the second stage turns left by 90°, moves and rises. Its lead also steps
two metres closer to the other two roles. Only that last change is a deviation.

```js
const stage = (origin, headingDeg, forward) => blocking.plan({
  origin, headingDeg, marks:{
    left:{offset:[-2,0,0]}, right:{offset:[2,0,0]}, lead:{offset:[0,forward,0]}
  }
});
const first = stage([0,0,0], 0, 4);
const next = stage([30,15,2], 90, 2);
return revision.compare(first, next, {anchors:['left','right']});
```

Look at `roles.lead.restore.offsetM`: about `[-2,0,0]`, **not** `[0,2,0]`.
Restore offsets are what to add to the candidate in its current world axes,
not what moved since the first layout. A positive `turnDeg` is a left turn;
the shortest turn is used (a half turn returns -180). The original heading is
rotated with the stage; it is not a new aim at a partner who has moved.

- Use a [blocking.plan or blocking.check](blocking.md) result directly, or
  `{marks:{role:{pos:[x,y,z], headingDeg?, radiusM?}}}` for 1–16 named marks.
  Use metres and degrees. Provide resolved positions, not local offsets.
  To compare the same world location, omit anchors. To ignore shared movement,
  use two or more **fixed, correctly labelled** marks. The yaw fit minimizes
  squared horizontal offsets about the anchor centroids, with translation in
  all three axes. It never stretches or mirrors a stage. Two anchors cannot
  disambiguate a swap from a half turn; use three non-collinear marks if possible.
- Anchors need a horizontal span of at least 0.25 m and four times `tolM`.
  Unpaired anchors, uncertain labels, changed horizontal separations or large
  3D residuals make alignment unresolved. There is no fallback to world edits.
  `tolM` defaults to 0.1 (0–2) and `tolDeg` to 3 (0–45). Smaller differences
  get no proposal. Positions use 3D distance; headings only compare when the
  reference requests them. A missing candidate heading blocks that turn.
- `spacing` compares **all** shared readable role pairs, even if the frame or
  casting is uncertain. Negative `deltaM` means closer. Distances are 3D between
  origins, not clearances. The six largest changes come first; repeat with
  `pairStart:result.spacing.next` until null. A negative `radiusDeltaM` means
  a smaller declared footprint, not a measured model scale change.

## Check a recast before touching positions

```js
const marks = {host:{pos:[0,0,0]}, guest:{pos:[2,0,0]}};
return revision.compare(
  {marks, cast:{host:'Blue', guest:'Red'}},
  {marks, cast:{host:'Red', guest:'Blue'}}
);
```

With labels, `host.previousNowAt` (under `roles`) says where the former host
appears now. `replacementFrom` says which role the replacement used to hold.
Missing, repeated or changed labels withhold proposals for affected roles.
Labels are caller-declared strings (1–64 characters); without them, comparison
is by role only. Handles, model names and nearest neighbours never establish
identity. A missing role is not a deletion. Failed references suppress all
proposals. A partial candidate can still expose deviations for readable roles.

`compared` means enough supplied data to compare, **not** a match or a pass.
`partial` means inspect `beforeEdit` and upstream reports. Check obstacles,
ownership and current identities separately. Repeat [blocking.check](blocking.md)
before considering an edit and after it; keep an undo journal and compare fresh
pictures. No position here proves a path, contact, clearance or visibility.

`node --test tools/tests/revision.test.mjs` exercises supplied layouts through
real offline MCP. No live session, edit or image review is implied.
