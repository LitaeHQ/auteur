# Installing

## Requirements

- Your own copy of the game, with [ViceHook](https://github.com/ACDevkit/vicehook) installed in its `mods` folder.
- Windows, Visual Studio or the Build Tools with "Desktop development with C++", git, PowerShell 7.
- Node 22 or newer (the wiki mirror uses `node:sqlite`). There is no `npm install`.

## Install

```powershell
git clone --recurse-submodules <this repository>
cd <the clone>
pwsh tools\sync.ps1                       # finds the game while it runs; or: -GameDir C:\Path\To\Game
node mcp\knowledge\build.mjs --all        # the wiki mirror (resumable), game data, facts
```

In a clone made without `--recurse-submodules`: `git submodule update --init`.

`sync.ps1` builds `Auteur.asi`, copies it into the folder that holds `ViceHook.dll` and asks a running game to
reload its plugins. Nothing else in the game folder is touched.

`build.mjs --all` downloads the public data the knowledge base is built from (see [knowledge.md](knowledge.md)) into
ignored folders. `--facts` rebuilds the records only, `--wiki` the wiki mirror only.

## Register it with an agent

```powershell
claude mcp add auteur -- node C:\path\to\this\repository\mcp\server.mjs
codex mcp add auteur -- node C:\path\to\this\repository\mcp\server.mjs
```

A session started before a change to the tools keeps the old ones: start a new one.

## Configuration

Nothing has to be configured by hand. What a machine can set:

| Setting | What |
|---|---|
| `auteur.local.json` | `{ "gameDir": "..." }`: the folder with the game's `mods` folder in it. Written by `sync.ps1` on its first run; [`auteur.local.example.json`](../auteur.local.example.json) shows the format. Not in git. |
| `AUTEUR_PIPE` | Another pipe name than `\\.\pipe\auteur` (the simulator uses one, so it can run beside the game). |
| `AUTEUR_DATA` | Another folder for `mcp/data` (what the running game taught, per game build). |
| `AUTEUR_SCRIPTS_DIR`, `AUTEUR_SCRIPTS_CACHE_MB` | Where the decompiled scripts are, and how much of their text to keep in memory (64 MB). |
| `AUTEUR_NATIVES` | Another natives database than the one in `upstream/vicehook/data`. |
| `VICEHOOK_SDK` | Another ViceHook SDK than the submodule's (`upstream/vicehook/sdk`), for `addon\build.bat`. |

## Updating

After pulling a new version, or after ViceHook was updated: run `pwsh tools\sync.ps1` again.

After a game update: delete `mcp\knowledge\raw\vi-data` and run `node mcp\knowledge\build.mjs --facts` to fetch the
new build's data. What the game taught (`mcp\data`) starts empty for the new build by itself. The addon's engine
adapters are tied to one game build (`addon/src/engine/builds/`): on another build they report themselves
unavailable until that build's addresses and signatures are added.

## Uninstall

```powershell
pwsh tools\sync.ps1 -RemoveAddon
```
