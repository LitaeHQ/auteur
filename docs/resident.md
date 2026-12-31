# What stays in the game without an agent

A mission, a script or a rule can go on when the agent, its chat and its MCP server are closed. It stays as long as that game runs.

```js
await mission.play(data, { stay: true });
await game.when(cond.key("K"), { then: [{ notify: "Go!" }], once: false, stay: true, name: "launch" });
await game.every(0, [["SET_ENTITY_INVINCIBLE", car, true]], { stay: true, name: "tough car" });
await routines.start("night lights", async given => {
  while (true) {
    const { hours } = await game.clock();
    if (hours >= 21 || hours < 6) await given.car.lights({ on: true });
    await sleep(5000);
  }
}, { stay: true, with: { car } });
```

The `run` tool has the same for a whole script: `stay: "night lights"`.

A script that stays begins without the variables of the script that starts it. Hand over what it needs with `with`, and read it from `given`.
A script that is wrong fails at once: the call says so, and nothing stays.

## See it, end it, start it again

| Call | What it does |
|---|---|
| `routines.list()`, or the `routines` tool | Everything that goes on by itself: who began it, since when, its state, its last error, what it owns in the world, what it uses. From any session. |
| `routines.stop("name")`, or `routines` with `stop` | Ends it, whoever began it. Its people, cars, things, marks and jobs go with it. `{ keep: true }` leaves them. |
| `routines.stop()`, or `routines` with `stop: "all"` | Ends everything that stays. |
| `routines.again("name")` | Starts anew what was stopped, switched off or lost, or what stayed in the last game. A mission begins at its first stage. |

**In the game: hold Backspace for three seconds.** That ends everything that stays. The game says so when something begins to stay.

Stopping does not put back the weather, the time, money or a change to something that was there before. For those, give the script an
`undo`: `routines.start(name, code, { stay: true, undo: async () => { ... } })`. A reward or a purchase can land in the save.

## What survives what

| What ends | A script or mission with `stay` | A rule with `stay` | Without `stay` |
|---|---|---|---|
| The chat or the agent | goes on | goes on | ends; a rule goes on in the game, two hours at most |
| The MCP server, also killed with everything below it | goes on | goes on | the same |
| The plugins are loaded again (Insert) | a mission is switched off; a script begins anew, and what it had made is taken away first | goes on | ends |
| The resident program is killed | ends; what it made stays behind. `routines.list()` calls it `lost` | ends by itself within two minutes, and puts back what `onStop` says | nothing changes |
| The game ends or crashes | ends | ends | ends |

One case is not covered: an MCP client that puts its servers in a closed Windows job object ends every program they started, this one too.

## How it works

The first call with `stay` starts one small Node program for that game, `mcp/resident/resident.mjs`. It listens on a pipe named after the
game process. Windows gives a pipe name to one program, so there is never a second one, also when two agents ask at the same moment. Two
games each have their own. It looks once a second whether the game process is there, and ends when it is gone.

- **A script or a mission** has a language thread and a connection of its own, with a name (`stay:...`). So one that hangs takes nobody
  with it, and the addon knows what it made.
- **A rule** runs in the addon. The resident renews it every second for two minutes at a time.

## Whose it is

Somebody else's script does not take away what a staying thing made: `entity.delete()` is refused and says whose it is, `world.clear()`
leaves it and counts it in `keptStays`, `game.stopJob()` without a name leaves its jobs. `entity.delete({ force: true })` deletes it all the
same. A new session is told in its first script what is there. This holds for deleting and stopping. Moving or changing such a car is not
refused, and neither is a native that deletes (`DELETE_ENTITY`).

## Limits

| | Limit | Then |
|---|---|---|
| Scripts and missions at once | 6 | the next is refused, with the names of those that stay |
| Rules | those of the addon: 24 jobs at once, all clients together | refused |
| Failures of a script | 3 in ten minutes | switched off. Between the tries what it made is taken away |
| A mission that breaks, a rule whose call fails | 1 | switched off |
| Memory of one | 512 MB of JavaScript | switched off |
| Processor time of one | a quarter of a core for 30 seconds | switched off |
| A loop that never waits | about 15 seconds | switched off |

Switched off means: what it made is taken away, the game shows a line, `routines.list()` gives the reason, and `Auteur.journal` has it too.

After a crash of the game, a script or mission that had a request under way at that moment, and a rule that calls the native the game
stopped in, stay off in the next game. So does anything that was running in two crashes. What only waited is not blamed.

## What it costs

| | Memory | Processor, of one core | Requests to the game |
|---|---|---|---|
| The program itself, with or without rules | 62 MB | 0 to 0.2% | 1 a second |
| Each script that mostly waits | 80 to 200 MB | 0% | 0.2 a second |
| Each mission | 100 to 200 MB | 0.3 to 1.5% | 6 a second |
| A mission, a script and a rule together | 440 to 500 MB | 0.2 to 2.8% | 7 a second |

Measured in the simulator on a busy computer. A thread is at the high end when it has loaded the data about models. Ten rules cost no
more than one that can be measured, in memory or in the time of a frame.
In the game (one run, December 29) a mission, a script and a rule together took 476 MB and 0.7% of a core, and the frame stayed at 33 ms.

## After a restart of the game

Nothing begins again by itself. What stayed is on file (`mcp/data/stays/`, one file for each game), and `routines.list()` shows it as
`saved`. `routines.again()` starts it.

A player who wants it every time says so once: `setup.prefer({ stays: "every game" })`. Then the first agent that meets a new game brings
it back, and the game shows a line with the names. `setup.prefer({ stays: "this game" })` turns it off. Without an agent nothing starts,
because the addon does not start the resident yet. What names a car or a person of the old game cannot begin again, and says so.

## Checks

`node tools/test.mjs resident` plays all of this in the simulator: two agents at once, a killed server, a killed resident, a game that
ends, a crash, and four scripts that do harm. `node tools/check/check-resident.mjs` does it in a running test game.
