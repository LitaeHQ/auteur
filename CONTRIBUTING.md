# Contributing to Auteur

Auteur is two halves that speak one protocol: a C++17 addon inside the game (`addon/`) and a Node MCP server
(`mcp/`). [docs/](docs/) describes both. This file is about working on them.

## Fix the cause, not the case

This holds for everybody who works on Auteur, people and agents, and goes before every other rule here. A request that went wrong is
evidence of a cause. It is not a list of things to build. Auteur has hundreds of modules already, and every call that serves one
scene makes the right one harder to find for all others.

Before you change anything, find out why it went wrong. Then take the first of these that fits:

1. **It was possible, and the agent did not find it.** Repair how it is found: its name, its words, what `help` answers.
2. **The agent did not know how the game behaves.** Say it once, where every agent that needs it will read it: in the reference entry of
   the call it touches, or in what an agent is told on connecting when it holds for everything.
3. **An answer was wrong, vague or silent.** Repair it for every call that can go wrong in the same way.
4. **The game does it by itself.** Use its own call or data instead of building it again.
5. **A call lacks something that other requests need too.** Extend that call.
6. **None of these.** Only then add a call. It has to serve requests that have nothing in common with the one that brought it up: name
   three of them in the pull request.

Do not add a call or an option for one scene, a word or an exception that only helps the sentence that failed, a number tuned to one take,
or a second way beside one that exists. When you cannot find the cause, write down what you saw and tried, and leave the symptom alone.

An example: twenty people sent after the player stepped aside for each other and ran out of the picture. A call for chases in lanes would
repair that film. The cause is that the agent did not know that people avoid each other on their way, and that belongs in what
`Ped.goTo` says of itself. Then a parade, a queue and a panic go right as well.

Prove it with a new request that has the same cause and other words, not only with the one that failed. A repair that takes code
away is the best kind.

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
| `addon/` | `Auteur.asi`: the in-game half (C++17, no dependencies). `build.bat` builds it. `src/auteur.cpp` is the pipe, native calls, jobs and the frame loop; `src/runtime/` the envelopes, ledger, leases, operations and the op registry; `src/engine/` the engine modules, one file each. |
| `capture/` | The capture helper (`auteur-capture.exe`: pictures, clips and sound of the game window), its own `build.bat`, and `test.mjs`, which checks it against test windows of its own. `mcp/capture.mjs` drives it. |
| `mcp/` | The MCP server (plain Node, no dependencies, no build step). `server.mjs` holds the tools, `instructions.mjs` what an agent is told on connecting, `bridge.mjs` the pipe, `gamefiles.mjs` what is read from the game's folder, `setup.mjs` how the user starts the game. |
| `mcp/lang/` | The GTA language. `api.mjs` is its core reference, `engine.mjs` implements it, `modules.mjs` loads the modules, `card.mjs` prints the language on one screen, `assist.mjs` is what `help`, `find` and `status` answer with, `learned.mjs` and `observed.mjs` keep what the game taught. Scripts run in their own thread. |
| `mcp/lang/modules/` | Language modules: each adds reference entries, calls and checks (see "Adding capability"). |
| `mcp/knowledge/` | The knowledge base: `build.mjs` builds it, `index.mjs` is the runtime, `fields.mjs` describes every field once. Its `raw/` and `data/` folders are local. |
| `mcp/guide/recipes/` | Written example scripts. |
| `tools/` | What is used every day: install (`sync.ps1`), test games (`game.ps1`), the offline tests (`test.mjs`, `preflight.mjs`), and terminal helpers (`gta-run.mjs`, `mcp-call.mjs`, `replay.mjs`). |
| `tools/check/` | Checks in the game or the simulator (`verify*.mjs`, `check-*.mjs`). |
| `tools/data/` | What reads the game's files or surveys the game (`extract-*.mjs`, `mine-*.mjs`, `survey-*.mjs`), and the port to a new game build (`port-*.mjs`). |
| `tools/export/`, `tools/post/` | Exports of scenes, cuts and proofs; work on the pictures, sound and edits that come out. |
| `tools/bench/` | Speed and quality measurements (`bench.mjs`, `bench-perf.mjs`). |
| `tools/tests/`, `tools/sim/` | The offline tests; the simulator. |
| `tools/sim/ext/` | Simulator extensions: natives and per-frame behaviour added without editing `sim.cpp`. |
| `upstream/vicehook` | ViceHook's source (a git submodule), a read-only reference. |
| `branding/` | The wordmark. |

