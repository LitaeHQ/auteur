# Refraction Stage: frame a target through a finite refractive window

Use this offline tool to compare authored shots through a flat air-to-water boundary or a parallel pane. A clear camera ray can still change its apparent position and miss the far aperture. This is different from the straight-ray `viewWindow`, the mirror geometry of `reflection.plan`, and the display behavior of an actual game material.

## Model the interface and lens

The interface needs a world `origin`, a `normal` **from camera-side medium toward the far-side medium**, a perpendicular-ish `rightHint`, and clear entry `sizeM:[width,height]`. The local up axis is normal × right, not necessarily world up. The camera must be on the near side and the target must lie beyond the far face. The camera pose and calibration must describe the exact viewport to be inspected.

- Omit thickness for a single boundary. `nearIOR` and `farIOR` are the authored refractive indices (default 1 and 1.333).
- Set `thicknessM` and `paneIOR` for a parallel-sided layer. The far aperture defaults to the same size, but can independently use `exitSizeM` and a laterally shifted `exitOffsetM:[u,v]`. These are aperture bounds only; they don't model side faces or the path through a pane frame.
- Use `edgeM` to reserve a margin from the limiting aperture edges. Moving through an edge or exactly grazing is not a trusted prediction.
- Each view has world `pos`, Auteur `rotDeg`, and `imageSize:[width,height]`. Give either centered vertical `fov` with square pixels or explicit `intrinsics:[fx,fy,cx,cy]`. A model can compare up to six views and eight world targets.

```js
const plan = refractionStage.plan({
  interface: {
    origin: [0, 0, 0],
    normal: [0, 1, 0],
    rightHint: [1, 0, 0],
    sizeM: [6, 4], edgeM: .08,
    thicknessM: .35, paneIOR: 1.5, nearIOR: 1, farIOR: 1
  },
  views: {
    hero: {pos: [0, -3, 0], rotDeg: [0, 0, 0], imageSize: [800, 600], fov: 90}
  },
  targets: {lamp: [2, 5, 1]},
  marginPx: 20,
  goals: {lamp: {pixelRect: [250, 150, 750, 450], minShiftPx: .6}}
});
const predicted = refractionStage.inspect(plan, "hero", "lamp");
if (predicted.state !== "predicted") return predicted;
const roundTrip = refractionStage.trace(plan, {
  view: "hero", pixel: predicted.pixel, farDepthM: predicted.farDepthM
});
return {predicted, roundTrip};
```

Without `goals`, all targets must project inside the frame through both apertures. Otherwise, each selected goal can constrain its subregion and apparent pixel-shift range. Models are chosen from the **supplied** views by greatest minimum window clearance among passing goals, keeping authored order for exact ties. Other targets remain inspectable even if not required or not framed. `inspect` and `trace` use the original plan object from the same script.

## Geometry and refusal

For a point-to-point path, the tangential quantity `index × sin(angle)` is conserved at parallel boundaries. The solver brackets the one value for which the layer transit lengths sum to the target's lateral displacement. It verifies the residual instead of falling back to a guessed near-critical solution. Entry/exit world coordinates, incidence and emergence angles, geometric path length, index-weighted optical length, and the pixel offset from the hypothetical straight reference are separate quantities. A missing straight projection is not a zero-shift measurement.

The inverse call starts from a calibrated pixel and propagates toward a far-side axial plane. `farDepthM` is measured **from the exit face** (or from the sole interface if thickness is zero), along the normal. It can return total internal reflection at the entry or the exit, a critical/grazing ray, or an aperture miss without fabricating a world endpoint. For a known planned intersection, tracing its pixel to the same depth yields the original target within numerical tolerance.

The model has no Fresnel intensity, polarization, dispersion, wavelength effects, rough surfaces, sidewalls, ripples, physical occlusion, lens distortion, light transport or game-specific screen-space effects. It does not show what a material actually renders. Every output reports `executed:false`, `visualConfirmed:null` and `worldClearance:null`.

Run `node --test tools/tests/refraction-stage.test.mjs` to check the analytic relation, planar inverse agreement, entry/exit distinction, critical refusal, and the public disconnected MCP.
