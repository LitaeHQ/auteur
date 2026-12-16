# Give a gesture enough negative space to read

A hand can be fully visible and still disappear into a busy pose.
For example, the model's raised hand is in front of the chest in
the first camera but its contour still overlaps the torso. Use
`poseRead.plan` to compare simple **articulated** body proxies
rather than fitting one rectangle around the entire performer.

```js
return poseRead.plan({
  pieces:{
    torso:{a:"hip",b:"chest",radiusM:.28},
    hand:{a:"hand",b:"hand",radiusM:.13,colour:"#ffc06a"}
  },
  frames:[{atMs:0,points:{hip:[0,0,.8],chest:[0,0,1.55],hand:[0,-.48,1.4]}}],
  views:[
    {id:"front",pos:[0,-4,1.3],target:[0,0,1.3],fov:48},
    {id:"side",pos:[4,0,1.3],target:[0,0,1.3],fov:48}
  ],
  focus:[{part:"hand",apart:["torso"],minGapPx:1}]
});
```

The front camera sees the hand, but its visible pixels overlap the
torso's isolated projection. The side camera gives the hand its own
silhouette. Neither result identifies a gesture, establishes actual
visibility, or says a real viewer would understand it.

## Provide the pose and the views

- Supply 1–16 named `pieces`, each with landmark names `a,b` and
  `radiusM` (0.005–3). A part is a solid capsule with rounded ends;
  equal endpoints produce a sphere. Separate fingers, hands, props
  or a facing body can each get its own piece. Optional
  `colour:"#RRGGBB"` controls the synthetic colour.
- Give 1–4 increasing `frames` with integer `atMs` (0–30000) and
  `points:{landmark:[x,y,z]}` in world metres on **every** frame.
  There is no pose interpolation. Take the root, joint and tip from
  a modeled gesture tool, or independently record matching
  landmarks; a label alone does not establish a landmark's identity.
- Add 0–8 opaque scenic `boxes:{id:{min,max,colour?}}` in world XYZ.
  The combined maximum is 18 parts and boxes. Unlisted scenery,
  actors, skins, clothing, and lighting do not occlude.
- Give 1–6 `views:{id,pos,target,fov,up?}` entries in preference
  order. `fov` is vertical degrees (10–130), `up` defaults to
  [0,0,1]. For a vertical view give a different, nonparallel
  vector. Use `width` 64–160 and `height` 48–100 (default
  128×84): pixel sizes and aspect depend on these dimensions.
  Names start with a letter and use up to 24 letters, numbers,
  underscores or dashes.
- The model casts one ray through each pixel center, clips
  surfaces against 0.05–200 m forward depth, and compares actual
  rounded capsule and box surface depths. A camera inside a
  supplied piece is rejected separately, although the schematic
  may still show its exit surface. Depth ties are counted and
  painted pink, never silently attributed by array order.

## Check visibility and negative space separately

Give 1–4 `focus` entries with `part`, `minPixels` (default 8)
and `minVisible` (default 0.62, 0–1) in **every** supplied beat.
The isolated `projected` pixel count includes only pixels within
the viewport and depth range; it is not the fraction of a full
unclipped limb. `visible`, `behind` and `tied` partition those
pixels. A tiny sliver can have a high visible fraction and still
fail the minimum pixel count.

Optional `apart` lists up to four other piece or box names. The
tool measures the shortest distance between **visible** pixels of
the focus part and the others' **isolated projections**. A hand
visible in front of the body therefore can fail this measure.
`gapPx=0` means same pixel; a distance of 1 is horizontally or
vertically adjacent. `minGapPx` defaults to 2 (0–20). If none of
the apart objects project into the viewport, the gap is null and
there's no gap conflict; require that object's visibility separately
if it also matters. Conservative comparison with isolated outlines
can reject a pose when a foreground actor hides the apart object.

The first candidate satisfying the **supplied finite samples** is
chosen. Reports include the first rejected beat of each blocked
view. A blocked result pictures the first proposed view for
diagnosis, without claiming it was selected. `attach:false` keeps
only the metrics. Otherwise the optional PNG shows the chosen
view's samples in order with a permanent `PROXY` label. Image
attachment budget can block the image without invalidating the
schematic metrics.

Do not use the contact sheet as game capture or evidence that a
gesture, world path, hand contact, or real scene is correct. Pixel
thresholds are limited to the requested raster and cannot
extrapolate between pose samples.
