# First Look: from staged evidence to an honest proxy review

A plausible contact sheet is not enough to hand off a set. An exact modeled floor and saved survey are not enough to claim the shot looks right either. First Look connects the real Scene Docket, SetLayout and FirstTake, keeps those gates separate, and tells the next agent which one to revisit without touching the game.

## Give it one authored brief, not permission to improvise

Read firstLook.schema(). Use an auteur.first-look/1 brief with:

- An ordered list of up to four candidate IDs already offered in the original Scene Docket. The first passing candidate in that order is chosen. It never invents a new site.
- The exact authored source clock and two to six consecutive edit frame addresses, with normal FirstTake hard target/control checks. Every sampled frame must check a staged target and a distinct fixed world control. The world control can be a color card, a reference box or a visible prop that must stay unchanged.
- An initial world-space view and up to four explicit alternative views in authorized order. All candidates use those same views and control positions; switching stages does not move the camera, relax a constraint, or alter the frozen baseline.
- A mapping of opaque, fixed, authored world boxes using FirstTake's box contract, and optional colors keyed to staged prop roles. Include blockers that the author wants the proxy to model. Saved object sightings, depth evidence, floor interpolation and placement reservations **are not automatically made into visual blockers**. A physical obstruction outside the supplied model remains unknown.

The tool calculates each staged prop's actual rebased model bounds using the original grounded SetLayout, rather than asking the caller to supply duplicate world positions. It includes every staged prop or fails the 12-box budget. Estimated or placeholder geometry can produce a contact sheet but not an eligible handoff.

## Follow the evidence and keep what was already true

1. Call firstLook.plan(docket, brief). The output lists each placement, first failing proxy witness (role, frame and reason), passing view if any, and a prioritized next task. A passing proxy picture on an exploratory placement comes first for targeted saved-scope acquisition. A specimen with no usable model points at the missing floor; an optical failure with valid placement asks for an authored view revision, not just another survey.
2. Call firstLook.inspect(result, candidate, {attach:true}) to attach the actual FirstTake baseline image and the accepted authorized correction when there is one. The placement state remains in view. These are sample-frame opaque-box contact sheets, not game screenshots. Failed authored geometry has no contact sheet.
3. Add evidence through sceneDocket.advance. Call firstLook.follow with the new original Docket. The new receipt must be a strict descendant of the old one; a convenient unrelated stage report is not enough. This keeps placement, view, time and control choices frozen. The old result stays readable, and the new summary says which evidence changed and whether prior eligibility was revoked. Exact matching proxy computations may be reused within the same invocation; a changed witness is not carried forward as a pass.
4. Only ready_for_offline_first_look can produce firstLook.handoff. It needs both candidate-specific Scene Docket eligibility and FirstTake's complete sampled verdict. When neither site qualifies, no handoff is available. If new contrary floor evidence or aged saved surveys revoke eligibility, the prior package remains evidence about its own revision only.

## Use the review files

The auteur.first-look-handoff/1 artifact binds the exact Docket revision and handoff SHA, the saved point-kind scope, both proxy attempt digests and their PNG digests, the exact FirstTake input, and the supported local FirstTake draft archive argv. It records that the shot stays static between samples only as an authored choice, not as evidence about time or motion. Use firstLook.wirePage for lossless JSON transfer; decode each base64 page separately, concatenate bytes in offset order, then compare the wire SHA before parsing. firstLook.check replays both gates against the original Docket receipt and the retained shot brief. It rejects a now-ineligible candidate or a modified handoff, even if the altered JSON has been rehashed.

If you also want the ordinary local FirstTake draft archive, write the artifact's firstTake.spec unchanged to a new SPEC.json and replace SPEC.json/REVIEW.tar in firstTake.localProxyArchive.command with the actual paths. That existing archive tool independently reruns its exact proxy verdict and verifies the attempt seal. The archive contains the proxy images/review only; keep it beside the First Look JSON and the matching Docket artifact for end-to-end provenance. No file write occurs in the MCP review itself, and an archive never promotes a result to an in-game or human review.

Run node --test tools/tests/first-look.test.mjs. The fictional pavilion tests use staggered independent floor and nominal scope inputs, a fixed occluding screen, a protected world control, a baseline camera and an offered correction. The cases include a passing exploratory shot that cannot be exported, a blocked authored stage and a blocked view, correction with real before/after PNGs, a stale/different Docket, a revoked preferred shot, a surviving alternate stage, and exact cross-invocation packets.
