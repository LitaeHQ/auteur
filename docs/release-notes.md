# Release notes

## Next release, as of December 31, 2026

Not released yet. This is what is new since the [developer preview](#developer-preview-december-2026) below, for game build
`1794606036` with ViceHook 0.35.0. "Once", "simulator", "offline" and "not shown yet" mean exactly that. The numbers
behind these lines, and what does not work, are in [Status and limits](status.md).

### New on December 31

Each part was shown as [Status and limits](status.md) says. All of it together has passed the offline tests, the checks in the simulator and 14 of the new checks in the game, not yet the full run there.

- **A game of Auteur's own.** Agents film in a game with its own settings, saves and mods, set for clean pictures. The settings and saves of your launcher
  are only read. `status` says whose game answers, and the agent asks before it closes yours or starts a second one ([how](setup.md)). No film has been made in it yet.
- **One description, one finished film.** `film.take` films several shots and cuts them. `film.cut` joins clips, crossfades, titles, subtitles, music, sounds and a
  narrator into one MP4, with crop and color grading. It names pictures that stand still, are black, flicker or repeat, and words cut short ([how](cutting.md)).
- **Go on in another editor:** `timeline: true` writes clean files and an OpenTimelineIO timeline. Editors that do not read that format are not covered.
- **Light for film:** `lamp.on(driver)` stays with a face, a car or a place, by day too, without flicker ([how](lamp.md)). `game.lightStudy` puts several hours side by side.
- **Hands on the beat:** say where a hand is and when, by second or by word, in `anim.compose`. The lips follow the words ([how](performances.md)).
- **Any clip on any seat,** at the right height (`ped.sitOn(seat, { clip })`). Women no longer sink in composed performances.
- **Turn anything any way:** pitch and roll in degrees for things, vehicles and people, read back (`entity.turn`). It replaces `Vehicle.flip`.
- **Things face the right way.** `spawn.model(name, { facing: me })` turns the real front of a prop, and `entity.front()` says when it is unsure or there is none ([how](fronts.md)).
- **The game's own sounds** in plain words: "the beep of a truck in reverse", at a place, on something that moves, and in a film ([how](sounds.md)).
- **The phone is yours:** a message with answers to choose from, a call that speaks your lines, a photo or screen of your own. Nothing of it reaches a save ([how](phone.md)).
- **Scripts and data from files:** `run` takes a script of any length, and `file.read` reads JSON, tables, text and numbers beside it.
- **Help finds every call by its name,** also those that come with an answer, and says which part of a request its script leaves out.
- **A wrong value or a misspelled option is refused** before anything happens. What a script did besides what you asked is in its answer.
- **`help` says what the game does by itself,** such as people who step aside for each other, where it recognizes that a request touches it.
- **Holds last.** Held saves stay held over new connections and a reload, for the time asked. A frozen weather that the game lets go is put back.
- **One check before every recording** says what would spoil it, and filming works with frame generation (FSR) on.
- **Repaired:** the world stayed empty after one of the game's own cutscenes; bodyguards never joined the player; the story had a way to save that no hold stopped;
  the heading of things the map places one by one was mirrored; `me.goto` "behind" a building landed too near.

**After this update, make the data for sounds and fronts once** from your own game files: `node tools/data/index-sounds.mjs`, `node tools/data/extract-assets.mjs uses`,
`node tools/data/extract-assets.mjs shapes`, then `node mcp/knowledge/build.mjs --facts`. It takes about 20 minutes. Without it, sounds are not found by words and props go by their heading.

### People and clothes

- **Find people by what they wear:** "white sneakers and a blue cap", "striped shirt, short sleeves", "a woman in a knee-length skirt". It also
  works with the game closed. When nobody wears it, you get the nearest and what they miss ([how](look-parts.md)).
- **Dress and undress by description:** `wardrobe.wear("red dress")`, `wardrobe.takeOff("hat")`.
- **Dye what one person wears** and nobody else's clothes: `person.color("blue", { part: "shirt" })`. Weave and folds stay; a print that covers the
  whole shirt goes ([color](color.md)).
- **A whole performance as one animation,** walking included: walk a curve, slow down, turn, sit on that bench, get up, wave. For one person or
  two in step, with a moving face. You know where they will be at any second before it plays (`anim.compose`, [how](performances.md)).
- **Animations of your own** load into the running game, for a body or a face, from a file or from numbers (`anim.load`, [how](own-clips.md)).
- **Poses that look whole.** Beard, hair, jacket and shadow follow when `ped.pose` turns a head or a chest.
- **Keep them doing something:** `group.act("dance")`, also sit, lie, cheer, wave and more, for one person or a whole group.
- **Two people doing one thing:** `anim.pair(a, b, "handshake")` finds the distance and measures the hands.
- **Clothes go through each other less.** `wardrobe.wear` works out from the game's files what would show through, fits the pieces to each other, and
  names what is left (`clipping`), with another way to wear the same piece, a bag strap in another size, or a piece that fits. One piece on a passer-by answers in 2 to 6 seconds. Of 39 looks 20 clipped before and 9 after ([how](clothes-fit.md)).
- **A face that stops at any moment,** eyes that stay on the camera or a person, and about 80 single parts of a face to set (`ped.holdFace`).
- **Speech.** `ped.say("...")` speaks any sentence in a computer voice from where the person stands, and the lips follow the words, in films too.
- **What people do and how they are:** hands up, cower, take cover, climb, carry somebody, follow, leave; drunk, wet, limping, cuffed; 40 ways of
  walking. Moods are taken by the game, but not all of them show.
- **A companion who is never lost:** `ped.follow(me, { keepUp: true })`.
- **Shooting** fires as many rounds as you asked for, and says what was hit. `world.sides` makes groups enemies or friends.
- **All 2,715 models of people and animals can be found,** and all but two made.

### Playing

- **Play as anybody you see,** or as a dog or an alligator, and go back to yourself (`me.become`).
- **Ammo, magazines and stamina that do not run out** (`me.endless`), body armor, night vision and heat vision, the meter of the special ability.
- **The player's own controls** by a plain word, without touching your keyboard: `me.press(["forward", "sprint"], { seconds: 2 })`.
- **Objectives, subtitles, hints and labels** in the game's own style, and questions with buttons (`hud.ask`).

### Filming

- **Describe a shot once** and use it three ways: `film.rehearse(shot)` plays it in seconds and says what would go wrong, `film.take(shot)`
  films it live with sound, and `{ final: true }` films it frame by frame with the sound of a live take under it ([how](film.md)). Auteur picks
  the way that fits and says why.
- **Change a shot and film only what changed:** `film.take(shot, { from: take })` keeps the other pictures and joins the new ones to them. Where it does not
  fit, the whole take is filmed. Someone who compares single frames can still find some joins, most of all in wind.
- **A car driving past,** or somebody who walks or runs, filmed in one call (`film.passBy`, `film.walk`).
- **The game's own signs off the screen** (`hud.visible(false)`): stars, small map, texts. Films do it by themselves.
- **Real depth of field:** one person sharp and the rest soft, or a focus that goes from one to the other (`cam.focus`).
- **Titles of your own** in any font, with a fade or letter by letter (`hud.title`).
- **Does it look right?** Say what the picture should show, and Auteur says what is right, what is wrong and which call repairs it
  (`vision.check`, or `shows` on a shot, a clip or a build). What only an eye can tell comes back as a question. On new scenes about nine in ten
  verdicts were right, and half of the repairs worked at the first try ([how](looks-right.md)).
- **Pictures wait for the light** after another hour, weather or place (`cam.steady`).
- **Results the way you like them:** pictures, video, both or none (`capture.show`).
- **The game's sound at full level** in clips, whatever its volume in Windows, also on a computer without a sound output.
- **Complete recordings behind other windows,** from the game's own frames (`capture.start({ frames: "game" })`).
- **Pictures that come back by themselves** after the graphics driver was reset, and when the window gives only black.
- **HDR stills on an ordinary screen,** in a game started for it ([how](language.md)).
- **The camera comes back** when the script that held it fails or its program is gone.

### Scenes

- **Trying again is cheap.** `scene.keep("before the crash")` remembers people, cars, things, camera, clock and weather, and
  `scene.back("before the crash")` puts back what changed, in 1 to 3 seconds for a small change. It works after a restart of the game too, in under 20
  seconds, and says what no call can put back ([how](scene-state.md)).
- **Another color, the same material:** `thing.color("dark green")`. Wood keeps its grain, brick its joints, a fence its holes; a neon sign gets the
  exact color ([color](color.md)). Prints keep their pattern, and `from: "blue"` changes one color of a print.
- **Pictures, words and shapes of your own** on a thing or in the world (`entity.setPicture`, `picture.hang`, `mesh.spawn`).
- **Props at 2, 3 or 5 times their size,** with collision that fits on their faces.
- **Cars across or along a street** for a road block or a race (`spawn.onStreet`), a wall of crates (`prefab.wall`).
- **Several things at once:** a circle, line or grid of cones or hay bales (`spawn.models`), a ramp to jump off (`prefab.ramp`), and both can be changed where they stand.
- **Weather, fire, fights, crowds and stars** by name (`cue.play("rain")`), and `cue.undo` takes them back. 2,800 particle effects.
- **Faster, slower or stopped days,** sunrise and sunset, the forecast; a stronger wind; a bolt of lightning on a spot or a person.
- **A higher or lower sea,** and waves from a mirror to a hurricane (`world.water`).
- **No gravity** for one car, person or thing.

### Places

- **Go to any point and stand well there.** `me.goto` finds the nearest good spot, on the street, a roof, under a bridge, round the back or in a room, with a way
  out on foot. It opens a locked door and switches on parts of the map that are off in free play, for the visit
  ([how](arriving.md)).
- **Bring people and your car along, and go back** where you came from: `me.goto(place, { with: "followers" })`, `me.goto("back")`.
- **Doors of buildings** open, shut and lock.
- **What goes on in a venue:** who works there, when, and what is done where, for 618 venues. You can start an activity or fill the place with people.
- **Police** come, patrol or forget you. **Empty streets** stay empty, and the answer names what still comes.

### Missions

- **Missions of your own.** Write one as data, with people, cars, stages, checkpoints, choices and a reward, and `mission.play` runs it. It is checked for
  dead ends before it starts. Whoever really looks at the player notices them ([how](missions.md)).
- **What you made goes on without the agent.** With `stay: true` a mission, a script or a rule keeps running when the chat is closed. Any later session
  sees and ends it (`routines.list()`), and you end everything by holding Backspace for three seconds ([how](resident.md)).
- **Find a mission of the game in plain words,** see what comes before it, and start it: `story.find("the acid lab")`. Not every one starts: 13 of 31 tried did.
- **Jump to a chapter** (`story.jump("chapter three")`). About one jump in seven does not arrive and needs a restart of the game.
- **Pass, fail, leave, skip or retry** a mission. Every call that changes the story asks for `{ confirm: true }`.
- **A changed story stays out of your save** until you say otherwise. A save you make yourself in the pause menu is not held.
- **Pauses and dialogs.** Work goes on after a pause. A dialog is answered only with a button that changes nothing.

### Cars, boats and planes

- **Any exact color** on up to 256 cars at the same time (`car.color("mint")`), also ones the game has no paint for.
- **The roof of a convertible, the fuel in the tank,** the song on the radio by title and artist, and its volume.
- **Doors, windows, lights, indicators, dirt, plates and handling** of one car, without changing its twin.
- **Another plate on a car that is there, flat tires, a car on its roof** (`vehicle.plate`, `popTyres`, `turn`).
- **Towing and lifting** with a trailer, a tow truck, a rope or a helicopter.
- **Pilots** fly to a place, round it, after something, or down onto a runway.
- **A car made of buildings** that you can drive (`prefab.car`).

### Help and errors

- **Ask the way you type:** "tp me 2 the beach pls", "zet mijn auto op het dak". Typing errors, Dutch, German, Spanish, French, Portuguese
  and Italian are understood.
- **One look is mostly enough.** A request of several steps gets one script for the whole of it, which checks at the end what was asked. A step it is not
  sure of is named. It never saves, deletes, kills or spends unless you asked for that.
- **What the game does not have is said at once,** with the nearest thing it does have, ready to use: a Lamborghini, a katana, snow, playing online.
- **Every error names the next step,** with a line that runs. A mistake with one clear meaning simply works, and the answer says what it was taken for.
- **A forgotten `await` no longer ends other scripts** when the call fails, and an answer of `failed` or `unsupported` that a script did not pass on is named.
- **Try a script without the game:** `node tools/sim-run.mjs my-script.js` runs it in a stand-in and names what only the game can show
  ([the simulator](simulator.md)). With your own game's data it has the real map: streets, houses, rooms and doors.

### Install and updates

- **No Visual Studio needed.** A release is one zip. You need Windows, the game with ViceHook, and Node.js 22.13 or newer.
- **What is wrong with an install is named, with the next step:** `node tools\check-install.mjs`, or `setup.check()`. `status` and the installer show it by themselves.
- **After an update of the game one call makes Auteur work again:** `await game.adapt()`, in about half a minute, without a new download. What it cannot confirm stays off and
  says why. No real second build has been there to try it on ([a new build](new-build.md)).
- **You are told once what was updated:** the game, ViceHook or the launcher.
- **You are asked once what you like** (window, sound, pictures or video) and how you start the game. Later sessions follow it, "never ask" too ([how](setup.md)).
- **Runs under Tequila's native engine,** and says when ViceHook has set Auteur aside.
- **Finding people by color, print and length needs data from your own game files.** After this update make it once
  ([how](install.md#optional-more-from-your-own-game-files)).

### Repaired

**These ended the game**
- Visiting some thirty interiors in one session, fitting the hook of a Cargobob, coloring things and then deleting them, and a plain number where a
  native writes its answer. A jump over hundreds of story nodes ended it too; it now goes by one goal, and none of the later ones did.

**These did the wrong thing**
- A held weather was let go when another one was set.
- A new helicopter could be damaged by being set down, and crashed on its first climb. Of cars set on a street one could fall through it.
- A driver told to stop rolled on. Somebody made with `hold: true` stayed frozen at the wheel.
- A mission of Lucia's never began for Jason.
- An enlarged or shrunk prop was looked for at the size of its model.
- A hat that was taken off came back by itself after `metaped.restore`. Three of five men could not be dressed again.
- A plane that had landed did not stay where it stood. One near the ground was lifted 900 m. Boats sailed past their goal.
- A game that was closed while a script ran made Auteur refuse a harmless native in every later game. Wrong refusals are taken back.
- Many cars came out mauve or silver when they were painted red.
- "Left" switched the left indicator off, and "hazard" lit one side. Pale lamp colors came out white.
- A second spawned vehicle deleted the first. Two people could be put on one seat.
- Clear, stop, strip and restore calls given an empty name acted on everything. They refuse now.
- Ending a hold on "no stars" set five stars. `law.clear()` left the police knowing everything while an incident was open.
- `hud.mark` ignored its size. `hud.ask` never drew its second prompt.
- With two games open, colors, shapes and crashes of one were taken for those of the other.
- Own shapes flickered or were missing.

**These claimed too much**
- Calls that took any word and said "verified": `ped.behavior`, `freeze("maybe")`, `Assembly.set`, `invincible()` on something deleted.
- `metaped.remove` answered before the piece was off, and said "removed" of a piece the person never wore.
- Sound checks passed on silence.
- `spawn.vehicle` answered while a coarse stand-in still hung above the ground. `me.goto` said "inside" at the door of a gun shop.
- `me.shoot` with an endless magazine said "failed" although it fired.
- `spawn` calls ignored an option they do not have. They refuse it and name the right one.

## Developer preview, December 2026

This is a developer preview. It is not a finished release. It adds the directing, evidence and planning tools
from the `auteur-next-validation` review branch to `main`. Its tip is `36a634d`, 128 commits after
`2c80c4d`. It also adds three Windows fixes made on top of that tip. Several of the new tools are
still checked only offline or in the simulator. One part of the building car's acceptance test still needs
a person to approve how it looks. The tables below give the exact status of each.

The addon (`addon/`) and capture helper (`capture/`) source are unchanged from `2c80c4d`. The live runs below
used an `Auteur.asi` that was already installed. Its source revision was not established, so a live result
here shows how this checkout's MCP code behaved with that binary. It does not certify a binary built from
this tree.

### Windows fixes in this preview

- **Python on Windows.** Tools and tests no longer call `python3` directly. On Windows that name usually
  opens the Microsoft Store stub. They now use the first working Python 3 from `python`, `py` or `python3`.
  `AUTEUR_PYTHON` overrides this ([tools/python.mjs](../tools/python.mjs)).
- **FFmpeg 9.** The fixes cover three things FFmpeg 9 changed or removed:
  - `-vsync` was removed; the tools use `-fps_mode` instead.
  - The no-op EXR `-apply_trc`/`-gamma` decoder options are gone.
  - FFmpeg 9 ignores `-color_primaries`/`-color_trc` when the frames carry no color properties. PNG-in-MOV
    encoders and the tagged H.264 test fixtures now set those properties with `setparams`. Before this, those
    files were written with unknown primaries and transfer.
- **Building-car acceptance script**
  ([tools/acceptance/car-from-buildings.mjs](../tools/acceptance/car-from-buildings.mjs)):
  - **Pieces.** It tries pieces whose glass and scale can both be confirmed on build `1794606036`, starting
    with `prop_am_shopfront_01b`.
  - **Driving.** It hands the driver the car as a typed `Vehicle`.
  - **Twin check.** The second instance is compared with the texture the fitted parts had before
    recoloring. Before this fix it was compared with the probe deleted in stage 1, whose texture
    address changes when the model reloads.

### What passed live

Each run used build `1794606036`, protocol 4, in its own disposable offline Story Mode session on Windows.
Each run first passed the read-only check
`node tools/check/verify.mjs --one game --expect <sha> --only "readiness: distinguish simulator"`.

| Check | Revision | Result | What it does not show |
|---|---|---|---|
| [Two-panel palette check](material-palette.md#checks) | `a5eff16` | Focused receipt passed. A reviewer inspected the three stills: only the target turned pink, the twin did not change, and undo restored the target. Separately, cleanup was confirmed, the camera was idle and no overrides remained. | Optical focus was not measured; `opticalFocusVerified` stays `null`. |
| [Stage motion](stage-motion.md), one `stage.motionTake` | `36a634d` | `observed`. Both holds were within tolerance, the twin was unchanged at both holds, and cleanup was ok. A separate watcher saw the spawn, slide, lift and removal. The clip decoded with no errors. | The props were a few pixels wide, so the turn was confirmed only from readback. This was a single small take. |
| [Building car](bench.md#the-building-car), all seven stages | `0d1638d`, the same code as this preview | All seven mechanical stages passed and the run ended `pending_visual_review`. The car drove 53 m and turned 30°, with all five parts attached and 0.18 m drift. The pink was per instance and the twin kept its original glass. The 250-frame clip decoded with no errors. A separate check found no spawned models left over, an idle camera and no jobs. | **No visual pass.** See below. |

### Visually pending: the building car

The mechanical stages pass, but the result does not yet look like a car made of buildings. The shell is visible
from three angles, the windows are clearly pink and the shell stays with the car through the turn. But:

- **It reads as a cage.** The five pieces look like pink shopfront frames rather than a closed body.
- **The sides are mostly open.** Uniform "fit" scaling covers only about 40% of each side.
- **The roof stands upright.** `place.fit` stands a top or bottom piece upright, the same way prefab walls are
  placed. The script does not pass a `rot` to lay the roof flat.

Until a reviewer accepts the look from the stills and the driving clip, the building car's acceptance test stays
open. The script's `pending_visual_review` exit (3) is the expected result.

### Checked offline only

- **Portable suite on Windows.** `node --test tools/tests/*.test.mjs tools/bench/review.test.mjs` with
  Node 26 and FFmpeg 9.0.1: no failures.
- **Simulator or fixtures only.** Everything in the
  [new directing tools](status.md#new-directing-tools-offline-and-simulator-evidence) table, and every
  status row marked *Simulator* or *Dry run*, has no live run in this preview.

### Skipped on Windows when optional tools are missing

These tests report themselves skipped rather than passing. Each one needs a tool this preview does not install:

| Needs | Tests |
|---|---|
| Blender | 8 independent mesh, glTF and EXR import checks |
| tesseract with a Latin font and PIL raqm | 3 [credit roll](credit-roll-bench.md) checks |
| zbar and qrencode | 2 [frame trace](frame-trace.md) checks |

Some tests that pass also skip an extra cross-check when OpenTimelineIO (Python) or Blender is absent. The test
log names each one. Their own assertions still run.
