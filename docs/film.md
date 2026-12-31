# Film a scene: one description, tried, live or frame by frame

`film.take` films a scene from one description: the camera, who does what and when, light, weather and sound. The same
object is first tried in seconds, then recorded live with the game's sound or filmed exactly, every frame confirmed.

```js
const shot = {
  seconds: 8,
  camera: [
    { at: 0, pos: [x + 6, y, z + 1], target: { entity: clerk, bone: "head" }, fov: 45 },
    { at: 7.9, pos: [x + 4, y + 2, z + 1], target: { entity: clerk, bone: "head" }, fov: 38, ease: "smooth" },
  ],
  actors: [
    { who: clerk, name: "clerk", start: { pos: from, heading: 90 }, do: [
      { at: 0.5, walk: mark, by: 5 }, { at: 5, gesture: "wave hello" }, { at: 5.2, say: "Over here! You are late." } ] },
    { who: car, name: "car", start: { pos: far, heading: 90 }, do: [
      { at: 0, drive: kerb, speedKmh: 36, rolling: true, by: 7.5 }, { at: 3, lights: "on" } ] },
  ],
  time: [{ at: 0, value: 17 }, { at: 7.9, value: 19.5 }],
};
await film.rehearse(shot);              // what would go wrong, with a contact sheet
await film.take(shot);                  // the way that fits, and why
await film.take(shot, { final: true }); // every frame confirmed, with the sound of a live take under it
```

`at` is seconds from the first frame, and means the same in all three. One plan is worked out for the whole shot and the
same code in the game plays it, on the clock or one stopped frame after another.

| Way | What it gives | When Auteur takes it by itself |
| --- | --- | --- |
| `rehearse` | A small video, a contact sheet, `problems` and `fits` (live or exact, and why) | `film.rehearse(shot)`, and in the simulator |
| `live` | A video at its own speed with the game's sound | Somebody speaks, a sound plays, or people and cars act by themselves |
| `exact` | Numbered pictures and a video, every frame read back from the game | `final: true`, posed bones, `world: "held"`, more than 40 frames a second, or a game slower than the film |

When live turns out slower than the film, Auteur films the shot exactly as well and says so. Exact has no time a sound
could be in, so a scene with sound is played live first and that sound is laid under the pictures (`sound: false` leaves
it out, `sound: "file"` takes another). `apart` says how far everybody stood from where they were in the live take.

### What an actor does

One thing for each entry of `do`: `walk` (a point or somebody, `pace`), `turn`, `gesture` (words, or `{ dict, clip }`; `part`
is `upper`, `arms` or `full`), `say`, `drive` (`speedKmh`, `style`, `rolling: true` starts at speed; `calm` does not wait at red lights, `lawful` does;
to a point ahead the car goes straight, to any other by the road, and `route: "straight"` or `"road"` decides; without `speedKmh` it goes as fast as `by` asks), `lights`, `getIn`,
`getOut` and `stop`. `by` is the second they should have arrived. Somebody who should stand in an exact place in every frame has `keys`
instead, as below. `start` is where they begin in every take. Until their first step
everybody is held there, and afterwards they are back.

The camera follows an entity or a bone as `target`, and with `from` it goes along with one. `problems` tells who
is out of the picture, behind something or late, where the camera goes through something, and which cue failed.

When the hour runs fast, live and exact differ in the light. Both get used to the dark at the speed of the film. But the game works out the light
of the sky a little at a time: in live it stays behind, and catches up in one jump (17:00 to 19:30 in 8 seconds: the sky went from 72 to 23
of 255 between two frames, at 18:14). In exact it has the time it needs, so every frame has the light of its own hour, without a jump; dusk
is darker there than in the live frames that lag behind. Take exact for a day that goes by, or let it go by slowly.

`film.plan(shot)` reads a description without playing it: the frame of every event, the way that fits, and what the distances
do not allow. `film.changed(take, shot)` says which frames of a take a changed description touches. A new camera path
touches only the frames it moves in. Where people act by themselves, a changed action touches everything after it.

### After a change, only what changes

```js
const shot = await film.shotOf(take);                 // the description, also in a later script
shot.camera[1].fov = 32;
await film.changed(take, shot);                       // again: which frames it would film, before anything is played
const second = await film.take(shot, { from: take }); // films those, keeps the others, joins them into one video
second.again;                                         // { filmed, of, stretches, joins, tookS, wholeTakeS, why? }
```

