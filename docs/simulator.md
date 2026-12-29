# The simulator

The simulator runs a script without the game. It is a stand-in for the game that loads the real addon (`Auteur.asi`), so the
language, the pipe and the addon are the ones the game gets; only the world is made up. It starts in seconds, needs no turn
on a test game, and any number run side by side.

```powershell
cmd /c addon\build.bat                              # once, and after a change in addon/
cmd /c tools\sim\build.bat                          # once, and after that
node tools\sim-run.mjs my-script.js                 # a script file, or the code itself between quotes
node tools\sim-run.mjs my-script.js 30 --out r.json # at most 30 seconds, the whole answer in a file
```

`tools/sim-run.mjs` takes the same arguments as `tools/gta-run.mjs` and prints the same. Every run has a simulator and a
folder of its own, gone when it ends. So write and repair a script here, and take it to the game for the last look.

**What it says of itself.** Up to three last lines say what a run has not shown, whether the script passed or failed:

- `only the game can show, so this run does not prove it: ...`: the script touched something the simulator only has a stand-in
  for, such as clothes, a car's parts, a body in an animation, or a fall.
- `not acted out by the simulator, so not shown here: ...`: natives it accepts and does nothing for.
- `no map of the game on this computer`: the local knowledge is missing, so the place is made up.

## How far it answers like the game

`tools/check/check-sim-truth.mjs` runs the same scripts in the simulator and compares each answer with the one the game gave:
whether it works and why not, the fields, the status words, numbers and places within a tolerance, and roughly the time. The
game's answers are in `tools/sim/truth/game-answers.json`, so this needs no game. Measured on 29 December 2026, with local
knowledge, on game build 1794606036:

| Everyday scripts | Scripts | Like the game, before | Like the game, now | Says it cannot know, now | Differ, now |
|---|---|---|---|---|---|
| People: walk, follow, fight, enter, scenes | 86 | 74% | 79% | 15% | 5 |
| Vehicles: drive, paint, doors, damage | 45 | 69% | 80% | 18% | 1 |
| The player: health, weapons, going places | 31 | 77% | 90% | 10% | 0 |
| Ground, roofs, streets, doors | 30 | 60% | 83% | 17% | 0 |
| Making and placing things | 24 | 96% | 92% | 4% | 1 |
| Weather, clock, traffic, police | 14 | 86% | 86% | 0% | 2 |
| Screen and camera | 16 | 81% | 94% | 6% | 0 |
| Mistakes: a wrong name, a forgotten `await`, something gone | 128 | 94% | 94% | 5% | 1 |
| What stands around: scan, doors, seats, staff | 60 | 67% | 67% | 17% | 10 |
| Flow, things, the game itself | 40 | 78% | 83% | 18% | 0 |
| All | 474 | 79% | 84% | 12% | 20 |
| Held back | 77 | 64% | 62% | 19% | 14 |

"Before" is the simulator without the real map, on the same scripts and the same answers of the game. It differed without a word in
18% of the everyday scripts, and now in 4%. Most of that gain is that it says what it cannot know; the smaller part is more right answers.

**The held-back scripts are the ones to believe**, because nobody repaired the simulator by them: there it is right no more often than
before (62%, was 64%), it now says so in 19%, and it is still wrong without a word in 18%, mostly with vehicles. So expect about
one new script in six to differ without a warning. The everyday numbers flatter it in two more ways: where the game was asked twice
either answer counts, and the scripts that differed are the ones that were asked again. Of the right answers 16% carry such a line too.

The language's own checks that passed in the game are longer, and many are about one place on the map. Of 276, 68% passed in the
simulator too, 70 said that it cannot show them, and 19 failed or answered otherwise (measured one step earlier).

**The world it has.** A script starts at a street corner in Vice Beach, in the real place, when the local knowledge is installed
(`mcp/knowledge/data` and `raw`; the build makes `build/sim-data` from it, and nothing of it goes into git):

- The ground, the roads with their names and direction, open water, houses with their roofs, rooms with their walls, floors and
  doorways, doors and gates, street furniture, and the spots where people can sit or lean, each where the game has it. Only
  what is round the script is looked at, so it starts in about two seconds.
- People and parked cars round the player, about as many as the game has there, but anybody and anywhere.
- People need time to start, walk, get in and out, drive, aim and fight; cars pull away, brake, roll out and burn; orders end.
- Models, clips, people and vehicles the game does not have are refused; real ones have their size, seats and top speed.

Without the local knowledge the ground is level at 5 m, with a few made-up houses and one grid of streets. The checks of
`tools/check/verify-sim.mjs` always run in that world, because they count on its numbers.

**What it cannot show.**

- Pictures, video, sound, the look of things, faces and how clothes hang.
- The floors inside a house that has no rooms on file, a gap in a wall, and the way on foot round what stands in between.
- Who is about in a place and what they do, the game's missions, and its running scripts and their memory.
- Which clothes, looks, voices and ways of walking somebody has, and most parts and paints of a vehicle.
- Real physics: a crash, a tow, a rope under load, a stack that falls.

```powershell
node tools\check\check-sim-truth.mjs                       # everything, about twelve minutes with four simulators
node tools\check\check-sim-truth.mjs --area vehicles       # one area
node tools\check\check-sim-truth.mjs --only scripts --at-least 80   # fails below 80%
node tools\check\check-sim-truth.mjs --out last.json      # the answers in a file, and then
node tools\check\check-sim-truth.mjs --rerun last.json    # only those that did not agree
node tools\check\check-sim-truth.mjs --record --minutes 3  # in a running test game: takes the answers still missing
```

A script counts as `says it cannot` when its answer differs and one of the lines above came with it. How often such a line came
with a right answer is printed too, so that it cannot hide mistakes. The scripts of `tools/sim/truth/held.json` are held back:
they are counted in a table of their own and never named, so nobody repairs the simulator by them. `--record --rerun last.json`
asks the game again and keeps both answers: where the game does not always answer the same, either is right.

A new everyday script goes in `tools/sim/truth/everyday.mjs`, one at a named place in `places.mjs`; what the simulator does goes in `tools/sim/truth/*.inc`.

[Testing](testing.md) has the checks that run in
the simulator, and how to add a native to it.
