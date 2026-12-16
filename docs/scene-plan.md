# Plan a take before touching the scene

Ask the MCP `help` tool for `game.plan`, then use `run` with the script below. The planner works with the game closed. It does **not** call the game, load a scene, bind actors, open a recorder, run a recipe, save a plan or produce an executable script.

```js
return await game.plan(
  "Align a sign flush against the kiosk then film an orbit around the kiosk then push in on the lettering"
)
```

This draft separates three beats. Fit the existing sign before filming. Start the recording, orbit, stop that camera handle, and only then start a push. Finish the clip **before** restoring the sign. The clip does not establish that the letters were legible: inspect the pictures. No sign, kiosk, model, offset or camera path is assumed to exist.

## From intent to a reviewable order

Use `game.routes` for broader discovery. `game.plan` accepts a brief of up to 600 characters or 1–8 reviewed dotted call names in order. Separate prose beats with “then”, semicolons or ordinary sentences. Within a beat the English router may add checks, miss a clause or offer a related operation, not a literal interpretation. A recording covers that beat and the rest of the take. Use a list to resolve ambiguity, keep intentional repetitions or place the start boundary precisely:

```js
const p = await game.plan([
  "place.fit", "materials.palette", "capture.start", "journey.watch"
])
if (p.state === "blocked") return p.blockers
return { before: p.preflight, steps: p.steps, afterMotion: p.recheck, unwind: p.finally }
```

Here the observer watches an independently driven trip. It doesn't start a driver task. Check placement again after motion, while the placement token is still valid. Finish the clip by its own ID, undo the palette, then undo the fit. Return to the baseline pose and framing before any image comparison. If that is impossible, mark the comparison unconfirmed.

- **Preflight:** the listed calls are work still to do. Verify the intended build, offline Story Mode, one controller, subject identities, required helpers and permissions. A catalog entry is not a live capability, a nearby candidate is not a match, and absence from a survey proves nothing.
- **Steps:** read `help` for the named operations, including grouped references. `before` and `need` are per-step conditions; `verify` and `proof` identify evidence to obtain, sometimes *during* a step. An empty verifier list can mean inspect the result itself. Follow `close` before advancing; `loss` marks what cleanup cannot restore. No synchronization between serial steps is promised.
- **Recheck and finally:** IDs count from one and distinguish repeated calls. Recheck before undo. In one script, track returned handles, snapshots and even partial or error tokens by step ID. Use actual `try/finally`, guard each release independently and unwind only acquired resources. Report missing evidence, pending tokens and failed restores. A hard stop can interrupt cleanup.
- **Policies:** `{ readOnly: true }` rejects proposed scene changes and recording. Reads may still require live observations or pictures; use only audited pure readers and no camera-focus or save options. `{ requireUndo: true }` excludes known non-invertible actions such as driver task replacement, weather overrides or leaving a recording on disk. A scoped undo path is **not** a guarantee that cleanup will succeed. Neither flag is an execution sandbox.
- **Blocked:** no partial action list is returned for missing required references, unsupported calls, policy conflicts or detected ambiguities. Resolve the blockers and plan again. A draft is only a static checklist: it does not validate concrete arguments, deadlines, asset availability, identity, permission, actual visibility, success or restoration.

For a quick offline-only preview of other operations, request `await game.plan(["prefab.parts", "anim.rehearse", "game.lightPlan"], { readOnly: true })`. The output describes those three operations; it does not perform them.

## Find a partial check when the brief is blocked

```js
const brief = "Arrange seven bell ringers in a crescent with an open aisle; cut from a master shot to a close-up and keep the eyeline axis; then prove the soloist really smiles"
const p = await game.plan(brief)
return p
```

This stays **blocked**. There are no steps. Read each `review` span against
the original brief. Optional `leads` name offline checks you could investigate:

- For the crescent, `blocking.plan` checks offsets **you supply**. `blocking.fit`
  can try shifts against fixed keep-out circles, not certify a walkable aisle.
- For the cut, `coverage.edit` can test an axis on supplied boxes and views.
  `coverage.audit` compares the original edit with timed camera samples, not
  the actors' expressions.
- The last clause has no lead. A smile needs independent visual evidence.

