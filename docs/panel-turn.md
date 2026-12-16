# Rehearse a hinged scenic display and the actor turning it

The actor swings a gallery display aside to reveal a second painting.
Their hand follows the real *modeled* handle arc, not a straight
shortcut between endpoints. A nearby pedestal might only be clear
at the beginning and the end, and the actor still needs room after
letting go. `panelTurn` checks these relationships on supplied
fictional geometry. It never opens a game or real fixture.

```js
const p = panelTurn.plan({
  durationS:3,
  panel:{pivot:[0,0,0],widthM:1.1,thicknessM:.08,heightM:1.8,
         grip:[1.02,-.08,1.1]},
  swings:[{id:'inward',startS:.6,moveS:1.5,deltaDeg:-75}],
  bodyTracks:[{id:'outside',keys:[[0,[1.36,-.28,0]],
    [.6,[1.36,-.28,0]],[1.35,[1.05,-.97,0]],
    [2.1,[.28,-1.38,0]],[3,[.28,-1.38,0]]]}],
  hand:{lengthsM:[.46,.43],offset:[0,0,1.15],pole:[0,0,1]}
});
if (p.state !== 'planned') return p;
return {swing:p.swing, halfOpen:panelTurn.at(p,1.35)};
```

In this invented scene the hand settles on the handle from 0.5 s, the
panel rotates from 0.6 to 2.1 s, and the authored grip holds through
2.2 s. The hinge remains fixed throughout. Give multiple signed
swing and body-track alternatives to test a different side of the
stage or a later cue rather than pretending a blocked route worked.

## Describe the set

- `durationS` is the shot length (0.4–20 s). The panel's `pivot` is
  world XYZ at the bottom of its vertical hinge. Use metres for
  `widthM` (0.16–3), `thicknessM` (0.012–0.3) and `heightM` (0.2–4).
  The local geometry is `[0,width]` along the panel,
  `[-thickness/2,+thickness/2]` across it, and `[0,height]` up.
  `grip:[along,across,up]` is a local point on or just outside a
  stated face. `fromDeg` is the closed heading (default 0);
  positive yaw turns +X toward +Y. `maxTurnDegPerS` defaults to 140.
- Give up to ten `swings`, each a distinct `id`, `startS`, `moveS`
  (0.15–8 s), and relative signed `deltaDeg` (5–165° magnitude).
  `leadS` and `tailS` (default 0.1 s each) extend the grip on the
  stationary panel, but the whole grip window must fit in the shot.
  A quintic envelope makes the authored swing start and stop with
  zero angular velocity and acceleration.
- Give up to six `bodyTracks` with distinct `id`s, 2–12 ordered
  `[atS,[x,y,z]]` keys covering the whole shot, and constant optional
  `yawDeg` (default 0). Body translation is piecewise linear, above
  a declared starting pivot with a horizontal-only circular proxy.
  `body.radiusM` (default 0.19) is the disk radius; `maxRootSpeedMps`
  (default 3) is the speed cap. The body can change velocity at keys.
- `hand.lengthsM` is two link lengths, `offset` is shoulder position
  in body-local axes, and `pole` is a nonzero body-local bend direction.
  Flex defaults to [5,155]° from straight; `minPoleAngleDeg` defaults
  to 8. `maxHandleSpeedMps` defaults to 2.3 m/s. The handle is simply
  an authored contact tip within reach, not a socket or finger pose.
- `columns` is up to twelve named static circles `{xy:[x,y],radiusM}`
  treated as full-height through the panel. `clearanceM` (default
  .035) is horizontal padding for panel/column and panel/body
  tests. These relationships ignore relative heights; don't supply
  a ceiling detail as a full-height column if it never meets the prop.

Alternatives are tried in swing order, then body-track order. Each
candidate checks body and column clearance throughout the whole shot,
and link reach and bend-pole separation throughout the grip window.
The certificate uses rate bounds to cover movement between tested
times; the authored swing and handle speed limits are analytic maxima.
A failed test gives a sample witness and margin. A near-grazing or
budget-limited certificate can be `inconclusive`; it is not shown
as clear or impossible. A later successful choice can have an earlier
unresolved one (`firstByProvidedOrder:false`).

`panelTurn.at(p,t)` needs the original successful result in the same
invocation. It returns the authored panel, handle, actor pivot, and
two-link pose only when the hand is meant to hold. The reported proxy
clearance at that time is after subtracting the specified buffer.

There are no latches, forces, contacts in the actual game, grip
orientation, finger animation, limb/mesh collisions, actor-vs-column
checks, occlusion, or rendered evidence. Motion to/from the handle
outside its contact window is unassigned. This is not guidance for
moving real set equipment.
