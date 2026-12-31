# Light for film

`lamp.on` hangs a light that stays with a person, a vehicle, a thing or a place.

```js
const car = await entity("getaway"), driver = await entity("driver");
await lamp.on(driver, { from: "front", colour: "warm" });
return await film.take(shot, { final: true });
```

- **Who is lit.** For a person it is the face. In a vehicle the lamp goes with the vehicle, not with
  the head, so a nod doesn't change the light. Somebody who gets in or out later needs a new lamp.
- **Where it hangs.** `from` is `front`, `left`, `right`, `behind`, `above` or `below`, seen from the
  one who is lit, or `[right, ahead, up]` in meters. At a point `[x, y, z]` it hangs right there.
- **How bright.** `brightness: 1` lights a shaded face well at noon. The number for the game follows
  from the distance, so the same brightness looks the same from nearer or farther away.
  By night the game's exposure opens, and a thousandth is enough: begin with `0.001`.
- **Which color.** A name, `"#RRGGBB"`, `[r, g, b]`, or a white: `"warm"`, `"daylight"`, `"3200K"`.
- **How long.** Until the script ends, for `seconds`, or until what it is on is gone. `stay: true`
  keeps it until `lamp.off()`.

The lamp itself can't be seen, throws no shadow and shines to all sides. For a lamp that stands in the
picture, see [a temporary practical lamp](practical.md).

To choose the sun first, compare the hours: [game.lightStudy](scene-looks.md).
