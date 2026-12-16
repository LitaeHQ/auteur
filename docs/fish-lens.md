# True fisheye calibration and source-limited extraction

A fisheye is not always a pinhole view with a barrel-distortion filter.
A suitable central fisheye can map rays more than 90° off its forward
axis, where a pinhole projects backward or has no usable image. Use
`fishLens` to author or calibrate that wider angular image, then choose
a rotated rectilinear crop with explicit source holes.

```js
const lens=fishLens.model({
  family:"equisolid", raster:[512,512],
  centerPx:[251,263], focalPx:133,
  halfAngleDeg:112
});
const want=fishLens.extract(lens,{
  // Relative to the source camera, not an absolute world yaw.
  rotDeg:[0,0,-103], fov:28, aspect:1,
  points:[[0,.5],[.5,.5],[1,.5]]
});
const image=fishLens.preview(lens,{
  camera:{pos:[0,0,1.4],rotDeg:[0,0,0]},
  rect:{rotDeg:[0,0,-103],fov:28},
  boxes:{
    panel:{pos:[5.84,-1.35,1.4],min:[-.25,-.25,-.35],max:[.25,.25,.35],
      colour:"#ef9f51"}
  },
  raster:[160,160], focus:["panel"]
});
return {
  samples:want.samples, png:image.review.image,
  tileCoverage:image.review.frames.map(x=>x.counts),
  visualConfirmed:image.visualConfirmed
};
```

The example shows the same box at the right edge of the source and near
the center of the extracted view. It is behind the source's forward
hemisphere, not behind every camera ray the lens supports. The far side
of the extracted frame has masked pixels outside even that wide source
field. Moving the virtual view or choosing a narrower FOV is honest;
filling those holes would be a different operation.

## Fit from supplied bearings

`fishLens.fit({raster,training,holdout,families?,halfAngleDeg,minSupportedDeg?,tolerancePx?})`
takes static known directions and observed raster centres expressed as
`{ray:[right,forward,up],pixel:[uPx,vPx]}`. Directions are in the source
camera's **local** frame, independent of the subject's world position or
absolute camera yaw. U increases right, V down; coordinates refer to
continuous sensor edges `[0,w] × [0,h]`.

- Provide 6–32 distributed training bearings spanning several angles
  and at least three quadrants, plus 4–32 distinct holdouts. Fit only
  a single pixel focal scale and a two-coordinate principal point for
  each admissible family. Family selection uses training RMS alone;
  withheld errors can reject the result but do not switch families.
- Every holdout must be angularly different from all training marks.
  The smallest of the four quadrants' farthest checked angles limits the
  global usable cap. If this cap is below `minSupportedDeg` (defaults
  to 70% of `halfAngleDeg`), or any residual exceeds `tolerancePx`
  (default 2 px), the result is blocked. A passing model acknowledges
  finite authored observations, not proof of real calibration everywhere.
- `fishLens.model` is useful for synthetic authoring without observations.
  Its cap is explicitly authored rather than inferred. Use the original
  profile object from the same invocation in subsequent calls.

## Lens and crop math

For polar angle `theta` from the forward axis, radius in pixels is
`focalPx` times the family's monotonic radial table. The mappings below
follow [Kannala and Brandt's fisheye calibration paper](https://users.aalto.fi/~kannalj1/calibration/Kannala_Brandt_calibration.pdf):

- Equidistant: `theta`.
- Equisolid: `2*sin(theta/2)`.
- Stereographic: `2*tan(theta/2)`.
- Orthographic: `sin(theta)`, capped at 90° so inversion is unique.

Other families accept a modeled half-angle up to 150°. There is still a
rectangular sensor gate independent of this angular cap. The
`project` and `direction` functions map world-relative camera rays to
pixels and back; a pixel outside the rectangle or beyond the supported
angle is returned as blocked, never clamped to a believable direction.

`extract` takes normalized points on a virtual rectilinear output,
turns their rays relative to the original optical center, and reports
their source pixel locations. It uses a configurable `guardPx` inside
the source sensor (default 0.5 px), which prevents claiming near-edge
samples a caller cannot interpolate safely. No translation, reprojection
of moving media, or hole fill is performed.

`preview` renders the authored box proxies using exact ray directions,
nearest-depth ownership, and source masking. Both proxy tiles use the
same aspect (choose a raster matching the source; up to 256×180);
`extract` can offer a different aspect without rendering. Source and
extraction keep the same physical position. The result distinguishes
unsupported, empty, uniquely owned and equal-depth-tied samples, with a
separate count for valid rear-hemisphere rays. Focus rectangles measure
visible sampled proxy pixels, not continuous field coverage. No camera
housing, actual lens aberrations, optical material, capture or game
visibility is modeled.