## What is in git and what stays on your machine

In git: source, written recipes, documentation, the upstream submodule as a pinned commit.

Never in git, and `.gitignore` is set up so that a plain `git add -A` keeps it that way:

| Kept local | Why |
|---|---|
| `auteur.local.json`, `auteur.setup.json`, `.local/` | This machine's paths and private notes. `auteur.local.example.json` is the shared template. |
| `build/`, `addon/build/`, `*.asi`, `*.dll`, `*.exe`, `*.lib`, `*.obj`, `*.pdb` | Build output. |
| `mcp/knowledge/raw/`, `mcp/knowledge/data/` | Game data dumps, the wiki mirror, decompiled game scripts, clip and ped catalogues. They are Rockstar's, the wiki's contributors' or unlicensed third parties': not ours to redistribute. |
| `mcp/data/` | What one machine's game reported, per game build. |
| `tools/port/fingerprints.json.gz` | Made from the game's exe by `node tools/data/port-build.mjs <exe> --learn`. |
| `auteur-shot-*.jpg`, `live-validation-*.json` | Screenshots of the game and reports of runs against it. |
| `tools/ext/` | Downloaded third-party binaries. |
| `tools/bench/*.json` | Benchmark reports. |

Before every commit, look at what you are about to add (`git status`, `git diff --cached --stat`). Reasons to stop:

- a path of yours (`C:\Users\...`, your game folder), a name, an address or a token;
- anything taken from the game: files, dumps, decompiled scripts, screenshots, long tables of game data;
- a binary. The pictures in `branding/` and the few small files made for the tests (`tools/tests/pictures/`,
  `tools/tests/fixtures/`) are the only ones;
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

Run the offline tests with `node tools/test.mjs` (add words to run only the files whose name holds one, or
`--shard k/n`) rather than with `node --test tools/tests/*.test.mjs`. It runs the same files. The difference is that all
runs on the computer, from every checkout and every agent, share one number of places: side by side, plain
`node --test` runs start several times more processes than there are processors, and tests then fail on their own time
limits.

A test has to be able to fail for a mistake that no other test reports. A new module needs no test that starts a server to see
that `help` names it, that its checks hold and that its examples run: `tools/tests/modules-offline.test.mjs` does that for every
module in two servers, and has a table of what people ask. Test the module's numbers, refusals and output by calling it directly,
and move a clock on instead of waiting.

## Conventions

- **The language is the interface.** A new call is a reference entry (signature, summary, example), an
  implementation and a check: in a language module (see "Adding capability"), or in `mcp/lang/api.mjs`,
  `mcp/lang/engine.mjs` and `tools/check/verify.mjs` for the core. `help` and the coverage check are built from the entry.
- **The signature is what is held against a script.** `mcp/lang/accepts.mjs` reads what every option takes from it, and refuses a
  wrong value and an option that is not there before the call runs. So write every option, and its kind where the name does not say
  it: `{ seconds = 5, way = "auto" | "live", grip: number, who: ped, then: calls }`. The words for kinds are at the top of that file.
  Do not check kinds again in the call: check there what only the call can know. `options-refused.test.mjs` fails for an option without a kind.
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
- **Respect protections.** Do not bypass another party's protections.
- Line endings are set by `.gitattributes` (LF; CRLF for `.bat`). Comments say why, in plain sentences.

