# A whole performance as one animation

`anim.compose` makes one clip of a whole performance: somebody walks a path, slows down, turns, sits on a bench, waves and
talks. The clip carries the person over the ground by itself, every foot is set down in one place, and where they are at any time is known
before it plays.

```js
const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00");
const r = await anim.compose({
  who: p,
  steps: [
    { walk: 4, bend: 40 },              // 4 m along an arc that ends 40 degrees to the left
    { walk: 1.5, pace: "slow" },        // goes on without a halt
    { turn: "left" },
    { stand: 3 },
  ],
  over: [{ step: 3, at: 0.3, seconds: 2, bones: { rightUpperArm: [0, -80, 0] } }],
  face: { jaw: { 0: 0, 8: 0, 8.4: 0.6, 9: 0 } },
});
r.at(5.2);                              // where they will be, which way they look, where each foot is
return await r.play({ measure: true }); // plays it, and says how far the game was from the plan
```

## The steps

| Step | What it does |
| --- | --- |
| `{ walk: 4 }` | Metres straight on. `bend: 60` makes it an arc that ends 60 degrees further to the left, `-60` to the right. |
| `{ walk: [[x, y, z], ...] }` | Through these points, with corners rounded by `round` metres (1). `heading` is how they stand at the end. |
| `{ turn: "left" }` | Also `"right"`, `"around"` or degrees, left positive. |
| `{ face: point }` | Turns to a point, a person or a heading. |
| `{ stand: 2 }` | Seconds. After a `sit` they stay seated. |
| `{ sit: point, heading, seconds }` | Walks to the seat, sits down and stays. `heading` is where they look when they sit. The point is the top of the seat, or the seat's own place on the floor. A free bench of `(await world.activity()).free` is taken as it is, with its heading. `on: true` as the first step: they sit there from the beginning. |
| `{ clip: { dict, clip } }` | A clip of the game with the whole body, from `from` for `seconds`, at `rate`. `arrive: { at, heading }` is where it has to begin: they walk there first. After a `sit` it is played on that seat, see below. |

- `pace` of a walk: `"very slow"`, `"slow"`, `"normal"`, `"fast"` or metres a second. Walks behind each other are one walk.
- A point is `[x, y, z]` in the world, an entity, or `{ ahead: 3, left: 1 }` in metres from where the performance begins.
- A turn before a walk another way, the walk to a seat, and standing up again are put in by themselves. `r.steps` lists what
  there is, with times.

`over` lies on top, at a time of the whole performance, or `at` seconds into step number `step`. A clip takes only its `part`
(`rightArm`, `leftArm`, `arms`, `head`, `upper`, `body`); `bones` are degrees as in [anim.load](own-clips.md). `face` is for the whole time.

## Hands on the beat

```js
const r = await anim.compose({
  who: p,
  say: "I gave you my word, and I kept it.",
  hands: [
    { hand: "right", on: "my", to: "heart", hold: 0.3 },
    { hand: "right", on: "word", at: 0.4, toward: friend },          // points at a friend 0.4 s after the word
    { hand: "both", on: "kept", to: { of: "belly", ahead: 0.12 }, palm: "up" },
  ],
});
r.people[0].hands;                      // when each mark is, and how far the hand is from it
```

You say where a hand is and when. The way there, the elbow, the shoulder and the wrist follow, and between the marks the arm
goes back to what the walk, the seat or the stance does. It works in every step, and in the steps' own clips.

