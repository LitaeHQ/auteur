# Status and limits

What is shown to work, how it was shown, and what is not. Auteur is a developer preview.

Everything here is for one game build: GTA VI Xbox Series 1.0.2.1, build `1794606036`. [What is new](release-notes.md) is told in
the release notes. On your own machine `node tools\check\verify.mjs` and the `capabilities` tool say what holds there.

## How to read the tables

| Word | It means |
|---|---|
| **Game** | A check passed in the running game: it read the effect back, or measured it in a picture or a recording. The date is the day of the run. |
| **Once**, **twice** | How often it passed that day. A December 24 row without such a word passed three times or more. A December 23 row passed in the one full run of that day, or the row says otherwise. |
| **Earlier game runs** | It worked in the game before that record was kept, and no check repeats it. |
| **Files** | Built from the game's own files. |
| **Simulator** | Only a stand-in for the game has run it ([testing](testing.md#without-the-game)). |
| **Offline** | Only tests without any game have run it. |
| **Not shown yet** | It is written, and no check of it has passed in the game. |

The last full run of all checks in the game was on December 26 and 27, the first under Tequila's native engine, with ViceHook 0.35.0: 460
checks in two games side by side, 446 passed and 14 failed, no crash. When they were repeated:

- Ten passed with nothing changed. One more, about what the police remember, failed again and then passed three times in a row.
- Three found something, and pass since it was repaired. Setting a weather let a held one go, and an impossible `freeze` was refused only
  after the weather had changed. `spatial.inShot` and `spatial.inPicture` took an enlarged prop at the size of its model (two checks).

So every check has a pass, and there was no single run in which all of them passed. Test games run without ray reconstruction, which makes a
change of color take seconds to show in a picture.

The run before it was on December 25, with ViceHook 0.32.0 under Vodka: 460 checks, 449 passed and 11 failed, no crash. All
eleven passed when they were repeated in a game started anew, with nothing changed.

- Seven were about sound: one of the two test games had lost its sound device while it ran.
- Four passed on the second try: a picture in which something moved behind a prop, a camera that had not come to rest, an arm that had not
  come back all the way, and a table that the judge of pictures took to stand on the ground. Such checks can fail again.

The full run of the evening before, with ViceHook 0.29.2, passed 450 of 459. That one found a fault of Auteur (`world.staff` could seat two
guests on one stool) and a wrong record of an arrival point; the other seven were the measuring itself. All were repaired. Earlier runs, on
older code, passed 440 and 438 of 447 on December 24 and 293 of 298 on December 23.

## Connection and engine

| What | Shown | Measured, and what is missing |
|---|---|---|
| Pipe protocol 4, status, clock, corner messages, waits, conditions, jobs, HUD lines | Game, Dec 24, once | Several waits run side by side: a read during a wait took 26 ms. |
| Names and tags, `world.find`, `state` across scripts, `game.addressed` | Game, Dec 23 | Two agents that write `state` at the same time keep each other's values, also when one of them is killed (Dec 24, once). They have to use the same data folder. The values belong to one run of the game; that a new one starts empty, also under a process number used before, is tested offline. |
| Reload of the addon from its own pipe | Earlier game runs | Three reloads in a row in one game process. A reload started elsewhere is cleaned up in another way. |
| Natives by name, on entities and in batches; refusals before anything is sent | Game, Dec 24, once | Two hundred in one frame. A wrong one in a list stops the list before any of it runs. |
| Structs, named buffers and their readback as native arguments | Simulator | |
| `game.routes`, `scripts.search`, `source`, `callers` | Game, Dec 24, once, and offline | They read the decompiled scripts on your machine. They never run the native they name. |
| `scripts.call` on engine methods, `hooks.methods` | Game, Dec 23 | 24,941 calls of 63 methods were counted in one window and matched the scripts' source. The hook was gone afterwards. Methods of a scene did what their names say, once on December 24: paused it stood still, at a fifth of the rate it ran slower. |
| `ext.define`: calls of your own that stay | Game, Dec 23 | A call was saved after its check ran. A later script, and a second server, found and used it. |
| `game.build()`: which parts work on this build | Game, Dec 26 | All 31 parts are on, under Tequila's native engine. Of 109 routines compared with their description, 106 are the same and the other three are ones Auteur hooks itself. |
| A second game build | Offline | **None has been tried.** On this exe with its addresses withheld the tool found 153 of 153, and on 42 altered copies 96.3%, none wrong ([a new build](new-build.md)). |
| Script threads, type reflection, native hooks, reading memory | Game, Dec 24, once | A watch recorded the one native asked for and no other, and nothing more once stopped. A trace held what was done while it ran. Threads, types and a piece of the game's code were found again where they are. Writing memory (`mem.write`) is in no check. |
| Rules: when this happens, do that (`game.when`, `cond.*`) | Game, Dec 24, once | Set off by an injury, by two stars and not by one, by one button and one key and not by another, and silent once stopped. The one for stars (`cond.wanted`) never went off before that day. |

## People

| What | Shown | Measured, and what is missing |
|---|---|---|
| Spawning, seats, handing over the wheel | Game, Dec 24, once | An option a spawn call does not have is refused before anything is made. |
| Ped models | Game, Dec 24, once | 2,713 of 2,715 were made, eight of them on a second try; the game refuses the other two. Model, sex, and human or animal were read back right. 153 have no known name and are found by description. |
| Hands up, cower, crouch, cover, jump, climb, throw, carry, trunk, wander, patrol | Game, Dec 23 and 24 | Read from the game and from where hands, heads and bodies are. |
| Drunk, wet, sweat, limp, marks, knocked out, limp fall, cuffed, ways of walking (`condition`) | Game, Dec 23 and 24 | Read back by name: all 27 marks, and all 40 ways of walking (once): 35 on men side by side, "in heels" and "shocked" on a woman only, "relaxed", "drugged" and "bored" on the player only. Read is which one they have; that each looks different is not measured. How drunk someone is shows in the walk, not in the face. |
| Moods and expressions (`ped.mood`, `ped.expression`) | Game, Dec 23; Dec 24, twice | The game takes them and they are read back. On the bones of one man's face "tongue out" stood apart from the face at rest in eight runs of eight, and it went back. Moods do not show on the bones reliably: "angry" did in four of the eight, and "angry" and "sleeping" stood apart from each other in six. "Sleeping" closes the eyes, seen in pictures of two people (four of four, and once); the bones do not show it, for eyelids have none. Somebody hit by a car gets the game's own mood "injured", and a mood asked for goes over that only with `force: true`. "Happy" could not be told from chance. |
| Own sentences (`ped.say`) | Game, Dec 24 | The sentence is found in the recording at 5 and 23 m (match 0.97 or more; another sentence under 0.1), 11.5 dB weaker at 23 m, absent at 47 m. |
| The mouth while speaking | Game, Dec 24 | Measured on the bones: the gap between the lips changes by about 6 mm, against 1 at rest and on a silent person beside them. The lips do not follow the words. In roughly one sentence in ten the game leaves the face still while it says that the clip plays, for a cause not found. `ped.say` measures it while it waits, starts the clip again, and says `partial` and for how many seconds the lips moved (`mouthSeconds`). With `wait: false` it does not measure. A face out of the picture or far off refuses the clip (`mouth: false`). |
| The game's recorded lines (`ped.speak`) | Game, Dec 23 | A line the voice has is spoken, one it lacks is declined. |
| Walking a path, following, getting in and out | Game, Dec 23 and 24 | Arrival is measured. For following, only that the person comes nearer or is near already, as the call itself reads it. |
| Shooting, aiming, sides that fight | Game, Dec 23; sides again on Dec 24, once | Shots fired are counted and a hit is read. What a hit costs is in the answer and is what the game reads (150 to 48 by one pistol shot, once); three shots beside somebody cost nothing. Two sides that hate each other fight; two that `ignore` or `like` each other, armed and under the same order, did not in ten seconds. |
| `ped.hold`, `ped.stop` | Game, Dec 23 | |
| Groups of people (`spawn.peds`, `group.hold`, `layout`, `face`, `freeze`, `scenario`, `strip`) | Game, Dec 24, once | Four people did each of these together, while a man outside the group did not. |
| `ped.behavior`, `ped.calm` | Partly, Dec 24 | Combat settings are read from the game's record. The check that holds these rows passed in most of its last runs, and failed in the others because of other rows in it (crouching, walk style, a mood). Near a blast a calm man stayed where another ran (once). |
| Weapons and ammo | Game, Dec 23 | Three grants in a row, swaps with every slot full, drawing on foot. |
| Clothing by class (`wardrobe.wear`, `find`, `takeOff`) | Game, Dec 24 | Read from the person's components. All 6,151 pieces have a class; of 232 tried, 214 went on. |
| Undressing and dressing again, looks, body shape | Game, Dec 24, once | Read from the person's pieces, with a second person who keeps theirs: another look, a copied look, strip and restore, and staying undressed until told otherwise. Before a repair three of five men could not be dressed again. A few body controls are set by the game itself on somebody near the player; `setBody` says which did not hold. A saved outfit put on someone else passed on December 23. |
| Switching protagonist (`me.switchTo`) | Game, Dec 24, once | Another body, of the other sex and model, was the player, and the first one again after switching back. |

## Animation

| What | Shown | Measured, and what is missing |
|---|---|---|
| Clips by name, hash or words; playing, checking, stopping | Game, Dec 23 and 24 | A missing dictionary and a missing clip are told apart. Push-ups found by words moved the whole body while the man beside stood still, and a dance moved both hands and feet (twice). |
| `anim.pair`: two people do one thing together | Game, Dec 24 | Tried with a handshake. Two men at 1.25 to 1.30 m: palms 0.06 to 0.08 m apart, hands together for 1.3 s, seen in the picture. A palm distance over 0.1 m, or the same clips at 2.6 m, is reported as `partial`: a man and a shorter woman do not grip (0.12 m apart at best, 0.31 m in the last run). No other pair of clips has been looked at. Blind trials with a judge of their own: [bench](bench.md#results-so-far). |
| Sequences with several actors and a camera | Game, Dec 23 and 24 | Both played at 0.55 s. A deliberate interruption failed its check and cleaned up. The camera travels past them along its path in every frame. |
| The game's own anim scenes and their roles | Game, Dec 23 and 24 | One scene, with a cast bound to its roles. Loaded first (`sc.load()`), it began 0.04 s after its cue and in none of 38 readings before, with the actor cast and not his double (once; the check failed three times before it was rewritten). It played 108 m from the place it was given. Others can need props or a mission. |
| A clip on the upper body or the arms only (`anim.layer`) | Game, Dec 24 | Measured on the bones of a man, a woman and the player. |
| Rate and starting point of a clip | Game, Dec 24 | Half, double and standing still; 0, a quarter, half and three quarters. In the last ten rounds the starting point held ten times, the rate eight: twice the person took no clip for some seconds, for a cause not found. |
| Stopping such a clip (`anim.stopLayer`) | Game, Dec 24 | Two people play the same clip; it stops on one and goes on on the other. Fourteen of fifteen runs; in the other the first clip was not playing to begin with. Two different clips on one body are not shown yet. |
| Facial layers | Not covered | |

## Vehicles

| What | Shown | Measured, and what is missing |
|---|---|---|
| Parts, paint by color, window tint, presets | Game, Dec 23 | On December 24, once, paint, tint, a part and a preset each changed one car and nothing on its twin, and a snapshot brought all of it back. |
| The body takes the color asked for | Game, Dec 24 | Eight cars of one model and one each of five others, in red and in blue. Measured on the doors, each was within 0.16 of the paint (limit 0.2). Many cars come with a second paint that shows through where they are worn; painting takes it off. With it back on, a car was 0.73 off. A few cars wear a fender, hood, trunk lid or bumper from another car, which keeps its own color: the answer is then `partial` and names it (tried with a fender, once). On a buffalo it can also name a part that does not show. |
| Exact paint: any RGB on one car | Game, Dec 24 | Within 4 of 255 of the catalog paint of the same RGB, whatever paint is under it. Also mint, magenta and yellow, which no catalog paint has. A twin does not change. |
| Dirt | Game, Dec 24 | Set, read, cleaned and put back; seen in the picture. |
| Doors, locks, windows, alarm, a push | Game, Dec 23 | |
| Headlights, indicators, hazard lights, cabin light | Game, Dec 24 | Read from the vehicle's own record. Left, right and hazard were also seen in a picture. |
| Handling, plates; pedals, speed cap, tires | Game, Dec 23 and 24 | Handling and plates: one car changed and its twin did not. Beside an untouched twin a second of brake took 14 m/s off and a second of the game's handbrake, set by its native (`vehicle.pedals` has none), 7 to 8, where the twin lost 1 at most rolling (two runs). Gas and speed cap were tried on one car. A car that has been braked rolls out sooner afterwards, and once did not take the gas after both brakes; why is not known. Tires are only read. |
| Ropes; towing by trailer coupling, tow hook or rope | Game, Dec 23 | Things were pulled along by driving vehicles. Three passes in a row. |
| A helicopter lifts a car, carries it and sets it down | Game, Dec 23 | The car stood upright afterwards. |
| Flying a helicopter: to a place, round it, after something, down | Game, Dec 23 | A stricter check on December 24 passed three times: round at an even distance, drifting 0.6 m at most while it hovers (it stands still about 8 s after it says it has arrived), and down. Following, on December 24: behind a car at 45 km/h it was 22 to 37 m away on average and up to 61 m in a turn, while a second helicopter told to hover was left 136 to 141 m behind. |
| Flying a plane: take off, circle, go to a place, land | Game, Dec 23 | The check passed three times in a row. All 11 types took off and circled, one flight each. A small plane, a jet and an airliner landed undamaged. On December 24 a longer check failed once: a plane began to roll only after half a minute, got no order to circle and flew straight on. A late one is now told again and waited for, and one that never leaves the ground is stopped. The check has passed twice since. |
| Boats and helicopters to a point | Game, Dec 23; Dec 24, once | A boat came from 100 m to 9 m of its point while an empty one beside it did not move; a helicopter came from 162 m to 4.5 m. Docking is not tested. |
| `journey.drive` with stops | Game, Dec 23 and 24 | Three stops along one street, with the player as passenger. |

## Making and placing things

| What | Shown | Measured, and what is missing |
|---|---|---|
| Fitting things to each other (`place.fit`, `around`, `undo`) | Game, Dec 24 | Five panels round a car: gap 0, overlap at most 1 mm. Undo put all five back. Measured again after a drive of more than 50 m, with one knocked aside named. The fit is between boxes, so it can leave much of a face uncovered, and a roof stands upright unless `rot` is given. `align` and `snap` did what they say, once. |
| Putting a thing on "the table" (`place.on`, `place.settle`) | Game, Dec 23; Dec 24, once | A stricter check of it failed and then passed on December 24. A cone let down on the hood, the roof and the street stood where a ray met them. |
| A part and a panel at 3 times their size (`prefab.parts`, `backdrop.plan`, `prefab.build`) | Game, Dec 24, once | Drawn at that size, and hit there by all 247 rays that meet a face. |
| Props that move to marks on a beat (`stage.motionTake`) | Game, Dec 24 | Both props stood on their marks in both holds, a third did not move, and nothing was left. |
| Assemblies: change one part, clone, hide, delete the root | Game, Dec 24 | Deleting the root and everything on it: once that day. |
| Attaching: turn, offset, a parent of another size | Game, Dec 23 | On December 24 the check failed and then, corrected, passed once: `fixedRot` and the other flags change nothing. |
| Size, transparency, tint and lamp color of a prop | Game, Dec 24 | A vehicle has no tint, and the call says so. |
| Props at 2, 3 or 5 times their size | Game, Dec 24 | Twelve props, three runs each, seen from three sides. 147 rays were cast at each. All 906 that meet a face at size 1 meet it again at the grown place, within 2 cm. Along edges and steep sides nothing is promised: there about half the rays of a skull and a third of a wooden chair's go another way at 5. A cone dropped on a crate at 4 lands on top. Size 1 brings back the old box and draw distance, also after a reload of the plugins. Sizes 10 and 20 were tried once, on two props. |
| A car made of buildings (`prefab.car`) | Game, Dec 24 | Near [-2548, -3213]: hood, middle and boot of yellow shops, a tiled roof as the lids of hood and boot, a glass skylight as the cabin, lamps and louvres as the nose, red lamps on the tail, pink windows all round. Filmed drive of 31 m with a turn of 74°, the player at the wheel in 47 of 47 readings, all 18 parts within 0.05 m of their places once the lag of a reading at speed is taken off (0.57 m raw while driving, 0.002 m standing). On other base vehicles the wheels can sit partly in the body. Elsewhere on the map it is the older, simpler shape of two buildings. Three agents who were told nothing saw a car made of building pieces in every picture, with hood, cabin and rear. They missed wheel arches and panes one can see through. No person has judged it. |
| The player at the wheel of the hidden car | Game, Dec 24 | Read from the seat before, during and after the drive. |
| Any RGB on one prop, wall, pane or lamp | Game, Dec 24 | Measured in pictures against two color charts, three runs with plain, layered, glass, concrete and lit materials: off by at most 7.4 of an allowed 10. A wall with a tint of its own takes the same green as one without: 1.0 apart of an allowed 8, once in the final form. A plain wall passed three times, a person's skin at least three times. Coloring and then deleting ended the game twice that day; repaired since. After that, 128 things colored and deleted 0 to 10 frames later were all drawn with their own materials, and nothing was left behind when 38 props streamed out, three times, or when the addon was reloaded right after a delete. |
| Any RGB on prop materials: 189 of the 220 kinds seen, 26 more by the same rule, 5 not possible | Game, Dec 24 | A car, a distant stand-in, a skip and a woven shirt, each beside a twin and two color charts: off by at most 5.3 of an allowed 10, once in the final form. 189 kinds were seen to take a color and lose it again; 26 follow from the same rule; they were tried and no change was seen in the picture. Letters, one of two equal bags, and lights with a tint of their own (a yellow neon tube turns pink, not red) take it too. A liquid changes for its whole model. By the game's files, 36,348 of 36,457 props take a color on every material, 97 on some, 12 on none. |
| Which materials can take a color | Files | Of 36,457 prop models 36,348 in every material, 97 in some and 12 in none. |
| Pink windows on one building, its twin plain | Game, Dec 24, once | |
| A color stays after the agent that gave it is gone | Game, Dec 24 | What Auteur made keeps it. A thing of the game gets its own look back. |
| Pictures, words and exact colors on a thing or hung in the world | Game, Dec 23 | Words on a wall passed three times on December 24. A PNG and a JPEG of your own hung on a wall with their colors where the file has them (once). |
| Shapes of your own, computed in a script | Game, Dec 23 and 24 | A ball and a cube were found in 16 of 16 pictures, from 6 and 70 m. A tall one stays in the picture when its foot leaves it. |
| Shapes from an OBJ or GLB file | GLB: Game, Dec 24, once. OBJ: offline | A GLB of three steps was drawn as three steps, low on the left, in its own color. |

## The world

| What | Shown | Measured, and what is missing |
|---|---|---|
| Teleport and `me.goto` to a chosen floor, roof or street | Game, Dec 24, once | A fall after landing is reported. |
| Where the player arrives | Game, Dec 24, a survey of all | All 1,502 arrival points visited: 1,416 good (a floor, headroom, the right layer, a road or doorway reached on foot), 29 left only through a door that `door.open()` had to open, 4 only by boat, 45 blocked by the game with the proof for each (21 its part of the map is off in free play; 23 a closed room: nothing leads out; 1 placed nowhere in the map), 8 open. `find` and `me.goto` say `proven`, or why not. 48 good ones drawn at random were visited again that evening: `me.goto` arrived at all 48 and the player stood well; for 45 a short look found a road or doorway again, for three only open ground. One live check of samples of the new kinds passed once (a door walked through, a locked door before and after `door.open()`, a part of the map asked for); it has no sample of a boat. |
| Whether someone stands well (`world.footing`) | Game, Dec 24 | Told from hanging in the air, being in the floor and being in the sea. |
| `me.goto` and `me.teleport` turn back when the game's store for what it draws runs full | Game, Dec 24 | With a raised limit in the game, and in the simulator with a store that runs empty. A store that really ran full was not met again. |
| `world.surfaces`, `raycast`, `interior`, `pools`, `scan`, `street`, `listBlips` | Game, Dec 24, once | |
| Doors of buildings | Game, Dec 24 | Opened, held open and shut, each also seen by rays through the doorway (once): a sliding glass door, a front door, a door inside, a garden gate, and a garage door that was locked. One inside door that the game holds open did not shut, and the call said so. Half open, locked and unlocked: on one door. Locked it stopped the player and open it did not (once that day). |
| Doorway or window (`world.openings`) | Game, Dec 24, once | At an apartment building, an airport and a house by a lake. The player walked through every way in they came up to: open doorways, doors that give way to a push, and a sliding door after `door.open()`. Shut windows and locked doors stopped them, and so did three ledges at two places that it calls no way in. |
| What goes on around you (`world.activity`, `world.staff`) | Game, Dec 24 | Also at a place where the player is not. |
| Venues (`world.venue`) | Files; Game, Dec 24 | 618 venues of 44 kinds, 18,533 spots, 1,545 people. 35 venues of 25 kinds were visited at an open and a shut hour, most of them once each. The hours hold at 18: Ajax Gym, Hamlet Police Dept., Harrison Harbor, Vice City Hospital, Y Hotel, Iron & Oak, Anglin Courthouse, Vice Civic Center, Port VC Terminal, Coastal Auto Care, Fenestra Plaza, ShoreFront, Crosstown Cutz, Capri Country Club, Sahara Arena, Vinewood Beach, and with one person each St. Vitus Medical and Grassrivers Center. At the other 17 nobody stood on a spot with fixed hours. 151 activities seen are not in the map. At the first 26, 178 of 249 of the venues' own people were at their post, none in two venues. |
| Starting an activity in a venue, filling it with people | Game, Dec 24 | Tried in one diner. Each person is read back by name, and the place is emptied again. It refuses at a shut hour and for a word the venue does not have. Adult entertainment is left out. |
| Police, fights, fire, crowds, slow motion | Game, Dec 24, once | Police called to the player arrived there, and a patrol car drove up with its siren on. On their way the game gave the player stars; with them there the player had none in 40 readings over eight seconds (once). The visit ends with that: in three of four visits they were more than 60 m off again within ten seconds. `law.patrol` also drove to a place 150 m from the player, and stopped 17 m from it. A car set on fire (`world.fire`): the flames start inside it and stand in its windows after some 3 s, plain by night, a small glow by day; the call waits for that (one model). Streets held empty: ordinary cars went from 58 to 0 and back to 50 (once, on the final version; two of three runs failed before it). Buses, coaches, trains and cars of the game's scripts still come, and the answer names them. `law.clear` made the police forget the face, the outfit and the car, with no police incident open (three times) and with one open (four times on the last version), and reads back what they still know. An incident that a script of the game holds is left alone; that case was not tried. |
| Cues by name and taking them back (`cue.play`) | Game, Dec 23; Dec 24, once | Rain, night, slow motion and a dark picture came and were undone, and everything was as before. So were stars, a fight, a fire, open doors and an alarm. Nine more, `ghost town` and `rush hour` among them, came and were undone in a second check, once. `rush hour` asks for twice the walkers and three times the traffic; people at laid-out spots stay as many as the game has. |
| Particle effects | Game, Dec 23 | 2,800 names, 77 plain words. One from each of the twelve files with a plain word was looked for in pictures, glowing ones at dusk and the others at noon. All were drawn. Falling banknotes (`cash`) take 0.47% of the picture at noon and are not to be seen at dusk; `vomit` takes 0.1 to 0.5% and shows in some runs and not in others. Of eighteen others, taken evenly from the list, five were; the game takes the rest and shows nothing in the open air. |
| Time and weather, snapshot and restore | Game, Dec 24, once | |
| Objectives, subtitles, labels (`hud`) | Game, Dec 23 and 24 | `hud.ask`: each of four prompts was answered by its own button (A, X, Y, LT) through `me.press`, and by no other. Beside a car the game keeps Y for getting in, and the prompt on it could miss a press; the button itself is listened to now. After that 51 of 52 presses were answered. The other never reached the game, and `me.press` said `dispatched`. Until December 24 the second prompt was never drawn. A hint and a tip are in the picture while shown and gone afterwards (once). A toast is taken by the game, but none was ever seen, and the answer says so. |
| The player's controls (`me.press`) | Game, Dec 24 | Running (4.4 m in 1.2 s), and the phone out and away again, in two games out of two whose phone was locked. The game locks it until its loading scene ends, which never happens once the player is moved away too soon; the press ends that scene, not while the game says that the player is still in it, and says so. A press during a real load-in was not tried. |
| A mark on the map (`hud.mark`) | Game, Dec 24; size Dec 25, once | Present with the icon and the size asked for, and gone once taken off. |

## Story, saves and pauses

| What | Shown | Measured, and what is missing |
|---|---|---|
| Missions on offer, and the one that runs | Game, Dec 24 | Title, stage and objective were read from "Unwanted Attention". Every call that changes the story refuses without `confirm`, and nothing in the story changed. |
| Starting a mission | Game, Dec 24 | At its marker only, also right after giving it up. "Lab Fees", "Raceway Introduction" and "Unwanted Attention" ran, with their stage. "Just a Scratch" did not get to a stage in time. |
| Giving a mission up (`story.leave`), failing it (`story.fail`) | Game, Dec 24 | Given up, every story node was as before and the mission was on offer again. Failed, its node stayed open and free roam came back. |
| Passing the one that runs (`story.pass`) | Game, Dec 24 | "Unwanted Attention": its node closed and what follows it opened. It paid no money. |
| Passing a mission on offer without playing it | Game, Dec 24 | Its node closed. |
| `story.skip`, `story.retry`, `story.restart` | Game, Dec 24, three runs | On "Unwanted Attention" only. Each started the mission's script again: at the next stage, at the same one with the player put back, and at the first. A retry was told from a mission that just goes on. Skipping past the last stage was not tried. |
| A changed story stays out of the save | Game, Dec 24 | After a mission was passed the saves were held, also when the agent had gone, until they were let go on purpose (`story.holdSaves(0, { keepStory: true })`). After a skip they are held too. **Saves made in the pause menu are not held.** That the hold outlasts a reload of the addon, and ends when a save is loaded, is not shown in the game. |
| `story.jump` | Game, Dec 24, once | To 1 and to 40 nodes, at the game's own version of that point. 323 ended the game, so more than 40 is refused. |
| Money, and holding the saves | Game, Dec 24 | A hold lasts through a pause and belongs to the agent that asked. 25 dollars came in and went out again. |
| Work under way across the pause menu | Game, Dec 24 | 5 s and 40 s: a job, a timeline, a driving car and two waits each end once. |
| Work under way across a dialog | Game, Dec 24 | The same work, behind a page of the game's dialog style that Auteur put up. Three of four runs; the fourth failed on a count of frames the check no longer uses. |
| The game's own "Couldn't Autosave" | Game, Dec 24 | Raised by a save that really failed, and gone by itself in under a second, three times; once with other words on its buttons. A save that has to wait now gets up to 60 s: with the game's own wait cut to one frame, 8 of 12 saves failed without that and none of 12 with it. What made the page come in play is not known. |

## Camera, pictures and sound

| What | Shown | Measured, and what is missing |
|---|---|---|
| Camera moves (`timeline`, `cam.orbit`) | Game, Dec 24 | No frame off the path. An orbit went once round the player at 6 m, aimed at them in every frame, and a half turn went half round. |
| Cuts | Game, Dec 24 | The jump falls between two frames that follow each other, at its time. Two people covered in three shots keep their sides of the picture; a camera across the line swaps them. |
| Cues in time | Game, Dec 24 | In the first frame at or after their time. |
| A path moved clear of a van | Game, Dec 24, twice | |
| A dolly zoom | Game, Dec 24 | The person keeps their size in every frame that measured them; without the zoom they do not. |
| The player's camera comes back | Game, Dec 24 | After the end, a stop, an error, a time limit and a killed client, in the very next picture. In one of five runs after an end and a stop the game's own camera had moved 1 to 3 m meanwhile; not explained. |
| Loops, `controller`, rolled cameras | Simulator | |
| Where things are and what is in shot (`spatial`) | Game, Dec 24, once | The projected box agrees with the pixels from outside, close up and inside. Regions are boxes per material, not outlines. |
| Correcting a scene (`intent.correct`) | Game, Dec 23 | A round that spoils a part is rolled back. Picture checks measure color and change in a box, not whether a scene looks right. The one that repaints a car failed on December 24 and passed once after a repair of the paint. |
| "Does it look right?" (`vision.take`, `vision.judge`) | Game, Dec 24 | Three checks, each with right scenes and near misses. Of 29 scenes it had not seen, 15 of them wrong on purpose, it called 25 right, passed no wrong one (0 of 15, 95% interval 0 to 20%), refused two right ones and could not tell two. Two viewers, **agents and not people**, who knew nothing of the scenes agreed with 23 of the 26 (95% interval 71 to 96%) and 23 of the 25 (75 to 98%) calls it made; one of them did not see the fire it said yes to. Both faults behind the two refusals (raised hands, getting out of a car) are repaired since, and no new scenes have measured that. **A small sample of simple scenes: look yourself at what matters.** Moods, styles, brands and kinds of place are "cannot tell". |
| Stills, bursts, contact sheets, clips | Game, Dec 24 | A contact sheet showed its frames in order, each as the camera stood at that moment. |
| Pictures when the window gives only black | Earlier game runs | The game's own frames are taken, up to 60 a second. No check on file turns a monitor off. |
| HDR stills (`shot({ hdr: true })`) | Game, Dec 24, on an SDR screen | Needs a game started with `hdr = on` and `AUTEUR_HDR_FRAMES=on`. Headlights at night: 964 nits; the empty sky: no pixel above SDR white. Goes on after a reload of the addon (three times). In a game not started for HDR the checks say that they do not apply; in one that was, SDR frames fail them. |
| Pictures from an HDR screen | Offline | The conversion is tested on made-up frames. No picture was ever taken from an HDR screen. |
| Game sound in a clip | Game, Dec 24 | A horn at known times stands about 35 dB above the pauses. |
| Two people speaking in turn in one clip | Game, Dec 24 | Each line found, in order. |
| Sound files (`sound.play`) | Game, Dec 24 | Recorded only through `ped.say`, which uses it. |

The horn, the sentences and the two speakers passed three times on December 24 with a sound output on the computer. After the last
repairs of the recorder they passed three times more, on a computer without one: the addon then gives the game an output of its own,
which nobody hears. With that output turned off the same checks fail, as they should. That a recording goes on when
a headset is put on or taken off halfway is tested outside the game only, and after the repairs nothing was recorded with a real
output yet.

## What Auteur knows

All of it is counted from the data on a machine that has built everything ([where it comes from](knowledge.md)).

| What | Count |
|---|---|
| Placements of things on the map | 1,972,337. In the game 19 of 20 or more of the built things round two places are on file, and 19 of 20 or more of the posts, bins, boxes and hydrants on file stand there (once at each place). Litter and furniture are not counted. |
| Vehicles, and ped models | 327 and 2,715 |
| Clothing pieces | 6,151 |
| Interiors with rooms | 1,354 of 1,357. In the game the rooms of a police station and a club that a person can be put in, at least six of nine, are where the files have them. |
| Skeletons | 327 vehicles and 5,106 props. 878 of the props have every bone at the origin, so those say nothing about places. In the game the bones of three vehicles, and of the props whose skeleton was alive, are within 5 cm of the file (once). Many props never get a live skeleton: `entity.bones` then answers partial, with the place from the files. |
| Venues | 618 |
| Things made of pieces: runways, cranes, piers and more | 1,117 |
| Natives with typed parameters | 6,829 |
| Wiki pages | 25,486 |

## Tools

| What | Shown | Measured, and what is missing |
|---|---|---|
| Installing a release without Visual Studio, git or PowerShell 7 | Game, Dec 24 | `tools/check/check-release.mjs` installs the packed zip by its own guide, with none of them to be found. A game started from such an install ran a script, made a picture and a clip with sound, and took up a new addon while it ran. Taking the addon out of a running game worked in both runs, but was reported as unconfirmed; after a repair a third run said rightly that the addon had left and the game ran on. The compiler was hidden from the install on this computer; no other computer was tried. |
| Readback of settings | Game, Dec 24, once on the final version | The list of settings is long and not complete. It covers 382 calls that can change something, with 1,185 entries: 219 are settings the game says back, 18 are settings it does not, 607 are actions, 57 are one-way and 284 change nothing. For the 219, 188 rows set the value, read it later, refuse an impossible one and restore it, 29 of them read by the same call that sets; some calls share a row. One more check measures the grip of a car. What cannot be put back, such as money sent to the stash, is counted as one-way. The gaps known today are listed under [Settings not on the list](#settings-not-on-the-list). Of the actions, 265 have no check on record that passes that option. Earlier the crouch did not hold in 3 of 15 runs, cause unknown: somebody ignores three orders and goes down later; the call then says `partial` ([readback.md](readback.md)). |
| Grip of one car (`vehicle.handling({ grip })`) | Game, Dec 24, once | On a car in use it reads 1, yet the wheels keep it: at half grip a car took 27 to 28 m to stop in eight runs over half a minute, also after it was left and entered again, and 16 m before and after. The call says `partial` when the number has gone back to 1 while it looks, and `verified` when it has not. |
| A slow change of weather (`game.weather(name, { transitionS })`) | Game, Dec 24, once | The game names the new weather only when the blend is over (after 3.9 s of 4). Until then the call says `dispatched`. |
| Blind trials | Game, Dec 18 and 24 | Fresh agents given one sentence. Street, orbit and handshake: 3 of 3 each on December 18. The building car: 4 of 5 on December 24, the last one the redesigned car, with its controls on the same tree. No person has given a verdict on its picture ([bench](bench.md#results-so-far)). |
| Does `help` name the right call | Offline | 34 of 40 requests, written beforehand and measured once. The agent that works on the search wrote them. |

## Limits

**The world around the player**
- The ground is solid only within about 120 m of the player. What is let go or landed further away hangs in the air or sinks a little until
  they come near. A plane that lands out there is put on its wheels on the runway, and the answer says so.
- Rays (`world.raycast`, and what measures with them) hit vehicles only within some 15 m of the player and people within some 25 m. Props and
  the map are hit further on.
- Vehicles and people carry their names. A prop has one when it is in the public lists or the map files: 10 of 25 models on one street
  corner. The rest read `model 0x...`.
- `place.on` finds a surface by the name of its model and takes the nearest.
- A long session of visits far apart can still fill a store of the game and end it. It happened once, after 73 minutes of surveys,
  and the cause is not known. `me.goto` and `me.teleport` now read how much room is left and turn back when there is little; with a limit set
  half way they did, three times.

**People**
- `ped.say` uses a Windows voice, not the character's own. For the game's own lines, whether the voice takes a line is read back; which line
  it was is not.
- `ped.follow` asks again every two seconds. It does not open doors or take vehicles.
- The game chooses which item leaves a full slot. Swimming blocks drawing, and a seated player cannot draw a long gun.
- The game refuses beards and make-up from the catalog on ordinary people.
- A clip can keep playing on the player and end early on someone else. Use `checkAt`, and look at the picture.

**Vehicles**
- The game has no free RGB paint. A color is matched to the nearest paint of its catalog, and the answer says which and how far off. `exact`
  gives the body of one car any RGB while Auteur runs, for 32 cars at a time. A save keeps the catalog paint
  under it: only the renderer reads the exact color (from the code). After a reload of the addon the color stays until the game works the paint out
  again. Dark colors are rounded.
- Window tints go by name ("Pink", "20% Black"). They carry no color value.
- The game's pilots fly to a point and then straight on, and do not land. Circling, following and the last metres of a landing are steered by
  Auteur, on the four runways that were measured.
- Driving checks speed, with one retry for a stalled car. Speed does not prove that a route exists: check arrival.
- A helicopter has to hover over a load before it can take it.
- A player who sits in a vehicle made invisible stays visible, sitting in the air.

**Colors and shapes**
- A color made with `setMaterial` is solid: glass turns opaque, and the holes of a fence are filled. Not possible: real vehicles (use
  `vehicle.paint`), woven clothes on a person, numbers the game prints, icons of the map. Distant stand-ins, big skips and woven bags lose their
  weave and relief with it, and a liquid changes for its whole model. The answer says it for each material. A model that cannot be cloned is changed for every copy, and the answer says that too.
- Only objects can be scaled, above 0 and up to 20. `prefab.parts` looks up to 1.99 unless asked for more, and thirteen planners (`facade`,
  `festoon`, `graphic_match`, `kit`, `perspective_set`, `screen_stage`, `set_locate`, `set_portfolio`, `set_tolerance`
  and four of `scenic_*`) still stop there. A few props (a tire, a paper bin) have a collision no ray meets at any size.
- An own shape has no collision, and one run of the game has room for 22 different shapes. A copy made with `spawn.model` goes by the small
  box of the prop it replaced, so it can vanish while its foot is out of the picture.
- The effects of `fx.play` are pictures only. Nothing burns.

**Pauses, sound and pictures**
- In a pause the world stands still. Reads and pictures are answered, and the rest waits. During a loading screen nothing is served.
- A dialog is answered by itself only when it has a clearly safe button. One that would retry, quit, load, delete or buy, or that Auteur does
  not know, waits for a choice.
- The stereo mix of a recording goes by where each channel is, without the headphone effect Windows adds.
- In a game that had no sound output at its first sound file or sentence, files and sentences are not heard aloud after one is connected,
  until the game is restarted. The game's own sound should come back by itself (tested outside the game).
- Two games started from one folder share Auteur's marker file (`Auteur.now`). A game that starts while the other is inside a native can take that
  native for the one that ended a game and put it on the list of refused ones, though nothing went wrong.
- The game does not say which entity a mark on the map follows, and marks you add are not in `world.listBlips`.

**The language**
- `verified` means that the call read its effect back. For calls without a check of their own it is the call's word. Use `check` and `expect`
  to assert the outcome you asked for.
- `help` reads field names, units, catalog words and a small English grammar. It names what it could not read. Alternatives, repeated bounds
  and free descriptions can need a query written by hand.
- File figures can differ from the live game. Shop items and the engine's weapon definitions are separate records.
- Stopping a script cancels its waiting requests. It cannot undo what is done or interrupt a native call. A timeline ends with the connection
  that started it; other game jobs go on to their own end. A JavaScript loop without `await` can force a restart of the script thread, which
  ends other routines.
- Nothing in the game switches the addon off. It serves any program on the same computer while the game runs. Take `Auteur.asi` out of the
  mods folder to stop it.

## New directing tools: offline and simulator evidence

The planning tools (`aisle`, `gobo`, `dissolveDesk` and some 250 more) work on data you give them and never touch the game. Their tests
run offline. A good plan is not a good take, so look at the result in the game. These touch the game as well:

| Tool | Shown | Not shown |
|---|---|---|
| [Scene routes](scene-routes.md), [part selection](parts.md), `anim.rehearse`, [cast plans](scene-cast.md) | Search results, order of cues and roles, offline | That a named cast performs together |
| [Material palettes](material-palette.md) | One pane beside an untouched copy, in the game | How every color looks in every light |
| [Lighting studies](scene-looks.md) | The plan and the restored settings, in the simulator | How the light looks in the game |
| [A night-time lamp](practical.md) | The steps, on made-up pictures | That the lamp lit a real scene |

A [focused receipt](testing.md#one-check-at-an-exact-revision) names the exact revision, one check and what answered. Even a passing
one says nothing about how a picture looks: open the picture.

## Settings not on the list

The game says these back too, and they have no trial of the kind above of their own. Many run the same code as a tested neighbour. More may be missing.

- **Camera:** roll, look offset and position of `cam.lookAt`; the same and distance, height, angle and field of view of `cam.closeup`.
- **Groups:** condition, walk style, mood, crouch, side, cuff, knocking out and waking up of all at once; place, heading, spacing and formation of `group.layout`.
- **People:** `freeze` of a scenario, the body part of `ped.mood`, offset and turn of `ped.hand`, `ped.wearLook` and the calls of `looks`.
- **Clothes:** `looks.takeOff`, `wardrobe.undress`, `dress`, `restore` and `body` with its single controls, and the calls of `wardrobe.for`.
- **World:** place and icon of `world.blips`, `world.setStealth`, `lock` of `door.close`, `vehicle.applyPreset`.
- **Other names for a tested setting:** `hidden`, `colour` and the shortcuts of `entity.appearance`, `game.clock` with a time, `me.face` with the camera, `entity.move` with `exact`, `law.clear` with options.
