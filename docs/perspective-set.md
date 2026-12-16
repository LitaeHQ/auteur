
# Stage a miniature from a fixed hero camera

A full-size painted alley in an authored reference layout can become a
smaller alley on a closer mark. Ordinary resizing changes the image.
`perspectiveSet` shrinks or expands every chosen part **about the hero
camera's eye**, not about the set centre. This puts all eight corners
of each supplied proxy box on their original rays. Independent views
then tell you where a small camera move starts to give the trick away.

This invented stage has a facade, a supported ceramic ornament and a
fixed foreground panel. The closer ratio reverses the intended foreground
order even though the geometry fits. The second keeps the layer behind it.

```js
const s={
  anchors:{deck:{pos:[0,0,1.2]}},
  assets:{
    rear:{model:"painted_facade",source:"model",
      box:{min:[-1,-.2,0],max:[1,.2,2]}},
    cap:{model:"ceramic_ornament",source:"model",
      box:{min:[-.09,-.09,0],max:[.09,.09,.22]}},
    foreground:{model:"foreground_panel",source:"model",
      box:{min:[-.5,-.1,0],max:[.5,.1,1]}}
  },
  props:{
    background:{asset:"rear",anchor:"deck",offset:[0,10,0]},
    ornament:{asset:"cap",anchor:"deck",offset:[.14,10,0],
      on:"background",insetM:.06},
    panel:{asset:"foreground",anchor:"deck",offset:[0,4,0]}
  }
};
const b={
  hero:{pos:[0,0,1.2],target:[0,1,1.2],fov:48},
  groups:{miniature:{roots:["background"],ratios:[.25,.68]}},
  strictOrder:true,
  witnesses:{sidebar:{pos:[.4,0,1.2],target:[.4,1,1.2],fov:48}}
};
const p=perspectiveSet.plan(s,b);
if(p.state!=="planned")return p;
const audit=perspectiveSet.check(s,b,JSON.parse(JSON.stringify(p.spec)));
if(audit.state!=="checked")return audit;
return {choice:p.choice,failed:p.failures[0].reason,
  drift:p.witnesses.sidebar,order:p.ordering,
  prefab:setLayout.export(p.spec,{anchor:"deck",name:"miniature-alley"})};
```

## Name the scenery and the stage

- Start from a clear [setLayout](set-layout.md). For each of 1–4 named
  `groups`, choose 1–12 distinct top-level prop `roots`. All descendants
  on a root's support chain follow it in the same group. A root can belong
  to only one group. Nearby props, anchors, assets, anchored reserves,
  world-fixed reserves and the authored clearance stay unchanged.
- For each group give 1–8 distinct `ratios` from .05 to 8, most desirable
  first. For positive factor *r*, world position *P* becomes
  *eye + r(P-eye)*, model scale becomes *r × old scale*, and yaw stays
  fixed. Parent/child contact and support-inset requirements scale together.
  The original layout's final model-scale limits (.01–1.99) still apply;
  an offered ratio that cannot represent a valid prop does not pass.
- A camera has a world `pos`, `target`, vertical `fov` of 10–130° and
  optional `aspect` (default 16/9). It is a zero-roll rectilinear camera.
  Looking nearly straight up/down, distorted lenses and optical changes
  across time are not modeled. It compares all supplied corners, including
  cropped ones; it does not prescribe framing. The original moving proxy
  must be entirely in front of the 0.05 m near plane.
- Optional `depthM` (default [.1,500], maximum 2000) bounds the axial
  distance of **all** proposed moving corners. This is not a spherical
  range around the camera. Optional per-group `rootBandZ:[min,max]`
  bounds the absolute world Z of every root box's lower face; omit it if
  you do not have a known height band. Omitting it allows raised scenery
  in the draft and does not infer a shelf or floor.

## Keep the foreground where it belongs

Each convex projected box outline is compared to the other outlines from
the hero eye. When two different groups overlap on screen and the reference
boxes are separable front-to-back by their entire axial depth ranges, the
draft must preserve this separation and order. The same applies between
a changed proxy and an unchanged one. Parts in the same group preserve
their relative ray distances through the common scale. This is a conservative
proxy-order check: even some visually acceptable changes can fail if whole
depth ranges overlap. The tool does not infer meshes, per-ray occlusion,
materials, transparency, or pixel equivalence.

A reference pair with overlapping depth intervals, or a fixed box crossing
the near plane, is not proved ordered. With `strictOrder:true` these block.
Otherwise the return says `ordering.state:"partial"`, with the first
unresolved examples and the total. Fixed boxes wholly behind the near plane
are outside this hero projection model. Known order stays enforced even
when `strictOrder` is false.

## Check the move that could reveal the miniature

Add up to four named `witnesses`, each an independently supplied camera.
`maxDriftUV` is the maximum Euclidean displacement of the same projected
box corner in normalized U/V coordinates between reference and draft.
It is not a bound for untested camera positions, hidden surface points,
or pixel difference. Witness cameras are never moved or fitted. By default
they report drift only. Set a camera's `maxErrorUV` to reject drafts that
exceed your corner budget or have a corner behind that camera's near plane.
With no budget, a crossing reports `unprojectable` and null drift, never zero.

The planner tries combinations by the sum of their zero-based preference
indices, then by listed group order. Its first valid result is the best in
that finite order, not a continuous optimization. `maxAttempts` defaults to
96 (1–256); `inconclusive` means untried combinations remain, whereas
`blocked` reports a rejected reference or no valid offered combination.
The planning record reports selected values and representative failures.

Keep the plain `spec` and audit hand edits against the untouched reference
and brief. `perspectiveSet.check` reconstructs the expected layout from
offered ratios, rejects unrelated edits, then recompiles the actual draft
and rechecks world corners, support relationships, clearances, known order,
and witness budgets. It does not trust a serialized "passed" flag. Use the
separate `setLayout.export` workflow to prepare a new prefab; estimates
still require its opt-in. Nothing is spawned or moved. No support strength,
actual mesh alignment, camera motion, game, or visual result is established.

`node --test tools/tests/perspective-set.test.mjs` exercises independent
projection calculations, positive and negative drafting cases, and the
real disconnected MCP.