| Part of a mark | What it is |
| --- | --- |
| `hand` | `"right"`, `"left"` or `"both"`. |
| `at`, `step` | Seconds of the performance, or of that step. |
| `on`, `nth`, `at` | A word of `say`, which time it is said, and seconds after it (before it below 0). |
| `to` | A place on their own body, `[x, y, z]`, a person, a thing, or `"rest"`: what the clip underneath does. |
| `to: { of, part, right, left, ahead, up, out }` | Metres from any of these. `of: "other"` is the second person. `part` is a place on that person (`"shoulder"`: the nearer one) or a bone of the thing. `out` is away from the middle of the body. |
| `toward` | The same, or `"ahead"`, `"up"`, `"left"` ...: it points there. |
| `hold` | Seconds it stays, 0.15 unless said. 0 passes through without a halt. |
| `move` | Seconds of the way there. Without it, what a person takes for that distance. |
| `palm`, `tips` | Where the palm and the fingers look: `"up"`, `"down"`, `"ahead"`, `"back"`, `"left"`, `"right"`, `"in"`, `"out"`. |
| `touch`, `shape` | What is on the mark: `"palm"`, `"fingertips"`, `"wrist"`. `"open"`, `"fist"` or `"point"`. |

The places on a body are chest, heart, belly, hip, thigh, knee, shoulder, neck, chin, mouth, nose, cheek, ear, temple, forehead and head. `"left"`, `"right"` or
`"other"` before one says which side.

- Somebody of the performance is followed as they move. Anybody else, and a thing, is where it was when the performance was composed.
- A mark out of reach is refused: how far it is, and what the arm reaches. So is one that would need more than 5 m/s, or an elbow or a wrist that
  turns further than one does. A mark that is only just in reach as they walk by gives a line in `notes`.
- `say` is a sentence, `{ text, at, step, voice, rate }`, a recording `{ file, words: { 0.4: "you" }, at }`, or a list of them. `r.play()` starts
  the voice with the clip, and the lips follow it. A recording does not say when its words fall, so you give the ones you need.
- With `hands` the clip has 60 frames a second. The game goes straight from one frame to the next, and with 30 that is a small jerk in every other picture.

## Two people

```js
const r = await anim.compose({ who: a, with: { who: b, right: 0.8 }, steps: [{ walk: 5, bend: -60 }, { turn: "right" }, { walk: 2 }] });
await r.play();
```

The second one keeps that place beside the first, in step. `over` is for both, unless `with` has its own; `face` is the first one's, and
`with: { who: b, face }` that of the second. Where they turn, the inner one turns on the spot and the outer one walks around
them. To sit down each turns on their own spot.

## Play it, look at any moment, keep it

- `r.play({ from, rate, wait, measure })` puts everybody at their beginning and starts them together. `wait` answers at the end with how
  far off they ended. `measure` reads hips and toes in every frame.
- `r.show(t)` stands them still at that time, for one picture after the other.
- `r.at(t, 1)` is about the second person. `anim.composed(name)` gives the same thing in a later script.
- `save: "take.zcd"` in the second argument writes a file, which `anim.load` takes. `anim.play` carries the person along with it too. The
  face goes into `take_face.zcd`, as its clip `ja_browsnervous_01_u`: the game plays a face apart from a body. `r.play()` and `r.show()` do both together.
