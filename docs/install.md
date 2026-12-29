# Install Auteur, the GTA 6 MCP server for Windows

Auteur has three parts, and the steps below set up all of them: an addon in the game (`Auteur.asi`), a small capture program for pictures
and sound, and a server that your agent starts by itself (Node.js, MCP over stdio). All three run on your computer.

## What you need

- Windows 10 (2004 or newer) or 11, 64-bit. Its N editions also need Microsoft's free Media Feature Pack, for pictures and clips.
- Your own copy of the game, in the [build Auteur is made for](status.md): GTA VI Xbox Series 1.0.2.1.
- [ViceHook](https://github.com/0x000NULL/vicehook#install) 0.32.0 or newer in the game's `mods` folder. Follow its own guide and start the
  game once with it. (0.29.2 was used until December 24; it lacks `brakeBias` in `vehicle.handling`.) (With ViceHook 0.11.0 to 0.29.1 the addon runs, but handling, police, HUD, sound, story, outfits and more answer
  `unsupported`.)
- [Node.js](https://nodejs.org) 22.13 or newer. There is no `npm install`.
- About 300 MB of disk space, most of it for the data the second step downloads.

That is all for a release: no Visual Studio, no git, no PowerShell 7, no Visual C++ runtime. To build Auteur yourself you
also need git and Visual Studio or the Build Tools with "Desktop development with C++".

## Install

### From a release

1. **Unpack** `auteur-<version>-win64.zip` into a folder that can stay where it is: your agent starts Auteur from there. To
   check the download first, compare `Get-FileHash auteur-<version>-win64.zip` with the `.sha256` file beside it.
2. **Start the game,** so that its folder is found, or have the folder at hand: the one with the `mods` folder in it.
3. **Open a terminal in the unpacked folder,** the one with `README.md`. In Windows 11: right-click the folder, *Open in Terminal*.
   Then run these lines, one after the other:

```powershell
powershell -ExecutionPolicy Bypass -File tools\sync.ps1
node mcp\knowledge\build.mjs --all
node tools\mcp-call.mjs --init
```

If the game isn't running, add `-GameDir "C:\Path\To\Game"` to the first line. `-ExecutionPolicy Bypass` is for that one
run: without it Windows refuses scripts that came out of a downloaded zip.

What you should see:

| Line | What it does | It ends with |
|---|---|---|
| 1 | Checks the two ready-made programs in `prebuilt\` against their sums. Then it copies `Auteur.asi` beside `ViceHook.dll`, and the capture program into `capture\build\`. | `Installed Auteur.asi.`, `Capture helper ready.` and `Still to do:` with what is left, at first the download of line 2. In between it says when the game takes up the addon. If it says `Live reload unconfirmed`, press Insert in the game or start the game again. |
| 2 | Downloads what `facts`, `find` and `wiki` answer from. About four minutes. Run it again if it stops: it goes on where it was. | A list of `problems` that name files under `raw/game` and `data/arrivals`. That is normal. They come from your own game files and are [optional](#optional-more-from-your-own-game-files). |
| 3 | Starts the server the way an agent does. | A line of tools: `help, run, find, status, …` |

Without line 2 Auteur starts and controls the game, but finds no vehicle, place or person by name.

4. **[Connect your agent](#connect-an-ai-agent).**

### From source

```powershell
git clone --recurse-submodules https://github.com/LitaeHQ/auteur.git
cd auteur
powershell -ExecutionPolicy Bypass -File tools\sync.ps1    # finds the game while it runs; or: -GameDir "C:\Path\To\Game"
node mcp\knowledge\build.mjs --all                        # the wiki mirror (resumable), game data, facts
node tools\mcp-call.mjs --init                            # lists the tools
```

In a clone made without `--recurse-submodules`: `git submodule update --init`.

In a clone, `sync.ps1` builds `Auteur.asi`, copies it into the folder that holds `ViceHook.dll` and asks a running game to
reload its plugins. Nothing else in the game's folder is touched. It also builds the capture helper
(`capture\build.bat`), the small program behind fast pictures, contact sheets, clips and sound of the game window.
If that build fails, stills fall back to a slower path and there are no clips or sound; the install goes on.

### Optional: more from your own game files

This works the same for a release and a clone. Skip it at first: the call that needs one of these says so.

It takes [vicerpf](https://github.com/0x000NULL/vicerpf) 0.8 or newer, a program that reads the game's archives. Unpack its Windows release into
`tools\ext\vicerpf\`; the newest version found there is used. The game's files are found through the Tequila launcher's
settings, or name the folder with `levels.rpf` in `auteur.local.json`: `"gameFiles": "D:/Games/GTA6"`.

With vicerpf there, pictures and shapes of your own work at once (`entity.setPicture`, `picture.hang`, `mesh.spawn`), and so does another color with the
grain kept (`entity.color`). The rest takes a line or three each. Run it again after a game update:

| Line | Time | What it is for |
|---|---|---|
| `node tools\data\extract-material-names.mjs` | seconds | A color on a prop, a building piece or a person (`entity.setMaterial({ color })`). It tells a car's paint and printed labels from plain surfaces. Without it such a color is refused. |
| `node tools\data\extract-venues.mjs` | under a minute | What goes on in bars, shops and other venues (`world.venue`, `world.venues`). |
| `node tools\data\ped-kits.mjs`, then `node tools\data\extract-assets.mjs catalogue`, then `node tools\data\look-parts.mjs` | the last one about 30 seconds | Finding people and clothes by color, print and length ([outfits](look-parts.md)). The first line also needs OpenRage in `tools\ext\openrage\`; skip it when `mcp\knowledge\data` already has a `peds-catalogue-….tsv`. |
| `node mcp\knowledge\build.mjs --assets` | about 45 minutes, once | Entrances, floors, rooms, and where every building and prop stands. |

The names and maps they write come from the game, so no release holds them.

`build.mjs` can also do one part alone: `--facts` rebuilds the records, `--wiki` the wiki mirror. [knowledge.md](knowledge.md) says where
everything comes from.

## Connect an AI agent

Auteur works with any agent that supports local MCP servers over stdio. In your
client’s MCP settings, name the server `auteur`, set the command to `node` and pass
the absolute path to `mcp\server.mjs` as its only argument.

For Codex, Claude Code or Gemini CLI, you can register the server from the unpacked or cloned folder
with one of these PowerShell commands. PowerShell expands
`$PWD` to an absolute path, so the server can start from another directory.

```powershell
claude mcp add auteur -- node "$PWD\mcp\server.mjs"
codex mcp add auteur -- node "$PWD\mcp\server.mjs"
gemini mcp add auteur node "$PWD\mcp\server.mjs"
```

Start a new session after registration or tool changes. Check that the client lists
`auteur`, then [try a first prompt](examples.md). If the client cannot find Auteur,
run `node tools\mcp-call.mjs --init` in Auteur's folder. A tool list confirms the
server can start independently of the client. Use `status` to check the game connection.

## Configuration

Nothing has to be set by hand. What you can set, in the file or as environment variables of the server:

| Setting | What |
|---|---|
| `auteur.local.json` | `{ "gameDir": "..." }`: the folder with the game's `mods` folder in it. Written by `sync.ps1` on its first run; [`auteur.local.example.json`](../auteur.local.example.json) shows the format. Optionally `"crashLog"`: the launcher's crash log, when it is not where `status` looks for it. Not in git. |
| `auteur.setup.json` | How you start the game, and your agent's notes about the launcher ([how your agent starts the game](setup.md)). Written by the agent after asking you. Not in git. |
| `AUTEUR_SETUP` | Another folder in which the server looks for these two files. |
| `AUTEUR_PIPE` | Another pipe name than `\\.\pipe\auteur` (the simulator uses one, so it can run beside the game). |
| `AUTEUR_DATA` | Another folder for `mcp/data` (what the running game taught, per game build; kept extensions and state). |
| `AUTEUR_SCRIPTS_DIR`, `AUTEUR_SCRIPTS_CACHE_MB` | Where the decompiled scripts are, and how much of their text to keep in memory (64 MB). |
| `AUTEUR_SILENT` | `on` in the game's environment: nobody hears the game, and recordings have its sound all the same ([testing.md](testing.md)). Set before the game starts. |
| `AUTEUR_NATIVES` | Another natives database than the one in `upstream/vicehook/data`. |
| `AUTEUR_CRASH_LOG` | The launcher's crash log, read by `status` when a game process ended. |
| `AUTEUR_GAME_DIR` | The folder with the game's own files (its `.rpf` archives) for `build.mjs --assets`. `"gameFiles"` in `auteur.local.json` says the same. There is no default. |
| `AUTEUR_SLOT` | A name that gives builds and the simulator folders and a pipe of their own (see [testing.md](testing.md)). |
| `VICEHOOK_SDK` | Another ViceHook SDK than the submodule's (`upstream/vicehook/sdk`), for `addon\build.bat`. |

## Updating

With a release: unpack the new one over the old folder, or into a new folder and register that one with your agent. Then,
and after an update of ViceHook, run `sync.ps1` again as above. It replaces the older `Auteur.asi`; end the agent
sessions that use Auteur afterwards, so that they start with the new version.

If the game runs, sync asks the addon to clean up and reload, and says whether a new one answered. If none did, press Insert in the game or
start the game again. Names and ids you gave to things stay across a reload.

For newer upstream data run `node mcp\knowledge\build.mjs --refresh`. It fetches every file again and keeps the one that is there when a
download fails or is not whole.

**After a game update** ask your agent to run `await game.adapt()`: it finds what Auteur needs in the new build and gives it to the addon in
the running game, in about half a minute and without a compiler. What it cannot confirm stays off, with the reason. Auteur says by itself when
this is needed, and which was updated: the game, ViceHook or the launcher. [A new build](new-build.md) has the details. No second build has been
tried yet.

## Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File tools\sync.ps1 -RemoveAddon
```

This takes `Auteur.asi` out, also when ViceHook is already gone. The addon's files beside `ViceHook.dll`
(`Auteur.journal`, `Auteur.now`, `Auteur.refused`, `Auteur.ledger`) stay; delete them by hand if you want them gone. Then
take the server out of your agent (`claude mcp remove auteur`, `codex mcp remove auteur`, `gemini mcp remove auteur`) and
delete Auteur's folder. Pictures and clips you made are in it, under `build\captures`: move the ones you want to keep. Some working files
(`auteur-…`) can remain in Windows' temporary folder.

## When something does not work

```powershell
node tools\check-install.mjs
```

It names what is wrong and the next step for each thing, the first one first. It changes nothing and works with the game closed. Your agent
has the same as `setup.check()`, `status` shows it by itself when something is off, and `sync.ps1` ends with it. It looks at Node, the
settings file, the game folder, ViceHook and its version, the addon (missing, another build than this server's, set aside after a crash,
not loaded, older in the game than its file), Windows libraries that are missing, the capture program, the downloaded data and the pipe.

## When the install stops

| It says | Do |
|---|---|
| `running scripts is disabled` or `is not digitally signed` | Use the line above with `-ExecutionPolicy Bypass`. |
| `Where is the game?` | Start the game and run it again, or add `-GameDir`. |
| `No mods\ViceHook.dll under ...` | Install ViceHook into that game first, or name the right folder. |
| `prebuilt\... is missing` or `is not the file the release was made with` | An antivirus took the file away, or the download is damaged. Unpack the release again. Nothing was changed in the game. |
| `could not be changed` | The game has the file open: close it and run the line again. |
| `You may not write to ...` | The game is in a folder your user may not change. Open the terminal as administrator, or give your user that right. |
| `auteur.local.json could not be written` | Auteur itself is in such a folder (Program Files, for example). Move it to one of yours. |
| `holds only a part of Auteur` | The script was started from inside the zip. Unpack all of it first. |
| `ConstrainedLanguage mode only` | The computer's administrator restricts PowerShell. The message says how to copy the two files by hand. |
| `Node.js was not found` or `is too old` | The addon is in. Install Node.js 22.13 or newer, open a new terminal, go on with the second line. |

## Making a release

`pwsh tools\pack-release.ps1` (PowerShell 7, git and the build tools) builds both programs and writes
`build\release\auteur-<version>-win64.zip` and its `.sha256`. It stops when a program needs a library that a clean
Windows doesn't have. `node tools\check\check-release.mjs <zip> --vicehook <ViceHook.dll>` then installs that zip the way a newcomer
does, with no compiler, git or PowerShell 7 to be found, and tries what works without the game.
`node tools\check\check-broken-installs.mjs <zip> --vicehook <ViceHook.dll>` breaks it in the ways computers do (a user who may not write, no
Node, another drive, files an antivirus took, ...) and shows what the installer and the check say. Neither uploads anything.

All of that ran on a computer with the build tools, in new user folders and with everything but Windows and Node hidden. It cannot show a Windows
that lacks a library, an N edition, Windows 10, an antivirus with other rules, or a PowerShell locked down by a company.
