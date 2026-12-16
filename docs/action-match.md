# Find a cut that carries the action

Two individually good shots can cut badly: a toolbox jumps five centimetres,
a hand reverses direction on screen, or a matched-looking step repeats part of
the action. `actionMatch.suggest` helps choose **where to look in two separate
retakes** instead of cutting at the same time number. It compares geometry and
sample timing, not the finished edit.

```js
const row = (x, t) => ({startMs:t, endMs:t+4,
  poses:{runner:{pos:[x,0,1],rotDeg:[0,0,0]}}});
return actionMatch.suggest({
  roles:["runner"], lead:"runner",
  outgoing:{
    view:{pos:[0,-6,1],target:[0,0,1],fov:48},
    frames:[row(-.4,100),row(0,200)],window:[195,215]
  },
  incoming:{
    view:{pos:[1,-5,2],target:[0,0,1],fov:38},
    frames:[row(0,1580),row(.4,1680)],window:[1575,1595]
  }
});
```

These invented reads offer an outgoing cut near 200 ms and incoming cut near
1,580 ms, each on its original recording's timebase. Change the incoming
camera to `{pos:[0,6,1],target:[0,0,1],fov:48}` to see a screen-direction
contradiction even though world motion and the cut poses match.

## Supply independent takes and fixed cameras

- Use two fixed look-at views from [coverage](coverage.md) or separately
  measured camera poses. Supply `pos`, `target`, vertical `fov` (10–130°),
  and the actual `aspect` (default 16/9). Nonvertical views, zero roll only.
  Two supplied cameras don't prove the same settings were used. This model
  does not accept a moving camera or stabilization transforms. Crop or lens
  changes not described by inputs can invalidate its projections.
- Copy 2–32 ordered rows of [continuity frames](continuity.md) per take.
  Keep a predecessor for the outgoing view and a successor for the incoming
  view; the tool never skips an intervening missing row. A `window` restricts
  the candidate **cut** rows, not their immediate supporting neighbors.
  A row must fit wholly inside that inclusive window.
  Subtract the correct original clock origin per take if you need relative
  times for an external editor. The tool does not relate or attest clocks.
- Check 1–6 exact supplied roles, including the motion `lead`. Bind
  corresponding actors or props and align the same stage coordinates
  independently. Role names aren't proof of identity. For a held object,
  include it as a pose role if it must remain on the same mark and angle in
  each retake.
- The default `pointSource:"pivot"` follows the lead origin. For a gesture
  where the root stays still, use `pointSource:"landmark"` and supply the
  same independently measured XYZ landmark as `point` on each frame (for
  example a tracked prop tip). That support must be real input: missing
  landmarks won't fall back to the pivot. Role poses are still checked, and
  one tracked point does not prove a joint pose or contact.

## Choose a candidate, then review the footage

Every candidate needs matching cut positions/orientations for all the supplied
roles (defaults 0.20 m and 12° of shortest 3D rotation). A landmark must also
match at the cut (default 0.15 m). The shot on each side must show enough
*projected point displacement* to compare screen direction and enough world
displacement to compare action. The default 30° world / 35° screen direction
limits compare the immediate observed displacement vectors on either side, not
estimated directions at exact edit frames. The projected coordinates are
from a zero-roll pinhole camera and assume no occlusion. Offscreen endpoints,
little movement, missing reads, or a gap over 250 ms cannot support a candidate.

Each secant speed is a range: travel divided by the largest and smallest
possible time between the two read brackets. If the incoming/outgoing
speed ratio range is entirely within `[1/speedFactor, speedFactor]`
(default factor 1.5), it supports the candidate; disjoint contradicts, and
partial overlap is inconclusive. This is not a continuous velocity or
acceleration check. Add `limits.screenJumpMax` to also cap displacement
between the projected cut positions in normalized frame coordinates. Leave
it unset for changes in framing (e.g. intentional wide-to-close), and look
at the reported `screenJump` yourself.

- `candidates` lists up to five results (set `limit` to 1–8), ordered by
  lower normalized pose/direction error and tighter speed agreement. Role
  indices and row indices are zero-based. `timeMs` is the row's bracket,
  not a renderer frame index. Look at `supportIndex` and nearby footage.
- `contradicted` means every in-scope pair supplied a definite numerical
  mismatch. `inconclusive` means at least one pair was untestable and none
  met all limits, or there were no candidate pairs. With wide windows, the
  outermost rows can be untestable because there is no supporting neighbor;
  use a narrower `window` to examine a specific take fragment. `comparisons`
  reports mismatch counts and a first example. One pair can fail several rules.
- With compatible pairs, compare their footage manually for gesture phase,
  silhouette, hand/prop contact, eye line, background, intent, repeated
  motion and the editor's exact frame. When shooting a single uninterrupted
  edit instead, use [cut witnesses](cut-witness.md) to check that the camera
  changed. Camera changes and compatible motion answer different questions.

No files, media, playback, game, or native calls. No output authenticates the
source, carries an editor command, claims visual continuity or confirms what
happened between reads. `node --test tools/tests/action-match.test.mjs`
covers synthetic cases and actual disconnected MCP integration.
