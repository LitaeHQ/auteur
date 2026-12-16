# Rolling-readout calibration and depth-specific correction

A rolling sensor does not sample the whole frame at once. Even with the
set still, translating the camera during the scan can make a vertical
pole lean, and nearer poles can lean more than far ones. `scanFit`
models this with supplied camera motion and static 3D correspondences.
It does not estimate motion from a file, integrate long exposure like
[Shutter Plate](shutter-plate.md), or measure a live camera.

```js
const c={
  origin:[0,0,1.4], rotDeg:[0,0,0], velocityMps:[12,.6,.35],
  imageSize:[800,600], fov:64
};
const p=scanFit.calibrate({
  camera:c, rangeS:[-.2,.8],
  training, holdout, // supplied {world:[x,y,z],frameS,pixel:[u,v]} marks
  maxReadoutMs:100,maxOffsetMs:100,tolerancePx:1
});
if(p.state!=="calibrated") return p;

const projected=scanFit.predict(p,{frameS:.15,world:[1.88,3.6,1.4]});
const corrected=projected.state==="modeled"
  ?scanFit.correct(p,{frameS:.15,pixel:projected.rollingPx,depthM:projected.depthM})
  :projected;
const preview=scanFit.preview(p,{
  frameS:.15,
  boxes:{
    near:{pos:[1.88,3.6,1.4],min:[-.052,-.015,-.95],max:[.052,.015,.95]},
    far:{pos:[3.9,8,1.4],min:[-.11,-.015,-2.05],max:[.11,.015,2.05]}
  },
  focus:["near","far"]
});
return {
  timing:[p.signedReadoutUs,p.offsetUs],
  projected, corrected, png:preview.review.image, visualConfirmed:preview.visualConfirmed
};
```

For synthetic rehearsal without data, use
`scanFit.model({camera:c,rangeS:[-.2,.8],signedReadoutUs:42000,offsetUs:6500})`.
It explicitly declares, rather than measures, a 42 ms top-to-bottom
scan with +6.5 ms from the caller's frame clock to the sensor center row.
Neither example includes shutter duration. The comparison PNG shows a
global center-time control on the left and a rolling-row proxy on the
right, not a reconstruction of actual footage.

## Timing, evidence and output

- The camera has a world `origin` **at time zero**, fixed rotation and
  linear world `velocityMps`. Intrinsics are a centered ideal pinhole
  with square pixels and a vertical FOV. `rangeS` brackets the authored
  camera trajectory clock in seconds. A sight ray is evaluated at
  `frameS + offsetS + signedReadoutS * (v / imageHeight - .5)`.
  Positive readout advances down the raster; negative advances up.
  Integer microseconds on reports keep readout signs and small clock
  offsets legible through serialization. "Global-like" denotes very
  small modeled readout, not a claim about a physical sensor type.
- Use 6–48 training and 4–48 withheld marks. All correspondences must
  be static and use the same world and trigger clocks. Calibration
  needs observed rows spread across the image with nontrivial projected
  motion, and separate holdout support near the top and bottom. It
  withholds a result when a stationary/weakly observable camera cannot
  separate offset from scan timing, when a holdout repeats a fit
  observation, or when errors breach the declared limits.
- `predict` solves for a self-consistent **observed** scanline, not a
  fixed row borrowed from the global frame. With constant translation,
  both axial depth and elevation are affine in row time; equating the
  point's vertical projection with its exposure row gives a quadratic.
  No root with positive in-frame range or more than one eligible root
  is a refusal, not a guessed projection. The whole scan must be inside
  the declared trajectory time range.
- `correct` works from a single known rolling pixel and an **axial
  depth in metres from that rolling row's eye**. It reconstructs a
  static 3D point and projects it at the frame's modeled center-row
  time. It can mark a valid reconstruction off frame, and doesn't
  fabricate source information or apply the result to media. Give the
  real modeled depth; reusing one depth for an entire set incorrectly
  collapses the depth-dependent parallax.
- `preview` raycasts nearest opaque boxes independently at each pixel
  row with the true row origin and fixed orientation. An optional
  `raster:[width,height]` must match camera aspect (at most 320×180).
  The projected and visible focus rectangles are finite samples, not
  whole-geometry or live claims. Use the original model/fit object
  within the same invocation; copied or edited summaries are not
  valid receipts.

The row-time convention follows the geometric class described in
[Meingast, Geyer and Sastry, *Geometric Models of Rolling-Shutter
Cameras*](https://arxiv.org/abs/cs/0503076), restricted here to constant
translation with externally supplied trajectory, calibrated pinhole
and static points. No rotation during a scan, motion blur, illumination
banding, nonlinear readout, changing lens, feature tracking, real
camera extraction, or gameplay is modeled.
