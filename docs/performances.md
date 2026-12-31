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
