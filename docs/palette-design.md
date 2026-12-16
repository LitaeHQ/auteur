# Design a palette before selecting live shaders

What if the centre of a set needs its own material, but the available
tints include several names for the **same** source? Use
`materials.design` to choose among alternatives across the whole set.
This is offline. It returns named requests, not handles, edits, measured
materials, or what the scene looks like.

```js
const draft = {
  roles:[
    {id:"centre-canopy",route:"texture_swatch",colors:["magenta","purple"],weight:4},
    {id:"outer-panels",route:"texture_swatch",colors:["hotpink","cyan","gold"]},
    {id:"untouched-counter",route:"retain"}
  ],
  rules:[{id:"distinct-sources",pair:["centre-canopy","outer-panels"],binding:"different"}]
};
return materials.design(draft);
```

The two first choices, magenta and hot pink, resolve to the same source
model. The solver preserves the more important centre choice and uses
cyan for the outer panels. That is a **different source**, not a promise
of different visible colour. The counter gets no edit request.

## Source choices and priority

- Give **1–8** named roles. For `texture_swatch` or `emissive_constant`,
  list up to eight named or hex colours in preference order. Use colour
  strings for an exact copy of the proposed request. You are asserting the
  intended shader route, not identifying an actual shader. Use `retain`
  for a control with no colours or weight. This does not certify the real
  control stays untouched.
- The solver uses the same colour-to-source mapping as
  [`materials.palette`](material-palette.md). A swatch has aliases and a
  source model, not an estimated visible RGB. Emissive equality refers
  only to the same nominal RGB constant. Binding `same` or `different`
  applies only between roles with the same editable route. Neither
  equality nor inequality implies exact, reciprocal, or whole-model
  material behaviour.
- Use up to **16** pair rules. Each role's preference cost is its original
  zero-based option rank times `weight` (default 1; integer 1–16). Find the
  least total cost that satisfies **all** the rules, breaking ties in role
  order. Equivalent nominal choices are deduplicated at their cheapest
  rank. Up to 65,536 joint combinations; narrow the lists if larger.
- `rules[].counts` describes the result of comparing each pair in
  isolation. Many viable pairs do not guarantee a joint solution: three
  roles sharing just two new sources cannot all use distinct sources.
  If blocked, check the candidate lists and constraints instead of
  deleting an obligation silently.

## When visible separation matters

Ask for a **supplied** reference contrast, keeping this independent from
the source choice. For example, add this rule to the first snippet:

```js
draft.rules.push({
  id:"canopy-vs-counter",pair:["centre-canopy","untouched-counter"],
  distance:{metric:"luma",min:20}
});
return materials.design(draft);
```

Without a comparable reference, expect `needs-reference` and no requests.
Its diagnostic names the role and missing option index on one possible
candidate combination, not a recommendation to apply an edit. Add a
reference only from comparable, known patch samples:

```js
// Numbers below are invented to show format. Replace with actual patch
// summaries measured under the same conditions before relying on them.
draft.reference = {name:"matched-view-a",samples:[
  {role:"centre-canopy",option:0,rgb:[180,100,148]},
  {role:"untouched-counter",rgb:[64,72,80]}
]};
return materials.design(draft);
```

Use integer encoded RGB channels 0–255. Supply one comparable view,
exposure/HDR mapping and patch survey across all the samples. A sample's
`option` is the zero-based **original** candidate, omitted only on a
retained control. Give one sample per role and nominal binding; two aliases
can't hold two different calibration measurements. Do not mix reports
from unrelated colour spaces, cameras or retakes to make a condition pass.

A `luma` distance is the absolute difference in weighted encoded levels
(0.2126 R + 0.7152 G + 0.0722 B), not a luminance measurement. An `rgb`
distance is Euclidean distance in those same code values, not perceptual
Delta E. Each distance takes `min`, `max`, or both. These comparisons
don't measure reflectance, exposure, legibility, texture pattern, glow
or transparent glass in the game. Missing patch data isn't a failed
colour and can't qualify a request.

For a real scene, independently resolve each role and exact shader, check
the reported route, and use the fresh [palette preview](material-palette.md)
with actual untouched copies. Use the existing workflow to decide whether
to apply, watch isolation and actual pictures, then verify scoped restore.
The design neither supplies an entity binding nor authorizes those actions.

`node --test tools/tests/palette-design.test.mjs` checks source aliasing,
constrained alternatives and positive/negative supplied references over
the offline implementation and a real disconnected MCP. No live or
simulator validation.
