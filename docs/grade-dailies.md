# Grade Dailies: recheck the grade on a real supplied plate

A good chart fit is not the same as a good shot match. Grade Dailies measures actual SDR chart pixels, asks the existing Grade fitter and cube compiler for one guarded look, and then checks quantized pixels of that exact unchanged look against independent supplied reference plates. If the calibration survives only on the chart, it remains a diagnostic. Nothing here opens a game, detects alignment, guarantees real subjects match, or approves final color.

## Assemble a bounded proof

Read gradeDailies.schema() for the public contract. Use an auteur.grade-dailies/1 brief with:

- Explicit transfer:srgb, a short look title and the exact native proof viewport. Provide opaque 8-bit RGB/RGBA PNG bytes or reference original MCP image attachments. No rescale, assumed HDR, guessed profile conversions, file-path read or animation. Maximum 1280×720 and six million decoded pixels across the pairs.
- At least one pair marked fit and a separate, distinct pair marked withheld. Each supplies a candidate and reference PNG, an integer [left,top,right,bottom] candidate apply rectangle, and one or more unchanged textured controls. Supply equal-sized matched candidate/reference control rectangles, even if they are at different coordinates. The tool does not discover those correspondences.
- Across fit pairs, declare at least three train patches and two separate chartProbe patches. Each identifies equal-sized candidate and reference rectangles. Rectangles must be disjoint, including across fitting and chart-probe roles within either picture. The RGB medians of sufficiently flat actual chart regions go to the existing Grade fitter. A probe is a chart check, not an external withheld dailies pair.
- On every separate withheld pair, declare one or more corresponding textured checks. They must be inside the apply region and not overlap any protected control. Both role sets are kept distinct by decoded RGB digest; renaming or re-encoding identical pixels does not turn them into independent evidence.
- Supply the authored RGB proof domain and optional existing grade/cube policy. Use trilinear or tetrahedral explicitly if you need that precise reference sampler. Quantized error tolerances, minimum measured improvement and control texture requirements are author policies, not claims about display fidelity.

## What counts as a pass

The fitting stage rejects nonuniform chart patches and changed/featureless controls, runs the existing Grade and its own disjoint probes, then bakes its guarded cube. The cube is locked before checking any withheld pair. It is never refitted, reranked or repaired by its withheld residuals. On an external held-out pair, compare the actual quantized candidate-to-reference max-channel errors before and after the same cube. Every declared check needs texture, the required portion of pixels within tolerance and a real decrease in mean error. This catches changes that share almost the same patch average but disagree pixel by pixel.

Only pixels within the authorized apply rectangle can be transformed. Protected candidate controls are copied unchanged even if they lie inside that rectangle. Exterior and protected bytes are not touched by the composite. The paired protected patch is also compared to its independent reference and must satisfy the unchanged-control gate. A new picture, geometry displacement, unmodelled relight or changed protected widget can fail the test without implying a different grade would fix it.

Use gradeDailies.inspect for one pair’s chart/control or withheld witnesses. gradeDailies.render attaches an actual graded PNG; an image from a blocked proof is explicitly diagnostic only. If external evidence rejects the candidate, diagnose the measured error and acquire genuinely fresh independent plates before treating a different recipe as proved.

## Reuse the exact looked-at proof, not a vague approval

A passing gradeDailies.handoff returns an auteur.grade-dailies-handoff/1 packet. It binds exact supplied PNG hashes and measured chart patches, source/reference and painted check-region hashes, interpolation mode, cube SHA-256, composite PNG hashes and scoped color/layout limits. Use gradeDailies.wirePage for precision-preserving JSON; decode base64 pages independently, concatenate in offset order and verify the wire SHA. gradeDailies.check reruns the same fitting, cube and external withheld gates from the original supplied frames.

The existing exporter writes the exact portable cube, using the packet's cube.recipe as PROVED-GRADE.json:

    node tools/export/export-sdr-lut.mjs --spec PROVED-GRADE.json --out LOOK.cube

Compare its SHA-256 with the packet. A .cube alone specifies color math, not the apply rectangle or the protected masks. Preserve the separate masking instruction in any actual editor. A different interpolation implementation, monitor or HDR transform likewise needs independent proof.

Run node --test tools/tests/grade-dailies.test.mjs. Tests use actual supplied RGB8 PNG data, the existing fitted balance and guarded cube, independent textured held-out pixels, real PNG attachments, exact ungraded controls, duplicate decoded-source rejection and a wrong withheld case that cannot reselect the grade. No media file export, game access or approval is performed by the MCP planner.
