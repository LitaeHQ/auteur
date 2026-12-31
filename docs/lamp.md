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

## What was measured

In the game, build 1794606036, December 31, 2026:

- **Even.** A driver's face at noon, in the shade of the roof, the car driving, filmed frame by frame. Three
  takes of 45 frames: the brightest skin varied by 0.6 to 1.1 % around its mean, the biggest step from one
  frame to the next was 1.4 %. Without a lamp the same drives varied by 2.9 to 4.3 %, and the face was a
  third as bright. In 8-bit picture values, which flatten bright tones.
- **Why a light flickers.** A light drawn from a script was missing in every second frame. This one is
  drawn by the addon in every frame.
- **Why it looked too bright on the move.** A light put where the car is trails it by a frame: 22 cm at
  35 km/h. This one is led by the car's speed; at 45 km/h it was 0.8 to 1.8 cm from its place on average and
  up to 28 cm in a frame that stuttered. `offCm` in `lamp.list()` tells it for each lamp.
- **Why it is too weak by day.** The game's own scripts use strengths of 0.5 to 125. By day nothing
  shows below about 10,000.

A camera that follows a car trails in the same way. In an exact film it doesn't, because the world stands
still for each picture.

`node tools/check/verify.mjs --all --only "lamp: a face"` measures the evenness again.

To choose the sun first, compare the hours: [game.lightStudy](scene-looks.md).
