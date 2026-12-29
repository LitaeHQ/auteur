# An animation of your own in a running game

`anim.load` puts a clip of your own into the game while it runs, for a body or a face. It plays with the same calls as the
game's clips, and a new version takes its place without a restart.

```js
const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true });
const a = await anim.load({ seconds: 3, bones: {
  rightUpperArm: { 0: [0, 0, 0], 0.5: [0, -80, 0], 3: [0, -80, 0] },
} }, { as: "arm_up" });
await anim.play(p, a.dict, a.clip);
return await anim.loaded();     // inUse: more than 0 while exactly this version plays
```

```js
const a = await anim.load({ seconds: 2, face: {
  jaw: { 0: 0, 0.3: 0.7, 0.6: 0.1, 1: 0.6, 2: 0 },
  lipcorner_puller: 0.5,
} }, { as: "say_ah" });
return await me.expression(a, { over: true });
```

A file made elsewhere: `await anim.load("C:/clips/take4.zcd", { as: "take4" })`. The file is checked before anything reaches the game,
and what is wrong is said: the kind of resource and its version, pointers and sizes, each clip's names, length, frames
and tracks.

## Values

- `seconds` and `fps` (30). Per bone or channel: `{ time: value }` with a smooth way between, a list spread evenly over the
  time (a capture), or one value for all of it.
- `bones`: names as `ped.pose` takes them, or the game's (`SKEL_R_UPPERARM`). `[x, y, z]` are degrees about the bone's own axes on
  top of a standing pose; `[x, y, z, w]` is the bone's whole rotation in its parent.
- `move: { pelvis: [x, y, z] }` in metres.
- `path: { 0: [0, 0, 0, 0], 3: [0, 4, 0, 90] }`: the whole person goes over the ground, `[right, ahead, up, degrees]` from where they stand. The legs
  do what `bones` say; for a walk with steps use [anim.compose](performances.md).
- `face`: a channel's value from -1 to 1, with 0 at rest. `jaw` 1 is open, `eyelid` -1 closed, `lipcorner_puller` 1 a smile.
  A name without `l_` or `r_` is both sides. `help("anim.load")` lists the channels.
- `base: { dict, clip }` starts from another clip of the game than the standing one.
- `save: "file.zcd"` also writes it as a file, which `anim.load` takes back.

Making a clip from data begins with one of the game's, read from its files by
[vicerpf](https://github.com/0x000NULL/vicerpf); this is done once and kept. A `.zcd` file needs no vicerpf.

## Take it back

`anim.unload(a)` takes a clip out, `anim.unload({ all: true })` takes out all of them. The same happens when the client that loaded them
disconnects and when the addon unloads. Whoever still plays a clip finishes with it. With `instead: { dict, clip }` yours is
found where a clip of the game was, and the game's is back as soon as yours is out. No file of the game is written.

## How it works

The game finds a clip by two names: that of its dictionary and its own. A loaded dictionary has a table in memory with a list
of clips per slot, and the first with the right key counts. The addon makes a clip in memory of its own, with the class pointers
and the skeleton of a clip that is there, and puts it at the front of one list. That is one pointer to write and one to put back,
so no file is read differently, a name of your own is as good as one of the game's, and nothing waits for the
streaming. The dictionary is held as the game's own scripts hold one, so it stays while your clip is in it.

A new version goes in front and the old one out. A player that began on the old one keeps it: play again to see the new
one. The old memory is freed once nobody holds it.

Seen in the game on build 1794606036: a clip from data is in after 0.06 to 0.4 seconds (the first one of a session is the slow one, and the
very first on a PC also reads the base clip), and a new version of it after 0.06. An arm turned 80 degrees by a clip puts
the hand at the same height as `ped.pose` with the same numbers. The lips stood 16 mm apart at rest, 53 mm with a jaw at 1, 27 mm with a
second version loaded over it, and 18 mm after both were gone. The addon can be reloaded while such a clip plays.

### The other way: the bytes of a file

The texture swap (`texture.swap`) also works on `anim.rpf`. A dictionary that is not in memory gets the swapped bytes the next time the game
streams it in, and its own again after the swap ends and it is loaded once more. It was tried with a clip whose length was changed from
10.567 to 5 seconds. `anim.load` does not use it: the bytes have to be as many as the game's own, the dictionary has to leave memory first,
and everybody who plays from it gets the change.

## A face clip that stops early

Short face clips have a rank. The game refuses a clip of a lower rank than the one that plays, and any other takes
its place. The script call gives rank 1, the lowest, so the next clip of anything ended it. The game's own small looks were seen with 9, and
speech in conversations gets 10. `ped.expression` gives 10: the small looks leave it alone, and speech still takes the mouth. With
`over: true` it gives 20, which nothing seen here ends. An expression repeated with `seconds` keeps rank 1, because the repeats come from the script call.

## Limits

- The clips of a client go when it disconnects. A script run on its own loads them again each time.
- A few kinds of channel are not read from a file by Auteur itself. They play, as the game reads them, but they cannot be the base of a
  clip from data without vicerpf.
- Tags of a file's clip (a footstep at a moment) go with it, but for values of the longer kinds; those are left out.
- `ped.say` over a face clip that holds the mouth open takes the mouth, and the lips move, but `mouthSeconds` can come out too low, even 0:
  it chooses which bones are the lips while the mouth is open. With `over: true` the clip keeps the mouth and speech is only heard.
- It needs a body or face of a person. Animals have other skeletons, and nothing was tried with them.
