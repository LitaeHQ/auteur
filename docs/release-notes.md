# Release notes

## Next release, as of December 27, 2026

Not released yet. This is what changed since the [developer preview](#developer-preview-december-2026) below, for game build
`1794606036` with ViceHook 0.35.0. "Shown" means that a check read the effect back from the running game or measured it in a
picture or a recording. Many calls can do more than their check tries: then the line says what was tried. "Once", "simulator",
"offline" and "not shown yet" mean exactly that. [Status and limits](status.md) has the measurements.

The last full run of all checks in the game passed 446 of 460. Three of the others found faults, repaired since; the rest passed when repeated.
[Status](status.md#how-to-read-the-tables) says what they were.

### Install

- **No Visual Studio needed.** A release is one zip with both programs ready made. You need Windows, the game with ViceHook, and
  Node.js 22.13 or newer. Git and PowerShell 7 are not needed either. Tried from the packed zip, also with a game
  started from that install: a script, a picture, a clip with sound, and a reload of the addon while the game runs.
- **Clear messages** when a download is damaged, the game has a file open, or Node.js is missing or too old (tested without the game).
- **Auteur says which game build runs** and, part by part, what works on it (`game.build()`). On a build it does not know, plain
  natives go on and the rest says why it is off. A tool looks for the addresses in a new build ([a new build](new-build.md)).
  No second build has been tried.

### Ask in your own words

- **Your agent finds the call.** `help("lift that car with a helicopter")` names the calls that fit, with units and an example. On 40 requests in
  ordinary words, written before they were measured and measured once, the right call was named for 34.
- **One figure of one vehicle.** `help("what is the top speed of the Emerus")` answers from the data.
- **Everyday names.** `spawn.vehicle("police car")`, `spawn.ped("a man")`, `spawn.ped("cop")`. A call that does not exist is
  answered with names that come near it.
- **All 2,715 ped models can be found, and all but two made.** 2,562 have a name; the other 153 are found by a description. 2,713 were made in the
  game one by one; the game refuses the other two.

### People

- **What they do:** hands up, cower, crouch, cuffs, cover, jump, climb, throw, carry somebody and lay them in a trunk, wander,
  patrol, follow, get in and out. How well a follower keeps up is not measured.
- **What state they are in:** knocked out, limp, drunk, wet, bloody, muddy. `ped.walkStyle` knows 40 ways of walking. All
  were taken and read back (once): 35 on men, two only on some women, three only on the player. That each looks different is not measured.
- **Moods.** `ped.mood` and `ped.expression` are taken by the game and read back. Measured on the bones of the face, "tongue out"
  changed it in eight runs of eight and "angry" in four of them (on one kind of man). "Sleeping" closes the eyes, seen in pictures of two people. "Happy" did not show.
- **Speech.** `ped.say("...")` speaks any sentence from where the person stands, weaker with distance. It is a computer voice. The
  lips move with the game's own talking animation, not matched to the words. In some sentences, roughly one in ten, they stop early or stay
  still; the answer then says `partial` and for how many seconds they moved.
- **Clothes by description.** `wardrobe.wear("red dress")`, `wardrobe.takeOff("hat")`. All 6,151 pieces have a class.
- **Two people doing one thing together.** `anim.pair(a, b, "handshake")` finds the clips and the distance and measures the palms. Two men
  gripped with 0.06 m between the palms. Over 0.1 m the answer is `partial`, with the gap: a man and a shorter woman do not grip. No other pair
  was looked at.
- **The game's own scenes start on their cue.** With `sc.load()` before it, one of the game's anim scenes began at its moment with the actor who
  was cast (once). It can play far from the place you give it: 108 m in the scene tried.
- **Part of the body.** A clip can play on the upper body or the arms alone, at another speed and from another moment.
- **Who shoots whom.** `ped.shoot` says how many shots were fired, whether they hit and what health it cost. `world.sides` makes two groups
  hate, ignore or like each other: those that hate fought, the others did not in ten seconds (once).

### Tequila and ViceHook 0.35

- **Runs under Tequila's native engine,** which adds to the game's program in memory. Auteur checks that the game's own part is unchanged.
  Textures and shapes are swapped there as well.
- **Built and tested against ViceHook 0.35.0.**
- **Auteur says when ViceHook has set it aside.** From 0.32 on ViceHook starts the game without a plugin that ended it before. Every call then
  says so, and how to turn Auteur on again (tested without the game).
- **`vehicle.handling({ brakeBias })`:** how much of the braking the front wheels do.

### Repaired

- **A held weather stays held** when `game.weather` sets another one without `freeze`. It was let go.
- **An enlarged or shrunk prop is looked for at the size it is drawn** by `spatial.inShot` and `spatial.inPicture`.

### Vehicles

- **A car takes the color you ask for,** also one that came worn: `vehicle.paint("red")`. If it wears a part from another car, which
  keeps its own color, the answer names the part.
- **Any exact color** on one car: `vehicle.paint("#FF00FF", { exact: true })`, also colors the game has no paint for.
- **Dirt** can be read and set (`vehicle.dirt()`).
- **Lights, indicators and hazard lights** are read back from the game.
- **Towing and lifting.** A trailer on its coupling, a car on the hook of a tow truck, a car or a bike on a rope (`car.tow`,
  `world.rope`). A helicopter lifts a vehicle, carries it and sets it down.
- **Pilots.** `ped.fly` has someone fly a helicopter or a plane to a place, round it, or down onto a runway. All 11 plane types took off
  and circled, one flight each. A helicopter followed a car at 45 km/h: 22 to 37 m behind on average, up to 61 m in a turn.
- **Handling and plates** of one vehicle, without changing its twin. **The pedals** drive and stop a car: a second
  of brake took 14 m/s off, while a twin nobody touched lost 1 at most. Its tires can be read.

### Things of your own

- **A car made of buildings.** `prefab.car({ windows: "pink", inside: true })` makes one you can drive.
- **Any color on one prop, wall, pane or lamp:** `entity.setMaterial({ color: "#3FA7D6" })`. Other copies keep their look, and each
  material that cannot take a color says why. By the game's files, 36,348 of the 36,457 prop models can take it on every material, 97 on some and 12 on none.
- **Words and colors of your own** on a thing or hung in the world (`entity.setPicture`, `picture.hang`). A PNG
  or JPEG file of your own hung on a wall with its colors in place (once).
- **Shapes of your own,** computed in a script (`mesh.spawn`). A tall one stays in the picture when its foot leaves it. OBJ and GLB files
  are taken too: a GLB was shown once, OBJ is tested offline only.
- **Props at 2, 3 or 5 times their size**, with collision that matches on their faces (`entity.appearance({ scale: 3 })`). Along edges and
  steep sides it can differ. `prefab.parts`, `backdrop.plan` and `prefab.build` go past 2 as well: a part and a panel were built at 3 (once).
- **What an agent made keeps its colors** after the agent has gone.

### The world

- **Where you arrive.** `me.goto` and `find` say whether arriving at a place is `proven` on this build, and why not where it is not. All 1,502
  arrival points were visited: 1,416 are good, 33 are left only through a door that has to be opened or by boat, 45 are blocked by the game, 8 are open.
- **What goes on in a venue.** `world.venue("Frank's Waffles")` tells who works there, when, and what is done where, for 618 venues
  from the game's files. You can start an activity or fill the place with people (tried in one diner).
- **Doors of buildings** open and shut (`world.doors`): a sliding glass door, a front door, one inside, a garden gate and a locked garage door
  were tried (once). Locking and unlocking was tried on one door.
- **Weather, fire, fights, crowds, stars** by name (`cue.play("rain")`), and `cue.undo` takes it back. `world.fire(car)` waits until
  flames stand in the windows (one model).
- **Police.** `law.patrol` sends a police car with its siren on, to you or to a place 150 m away. `law.dispatch(me)` has officers come and arrest
  nobody; most drive off again within ten seconds. `law.clear()` makes the police forget face, outfit and car, and says what they still know.
- **Empty streets.** `world.population({ traffic: 0 })` keeps ordinary cars away and names what still comes: buses, trains and cars of the story.
- **Particle effects** by name or by a plain word (`fx.play("black smoke")`). The game has 2,800. All twelve tried by a plain word
  were drawn, `vomit` so small that some pictures miss it, and `cash` only visible by day; of 18 others only five were.
- **Things made one after the other get room of their own,** and people and animals stand on the floor.
- **The street you are on.** `world.vehicles(100, { street: true })` keeps the cars on this street and leaves out those in the lots beside it.

### Messages and buttons

- **In the game's own style:** objectives, subtitles and labels (`hud.objective`, `hud.subtitle`, `hud.label`), hints and tips.
  The game takes a toast, but none was ever seen. `hud.ask(["Yes", "No"])` asks a question with buttons; each of four is answered by its
  own. After the last repair 51 of 52 presses were answered; the other never reached the game.
- **Text in pictures.** What `game.hud` writes also shows in pictures of a game that lies behind other windows.
- **The player's own controls** by a plain word, without touching your keyboard: `me.press(["forward", "sprint"], { seconds: 2 })`. Running
  works, and so does taking out the phone, also after an early teleport that used to lock it.

### Story and saves

- **What the story offers and what runs.** `story.missions()` lists the missions on offer. `story.start` puts the player at the marker of
  one. Three were started this way: "Lab Fees", "Raceway Introduction" and "Unwanted Attention". "Just a Scratch" did not get going.
- **Ending a mission.** Pass it, fail it or give it up (`story.pass`, `story.fail`, `story.leave`), or pass one on offer without playing it.
  Every call that changes the story asks for `{ confirm: true }`.
- **Playing a part again.** `story.skip` goes to the next stage, `story.retry` begins the same stage again with the player put back, and
  `story.restart` begins the mission again. Tried on "Unwanted Attention".
- **A changed story stays out of your save** until you say otherwise. After a pass or a skip the game makes no autosave any more, also when the agent
  has gone. Starting the game again brings the old story back; `story.holdSaves(0, { keepStory: true })` keeps the change.
  **A save you make yourself in the pause menu is not held.**
- **Hold the saves.** `story.holdSaves` keeps the game from saving while an agent stages something. A hold belongs to the agent that
  asked for it and lasts through a pause.

### Camera, pictures and sound

- **Clips and recordings carry the game's sound at full level,** whatever its volume in Windows. It also works on a
  computer without a sound output. Silence is reported as silence. That a recording goes on when a headset is put on or taken off is
  tested outside the game only.
- **Measure a recording.** `capture.hear` gives the level over time, the tones, and whether a known sound is in it.
- **A camera move you can check frame by frame** (`cam.trace`): when a cut came, whether a person kept their size, whether the
  player's own camera came back. A path that led through a van was moved clear of it.
- **The camera comes back** when the script that held it fails or its client is gone.
- **HDR stills on an ordinary screen.** `shot({ hdr: true })` keeps the light of the game's own frame, and `capture.light` reads it in nits. The
  game has to be started for it ([how](language.md)).
- **Pictures when the window gives only black,** as with a monitor that is off: stills, sheets and clips then take the game's own frames.
  No check on file turns a monitor off.
- **Does it look right?** `vision.judge` splits a sentence about a scene into claims and answers yes, no or cannot tell for each.
  A yes needs every word understood and measured. On 29 scenes it had not seen it decided 27 and had 25 right. None of the 15 wrong scenes got a
  yes (95% interval 0 to 20%); two right ones got a no. Two viewers agreed with 23 of 26 answers (71 to 96%) and 23 of 25 (75 to 98%).
  **The viewers were agents, not people, and the scenes small and simple:** look yourself at what matters. Moods, brands and kinds of place
  are "cannot tell".

### Pauses and dialogs

- **Work goes on after a pause.** Jobs, timelines, waits and drives stand still while the game is paused and go on from the same
  place. Reads and pictures are answered meanwhile.
- **Dialogs are answered with the button that changes nothing,** such as Got It, No or Cancel. A button that would retry, quit, load, delete
  or buy is never pressed for you (tried with Retry and Quit). `game.dialogs({ auto: "off" })` leaves all of them to you.
- **"Couldn't Autosave" goes away by itself.** A save that has to wait also gets up to a minute now, instead of 100 frames.

### Limits

- One game build. No second one has been tried.
- Of the 1,502 arrival points 45 are blocked by the game: their part of the map is off in free play, or it is a closed room. 29 are left only
  through a door that `door.open()` has to open, 4 only by boat, and for 8 no way out was found. The records say which.
- The list of settings that are tested one by one is long and not complete. [What is known to be missing](status.md#settings-not-on-the-list).
- **A person told to crouch does not always go down.** It failed in 3 of 15 runs of its check, for a cause not known. The call then says `partial`.
- **Two games started from one folder share Auteur's marker file** (`Auteur.now`). One of them may then wrongly put a native on the list of
  refused ones, though nothing went wrong.
- An own shape has no collision, and one run of the game has room for 22 different shapes.
- Exact paint is for the body color, for 32 cars at a time, while Auteur runs. After a reload of the
  addon the car goes back to its catalog paint in time.
- A color is not possible on clothes a person wears, on the printed ink of 98 signs and on map icons. A liquid changes for its whole model. For vehicles use `vehicle.paint`.
  A person loses the color when the camera comes much nearer or goes away.
- People and vehicles cannot be scaled. Thirteen planners, such as `facade` and `kit`, still stop at 1.99 for props.
- A new car took one new number plate and refused the next ones, the old one included.
- A venue's hours were seen to hold at 18 of the 35 venues visited. Two venues stayed empty, for a reason not known.
- Doorways are told from windows by measurement. The player walked through every way in they came up to, at three places
  (once). Other places were not walked.
- A mission starts only at its marker. `story.jump` takes at most 40 story nodes at once. A jump to 323 ended the game.
- The game's autopilot does not land planes, so the last metres are Auteur's own, on four measured runways.
- Nothing is served during a loading screen.
- A long session of visits far apart can still end the game. It happened once, after 73 minutes; the cause is not known. `me.goto` and
  `me.teleport` now turn back when the game has little room left for what it draws.
- No picture was ever taken from an HDR screen; the HDR stills were made on an ordinary one.
- The building car reads as a car: three agents who were told nothing saw a car made of building pieces, with hood, cabin and rear. It has no wheel arches, its panes cannot be seen through, and this shape can be built only around [-2548, -3213], where its shops are loaded; elsewhere it is two buildings on wheels. No person has judged it.

### Repaired

**These ended the game**
- Visiting some thirty interiors in one session. After the repair 240 places in two sessions went well.
- Fitting the hook of a Cargobob.
- Coloring things and then deleting them.
- A plain number where a native writes its answer. It is refused now.

**These did the wrong thing**
- `hud.mark(place, { scale })` changed nothing on the map. It does now, up to ten times the size of the icon, and reads the size back.
- Clear, stop, strip and restore calls given an empty name acted on everything, or on the player. They refuse now.
- A second spawned vehicle deleted the first.
- "Left" switched the left indicator off, and "hazard" lit one side.
- Pale lamp colors came out white.
- Boats sailed away from where they were sent, and helicopters circled above it.
- A plane near the ground was lifted 900 m and flew straight past its goal.
- Own shapes flickered or were missing.
- 76 interiors that stand in several places were filed at the wrong one; now 5 are.
- `cue.play("sunny")` and `cue.play("fog")` failed.
- Ending a hold on "no stars" set the highest wanted level to five.
- `stage.motionTake` refused to run once any job had run before it, and did not hold the last pose for its full time.
- Two agents that stored values with `state` at the same time could lose each other's, and a new game could find the values of an old one
  (that second repair is tested without the game).
- Many cars came out mauve or silver when they were painted red: a second paint showed through.
- With two games run from one folder, each counted the other as crashed.
- With two games open, a color or shape loaded in one was taken for loaded in the other.
- `law.clear()` left the police knowing everything while an incident was open.
- `hud.ask` never drew its second prompt, and beside a car it could miss a press of Y.
- `ped.magazine` sometimes did not find the gun in somebody's hand.
- Three of five men could not be dressed again, `anim.usePoint` moved nobody, a rule on wanted stars never fired, and turning something frozen
  thawed it.
- `world.staff` and a venue's `start` could put two people on one seat.

**These claimed too much**
- `ped.behavior` took any word and said "verified". It takes the game's own words and numbers now and refuses the rest.
- `anim.sequence` said "partial" when all had gone well, without a reason.
- `freeze("maybe")` froze: any word counted as "on". Sixteen options refuse it now.
- `invincible()` on something deleted said "verified".
- Sound checks passed on silence.
- `spawn` calls ignored an option they do not have. They refuse it and name the right one.
- `Assembly.set` said "verified" to a side called "nowhere" and a gap called "wide". `resetAlpha` and `stayUndressed` took "maybe" for an answer.
- `metaped.remove` said "removed" of a piece the person never wore.

## Developer preview, December 2026

This is a developer preview. It is not a finished release. It adds the directing, evidence and planning tools
from the `auteur-next-validation` review branch to `main`. Its tip is `36a634d`, 128 commits after
`2c80c4d`. It also adds three Windows fixes made on top of that tip. Several of the new tools are
still checked only offline or in the simulator. One part of the roadmap's acceptance test still needs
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
| [Building car](roadmap.md#a-test-that-ties-it-together), all seven stages | `0d1638d`, the same code as this preview | All seven mechanical stages passed and the run ended `pending_visual_review`. The car drove 53 m and turned 30°, with all five parts attached and 0.18 m drift. The pink was per instance and the twin kept its original glass. The 250-frame clip decoded with no errors. A separate check found no spawned models left over, an idle camera and no jobs. | **No visual pass.** See below. |

### Visually pending: the building car

The mechanical stages pass, but the result does not yet look like a car made of buildings. The shell is visible
from three angles, the windows are clearly pink and the shell stays with the car through the turn. But:

- **It reads as a cage.** The five pieces look like pink shopfront frames rather than a closed body.
- **The sides are mostly open.** Uniform "fit" scaling covers only about 40% of each side.
- **The roof stands upright.** `place.fit` stands a top or bottom piece upright, the same way prefab walls are
  placed. The script does not pass a `rot` to lay the roof flat.

Until a reviewer accepts the look from the stills and the driving clip, the roadmap's acceptance test stays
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
