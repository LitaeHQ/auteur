<p align="center"><img src="branding/auteur.png#gh-dark-mode-only" alt="Auteur" width="420"></p>

# Auteur

Auteur is an independent, non-commercial MCP server and [ViceHook](https://github.com/0x000NULL/vicehook) add-on for GTA VI's offline Story Mode.

Use Claude, Codex, or Gemini to query game data, control characters and vehicles, and direct the camera.
You can also [run scripts from the terminal](docs/language.md) without an agent.

For a quick animation, try `await anim.perform(me, "hiphop headbobbing")`. Auteur searches the local
clip index and checks playback in the game. Use [`anim.sequence`](docs/language.md#animation-and-directing-actors-animation)
to coordinate actors and a camera. When a command is missing, `await game.routes("vehicle door")` finds
related commands, native signatures and examples from locally indexed game scripts, even with the game closed.

[`anim.scene.play`](docs/language.md#the-games-own-anim-scenes-scenes) runs the game's own multi-actor anim scenes
with your cast. `scripts.call` invokes methods listed for a supported object.
[`spatial`](docs/language.md#where-things-are-and-whether-they-are-in-shot-spatial) reads where things are and whether
they are in shot. [`place.fit`](docs/language.md#fitting-one-thing-to-another-placement) fits one object flush to
another and measures the result. [`intent.correct`](docs/language.md#checking-the-result-and-fixing-what-is-wrong-correct)
runs checks and fixes you supply and can undo recorded changes. Full-body clips have live evidence on NPCs.
Partial-body animation and method tracing are experimental. See [verification status](docs/status.md)
and [blind trials](docs/bench.md) for what has been tested.

**Developer preview.** The current `main` is a developer preview. The [release notes](docs/release-notes.md) say
what passed in the game, what is checked offline only, what skips on Windows and what still awaits visual
review. The roadmap's building-car test passes its mechanical stages but not yet the visual review.

![An AI agent communicates with Auteur over MCP. A local pipe connects Auteur to the ViceHook add-on inside GTA VI.](branding/auteur-flow.svg)

One `run` call executes a script that acts in the game, lets the game play it out and checks the result. This one
films the player with a timed camera move, played inside the game frame by frame, and records it with the game's
sound:

```js
const take = await capture.start({ maxSeconds: 30 });          // the game window as MP4, with its own sound
const move = await timeline.start({ duration: 3, tracks: [{ name: "cam", kind: "camera", follow: me, aim: me, spline: true,
  keys: [{ at: 0, pos: [0, -6, 2], fov: 50 }, { at: 3, pos: [3, -3, 1.5], fov: 45, ease: "smooth" }] }] });
try { await sleep(3200); } finally { await move.stop(); }      // only the camera moves, never the player
const clip = await capture.stop(take.clip);
await check("the clip has the game's sound", clip.sound.present);
return [clip.path, clip.file.videoFrames];
```

## Install

Needs your own copy of the game with ViceHook installed, Windows, Visual Studio (or the Build Tools) with "Desktop
development with C++", git, PowerShell 7 and Node 22 or newer.

```powershell
git clone --recurse-submodules <this repository>
cd <the clone>
pwsh tools\sync.ps1                       # builds Auteur.asi and puts it beside ViceHook
node mcp\knowledge\build.mjs --all        # the wiki mirror, game data, facts
claude mcp add auteur -- node C:\path\to\this\repository\mcp\server.mjs
```

[docs/install.md](docs/install.md) has the configuration, updates and uninstall.

## Documentation

| | |
|---|---|
| [docs/install.md](docs/install.md) | Requirements, installing, configuration, registering with an agent, updating, uninstalling. |
| [docs/operator-loop.md](docs/operator-loop.md) | Direct an unfamiliar scene: survey the set, rehearse a shot list, check the take and restore the scene. |
| [docs/directing.md](docs/directing.md) | Compose rehearsal, camera inspection, frame evidence and correction without overstating what was verified. |
| [docs/preview.md](docs/preview.md) | Try the directing preview without the game, then check the candidate on Windows before merging. |
| [docs/language.md](docs/language.md) | The MCP tools, the GTA language by area, what keeps it general, and what happens when the game goes away. |
| [docs/knowledge.md](docs/knowledge.md) | Where the data comes from and what stays on your machine. |
| [docs/testing.md](docs/testing.md) | The simulator, the checks, the capture helper's test and the benchmarks. |
| [docs/bench.md](docs/bench.md) | Blind trials: fresh agents on unfamiliar requests, what each run records and how runs are compared. |
| [docs/status.md](docs/status.md) | What is checked in the game, what only in the simulator, and the known limits. |
| [docs/release-notes.md](docs/release-notes.md) | What the current developer preview adds, what passed live, offline only, skipped or visually pending. |
| [docs/roadmap.md](docs/roadmap.md) | The vision for agent control, next steps and how we measure progress. |
| [docs/protocol.md](docs/protocol.md) | The pipe protocol between the MCP server and the addon, and the addon's files beside ViceHook. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Working on it: layout, adding capability, checks, conventions, what never goes into a commit. |

## License

No license has been chosen for Auteur's own code yet. Until one is added, the usual default applies: you may read
it here, and other rights are reserved. Third-party material keeps its own terms: see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Credits

Auteur runs on ViceHook by 0x000NULL (0.11.0 or newer runs under larp without a fork; the SDK pin is v0.14.2).
See [third-party credits](THIRD_PARTY_NOTICES.md) for engine adapters, NativeDB and data sources.

Auteur is an unofficial project. It is not affiliated with, endorsed by, or sponsored by Rockstar Games or Take-Two Interactive.
