# Scene Docket: close staging evidence gaps without guessing

Scene Cartographer can turn one displaced depth pair into a checked support pack. Scene Docket continues that work when the evidence arrives in pieces. It retains each independently checked observation, proposes where more evidence is needed, and separates a grounded preview from a draft that is eligible for offline review. It does not collect the evidence, change the layout brief, choose unoffered placements, or touch the game.

## Start with the authored choices

Read sceneDocket.schema() for the complete public contract. Use an auteur.scene-docket/1 brief with:

- One world XYZ floor lattice in metres: origin, size, spacing and the absolute ground-height band. Rows increase world Y. The lattice cannot change midway through the docket.
- The ordinary Ground Fit layout, datum anchor, foot patches, explicit world keep-outs (even if empty) and one to six allowed candidate poses. No supplied obstacle is treated as observed or removed. Each candidate has an ID, XY and yaw. The saved scope always checks that candidate's solved datum. Add up to three explicit world XYZ offsets relative to the datum to request representative scope at marked entrances, working edges or controls. These are sample points, not a proof over the space between them.
- A survey policy naming relevant loaded entity kinds, the maximum historical age, a request radius and optionally offered survey centers. A reported complete sample is only a saved, named pool footprint at those points. It does not mean the site is empty, the floor is clear, or the simulation is running.

Use sceneDocket.start(brief, round) with one named round. A round can supply a calibrated depth bundle in the public depthSurvey.solve shape, saved auteur.survey/1 pages, a stated historical asOfMs clock, or a combination. Either raw calibrated depth or the original compatible depth attachments are accepted in the same MCP invocation. A depth bundle by itself may leave a placement exploratory. Empty initial evidence is allowed and produces acquisition guidance, not a ground estimate.

### Continue rather than restart

1. Read the candidate summaries and use sceneDocket.inspect(docket, id) for the corresponding surface or saved-scope gap. A preview is returned only after full modeled placement and footing checks pass.
2. Supply your next evidence with sceneDocket.advance(docket, round). It can append another separately checked reference plus displaced witness, add strictly newer saved survey pages from the same declared session/build/runtime, or advance the stated review clock to expose stale records.
3. Reinspect the candidate. A new accepted capture and a new relevant saved page are separate events. Either can change a result. The earlier receipt remains intact; it should not be used to claim current eligibility after a later round revoked it.
4. Use sceneDocket.handoff(docket, id) only for model_review_ready. Use sceneDocket.wirePage for the exact JSON bytes and sceneDocket.check with the retained brief and original ordered rounds to re-evaluate the package independently. If the original depth references were MCP attachments, recreate those inputs with the original content before replaying.

A brief is limited to six rounds, four depth bundles, twelve saved pages, up to 17×17 shared lattice vertices and small authored candidates. Failed depth observations remain recorded. An exact repeated depth bundle cannot count as new evidence.

## What becomes reusable

Each depth bundle first runs Scene Cartographer's full-triangle checks. Later evidence can fill a localized hole only if a full triangle was supported by at least one independently checked bundle. Three supported corners drawn from different partial captures are not enough. Recorded neighboring heights must agree within the stated merge tolerance. Conflicts quarantine incident triangles; a later source cannot silently replace an earlier disagreeing surface. Any retained merge adds measured geometric uncertainty to the Ground Fit surface band. Recomputed slopes must remain inside policy. The published grid is masked conservatively so the ordinary Ground Fit triangulation cannot recreate a rejected triangle.

An auteur.scene-docket-handoff/1 artifact contains the exact checked height lattice and its admitted triangle owners, conflicts, revision evidence hashes, candidate-specific saved scope, the unchanged authored world reservations, and the scoped setLayout draft. It is an input for offline downstream planning and review, not authority to build, move, map the whole world, or declare the layout visually successful. A model fit with missing, partial or aged required saved scope is an exploratory preview; it cannot emit a checked handoff. New contrary evidence or a clock advance can remove eligibility without erasing the earlier proof.

Across MCP calls, decode each base64 page separately, concatenate bytes in offset order, and verify the wire SHA-256 before parsing. The artifact has its own canonical content seal. Replay verifies the original inputs and computed draft, so a changed artifact does not pass merely because somebody rehashed it.

Run node --test tools/tests/scene-docket.test.mjs. Tests use fictional tilted depth samples and explicit saved simulator pages. They exercise acquisition, candidate-specific promotion, rival depth and later scope revocation, authoring refusal, exact wire bytes and replay through the public disconnected MCP. No live capture, game render or deployment has been verified.
