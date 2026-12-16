# Rehearse a moving lens

Use `dolly.plan` in **run** for one continuous move around stationary subjects.
You choose the camera's world path and aim. The planner works out which
lens to use at each key, accounting for the path **between** them. It runs
offline. Unlike [coverage.edit](coverage.md), it does not choose cuts.

## Keep a subject nearly the same size while moving closer

```js
const lead = {min:[-.3,-.3,0], max:[.3,.3,2], frame:{pos:[0,0,0],rot:[0,0,0]}};
const mark = (at,y) => ({at,pos:[0,y,1],target:[0,0,1]});
const draft = {boxes:{lead}, minHeight:.48, maxHeight:.52};
const first = dolly.plan({...draft, keys:[mark(0,-8), mark(3,-4)]});
const retry = dolly.plan({...draft, keys:[mark(0,-8), mark(1.5,-6), mark(3,-4)]});
if (retry.state === 'blocked') return retry;
return {conflict:first.blocked, sequence:retry.sequence,
  halfway:dolly.frame(retry,1.5), segments:retry.segments};
```

The first attempt fails. A lens exists for each individual pose, but no
pair of endpoint lenses can keep the box within the height band throughout
the sampled move. A midpoint key gives the lens another bend: the revised
plan goes from about 29° through 40° to 55° vertical FOV. The background
would change perspective even as the lead's projected height stays similar.

## Inputs and constraints

- Supply 1–6 stationary boxes by name, e.g.
  `boxes:{lead:await spatial.box(lead),guest:await spatial.box(guest)}`.
  Fetching those boxes separately reads the game. Each needs local `min`
  and `max` in metres including any scale, and `frame:{pos,rot}` in world
  metres and order-2 degrees. A role starts with a letter, then letters,
  digits, underscores or hyphens, at most 32 characters total. Every box
  must fit at every sample. Replan if any subject moves.
- Supply 2–16 keys from `at:0` up to 60 seconds, increasing by at least
  1 ms. Each has world XYZ arrays `pos` and `target`; optional `fov` pins
  that key to 10–130° vertical. For a fixed lens set `maxZoomDegSec:0`
  and pin one key. No cuts, roll, expressions, entity references or loops.
- The arriving key's `ease` is `linear` (default), `in`, `out` or `smooth`.
  `spline:true` uses the timeline's uniform Catmull-Rom positions; target
  and FOV remain linear in the eased fraction. A key can change the curve
  on either side of its immediate neighbours. Always replan the full path.
- `aspect` is width/height (0.25–4; default 16/9). Keep `margin` on all
  sides (0–0.45; default 0.05). Use fractions `minHeight` and `maxHeight`
  of the picture (defaults 0 and 1, maximum at least 0.001). All corners
  must be at least 5 cm in front of the camera. Vertical aim is unsupported.
- Optional rate limits: `maxSpeedMps` for lens travel, `maxTurnDegSec`
  for angular speed (combined pitch and yaw, no roll), `maxZoomDegSec`
  for vertical FOV change. Only zoom may be zero. Speed and turn are
  instantaneous sampled derivatives, including both sides of interior
  keys; zoom uses the peak slope of the ease curve. No acceleration or
  smoothness guarantee. A motion failure's `secondsAtLeast` is a lower
  bound for that segment at the reported fraction, not a full retiming.
- Sample each segment at `fps` (integer 1–120, default 30), rounding up
  to an even number of intervals, at least four per segment, at most
  1800 intervals total. Segment summaries include both endpoints. The
  total `samples` counts shared keys only once.

## What the result means

For each sample the projected corners give a feasible vertical FOV interval.
The solver clips candidate pairs of neighbouring lenses against those
intervals and the zoom limit. It passes the entire reachable interval to the
next segment, not a greedy single lens. Then it works backward from the
reachable final lens nearest `preferredFov` (10–130°, default 50°), preferring
no lens change at each step. This finds a compatible path, not necessarily
the least total zoom. It never silently widens the limits or moves a key.

On `blocked`, check the zero-based segment, time and reason. A framing
conflict between two roles might need a different viewpoint, not another
lens. A failure during clipping marks where the feasible set ran out, not
necessarily the one sample to edit. No partial sequence is returned.

`dolly.frame(original,at)` scrubs the original same-script plan at any time,
including between grid samples. It returns a predicted view and unclipped
model-box rectangles (fractions from top left), or a conflict. Rates use
the outgoing segment at a key, except at the end. Editing a returned
sequence does not change that snapshot: replan after changes. Even a
`planned` path may fail between samples. Increase the sampling rate and
leave slack, especially on tight curves.

A draft is **not** footage, a visibility check or permission to play. For a
loaded set, check the candidate separately with `await timeline.probe(move.sequence)`.
Use [sightlines.compare](sightlines.md) for a closer look at specific views.
Recheck actual playback, clearance, occlusion, moving subjects and images
independently. The planner never takes the camera or contacts the game.

Offline checks: `node --test tools/tests/dolly.test.mjs`.
