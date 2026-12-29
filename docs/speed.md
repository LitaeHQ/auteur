# How fast the calls are

A call that changes something answers when the effect was read back. It used to wait a fixed time first, long enough for the slowest
case. Now most of them look in every frame and answer as soon as the effect stands, for a few frames in a row. `verified` means what it
meant before.

The 60 most used calls were measured in the game, in one scene with one car, one person and one box: the median of two or three runs, on
one computer, at about 30 pictures a second. One request takes one picture, so about 33 ms is the least a call can take.

| Call | Before | After | Why |
|---|---|---|---|
| `me.teleport` | 4930 ms | 3002 ms | not changed: the game loads the place, which varies |
| `Vehicle.restore` | 1589 ms | 628 ms | answered when every slot has read right for 3 frames, no fixed 400 ms per fit |
| `Entity.setMaterial` | 2542 ms | 1781 ms | its two helper props are made side by side; a colour that is new to the game is a picture it has to read |
| `law.setWanted` | 966 ms | 369 ms | answered when the stars have stood for 3 frames, and watched for 1.5 s more; slower just after an earlier police visit |
| `me.give` | 1470 ms | 899 ms | not changed: the game draws the weapon, which varies |
| `me.teleport near` | 768 ms | 306 ms | within 150 m, outdoors, with the ground there loaded: a few steady frames, then a fall watch of 1.5 s after the answer |
| `Vehicle.paint` | 568 ms | 173 ms | the paint under it goes off in the same request; answered when it reads right for 3 frames |
| `Ped.goTo` | 1705 ms | 1320 ms | not changed: they walk |
| `Vehicle.paint exact` | 640 ms | 267 ms | the same, and the colour is read every 20 ms, not every 100 |
| `Vehicle.windowTint` | 500 ms | 166 ms | answered when the tint reads right for 3 frames |
| `Ped.pose` | 406 ms | 134 ms | looks at the arms at once and not after 120 ms |
| `Vehicle.lights` | 399 ms | 166 ms | all lamps read side by side until right three times, no fixed waits |
| `spawn.peds` | 1431 ms | 1230 ms | answered when all stand still for 4 frames; the game makes one at a time, up to a third of a second each |
| `world.population` | 430 ms | 270 ms | read as soon as it is set |
| `game.weather` | 268 ms | 135 ms | read until named twice, no fixed 150 ms |
| `me.press` | 403 ms | 303 ms | the button is held 0.2 s as asked; two requests less around it |
| `Vehicle.doors` | 427 ms | 330 ms | looked at every 30 ms; a door takes the time it swings |
| `spawn.vehicle` | 277 ms | 206 ms | the times are from before 2026-12-29: since then it answers when the car stands on its wheels and is drawn in full, not while a coarse stand-in hangs above the ground. Six cars took 0.5 to 3.1 s on a busy computer |
| `Entity.delete` | 130 ms | 68 ms | answered in the first frame in which it is gone |
| `Ped.mood` | 260 ms | 201 ms | who they are and what they show is read side by side |
| `Entity.appearance` | 101 ms | 65 ms |  |
| `me.setHeading` | 168 ms | 137 ms |  |
| `Entity.attachTo` | 98 ms | 67 ms |  |
| `Vehicle.push` | 301 ms | 271 ms | answered when the car moves |
| `Ped.hold` | 103 ms | 73 ms |  |
| `Vehicle.handling` | 167 ms | 139 ms | set, three frames and read in one request |
| `Vehicle.repair` | 206 ms | 180 ms | four conditions in one request, no fixed 100 ms |
| `wardrobe.wear` | 172 ms | 165 ms |  |
| `anim.play` | 105 ms | 101 ms |  |
| `world.clear` | 169 ms | 165 ms |  |
| `hud.mark` | 139 ms | 136 ms |  |
| `Vehicle.dirt` | 131 ms | 129 ms |  |
| `Entity.color` | 267 ms | 266 ms |  |
| `Vehicle.setHeading` | 101 ms | 101 ms |  |
| `Entity.scale` | 97 ms | 97 ms |  |
| `spawn.model` | 101 ms | 102 ms |  |
| `me.enter` | 100 ms | 101 ms |  |
| `Vehicle.customs` | 120 ms | 135 ms |  |
| `shot focus` | 1200 ms | 1227 ms | not changed: the camera cut needs 0.45 s before the light and the details are right |
| `prefab.build` | 635 ms | 675 ms | not changed: one thing is made after the other |
| `spawn.ped` | 334 ms | 376 ms | not changed: the game loads and makes it |
| `Ped.getIn` | 3664 ms | 3771 ms | not changed: they walk and open the door |
| `me.goto` | not measured | 1553 ms | not changed: the game loads the place, which varies |

A row without a word in the last column was not changed. It can still differ by a frame or two between two measurements. Calls that only read, such as `me.pos`, `world.find` or `world.raycast`, take one request and are left out.

These are the times of one run on 2026-12-29. In a later run the game stood still twice, for 6 and 4 seconds, and the person of the scene
could not be held or walk to the car. The calls for people, the doors and a new colour took much longer there, or were `partial`; painting,
tints, lights and deleting took the same as in the table. That run ended before the calls from `anim.play` on.

## What is watched after the answer

Some effects can be undone a moment later. The call then answers at once and the addon watches on. What did not last is told as a notice
with the next answer:

- `me.teleport` close by: a fall within 1.5 s. Indoors, far away, or where the ground still has to load, the whole watch comes before the
  answer, as before.
- `law.setWanted`: stars that go within 1.5 s. Within 5 s after an earlier police visit the call waits itself, because the game then takes
  new stars away again.
- `vehicle.paint`, `fit`, `windowTint` and `restore`: a part or paint the game takes back within a second.

`node tools/check/check-late.mjs` shows that both kinds are told, and that what lasts is not spoken of (`--game` for the running game).

## Measure it yourself

```
node tools/bench/call-times.mjs --out now.json           # in the running game, about three minutes
node tools/bench/call-times.mjs --only paint,teleport    # some of them
node tools/bench/call-times.mjs --compare old.json now.json
node tools/bench/call-times.mjs --keep now.json          # these become the known times
```

Each measurement is compared with `tools/data/call-times.json`. A call that takes more than twice its known time and clearly more
frames, asks the game much more often, or no longer says `verified` is named with `SLOWER`. It is a warning, as a busy computer can do that
once; `--strict` makes it an error.

## For who writes a call

- `holds(calls, conditions, { frames: 3, timeout })` sends the calls and answers when all conditions have held for that many frames.
- `inOne([op, { op: 'wait', frames: 3 }, op])` does several operations in one request.
- The operation `late.watch` watches conditions after the answer, and tells when one stops holding.
- With `AUTEUR_SPENT=1` a result has `took`: how long each call took, its requests, and what it waited in.
