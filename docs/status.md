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

The last full run of all checks in the game was on December 29, under Tequila 0.8.1 with ViceHook 0.35.0: 581 checks in two games side by
side, 554 passed at once, 17 failed, 7 passed and left something behind, and 3 more do not apply on this computer. It took 50 minutes. One
game ended: the graphics driver reset, the free memory went down in the same moment, and the watch over the test games stopped it. The run
went on in a new one. Every one of the 24 was then played by itself, three times:

- Ten passed with nothing changed. One of them failed once more, in the second in which the graphics driver reset.
- Eleven pass three times of three since something was repaired: the check in some, a call in others (`law.clear` answered before the police
  had forgotten the player, `me.shoot` called shots with an endless magazine failed, a new helicopter could be damaged by being set down).
  Why the car of one of them stood 40 m off its mark is not known.
- Three still vary: a film shot live and exactly (one of three: the film is right every time, but the hold on the weather is gone after it),
  a helicopter that follows somebody (two of three: it followed in all, and once the player was dead at the end), and carrying people (two
  of three: once somebody unconscious lost health).

In a last round of the 165 checks near those repairs, 159 passed. Of the other six, three passed three times when repeated, one failed once
more when a motorcycle rode through the view, one is the film above, and one found that `spawn.onStreet` could let a car fall through the
street, which is repaired. So there was still no single run in which all checks passed.
On the final code only a small part was played again: 17 checks around the last changes, among them the clothes, gun shops, carrying
people and five calls that had no check before. All passed. What is known to be wrong:

- The game often ends a frozen weather by itself, 30.0 to 30.2 seconds after it was frozen: 11 of 18 bare freezes on December 31. No script did it;
  what starts those 30 seconds is not known. `game.weather(name, { freeze: true })` now puts back what was taken off, in the next frame. In the
  game that was seen on a weather the engine had just let go and on one a script's native let go. In 8 held rounds of 33 to 37 seconds the weather stayed, but
  the engine did not try in them, so a hold that meets it half way is shown in the simulator only. An exact film freezes the sky without this, so one longer than 30 seconds can still change its sky.
- `metaped.restore` sometimes leaves one piece off after `Group.strip`.
- The player was dead once at the end of the check of a helicopter that follows somebody.
- Somebody who is carried can lose health; seen once in three rounds.
- A car stood 40 m off its mark before it was braked, in the check of half grip. It passes now, without a known cause.
- The graphics driver reset three times in these runs. Every game then stands still for 7 to 12 seconds. The cause is not known.

The full run before it was on December 28, with ViceHook 0.35.0: 492 checks, 485 passed and 7 failed, no crash. Six passed when repeated with
nothing changed; the seventh, the count of a script's threads, measured at an unlucky moment and passed once the check was corrected.

The one before that was on December 26 and 27, the first under Tequila's native engine, with ViceHook 0.35.0: 460
checks in two games side by side, 446 passed and 14 failed, no crash. When they were repeated:

- Ten passed with nothing changed. One more, about what the police remember, failed again and then passed three times in a row.
- Three found something, and pass since it was repaired. Setting a weather let a held one go, and an impossible `freeze` was refused only
  after the weather had changed. `spatial.inShot` and `spatial.inPicture` took an enlarged prop at the size of its model (two checks).

Test games run without ray reconstruction, which makes a change of color take seconds to show in a picture.

And before that on December 25, with ViceHook 0.32.0 under Vodka: 460 checks, 449 passed and 11 failed, no crash. All
eleven passed when they were repeated in a game started anew, with nothing changed.

- Seven were about sound: one of the two test games had lost its sound device while it ran.
- Four passed on the second try: a picture in which something moved behind a prop, a camera that had not come to rest, an arm that had not
  come back all the way, and a table that the judge of pictures took to stand on the ground. Such checks can fail again.

The full run of the evening before, with ViceHook 0.29.2, passed 450 of 459. That one found a fault of Auteur (`world.staff` could seat two
guests on one stool) and a wrong record of an arrival point; the other seven were the measuring itself. All were repaired. Earlier runs, on
older code, passed 440 and 438 of 447 on December 24 and 293 of 298 on December 23.

## In short

- **Works, read back or measured in the game:** people, their clothes and poses, vehicles, doors, weather, police, filming, scenes that are put
  back, missions of the game and of your own, and arriving nearly anywhere.
- **Works in part:** moods (few show on the face), clothes that go through each other (9 of 39 looks still did), a story jump (about one in seven does not arrive), starting the story's missions (13 of 31 tried), the verdict on whether a
  picture looks right (about nine in ten), any color on any surface (88 of 98 come within the limit).
