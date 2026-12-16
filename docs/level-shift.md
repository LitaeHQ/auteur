# Level-shift architectural camera

Aiming a normal camera up gets the roof into frame, but makes parallel walls
converge. `levelShift` answers a different question: can I fit the whole facade
and keep its upright edges vertical with a **level** camera and an
off-axis lens? For each declared camera station it chooses a focal length and
horizontal and vertical shift. It also checks that the gate still fits inside
the stated usable image circle. It does not merely widen and crop the current
view.

```js
const p = levelShift.solve({
  lens: {
    sensorMm: [36, 20.25],
    focalMm: [14, 40],
    shiftMm: [[-12, 12], [-12, 12]],
    imageCircleMm: 52,
    reserveMm: 0.3
  },
  stations: {
    street: { pos: [0,-12,1.7], yawDeg: 0 },
    plaza: { pos: [0,-19,1.7], yawDeg: 0 }
  },
  subjects: {
    facade: {
      pos: [0,0,4], min: [-2,-.12,-4], max: [2,.12,4],
      safe: [.08,.08,.92,.94], colour: "#56b2f6"
    },
    doorpost: { base: [1,0,0], heightM: 3, safe: [.10,.10,.90,.95] }
  },
  hero: "facade",
  horizonV: [.60,.83]
});
if (p.state === "blocked") return p;
const view = levelShift.view(p);
const preview = levelShift.preview(p, {
  width: 256, height: 144,
  compareCentered: true, focus: ["facade"]
});
return {
  chosen: p.chosen, focalMm: view.focalMm, shiftMm: view.shiftMm,
  frame: view.subjects.facade.rect, upright: view.subjects.doorpost.upright,
  modelCircle: view.imageCircle, png: preview.review.image,
  visualConfirmed: preview.visualConfirmed
};
```

With those dimensions the street candidate frames the whole supplied facade
in about 86% of image height, with the optical axis near 76% down. The left
comparison tile uses **the same position, yaw and focal length** with zero
optical-center shift, so its cropped roofline isn't a different camera
position or a wider lens. The upright's recorded U coordinate matches at
both ends. The image is a proxy, not a game screenshot.

## Contract and units

- Each station has world position in metres and yaw in degrees. Its pitch
  and roll are **always zero**; yaw may differ between stations. There is no
  station movement or hidden backward step. Send 1–12 named stations.
- Each subject is a named oriented box with world `pos`, local `min/max`,
  optional `rotDeg` in Auteur's usual ZXY convention and optional preview
  `colour`, or an upright check with a world `base` and positive
  `heightM`. A `safe` box is normalized left/top/right/bottom, default
  full rect. Uprights affect feasibility and measurements but aren't
  painted. Send 1–12 distinct subjects and name one of them as `hero`.
- `focalMm`, both axes of `shiftMm`, and `horizonV` are ordered closed
  intervals, and can request an exact value. `sensorMm` is physical
  width/height, `imageCircleMm` is a diameter, and `reserveMm` subtracts
  from its **radius** (default zero). Positive shift in this API increases
  optical center U to the right, V down; a lens or virtual camera's
  mechanical controls may use the opposite sign. The usable optical center
  stays inside the gate. `horizonV` constrains the geometric level
  horizon, not the height of a visible skyline or ground plane.
- At each station the result first maximizes feasible focal length, then
  uses the nearest-to-centered feasible shift to minimize corner radius.
  Stations are ranked by hero height in frame, then circle reserve, then
  name on ties. In particular a farther candidate with a longer lens
  doesn't automatically win. Each feasible result reports the entire
  bounded focal band, not just one sampled lens.
- Refusals report a station-specific depth, incompatible framing/shift
  pair, or corner-radius limit. Supply another station, widen a subject's
  safe rect, reduce the requested horizon displacement or provide a lens
  with greater coverage; no constraint is silently weakened.
- `levelShift.view(p,{station:"plaza"})` inspects another feasible station
  and exposes a normal `playblast.sheet` view with the exact shifted
  `opticalCenter`. Use the original solve object in the same MCP run.
  `levelShift.preview` requires one opaque box and a supported raster
  matching the sensor aspect (for example 144×144 for a square gate,
  256×144 for 16:9). Up to four named box focus rectangles may be returned.

## What was solved

Positive-depth box projections attain extrema at corners. At a fixed
station, every safe frame edge gives an affine lower or upper constraint on
gate displacement as focal length varies. Intersect those constraints with
mechanical shift and horizon limits. Then find the nearest usable shift to
the optical axis; its farthest sensor corner has radius
`hypot(W/2 + abs(shiftX), H/2 + abs(shiftY))`. The active constraint changes
at affine crossings, and on each segment the squared radius is a convex
quadratic. Solving each segment preserves feasible interior focal windows
even when **both endpoints of the input focal range fail**. A field test
still needs the real camera, lens, image circle under focus/aperture, and
actual scene content.

No modeled result certifies image quality, distortion, real-world
visibility, surveillance, placement clearance, city geometry, or camera
capability in game. It will not launch, move or read a game camera.
