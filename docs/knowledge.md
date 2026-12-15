# Where the data comes from

This repository holds no game files, no game data dumps and no wiki text. Everything below is fetched or generated
on your machine by `node mcp\knowledge\build.mjs` and the tools, into folders git ignores.

| What | From | Kept |
|---|---|---|
| Vehicle and ped models, classes, years, animation dictionaries | [DurtyFree/gta-vi-data-dumps](https://github.com/DurtyFree/gta-vi-data-dumps) | `mcp/knowledge/raw` |
| Vehicle handling and performance, the item catalog (weapons, clothing, prices), ped kits, scenarios, blips, interiors, areas, map places, objects, radio, weather | The game's files as dumped by [ragetools/vi-data](https://github.com/ragetools/vi-data) | `mcp/knowledge/raw/vi-data` |
| Names for every native, parameter names, descriptions | ViceHook's NativeDB (ScriptHook VI, CC BY 4.0), then [ragetools/vi-natives](https://github.com/ragetools/vi-natives) for the ones it leaves unnamed | `mcp/knowledge/raw/vi-natives` |
| Articles | [gta.wiki](https://gta.wiki) (CC BY-NC-SA 3.0) | `mcp/knowledge/raw/wiki`, `data/wiki.sqlite` |
| The game's scripts, decompiled; animation clip names | Your own copy of the game, with OpenRage and vicerpf (downloaded to `tools/ext/`) | `mcp/knowledge/data/scripts-<build>/`, `clips-<build>.*` |
| A model's size and seat slots | The running game, one explicitly requested model at a time | `mcp/data/observed-<build>.json` |

The two ragetools repositories state no license. Their files, like everything derived from the game, stay on your
machine: don't redistribute them. Without the script and clip folders, `scripts.*` and `anim.clips` answer that
nothing is indexed.

## What the records are

`mcp/knowledge/facts.mjs` builds one list of records (`mcp/knowledge/data/facts.json`): `vehicle`, `ped`, `weapon`,
`clothing`, `animation` (scenarios), `blip`, and through `mcp/knowledge/sources.mjs` `weapontype`, `interior`,
`area`, `place`, `object`, `radio` and `weather`. `mcp/knowledge/fields.mjs` describes every field once: its unit,
its source, and the everyday words that mean "order by this". `mcp/knowledge/index.mjs` is the runtime: search,
filter, schema and the goal reading behind `help`.

A ped model the dumps list by hash only is named from the game's kit list; one that neither names is not in the
catalog (it can still be spawned by its model name). Clothing and weapons are the game's own catalog items, under
the item ids the engine's calls take; the catalog gives clothing no readable category.

## What the running game teaches

Per game build, in `mcp/data/` (never in git):

- `observed-<build>.json`: measurements asked of the game.
- what ran and what faulted, and natives the game stopped inside (see [language.md](language.md)).
- `verified-<build>.json`: which entries of the language passing checks exercised (`tools/verify.mjs`).

The source dump uses a different build identifier from ViceHook. Status and explained queries warn about this.
File figures can differ from the live game. Observations, learning and verification files bearing another build
are ignored.
