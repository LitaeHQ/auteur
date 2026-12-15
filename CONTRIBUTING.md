# Contributing to Auteur

Auteur is two halves that speak one protocol: a C++17 addon inside the game (`addon/`) and a Node MCP server
(`mcp/`). [docs/](docs/) describes both. This file is about working on them.

## Setup

[docs/install.md](docs/install.md) has the requirements. To build without the game:

```powershell
git clone --recurse-submodules <this repository>
cd <the clone>
cmd /c addon\build.bat                    # addon\build\Auteur.asi
```

With the game, `pwsh tools\sync.ps1` builds and installs the addon and `node mcp\knowledge\build.mjs --all` builds
the knowledge base. Both write only to ignored folders and to the game's own `mods` folder.

## Layout

| Folder | What |
|---|---|
| `addon/` | `Auteur.asi`: the in-game half (C++17, no dependencies). `build.bat` builds it. |
| `mcp/` | The MCP server (plain Node, no dependencies, no build step). |
| `mcp/lang/` | The GTA language. `api.mjs` is its reference, `engine.mjs` implements it, `assist.mjs` is what `help`, `find` and `status` answer with, `learned.mjs` and `observed.mjs` keep what the game taught. Scripts run in their own thread. |
| `mcp/knowledge/` | The knowledge base: `build.mjs` builds it, `index.mjs` is the runtime, `fields.mjs` describes every field once. Its `raw/` and `data/` folders are local. |
| `mcp/guide/recipes/` | Written example scripts. |
| `tools/` | Install (`sync.ps1`), the checks (`verify*.mjs`, `replay.mjs`, `bench.mjs`), the simulator (`sim/`), and terminal helpers (`gta-run.mjs`, `mcp-call.mjs`). |
| `upstream/vicehook` | ViceHook's source (a git submodule), a read-only reference. |
| `branding/` | The wordmark. |

## What is in git and what stays on your machine

In git: source, written recipes, documentation, the upstream submodule as a pinned commit.

Never in git, and `.gitignore` is set up so that a plain `git add -A` keeps it that way:

| Kept local | Why |
|---|---|
| `auteur.local.json`, `.local/` | This machine's paths and private notes. `auteur.local.example.json` is the shared template. |
| `build/`, `addon/build/`, `*.asi`, `*.dll`, `*.exe`, `*.lib`, `*.obj`, `*.pdb` | Build output. |
| `mcp/knowledge/raw/`, `mcp/knowledge/data/` | Game data dumps, the wiki mirror, decompiled game scripts, clip and ped catalogues. They are Rockstar's, the wiki's contributors' or unlicensed third parties': not ours to redistribute. |
| `mcp/data/` | What one machine's game reported, per game build. |
| `auteur-shot-*.jpg`, `live-validation-*.json` | Screenshots of the game and reports of runs against it. |
| `tools/ext/` | Downloaded third-party binaries. |
| `tools/bench/*.json` | Benchmark reports. |

Before every commit, look at what you are about to add (`git status`, `git diff --cached --stat`). Reasons to stop:

- a path of yours (`C:\Users\...`, your game folder), a name, an address or a token;
- anything taken from the game: files, dumps, decompiled scripts, screenshots, long tables of game data;
- a binary. The wordmark in `branding/` is the only one;
- text or code copied from a source whose license you cannot name.

## Upstream

`upstream/vicehook` is a git submodule: a read-only reference, pinned to a commit. Do not edit it in place and do
not copy its files into this repository. To move the pin, check out the wanted commit inside the submodule and
commit the changed pointer here, on its own, saying which upstream version it is. `addon/ViceHook.def` lists the
exports its SDK header declares: it changes together with the pin.

Anything adapted from somewhere else gets a line in the file saying from where and under which license, and an
entry in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Those lines stay with the code they describe.

## Checks

[docs/testing.md](docs/testing.md) lists them. Run what your change touches, and say in the pull request which
ones you ran and against what (simulator, or the game and its build number).

## Conventions

- **The language is the interface.** A new call is an entry in `mcp/lang/api.mjs` (signature, summary, example), an
  implementation in `mcp/lang/engine.mjs`, and a check in `tools/verify.mjs`. `help` and the coverage check are
  built from the entry.
- **Outcomes, not dispatches.** A call verifies what it did where it can, and throws with the reason and what to
  use instead when the game did not go along. `unsupported` is an answer; a call that pretends is a bug.
- **Engine internals are tied to a game build.** Addresses and first-byte signatures live in
  `addon/src/engine/builds/`. Nothing runs unless the build and the signature match, and every read of game memory
  and every game call sits inside the guarded boundary in `addon/src/engine/guarded.cpp`. Say where an address or
  layout comes from.
- **The wire names stay.** The server name `auteur`, the pipe `\\.\pipe\auteur`, the `AUTEUR_*` variables and the
  protocol number are what installed addons and MCP configurations depend on. Changing one is a protocol change:
  raise the protocol number and keep the old one answering.
- **No dependencies.** The addon links only ViceHook and the Windows SDK. The server and tools are plain Node.
- **Story mode, offline.** Nothing here is for multiplayer or for getting around another party's protections.
- Line endings are set by `.gitattributes` (LF; CRLF for `.bat`). Comments say why, in plain sentences.

## Commits and pull requests

One change per commit, with a message that says what changed and why. Open a pull request against `main`; describe
what an agent or a player can do now that they could not before, the checks you ran, and anything you could not
check.

## License of contributions

The project has no license yet (see the README). Until it has one, open an issue before sending substantial work,
so the terms your contribution is offered under are agreed first.