## Adding capability

First see [Fix the cause, not the case](#fix-the-cause-not-the-case): most of what goes wrong needs no new call.

New capability is added in new files. Three extension points keep it out of the shared ones:

| What | Where | How |
|---|---|---|
| An operation of the addon | a new `.cpp` in `addon/src/engine/` or `addon/src/runtime/` | Declare a static `OpModule` (see `runtime.h`): provider name, an availability check, the operations, and optional per-frame, disconnect and shutdown hooks. `build.bat` compiles every `.cpp` in those folders; the operations appear in `capabilities` and `describe` by themselves. |
| A call of the language | a new `.mjs` in `mcp/lang/modules/` | Export `api` (reference entries; one with the name of an existing entry replaces it), `install(ctx)` (new globals, or members added to or replacing those of a namespace or entity class) and `checks` (scripts for `tools/check/verify.mjs`, with `in: ['sim']` or `in: ['game']` where they can only run there, and `changes: true` when they move or spawn things). `mcp/lang/modules.mjs` describes `ctx`. |
| A native or behaviour of the simulator | a new `.inc` in `tools/sim/ext/` | `SIM_NATIVE(NAME) { ... }` and `SIM_FRAME(name) { ... }` (see `sim.cpp`). `gen.mjs` picks the names up. |

`help` finds a new call, a shorter way of one and the methods of what it gives back by their names without anything written for it:
`mcp/lang/callables.mjs` reads them from the program. It follows plain `return { stop, pause() {} }`, variables, helpers and classes, and
not members put together under computed names. What a call does is found by its tags and the first sentence of its text.

Rules that go with them:

- A native id used by a module is declared in that module's file as
  `constexpr uint64_t kNatSetEntityAlpha = 0xE2618458F20896D4ull;  // SET_ENTITY_ALPHA`. `tools/check/verify-build.mjs`
  checks that the id exists in the build and, where the database names it, that the comment says the same name.
- `verified` means every effect the operation promises was read back from the game, at least one frame after it was
  asked for. An operation that only sent something answers `dispatched`; one that confirmed part of it answers
  `partial` and says which part. An effect the game applies on a later frame is answered through `settleLater`
  (the pipe holds the request for that many frames, then the check runs); work that takes many frames runs as an
  `AsyncOp` (`operationStart`, ended with `finishOperation`, which ends a `dispatched` envelope as `partial`). Mark
  such an operation `mayPark`. `addon/src/engine/weapons.cpp` and `world.cpp` show the pattern.
- An answer says what limited it: a radius or count that was clamped, a fallback that was taken, entities left out.
- Angles are degrees and distances metres at every boundary an agent sees; the conversion to what a native wants
  happens once, beside the call. Say the unit, the axis order and the frame of reference in the reference entry.
- **What the game does by itself is a fact of its own.** People swerve round each other, a driver's hands stay on the wheel: such a
  thing goes into `knows` of the reference entry it touches most, once, with what to do about it, and only when it was seen in the
  game. `help` tells it in full where its `when` fits a request and names it at the end of every other answer
  (`mcp/knowledge/behavior.mjs`). `node tools/check/check-behavior.mjs --all` counts how often that works.
- Set `AUTEUR_SLOT` to build and test beside other work: `addon\build.bat` then writes `addon\build-<slot>`,
  `tools\sim\build.bat` writes `build\sim-<slot>`, and the simulator session uses its own pipe.
- A build compiles only what changed, by content, and shares objects between worktrees (`tools/build-cpp.mjs`, needs Node.js).

## Commits and pull requests

One change per commit, with a message that says what changed and why. Open a pull request against `main`; describe
the cause you found, what an agent or a player can do now that they could not before, the checks you ran, and anything you could not
check.

## License of contributions

The project has no license yet (see the README). Until it has one, open an issue before sending substantial work,
so the terms your contribution is offered under are agreed first.