- **Does not work:** [what is known not to work](#known-not-to-work).
- **Never tried:** another build of the game, a PC other than the one it was made on, an HDR screen.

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
| What goes on without the agent (`stay: true`, `routines`) | Game, Dec 29 | The MCP server that made a mission, a script and a rule was killed; all three went on, and a second agent played the mission to its end. A reload of the plugins ended neither the script nor the rule, and Backspace held for three seconds (through the addon, not a real key press) ended everything and took the car away. What happens when the keeping program is killed, the game crashes, or a script hangs, fails or uses too much is shown in the simulator only. A mission does not survive a reload. |
| `ext.define`: calls of your own that stay | Game, Dec 23 | A call was saved after its check ran. A later script, and a second server, found and used it. |
| `game.build()`: which parts work on this build | Game, Dec 29 | All parts are on (35 that day), under Tequila's native engine. Of 121 routines compared with their description, 118 are the same and the other three are ones Auteur hooks itself. |
| After an update of the game: `game.adapt()` | Game, Dec 29, and offline | **No second build has been tried.** In the game the built-in description was withheld, and the addon worked from the one this call made. On 42 altered copies 99.4% of the addresses were found, none wrong ([a new build](new-build.md)). |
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
| A face held at a moment (`ped.holdFace`) | Game, Dec 29 | Five people, each at another phase of a yawn, for 10 s while a mood, a line, a face clip and an expression came along: in 19 readings of each, 9 of 10 bones of the face stayed within 0.002 mm. Going round all phases gave the first face again within 0.13 mm. Five bones of throat and neck swing by themselves, on a blank face too. Set channels read back, and in pictures taken in time that stands only what was set changes. Eyes, on the eyeballs themselves: held at an angle they did not move in 40 readings over 8 s with a mood, a line and an expression (free, they wander 3 to 15 degrees). Four people, men and women, had the angle asked for, two of them 1.4 degrees to one side. On a standing person they were within 1 degree, on one who walks past within 2.2 in 14 readings, on the camera within 1.4 in 8; more than 40 degrees to the side they stop. In two films of 13 frames, eyes on a camera that moves and eyes given by keys, every frame was confirmed and the pictures show it. |
| The mouth while speaking (`ped.say`, `ped.lips`) | Game, Dec 29 | The lips follow the words: the shapes the voice names, at the place the sound is at. Once, on one man and one sentence of 4.9 s: against the same line stepped through, half of 188 live readings were within 0.05 mm and 98 in 100 within 0.6 mm of a moment not more than one film frame away, with lips that move 15 mm; the frames of a film of it (`film.shoot`, time held) were within 0.18 mm. For a sound file without words the shapes come from the sound, which was looked at with test tones only. A person whose face cannot be held gets the game's talking clip, which does not follow the words and now and then leaves the face still. `mouthSeconds` says for how long the lips moved. |
| The game's recorded lines (`ped.speak`) | Game, Dec 23 | A line the voice has is spoken, one it lacks is declined. |
| Walking a path, following, getting in and out | Game, Dec 23 and 24 | Arrival is measured. For following, only that the person comes nearer or is near already, as the call itself reads it. |
| Shooting, aiming, sides that fight | Game, Dec 23; sides again on Dec 24, once | Shots fired are counted and a hit is read. What a hit costs is in the answer and is what the game reads (150 to 48 by one pistol shot, once); three shots beside somebody cost nothing. Two sides that hate each other fight; two that `ignore` or `like` each other, armed and under the same order, did not in ten seconds. |
| Turning, moving and scaling bones (`ped.pose`) | Game, Dec 28 | The pose is written into the person's animation, so beard, hair, jacket, a gun in the hand and the shadow follow: seen in pictures from one camera, on two men, beside the older way that turns the skeleton alone (`{ early: false }`), where the beard was gone from the chin, hair stood through the cap and the sleeve was torn off. The sun's shadow followed either way. The head came to the same place both ways within 1.5 cm, the pose did not add up, and somebody beside him moved no more than before. Ten minutes of changing poses on the player, spawned people and passers-by ran without a fault. `follows` says which way a pose is on. |
| `ped.hold`, `ped.stop` | Game, Dec 23 | |
| Groups of people (`spawn.peds`, `group.hold`, `layout`, `face`, `freeze`, `scenario`, `strip`) | Game, Dec 24, once | Four people did each of these together, while a man outside the group did not. |
| `ped.behavior`, `ped.calm` | Partly, Dec 24 | Combat settings are read from the game's record. The check that holds these rows passed in most of its last runs, and failed in the others because of other rows in it (crouching, walk style, a mood). Near a blast a calm man stayed where another ran (once). |
| Weapons and ammo | Game, Dec 23 | Three grants in a row, swaps with every slot full, drawing on foot. |
| Clothing by class (`wardrobe.wear`, `find`, `takeOff`) | Game, Dec 24 | Read from the person's components. All 6,151 pieces have a class; of 232 tried, 214 went on. |
| Clothes that don't go through each other (`wardrobe.wear`, `clipping`, `fit`) | Partly, Dec 29 | 13 random outfits standing, walking and sitting: 20 of 39 clipped, 9 after, all named; together 2,253 to 355 cm² as Auteur measures it. One piece on a passer-by answers in 2 to 6 s; what needs longer goes on by itself. It still misses some: [the limits](clothes-fit.md#limits). |
| Undressing and dressing again, looks, body shape | Game, Dec 24, once | Read from the person's pieces, with a second person who keeps theirs: another look, a copied look, strip and restore, and staying undressed until told otherwise. Before a repair three of five men could not be dressed again. A few body controls are set by the game itself on somebody near the player; `setBody` says which did not hold. A saved outfit put on someone else passed on December 23. |
| Switching protagonist (`me.switchTo`) | Game, Dec 24, once | Another body, of the other sex and model, was the player, and the first one again after switching back. |
| Playing as somebody else (`me.become`) | Game, Dec 29 | A passer-by, a stranger, a dog and an alligator walked under control, and the player went back to themselves each time, also from 250 m away. Go back before a mission or a save. |
| Endless ammo, magazine and stamina (`ped.endless`), armor (`ped.armour`), night and heat vision (`me.vision`), the ability meter (`me.ability`) | Game, Dec 29 | Rounds stayed 17 of 17, and the reserve the same after a reload. Stamina, armor and the meter are read back, and the visions were seen in pictures. Armor is 150 on the player and 50 on others, and on others it is always full. |
| Finding outfits by color, print and length (`looks.find`, `find`) | Files; pictures of the game, Dec 29 | Judged on 124 pieces of 37 outfits not used for tuning: the color is right for 96%, the print for 97%, the hem for 96%, the sleeves for 97%. Not known: the color of hair and most jewellery, dirt or paint over a whole outfit, small emblems, the hem of a tucked-in shirt ([more](look-parts.md#what-is-not-known)). |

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
| A whole performance as one clip (`anim.compose`) | Game, Dec 29 | Twelve takes with everybody in the picture: one person at most 3.3 cm off the path, two people 4.6 cm, and a standing foot moves 1.7 cm at most. **Out of the picture or far away they end 10 to 30 cm off,** because the game animates such people only now and then; `measure` tells it. A step that is held with `r.show(t)` is exact ([the table](performances.md#how-exact-it-is)). |
| Animations of your own (`anim.load`) | Game | An arm turned 80 degrees by a clip stands where a pose puts it. The lips stood 16 mm apart at rest and 53 mm with the jaw open. A clip is in after 0.06 to 0.4 s, a new version after 0.06 s. Not tried with animals ([more](own-clips.md#limits)). |

## Vehicles

| What | Shown | Measured, and what is missing |
|---|---|---|
| Parts, paint by color, window tint, presets | Game, Dec 23 | On December 24, once, paint, tint, a part and a preset each changed one car and nothing on its twin, and a snapshot brought all of it back. |
| The body takes the color asked for | Game, Dec 24 | Eight cars of one model and one each of five others, in red and in blue. Measured on the doors, each was within 0.16 of the paint (limit 0.2). Many cars come with a second paint that shows through where they are worn; painting takes it off. With it back on, a car was 0.73 off. A few cars wear front doors, a fender, hood, trunk lid or bumper from another car, which keeps its own color: the answer is then `partial` and names it (tried with a fender and with front doors, by picture, on Dec 28). On a buffalo it can also name a part that does not show. |
| Exact paint: any RGB on one car | Game, Dec 24 | Within 4 of 255 of the catalog paint of the same RGB, whatever paint is under it. Also mint, magenta and yellow, which no catalog paint has. A twin does not change. |
| Dirt | Game, Dec 24 | Set, read, cleaned and put back; seen in the picture. |
| Doors, locks, windows, alarm, a push | Game, Dec 23 | |
| Headlights, indicators, hazard lights, cabin light | Game, Dec 24 | Read from the vehicle's own record. Left, right and hazard were also seen in a picture. |
| Handling, plates; pedals, speed cap, tires | Game, Dec 23 and 24 | Handling and plates: one car changed and its twin did not. Beside an untouched twin a second of brake took 14 m/s off and a second of the game's handbrake, set by its native (`vehicle.pedals` has none), 7 to 8, where the twin lost 1 at most rolling (two runs). Gas and speed cap were tried on one car. A car that has been braked rolls out sooner afterwards, and once did not take the gas after both brakes; why is not known. Tires are only read. |
| Roof of a convertible, fuel, the song on the radio and its volume | Game, Dec 29 | Roof and fuel are read back, title and artist are read. The volume is sent and cannot be read. |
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
| Any RGB on prop materials: 207 of the 220 kinds seen, 13 not | Game, Dec 24 to 29 | A car, a distant stand-in, a skip and a woven shirt, each beside a twin and two color charts: off by at most 5.3 of an allowed 10, once in the final form. 207 kinds were seen in a color. Of the other 13, six cannot take one (numbers that the game prints, icons of the map, a layer that is only relief). Of the seven left the game drew nothing in the tries: the glass of mirrors, two that stand in for a thing far away, two kinds of plants and fish that are only drawn in swarms, one that no face of its model uses, and one distant trough. Letters, one of two equal bags, and lights with a tint of their own (a yellow neon tube turns pink, not red) take it too. A liquid changes for its whole model. By the game's files, 36,348 of 36,457 props take a color on every material, 97 on some, 12 on none. |
| Another color with the material kept (`entity.color`) | Game, Dec 28 and 29 | 98 kinds of surface beside a color chart, all in one series with the finished code: 88 are within 10 of the asked color, 86 of these with their detail (more than 0.45 of its contrast); the day before 59 and 53. Two of the 86 needed a second picture. Small labels and worn edges were seen from close by, and three kinds on another prop than the day before. Not within 10: panes of glass and drinks (what stands behind them shows through), thin stains, the clear cover of a pickup, one shiny barricade, one very dirty mattress by a hair, and a kind whose color lies in the points of its model. Twelve printed garments keep their pattern in the new color. The color of leather boots and a hat was back 0.3 s after a piece of clothing came off, also with `scene.back` and on another person with a saved look. One person dyed and the twin not, one crate and not the next, both put back: passed each time. Forty cars held an exact color at once. |
| Which materials can take a color | Files | Of 36,457 prop models 36,348 in every material, 97 in some and 12 in none. |
| Pink windows on one building, its twin plain | Game, Dec 24, once | |
| A color stays after the agent that gave it is gone | Game, Dec 24 | What Auteur made keeps it. A thing of the game gets its own look back. |
| Pictures, words and exact colors on a thing or hung in the world | Game, Dec 23 | Words on a wall passed three times on December 24. A PNG and a JPEG of your own hung on a wall with their colors where the file has them (once). |
| Shapes of your own, computed in a script | Game, Dec 23 and 24 | A ball and a cube were found in 16 of 16 pictures, from 6 and 70 m. A tall one stays in the picture when its foot leaves it. |
| Shapes from an OBJ or GLB file | GLB: Game, Dec 24, once. OBJ: offline | A GLB of three steps was drawn as three steps, low on the left, in its own color. |

## The world

| What | Shown | Measured, and what is missing |
|---|---|---|
| `me.goto` to any point: streets, roofs, the water's edge, wilderness, rooms, under bridges | Game, Dec 28 and 29 | Points drawn by a seed, none looked at first, judged by `world.footing`. The version now in use: the player stands well at 57 of 60, that is at every one where it landed; 44 of these say `verified`, and none of the 44 was wrong. 13 say `partial`, mostly because it is not the roof, room or underside asked for. Three were refused as open water: one is an island that is off in free play, and the map files do not settle whether the other two (a bridge in the sea, a room 13 m under the sea) could be stood at. One answer was wrong: "no way out" of a shop that had not finished loading. 2.1 s in the middle, 3.2 s on average. Larger sets on versions before it: 289 of 300 and 285 of 297; there, about one in six visits to a room ended outside or on another storey while the answer mostly said `verified`. Now it says so. Three faults of those sets were visited again: two places where the player was moved after `verified` now end `partial` with the player standing still (one has no way out), and the place refused after a bad landing is arrived at, 22 m off. These three take 16 to 24 s. A room without a way out is given up after 9 to 12 s, before up to half a minute. Where only the probes knew a way out (an earlier version), the player walked 5 of 7 to the end; 9 of 13 ways the game knows went to the end by the same walking. |
| `me.goto` with company, a car, `"back"` | Game, Dec 28 and 29 | Over random points: a car 29 of 30, three people 29 of 30, on an earlier version; the one miss is the same bank vault. On the version now in use only three of each: all six well. Two people along and back again, once each. |
| `me.goto` behind a place (`arrive: "behind"`) | Game, Dec 29 | **Works in part.** In the last two tries, 11 places: seven ended on the far side from the entrance (three at the back, three 28 to 46 m off, one with no way out found), three elsewhere, and one was refused. Only the three at the back said `verified`. It needs an entrance on file. |
| `me.goto` onto a boat or a train | Game, Dec 28 and 29 | Once each: a train at 63 km/h, a boat lying still, a boat under way at 21 km/h (still aboard 3 s later). |
| Parts of the map that are off in free play | Game, Dec 28 | Switched on for the visit and off after it: 21 of 24. The other three are rooms of a wreck on the sea bed. |
| Where the player arrives | Game, Dec 24, a survey of all | All 1,502 arrival points visited: 1,416 good (a floor, headroom, the right layer, a road or doorway reached on foot), 29 left only through a door that `door.open()` had to open, 4 only by boat, 45 blocked by the game with the proof for each (21 its part of the map is off in free play; 23 a closed room: nothing leads out; 1 placed nowhere in the map), 8 open; on Dec 28 the player stood well at all 8. `find` and `me.goto` say `proven`, or why not. 48 good ones drawn at random were visited again that evening: `me.goto` arrived at all 48 and the player stood well; for 45 a short look found a road or doorway again, for three only open ground. One live check of samples of the new kinds passed once (a door walked through, a locked door before and after `door.open()`, a part of the map asked for); it has no sample of a boat. |
| Whether someone stands well (`world.footing`) | Game, Dec 24 | Told from hanging in the air, being in the floor and being in the sea. |
| `me.goto` and `me.teleport` turn back when the game's store for what it draws runs full | Game, Dec 24 and 29 | With a raised limit in the game, and in the simulator with a store that runs empty. 400 visits to random points in one game (Dec 29, once, about 25 minutes): none turned back, at least 10,253 of 25,000 places were free, and the last hundred had as much free as the first. The player stood well at 392 of the 400, without a look for the way out; 2.0 s in the middle and 3.5 s on average. |
| `world.surfaces`, `raycast`, `interior`, `pools`, `scan`, `street`, `listBlips` | Game, Dec 24, once | |
| Doors of buildings | Game, Dec 24 | Opened, held open and shut, each also seen by rays through the doorway (once): a sliding glass door, a front door, a door inside, a garden gate, and a garage door that was locked. One inside door that the game holds open did not shut, and the call said so. Half open, locked and unlocked: on one door. Locked it stopped the player and open it did not (once that day). |
| Doorway or window (`world.openings`) | Game, Dec 24, once | At an apartment building, an airport and a house by a lake. The player walked through every way in they came up to: open doorways, doors that give way to a push, and a sliding door after `door.open()`. Shut windows and locked doors stopped them, and so did three ledges at two places that it calls no way in. |
| What goes on around you (`world.activity`, `world.staff`) | Game, Dec 24 | Also at a place where the player is not. |
| Venues (`world.venue`) | Files; Game, Dec 24 | 618 venues of 44 kinds, 18,533 spots, 1,545 people. 35 venues of 25 kinds were visited at an open and a shut hour, most of them once each. The hours hold at 18: Ajax Gym, Hamlet Police Dept., Harrison Harbor, Vice City Hospital, Y Hotel, Iron & Oak, Anglin Courthouse, Vice Civic Center, Port VC Terminal, Coastal Auto Care, Fenestra Plaza, ShoreFront, Crosstown Cutz, Capri Country Club, Sahara Arena, Vinewood Beach, and with one person each St. Vitus Medical and Grassrivers Center. At the other 17 nobody stood on a spot with fixed hours. 151 activities seen are not in the map. At the first 26, 178 of 249 of the venues' own people were at their post, none in two venues. |
| Starting an activity in a venue, filling it with people | Game, Dec 24 | Tried in one diner. Each person is read back by name, and the place is emptied again. It refuses at a shut hour and for a word the venue does not have. |
| Police, fights, fire, crowds, slow motion | Game, Dec 24, once | Police called to the player arrived there, and a patrol car drove up with its siren on. On their way the game gave the player stars; with them there the player had none in 40 readings over eight seconds (once). The visit ends with that: in three of four visits they were more than 60 m off again within ten seconds. `law.patrol` also drove to a place 150 m from the player, and stopped 17 m from it. A car set on fire (`world.fire`): the flames start inside it and stand in its windows after some 3 s, plain by night, a small glow by day; the call waits for that (one model). Streets held empty: ordinary cars went from 58 to 0 and back to 50 (once, on the final version; two of three runs failed before it). Buses, coaches, trains and cars of the game's scripts still come, and the answer names them. `law.clear` made the police forget the face, the outfit and the car, with no police incident open (three times) and with one open (four times on the last version), and reads back what they still know. An incident that a script of the game holds is left alone; that case was not tried. |
| Cues by name and taking them back (`cue.play`) | Game, Dec 23; Dec 24, once | Rain, night, slow motion and a dark picture came and were undone, and everything was as before. So were stars, a fight, a fire, open doors and an alarm. Nine more, `ghost town` and `rush hour` among them, came and were undone in a second check, once. `rush hour` asks for twice the walkers and three times the traffic; people at laid-out spots stay as many as the game has. |
| Particle effects | Game, Dec 23 | 2,800 names, 77 plain words. One from each of the twelve files with a plain word was looked for in pictures, glowing ones at dusk and the others at noon. All were drawn. Falling banknotes (`cash`) take 0.47% of the picture at noon and are not to be seen at dusk; `vomit` takes 0.1 to 0.5% and shows in some runs and not in others. Of eighteen others, taken evenly from the list, five were; the game takes the rest and shows nothing in the open air. |
| Time and weather, snapshot and restore | Game, Dec 24, once | |
| Length of the day, water, wind, lightning, no gravity | Game, Dec 29 | At a day of 4 minutes the clock went 5.9 game minutes a second, and it stood still when stopped. The water level is read back; pictures show a wide beach at -12 m and white caps at the roughest waves. A bolt took a person from 150 health to 49 or 0. A car and a person without weight hung at 5 to 6 m and came down again. The wind is set at once but followed slowly: from 3.8 to 4.7 km/h in 15 s. The forecast is read. An autosave (`game.save`) is asked for and was never seen written. |
| The whole scene kept and put back (`scene.keep`, `scene.back`) | Game, Dec 29 | Four people, two cars, twelve props, a camera, held rain, a running clip, a job and an effect were changed at random in 48 ways (moved, killed, blown up, repainted, deleted, undressed of a hat, time passed), one to 48 at once, and put back ten times in a row. After each a reading by other calls found everybody and everything in place, but for a crate in the hand of a man who sways. One or two changes took 1 to 3 s, all 48 about 11 s. After a restart of the game the whole scene was made anew from its file in 17 s, read back as it was, and the pictures agree: the same faces, hair, clothes and poses. [How exact, and what does not come back](scene-state.md) |
| Objectives, subtitles, labels (`hud`) | Game, Dec 23 and 24 | `hud.ask`: each of four prompts was answered by its own button (A, X, Y, LT) through `me.press`, and by no other. Beside a car the game keeps Y for getting in, and the prompt on it could miss a press; the button itself is listened to now. After that 51 of 52 presses were answered. The other never reached the game, and `me.press` said `dispatched`. Until December 24 the second prompt was never drawn. A hint and a tip are in the picture while shown and gone afterwards (once). A toast is taken by the game, but none was ever seen, and the answer says so. |
| Words of your own in any font (`hud.title`) | Game, Dec 29 | Seen in pictures, also letter by letter, and gone when asked. In a picture of a window that another one covers they are in the plain font. |
| The player's controls (`me.press`) | Game, Dec 24 | Running (4.4 m in 1.2 s), and the phone out and away again, in two games out of two whose phone was locked. The game locks it until its loading scene ends, which never happens once the player is moved away too soon; the press ends that scene, not while the game says that the player is still in it, and says so. A press during a real load-in was not tried. |
| The player's phone (`phone`) | Game, Dec 31 | In videos: a message with the player's own words arrived with the game's card, was opened, and answered with the first of two answers; a call rang, was answered with the phone button and spoke three lines; a screen and a photo were on the phone in the hand. The button answered 4 calls out of 4 when pressed 4 s after the first ring; pressed sooner it was often lost. After `phone.clear()` everything the phone holds had the sum it had before, 4 times out of 4. During such a call the game shows ACCEPT and DECLINE beside the card and its clock stands at 00:01. A message can only come from a contact of the game, under any name; the screen is drawn over the phone's own and is no app. None of it reaches a save: with a message there and an autosave asked for, no story save was written until the addon was loaded again and the phone was as before; the same when the game was ended. An addon that is gone for good without having reached the phone was shown in the simulator only. [What it is made of](phone.md) |
| A mark on the map (`hud.mark`) | Game, Dec 24; size Dec 25, once | Present with the icon and the size asked for, and gone once taken off. |

## Story, saves and pauses

| What | Shown | Measured, and what is missing |
|---|---|---|
| Missions on offer, and the one that runs | Game, Dec 24 | Title, stage and objective were read from "Unwanted Attention". Every call that changes the story refuses without `confirm`, and nothing in the story changed. |
| Starting a mission | Game, Dec 24 and 29 | 28 of the story's 89 missions and three beats beside it were tried. **13 began, with their stage, and were left again:** "Lab Fees", "Unwanted Attention", "Hey Arnold!", "Feng Shui", "Coming Home", "Don Gone", "Welcome to Vice City", "Boobie Time" (begun by the talk), "Tyrone", "Here, Kitty Kitty" (begins again by itself), and "Pipework", "Island Dreams" and "Down to Earth", where a branch of the story that holds no mission went on by up to three steps. **13 load and wait for the player:** "Gear Up", "Just a Scratch" (a car driven in), "If the Clothes Fit" (began once), "Buck Me", "Clear Skies", "Swamped", "Recalibration", "Dubious Provenance", "Meet the Heders", "First Impressions" and three beats beside the story. "Dealer's Choice" and "Mami Knows Best" stood still in their opening. "Day Release", "Ocean Beach" and "Car Service" did not begin. `story.start` plays a mission of one lead as that lead ("Mami Knows Best" loads for Lucia, never for Jason). That it now leaves an opening alone which the talk has begun, talks to the other lead, and looks again for somebody who comes late is tested without a game only. |
| Finding a mission by words (`story.find`), what lies before it (`story.way`) | Files; Game, Dec 29 | From the 13,339 nodes of the story as the running game has it. |
| Giving a mission up (`story.leave`), failing it (`story.fail`) | Game, Dec 24 | Given up, every story node was as before and the mission was on offer again. Failed, its node stayed open and free roam came back. |
| Passing the one that runs (`story.pass`) | Game, Dec 24 | "Unwanted Attention": its node closed and what follows it opened. It paid no money. |
| Passing a mission on offer without playing it | Game, Dec 24 | Its node closed. |
| `story.skip`, `story.retry`, `story.restart` | Game, Dec 24, three runs | On "Unwanted Attention" only. Each started the mission's script again: at the next stage, at the same one with the player put back, and at the first. A retry was told from a mission that just goes on. Skipping past the last stage was not tried. |
| A changed story stays out of the save | Game, Dec 24 | After a mission was passed the saves were held, also when the agent had gone, until they were let go on purpose (`story.holdSaves(0, { keepStory: true })`). After a skip they are held too. **Saves made in the pause menu are not held.** That the hold outlasts a reload of the addon, and ends when a save is loaded, is not shown in the game. |
| `story.jump` | Game, Dec 29 | From a fresh game to chapter three, past 938 nodes at once in about 40 s, and chapters two to four from the one before (407 to 501 nodes each): nothing ended the game, no save was made, and the saves were held. **About one jump in seven does not arrive** (7 of 49): the game waits for something and stays there. The player is now taken away from what the story has loaded first; that did not measurably help (5 of 34 before, 2 of 15 since). The answer says "not arrived"; start the game again. Why is not known. |
| Missions of your own (`mission.play`) | Game, Dec 29, once | Five stages played to the end by a script that acts as the player: talk, defeat, a run against the clock that failed once and was tried again from its checkpoint, a car, a drive. The reward was paid. A question was answered, and a stopped mission left nobody behind. Somebody who faced the player 8 m away ended the mission (`seenBy`); with their back turned it went on for five seconds. |
| Holding the saves | Game, Dec 31 | A hold lasts for the time asked, also when the agent's connection ends. Over a job of 40 separate connections, with a save the game had asked for waiting all the time, all 31 save files had the same hashes before and after. The hold ended by itself with nobody connected, said so, and only then the game wrote its autosave. It lasts through a pause (Dec 24). It outlasts a reload of the plugins (one try, two holds). It also covers the save of the story's own save manager, which no hold stopped before; one waited and was made after it. |
| Money | Game, Dec 24 | 25 dollars came in and went out again. |
| Work under way across the pause menu | Game, Dec 24 | 5 s and 40 s: a job, a timeline, a driving car and two waits each end once. |
| Work under way across a dialog | Game, Dec 24 | The same work, behind a page of the game's dialog style that Auteur put up. Three of four runs; the fourth failed on a count of frames the check no longer uses. |
| The game's own "Couldn't Autosave" | Game, Dec 24 | Raised by a save that really failed, and gone by itself in under a second, three times; once with other words on its buttons. A save that has to wait now gets up to 60 s: with the game's own wait cut to one frame, 8 of 12 saves failed without that and none of 12 with it. What made the page come in play is not known. |

## Camera, pictures and sound

| What | Shown | Measured, and what is missing |
|---|---|---|
| Camera moves (`timeline`, `cam.orbit`) | Game, Dec 24 | No frame off the path. An orbit went once round the player at 6 m, aimed at them in every frame, and a half turn went half round. |
| Cuts | Game, Dec 24 | The jump falls between two frames that follow each other, at its time. Two people covered in three shots keep their sides of the picture; a camera across the line swaps them. |
| Cues in time | Game, Dec 24 | In the first frame at or after their time. |
| One description of a shot (`film.rehearse`, `film.take`) | Game, Dec 28 and 29 | Live and frame by frame were 0.02 s and 1 mm of camera apart at most. Frame by frame keeps the brightness of its first picture, so a scene that goes into the night gets darker than live. A live take at 40 frames a second drops a few. |
| The check before a recording | Game, Dec 31 | Every film check passed with frame generation (FSR 2x), motion blur and ray reconstruction on, and with all of them off. With HDR, 30 frames a second and a 2560 x 1080 window all but one: a car that drives by itself stood 3 to 4 m further on in the live take than in the exact one after 4 s. With DLSS frame generation nothing is shown yet ([more](film.md#ready-to-record)). |
| Frame by frame (`film.shoot`) | Game | Every frame is read back before its picture is taken, also with eight people. A frame takes some 0.2 s with one person near the camera at 2560 x 1440 ([more](film.md#what-to-know)). |
| Several clips as one film (`film.cut`) | Made clips, Dec 29, no game | Every frame at the cuts was the one that belongs there, and every sound that was looked for lay within 2 ms of its place. Every film is checked the same way after it is written, and looked through for frozen, dark, flickering and repeated pictures. Not shown yet: another PC ([more](cutting.md)). |
| Depth of field (`cam.focus`) | Game, Dec 29 | Seen in pictures, with the near one sharp and with the far one sharp. The distance is taken once: ask again when somebody moved. |
| A path moved clear of a van | Game, Dec 24, twice | |
| A dolly zoom | Game, Dec 24 | The person keeps their size in every frame that measured them; without the zoom they do not. |
| The player's camera comes back | Game, Dec 24 | After the end, a stop, an error, a time limit and a killed client, in the very next picture. In one of five runs after an end and a stop the game's own camera had moved 1 to 3 m meanwhile; not explained. |
| Loops, `controller`, rolled cameras | Simulator | |
| Where things are and what is in shot (`spatial`) | Game, Dec 24, once | The projected box agrees with the pixels from outside, close up and inside. Regions are boxes per material, not outlines. |
| Correcting a scene (`intent.correct`) | Game, Dec 23 | A round that spoils a part is rolled back. Picture checks measure color and change in a box, not whether a scene looks right. The one that repaints a car failed on December 24 and passed once after a repair of the paint. |
| "Does it look right?" (`vision.take`, `vision.judge`) | Game, Dec 24 | Three checks, each with right scenes and near misses. Of 29 scenes it had not seen, 15 of them wrong on purpose, it called 25 right, passed no wrong one (0 of 15, 95% interval 0 to 20%), refused two right ones and could not tell two. Two viewers, **agents and not people**, who knew nothing of the scenes agreed with 23 of the 26 (95% interval 71 to 96%) and 23 of the 25 (75 to 98%) calls it made; one of them did not see the fire it said yes to. Both faults behind the two refusals (raised hands, getting out of a car) are repaired since, and no new scenes have measured that. **A small sample of simple scenes: look yourself at what matters.** Moods, styles, brands and kinds of place are "cannot tell". |
| A verdict that comes along (`vision.check`, and `shows` on `shot`, `capture.clip`, `film.shoot`, `film.take`, `prefab.build`) | Game, Dec 29 | Counted twice on scenes it had never been tuned on, half of them wrong on purpose, with an agent answering its question where no measure decides. First 70 of 77 right (91 %), 2 of 38 wrong ones passed; then, on 128 new pictures and clips, 117 right (91 %), 2 of 64 wrong ones passed, 9 of 64 right ones refused, none left open. The goal of 95 % and at most 2 % passed was missed both times. By its measures alone it decided 70 of the 128 rightly and asked about 50. What the misses showed is repaired; the same 128 now give 124 and no wrong one passes, which is no new count. The scenes were written, and the questions answered, by the agent that built it. The repairs it names turned 33 of 64 wrong scenes right (52 %) the first time they met them; the goal was 80 %. With the causes repaired it is 54 of the same 64 (84 %), again no new count, and 51 of the 52 older ones that were tried (26 were not). What was repaired or added after the second count is not measured on new scenes. Tried once each in the game, and seen in the picture: a scene taken to the beach, the grass, the water, a shop or a bar (there it was the dark veranda), a phone at the ear, a missing car brought, two cars told apart by color, a motorcycle for a car, back to back, hands up, yoga, a flat tire, a storm, a look out to sea, getting out of a car. No repair is known for a handshake, a selfie, flashing lights, a car turned over, somebody turning around, a car that comes to a stop, one thing under another, or a thing that is missing altogether: the first six were tried, did not hold and were left out. A car that hung upside down in the air was called right once; the air under it is measured now. The verdict is there 0.2 s after the picture in the middle, 2.8 s at most. A built prefab that stands is called right, and the same one a meter up in the air wrong. See [Does it look right?](looks-right.md) |
| Stills, bursts, contact sheets, clips | Game, Dec 24 | A contact sheet showed its frames in order, each as the camera stood at that moment. |
| Pictures when the window gives only black | Earlier game runs | The game's own frames are taken, up to 60 a second. No check on file turns a monitor off. |
| HDR stills (`shot({ hdr: true })`) | Game, Dec 24, on an SDR screen | Needs a game started with `hdr = on` and `AUTEUR_HDR_FRAMES=on`. Headlights at night: 964 nits; the empty sky: no pixel above SDR white. Goes on after a reload of the addon (three times). In a game not started for HDR the checks say that they do not apply; in one that was, SDR frames fail them. |
| Pictures from an HDR screen | Offline | The conversion is tested on made-up frames. No picture was ever taken from an HDR screen. |
| Game sound in a clip | Game, Dec 24 | A horn at known times stands about 35 dB above the pauses. |
| Two people speaking in turn in one clip | Game, Dec 24 | Each line found, in order. |
| Sound files and the game's own sounds (`sound.find`, `sound.play`) | Game, Dec 31 | [Found by words](sounds.md): "the beep of a truck in reverse" on a truck that drove 11 m backwards is in the film's sound (match 0.92 and 0.98 in two takes; a rooster that was not played 0.02). At a place it is as loud as the camera on the screen is near, also with a camera of a script: 0.9, 0.5 and 0 at 3, 15 and 40 m with a range of 30. Names come from the sound files; most of the 68,787 sounds have only the name of their file, and nobody listened to them all. |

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
| Readback of settings | Game, Dec 24, once | The list of settings is long and not complete. It covers 432 calls that can change something, with 1,441 entries: 235 are settings the game says back, 19 are settings it does not, 774 are actions, 59 are one-way and 354 change nothing. For the 235, 204 rows set the value, read it later, refuse an impossible one and restore it, 36 of them read by the same call that sets; some calls share a row. One more check measures the grip of a car. What cannot be put back, such as money sent to the stash, is counted as one-way. The gaps known today are listed under [Settings not on the list](#settings-not-on-the-list). The run of December 24 was over the 188 rows there were then. Of the actions, 416 have no check on record that passes that option. Earlier the crouch did not hold in 3 of 15 runs, cause unknown: somebody ignores three orders and goes down later; the call then says `partial` ([readback.md](readback.md)). |
| Grip of one car (`vehicle.handling({ grip })`) | Game, Dec 24, once | On a car in use it reads 1, yet the wheels keep it: at half grip a car took 27 to 28 m to stop in eight runs over half a minute, also after it was left and entered again, and 16 m before and after. The call says `partial` when the number has gone back to 1 while it looks, and `verified` when it has not. |
| A slow change of weather (`game.weather(name, { transitionS })`) | Game, Dec 24, once | The game names the new weather only when the blend is over (after 3.9 s of 4). Until then the call says `dispatched`. |
| Blind trials | Game, Dec 18 and 24 | Fresh agents given one sentence. Street, orbit and handshake: 3 of 3 each on December 18. The building car: 4 of 5 on December 24, the last one the redesigned car, with its controls on the same tree. No person has given a verdict on its picture ([bench](bench.md#results-so-far)). |
| Does `help` lead to the right call | Offline, Dec 29 | Fresh agents named the calls for requests they had never seen. Of 118 requests 94% were right, 65% within two lookups. Of 99 harder ones, a third of them with several steps, 87% were right, 49% within two lookups; of those with several steps 24 of 33. 2 of 156 possible requests were refused, and 2 of 16 impossible ones were not. |
| Errors that name the next step | Simulator | All 117 typical wrong scripts, and every everyday call with wrong values, either work or end in a line that runs. |
| [The simulator](simulator.md) | Compared with the game's recorded answers, Dec 29 | It answers like the game for 84% of 317 everyday scripts and for 62% of 284 of the language's own checks. With the local knowledge its ground is the real one: 84% of 540 places are within a metre. Pictures, sound and real physics only the game can show. |
| Naming what is wrong with an install (`setup.check`, `tools/check-install.mjs`) | Without the game | All 17 kinds of broken install that were made got their cause and next step named. |

## Known not to work

- **No single native hides the game's HUD.** `hud.visible(false)` does it with the interface's own context for a mission cutscene (Dec 29: star, money, small map and mission text went and came back). A context name the game does not know ends the game, so the call takes none. Tried and without any effect in pictures: 0xE51744387071BD00, 0xA9E47CBABF8E33DD, `_SET_SHOW_MINIMAP_OVERRIDE`, 0x6E0415B22141DB98, and the three natives that older lists call `_ACTIVATE_HUD_CONTEXT`, `_DEACTIVATE_HUD_CONTEXT` and `_CLEAR_CURRENT_HUD_CONTEXTS` (they belong to documents). `_SET_PHOTO_MODE_ACTIVE_THIS_FRAME`, which the game calls before a photo is taken, was tried in every frame of a take on Dec 29: star, map and text stayed in the pictures.
- **People and vehicles cannot be made bigger or smaller.** Props can.
- **Snow.** The game has none. Hail is the nearest weather, and `fx.play("snow")` lets flakes fall at one place.
- **Online play,** group chats, uploads and friends who join.
- **Running faster.** Every setting that was tried left the player at 25.9 km/h or worked in one direction only.
- **Less wind than the weather brings,** gravity of the whole world, and rain level or puddles by hand.
- **Armor below full** on anybody but the player.
- **Taking the weight off a prop that is fixed in the world.**
- **Beards and make-up** from the catalog on ordinary people.
- **Putting back** the dents of a car, or taking blood off the ground (`scene.back`). The answer says so.
- **Colors** on numbers the game prints and on icons of the map. Road signs lose their symbol, fountain water becomes solid, and clear glass gets less
  clear. Fur and liquids change on every copy of their model.

Not tried: parts on a weapon.

## Limits

**The world around the player**
- The ground is solid only within about 120 m of the player. What is let go or landed further away hangs in the air or sinks a little until
  they come near. A plane that lands out there is put on its wheels on the runway, and the answer says so.
- Rays (`world.raycast`, and what measures with them) hit vehicles only within some 15 m of the player and people within some 25 m. Props and
  the map are hit further on.
- Vehicles and people carry their names. A prop has one when it is in the public lists or the map files: 10 of 25 models on one street
  corner. The rest read `model 0x...`.
- `place.on` finds a surface by the name of its model and takes the nearest.
- A long session of visits far apart once filled a store of the game and ended it, after 73 minutes of surveys. What fills it: interiors that are
  held in memory. 16 of them took some 4,700 of its 25,000 places, and nearly all came back when they were let go. Auteur holds three at most since
  25 December; before, it held every one it visited. That this ended that session is likely and not shown; 400 visits in one game on December 29 did not fill it. `me.goto` and `me.teleport` still read how much is left and turn back.

**People**
- `ped.say` uses a Windows voice, not the character's own. For the game's own lines, whether the voice takes a line is read back; which line
  it was is not.
- `ped.follow` asks again every two seconds. It does not open doors or take vehicles.
- The game chooses which item leaves a full slot. Swimming blocks drawing, and a seated player cannot draw a long gun.
- `ped.pose` can move or scale a bone in the animation only where that animation moves or scales it too; most bones are only turned. The
  rest is put on the skeleton alone, and beard, hair and loose clothes do not take it over. `follows` is then `"skeleton"`.
- A clip can keep playing on the player and end early on someone else. Use `checkAt`, and look at the picture.

**Vehicles**
- The game has no free RGB paint. A color is matched to the nearest paint of its catalog, and the answer says which and how far off. `exact`
  gives the body of one car any RGB while Auteur runs, for 256 cars at a time. A save keeps the catalog paint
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
  `vehicle.paint`), woven clothes on a person (use `person.color`), numbers the game prints, icons of the map. `entity.color` keeps the texture, see [color](color.md). Distant stand-ins, big skips and woven bags lose their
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
| [Light for film](lamp.md) (`lamp.on`) | Game, Dec 31: a driver's face through three moving exact takes at noon varied by at most 1.1 %; its check passed on the merged version too; live takes, night, on foot, above a car, at a point and in colors seen in pictures once | Other vehicles than one car; the evenness of live takes in numbers |
| [Lighting studies](scene-looks.md) | Game, Dec 31, once: six hours from 07:00 to 19:30 under one sky, side by side, clock and weather put back | Studies with several weathers in the game |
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
