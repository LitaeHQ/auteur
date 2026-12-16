# Scene Cartographer: turn scene evidence into an offline staging handoff

A fresh agent with images and a scene idea needs to know **where the evidence actually supports the set**. Scene Cartographer connects calibrated depth, measured geometry, saved survey coverage and an authored placement brief. It produces a reusable scene-support pack with an explicit world frame and acquisition gaps. It never uses a live world connection, calls the game, samples files, fabricates empty space or moves existing props.

## Inputs

- `grid:{origin,size,stepM,floorBandM}` describes the small world-aligned floor area you intend to use. Origin is `[worldX, worldY]` in meters at the lower-left lattice sample. Size is `[columns, rows]`, 2–17 each. Spacing is .25–3 m; rows increase world Y. The finite floor band is explicit so a higher platform or underside is not automatically substituted. Optional `maxSlopeDeg`, `modelToleranceM`, and `maxSourceTriangles` bound the model.
- `anchor:{id,xy,yawDeg}` requests an authored reference point. Cartographer only assigns its Z when a checked terrain triangle supports the mark. An omitted anchor requests the world-aligned grid center. No motif identification, orientation inference, engine binding, or support permission is inferred.
- `depth:{reference,witnesses}` takes the public `depthSurvey.solve` input, with optional settings accepted by that API. The reference and witness need calibrated pinhole views. Each depth input can use the attached 16-bit depth PNG and unit from a `stereoPlate.solve` result in the same script. Supplies from different legitimate views can be missing in different regions; those regions remain unknown.
- Optional `survey:{pages,points,centers,radius, ...}` asks for additional **saved** world-survey scope. Pass original `world.survey` outputs, exact areas/kinds and proposed read-only centers. If pages are missing, capped, aged or don't cover the requested kind/region, the pack identifies the gap and proposes targeted next reads. A declared live runtime in a pasted survey is not actual acquisition proof.
- Optional `placement:{layout,anchor,candidates,feet,worldKeepOut,...}` is the Ground Fit authoring brief **without terrain**. Author the permissions and the protected world-space obstacles explicitly (`worldKeepOut:{}` only if there are no entered reserves). Cartographer runs the real `groundFit.plan` on its checked grid. It doesn't repurpose ambient entities, assume a route or directly approve any build.

```js
const reference = stereoPlate.solve(calibratedReferenceStack);
const held = stereoPlate.solve(calibratedOtherStack);
const brief = {
  name: "arcade",
  grid: {origin: [-1.2,-1.2], size: [4,4], stepM: .8, floorBandM: [-.2,.2]},
  anchor: {id: "deck", xy: [-.8,-.8], yawDeg: 0},
  depth: {
    reference: {view: calibratedReferencePose, unitM: reference.unitM, image: reference.depthImage},
    witnesses: [{view: calibratedOtherPose, unitM: held.unitM, image: held.depthImage}]
  },
  survey: {
    pages: savedPublicSurveys,
    points: [{id:"stage",pos:[0,0,0],kinds:["object","ped"]}],
    centers: [{id:"stage",pos:[0,0,0]}],
    radius: 5
  },
  placement: {layout, anchor:"deck", candidates, feet, worldKeepOut}
};
const plan = sceneCartographer.plan(brief);
const pack = sceneCartographer.pack(plan);
const replay = sceneCartographer.check(brief,pack);
return {stages:plan.stages,next:plan.next,anchor:pack.anchor,placement:pack.placement?.state,replay:replay.state};
```

This example presupposes two actual accepted depth outputs; if either estimator is blocked, omit the unavailable depth from the brief so Cartographer requests it rather than submitting a nonexistent attachment.

## A floor is not four good corners

Cartographer draws from `depthSurvey`'s independently witnessed triangles only. It excludes triangles outside the requested floor band or slope limit. It evaluates each candidate Ground Fit triangle against the exact clipped XY union of those triangles, rejects ambiguous layered overlap, verifies complete area coverage and checks the continuous piecewise-linear height deviation over all overlap vertices. Even if every corner of an authored triangle sits on checked surface, it is withheld when a hole lies inside. Because the portable Ground Fit grid stores only null/non-null vertices, a deterministic masking pass removes only enough vertices to ensure its normal triangulation can't reintroduce a rejected triangle. The pack records the topology, masks, reasons and nearby world XY for next depth acquisition.

Survey evidence remains separate from terrain. “Reported complete loaded scope” does not mean clear, empty, reachable or ready. A model-only placement can be available while the overall brief reports `needs_acquisition` for current scope. An authored obstruction can block placement on a valid floor, and missing support cannot be repaired by guesswork. The decision report separates depth validation, whole-surface coverage, anchor, saved scope and each placement stage.

## Give the next agent a reusable pack

`auteur.scene-support/1` contains world coordinate conventions and bounds, an evidence-input digest, exact null-preserving `terrain`, requested anchor and supported Z where available, witnessed surface metrics, explicit authored world reserves, gap/acquisition details and any model-only Ground Fit draft. It is not the final colocated SetJourney output: that workflow must still establish its independent motif anchor, route and allowed repairs. The pack's terrain and evidence remain separate from any authored room or shot design.

`sceneCartographer.pack` gets the original portable object in the same script. Use `sceneCartographer.wirePage` to retrieve precision-preserving canonical JSON across scripts: decode each base64 page separately, concatenate the bytes in offset order, and verify the wire SHA before parsing. The pack includes its own content fingerprint. `sceneCartographer.check` independently rebuilds the pack from the original supplied brief—including exact attached-image digests when applicable—and refuses rehashed edits or changed input. It does not duplicate image attachments while checking.

Every result keeps `executed:false`, `liveConfirmed:null`, `visualConfirmed:null` and `worldClearance:null`. Run `node --test tools/tests/scene-cartographer.test.mjs` for a tilted synthetic floor, a preserved interior hole, missing and stale surveys, protected authored reserves, a forged pack replay and the public disconnected scene workflow.