`from` is an exact take; it stays as it was, the new one gets a folder of its own. The scene is played up to the first changed frame without
pictures. While the scene is the one of the old take, everybody is kept on the way they went then, so they stand where the
old pictures have them, and a camera that follows somebody looks at the point it looked at then, not at the head that sways otherwise. The weather and the wetness of the road stand still in an exact take, and the next one begins with the same.
Twenty-three frames on each side of a change are filmed as well. Both takes show the same moment there, and over twenty of them the
film goes over from one to the other in even steps: where they agree nothing happens, and a leaf in the wind that only one of them has
fades. Nobody takes a step twice in quite the same way, so people and cars are moved from the one place to the other while they are
mixed; where that would show them twice (they set off on the other foot), they go over whole at the frame where it shows least. The
last three frames before a change and the first three behind it are of the new take alone. Where no more than twenty-three frames are
left before or behind a change, those are filmed too and there is no join.

Every join is measured in two ways, and `joins` has the numbers. `timesNatural`: how the picture moves, what is left when it has moved,
and the brightness, whole and in parts, against the steps between neighbouring frames of the old take in the same frames and around them (and against the
new take's own at that place, `newTake`: a camera that sets off at once does so in a whole take too). `smallPlace`: the largest change
the join brings into one small tile in one step, against what that tile does by itself. More than 1 is not delivered: when the new
pictures do not go on from the old ones, the whole take is filmed; when the old ones do not go on from the new ones, filming goes on
until they do, or to the end. `why` says so each time.

The new pictures are looked at too. Now and then the game gives the whole picture another colour from one frame to the next. When that happens
in the new part, and neither the light nor the camera of the shot jumps there, it is filmed again once, and `again.twice` says so. When it
happens again it stays, and `warnings` names the frame.


| What changes | What is filmed |
| --- | --- |
| The camera in a part of the shot | that part |
| What somebody does from a second on, where people act by themselves | from there to the end |
| The same with `keys` in a held world | the frames in which they stand otherwise |
| Only the sound, or only a shorter length | nothing; the video is made anew |
| Another held face, or another line said by somebody whose lips move with it | the frames with another face |
| The hour or weather of the first frame, the start marks, who is in it, clothes or paint | everything |

`film.changed` says all of this beforehand, with what the whole take took.

**When it is worth it.** The frames beside a change are filmed as well (46 for one in the middle), so a short film saves little: of a film of 4
seconds with a change of 0.8 seconds 65 of 100 frames were filmed again, in 30 to 38 seconds where the whole take took 39. As a rule, at
25 frames a second:

| The change is | Filming only that saves a quarter of the time or more from |
| --- | --- |
| half a second long | about 4 seconds of film |
| 1 second long | about 5 seconds of film |
| 2 seconds long | about 6 seconds of film |

A film of 10 seconds with a change of 1 second takes about 40 seconds instead of 93, one of 20 seconds about 51 instead of 184. This table and
these two are worked out from the times of the films of 4 seconds; nobody has measured a longer one. When less than a quarter would be saved, `film.changed`
says so before anything is filmed (`again.aboutS`, `again.note`), and so does the answer of `film.take`. It films only the change
all the same: for a new take of everything leave `from` out, that has no joins.

Cars and people the game sends through the street are others in each take. Where they pass through the picture at a join, the join shows
and the whole take is filmed: `world.population` and `world.clear` before the first take keep the street empty.
Litter and leaves in the wind lie elsewhere in each take too, and the game has no way to hold them: at a join they fade over the twenty frames of a join.

**The game's own signs are not in the pictures**: the wanted star, the money, the small map and mission texts are off the screen while a film is
made, and come back after it. `hud: true` in the shot keeps them. When they could not be hidden, `warnings` says so. A take of before this
could have them in its pictures, so it is filmed whole the first time. For anything else, `hud.visible(false)` does the same until the script ends.

## Several shots, one film

A film of several shots is one description as well. What stands beside `shots` holds for each of them, and the options of
[`film.cut`](cutting.md) (music, titles, a narrator, colours, `timeline`) stand there too.

```js
const film1 = await film.take({
  actors: [{ who: clerk, name: "clerk", start: { pos: door, heading: 90 } }, { who: car, name: "car", start: { pos: far, heading: 90 } }],
  time: 18, music: "song.mp3", timeline: true,
  shots: [
    { name: "arrival", seconds: 5, camera: wide, actors: [{ name: "car", do: [{ at: 0, drive: kerb, speedKmh: 30, rolling: true }] }] },
    { name: "greeting", seconds: 4, camera: close, actors: [{ name: "clerk", do: [{ at: 0.5, say: "You are late." }] }], join: { crossfade: 0.4 } },
    { color: "black", seconds: 2, title: "The end" },
  ],
});
const next = await film.shotOf(film1);       // the whole description, also in a later script
next.shots[1].camera.fov = 30;
await film.take(next, { from: film1 });      // films "greeting" only
await film.take(next, { from: film1, again: "arrival" });  // the same shot once more
```

On another day the people are gone: spawn them again and `film.shotOf(film1, { clerk, car })` puts them in the place of the old ones. They
are who their name says: they get the clothes of the film, and the shots you do not change are kept.

A shot names people of the film by `name`, and has what it needs of its own: `start`, an hour, a way they are filmed. A shot without
`actors` has everybody of the film who has a `start` or something to do. Each shot is filmed live or exactly, as fits it. Everything
is read before the first is filmed, so a mistake in the last shot is told at once. `film.rehearse` and `film.plan` take the same description.

The answer is that of `film.cut` with `shots: [{ name, state, way, video, dir, problems, kept }]`. The takes lie in `shots/` beside
`film.mp4`. They are 1920 wide unless `maxWidth` or `final: true` says otherwise, so live and exact
shots fit together. When a script ends before the film is done, `film.take(film, { from: folder })` goes on with the shots that are there.
A new version is `film-2.mp4` in the same folder, and the folder of the timeline stays the same: only the files of the new shot are other ones.

## Frame by frame

`film.shoot` is the exact way by itself, for a shot given as data. For every frame of the film the
game stands still, the camera, positions, rotations, bones and values of that frame are set, all of it is read back from the
game, and only then the picture is taken. No frame is dropped or shown twice, however slowly the game runs.

```js
const p = await spawn.ped("s_m_x_aa_officeworkermid_00", { hold: true }), at = await p.pos();
return await film.shoot({
  seconds: 4, fps: 30,
  camera: [
    { at: 0, pos: [at[0] + 2.5, at[1], at[2] + 0.6], target: at, fov: 40 },
    { at: 3.9, pos: [at[0], at[1] + 2.5, at[2] + 0.6], target: at, ease: "smooth" },
  ],
  actors: [{ who: p, keys: [
    { at: 0, bones: { rightUpperArm: [0, 0, 0], head: [0, 0, 0] } },
    { at: 2, bones: { rightUpperArm: [0, -80, 0], head: [0, 0, 25] }, ease: "smooth" },
  ] }],
});
```

## The shot

| Field | What it is |
| --- | --- |
| `seconds` or `frames`, `fps` | The length. 30 frames a second unless said otherwise. |
| `camera` | One state or keys: `pos`, `target` (a point, an entity or `{ entity, bone, offset }`) or `rot` (`[pitch, roll, yaw]` degrees), `fov`, `roll`. What is left out stays as the view is now. |
| `actors` | `[{ who, keys }]`: people, vehicles and props with `pos`, `rot` or `heading`, and for people `bones` as in `ped.pose`. |
| `time` | The hour of the day (18.5 is half past six), or keys `[{ at, value }]`. |
| `values` | Any native with one number: `{ name, call: ["NATIVE", "$value"], read: ["NATIVE"], restore, keys }`. Without `read` it is listed in `notReadBack`. |
| `cues` | `[{ at, call: ["NATIVE", ...] }]`: called once when that frame is set (`calls` for up to eight). |
| `each` | Instead of keys: a list with the state of every frame, or a function `({ frame, t, u }) => state`. |

A key has `at` (seconds) or `frame`, an `ease` for the way to it (`linear`, `smooth`, `in`, `out`), or `cut: true`. `spline: true`
rounds the paths of positions.

`dryRun: true` checks all of this and touches nothing. `rehearse: true` plays the shot in the game and reads it back without
taking pictures; the simulator can do that too.

## What comes back

`state` is `verified` only when every frame was read back and has its picture. `problems` names each frame that was not
confirmed, with the reason, and `report` is a file with one entry per frame. `steady` counts the frames whose picture had come
to rest. `notReadBack` lists what this build gives no way to read: it was sent, and nobody checked it.

The pictures are `00000.jpg` and on in `dir`, beside `film.mp4`. `film.video(dir, { fps })` makes the video again and
`film.compare(dirA, dirB)` says how far two takes are apart.

A take that was cut off goes on with the same shot, `out` set to its folder and `resume: true`. Frames that are there and
confirmed are not filmed again. Another shot in the same folder is refused.

## Time

With `world: "held"` time stands still for the whole take. With `world: "runs"` it goes on by one frame of the film
between two pictures, so clips that play, cloth and water move at the speed of the film. Bones of a person whose clip runs
cannot be read back, because the clip turns them too. Setting a person's position ends their clip: attach them to a prop and move that.

A face is held frame by frame like a bone, in a world that is held or runs: `actors: [{ who, face: { clip: "yawn", phase: 0.4 } }]`, single
channels (`jaw`, `eyelid`, `brows`, `smile`, `eyes`), or `lips: "line.wav"` for somebody who speaks. In keys the numbers go from key
to key. A clip without `phase` or `time`, and `lips` without `at`, run with the film from the key that names them. `look: "camera"` (or a point, or somebody) keeps the
eyes on it. `clip`, `lips`, `look`, `rest` and `strength` are one for a take. A frame is confirmed when the face was made of exactly its moment. See [a face held at any moment](face-hold.md).

## How a picture is known to show its frame

The game shows a frame some time after its scripts have set it. Before a take the camera cuts six times, and the capture
helper sees in which present each cut shows. From then on every picture is matched to the game frame it was drawn from.
Upscaling and indirect light carry earlier frames along, so the picture is left to come to rest first. `settle: "auto"`
watches the first frames until they stand still and uses the longest wait for the rest, four game frames at least; a number fixes it.
Measured against a wait of 60, a picture is as near to it after 4 game frames as after 16, and clearly further off after 2.

The game's exposure gets used to a view over time, so the camera stands at the first frame for a moment, at the first frame's
hour, before time stops. With `world: "runs"` it goes on getting used to the light by the time of the film; with `world: "held"` no time goes
by, so it keeps that exposure for the whole take, and `warnings` says so when the hour changes.

Frame generation shows pictures the game never worked out between its own. The take counts how many come to a frame, waits
until the last picture of the frame it wants and takes that game frame's own, so frame generation may stay on.

## Ready to record

Before every recording (`film.take`, `film.shoot`, `capture.clip`, `start`, `burst`, `sheet`, `sound`, `film.passBy` and `film.walk`) one check reads what could
spoil it halfway. It takes up to half a second, and changes nothing in the game. Three things can come of it:

| What it finds | What happens |
| --- | --- |
| Less than 1 GB of memory free, too little room on the disk for this recording, a folder that cannot be written to | It stops before anybody is moved, and says what to change |
| Another take that is being filmed, a camera that is held, a screen faded to black, a game that shows no new picture | The same |
| The window is covered, minimised or on another desktop | It takes the game's own frames instead of Windows' picture of the window |
| The game works out fewer frames than the film has | `film.take` films frame by frame by itself; a clip, or a take with `way: "live"`, says in `warnings` that pictures come twice |
| Frame generation | Frame by frame takes the game's own pictures; a clip or a live take says in `warnings` that some are made up |
| A picture that is not 16:9, or is smaller than 1280 across | `warnings` says so, and the film gets that shape |

HDR, ray reconstruction and motion blur need no change. HDR frames are tone-mapped. Ray reconstruction lets a colour change come
a few frames later, and a take frame by frame waits until the picture stands still. Frame by frame has no motion blur
with `world: "held"`, because nothing moves while the picture is taken; a live take has what the player set.

## What to know

- Time that stands still goes on by about a sixtieth, so a person's own pose moves slowly under the shot's turns.
  `ownPoseMovedDeg` says how far; in one take of eight people it was 23 degrees for one of them. A turn is held against
  the pose the animation gives in that very frame, so such a take is still confirmed, and a bone that stands
  otherwise is not. For the same pose in every take play a clip at rate 0 first:
  `anim.play(ped, dict, clip, { rate: 0, phase, durationMs: 600000 })`.
- What the game shows on the screen (a money display, a message) is in the pictures. No native that hides it is known.
- One camera at a time: a script camera that is held (`cam.set`, a timeline) has to be let go with `cam.release()`.
- At 2560 x 1440 a frame takes some 0.2 s with one posed person near the camera (150 frames in 31 s), in a game that
  runs at 40 frames a second. Many people, or people far off, take longer: the game works out
  their pose only every few frames. A higher frame rate limit of the game shortens it.

## Put back afterwards

Camera, speed, time of day, values, positions, rotations and the bones the shot turned. A turn that `ped.pose` had put on
one of the same bones before is gone afterwards. What cues started is not undone.
