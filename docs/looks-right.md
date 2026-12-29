# Does it look right?

Say in a sentence what the picture should show. The answer says what is right, what is wrong, where in the picture, and
which call repairs it.

```js
const v = await vision.check("a woman in a red dress leans on a green car at night");
// { verdict: "wrong", right: ["the car is green", …],
//   wrong: [{ what: "it is night", why: "the clock says 13:00", repair: "await game.setClock(23, 0)" }], id, cast, ms }
if (v.verdict === "wrong") return await vision.repair(v);   // runs the repairs and looks again
```

Nothing has to be built first. The call finds the people, vehicles and things the sentence names, those Auteur made
first, and looks at the view as it is. The sentence may be the request itself, as it was typed: "can you put a red car
next to the blue one on the beach, thanks" is read as what the picture should show.

## It comes along by itself

| Call | With a sentence | Without one |
| --- | --- | --- |
| `shot({ shows })` | A verdict on that view, in `verdict` | Only what looks broken in what Auteur made, and only if something does. `verdict: false` leaves it out |
| `capture.clip({ seconds, shows })` | A verdict on those seconds | Nothing |
| `film.shoot({ …, shows })` | A verdict on a few of its frames, with the state read while it was filmed | Nothing |
| `film.take(shot, { shows })`, `film.rehearse(shot, { shows })` | The same for a shot described once, live or frame by frame | Nothing |
| `prefab.build({ …, shows })` | The camera goes round to a clear view, looks, and is given back | The same look for what is broken |

## The three verdicts

- `right`: every word was understood and measured, and everything holds.
- `wrong`: at least one thing does not hold. Each has `what`, `why`, `where` (`[left, top, right, bottom]`, 0 to 1), for a
  clip `atS`, and `repair` when a call is known.
- `look`: what could be measured holds, and something only an eye can tell is left. `ask` has one question and the
  smallest picture that answers it. Look at the picture and answer. After "no", say what there is instead: it comes back
  as the reason.

```js
return await vision.answer(v.id, { 1: "yes", 2: "no: a red cap", broken: "the left hand goes through the door" });
```

Two things of one kind ("a man in black and a man in grey") are told apart by whatever fits the sentence best. Where no
measure can tell them apart, the question names them by where they stand: "the man on the left".

## What it decides

| | |
| --- | --- |
| Who and what | how many, colours, left and right, in front, behind, between, on each side, stacked, on, inside, how far |
| People | poses, a smile or an angry face, crossed arms, a raised arm, pointing at something, up or down, what they wear or do not wear and in which colour, who holds what, who looks where, who sits at the wheel |
| Vehicles | open doors and hood, lights, dirt, burst tyres, a missing wheel, upside down |
| The picture | day and night, weather, warm, cold, dark, black and white or in color, close or wide, from the waist up, in profile, from above or below, tilted, sharp, whole, not covered, size, room over the head |
| What happens | walking, running, getting in and out, stopping, falling, in what order, and what the camera does, a zoom too |
| What looks broken | floating (turned over too), sunk in, stuck in a wall, no pose, no head, not drawn in full, the camera inside something, frozen, feet that slide, a jump between two frames, somebody gone for a moment |

Grass, sand and paving are known by what the game says the ground is made of; the rest of a place, and what clothes and
styles look like beyond that, comes back as a question.

## Help with the repair

- `vision.frame(entity)` puts the camera where all of it shows: whole, level and with nothing in between. `close: "waist"`
  shows a person from the hips up.
- `vision.bring([people and things], "beach")` takes a finished scene somewhere else: grass, beach, water, street, indoors,
  or a kind of venue such as a bar or a shop. Everybody keeps their place and pose toward each other, and the camera goes
  to the side from which the water or the venue is behind them. The player goes along and stands behind the camera.
- `ped.pointAt(entity)` stretches an arm out at something, and reads from the bones how far off it is.

## Limits

- Not everything that is wrong has a repair: `wrong` then has no `repair`, and [Status and limits](status.md) lists what is
  known to be missing.
- It measures on the game's own knowledge of the frame. Who somebody is comes from the entity, not from the face.
- For a clip the camera may move, but colour and "not covered" are surest with a still one.
- Somebody else's take or a picture file without its record can only be judged on sharpness, light and flicker:
  see `vision.judge` in the [language reference](language.md).

How often it is right is in [Status and limits](status.md), and how that was measured in [Testing](testing.md).
