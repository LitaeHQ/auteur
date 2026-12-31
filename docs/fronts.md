# Which way a thing faces

A prop's heading is not its front. Most chairs, televisions, signs and vending machines look the opposite way, some look sideways,
and a crate has no front at all. Auteur knows which, for every prop, and these calls use it by themselves:

| Call | What the front does |
|---|---|
| `spawn.model(name, { facing })`, `entity.face(target)` | the front turns to the target; `"camera"` is a target too |
| `shot({ focus, angleDeg })`, `cam.lookAt(thing, { angleDeg })` | 0 is in front of its front |
| `shot({ focus })` | from the player's side, or from the front when that side has no surface |
| `place.fit`, `place.align`, `place.around` | the child's front looks out of the face; `face: "front"` is the parent's real front |
| `ped.sitOn(seat)` | they look out of the front, where the game marks how people sit or no back is felt |
| "in front of" and "behind" in a check of a picture | before the front of the prop, where it is known |
| `prefab.build` with `walls` or `ring`, `spawn.models` | the front looks out, or along `heading` |

A `rot` you give is used as it is, and `heading` still turns the model as it was made.

`entity.front()` tells you what is known:

```js
const tv = await spawn.model("prop_am_tv_02a", { facing: me });
const f = await tv.front();
// { front: "known", headingDeg, turnDeg: 180, sure, from: "rooms", bareDeg: [], says }
```

`front` is `"known"`, `"none"`, `"unsure"` or `"unknown"` (not on file and its model cannot be read). `"unsure"` means the answer is less certain
than where answers are right 19 times in 20: `says` names what is likeliest, `turnDeg` is the side the calls take, and a look settles it.
`sure` is how likely the answer is right, `from` where it comes from, and `bareDeg` the
ways from which the thing has no surface, like a sign from behind.

## Where it comes from

In this order (`mcp/knowledge/fronts.mjs`):

1. **Use.** Many seats carry the point where people sit. They look out of the front.
2. **Rooms.** Whoever furnished the game's rooms put things with their back to the wall. A model that often stands at a wall, always with
   the same side, has its front opposite. One that turns every side to the wall has none.
3. **Shape and pictures.** Each side is put into 39 numbers: where the surface is, which side has more detail, how much it differs from
   its own mirror image, how the pictures of its materials lie on it (a text lies upright, once, and in more detail), and on which side
   the named parts are, like knobs, handles and the point where people use it. One small model says which side is the front, a second
   one whether there is a front at all. The second one also hears what its words stand for: how often all the props with the
   same word in their name, folder or parts have a front.

`usesOf(model)` in the same file gives those points: where on the thing people sit, how high, and which way they look.

No answer is written by hand. The two models learn (`mcp/knowledge/fronts_learn.mjs`) from the rooms and from about a thousand random
props that were judged by eye from pictures. Those only teach: what is said of such a prop is worked out like for any other. What was
learned is in `mcp/knowledge/front-weights.json`, as numbers.

- `node tools/data/extract-assets.mjs uses` and `shapes` read the game's files.
- `node mcp/knowledge/fronts_learn.mjs` learns anew and sets the certainty below which the answer is "unsure"; `--check` only says how
  well it does on props it did not learn from. It needs the judged props, `raw/game/front-labels.json`, which stay on the maker's computer.
- `node mcp/knowledge/build.mjs --facts` works the answers out into `data/fronts.json`. A prop that is not in there is judged by its own
  model file when `entity.front()` is asked.

## How good it is

140 random props were judged by eye from pictures before any answer was seen, and looked at once, on finished code. None of them was
learned from. 139 could be judged; for 15 of those two answers count as right, like a stand that may or may not have a front.

| | Right | Wrong | "unsure" |
|---|---|---|---|
| Has a front (63) | 35 | 1 called "none" | 27 |
| Has no front (76) | 43 | 1 given a front | 32 |
| All (139) | 78 | 2 | 59 |

So 78 of the 80 answers it gave were right, and for four props in ten it says that it is not sure. What it names as likeliest was right
for 121 of the 139. The calls above turn a thing by its likeliest side in any case: that was the right side for 51 of the 56 that
surely have a front, where the heading was right for 8.

It is mostly unsure of doors and signs with two sides, printed packages (the print is not in the model's file), figures and
statues, and vehicles that look along their heading. When it matters, look: `shot({ focus: thing, angleDeg: 0 })`.
