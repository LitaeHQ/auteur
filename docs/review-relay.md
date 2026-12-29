# Review Relay: keep native review edits useful when evidence changes

Review Relay connects original First Look receipts to native EditTime, Editorial Turnover and Review Press planning. It distinguishes “this short proxy review still matches” from “this scope of placement evidence is current in the supplied docket.” A changed scope can block a clip without erasing its authored place in the edit or all the other work around it. Nothing here substitutes contact sheets for video, manufactures sound, verifies a live world, or approves release.

## Declare the cut once

Read reviewRelay.schema(). An auteur.review-relay/1 brief names the reduced rational native edit rate, optional globalStartFrame, named source slots, and ordered clips.

- A source slot is {group,candidate,firstFrame,frames}. The group points to one original First Look receipt for one authored Docket identity. All aliases from the same Docket must use that group, so a refresh cannot leave a hidden stale alias. The candidate must be offered by the original First Look. A source's declared full sample window and exact reduced clock must match the candidate's actual accepted First Look, not just its duration or a displayed rounded FPS.
- A clip is {id,source,from,to}. The half-open from/to window is on the absolute authored First Look timeline. The generated editorial clip uses a zero-based source trim within that declared window. The portable source proof states the absolute origin. Review Relay verifies those integers with real EditTime and does not create samples between them, retime a proxy, or create a missing source clip.
- Bind every group at start with reviewRelay.start(brief, originalLooks). A still-exploratory First Look may be registered, but no clip from it is currently bound. reviewRelay.frame(original, n) still gives the intended exact address and whether it is unbound.

## Refresh only the evidence that changed

Use firstLook.follow with the updated original Scene Docket, then pass the new original First Look for the affected group to reviewRelay.refresh. A group can only advance to a strict descendant with the same authored First Look brief. Copied results, rival branches and older clocks cannot regain approval. The previous Relay receipt remains inspectable as historical evidence.

All sources in the updated group are dereferenced and checked. Deltas separate:

- A withdrawn scoped approval: only the associated clips become unbound and their adjacent edge recipes wait. Global edit time and unrelated recipes stay put.
- Newly accepted or optically changed evidence: review the updated First Take digest and adjacent edges. The edge remains an editorial recipe, not an actual visibility or continuity verdict.
- Renewed or restored scope with identical spec, attempt and exact PNG hashes: the same historical proxy bytes can be reused after the new proof passes. A fresh exact provenance stamp must still accompany the handoff. A change to a neighboring Docket page alone does not force the unchanged clip’s proxy back through review.
- A still-unbound source: its precise next action is reported. The relay does not quietly use the previous clip or pick a different stage.

## Hand off a whole cut or a healthy island

A full handoff is offered only when all authored clips are currently bound. If some become unbound, inspect the named ready islands, which preserve the original global start and explicitly list excluded unbound clips. Ask for the exact island; the tool never compacts a missing clip into a neighbor or presents an island as the whole edit. Keep the portable packet and the current original First Look evidence for a fresh agent. reviewRelay.check recomputes the handoff; old or edited packets do not pass simply because their hashes are plausible.

For lossless transfer, decode each reviewRelay.wirePage base64 slice separately, concatenate bytes in offset order, then compare the SHA-256. The resulting exact packet includes the scoped source holds, native clip/cut recipes and a turnoverSpec. Use the existing tools/export/export-edit-otio.mjs --spec TURNOVER.json --out REVIEW.otio to write a normal placeholder timeline, not a proxied real video. Its MissingReference entries are intentional. The archive produced by FirstTake may decorate a review as a separate attachment, but it is never a video source.

To obtain a new Review Press planning receipt, supply an explicit revision and SDR transfer via reviewRelay.finishPlan, with an island ID if appropriate. This invokes the existing frame and PCM recipe at the declared supported Review Press rate. A separate local media procedure must supply independently verified real pictures and sound; not even a completely scoped proxy edit verifies their bytes, fidelity or playback.

Run node --test tools/tests/review-relay.test.mjs. The fictional test uses an immutable native first-look cut, exact First Look roles and views, scope-only renewal, loss and restoration, untouched neighboring clips and cut edges, scene refresh lineage rejection, and a cross-invocation exact placeholder handoff.

A one-frame island keeps its original half-open editable placeholder and global
address. `finishPlan` reports that Review Press needs at least two frames and
withholds the separate media recipe. An unsupported rate or oversized edit is
also named explicitly. Keep the exact placeholder; author a different cut if
needed, never pad or stretch the existing review to get media.