`p.contractLeads` gives each check's scope once. For signatures, repeat the
first two lines and return `await game.contracts(Object.keys(p.contractLeads))`
**only if that index exists**. These names are a lookup set, not a call order.
Never feed the set back as a substitute for the brief: a draft for the named
checks would say nothing about the unresolved requirements.

The planner matches a small vocabulary of constraints, not every meaning of
a phrase. It may also offer leads alongside a draft, excluding methods already
in its steps. A lead needs a static reference, not a live game. Absent or
dynamic entries, exact call lists and briefs above the clause limit get no
such hints for those methods. Optional hints drop out rather than clip the
plan. Neither a lead nor its absence establishes support.

## Keep prerequisites separate from actions

```js
const brief = "Film the cyclists beside the market. Before filming, check that the camera path clears the awnings between keys. If you can't verify that the lead stays visible the whole time, report missing evidence."
return await game.plan(brief)
```

This stays **blocked**. The first span is the requested action, not permission
to record. The second flags a prerequisite and camera-path clearance. The
last flags continuous visibility and the requested report of missing evidence.
Each `review[].unmet` code is indexed to its original `span`. The output
doesn't copy the brief, resolve the scope of a condition or claim to understand
the rest of the text. A detected gate wouldn't become a second recording step.

- A `timeline.probe` lead checks a **supplied** camera track without playing it,
  in the loaded scene. Review path hits separately from view hits and compare
  their timeline intervals. Missing or unavailable evidence is not clearance.
  Sampled line segments cannot guarantee that a moving camera clears all
  geometry or that following a moving subject will remain safe.
- A `capture.observe` lead describes **optional later** observations, not
  footage already collected. Compare the actual pixels, timestamp known
  coverage against the same take, and report unsampled or unreliable
  intervals as unverified. A fresh still cannot establish continuous
  visibility or explain why the subject vanished between samples. If the
  request is to review saved footage, don't substitute a new capture.
- An `only if`, `unless`, or explicit prerequisite is not compiled into an
  executable guard. Decide what to do when a required condition is false or
  unknown. Don't use a separate draft to erase the obligation.

These are deliberately narrow checks for some prerequisite, collision and
continuity phrases, including in comma-separated clauses. Compare every
span with the brief; unrecognized wording can still leave requirements out.
At most eight methods fit in the index, with evidence leads for the detected
hard requirements first. As with the offline reference leads, a method
may be absent or unsuitable; only the user-supplied conditions and actual
evidence can resolve the refusal.

## Don't substitute a still frame for a timed hold

“Film two performers while keeping a third performer fixed in the frame”
stays blocked. The review span retains both the overlap and the requested
screen-space hold. It never turns them into a recorder followed by one
framing read. Choose a common clock, distinct roles, tolerances, intervals
and what to do if either requirement fails before authoring a take.

- For fixed **screen position or size**, use fresh images at identified times
  and measure the actual subject in them. A stationary actor can move across
  the picture if the camera moves. For an explicitly stationary box on a
  **moving camera path**, `dolly.plan` can test a projected height band on
  authored keys. It neither finds a fixed pixel position nor tracks a moving
  subject. Check clearance and footage separately.
- For a fixed **world pose or formation**, use `continuity.analyse` on
  actual timed pose samples or explicitly labeled provided samples. Check
  position and heading, or offset relative to the intended anchor, as
  appropriate. Two matching endpoints cannot rule out drift between them.
- To keep the **camera itself** fixed, verify its pose and lens throughout
  the timed evidence, not the cast's pose. To align **cues**, use
  `anim.rehearse` to check a proposed schedule. The schedule says nothing
  about when the actions actually played or whether they overlapped.

A lead is an independent, partial check. Neither the lead nor a successful
rehearsal supplies the missing interval, permission or evidence. Phrase
recognition is limited; compare the source spans even when a plan drafts.

## Separate static set geometry from the picture

“Design a static layout with two plinths around an anchor, export it as a
prefab spec, then keep the urn in the upper-right quadrant while the cart
rolls behind” has two different kinds of work. The layouts and timed
constraints stay unbound in prose; the plan doesn't build, move or film
anything. The review spans can point to these separate contracts:

- `setLayout.plan` checks supplied world anchors, model-local boxes and
  geometric clearances. `setLayout.export` reevaluates the **original spec**
  and can produce prefab input, subject to the model-estimate and
  omission checks. A successful export doesn't build a set or confirm
  support, actual collision geometry, or appearance.
