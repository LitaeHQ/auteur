# Cut a film: several clips, music and titles become one video

`film.cut` makes one MP4 with sound out of clips, pictures, music, spoken lines, titles and subtitles. It works with the
game closed and needs no other program: the capture helper decodes, mixes and encodes with what Windows brings.

```js
const film1 = await film.cut(["arrival.mp4", take, { clip: "chase.mp4", from: 2, to: 9 }], {
  join: "crossfade",
  music: "song.mp3",
  titles: ["Night run", { text: "Vice Beach", clip: 1, at: 0.5, place: "lower" }],
});
```

A clip is a path, or what `capture.clip`, `film.take`, `film.shoot`, `film.video` or `film.cut` answered.
`film.cut([a, b, c])` alone is a whole film: size and frame rate are those of most of the clips, and the sound is brought
to one loudness.

## What can be in it

| | How | By itself |
| --- | --- | --- |
| A piece of a clip | `from`, `to` or `seconds` in seconds of the clip, or `frames: [first, last]`, both shown | All of it |
| Slower or faster | `speed: 0.5`; its sound goes lower or higher with it | 1 |
| How it follows the one before | `join: "cut"`, `"crossfade"`, `"black"`, `"white"`, or with seconds: `{ crossfade: 0.8 }` | A straight cut |
| Another shape of picture | `fit: "bars"` shows all of it, `"fill"` cuts the edges off; `bars: "white"` colours them | Black bars |
| A picture | Its path, `seconds`, `zoom: [1, 1.2]`, `focus: [x, y]` | 4 s, with a slow zoom |
| A card | `{ color: "black", seconds: 3, title: "The end" }` | |
| Its own sound | `volume`, `sound: false`, `soundIn` and `soundOut` as fades in seconds | As it was recorded |
| Music | `music: "song.mp3"` or `{ file, from, at, to, volume, fadeIn, fadeOut, duck, loop }`, or a list | Under the clips, to the end; begins again when it is too short; fades out |
| A narrator | `voice: "A sentence"` or `[{ say, at, subtitle: true }]`, or a file | One line after the other |
| Sounds at a moment | `sounds: [{ file, at, volume }]` | |
| Titles | `{ text, at, seconds, place, size, font, color, weight, fade, back, roll }` | In the middle, long enough to read |
| Subtitles | A `.srt` or `.vtt` file, or `[{ at, to, text }]` | |
| Beginning and end | `fadeIn: 1`, `fadeOut: { white: 1 }` | Fades to black when there is music |
| The file | `size: "1080p"`, `"4k"`, `"vertical"` or `[w, h]`, `fps`, `megabits`, `out` | |

`at` counts from the beginning of the film. With `clip: 2`, or the `name` of a clip, it counts from the beginning of that
clip, so a title stays with its clip when another one becomes shorter.

Music goes down by 9 dB while somebody speaks: the narrator, what people say in a `film.take`, and a clip with
`speech: true` or `speech: [[from, to]]`. `duck: 6` makes it less, `duck: false` turns it off.

## Change one thing

The plan is saved beside the film as `<film>.cut.json`. A change names only what is different and makes a new film; the
first one stays.

```js
await film.cut("night-run.mp4", { clips: { 2: { to: 7 } } });     // one clip shorter
await film.cut("night-run.mp4", { titles: { 0: "Night run II" } });
await film.cut("night-run.mp4", { music: { volume: 0.5 } });
await film.cut("night-run.mp4", { clips: { 1: null } });          // one clip out
```

Clips, titles, voice and sounds go by number or name. `null` takes one out, the number after the last adds one.
`dryRun: true` answers with the length and the cuts and writes nothing.

## What comes back

`path`, `seconds`, every cut with its time, `plan`, and `sheet`, a contact sheet of the finished film. `state` is
`verified` when the written file was opened again and

- it has every picture and its length,
- the pictures on both sides of every cut are the ones that belong there,
- the sound at every cut lies within 25 ms of its picture.

Else it is `partial`, and `problems` says what is wrong. `notes` says what was done otherwise than asked, such as a
crossfade that a short clip had no room for, or a title after the end.

## Plans of the offline planners

`reelStitch.plan` goes in place of the list of clips, with a film for each chapter:
`film.cut(plan, { clips: { arrival: "arrival.mp4" } })`. The answer of `captionDesk.handoff` goes in as `subtitles`, that of
`programMaster.gain` as `loudness`.

## What to know

- Every clip begins on a whole frame of the film. A clip with another frame rate shows its nearest picture; nothing is
  blended between pictures.
- Slow motion repeats pictures. For smooth slow motion film with a higher frame rate and give `speed`.
- At a straight cut the sound fades over 5 ms, so it does not click.
- The film is SDR (BT.709, H.264 and AAC), at most 4096 pixels on a side.
- It is made in a process of its own, below normal priority and with at most 1 GB of memory. A script that ends or is
  stopped stops it, and no half of a film stays.