- `who: "female"` or `"male"` plans without a game. Pieces come from the game's files through
  [vicerpf](https://github.com/0x000NULL/vicerpf), once.

People come in sizes, from 0.91 to 1.03 of the skeleton, and the game makes a clip's way longer or shorter by that. Each clip is therefore made for
the person it was composed for (`r.people[0].size`). Somebody else who plays the file walks that much further or less.

The person must be free to move: `spawn.ped(..., { hold: true })` pins them to their place, and `r.play()` lets them go first.

## How it works

The game's walks, starts, stops and turns are made for a straight line and one length of step. A performance lays such pieces on the
path and stretches them a little, so that the whole number of steps fits. Alone that would make the feet slide. So a piece only says how the body moves and when
a foot stands. Every time a foot stands it gets one place, the middle of where the piece would have it, and the leg is bent to reach it. In
the air the foot goes from the one place to the next. Where a leg would not reach, the hips come down a little. A foot that would be
turned too far lifts for a step in between.

The path is in the clip as the game's own walks have theirs: a place and a rotation of the whole person for every frame, from where
the clip began. The game reads which values these are from a short list at the end of the clip's data. A step is also a tag, the
game's own word for a foot that comes down.

The game keeps the middle of a person over the floor and out of furniture. So who sits is drawn on the seat, while `pos()` still says the
place before it where they stood. `r.at(t)` is where the body is.

**Any clip, on any seat.** The origin of a clip is not the same for all: the game's sitting scenarios have it on top of the seat, its gestures for
people who sit 0.57 m or 1 m above something else. So after a `sit` a clip is placed by the body: the thighs rest where they rest in the
game's own clip of somebody on a bench. Feet that end within 15 cm of the floor are put on it; on a bar stool they hang as in the clip.
`ped.sitOn(seat, { clip })` does this on any prop. It feels how high the seat is, where its back and its front edge are, and measures on the body
how far the thighs are over the surface (`offCm`).

The game also cannot turn a person as fast as a body turns. When a clip asked for 170 degrees a second and one picture of the game came a few
thousandths of a second late, the person stopped moving for the rest of the clip. So the person never turns faster than 75 degrees a second. They begin before the body
and are done after it, and the bones hold the difference. During a quick turn `heading()` is therefore up to 80 degrees from where the body looks.

## How exact it is

**Keep them in the picture.** The game takes the clip of somebody the camera does not see on in every sixth frame only, and of somebody 70 m away in
every second. There it loses a part of the way: mostly 10 to 30 cm in 5 m, and up to 3 degrees. No setting was found that changes this. `measure` tells it:
`animated: 0.19` means that the clip went on in 19% of the frames. A frame held with `r.show(t)` is within 1 mm of the plan over the ground.

Measured in the game with `measure`, which reads the hips and toes in every frame, with everybody in the picture. Limits: 0.1 m from the path, 3 cm for a foot
that stands, 5 cm in the distance of two people.

| Performance | Takes | Off the path, at most | A standing foot moves, at most |
| --- | --- | --- | --- |
| 12 s alone: a curve, slower, a turn, a gesture | 4 | 3.3 cm | 1.7 cm |
| Walk fast, turn around, walk back | 2 | 2.1 cm | 1.4 cm |
| Walk to a bench of the game, sit down, get up, walk on | 2 | 1.7 cm | 1.7 cm |
| A step up a kerb | 1 | 2.4 cm | 1.2 cm |
| Two people, 12 s | 3 | 4.6 cm, their distance 4.9 cm | 1.2 cm |

A clip belongs to a dictionary that was made for a man, and the game then puts a woman's hips 8.8 cm lower, with her knees bent. The clip is written with
that much more, so she stands and walks as planned.

### The hands

Offline, read back from the clip that is made, at 60 frames a second (`tools/tests/hand-marks.test.mjs`): less than 0.1 mm from the mark at its
time, at most 1.8 m/s, 12 m/s² and 125 m/s³ of jerk standing, walking and seated. A straight reach of half a metre in 0.6 s, as people make it, has 139 m/s³.
A fixed point that they walk past takes up to 200, and one at the very end of the arm up to 450. Beyond 600 `notes` says so.

In the game `measure` reads the wrist and a knuckle in every frame, and compares them with the clip at the moment the game was in it:

| Performance | Takes | From the mark, at most | Later than the clip |
| --- | --- | --- | --- |
| Hand on the heart, then both before the belly, on words | 4 | 1.4 cm | 0 ms |
| Touching a fixed point while walking past it, a woman and a man | 5 | 0.8 cm | 0 ms |
| Seated: heart and thigh | 3 | 0.2 cm | 0 ms |
| A hand on the shoulder of the second person | 2 | 0.4 cm | 0 ms |
| Heart and chin, five people | 5 | 0.2 to 1.1 cm, two fuller ones 4.2 cm | 0 to 2 ms |

The game keeps the upper arm out of a full body by itself, which moves a hand on the own chest or face up to 4 cm outwards. So 5 cm is the limit there,
and 3 cm for a mark on anything else. The voice was between 14 ms early and 29 ms late against the clip (`voiceMs`, above 0: the voice comes later).

