# Where Auteur is going

An agent should be able to take a sentence, direct the game, see what happened and refine the result.
Common requests should take one short script. For a request nobody anticipated, the agent should be able
to discover the relevant game systems, combine them in JavaScript and save a useful new command for next time.
Keep that path open even when there is no dedicated command.

[Status and limits](status.md) has the evidence for what works today.

## What to build next

**Show it on the code as it is now**
- A full run of all checks in the game that passes as a whole, and more than one on the same code.
- A game started from a packed release, on a computer without a compiler, up to a clip with sound.
- The checks that have not passed yet: a smile that shows on the face, doorways of every kind of building,
  the 26 kinds of material that should take a color and were not seen to.
- The [settings that have no trial of their own](status.md#settings-not-on-the-list).

**Engine access**
- Anim scenes that play where you ask, and those that need props or the state of a mission. Facial layers.
- Starting a mission away from its marker, and a safe way to jump further in the story than 40 nodes.
- Why somebody told to crouch now and then stays up, and why a face now and then stays still while its talking clip plays.
- A person's color put back after the game rebuilds the body.
- A handshake between two people of different height.
- What switches a whole venue on. Two of the venues visited stayed empty.

**Spatial reasoning**
- Outlines of a material instead of boxes, and occlusion across the whole mesh instead of at points.
- The last arrival points. Of 1,502, 1,416 are proven, and for 8 no way out was found. For 60 of the proven ones the player walked through the door
  beside them, and what lies behind it was not followed to the street.

**Correction**
- Whether a scene looks right. `vision.judge` answers claims about a recorded scene and says when it cannot tell. It was held against
  two viewers on 29 scenes, both agents; it needs many more, busier ones, and people's verdicts.

**Agent efficiency**
- More [blind trials](bench.md): more tasks, more runs of each, other models, and new trials after each change to the language.

## A test that ties it together

> Make a drivable car out of scaled-down buildings with pink windows.

A clean session gets only that sentence. The agent finds suitable pieces, fits them around a vehicle, colors the windows and looks at the
result from several angles. Then it drives, turns and films it. The shell should be visible, recognizable and move with the car. The windows
should read as pink. A second instance keeps its original materials. At the end the car is gone and the camera is back.

**Where it stands**
- `prefab.car({ windows: "pink", inside: true })` makes it in one call. A hidden vehicle carries seven copies of a yellow shop as
  hood, middle and trunk, the tiled roof of an apartment block as their lids, a glass skylight as the cabin, and vents and wall lamps
  as nose and tail, with wheels outside the body. The buildings are whole pieces of the map at about a tenth of their size.
- [tools/acceptance/building-car.mjs](../tools/acceptance/building-car.mjs) builds it, pictures it from four sides, films a drive and a turn,
  and reads the seat, the places of the pieces and the glass from the game. The car as it is now passed it once, the earlier shape three times of three. It always ends as
  `pending_visual_review` (exit code 3), because a program cannot say whether it looks like a car.
- Five fresh agents got the sentence on December 24 (task `building-car-pink`, [results](bench.md#results-so-far)). Three passed, one passed
  without its picture, and one failed on a branch that hung in the view of the check. The last one built the car as it is now, with `prefab.car`.

**What is open**
- Wheel arches, panes one can see through, and the same shape in other parts of the map. Three agents who were told nothing did see a
  car made of building pieces. In the earlier shape of two buildings, viewers saw a house on car wheels.
- More than one blind run on the same code.

**What was learned**
- Which buildings the game can make depends on where the player is. `prefab.pieces()` asks it.
- Flat shopfront pieces, [one for each side](../tools/acceptance/car-from-buildings.mjs), leave the corners and the roof open and read as a cage.
- The windows of a building are seldom drawn by a shader called glass. `standard_alpha` is a pane, and a shader that ends in `_interior` is a
  window with a painted room behind it. A color the game holds is not always one you see, so `prefab.car` says `partial` on a building
  nobody has pictured with colored windows.
- The top of a building's box is not its roof. The cabin's height comes from the roof line and the feet of the cabin's walls, measured on the
  models. On a body nobody measured the cabin stands on the box, and `report.problems` says so.
- The game turns the right wheel bones of a car half round, but on some cars only when somebody gets in. So `prefab.car` hangs two wheels
  back to back on each right bone, and one of them always shows its outer side.
- A reading of a part on a moving car is one frame old, so the part seems to trail. The script takes that off and checks again at rest.

Save pictures before and after corrections, the script and the measurements. A seat and a material that read back right are useful
evidence. Neither proves that the car looks right.
