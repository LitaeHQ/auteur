# The game's own sounds

Say what you want to hear. The game has 68,787 sound effects in its files (animals, crowds, machines, doors, tools, weather,
alarms), and `sound.play` takes them in plain words:

```js
const truck = await spawn.vehicle("benson", { inside: false });
return await sound.play("the beep of a truck in reverse", { on: truck, range: 60 });
```

It sounds everywhere, at a place (`at`) or on something that moves (`on`), and fades out `range` metres from the camera.
The answer says which sound was taken (`game.sound`), what was asked and is not in its name (`game.without`), and the next best
(`game.others`). When the game has nothing by that name it says so and names the nearest.

## In a film

The same words go where a sound file goes:

```js
await film.take({ seconds: 8, camera, sound: [{ at: 0.5, file: "the beep of a truck in reverse", on: truck, range: 60 }] });
await film.cut([a, b], { sounds: [{ file: "rooster", at: 1 }] });
```

## Look for one

`sound.find("gas pump")` works with the game closed. A file of sounds has a name that says what it is about; most sounds in it
have only a number. Each is therefore described by what was measured of it: `seconds`, `db` (loudness, 0 is the most), `hz` (when it has
a clear pitch), `every` (seconds from one beat to the next) and `steady` (it goes on evenly, so it is good with `loop: true`).

- Words like beep, steady, short, long, high and low choose within a file: `sound.find("low steady hum")`.
- The name of a file lists everything in it: `sound.find("doors/doors.hangar")`.
- `sound.find(name, { like: true })` gives sounds that measure alike, whatever makes them.
- `sound.file(name)` gives the sound as a WAV. `capture.hear(clip, { like: file })` then proves that it is in a recording.

## Make the catalogue

`node tools/data/index-sounds.mjs` reads `audio.rpf` of your own copy of the game with [vicerpf](install.md). It decodes and measures
every effect in about four minutes. Nothing is played, and the game does not have to run. The result is
`mcp/knowledge/data/sounds-<build>.json` (3 MB), which stays on your computer, like everything taken from the game. A sound is decoded
again when it is first used, and kept in the temp folder.

## What it does not do

- Speech, radio, music scores and the sound of the cutscenes are not in it. People speak with `ped.say` and `ped.speak`.
- A sound is played as it lies in the file. The game mixes several of them into one engine or one door, and changes them by
  speed and room; that is not done here.
- 1,789 sounds have their real name back. The others keep their number.
