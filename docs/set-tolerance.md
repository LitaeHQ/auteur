
# See how much placement error a virtual set can tolerate

Two supplied boxes can fit perfectly on the draft marks yet clip if
either one lands a few centimetres off. `setTolerance` checks the
layout against whole **modeled ranges** of placement error. Unlike
[setLayout.check](set-layout.md), it does not need a readback for one
pose. It distinguishes independent error from a shared calibration
error, such as a whole table and its vase moving together.

These invented sets leave 0.30 m of modeled separation between two
displays. They must retain 0.10 m. If each can slide independently up
to 0.20 m toward the other, the proposed tolerance is too large.

```js
const s={
  anchors:{deck:{pos:[0,0,0]}},
  assets:{stock:{model:"ceramic",source:"model",
    box:{min:[-.25,-.2,0],max:[.25,.2,.4]}}},
  props:{
    left:{asset:"stock",anchor:"deck",offset:[0,0,0]},
    right:{asset:"stock",anchor:"deck",offset:[.8,0,0]}
  },
  clearanceM:.1
};
const b={anchor:"deck",roles:{
  left:{translationM:[.2,0,0]},
  right:{translationM:[.2,0,0]}
}};
const a=setTolerance.audit(s,b);
const f=setTolerance.fit(s,b);
const q=setTolerance.probe(s,b,{roles:{
  left:{translationM:[.2,0,0]},
  right:{translationM:[-.2,0,0]}
}});
return {budget:a.state,certifiedPPM:f.factorPPM,
  actualProbe:q.state,modeledOverlapM:q.critical[0].observedM};
```

The nominal draft is valid. The full bounds are unproven, half the
requested range is certified in this numerical model, and the explicit
probe produces 0.10 m of overlap along a separating axis. This
distinction matters: the conservative proof failing is not itself a
counterexample.

## Model the error rather than eyeballing the overlap

- Start from a clear [setLayout](set-layout.md) and its named
  `anchor`. Each `roles:{name:{translationM,yawDeg,scaleFraction}}`
  entry names an existing prop, with omitted values treated as zero.
  `translationM:[right,forward,up]` contains non-negative error
  magnitudes (0–8 m). Each axis can vary anywhere between negative
  and positive limits in the named stage frame. `yawDeg` is a
  symmetric magnitude (0–90°). `scaleFraction` (0–.6) is the
  symmetric fractional change of uniform scale about the model pivot.
  No tilt, deformation or stretch is modeled.
- Optional `groups:{name:{members,pivot?,translationM?,yawDeg?}}`
  describes up to eight disjoint shared transforms. `pivot` is a named
  layout anchor (default the brief's stage anchor). Each chosen transform
  rotates all listed members about that pivot and translates them
  together. Independent role errors, when present, are applied first.
  Name both pieces of a support stack if both share the calibration;
  support does not secretly imply shared uncertainty. Neither the
  relatives nor the world-fixed reserve boxes follow a group.
- `clearanceM` defaults to the layout's modeled clearance. It may be
  raised, not lowered. Direct supports still use their specified minimum
  footprint inset (`insetM`). `contactM` (0–.5 m, default .025 m)
  bounds the absolute difference between child bottom and parent top,
  allowing either sign within this chosen virtual contact band. It is
  not a claim of literal surface contact or an engineering standard.
  The scale band must also stay within `.01–1.99`; scale warnings
  are separate because they are not distances.

## Know what the certificate covers

For pairs on the same error group, the shared rigid transform is
removed before the relative test. Elsewhere, each corner's possible
translation, rotation and uniform-scale displacement are bounded.
The audit combines nominal horizontal and vertical separation, with
directional separating axes where their bounds are tighter. This
ensures a perpendicular translation need not consume a margin it
does not affect. Supports are tested in the uncertain parent frame
with conservative bounds on footprint inset and contact error. All
pair and support cases count, even though `critical` returns only the
ten smallest modeled distance margins. A numerically exact tangency
is handled with the same small distance tolerance as the layout model.

- **`certified`** means the supplied-box bounds establish all requested
  checks for the modeled errors. **`unproven`** means at least one check
  could not be established; a conservative enclosure can fail even
  where no actual permitted pose would.
- **`fit`** narrows all uncertainty magnitudes by a common factor
  without moving the nominal layout. Use **`factorPPM / 1000000`** for
  the certified portable factor; the plain decimal can be rounded by
  MCP text display. The fit is a largest certified budget to the
  planner's bounded precision, not the true feasible adversarial limit.
  `blocked:nominalBudget` means even a zero-error draft fails the
  stricter requested limits.
- **`probe`** takes one signed choice for each named error used, e.g.
  `translationM:[-.06,0,.01]`. Omitted choices are zero, and requests
  outside the stated ranges are rejected. This method checks the
  concrete perturbed boxes and does not snap a shifted child back to
  the parent's top. A **`counterexample`** shows an actual violation of
  the supplied geometric model at that choice. One **`passed`** probe
  says nothing about any other perturbation.

These are modeled geometry and explicit error assumptions only. No
actual placements, friction, structural contact, load, mesh, observed
calibration, physical clearance, gameplay or rendered appearance is
verified. Run `node --test tools/tests/set-tolerance.test.mjs` for
directional and shared-group controls, explicit failures, measured
numbers for the authored example, adversarial probe comparisons and
the real disconnected MCP flow.
