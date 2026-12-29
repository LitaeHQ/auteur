# Rehearse, diagnose and archive an offline first take

A posed subject can project into the camera and still be hidden behind
a foreground object. A different view might show it but hide a previously
good control. FirstTake keeps the authored scene, exact frame clock and
requirements unchanged while comparing only the views you explicitly
offered. It keeps the failed image as well as a viable replacement and
never deploys a camera, records footage, or runs a game command.

## Start a real proxy review in MCP

Start with ordinary help, for example “Review this authored scene and
find a safe replacement if the first view hides the target or its
protected control.” The reply should offer the supplied-input workflow,
not a new capture. Call `return firstTake.schema()` from MCP **run** for
the exact machine-readable input contract, including required fields.

Save a plain JSON spec in a local file if you will archive it later.
Here is a short virtual rehearsal:

```js
const spec={
  format:"auteur.first-take/1", title:"Parcel rehearsal",
  clock:{source:"source-wide",num:24,den:1},
  scene:{
    boxes:{
      parcel:{pos:[0,5,1.3],min:[-.33,-.18,-.43],max:[.33,.18,.43],colour:"#ef8728"},
      witness:{pos:[-1.42,5,1.3],min:[-.35,-.18,-.45],max:[.35,.18,.45],colour:"#42d65c"},
      mask:{pos:[0,2.4,1.3],min:[-.36,-.17,-.55],max:[.36,.17,.55],colour:"#4878f4"}
    },
    frames:[{frame:12},{frame:13,poses:{parcel:{pos:[.05,5,1.3]}}},{frame:14}]
  },
  views:{
    original:{pos:[0,-5,1.32],target:[-.4,4,1.32],fov:48},
    west:{pos:[-2.7,-5,1.32],target:[-.45,4,1.32],fov:48},
    east:{pos:[2.4,-5,1.32],target:[-.35,4,1.32],fov:48}
  },
  initial:"original", repairs:["east","west"],
  checks:[
    {id:"hero",role:"parcel",type:"target",from:12,to:15,minPixels:20,minVisiblePermille:850,safe:[.25,.25,.78,.76]},
    {id:"retain",role:"witness",type:"control",from:12,to:15,minPixels:20,minVisiblePermille:850,safe:[.22,.25,.77,.76]}
  ],
  size:[144,84]
};
const first=firstTake.rehearse(spec);
const ideas=firstTake.options(first);
const allowed=ideas.options.find(x=>x.verdict==="accepted-for-offline-review");
if(!allowed)return {first:first.attempt,ideas};
const fixed=firstTake.repair(first,allowed.choice);
return {
  rejected:first.attempt,
  keptOptions:ideas.options.map(x=>[x.choice,x.verdict,x.firstFailure?.reason]),
  selected:fixed.attempt, image:fixed.media.image, visualConfirmed:fixed.visualConfirmed
};
```

Look at the original and selected contact sheets and compare them yourself.
The east candidate shows the desired subject but hides part of the control;
it is not a suitable fix. A visible control check certifies a particular
modeled criterion, not unchanged pixels after moving the view. If the
candidate is blocked, inspect its exact per-role, per-frame counterexample:

```js
return firstTake.inspect(fixed,{role:"witness",frame:13});
```

Use the original receipts in the same MCP invocation. A JSON summary
may be retained as a diagnostic but cannot be passed back as a receipt.
`options` computes alternatives without attaching or saving them.
`repair` samples the single explicitly chosen view and retains the original
privately. A blocked candidate remains inspectable; you cannot base a repair
on a changed or rejected replacement. Start again from the unchanged first
take. If the image attachment is unavailable, inspect the issue; don't assume
an image was delivered just because measurements exist.

## Input and proof boundaries

- Give 2–6 consecutive integer frames from a named authored source, with an
  exact reduced rational `num/den` rate. `from` is inclusive and `to` is
  exclusive. Each emitted frame must have a target and a separate control
  check; no gaps are filled with previous measurements. Bounded authored box
  poses override the static boxes at explicit frames only.
- Each check covers a named role and tests minimum visible pixels, visible
  per mille of the projected pixels and an optional normalized safe
  rectangle for **the visible samples**. A near-tied depth is not a chosen
  owner. Camera-inside geometry, missing projection and occlusion are
  separately reported. The report does not count occluded pixels as outside
  frame or a visible pixel envelope as the whole subject.
- The initial view and replacement views are supplied pinholes. Bounds on
  image size, rays and number of repairs keep the work finite. Every
  passing requirement must remain passing; all hard requirements must pass
  before a candidate is called accepted for **offline review**. It cannot
  change the authored scene, object identities, poses, timebase or gates.
- The contact sheet is a real decoded, scope-labelled PNG of opaque
  proxies. Its exact bytes are hashed with the authored input, selected view,
  clock and sampled witnesses. It isn't a photo, game frame, real visual
  verdict, between-frame proof, or permission to operate a session.

## Replay and archive exact bytes

From an accepted original MCP report, `firstTake.archivePlan(fixed)`
reports the command template, exact reviewed attempt SHA, expected files
and required unchanged input. It never writes a file or promotes anything.

First run without an output to inspect the named choice and copy
`accepted.attemptSha256`. Then ask for that exact result:

```sh
node tools/post/archive-first-take.mjs --spec take.json --choose west
node tools/post/archive-first-take.mjs --spec take.json --choose west --expect ATTEMPT_SHA256 --out review.tar
```

For an original view already accepted for review, omit `--choose`.
The exporter replays the same model, checks the supplied attempt seal,
binds both original and selected PNG bytes to the JSON review, and writes
a local deterministic draft BagIt archive. It refuses to overwrite a path.
A stale seal, occluded control or missing held sample yields no archive.
The final file is installed atomically from a private temporary directory,
which is removed even on refusal to overwrite. No extra files are looked
up or included.

An archive is a portable **offline proxy-review draft**, not release
approval. Human review, actual game appearance and live cleanup remain
unknown. Use [the transfer evidence gate](transfer.md) for a separate
real-game process; source-media editorial export is separate.
