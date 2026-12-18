<p align="center"><img src="branding/auteur.png#gh-dark-mode-only" alt="Auteur" width="420"></p>

# Auteur | GTA 6 MCP server for offline Story Mode

Auteur connects **Codex, Claude Code and other AI agents** to Grand Theft Auto VI (GTA 6)
through the Model Context Protocol (MCP). Direct actors, drive vehicles, move the camera and record
a take with game audio. You can also [write JavaScript from the terminal](docs/language.md).

> **Try asking** “Film my character for three seconds. Start six metres behind me, swing
> around to the right, then give me the MP4 and check that it has sound.”

[Install on Windows](docs/install.md) · [Example prompts](docs/examples.md) · [Tool reference](docs/language.md) · [Live tests and limits](docs/status.md)

**Developer preview.** Live control requires your own game and [ViceHook](https://github.com/0x000NULL/vicehook)
on Windows. Developed against the GTA VI Xbox Series 1.0.2.1 build (`1794606036`) running under larp.
Offline Story Mode only. Auteur is an independent, non-commercial project.

## What can an AI agent do in GTA VI?

| Ask the agent to… | How Auteur checks the result |
|---|---|
| [Compare dawn and noon](docs/scene-looks.md) | Hold the camera still, take two pictures and read back the clock after restoring it. |
| [Direct an NPC performance](docs/scene-cast.md) | Check which actors joined the scene and review footage for timing and contact. |
| [Frame a moving vehicle](docs/directing.md) | Project its bounds into the shot and compare them with pixels in a capture. |
| [Find a command with the game closed](docs/examples.md) | Search the local command reference for a plan and the checks to run later. |

[Verification notes](docs/status.md) separate live results from simulator checks. For example,
the team tested framing in-game by hiding an object and measuring which pixels changed.
Partial-body animation and method tracing are experimental.

## Record a GTA 6 camera move with game audio

![An AI agent communicates with Auteur over MCP. A local pipe connects Auteur to the ViceHook add-on inside GTA VI.](branding/auteur-flow.svg)

Give Auteur’s `run` tool this script to film the player in one take. The game moves the
camera frame by frame. The script stops the recording even if the camera move fails.

```js
const take = await capture.start({ maxSeconds: 30 });
let clip;
try {
  const move = await timeline.start({ duration: 3, tracks: [{
    name: "cam", kind: "camera", follow: me, aim: me, spline: true,
    keys: [
      { at: 0, pos: [0, -6, 2], fov: 50 },
      { at: 3, pos: [3, -3, 1.5], fov: 45, ease: "smooth" }
    ]
  }] });
  try { await sleep(3200); } finally { await move.stop(); }
} finally {
  clip = await capture.stop(take.clip);
}
await check("the clip has the game's sound", clip.sound.present);
return { path: clip.path, frames: clip.file.videoFrames, sound: clip.sound.present };
```

## Quick start on Windows

Install Git, PowerShell 7, Node.js 22 or newer and Visual Studio or Build Tools with
“Desktop development with C++”. Start the game with ViceHook installed so sync can find it.

```powershell
git clone --recurse-submodules https://github.com/LitaeHQ/auteur.git
cd auteur
pwsh tools\sync.ps1
node mcp\knowledge\build.mjs --all
node tools\mcp-call.mjs --init
```

Use any [MCP client that supports local stdio servers](docs/install.md#connect-an-ai-agent).
Here are three PowerShell examples. Run the line for your client, then start a fresh session.

```powershell
claude mcp add auteur -- node "$PWD\mcp\server.mjs"
codex mcp add auteur -- node "$PWD\mcp\server.mjs"
gemini mcp add auteur node "$PWD\mcp\server.mjs"
```

Ask “Use Auteur’s status and capabilities tools. Which build is connected, and is the
camera available?” See the [installation guide](docs/install.md) for what gets installed,
configuration and removal. You can also [try command discovery without the game](docs/examples.md).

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
