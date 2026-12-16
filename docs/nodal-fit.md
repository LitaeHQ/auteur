# Panorama head alignment and seam feasibility

If a yaw head turns around the tripod screw or a point behind the effective
entrance pupil, foreground subjects shift against the background between
views. A rotation-only panorama stitch can align either depth but not both.
A panorama head's two slides bring the effective viewpoint onto the yaw
axis; see the [Nodal Ninja head manual's no-parallax adjustment](https://www.nodalninja.com/Manuals/nn6/39.html).
`nodalFit` estimates this in a bounded rectilinear model and checks whether
the remaining seam mismatch actually meets the requested tolerance on
another authored scene.

```js
// Synthetic calibration chart. Real input would be surveyed XY marks and
// their matched horizontal pixel centres in undistorted level views.
const marks = {
  a:[-.45,2.6], b:[.67,1.7], c:[1.28,5.9],
  d:[.1,10.6], e:[2.25,8.3], f:[-.46,7.8]
};
const obs = (yawDeg,railMm=[0,0]) => {
  const y=yawDeg*Math.PI/180, r=[Math.cos(y),Math.sin(y)], f=[-r[1],r[0]];
  const eye=r.map((x,i) =>
    [.45,-.3][i]+x*(.024+railMm[0]/1000)+f[i]*(.16+railMm[1]/1000));
  const u=p=>{
    const [x,z]=p.map((q,i)=>q-eye[i]);
    return .5+(x*r[0]+z*r[1])/(2*Math.tan(41*Math.PI/180)*(x*f[0]+z*f[1]));
  };
  return {yawDeg,railMm,observed:
    Object.fromEntries(Object.entries(marks).map(([k,p])=>[k,u(p)]))};
};

const m=nodalFit.calibrate({
  marks, fovXDeg:82, imageWidthPx:1920,
  training:[obs(-18),obs(0,[5,12]),obs(18)],
  holdout:[obs(10,[-24,-160])], tolerancePx:1
});
if(m.state!=="calibrated") return m;
const p=nodalFit.plan(m,{
  yawsDeg:[-26,0,26], heightM:1.55,
  travelMm:[[-35,35],[-180,20]], maxSeamPx:1,
  marks:{close:[.41,1.8],bollard:[.01,2.7],far:[.38,10]}
});
const overview=nodalFit.preview(p,{
  pair:0, focus:["close","far"],
  boxes:{
    close:{pos:[.41,1.8,1.55],min:[-.09,-.03,-.20],max:[.09,.03,.20]},
    far:{pos:[.38,10,1.55],min:[-.5,-.05,-.8],max:[.5,.05,.8]}
  }
});
return {
  correction:p.adjustmentMm,
  seam:p.seams[0],
  proxy:overview.review.image,
  visualConfirmed:overview.visualConfirmed
};
```

Here, the first unadjusted seam's worst rotation-only mismatch is about
49 px at reference width 1920, on the near mark. The solution backs the
camera's effective viewpoint by 160 mm and moves it 24 mm left. The
modeled mismatch then goes to zero at both supplied seams. With the
forward travel artificially limited to −100 mm and no lateral correction,
the model reports a nonzero orbit and the 1 px seam criterion fails.
Neither result warrants stitching unmeasured footage.

## Inputs and result

- Marks are named static positions in world XY metres. The calibration
  assumes fixed height, known centered horizontal field of view, no lens
  distortion and no pitch or roll. Use matching undistorted horizontal
  U values from left 0 to right 1. `imageWidthPx` converts normalized error
  to source-width pixels. Use near and far marks with varied bearings and
  several distinct turns. A feature served to only one view may still be
  useful; every calibration view must contain at least two known marks.
- `railMm:[right,forward]` in each observation is the **absolute** camera
  carriage setting relative to the calibration's zero. Positive values are
  camera right/forward at that view. Omitting it means both axes are at zero.
  The reported `pupilOffsetMm` is the effective optical offset when the
  carriage is at this zero. `pivotXY` is a fixed world point.
- Fitting uses the marked bearings and independently checks holdout
  views whose yaws are at least 1° from every training yaw. Multiple
  yaws and at least four distinct marked training targets are required;
  ill-conditioned geometry and unacceptable residuals issue no calibration.
  A held-out synthetic or measured observation checks only the settings
  and model support supplied, not future real captures.
- In the seam plan, `travelMm` specifies ordered **absolute** carriage
  limits per axis. The result gives the available `settingMm`, and the
  incremental `adjustmentMm` from the passed `baselineMm` (default zero).
  If it cannot reach the optical center, it picks the closest attainable
  point in the rectangular slide range and reports the leftover rotation
  radius. This minimizes physical translation, not every possible
  image-specific stitch loss. A measured baseline may be outside the
  allowed range for the new setting.
- `yawsDeg` specifies the seams in authored order. `closeLoop` adds the
  final-to-first seam. Each `before` and `after` row separates nominal
  overlap, which marks actually fall inside both normalized edge margins,
  both signed reprojection errors, and the worst witness. The planned
  result needs at least `minSharedMarks` (default two), sufficient
  `minDepthRatio` (default 1.5), and error no greater than `maxSeamPx`.
  Budget violations fail even if another condition is unresolved. A
  zero-offset camera with missing marks or only far evidence is
  `unresolved`, not stitch-ready.
- `view` exposes the before/after virtual eye for one index.
  `preview` displays that pair unstitched, two baseline images above
  two adjusted images. The chosen raster must match the plan's aspect
  ratio (default 16:9). Both tools use the original model and plan in
  the same MCP invocation. They don't modify cameras or process footage.

## Geometry

The known image bearing gives one linear constraint on the eye's location
per fixed chart mark. Eye position is a fixed world pivot plus a yaw-rotated
sum of the unknown pupil offset and known slide setting. This yields four
unknowns, solved from normalized line constraints with a rank/conditioning
check. Fit and withheld residuals are evaluated back in image coordinates,
not in the fitted line units. At a new seam, rotate the first view's sight
vector into the second camera without translating it, compare against the
second camera's actual modeled view of the same mark, then run that in
both directions. The worse absolute error is the conservative horizontal
metric for that pair of observed points. Vertically out-of-frame subjects,
occlusions, fisheye projection, moving content, lens-dependent pupil
changes and 2D stitching/blending are **not modeled**.
