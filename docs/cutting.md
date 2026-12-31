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
Shots that still have to be filmed go into one description with their cut: [several shots, one film](film.md#several-shots-one-film).
`film.cut([a, b, c])` alone is a whole film: size and frame rate are those of most of the clips, and the sound is brought
to one loudness.

## What can be in it

| | How | By itself |
| --- | --- | --- |
| A piece of a clip | `from`, `to` or `seconds` in seconds of the clip, or `frames: [first, last]`, both shown | All of it |
| Slower or faster | `speed: 0.5`; its sound goes lower or higher with it | 1 |
| How it follows the one before | `join: "cut"`, `"crossfade"`, `"black"`, `"white"`, or with seconds: `{ crossfade: 0.8 }` | A straight cut |
| Another shape of picture | `fit: "bars"` shows all of it, `"fill"` cuts the edges off; `bars: "white"` colours them | Black bars |
| A part of the picture | `crop: [left, top, width, height]`, each from 0 to 1: `[0.25, 0, 0.5, 1]` is the middle half | All of it |
| Other colours | `grade: { exposure, contrast, saturation, warmth, tint, lut }` on a clip, or beside `music` for all. `exposure` is in stops, `saturation: 0` is black and white, `warmth` and `tint` go from -1 to 1, `lut` is a `.cube` file. `grade: false` leaves one clip out | As it was filmed |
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

It is also looked at and listened to, clip by clip:

| | Found when |
| --- | --- |
| `frozen` | The picture stands still for half a second or more while the clip goes on |
| `dark` | It is black for 0.4 seconds or more; a night with one lamp in it is not |
| `flicker` | Brightness goes up and down from picture to picture, in all of it or in a part, or one picture is unlike its neighbours |
| `repeated` | Four or more pictures in a second show the one before again: it was recorded more slowly than the file says |
| `sound` | A clip's sound is silent, has a hole, ends before the picture, or was recorded too loud |
| `words` | A clip begins or ends while somebody speaks, or the film ends before the narrator |

For words it has to know when somebody speaks: a `film.take` says so by itself, for any other clip give `speech: true` or
`speech: [[from, to]]`. Slow motion, stills, cards and fades are never called wrong. What else is meant to be so is said with
`intended: ["dark"]`, on a clip or for the whole film.

When anything is wrong the state is `partial`, and `problems` names the clip and the second. `notes` says what was done otherwise than asked, such as a
crossfade that a short clip had no room for, or a title after the end.

## Go on in another editor

```js
const f = await film.cut([arrival, chase, ending], { music: "song.mp3", titles: "Night run", timeline: true });
await film.cut("night-run.mp4", { timeline: true });                 // the same for a film that is there
```

`timeline: true` puts the film beside itself as a folder, `night-run-edit`; a path instead of `true` names another one.

| In the folder | |
| --- | --- |
| `night-run.otio` | The timeline, in [OpenTimelineIO](https://opentimelineio.readthedocs.io), a format of no single editor. It has nothing in it but clips, tracks and dissolves |
| `shots/` | A file for each clip in the size, frame rate and colours of the film, without titles or fades. It has up to a second more at both ends, and its own sound as it was recorded |
| `titles/` | Titles, subtitles and the colours of fades, as see-through pictures of the size of the film. Credits that roll are numbered pictures |
| `sound/` | Each sound as a file, at the level it has in the film, with its fades and the music already down under speech. Together they are the sound of the film |
| `subtitles.srt` | The subtitles as text, when there are any |

All paths in it are relative, so the folder can be taken anywhere. The timeline is made for programs that read this format; one
that does not can still use the files. The words of a title are in the notes of its clip, but its letters are a picture there.

### Film a shot again

```js
await film.cut("night-run.mp4", { clips: { chase: newTake } });
```

The new take gets the old one's place, length, colours and titles, in the new film and in the folder. `shots/chase.mp4` is
written over and nothing else is filmed or made again, so a project in another editor that uses it shows the new take where the
old one was. Clips go by their `name`; one without a name gets that of its file. A timeline that somebody changed in the folder is
never written over: the new one is put beside it.

## Plans of the offline planners

`reelStitch.plan` goes in place of the list of clips, with a film for each chapter:
`film.cut(plan, { clips: { arrival: "arrival.mp4" } })`. The answer of `captionDesk.handoff` goes in as `subtitles`, that of
`programMaster.gain` as `loudness`.

## What to know

- Every clip begins on a whole frame of the film. A clip with another frame rate shows its nearest picture; nothing is
  blended between pictures.
- Slow motion repeats pictures. For smooth slow motion film with a higher frame rate and give `speed`.
- At a straight cut the sound fades over 5 ms, so it does not click.
- The AAC encoder of Windows loses the first 10 ms of a film's sound. The sound files beside a timeline have them.
- The H.264 decoder of Windows stands still now and then. That is noticed after 30 seconds without any work, and the film is
  started again, at most three times.
- The film is SDR (BT.709, H.264 and AAC), at most 4096 pixels on a side.
- It is made in a process of its own with at most 1 GB of memory, and below normal priority when it is longer than about ten
  seconds, so a game beside it keeps its turn. Where the game leaves it almost nothing, it goes on at normal priority. A script that ends or is
  stopped stops it, and no half of a film stays.
