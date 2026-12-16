# Rehearse glare and through-detail on a virtual interface

`polarFit.plan` uses supplied rays to ask a specific creative question:
can one **ideal linear analyzer rotation** suppress a modeled reflection
without losing too much transmitted detail in the shots you authored?
It solves continuous ranges of acceptable angles rather than trying
only a few settings. It does not configure a camera, material, game,
real filter or display.

## Compare a virtual window with and without the analyzer

This example invents a single lossless dielectric boundary and two
independent unit contributions. Its geometry produces the ideal
Brewster angle. No actual glass or capture is used.

```js
const a=1/Math.hypot(1,1.5),b=1.5*a;
const p=polarFit.plan({
  views:{wide:{pos:[0,0,0],rotDeg:[0,0,0]}},
  patches:{window:{view:"wide",pos:[0,5,0],normal:[b,-a,0],
    indices:[1,1.5],reflected:1,through:1}},
  targets:{window:{glare:[0,.015],detail:[.46,.55]}},
});
return {open:p.open,arcs:p.arcs,choice:p.choice,rotated:polarFit.sample(p,35)};
```

The acceptable arc straddles the 0°/180° seam. Its centre suppresses
the modeled reflected component while retaining 0.5 units of
through-detail. The open view had about .074 reflected and .926
transmitted. Rotate the analyzer to 35° and the glare budget no
longer passes. These numbers compare authored relative components;
they aren't predictions of a live window's light or a hardware setup.

## Specify the model

- Give 1–8 camera `views:{pos,rotDeg}`. World XYZ is in metres;
  ZXY `rotDeg` is [pitch,roll,yaw] in degrees. The shared analyzer
  angle is always relative to **each camera's own image axes**,
  measured right toward up, repeating every 180°.
- Each of 1–12 `patches` has a world point `pos`, a facing surface
  `normal` **toward the camera's medium**, `view`, and
  `indices:[cameraSide,otherSide]`. An invalid back-facing or
  nonforward ray is refused. No FOV or actual framing test is
  implied. `reflected` and `through` are normalized, unpolarized
  input component strengths (0–8) **before interface energy weights**,
  not measured radiance. The same reflection geometry serves as a
  reverse path from the viewpoint.
- Target 1–12 patch IDs with at least one band
  `glare:[min,max]`, `detail:[min,max]` or `total:[min,max]`.
  Untargeted patches are reported but do not constrain the angle.
  `filterTransmission` is an additional ideal pass-axis loss, .001–1
  (default 1), separate from the analyzer's rejection of the
  orthogonal component. Open results exclude that filter.
- `reserveDeg` is the minimum desired rotation allowance on **each**
  side of the chosen angle, in 0–90 degrees. The solver outputs
  acceptable arcs, then uses the midpoint of the widest interval
  providing the reserve. `startDeg` and `spanDeg` can describe a
  wrap past 180°; neither edge is silently dropped. An isolated
  angle gives no reserve. A blocked result gives the band that
  emptied the available arcs or the unmet reserve; it doesn't claim
  that one constraint alone explains every conflict.
- Sample the original plan at another angle in the same `run` with
  `polarFit.sample(p,angleDeg)`, even when the choice was refused.
  It gives modeled glare, detail, the shared-axis total, and the
  reflected and transmitted reverse-path ray directions starting
  at that point. With total internal reflection there is no
  transmitted ray or through-detail under this model.

## What is actually screened?

Fresnel S and P energy fractions depend on angle and the two
indices. At each supplied point, the analyzer axis is first projected
into the plane perpendicular to the actual ray. Its squared
alignment with S then weights the reflected and transmitted parts.
The projected alignment is a quadratic ratio in sine and cosine of
the analyzer angle; the solver clears its positive denominator
and intersects the exact angular ranges. It rechecks the chosen
angle against the original goals.

This models only one lossless ideal dielectric boundary, no coating,
lens throughput variation, spectral response, layered media, scattering,
polarized illuminants, occlusion, or whether the reported rays reach any
actual background. The angle arc applies to your declared points and
views, never to an entire surface or a camera motion between samples.
`visualConfirmed` stays null.

`node --test tools/tests/{polar-fit,reflection-plan,projection-map}.test.mjs`
covers Brewster/TIR limits, angular conflicts, an independent off-axis
oracle and a disconnected MCP trip from authored set mark to virtual
glare design.
