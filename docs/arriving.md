# Arriving anywhere

`me.goto` takes the player to a place, a point, a person or a thing that moves, and leaves them standing well there.

```js
await me.goto("VCIA Central Terminal");                         // at its entrance
await me.goto([-2337.4, -763.5], { arrive: "roof" });           // on the roof over a point
await me.goto([1192.8, 1440.6], { arrive: "under" });           // under the bridge there
await me.goto("Jacob's Tavern", { arrive: "behind" });           // round the back
await me.goto(boat, { arrive: "aboard" });                      // on its deck, also while it sails
await me.goto("Boone Speedway", { with: ["mia", "followers"] }); // with company
await me.goto("back");                                          // where the last one began
```

## The point does not have to be good

A point can lie in a wall, in a pond or in the middle of a road. The nearest good spot is taken instead:

- a level floor on the layer that was meant, with room for a body on it;
- dry, with no fire near it;
- off the road, and not on the other side of a wall, where there is a choice.

`offM` says how far from the point that is, and `insteadBecause` what was wrong with the point. A spot is looked for up to 80 m
away in the open, 45 m from a point with a height, 160 m under a bridge (over water: the bank, below the deck), 60 m on a roof and 14 m in a room; `within` sets it.
Over 25 m (a room 8, a roof 20, a bridge 35) the answer is `partial` and says so. So is a landing that is not what was asked for: not inside, not under
or behind it, or more than 3 m higher or lower than the point. When there is none, `me.goto` throws, names the nearest
place that works, and the player is where they were.

`way` is the way out on foot that the game's own navigation found: to a road, a doorway, or over at least 12 m of open ground.
The navigation knows nothing of many a yard, bank and roof. There the ground is felt out with probes, step by step as a body goes: a floor, no
wall, no deep water, at most half a metre up. Such a way says `by: "probes"`, and `jumpDownM` when it has a jump down in it (up to 5 m).
Without one, a surveyed point within 8 m on the same floor is tried. Then a shut door beside the player is opened when they stand in a room (`opened`); it only counts when a way out is found behind it. Then the spots around are tried, from where the
player stands, until one has a way out, and last the doorways further off. Some places have none: a small roof, a closed room, a room that
stands apart from the map. The search ends some ten seconds after the start, or six after the landing where the place took long to load. A warning then
says so and names the nearest place with a way out, and `me.goto("back")` leaves.

## Behind, in front of, on which roof

"Behind" a building is past its far side from the entrance, outdoors. No file says how deep a building is, so lines from the sky measure
it on arrival, from the entrance inward up to 130 m. "Behind" and "in front of" a thing go by its real front
([fronts](fronts.md)) and its size; `arrivedBy` says when it has none. A roof asked for with a height is the one at that height; without a
height, or with a place's own, it is the topmost.

## Who comes along

The vehicle the player sits in comes along and is parked on level ground, beside the road where there is room. For a room or a roof it is
parked near by. `vehicle: false` leaves it. `with` brings people, vehicles, groups and names; `"followers"` is everybody who follows the
player by `ped.follow`. They stand around the player as they stood before, and each is held until the floor there has loaded.

## What lasts for the visit only

Some places are parts of the map that are off in free play, a mission's house or a yacht. `me.goto` switches such a part on (`mapPart`)
and off again once the player has gone somewhere else. A door it opened is given back in the same way.

## The game's own ways

The game has a teleport for its missions (`START_PLAYER_TELEPORT`). On 11 seeded points the player stood well after it at 4, and at all 11
after `me.goto`: it looks for no floor and needs the exact height. It took 3 to 12 seconds.

## When the game ends on arriving

The game watches its own main loop and ends itself when that stands still for 30 seconds. The crash logs then name only the watching
thread (`+0x2215C35` in build 1794606036). After 20 seconds without a frame the addon writes what every thread was doing to
`Auteur.stall.txt` in the mods folder (`addon/src/engine/stall.cpp`), and the answer about the ended game names that file.

## How it works

`world.teleport` in the addon does it in one operation: it waits until the world at the point is loaded, picks the layer, tries points in
growing rings (`addon/src/engine/arrive.cpp`), puts the player on the best one, and watches for a fall while the navigation looks for the
way out. A floor that goes away as the rest of the place loads begins the landing anew. `world.footing()` measures the result
independently, and `tools/check/check-arrive.mjs` goes to a seeded list of points and asks it at each. Whether anybody could stand there at
all is said from the map files (`tools/lib/arrive-possible.mjs`), and each answer that was not true is listed.