- `composition.plan` gives a proposed take independent measurement lanes.
  Choose the screen region, overlap, role bindings and evidence thresholds
  yourself. `composition.audit` uses the original same-script plan and
  supplied common-clock receipts. Declaring a region doesn't align a
  camera, and supplied unclipped projections do not prove that the urn
  was visible there. Inspect the actual footage separately.

A subject can remain in one world position and still leave a screen
region as the camera moves. “Stationary on the left of the frame” may
therefore need both measurements. “Left of the plinth” is not a screen
region. Neither authoring lead removes an unmet obligation or authorizes
`stage.motionTake`; a disposable live take needs its own reviewed spec
and clear-stage confirmation.

## Reuse a set without treating it as observed

“Reuse the rotated display at the next stage, export the result, check the
destination marks, and frame the emblem as the cart passes” leaves the
transfer, placement evidence and timed picture unresolved. For the
recognized spans, compare the separate contract leads:

- [Rebase the static spec](set-layout.md#transfer-the-same-set-to-a-different-stage)
  with the intended destination anchor, origin and yaw. Replace destination
  world-fixed keep-outs explicitly. Do not copy the old venue's clearance.
  If the new `plan.ok` passes, retain `r.spec` for that destination.
- `setLayout.export(r.spec)` only prepares prefab input. `setLayout.check`
  compares the **intended** layout against independent pose, identity, model
  and same-sample scale evidence. Neither a ready export nor a prop held
  at its opening position establishes that it ever landed on its mark.
  Check the original conflict and missing-row reports, not a single Boolean.
- A framing requirement **when an event occurs** needs its own interval on
  the take clock. Use authored regions, roles and overlap rules with
  `composition.plan`, and actual supplied samples with `composition.audit`.
  A cut can also use `coverage.edit` with the planned `marks[role].box`
  (or a rebase's `plan.marks[role].box`), already scaled. Supply the views
  separately. A projected frame in the correct window does not show whether
  the emblem actually appeared. Review that interval of the original media.

For an explicit rehearsal checklist,
`await game.plan(["setLayout.rebase","setLayout.export","setLayout.check"])`
may suggest the rebase as an input source for both later steps. The export
result is a different schema and is **never** the check's input. Choose the
right spec and evidence yourself; the suggestion isn't an argument binding.
There is no build, set search or camera move in this checklist.

## Rehearse a prop score and the set separately

“Rotate the kiosk layout into the courtyard, slide the paper screen on a
beat while the lantern stays in frame, then reconcile the empty stage” is
not one approved action. The review spans can point to distinct offline
contracts:

- [`stage.motionPlan`](stage-motion.md) compiles separately supplied models,
  stage-local poses, timings and conservative pivot circles. If you mean
  the rebased set, its chosen anchor can supply the score's origin and
  heading. Its boxes, prefab props, and bindings do not become motion
  inputs. A planned circle sweep is not a map, wall, floor, or actual
  model clearance check. A blocked score has no tracks. Neither result
  moves props or shows anything happened on camera.
- [`setLayout.rehearse`](set-layout.md#rehearse-a-scoped-owned-set-without-running-a-take)
  can pin an offline draft for up to three modeled parts plus one new
  anchor. It keeps `execution:"blocked"`. A failed build can lose
  individual creation receipts; teardown can drop the record before
  each absence has been confirmed. Don't treat the draft as permission
  to build or delete.
- `setLayout.auditTake` takes that original rehearsal in the same **run**,
  the complete prior ledger (including gone identities), the exact build
  receipt, independent staged readbacks, and a later check of root and
  every part. A missing receipt is not reconstructible from names.
  Matching marks and clean-looking footage do not prove cleanup; a
  supplied absence cannot authenticate live ownership.

An [explicit offline checklist](#from-intent-to-a-reviewable-order) can
order rebase, rehearsal, audit and score review. Any suggested input is
only a candidate. The timing and screen hold still need their own
common-clock evidence and manual visual checks. No prose lead approves
`stage.motionTake` or a prefab build.

## Plan a practical lamp test without assuming it lights anything

“Choose an off-frame practical bulb for a locked camera at night, then
compare off, colour, off on a matte target and an untouched control” is a
blocked prose brief, not a light command. Separate the candidate geometry,
conditions, sample regions, off/colour/off **command** labels and desired
appearance. The plan must not change the clock or weather to make the brief
fit.

- [`practicalLayout.plan`](practical-layout.md) takes a fixed capture view,
  modelled fixture envelope and two deliberately separate stationary matte
  patches. It returns candidate marks and conservative interior sample
  regions, not a prediction of light falloff, shadow, clearance or an
  isolated control.
- [`practical.plan`](practical.md) validates a mark, nominated camera ID,
  non-grey RGB and disjoint target/control crops. A successful layout's
  `recommendation.takeArguments` are only unbound geometry and colour
  arguments. Supply the camera ID separately. For an offline rehearsal,
  the ID can be synthetic; the plan never checks that any camera exists
  or is leased. It doesn't acquire an image or read a lamp state.

If you later review a live test, require the same held camera and capture
window, an already loaded night-time site and stable weather. Inspect fresh
target and control images at each phase, their return to baseline, and
cleanup separately. Do not equate an off command with an observed dark
emitter, or a pixel change with confirmed colour, shadow or causal light.
For saved media, report missing phases or unreliable patches instead of
substituting a new capture. Neither reviewed planning call approves
`practical.take`, which has its own live prerequisites.

## Keep arrival separate from a timed cue

“Rehearse the host walking to a chalk mark and waving on arrival” is
**blocked**. The planner records the requested walk and the dependent cue
as separate unmet obligations. A fixed animation timestamp cannot stand
in for arrival. A game-authored scene point, pose write or idle clip is not
a way to walk a named actor to an arbitrary mark.

For a suitable short on-foot leg, look up `blocking.walkPlan` and
`blocking.walkCheck`. Read [how mark evidence works](walk-marks.md).
Supply the named role, world-space actor origins and tolerances. The
first call describes geometry and an **unsupported** movement provider;
it doesn't bind actors, move them or provide collision clearance. The check
consumes independently observed or supplied poses. It needs start,
progress and settled dwell at the destination, not a single visit. It
doesn't prove gait, visibility, an exact arrival instant or task ownership.
A supplied trace remains replay even if it matches all the measurements.

Neither method arms a cue. If authoring your own take, define the
arrival witness first and leave the dependent action unissued on a miss,
insufficient dwell or unclear timing. The planner doesn't assume two spans
refer to the same entity or infer a movement provider. A request to do
something **on a vehicle's arrival** can also stay blocked, but won't
suggest the on-foot tools. An independent journey watch is still a read,
not a new conditional command.

## Keep the visual requirements when planning

“Compare two dusk takes of a neon canopy to a reference still then pick whichever
keeps the sky within 8 luma levels and the sign the same shade of violet” is
**blocked**. Comparing existing evidence doesn't call for changing the time.
The planner can't choose a luma statistic, bind that tolerance or verify the
sign's colour. Similarly, a framing estimate can't prove lettering is readable.

For prose within the clause limit, `p.review` indexes the original text:
`p.review.map(r => brief.slice(...r.span))` returns the trimmed clauses in order.
The spans are JavaScript string offsets, not a list of understood constraints.
Compare each clause with the draft. Only some ambiguities are detected; even
a recognized clause can have unmet requirements. Keep those checks when
switching to explicit calls.

```js
return await game.plan([
  "anim.rehearse", "coverage.edit", "coverage.audit", "capture.matchTones"
], { readOnly:true, requireUndo:true })
```

This is an offline draft, **not** a recording plan. Step 2 suggests rehearsal
1; step 3 needs the original planned [edit](coverage.md) from step 2 in the
same script, the take's clock and its full ordered observation reports. Count
one image per distinct cue time and one per beat with no cue, at most 12.
A sampled camera pose doesn't prove anyone was visible. For
[tone matching](tone-match.md), pass complete reports with the same sky
region, not compact lighting-study frames. If the agreed metric is the
median, use `{median:8}` and check `pick !== null`. Inspect the sign separately.
Supplying observations doesn't require a capture helper; collecting them does.

## Follow the same subjects through a take

“Did the couriers stay in formation?” needs more than two endpoints. If the
English brief has no route, use this explicit read-only plan in **run**:

```js
return await game.plan([
  "world.survey", "world.select", "continuity.watch", "continuity.analyse",
  "continuity.frames", "continuity.at", "world.survey", "world.changes"
], { readOnly: true })
```

`inputSteps` suggests the latest matching earlier receipts by ID. Here selection
uses survey 1; analysis, frame inspection and timestamp lookup can share take 3;
the endpoint comparison uses surveys 1 and 7, in order. These are suggestions,
not automatic bindings. Check the actual subjects, session and timing. For
[selection](world-survey.md), inspect each chosen handle before passing
`entity(handle)` to [the watch](continuity.md). Reject ambiguous identities.
Keep the original watch result in that script for `frames` and `at`. Use a
same-host capture clock for `at`, **not** the survey receipt time. Omit the
lookup when there is no timed capture.

- A pair of pedestrians can switch sides and return between surveys. Check
  relative drift throughout the take as well as travel. An unchanged endpoint
  doesn't prove they held formation.
- For a banner fitted to a turning boat, plan `["place.fit","continuity.watch","continuity.analyse"]`
  with `requireUndo:true`. The observer doesn't move the boat. Check that it
  turned, inspect sampling gaps and run the suggested `place.recheck` before
  undo. A good fit doesn't prove the banner was visible.
- With only saved observations, plan `["world.select","world.changes","continuity.analyse"]`.
  Supply full surveys and separate timed poses. Survey headings are not 3D
  rotations, and replayed poses count as provided data, not a live take.

## Move a layout to a different set

```js
return await game.plan(
  "Scout a level patch under the bandstand then copy the buskers’ layout then plan to restage the row around obstacles",
  { readOnly: true }
)
```

This drafts **scout.scan → blocking.copy → blocking.fit**. Scouting and copying
would read the loaded scene; fitting is offline. The planner doesn't know the
bandstand's location, who the buskers are or what obstacles are there.

1. Pick a [sampled floor](scout.md) near the set. Convert its height to the
   actors' origins. Check the floor and clearance at **each** destination.
   Replaying the scan with `scout.plan` reuses heights, not obstacle rays.
2. Resolve and inspect each named actor. Use the [copy's](blocking.md) `spec`
   only if `ok`; review `plan.ok` separately. Choose a new origin, conservative
   radii and world-space keep-outs. Step 3 suggests step 2, not the floor grid,
   as its spec source. Require `fit.ok` before using `fit.spec`. A later
   `blocking.plan` returns marks, not another spec: keep its **input**.
3. To compare an **existing** cast to the marks, use `blocking.check`. The fit
   didn't move anyone. Adding “give them perfect eye contact” blocks the brief:
   a measured heading does not establish gaze. A draft for planning marks
   likewise cannot promise to stage people or control their shadows.

For a **temporary new cast**, review `await game.plan(["scout.scan",
"blocking.fit","blocking.take"])` separately. Only an explicit call list or
exact name selects the take. Inspect a fresh site and the actual models first.
Use the cast only in the callback: recheck marks and obtain the picture
**inside** it. Use a bounded read-only callback. Even with an outer recording,
automatic removal runs before the next step, so the clip can include cleanup.
Inspect `cleanup.ok` and `cleanup.uncertain`. The `finally` entry is a retry
only for a remaining token on this worker and game session. Never delete
uncertain identities by tag. Both `readOnly` and `requireUndo` reject a take:
it spawns actors, and a lost receipt can prevent safe removal.

## Keep a large report intact

```js
return await game.plan([
  "scout.plan", "blocking.plan", "blocking.fit",
  "observations.open", "observations.page", "observations.read"
], { readOnly: true })
```

This whole checklist can use supplied data. [Freeze](observations.md) the
full plain JSON before display, keeping source limits and failures. Finish
same-script checks and cleanup before returning the first page alone. Later
runs on that worker can follow `next` **if present**, or use `snapshot` to
filter the original. Frozen JSON isn't a live watch receipt, a current cast or
proof that the source was exhaustive.

`node --test tools/tests/plan-staging.test.mjs` exercises both briefs and
explicit lists over MCP. It rehearses a quartet on a supplied grid, detects a
footprint conflict, shifts the layout and reads the frozen result. It never
spawns the quartet or verifies a rendered scene.
