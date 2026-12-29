# Compare set variants on one camera rig

A fresh agent can get two or more authored alternatives from a sketch to a
like-for-like review without moving a single game object. First plan each layout
with [SetJourney](set-journey.md). The same immutable supplied survey, motif,
stage, walls and travel brief must be used for every alternative. Repairs and
authored set geometry may differ. Exact same-scope pairs from SetPortfolio are
also suitable. A comparison rejects a different survey scope instead of hiding
a changed occupancy condition.

1. For each alternative retain the **original brief** and its
   **auteur.set-placement/1**. Give a stable semantic name to each target
   even if the piece is renamed in a different layout.
2. Describe one to three cameras in shared stage-local XYZ metres, with positive
   Z up. Supply exact, reduced edit rate and first frame, a fair camera preference
   order, and at least one withheld survey marker as an unchanged control.
   An optional named survey row may be included as an opaque proxy blocker.
3. Call **setScreen.plan**. Inspect route/assembly differences and the exact
   per-case witness matrix. **shared-view** identifies the first author-ordered
   view that passes every threshold in every compared case. **no-common-view**
   is an honest diagnostic: don't compare separately chosen views as if they were
   the same shot. **blocked** means replay, common scope or candidate geometry
   failed before a comparison was produced.
4. Send **setScreen.firstTake(plan, caseId, view?)** straight to
   **firstTake.rehearse(spec)**. If no common view passed, pick a named diagnostic
   view explicitly. It is the same authored shot, not a reconstruction from a
   human description. Camera tools expecting game-world XYZ can consume the
   receipt's **rig.worldViews**; FirstTake and the editable GLB use the small
   common stage-local frame. The GLB uses glTF's standard Y-up conversion.

## The exact brief

Provide format **auteur.set-screen-brief/1**, baseline candidate ID, and
two to four named cases of **{brief, placement, roles}**. Each **roles** map
binds exactly the target check names to distinct authored roles in the case.
Example with two alternatives built in the same source room:

    function planned(brief, hero) {
      const p = setJourney.plan(brief);
      if (p.state !== "planned") throw Error("Placement needs work");
      return {brief, placement: setJourney.handoff(p), roles:{hero}};
    }
    const input = {
      format:"auteur.set-screen-brief/1",
      baseline:"amber",
      cases:{amber:planned(amberBrief,"stand"), blue:planned(blueBrief,"display")},
      rig:{
        clock:{source:"shared-rig",num:24,den:1},
        frame:12,
        order:["front","side"],
        views:{
          front:{pos:[0,-6,2],target:[0,0,1.2],fov:48},
          side:{pos:[-5,-4,2],target:[0,0,1.2],fov:48}
        },
        controls:{token:"survey-withheld-id"},
        checks:{
          hero:{minPixels:20,minVisiblePermille:800},
          token:{minPixels:4,minVisiblePermille:650}
        }
      }
    };
    const plan = setScreen.plan(input);
    return plan;

**minVisiblePermille** is the visible fraction of projected proxy pixels
(800 is 80%). Optional **safe:[left,top,right,bottom]** uses normalized image
coordinates. **fov** is vertical FOV in degrees; optional **rollDeg** is an
authored angle. Every role is evaluated in both consecutive hold frames.
Optional **size** is 96–160 × 64–96, default 128 × 80. The comparison can show
one to three target roles, one to two controls and up to three explicit opaque
context rows, with a combined cap of twelve boxes including **all** authored
props. Roles and cameras have distinct names. A control must come from the
motif's withheld set, not a fitted marker, an estimated copy, or an authored
prop that changes between variants. Other survey rows, walls, keep-outs and the
floor are not rasterized merely because they constrain placement; the receipt
lists the rendered context and omitted survey rows. No optical offset,
transparent or game-material assumptions are made.

## Transfer & verify

    node tools/export/export-set-screen.mjs plan comparison.json new-review-folder
    node tools/export/export-set-screen.mjs check comparison.json new-review-folder

Keep comparison.json with the folder. The export writes:

- **manifest.json**: exact shared frame and thresholds, per-view failures,
  witness parity at every camera, case placement hashes and each artifact hash.
  A candidate's **delta** compares stock, support, extent, scale and pose against
  the baseline; it is not an executable reset sequence. Route length, selected
  openings and exact modeled route equivalence are separate.
- **NAME.brief.json** and **NAME.placement.json**: independently replayable
  using **setJourney.check**, or **export-set-journey.mjs check**.
- **NAME.VIEW.take.json** and **NAME.VIEW.proxy.png**: the exact standalone
  FirstTake specification and its reproducible two-frame labeled proxy image,
  for every case and every attempted view (including failures). The standalone
  attempt digest in the manifest is the one for **archive-first-take.mjs**.
- **NAME.editable.glb**: editable candidate boxes plus the common proxy witness
  boxes and cameras, at their same local poses. This is a geometric editor
  handoff, not a Blender/GTA rendering guarantee.

Transfers are never merged into an existing directory. **check** takes a new
look at the *original* briefs and all media, not just at the checksums written
into the manifest. Edited, missing, stale or substituted artifacts fail. If
you change a camera threshold, placement, route or survey, plan a new review.
The declared frames are two identical static holds, not an animation or a test
of continuity. Neither a shared passing view nor a checked manifest establishes
live clearance, normal gameplay, camera reachability, rendered appearance,
human review, or permission to build.
