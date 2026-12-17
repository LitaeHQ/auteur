# Find offline production tools without starting a scene

Use ordinary language with `help` or `game.routes(goal,{mode:"commands"})`.
Mention your actual inputs: for example, a **fisheye** and a rectilinear
crop, **scenery flats** and candidate cue times, **calibrated directional
plates** and an albedo estimate, or **MOV angle tracks** with timecode.
These concepts are more specific than generic words about images,
framing, spinning, and recording.

A matching offline lead tells you which exact command to inspect. It does
not infer any coordinates, identity, footage, or file access. Standalone
offline help does not query the game. A game route marks the lead
`scope:"offline"`; an offline `game.plan` draft has no runtime preflight.
The command still needs explicit authored inputs, and output conditions
must be tested separately. Locally ingesting movie metadata or matching
shared sound requires the appropriate CLI, not an MCP plan.

For a complete handoff, see [from an authored brief to an editable review](staged-review-workflow.md).

Common routes:

- [Fisheye](fish-lens.md), [moving composition](framing-follow.md), and
  [transparent-interface proxy](refraction-preview.md).
- [Scenic cue scheduling](cue-weave.md), [pelvis support](root-shift.md),
  [grip frames](grasp-frame.md), and [finger clearance](finger-wrap.md).
- [Directional image plates](photometric-plate.md) and
  [angular radiance to diffuse rig](diffuse-rig.md).
- [MOV timecode addresses](timecode-ingest.md) and
  [separate-track waveform alignment](wave-sync.md).

Separate a subsequent live action with a clear `then` or semicolon. The
offline calculation does not grant authorization or supply evidence for
that action. Ask `help("method.name")` for a known exact command. If the
specific command is absent, the lead fails closed rather than suggesting
a live substitute. Arbitrary ambiguous wording still benefits from
shorter clauses and concrete input descriptions.
