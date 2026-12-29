# Turn virtual scenery through a tight modeled set

**TurnStage** plans a routed move for an upright fictional display such as a
long table with an off-centre prop on top. A fixed-heading slide is not enough
when the table must turn before a doorway and turn back after it. TurnStage
chooses explicit station and heading states, proves every planned continuous
transition and its inverse, and exports one editable scenery hierarchy. It
does not operate a game session, rate real hardware, or infer observed safety.

    const brief = {
      anchor:"deck", role:"table",
      floor:{min:[-4,-2.1],max:[4,2.1]},
      goal:{at:[2.3,0],yawDeg:90},
      pockets:{front:[-1.26,0],back:[1.26,0]},
      headings:[0,45,135,180,270],
      clearanceM:.03
    };
    const plan = turnStage.plan(layout,brief);
    return plan;

Start with [SetLayout](set-layout.md). The root must be a **freestanding**
authored prop (no **on** parent); supported descendants travel rigidly with
it. The start and goal stations and headings are included automatically.
Other named **pockets** and optional **headings** are authored alternatives,
not inferred unseen geometry. Goal yaw is an absolute heading relative to
the selected stage datum, not a delta from the current pose. A turn in place
is possible even when the start and end pivot are identical.

## What is checked

- A link is a level fixed-heading segment or a pivot at one station.
  Combined slide-and-turn, pitch, roll, height changes and unsupported
  interpolation are rejected. Use [LiftStage](lift-stage.md) for a supported
  display changing shelves.
- A slide checks simultaneous separating-axis overlap over the entire
  segment, not a grid of sampled poses. A turn partitions its true arc at
  trigonometric projection contact events on both boxes' axes. It tests the
  event angles and the interiors of the resulting intervals, including a
  thin off-centre obstruction that both static endpoints and coarse angle
  probes may miss. Floor extrema of all rotating corners are checked too.
- Original and target SetLayout checks independently preserve named
  support inset, extent and heading. Fixed props and authored keep-outs
  constrain the search; optically missing, unknown or differently labeled
  game geometry is not treated as clear.
- Shortest search is over the bounded authored station/heading graph,
  weighted by the virtual **travelMps** and **turnDegPerS**. It is not a
  minimum over unoffered route geometry or a claim that no other route exists.
  **blocked** means modeled endpoints/no checked option under this catalogue;
  **inconclusive** means a search, geometry or animation limit cut off
  verification. Up to 12 alternative stations, six extra headings, and
  five carried props are supported. **maxChecks** bounds graph transitions.

Read **turnStage.handoff(plan)** for the exact destination layout, forward
steps, inverse and the proxy input. **turnStage.check(layout,brief,handoff)**
replays the saved transitions rather than trusting a checksum or recomputing
only endpoint geometry. A claimed slide with a heading jump fails even if the
final pose could be built.

## Editable motion

    node tools/export/export-turn-stage.mjs plan INPUT.json new-review-folder
    node tools/export/export-turn-stage.mjs check INPUT.json new-review-folder

INPUT.json holds **{layout,brief}**. The output contains
**destination.layout.json**, **handoff.json**, and **scenic-turn.glb**.
The GLB animates one actual root node. Each carried part remains an
independently editable child on the root's parent-local rig, following its
original circular arc rather than a chord between separate child keys.
Large arcs are divided into short quaternion spans, and the forward end
includes a held pose before the authored inverse. Keep-outs constrain
the proof but are not rendered props.

The existing [proxy GLB](proxy-glb.md) input accepts optional **parent**
on a prop track. It must refer to another exact prop ID. Child keys are
parent-local, not world-space; nesting is permitted, cycles/existing camera
references are not, and roots/unparented tracks retain their previous
coordinates and byte encoding. The artifact and checks are authored
box-model geometry only, not footage, runtime camera proof, actual
collision avoidance, load support, or permission to operate a session.
