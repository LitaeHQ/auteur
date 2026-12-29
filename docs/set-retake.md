# Rehearse one explicitly offered same-shot scenery repair

[SetBrief](set-brief.md) can establish that a pair is diagnostic even when each
FirstTake looks acceptable: an unchanged withheld control may have lost enough
visibility that a like-for-like comparison is weak. **SetRetake** is a bounded
offline follow-up. It preserves the exact diagnostic, original baseline proxy,
camera, edit clocks, role bindings and thresholds while it tries **only**
author-nominated displacements of the selected variant's authored scenery.

Keep the original [SetScreen](set-screen.md) comparison brief and receipt, the
SetBrief selection, and the diagnostic card. Supply them as
**{comparison, receipt, selection, card, offers, policy?}**. The baseline must
have passed its individual checks under this locked view; the selected card
must be diagnostic. The same candidate name survives, but revised authored
content gets new hashes. The original source and card are never edited.

    const input = {
      comparison, receipt, selection, card,
      offers:{
        westGap:{moves:{baffle:[-.60,0]}},
        eastGap:{moves:{baffle:[.65,0]}}
      }
    };
    const plan = setRetake.plan(input);
    return plan;

Each of up to six alternatives contains one to three exact **[dx,dy]**
offsets in stage-local metres. Only existing top-level authored props can be
shifted. A support-root move carries its whole stack; a child, source survey
object, baseline prop, new role, camera or world control cannot be separately
moved. If the original SetJourney applied a previous explicitly offered
correction, its elected offsets are baked into the new authored draft before
the new offer is evaluated. Other old fallback repairs are not available for
automatic re-selection. This is a new static endpoint, **not** a planned
collision-free movement between endpoints.

After replaying placement and the modeled route, SetRetake independently checks
every transformed role and reconstructs the SetBrief pair. A repair is
**eligible-for-offline-review** only when:

- the same authored stage, withheld witness and reference variant remain exact;
- the route is identical, and a previously representable prefab remains so;
- the fresh paired card is ready for proxy review, and no existing target or
  control loses visible pixels or the visible fraction at any sampled frame;
- at least one original hard failure recovers or an original control
  confound improves measurably.

The default maximum XY shift is 1.5 m, and a better control fraction must
gain at least 25 permille when resolving that kind of prior discrepancy.
For a control centre issue the measured centre discrepancy must shrink by
at least 0.5 pixel; for a projection size issue by at least 25 permille.
Optional **policy.maxShiftM** (up to 3) and **policy.minControlRecoveryPermille**
change the authored bounds. If genuinely acceptable, use
**policy.route:{kind:"same-openings",maxExtraM:0.80}** instead of the default
**{kind:"exact"}**. The detour must be independently replayable, use exactly
the old openings and remain within the added length budget. This is modeled
clearance only, not a guarantee of actual traversability.

An individually passing retake that recovers the control but shrinks the
target, for example 140 → 116 visible proxy pixels, remains **diagnostic-only**.
No result silently selects an implementation. After reading the choices,
retrieve the exact eligible choice with **setRetake.handoff(plan,"westGap")**
and **setRetake.firstTake(plan,"westGap")**. The latter is normal FirstTake
input; another editor does not need to reconstruct a camera from a note.

## Transfer & verify

    node tools/export/export-set-retake.mjs review retake-input.json
    node tools/export/export-set-retake.mjs plan retake-input.json new-handoff-folder westGap
    node tools/export/export-set-retake.mjs check retake-input.json new-handoff-folder

The folder contains only new, pinned JSON: **comparison.json**,
**screen-manifest.json**, **selection.json**, **card.json**, **first-take.json**
and **retake.json**. Keep the original retake-input.json for independent
**setRetake.check(input, receipt)**. To make review artifacts, run
**export-set-screen.mjs plan** with the revised comparison, or use ordinary
**firstTake.rehearse** with first-take.json. SetRetake does not publish, move,
replace or store upstream media. A checked retake does not imply game-state,
runtime placement, continuous motion, visual judgement or game approval.
