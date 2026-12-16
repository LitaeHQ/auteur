# Mirror a scenic layout with explicit handed stock

`setMirror` makes a left/right variant of an authored [setLayout](set-layout.md).
It does not reflect an actor or a real prop in-game. It uses proper yaw and
positive scale on every object, and requires you to declare genuinely
symmetric stock or supply the left/right counterpart data. A mirrored box is
not proof that signs, texts, sockets, animation, or appearance are mirrored.

```js
const s = {
  anchors:{deck:{pos:[10,20,3],yawDeg:90}},
  assets:{
    base:{model:"leftPlinth",source:"model",box:{min:[-.2,-.4,0],max:[1,.4,1]}},
    vase:{model:"vase",source:"estimate",box:{min:[-.07,-.07,-.1],max:[.07,.07,.45]}}
  },
  props:{
    stand:{asset:"base",anchor:"deck",offset:[-1,0,0],yawDeg:20,scale:1.2},
    urn:{asset:"vase",anchor:"deck",offset:[-.7,.15,0],on:"stand",insetM:.01}
  }
};
const options = {anchor:"deck",stock:{
  base:{counterpart:{model:"rightPlinth",source:"model",box:{min:[-1,-.4,0],max:[.2,.4,1]}}},
  vase:{symmetric:true}
}};
const r = setMirror.plan(s,options);
if (r.state !== "mirrored") return {reason:r.reason,issues:r.issues};
const audit = setMirror.check(s,options,r.spec);
return {state:audit.state,roles:audit.roles,draft:r.spec};
```

The example keeps the urn's relation to its stand and substitutes the
explicit handed stock. The stand has the opposite relative yaw and keeps
a positive scale of 1.2. All data here is authored, synthetic geometry.

## Choose the plane and stock

- Reflect across the named anchor's plane containing its forward and up
  axes. This flips local right/X, not height or forward distance. Every
  anchor's reflected pose is resolved and saved as a world-pose anchor;
  relative anchor chains are not retained as editable constraints.
- Make one `stock` entry for every stock key used by a source prop. Declare
  `{symmetric:true}` to reuse it, or supply `{counterpart:{source,model,box}}`
  using the same source conventions and **unscaled model-local bounds** as
  setLayout. Unused source stock stays untouched. A placeholder cannot
  become a buildable model by changing a declaration.
- By default `pivot:"keep"` preserves the reflected world pivot. For a
  handed counterpart whose pivot is intentionally elsewhere, opt into
  `pivot:"alignBounds"`. This aligns the reflected **box centres** in
  the new local frame, using the existing positive scale, and reports
  the actual pivot shift. It does not align hidden mesh sockets or joints.
- An anchored reserve mask co-mirrors with the rest of the set. If the
  source had any world-fixed masks, supply a replacement `worldKeepOut`
  map explicitly. `{}` explicitly means no such destination reserves
  were supplied. World-fixed maps use absolute positions and are not
  reflected or copied by default.

## Verify the reflected draft

The tool recomputes the whole layout and independently compares all eight
world corners per part using the correct handed corner mapping. `tolM`
(default 0.005 m; range 0–0.1) is the maximum Euclidean corner discrepancy.
A stock box with the wrong dimensions is not made to match through
nonuniform scaling. Support positions are recomputed by the static
layout; a changed support that moves a dependent part must still pass that
part's corner checks. A collision, keep-out violation or missed corner
returns a blocked result rather than a supposedly usable draft.

`setMirror.check(original,brief,proposed)` rechecks an independently supplied
proposal, including declared stock, anchors, unselected data, support
relationships and reserve masks. Keep the original and brief for this.
The output is a plain proposed set for [separate export](set-layout.md#export-a-prefab-input-without-starting-a-build)
and verification. It cannot certify render appearance, world clearance,
loaded game models or live attachment. It explicitly reports
`executed:false`, `visualConfirmed:null` and `worldClearance:null`.

The portable tests are `node --test tools/tests/set-mirror.test.mjs`.
