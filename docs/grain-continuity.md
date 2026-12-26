# Grain Continuity: bring measured texture across a clean edit

Use Grain Continuity when a new clean render looks too smooth beside an existing shot and you have both the finished grained shot **and its aligned clean version**. It makes a bounded luma-only texture match on a *different* actual target clip. The deliverable is a lossless, exact-clock PNG-in-MOV and a decoded-media evidence report, not a filter preset with an unchecked intensity slider.

The tool does **not** copy a noisy picture, pull noise through edges, alter exposure or tint, infer sensor noise from an ordinary shot, perform a grade, fix an off-register plate, or make a claim about a game or the subjective character of real film grain. This is a deliberately constrained continuity pass for additive SDR picture texture.

## Prepare the three inputs

1. Export still-frame-compatible, silent RGB24 PNG-in-MOV: a clean reference, the identical image sequence with the intended grain, and a different clean target. Keep the same upright raster, square pixels, explicit CFR at zero, and declared SDR transfer. Copy relevant audio separately in the edit. The command refuses extra tracks, nonlossless encoding and conflicting color tags rather than dropping or changing them. Pin the local files by SHA-256; paths are relative to the manifest and cannot resolve outside it.
2. Choose 3–6 luma centers for the reference. Each measurement window must contain all the nominated tone levels within ten 8-bit codes. Supply broad enough shading patches to measure the texture rather than a lonely pixel or a label. The fitter uses one fixed spatial/temporal model with separate measured amplitude at each luma center and a linear gain between centers.
3. Choose disjoint training and later held-out frame spans from the paired reference, e.g. [0,12) and [12,24). Mark a target check box containing the same nominated tones and a separate 2D control to leave untouched throughout the target. Leave room for the four-pixel feather. Reset temporal grain at actual target cuts by listing those zero-based frames including zero. The result uses the original target presentation times exactly.
4. Save the same manifest you pass to the public `grainContinuity.plan` if you want to check its bounds first. That call only validates authoring and reports which windows you asked for. It doesn't read any picture or promise that the evidence will pass.

```json
{
  "format": "auteur.grain-continuity/1",
  "title": "Night arrival",
  "rate": "24000/1001",
  "raster": [128, 80],
  "transfer": "srgb",
  "levels": [30, 96, 158, 220],
  "seed": 8675309,
  "reference": {
    "clean": {"file":"plates/reference-clean.mov","sha256":"<clean reference SHA-256>"},
    "grain": {"file":"plates/reference-grain.mov","sha256":"<grained reference SHA-256>"},
    "frames": 24
  },
  "learn":   {"span":[0,12], "box":[12,8,96,64]},
  "heldOut": {"span":[12,24],"box":[12,8,96,64]},
  "target": {
    "clean": {"file":"plates/target-clean.mov","sha256":"<clean target SHA-256>"},
    "frames": 24,
    "cuts": [0,12],
    "protect": [[0,0,6,8]],
    "check": {"span":[0,24],"box":[12,8,96,64]}
  }
}
```

```sh
node tools/post/grain-continuity.mjs --spec grain.json --out fresh-grain-directory
```

## What earns the deliverable

The command compares **actual decoded pixels** of the clean and grained reference, measuring residual bias, strength by luma, chromatic contamination, correlation with local clean-image structure when present, and spatial and temporal correlations at two distances. It fits the limited separable grain model only on training frames. The disjoint later frames must fit that **unchanged** model before the target is opened for finishing. A grained frame frozen across time can have the same intensity and texture as training and still fail the temporal check. Alignment mistakes, time-variable grain and color changes are not eligible for this model.

It synthesizes a reproducible luma-only residual on the clean target and refuses to squeeze saturated output channels into range if that would materially change the result. It encodes the MOV, decodes it again, checks exact picture clock and RGB frame hashes, measures the delivered texture over the target check window, and verifies **every** protected pixel and per-pixel RGB channel difference against the original target. Equal code changes in all channels preserve channel differences; they don't guarantee constant perceived chroma or unchanged local noise floor.

A pass writes `grained.mov` and `grain-proof.json` into a fresh directory. The report binds exact files, clock, observed statistics, training/held-out windows, delivered RGB identity and protected pixel count. An evidence refusal exits 2 with a diagnostic and no output folder; invalid setup, conflicting format, existing folder or decoder errors exit 1. You can hand the accepted clip, clock, transfer and SHA-256 to editorial. Check the texture by eye where shot intent, display processing or lossy downstream encoding matter.
