# Try it again from the same scene

A scene is set: four people, two cars, light, a camera. Then the crash is tried, and it is not right yet. `scene.back` puts the
scene back as it was, so that the next try starts from the same moment.

```js
await scene.keep("before the crash");
// ... try something ...
const r = await scene.back("before the crash");
return [r.state, r.asItself, r.madeAnew, r.left];
```

## What belongs to the scene

- Everything Auteur made, and everything a script gave a name or a tag. With `around: 40` also the people and cars of the
  streets within 40 m.
- The player, and the car they sit in.
- The camera of a script, clock, weather (held or not), wanted level, speed of time, the look of the picture.
- Running jobs, among them streets held empty; effects that go on; a timeline of this session; the values in `state`.

| Of | Comes back |
|---|---|
| People | place, clothes, mood, condition (drunk, wet, limp, marks), walk, seat, weapons and rounds, what is in the hand, health, settings, whose side they are on, and what they did: a clip goes on from the same moment |
| Vehicles | place, speed, paint, parts, plate, tyres, broken doors, windows, open doors, lights, engine, dirt, handling |
| Things | place, size, colour and materials, transparency, held or loose, and what they hang on |

## What the answer says

- `asItself`: it was changed and is right again. It is the same one, with the same handle.
- `madeAnew`: it was gone (deleted, blown up, or the game was restarted), and an equal one stands there under the same name. Its
  handle is new, so a script fetches it again with `entity("name")`.
- `removed`: made since the scene was kept, and taken away. `scene.back(name, { added: "keep" })` leaves it. What another client
  made always stays, and is named in `stayed`.
- `left`: what is not as it was, and why. `state` is `verified` only when everything was read again and nothing is left.
- `before`: the scene that stood just before is kept as `"before the last back"`, so
  `scene.back("before the last back")` takes a put-back back.

`scene.changes(name)` says what differs without touching anything. `scene.kept()` lists the scenes, `scene.forget(name)` drops one.

- `cannot`: what no call can put back, such as the dents of a car.

Only what differs is touched, so a small change is a small job. Measured with four people, two cars and twelve things:

| Since the scene was kept | Time |
|---|---|
| Nothing changed | 0.3 s |
| One or two changes | 0.7 to 3 s (a car's paint takes 1.6 s of that) |
| 14 changes at once | 4.5 s |
| 48 changes at once, among them people and cars made anew | 8 to 11 s |
| The game was restarted, everything is made anew | 17 s |

## How exact

This far off still counts as in place (`LIMITS` in `mcp/lang/scene_diff.mjs`):

| | Place | Turned |
|---|---|---|
| People | 0.15 m | 6 degrees (someone who stands shifts their weight) |
| Vehicles | 0.06 m | 1.5 degrees |
| Things, and whatever is held in place | 0.02 m | 0.7 degrees |
| The camera | 0.03 m | 0.3 degrees |

Health within 1, a clip within 2% of its length, the clock within a minute (a minute of the game is two seconds, so
right after a put-back it reads up to three more). Wetness and sweat go on by themselves in rain and
heat, and count only when they are far off.

Three things happen before anything is placed, because without them a scene did not stay put:

- What frightened people in the last try is forgotten, and until all is in place nobody listens to what goes on around. A driver
  who had seen somebody shot drove off in the car that was just put back, into another one.
- Fires that were not there when the scene was kept go out.
- A car or thing that was at rest is put back at rest: held for a moment, then let go. The game makes cars that sleep a little
  above the ground; one that is only placed there falls, and may roll.

## Tomorrow, or after a restart

A kept scene is a file in the data folder (`mcp/data/scenes`, or where `AUTEUR_DATA` points). In a new session of the same game
nothing is different. After a restart of the game nothing of the scene exists any more: `scene.back` brings the player to the
place, makes everybody and everything anew, and names them as they were called.

People are dressed from the look they had (a model has up to some hundred, each with its own hair, colours and fading), and then
piece by piece in what was changed on them. The look's number is the same in every run of the game, so it is what the file holds.

## What does not come back

- An exploded car stays dead whatever is done to it, so another one is made. The same goes for what was deleted.
- Dents: the game says that there are some, not which. A car that was dented when it was kept, and was repaired or made anew since,
  comes back with its health, tyres, windows and doors, and without the dents. Blood, glass and tyre marks on the ground stay until the game takes them away.
- A task without a clip (a walk to somewhere, a fight) starts again from its beginning.
- What a script of another program did, or what was done before Auteur was loaded, has no record: a clip or a colour set that way
  is not known.
- A half-open door of a car swings on, and stands a little further or less far open afterwards.
- A short effect is over and is not made again. Traffic and passers-by are other ones, unless `around` was given.
- People who walk and cars that drive get the place and the speed of the moment, and go on from there: no two tries are the same to
  the centimetre.

## How it works

The game is read in a few requests that travel together: natives for places and states, and the same readings that the other
calls use for clothes, paint and handling. What the game has no getter for (which clip, which colour, how something was hung) is the
last request of a client about it; the addon keeps those (`scene.notes`, see [the protocol](protocol.md)). `mcp/lang/scene_diff.mjs`
compares two readings, `scene_keep.mjs` reads and puts back, `scene_book.mjs` says what is done in which order.
