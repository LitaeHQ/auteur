# Bokeh Stage: preview a lens on separate image layers

Bokeh Stage renders an **offline image**, not a camera command. Use it when you already have an aligned actor matte, a clean back plate, and authored distances. It can keep the actor in focus while turning a distant point into blade-shaped bokeh, or model a near translucent layer spreading over a sharp back plate. It complements `focus.plan`, which plans focus distances over time, and `focusStack.build`, which selects detail from supplied focus brackets. It does not use either to infer depth.

## Stage the layers

- Use two or more registered images at the same canvas size for typical work. A single isolated layer also works. Give each a named flat depth in meters and a complete, straight-alpha matte. Transparent pixels are **known** to contain nothing. Do not treat unknown pixels from a different tool (for example an unsupported area on a matte evidence map) as authored transparency. Use `known` to constrain each layer to a rectangle of reliable support, or prepare a verified plate first. No depth, segmentation, registration, crop or hidden background is inferred.
- Effective sensor width refers to the **full authored image width**, before an optional final crop. Keep overscan around the crop equal to at least the reported per-layer `requiredPadding`, in pixels `[left, top, right, bottom]`. One of those values can differ from its opposite side for a non-symmetric aperture. For camera-optical results, depth means distance along the optical axis, not screen coordinates or slant range.
- The lens uses focal length in mm, still sensor width in mm, f-number, and focus distance in meters. `blades:0` means a circular aperture; 3–12 gives that regular polygon. `rotationDeg` is measured clockwise from image +x (y increases downward). `squeeze` expands the horizontal kernel and contracts the vertical one by the same ratio; it does not stretch the entire plate. An odd-blade aperture on the far side flips 180° from the near side in this model.

```js
const planned = bokehStage.plan({
  width: 96, height: 64, crop: [8, 8, 88, 56],
  sensorWidthMm: 12, focalMm: 58, fNumber: 2, focusM: 1.6,
  aperture: {blades: 7, rotationDeg: 8, squeeze: 1},
  layers: [
    {id: "cast", depthM: 1.6},
    {id: "signs", depthM: 8}
  ]
});
if (planned.state !== "planned") return planned;
const rendered = bokehStage.render(planned, {
  cast: {rgba8: actorMatteBase64},
  signs: {image: backPlateAttachmentIndex}
});
return {planned, rendered};
```

Source values are sRGB8 with straight (unassociated) alpha. Each layer takes exactly one of packed row-major `rgb8`/ `rgba8` base64, `png` base64, or a current `image` attachment number. PNG input is noninterlaced 8-bit RGB/RGBA, with no alternate color profile, palette transparency, or animation. Untagged input is interpreted as sRGB. `crop` and `known` are integer half-open rectangles `[left, top, right, bottom]` in the input canvas. The renderer only accepts an original usable plan from the same script. Dimensions are 8–480 pixels, up to 76,800 total, with at most six distinct depths. Plans beyond the aperture radius or total tap-budget limits are blocked, never silently clamped.

## What the outputs mean

Each reported radius comes from an ideal thin-lens defocus equation evaluated at that one layer depth. The kernel uses a discretely sampled aperture with normalized support. Each layer is convolved in linear light with premultiplied opacity, then composited back-to-front. Transparent colored pixels therefore cannot bleed a fringe into the image. A sample is unavailable if any nonzero kernel tap falls outside the layer's known rectangle. Missing background can be masked only by verified fully opaque foreground coverage in the supplied layers.

The preview is a real sRGB8 RGBA PNG. Unknown pixels and known transparent pixels both appear transparent in the preview, but are **different** in the diagnostic PNG. The diagnostic also marks known translucency, ordinary opaque support, and pixels made opaque by foreground despite missing backing. `rendered` means all output pixels have authored support, `partial` means some are unknown, and `blocked` means there is no supported output or the attachment budget was exhausted. A wholly unsupported render may attach its diagnostic alone.

This is an ideal flat-layer visualization. It does not model lens aberrations, optical vignetting, highlight clipping, glare, real HDR, depth variations inside a matte, or physical ray-level occlusion around silhouettes. It does not verify how any lens or game looks. Every response reports `executed:false` and `visualConfirmed:null`.

Run `node --test tools/tests/bokeh-stage.test.mjs` for direct optical and alpha checks plus a public MCP run against a disconnected environment.
