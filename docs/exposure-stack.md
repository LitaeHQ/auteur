# Exposure Stack: recover relative intensities from controlled brackets

A tone match can tell you two shots are brighter or darker, but it does not recover the highlight values hidden by an 8-bit image. Exposure Stack combines **registered, supplied bracket frames** whose exposure factors and response are already known. It can output a supported relative intensity above 1.0 at the reference exposure, alongside separately evidenced dim areas. It does not infer a camera curve or claim HDR playback.

## Collect a valid bracket

- Lock the scene, camera, crop, per-channel white balance and tone response. No movement, registration, changing lighting, local tone mapping, or automatic exposure inside an input frame is assumed. The declared exposure gain of a frame is `2 ** ev`, with 0 EV defining the chosen reference. Every frame uses either known linear RGB codes (`linear8`) or the sRGB transfer function (`srgb8`), not a guessed curve. A game screenshot that has already been tone-mapped or color-graded is **not** an exposure-bracket measurement.
- Supply two to four build frames and one or two withheld witnesses. Choose exposure spacing so that each pixel channel you want recovered has at least two in-range build observations and at least one separate in-range witness. Where one region is too dim at a low exposure and another too bright at a high exposure, a second witness on the other side can cover those areas. Witness results never take part in the fit, and their EVs must be separated from all build EVs. Byte-identical decoded plates or repeated exposure settings are refused.
- Mark one to four stable textured control patches in the registered source canvas. They need enough recovered pixels, local contrast and edge texture to pass; a blank crop does not confirm registration or a scene. Controls are allowed outside the final output crop. Any failed control withholds the radiance and preview for the entire stack.
- Width and height must each be 8–480 pixels, up to 76,800 total. Crop/control rectangles are integer `[left, top, right, bottom]` with the last column and row excluded. Source frames accept a packed row-major `{rgb8: base64}`, an opaque `{png: base64}`, or a current `{image: N}` PNG attachment. No indexed inputs, altered color profiles, animation, or alpha data. The declared response may not contradict an explicit PNG sRGB tag.

```js
const merged = exposureStack.solve({
  width, height,
  encoding: "srgb8",
  frames: [
    {id: "low", role: "build", ev: -2.5, image: low},
    {id: "lowerMid", role: "build", ev: -1.5, image: lowerMid},
    {id: "upperMid", role: "build", ev: .5, image: upperMid},
    {id: "high", role: "build", ev: 2, image: high},
    {id: "lowCheck", role: "witness", ev: -2, image: lowCheck},
    {id: "highCheck", role: "witness", ev: 1.25, image: highCheck}
  ],
  controls: [[0, 0, 8, 8]],
  mapWhite: 4
});
if (merged.state === "blocked") return merged;
const readings = exposureStack.probe(merged, [[14, 8], [31, 17]]);
return {merged, readings};
```

Per channel, each build sample limits the allowed linear value after undoing its exposure. Codes near the floor and ceiling are **bounds only**, never point estimates. Two separated in-range observations are required. The returned estimate is a least-squares fit constrained to their intersected interval and the other build bounds. The stack validates the **actual quantized output candidate** against all withheld observations, not the pre-export floating value. A witness can veto a pixel, but cannot move the estimate toward itself. If any RGB channel is contradicted or lacks support, the entire pixel stays unknown.

Defaults: `low8:10`, `high8:245`, `fitTol8:1`, `witnessTol8:2` in original code values; `minBuildSpanEV:.5`, `minWitnessGapEV:.3`, `minControlSupport:.85` (fraction). `mapWhite` sets the 16-bit map's white value in reference radiance units (default 8, configurable 1–64). Results outside the selected export range, or without any 16-bit value compatible with the fit interval, remain unknown; nothing is clipped to look more complete. `previewEV` changes the SDR preview only.

## Read the outputs

- **Radiance map:** 16-bit RGBA PNG of numeric scene-relative data. Decode a valid channel as `code16 × mapWhite / 65535`. No sRGB tag: do not color-manage, auto-level, or treat this file as a viewable HDR attachment. Interpret RGB only where 16-bit alpha is 65535; unsupported alpha is 0 with zero stored RGB. Keep the report's scale with the image.
- **SDR preview:** conventional 8-bit sRGB RGBA PNG with a simple luma-based shoulder applied to the radiance values, for browsing. Its lightness is not a measurement.
- **Evidence map:** a separate PNG for supported, weak build, build conflict, weak witness, witness conflict, or export range. A blocked control may still return this diagnostic without color images.
- **Probe:** accepts up to eight absolute source-pixel coordinates inside the exported crop and the original in-memory receipt from the same script. It gives the actual stored integer codes, decoded linear values, and the separate build-only admissible intervals, or explicit unknown reasons.

Both calls report `visualConfirmed:null` and `executed:false`. The inputs are supplied, not authenticated acquisitions; even an accurate reconstruction is not calibrated nits, exposure hardware proof, registration proof, or live Story Mode evidence. Run `node --test tools/tests/exposure-stack.test.mjs` for direct numeric assertions and a disconnected public MCP run with three CRC-checked PNGs.
