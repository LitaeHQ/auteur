# Tilted focus plane and aperture limits

A conventional camera focuses a flat plane parallel to the sensor. If a
product tray, tabletop, pavement or long row of objects recedes into the
frame, that plane may cut across it. `tiltFocus.solve` fixes the camera's
pose and moves the **modeled lens plane**, not the picture framing. It
finds the tilt direction and sensor gap required for three world marks to
share a sharp-focus plane, then tries aperture alternatives against
authored sharp and soft subject requirements.

```js
const p = tiltFocus.solve({
  camera:{pos:[0,0,1.2],rotDeg:[0,0,0]},
  plane:[[-1,2.4,0],[1,2.4,0],[0,9,0]],
  lens:{
    focalMm:45, fNumbers:[2.8,5.6,8],
    maxTiltDeg:7, baselineFocusM:5
  },
  subjects:{
    tray:{
      pos:[0,2.5,0], min:[-.25,-.1,-.018], max:[.25,.25,.018],
      maxBlurUm:7
    },
    backdrop:{
      pos:[0,8,1.15], min:[-.4,-.08,-.06], max:[.4,.08,.08],
      minBlurUm:18
    }
  }
});
if (p.state !== "planned") return p;

const points = tiltFocus.probe(p,[[0,2.8,0],[0,9,0],[0,7,1.2]]);
const slice = tiltFocus.slice(p,{
  forwardM:[1,15], upM:[-1.6,.6], thresholdUm:12
});
return {
  tilt:p.tilt, fNumber:p.fNumber, checks:p.checks,
  points:points.points, png:slice.image, visualConfirmed:slice.visualConfirmed
};
```

This modeled setup uses about 2.15° of downward lens tilt at f/2.8.
The entire authored tray box stays below 7 µm geometric blur while the
higher backdrop remains above 18 µm. The conventional baseline, focused
at 5 m at the same aperture, does not keep the tray sharp. Change
`baselineFocusM` if you want to test a different conventional setting;
the result isn't a claim that all conventional apertures or distance
choices would fail.

## Contract

- `plane` requires exactly three non-collinear world positions in metres.
  It is an infinite mathematical plane bounded in use by supported
  subject geometry and camera field, not a reconstruction of terrain.
  `camera.pos` is the lens center; `rotDeg` specifies the **sensor**
  orientation in standard Auteur degrees. Tilt is expressed in this
  camera coordinate frame (right, forward, up). `towardRightUpDeg` is
  measured from camera right toward camera up and is null for zero tilt.
- `focalMm`, `sensorGapMm` and the solved gap use mm; the gap is the
  lens-center to sensor-plane distance along camera forward/back, not
  the object's focus distance. If omitted, lens travel defaults to
  [0.75×, 2×] the focal distance, tilt to 8°, accepted ray field to 35°
  off the sensor normal, and the untilted focus to the median forward
  distance of the three plane marks. Actual lens mechanics may be more
  restrictive. Nonphysical solutions and out-of-model rays are explicit.
- Each subject is a named `point:[x,y,z]`, or a solid world box with
  `pos`, local `min/max` and optional `rotDeg`. Supply `minBlurUm` for
  deliberate softness, `maxBlurUm` for sharpness, or both for a blur
  band. Limits refer to **diameter in micrometres on the ideal sensor**,
  not perceived sharpness on a display. The tool chooses the first
  authored f-number for which **every** subject passes.
- `lowerUm/upperUm` enclose all modeled blur diameters over the subject.
  `minUpperUm` and `maxLowerUm` bound the other sides of the actual
  minimum and maximum, using corner witnesses or an analytic intersection
  with the zero-blur plane. Use limits to distinguish genuine modeled
  failures from conservative inconclusive bounds. A volume touching or
  cutting the intended focus plane cannot be guaranteed defocused.
  `unresolved` means that no candidate had enough modeled bounds, not
  that an actual lens was tested and failed.
- `probe` and `slice` take the original plan in the current invocation.
  `slice` compares identical local forward/up ranges at optional
  `rightM`, with the **untilted** baseline on the left and **tilted** model
  on the right. Teal pixels have modeled worst blur no greater than the
  threshold; purple have modeled best blur strictly greater; amber is
  undecided; navy is outside the optical model. Scan points are pixel
  centers, not a certificate for the continuous plane between pixels.
  The PNG is a diagnostic color diagram, not a simulated photograph.

## Optical model

The ideal thin-lens construction is consistent with the thin-lens
Scheimpflug rule as presented in [Steger, *A Comprehensive and Versatile
Camera Model for Cameras with Tilt Lenses*, §3](https://link.springer.com/article/10.1007/s11263-016-0964-8).
With lens normal `n`, focal length `f`, and camera-local scene point
`p`, the ideal image lies at `-f*p / (n·p-f)`. Enforcing sensor forward
coordinate `-v` turns the desired focus plane into
`(n - (f/v)*[0,1,0])·p = f`. The two tangential normal components are
determined by the declared plane; unit length and positive forward
component determine the third component. Then solve the gap `v`.

Rays through the ideal circular aperture converge at that image point.
The signed screen defocus divided by positive forward depth has extrema
at the corners of a box. An opposite-points chord in the lens aperture
with zero forward offset yields a lower diameter bound. The projection
operator norm and maximum forward extent of the aperture yield a
conservative upper diameter. Aperture samples that would cross the
projection singularity are refused. This is first-order geometry: no
diffraction, aberrations, curvature, cat's-eye bokeh, an actual aperture
shape across the field, occlusion, or rendered/game validation.
