# Turn a checked same-shot retake into native editorial inputs

**SetEditorial** consumes one explicitly chosen, reproducible
[SetRetake](set-retake.md). It transfers the reference and the repaired
static set, with the original named targets/control, into actual
[Camera Editorial](camera-editorial.md) inputs. It does not choose another
angle, edit the set, invent footage, or set a longer editorial trim.

Keep the exact SetRetake input and its retake.json. Supply the retake input
as **retake**, the selected receipt as **receipt**, and a **request**:

    const request = {
      name:"Gallery reprise",
      expect:{
        stageSha256:receipt.frozenStageSha256,
        attemptSha256:receipt.firstTakeAttemptSha256,
        epoch:retake.card.rig.clock
      },
      datum:{pos:[18,28,2],yawDeg:-24},
      retimeFps:24,
      formats:{square:{raster:[128,128]}},
      cues:[{id:"sample1",sourceFrame:19},{id:"sample2",sourceFrame:20}]
    };
    const plan = setEditorial.plan({retake,receipt,request});
    return plan;

These IDs, clock and sample frames are illustrative. **datum** is a
declared editorial origin in world XYZ metres and its heading. All modeled
poses and the original camera are rotated/translated through the original
stage-to-world frame and then into that common editor space. The receipt
contains local, world and native view coordinates plus the inverse mapping.
The adapter checks every native sampled pose and verifies the original master
raster and proxy visibility minima rather than assuming a faithful rebase.

## Keep the timing and comparison honest

- Native Camera Editorial takes an integer frame rate. A source at 25/1 can
  keep its original rate. A source at 24000/1001 is blocked unless an explicit
  **retimeFps:24** is provided, which records an exact 1001/1000 playback
  ratio and **separate** rational source and native timestamps. No frames
  are interpolated or repeated and no footage is retimed. An explicit playback
  ratio must stay in 0.90–1.10. Unsupported authored camera roll is refused,
  not flattened to make the plan pass.
- The native hold covers exactly **[0,2)**, mapped to the original two held
  witness frames. The original source interval and its *exclusive* end are
  retained separately. Cues must refer to one of the two evidenced source
  frames; the native zero-based frame number is not the source clock.
- The master viewport is the original retake viewport. Up to two optional
  output formats can be planned separately. For each, the actual native
  pinhole and crop are compared on both pinned sample frames. If the
  individually valid crops differ, **different-crops-not-comparable** stays
  visible. If an extra crop agrees, **shared-crop-unpaired-evidence** does
  not inherit the original master’s comparative control result. A failed
  portrait does not contaminate the already revalidated master.
- **setEditorial.native(plan,"repaired")** (or **"baseline"**, optionally
  with an extra format ID) gives **spec**, a real Camera Editorial handoff,
  and exact source-to-native frame rows. Call **cameraEditorial.plan(spec)**
  normally downstream. **setEditorial.handoff(plan)** binds the upstream
  retake, SetBrief and attempt hashes and the formatter outcomes.
  Another agent can **setEditorial.check(input,handoff)** without the
  original session.

## Transfer

    node tools/export/export-set-editorial.mjs plan INPUT.json new-editorial-folder
    node tools/export/export-set-editorial.mjs check INPUT.json new-editorial-folder
    node tools/export/export-edit-otio.mjs --spec new-editorial-folder/repaired.master.turnover.json --out hold.otio

Keep **handoff.json** next to the explicit per-side **.camera.json**,
**.turnover.json** and **.frame-map.json** files. **check** locally regenerates
exact authored values rather than trusting supplied file hashes. If an output
format fails, no native files are emitted for that unavailable side. OTIO
created by the existing exporter has a missing-media reference. It is
structural metadata, not media import, runtime camera proof, continuity,
live clearance, or human approval.
