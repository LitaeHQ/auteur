# Hand off a set choice with an evidence card

**SetBrief** gives the next editor the exact reason an authored SetScreen
alternative is useful, uncertain, or rejected. It neither renders new kinds
of media nor approves a set. It reuses SetScreen and FirstTake, rebuilds the
proxy observations, and pairs the actual raster counts for **the same role,
same camera and same integer edit frame**. Geometry and route changes stay
separate from image observations.

When both variants pass FirstTake, an unchanged control can still lose enough
visible pixels to make the comparison misleading. For example, a small baffle
can cover 6 of 32 control pixels while the control still exceeds its original
30% threshold. SetBrief presents both the FirstTake pass and the 188-permille
relative loss, and marks the paired comparison **diagnostic-only** under its
default policy. It does not claim that the baffle worsens the real scene.

## Start with the checked [SetScreen](set-screen.md) input

Retain comparison.json and the original SetScreen manifest. Pass a selection
such as **{"caseId":"blue"}** to compare blue with that manifest's declared
baseline. Omit the view only when the original comparison identifies a common
one. To investigate a failed view, pass its exact shared-rig name explicitly.

    const p = setScreen.plan(comparison);
    const receipt = setScreen.handoff(p);
    const decision = setBrief.plan(comparison, receipt, {caseId:"blue"});
    return decision;

Within the same script, **setBrief.inspect(decision,"token")** provides one
role's two sampled frames and source links. **setBrief.card(decision)** returns
the portable **auteur.set-brief/1**. A downstream reviewer can call
**setBrief.check(comparison, receipt, selection, card)** without the original
in-memory session. It rebuilds the same camera inputs and rejects a different
clock, receipt, case, framing policy or altered row. A new review can be
authored under a different explicit policy, never swapped into an old card.

### Understand the verdict

- **ready-for-proxy-review:** both members of this specific pair passed the
  same FirstTake checks, and their unchanged modeled controls stay within
  comparative limits. See **rig.allCandidatePass** separately; this is a
  pair decision, not approval of unselected alternatives.
- **diagnostic-only:** a hard witness failed or an unchanged control changed
  enough to weaken this comparison. Keep both records; inspect the sign,
  mechanism and frame. The first-hand evidence fields disclose projected,
  visible, occluded and depth-tied pixel counts and threshold headroom.
- **blocked:** the requested comparison is not reproducible or lacks an
  exact allowed view. If the alternatives succeeded on different cameras,
  compare individual diagnostics, not those angles as if they were one shot.

The default comparative limits are control loss ≤70 permille of projected
visibility, absolute projected size change ≤120 permille of its baseline
projected count, and visible centre shift ≤2.5 authored viewport pixels.
An unmeasured control cannot pass. Optional **policy** fields are
**maxControlLossPermille**, **maxControlSizeChangePermille**,
**maxControlCenterShiftPx**, **minTargetShiftPermille** (default 50)
and **minTargetPixelDelta** (default 4). The target thresholds flag changes;
they do not authorize a scene or collapse occlusion and size into one score.
A change in projected size is different from a change in the proportion visible.
Centre shift uses the projected visible bounding rectangle; it is not the true
centre of mass of the exposed pixels. Counts come from two authored held proxy
frames, not two captures, continuity or motion.

## Export and give it to the next agent

    node tools/export/export-set-screen.mjs check comparison.json existing-review
    node tools/export/export-set-brief.mjs plan comparison.json existing-review/manifest.json selection.json new-card-folder
    node tools/export/export-set-brief.mjs check comparison.json existing-review/manifest.json selection.json new-card-folder

Send **handoff.md**, **card.json**, and the existing SetScreen review location.
The card binds the reviewed camera, baseline and alternate roles, two authored
proxy samples, write-free route replay, and exact upstream
FirstTake schema, observation and PNG hashes. The tool does not move or verify
files in that existing review folder; run **export-set-screen.mjs check** there
independently. The only output is a new bounded card folder (no overwrite).
The Markdown memo is regenerated from exact evidence fields and checked against
that card, not a separately editable authority.

A fresh review agent should start with the listed baseline and selected
**NAME.VIEW.take.json**. If an issue is flagged, inspect the semantic role and
named frame on both, plus the same PNG reference under the unchanged control.
Follow any need for an authored change through a new SetScreen comparison.
A passing card never implies a live game result, human acceptance, visual
quality, previously unrendered geometry, or permission to build, publish,
capture or operate a session.
