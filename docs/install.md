# Install Auteur, the GTA 6 MCP server for Windows

Auteur uses a local Node.js process over MCP stdio. Live control is for GTA VI offline Story Mode.
Check the [tested game build](status.md) before building the ViceHook add-on.

## Requirements

- Your own copy of the game, with [ViceHook](https://github.com/0x000NULL/vicehook) (0.11.0 or newer under larp) installed in its `mods` folder.
- Windows, Visual Studio or the Build Tools with "Desktop development with C++", git, PowerShell 7.
- Node 22 or newer (the wiki mirror uses `node:sqlite`). There is no `npm install`.

## Install

```powershell
git clone --recurse-submodules https://github.com/LitaeHQ/auteur.git
cd auteur
pwsh tools\sync.ps1                       # finds the game while it runs; or: -GameDir C:\Path\To\Game
node mcp\knowledge\build.mjs --all        # the wiki mirror (resumable), game data, facts
```

In a clone made without `--recurse-submodules`: `git submodule update --init`.

`sync.ps1` builds `Auteur.asi`, copies it into the folder that holds `ViceHook.dll` and asks a running game to
reload its plugins. Nothing else in the game's folder is touched. It also builds the capture helper
(`capture\build.bat`), the small program behind fast pictures, contact sheets, clips and sound of the game window.
If that build fails, stills fall back to a slower path and there are no clips or sound; the install goes on.

`build.mjs --all` downloads the public data the knowledge base is built from (see [knowledge.md](knowledge.md)) into
ignored folders. `--facts` rebuilds the records only, `--wiki` the wiki mirror only. `--assets` reads the game's own
asset files (interiors, entrances, floors, model materials) with vicerpf and then rebuilds the records: it is not part
of `--all` because its first run takes about 45 minutes.

## Connect an AI agent

Auteur works with any agent that supports local MCP servers over stdio. In your
client’s MCP settings, name the server `auteur`, set the command to `node` and pass
the absolute path to `mcp\server.mjs` as its only argument.

For Codex, Claude Code or Gemini CLI, you can register the server from the clone root
with one of these PowerShell commands. PowerShell expands
`$PWD` to an absolute path, so the server can start from another directory.

```powershell
claude mcp add auteur -- node "$PWD\mcp\server.mjs"
codex mcp add auteur -- node "$PWD\mcp\server.mjs"
gemini mcp add auteur node "$PWD\mcp\server.mjs"
```

Start a new session after registration or tool changes. Check that the client lists
`auteur`, then [try a first prompt](examples.md). If the client cannot find Auteur,
run `node tools\mcp-call.mjs --init` from the clone root. A tool list confirms the
server can start independently of the client. Use `status` to check the game connection.

## Configuration

Nothing has to be configured by hand. What a machine can set:

| Setting | What |
|---|---|
| `auteur.local.json` | `{ "gameDir": "..." }`: the folder with the game's `mods` folder in it. Written by `sync.ps1` on its first run; [`auteur.local.example.json`](../auteur.local.example.json) shows the format. Optionally `"crashLog"`: the launcher's crash log, when it is not where `status` looks for it. Not in git. |
| `AUTEUR_PIPE` | Another pipe name than `\\.\pipe\auteur` (the simulator uses one, so it can run beside the game). |
| `AUTEUR_DATA` | Another folder for `mcp/data` (what the running game taught, per game build; kept extensions and state). |
| `AUTEUR_SCRIPTS_DIR`, `AUTEUR_SCRIPTS_CACHE_MB` | Where the decompiled scripts are, and how much of their text to keep in memory (64 MB). |
| `AUTEUR_NATIVES` | Another natives database than the one in `upstream/vicehook/data`. |
| `AUTEUR_CRASH_LOG` | The launcher's crash log, read by `status` when a game process ended. |
| `AUTEUR_GAME_DIR` | The folder with the game's own files (its `.rpf` archives) for `build.mjs --assets`. `"gameFiles"` in `auteur.local.json` says the same. There is no default. |
| `AUTEUR_SLOT` | A name that gives builds and the simulator folders and a pipe of their own (see [testing.md](testing.md)). |
| `VICEHOOK_SDK` | Another ViceHook SDK than the submodule's (`upstream/vicehook/sdk`), for `addon\build.bat`. |

## Updating

After updating Auteur or ViceHook, run `pwsh tools\sync.ps1` again. With ViceHook 0.3.3 or later, sync asks
the running addon to clean up on its last script frame and checks for a new instance in the same process.
It leaves `ViceConsole.run` alone. If the pipe is unavailable, use Insert or restart the game.
Names and ids persist across reloads in `Auteur.ledger`.

After a game update: delete `mcp\knowledge\raw\vi-data` and run `node mcp\knowledge\build.mjs --facts` to fetch the
new build's data. The live bridge requires a native database whose `build.pe_timestamp` matches the game.
It checks `AUTEUR_NATIVES`, then `natives-<build>.json` in `mcp/data` and `upstream/vicehook/data`.
What the game taught (`mcp\data`) starts empty for the new build by itself. The addon's engine
adapters are tied to one game build (`addon/src/engine/builds/`): on another build they report themselves
unavailable until that build's addresses and signatures are added.

## Uninstall

```powershell
pwsh tools\sync.ps1 -RemoveAddon
```

This takes `Auteur.asi` out. The addon's files beside `ViceHook.dll` (`Auteur.journal`, `Auteur.now`,
`Auteur.refused`, `Auteur.ledger`) stay; delete them by hand if you want them gone.
