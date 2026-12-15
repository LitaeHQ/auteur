# The tools and the language

## What the agent gets

| Tool | |
|---|---|
| `help` | Reads a goal in the user's words: a plan, file-backed queries with their answer, matching calls and examples. Without a goal, the whole language reference. |
| `run` | Run a GTA-language script: look up, act, wait for the outcome, check, in one call. `background` keeps one running. |
| `find` | One search over everything by words (`vehicle`, `weapon`, `ped`, `place`, `clothing`, `animation`, `blip`, `object`, `api`, `native`, `example`, `script`, `clip`, `wiki`). |
| `status` | Whether the game is reachable, the player, a summary of what is nearby, jobs, routines, the last-crash marker. |
| `capabilities` | What the running addon provides on this game build (`available`, `level`, build compatibility, reasons). |
| `inspect` | An entity, the player, a group, the ledger, MetaPed components, appearance policies, activities, active operations. |
| `probe` | Plan and run bounded, guarded, audited capability experiments. |
| `record` | Start, inspect or stop an operation and ViceHook trace capture. |
| `screenshot`, `wiki`, `routines` | A picture of the game, the local wiki mirror, background scripts. |

## The language, in short

`help` with no goal prints every entry with examples and evidence; `mcp/lang/api.mjs` is the reference it is built
from.

- `me`, `entity(handle)`: the player and handle-addressed entities (`.info()`, `.move()`, `.face()`, `.hold()`, `.release()`, `.heal()`, `.strip()`, `.equip()`, `.probe()`, `.looks()`, `.wearLook()`, `.body()`, `.setBody()`, `.parts()`, `.fit()`, `.applyPreset()`, `.paint()`, `.attachTo()`, `.detach()`, `.delete()`, `.$.ANY_NATIVE(...)`).
- `Group`, `group()`, `scene`: groups of actors (`spawn.peds(model, count, { formation: "line"|"grid"|"circle"|"arc", spacing, facing, hold })`, `.layout()`, `.hold()`, `.face()`, `.strip()`, `.scenario()`, `.delete()`) and named scenes.
- `metaped`, `looks`, `wardrobe`: MetaPed inspection, probing, equipping, removal, batched `strip`, `restore` and per-ped policies; the Looks of a model; the player's clothing by piece.
- `cam`: a camera director with an exclusive lease (`acquire`, `lookAt`, `closeup`, `status`, `release`): it never moves the player and restores on error or disconnect.
- `anim`, `scripts`, `trace`: scenarios and scenario points, animation dictionaries, AnimScene state, script threads and type reflection, the game's decompiled scripts (`scripts.search/source/callers`), trace recording.
- `hooks`, `mem`: record or override what the game's scripts call (`hooks.watch`), and guarded memory reads and pattern scans.
- `world`: `scan()` with explicit `.coverage`, `pools()`, `ground()`, `scenarios()`, `blips.add/update/remove`, `explode()`.
- `game.when()`, `game.rules()`, `game.capabilities()`, `game.stats()`, `game.evidence()`, `game.operations()`: bounded reactive rules and runtime introspection.
- `spawn.vehicle()`, `spawn.ped()`, `spawn.peds()`, `spawn.bodyguard()`, `spawn.model()`.
- `me.goto(place)`, `me.teleport([x, y])` (ground-aware, with fall-through detection and rollback), `me.where()`, `me.give(weapon)`, `me.enter(vehicle, seat)`, `me.switchTo(protagonist)`.
- `until.any()`, `cond.*`, `game.every()`, `game.hud()`, `facts.*`, `wiki.*`, `native.*`, `check`, `expect`, `shot`.

Try it without an agent:

```powershell
node tools\gta-run.mjs "return await facts.query('vehicle', { where: { class: 'motorcycle' }, sort: '-topSpeedKmh', select: ['topSpeedKmh', 'price'], limit: 3 })"
node tools\mcp-call.mjs help '{\"goal\":\"cheapest sports car with good handling\"}'
```

## What makes it general

The catalog and field table supply the names. The addon understands operations.

- **The game describes itself.** `facts.query(kind, { where, sort, select, near, group })` is one query over
  everything known: vehicles with the game's own figures from its files, weapons, clothing, places, interiors with
  positions, named areas, radio stations, weather types, every native. `facts.schema(kind)` says which fields
  exist, their units and where each figure comes from. Size and seat slots use cached measurements for the connected
  build. Missing observations are reported in the log and in `explain.warnings`. Querying a catalog never loads a
  fleet of models. To request one measurement, use `where: { id: record.id }, select: ["seatSlots"], measure: true`.
- **Words come from the data.** "motorcycle", "electric", "Vice Beach" are recognised because the records hold
  them; "bike" means a motorcycle because the game's own catalog texts use it for that class. `help` turns "the
  cheapest sports car with good handling" into a query and answers it in the same call.
- **Every native is a method.** `car.$.SET_VEHICLE_DOORS_LOCKED(2)`, `ped.task.WANDER_STANDARD(10, 10)`,
  `native.NAME(...)`: all of the build's natives are named and searchable (`native.find`), each with what backs it.
- **Work that belongs in the game happens there.** One request reads everything around the player in one frame
  (`world.scan()`). The game checks conditions (`until.any`) and runs small programs (`game.every`, `game.hud`)
  without repeated round trips. New requests, parked waits and jobs take turns within an 8 ms frame budget.
  Each gets first turn in rotation. Work can slip a frame under load and an individual batch can overrun.
- **Outcomes, not dispatches.** Calls verify themselves where they can (a seat, a teleport, a switch, a spawn) and
  throw with the reason when the game did not go along. `check("label", fn)` puts each outcome in the result as
  passed or failed. A name that fits several places is an error that lists them, never a silent pick.
- **It learns from use.**
  - A native that ran is remembered as evidence; one that faulted too.
  - The addon marks which native the game is inside (`Auteur.now`, a memory-mapped file). If the game dies or
    hangs there, the next session can refuse the named native for that build.
  - `tools/verify.mjs` records calls completed in passing checks. Help reads verification for the connected build.
    An entry can cover several methods. One successful check does not exercise all of them.

  All of that is kept on the machine it happened on (`mcp/data/`): none of it is in git and nothing is sent
  anywhere.
