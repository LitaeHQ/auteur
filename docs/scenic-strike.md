# Rehearse a reversible virtual set strike

**ScenicStrike** clears a supplied fictional display into a finite set of
authored storage slots, then shows the exact checked return. Use it when
removing one part exposes another, and a slot that fits the first loose item
may be the *only* one that can fit a later, larger part. It searches both
the slot assignment and the order, rather than accepting a convenient first
move and discovering only afterward that the rest cannot be staged.

Start with [SetLayout](set-layout.md). For each part to be extracted, give
the exact eligible slot IDs in preferred order. Every selected part must
currently rest on a modeled support. To extract a part supporting other
parts, include **all** its supported descendants in the strike. They move
first as separately checked leaf operations. Each rack remains fixed and
never belongs to the dismantled group.

    const brief = {
      anchor:"deck",
      volume:{min:[-3.3,-2.05,0],max:[3.35,2.4,2.8]},
      items:{
        label:{slots:["wide","narrow"]},
        tray:{slots:["wide","narrow"],after:["label"]}
      },
      slots:{
        wide:{support:"wideBed",at:[2.15,.66],insetM:.03},
        narrow:{support:"narrowBed",at:[1.65,-1.15],insetM:.04}
      },
      clearanceM:.025
    };
    const plan = scenicStrike.plan(layout,brief);
    return plan;

**at** is the desired item pivot XY in the common stage datum, not a room
discovery query. Each authored slot may park at most one leaf. The actual
shelf must fit its box with the declared inset; two nominally distinct slots
can still interfere and are checked against the changing set. **after**
adds exact manual precedence constraints, but cannot contradict the support
ancestry. There is no implicit group carry, deletion, teleport or motion of
a fixed rack.

## What is proved

1. Check the original set, deliberate scope, distinct authored slots and the
   combined support/precedence order. Report a missing supported descendant
   or cycle without planning any motion.
2. On each branch, try one currently removable leaf and an offered unused
   slot. [LiftStage](lift-stage.md) plans and verifies the entire individual
   virtual lift and settlement with the exact current scene occupancy.
   If a locally good parking choice blocks a later extraction, backtrack.
3. Independently validate the finished saved sequence's source/destination
   content digests and each actual continuous move in the same scene.
   Reverse the operations: the next inverse cannot start unless all later
   moves have already returned the exact occupants required by its
   checked destination snapshot. Return the final exact original layout.
4. Compose the individually verified waypoints into one editable GLB with
   explicit station holds. First the leaves park one at a time; the final
   set holds; the inverse brings them home in reverse order. Fixed set
   pieces stay fixed.

The search covers up to six selected pieces and nine slots, only the offered
assignments and author-supplied geometry. **maxStates**, **maxTrials** and
**maxBands** bound the search. If a local geometry or animation limit leaves a
candidate unresolved, report **inconclusive**, not that a strike is
impossible. **blocked** means rejected inputs or no complete checked
assignment under the supplied scope and completed search. No shortest
physical plan, load capacity, measured runtime scene, or actual game
execution is implied. **travelMps**, **pauseS**, and **turnaroundS** describe
only an authored animation. Rotation, real load handling, simultaneous
moves, unknown clearance, and external staging are out of scope.

## Transfer & verify

Use **scenicStrike.step(plan,0)** to read the first exact transition without
expanding the entire report. **scenicStrike.handoff(plan)** contains each leaf
receipt and both directions, the assignments, the parked SetLayout and exact
editable proxy source. Recheck with **scenicStrike.check(layout,brief,handoff)**.

    node tools/export/export-scenic-strike.mjs plan INPUT.json new-review-folder
    node tools/export/export-scenic-strike.mjs check INPUT.json new-review-folder

INPUT.json holds **{layout,brief}**. The output folder contains
**handoff.json**, **destination.layout.json**, and
**strike-and-restore.glb**. Keep the original INPUT.json for replay.
The check uses modeled motion and exact artifact bytes; it does not watch
footage or use a game bridge. Blender or another editor can open the
figures independently without granting the project any control of a game
or an actual construction site.
