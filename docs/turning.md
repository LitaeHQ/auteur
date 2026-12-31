# Turning things: pitch, roll and heading

Everything that has a heading can be tilted, in the same words everywhere. Angles are degrees about the thing's own axes.

| Name | Meaning |
|---|---|
| `heading` | 0 is north, 90 west |
| `pitch` | + nose up, - nose down |
| `roll` | + its right side down, 180 upside down |
| `rot` | all three at once: `[pitch, roll, heading]`, the order timelines, `attachTo` and prefab parts have |
| `hold` | `true` freezes it so, `false` lets it go |

```js
const box = await spawn.model("prop_am_bin_04e", { at: await me.spot({ ahead: 4 }), pitch: 20, hold: true });
await box.turn({ roll: 90 });      // what is left out stays as it is
return await box.rot();            // [20, 90, 0]
```

The game applies the roll first, then the pitch, then the heading. One attitude can be written in several ways: pitch 120 reads as
pitch 60 with roll 180 and the heading turned round, and straight up or down roll and heading are the same turn. So `entity.turn` compares
the whole attitude and says in `offDeg` how far it is off, as one angle.

## What holds, and what does not

| | `hold: true` | Loose |
|---|---|---|
| Object | keeps any attitude | falls as its weight wants. The answer is read once it lies still, and is `partial` when it moved on |
| Vehicle | keeps any attitude | tilted a little it falls back on its wheels, with `roll: 180` it comes to rest on its roof, `{ pitch: 0, roll: 0 }` sets it back on its wheels |
| Person, animal | keeps any attitude, the whole body, and clips still play | not possible: the game's own balance stands them upright within a second. The call is refused before anything is changed |

What is held cannot walk or drive. What sits in a vehicle turns with the vehicle, and what is attached with its parent: `attachTo(parent, { rot })` turns it there.

A thing that stands on the ground stays on it with its lowest edge. One in the air turns about its own position.

## Where it goes

| Call | Tilt |
|---|---|
| `entity.turn`, `entity.setPos`, `Assembly.move` | in place, or at another place |
| `spawn.vehicle`, `spawn.ped`, `spawn.peds`, `spawn.model`, `spawn.models`, `mesh.spawn` | as it is made (`spawn.models` holds with `freeze`, a mesh is always held) |
| `prefab.build`, `prefab.car`, `Assembly.clone` | the root, and every part with it |
| `place.on`, `picture.hang` | as it is set down or hung |
| `timeline.start`, entity tracks | `rot` in the keys, read back in every frame (`worstDeg`) |
| `stage.motionPlan` | `pitch` and `roll` beside `yawDeg` in every pose |
| `entity.attachTo`, `ped.hand`, prefab parts, `place.fit` | `rot`, in the parent's own axes |
| `entity.setHeading`, `entity.face`, group layouts | only the heading: what is held keeps its tilt, what is loose stands upright |
| `blocking.*` marks, `spawn.bodyguard`, `spawn.onStreet` | no tilt: people who stand and walk, and cars on their wheels |

`entity.heading()` is where the nose points, also of a tilted thing. The game's own `GET_ENTITY_HEADING` is not: it says 53 for 60 there, and 315 for
45 upside down.
