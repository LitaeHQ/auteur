# Which way a thing faces

A prop's heading is not its front. Most chairs, televisions, signs and vending machines look the opposite way, some look sideways,
and a crate has no front at all. Auteur knows which, for every prop, and these calls use it by themselves:

| Call | What the front does |
|---|---|
| `spawn.model(name, { facing })`, `entity.face(target)` | the front turns to the target; `"camera"` is a target too |
| `shot({ focus, angleDeg })`, `cam.lookAt(thing, { angleDeg })` | 0 is in front of its front |
| `shot({ focus })` | from the player's side, or from the front when that side has no surface |
| `place.fit`, `place.align`, `place.around` | the child's front looks out of the face; `face: "front"` is the parent's real front |
| `prefab.build` with `walls` or `ring`, `spawn.models` | the front looks out, or along `heading` |

A `rot` you give is used as it is, and `heading` still turns the model as it was made.

`entity.front()` tells you what is known:

```js
const tv = await spawn.model("prop_am_tv_02a", { facing: me });
const f = await tv.front();
// { front: "known", headingDeg, turnDeg: 180, sure, from: "rooms", bareDeg: [], says }
```

`front` is `"known"`, `"none"` or `"unknown"`. `sure` is how likely the answer is right, `from` where it comes from, and `bareDeg` the
ways from which the thing has no surface, like a sign from behind.

## Where it comes from

In this order (`mcp/knowledge/fronts.mjs`):

1. **Use.** Many seats carry the point where people sit. They look out of the front.
2. **Rooms.** Whoever furnished the game's rooms put things with their back to the wall. A model that often stands at a wall, always with
   the same side, has its front opposite. One that turns every side to the wall has none.
3. **Shape.** Two small models learn from those rooms what a front looks like: where the surface is, which side has more
   detail, how high the thing is along each side, where its origin lies, how much the sides differ. They judge every other prop.

`usesOf(model)` in the same file gives those points: where on the thing people sit, how high, and which way they look.

No prop is marked by hand. `node tools/data/extract-assets.mjs uses` and `shapes` read the game's files, and
`node mcp/knowledge/build.mjs --facts` works the answers out into `data/fronts.json`. A prop that is not in there is judged by the
shape in its own model file when `entity.front()` is asked.

## How good it is

200 random props of 22 kinds were judged by eye from pictures before any answer was seen. Half served to build it, the other
half was looked at once, at the end. Of those, 92 could be judged:

| | Right | Wrong |
|---|---|---|
| Has a front (37) | 27 | 9 called "no front", 1 the wrong way |
| Has no front (55) | 48 | 6 given a front; 1 not on file |

Where it was at least 85% sure, 46 of 47 were right. The calls above also turn a thing that may have no front, by its likeliest side: for
the 37 with a front that was the right side 35 times, where the heading was right 3 times. Taking the side opposite the heading
for every prop does as well on those 37, but cannot say which have no front.

Mostly missed: small things that stand free, like a chess piece or a microphone. When it matters, look:
`shot({ focus: thing, angleDeg: 0 })`.
