# Another color, the same material

`entity.color()` gives one thing another color and leaves it what it is. Wood keeps its grain, cloth its weave, a fence its
holes, a printed shirt its print and a road sign its symbol. Glass stays see-through and a neon sign keeps its letters. Other copies of the thing do not change.

```js
const crate = await spawn.model("prop_am_con_crate_01a")
const r = await crate.color("dark green")
return r.perShader        // for each material: what was done, and how
```

- **Color**: a name ("dark green", "navy", "light grey"), `"#RRGGBB"` or `[r, g, b]`.
- **A person**: `person.color("blue", { part: "shirt" })` dyes what this one person wears, and nobody else's clothes. `part` is a
  word for clothing, or a list of them. Without it everything they wear is dyed.
- **A vehicle** gets exactly this color on its body, for 256 cars at a time.
- **One color of several**: `person.color("red", { part: "shirt", from: "blue" })` changes only what is blue now. The rest of the
  print stays. White, grey and black work too. It works on things with a picture as well. Each call starts from the thing's own
  look, so of two calls with `from` on the same piece the last one counts.
- **`keep: "weave"`** takes the print off and leaves plain cloth in the asked color.
- **`shader`** picks some of the materials, as in `entity.setMaterial`.
- **`keep: "nothing"`** gives one flat color without texture.
- **Undo**: `entity.restoreMaterials()`. A vehicle: paint it again.

Most of the surface becomes the color you asked for: of a striped rug the wider stripe, of a road sign its plate, also when the
plate stands on a big black foot. What was lighter or darker stays lighter or darker, dirt as well.

## What the answer says

`perShader` has one line for each material:

| `result` | What it means |
|---|---|
| `kept` | It has the color and kept its look. `via` says how. |
| `solid` | It has the color but is flat now. `why` says why its look could not be kept. |
| `left alone` | A label or a stain on top of the surface. Name its shader to color it too. |
| `not possible` | It cannot take a color, and `why` says why. |

There are five ways, chosen for each material by itself:

| `via` | Used for | What happens |
|---|---|---|
| its own picture, multiplied | A picture of one hue: painted metal, plain wood, concrete | The tints of the material get other values, each as light or dark as it was. The picture is not touched. |
| its own picture, recoloured | Pictures of several hues, layered walls, glass, leaves, things under dirt, labels and stains | A copy of the picture is made, each point in the new color and as light or dark as it was. Holes stay holes. |
| its light | Lamps and lit signs | The picture in it gets the color and its light turns white, so a tube has the color by day too. |
| its threads, on this person only | Woven clothes on a person | The game mixes such cloth from threads. The threads get the color; weave, seams and folds stay. So do prints that are a pattern between two threads: stripes, checks, dots, camouflage. |
| its print and its threads, on this person only | Clothes with a printed picture, such as a tropical shirt | The picture of the print is made again in the new color as well. |

## Limits

- It reads the game's own files with vicerpf ([install](install.md)). Without them the color is solid, and the answer says so.
- The first color for a material takes a few seconds. The same one again takes a fraction of a second.
- Clear glass is made less clear, or its color would not show. What stands behind it still mixes in.
- Dirt, labels and stains lose their own shine, which lay over the color as a white film. The thing under them keeps its own. A
  stain that you name lets less of the wall through than before.
- Numbers that the game prints and icons of the map take no color: it is stored in the points of the model.
- A liquid in a glass, and fur (rugs, teddy bears), change in every copy of that model: the game draws both with the model's own
  material. The answer says so.
- The water of a fountain becomes solid: it has no color of its own.

## Does it last?

The game builds a person's body anew when clothes go on or off, or when the camera comes much closer. Their colors come back by
themselves, within half a second. `scene.back` gives them back too, also to somebody who had to be made anew, and
`looks.save` with `looks.put` takes them along to somebody else.

For several parts at once with a check on untouched copies, see [a reversible material palette](material-palette.md).
