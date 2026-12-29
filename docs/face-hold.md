# A face held at any moment

The game plays a face clip and gives no way to stop it or put it at a time. `ped.holdFace` does: the face stands at the moment you ask
for, as long as you want. Blinks, moods, speech and the game's small looks do not get through until you let go.

```js
const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true });
await p.holdFace({ clip: "yawn", phase: 0.4 });      // or time: 1.2 (seconds)
await p.holdFace({ step: 1 / 30 });                  // one frame of a film on
await p.holdFace({ speed: 0.25, loop: true });       // slow; 0 stops it, -1 runs it backwards
await p.holdFace("still");                           // whatever the face shows now
await p.holdFace(null, { fade: 0.3 });               // the game's again
```

`clip` is an expression (`anim.faces()` lists them) or `{ dict, clip }`, also one of your own from `anim.load`.

## Single channels

```js
await p.holdFace({ jaw: 0.5, eyelid: 0, smile: 0.6, eyes: [0.3, 0] });
```

Numbers go from -1 to 1, and 0 is at rest: `jaw` (1 open), `eyelid` (-1 closed), `brows`, `smile`, `frown`, `squint`, `pucker`,
`eyes: [to their left, up]` (1 is 40 degrees to the side and 30 up, as far as the game turns them),
and every other channel that `anim.load` has. The game keeps lips together whatever the jaw does; who sets `jaw` lets go of them too, and
`upperlip_together_part: 1, lowerlip_together_part: 1` shuts them again. `l_` or `r_` before a name is one side. A call adds to what is held, `null` gives one channel back.

`rest` says what the channels show that you do not name:

- `"live"`: what the game does with them, moods and blinks too. This is so when no clip is held.
- `"none"`: nothing, a blank face. This is so with a clip, so that the same phase is the same face each time.
- `"still"`: what they showed at the moment of the call.

`ped.holdFace()` without anything reads the face: `channels` are the values it is made of, whoever set them.

## Eyes

```js
await p.holdFace({ look: "camera" });                // or a point [x, y, z], somebody, { entity, bone, offset }
```

The eyes stay on it when it moves and when the head moves, each eye by itself, and the lids go along. Only the eyes turn. `look` in
the answer says when the target is more to the side than eyes go. `look: null` lets them go. `look` and `eyes` take each other's place: the last one said counts. `ped.faceBones()` answers with
`eyes`: how many degrees each one is turned, read from the eyeballs themselves.

## A mouth that speaks

`ped.say` moves the lips with the words by itself. For a sound that is there already, or a mouth at a time:

```js
const line = await p.say("Is this your car?", { face: false });
await p.lips(line.file, { at: 0.4 });                // the mouth 0.4 s into the line, held
const s = await sound.play("C:/voice/line.wav", { on: p });
await p.lips("C:/voice/line.wav", { sound: s });     // follows the sound itself, also when it starts late
```

For a line of `ped.say` the voice names its mouth shapes, so the lips are those of the words. For any other WAV they come from the sound:
how loud it is opens the jaw, its tone rounds or widens the lips, hiss brings the teeth together, a short dip closes them. That
looks like speaking; it does not tell every sound.

Your own values over time: `ped.lips({ seconds: 2, jaw: { 0: 0, 0.5: 1, 2: 0 } })`.

## In a film

```js
await film.shoot({ seconds: 3, camera: [...], actors: [
  { who: p, face: { lips: line.file } },
  { who: q, keys: [{ at: 0, face: { clip: "smile", phase: 0 } }, { at: 2, face: { phase: 0.6, eyes: [0.4, 0] } }] },
] });
```

Every frame has the face of its moment and is confirmed only when the face was made of it. In `film.take`, `do: [{ at: 1, say: "..." }]`
gives the lips of the words in all three ways of playing.

## How it works

A clip, a mood, speech and blinks all end up as numbers, one or two for each of about 90 channels. Then the game makes the bones and the
shape of the face out of them, in worker jobs. Just before each job the addon puts its own numbers there. It asks the game's own function what a clip
gives at a time, so a held moment is the clip's own. After that nothing is added any more.

The eyeballs are bones that the game turns itself, by the same two numbers as the lids. They are written in the same place.

## What to know

- A face is worked out only while it is near and in the picture. The answer says so when it is not, and the face shows as soon as it is.
- Jaw, tongue and lip corners are bones: `ped.faceBones()` says where they are, to compare two faces. Lids, brows and the rest of
  the lips only shape the skin: read them with `ped.holdFace()` and look at a picture.
- Hair, ears and breathing go on. For a picture that stands still altogether, stop time as well (`film.shoot` does).
- 32 faces at once. A held face goes back to the game when the script's agent disconnects.
