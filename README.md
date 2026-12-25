<p align="center"><img src="branding/auteur.png#gh-dark-mode-only" alt="Auteur" width="420"></p>

# Auteur | GTA 6 MCP server

Auteur connects **Codex, Claude Code and other AI agents** to Grand Theft Auto VI (GTA 6)
through the Model Context Protocol (MCP). Direct actors, drive vehicles, move the camera and record
a take with game audio. You can also [write JavaScript from the terminal](docs/language.md).

> **Try asking** “Film my character for three seconds. Start six metres behind me, swing
> around to the right, then give me the MP4 and check that it has sound.”

[Install on Windows](docs/install.md) · [Example prompts](docs/examples.md) · [Tool reference](docs/language.md) · [Live tests and limits](docs/status.md)

**Developer preview.** You need Windows, your own game, and [ViceHook](https://github.com/0x000NULL/vicehook), the plugin loader
Auteur runs on. It is made for one build of the game: GTA VI Xbox Series 1.0.2.1 (`1794606036`), in offline Story Mode.
Auteur is an independent, non-commercial project.

## What can an AI agent do in GTA VI?

| Ask the agent to… | How Auteur checks the result |
|---|---|
| Make a drivable car out of small buildings with pink windows | Read who sits at the wheel and how far each part is from its place, and look for the pink in a picture. |
| Paint a car a color the game does not have | Compare the car with an untouched twin beside it in a picture. |
| [Lift a car with a helicopter and set it down](docs/language.md#ropes-towing-and-lifting-ropes) | Read which vehicle hangs on the hook, how high it goes and that it stands upright afterwards. |
| [Have someone take off, circle and land](docs/language.md#flying-flying) | Read the height, the wheels on the runway and the damage. |
| Have two people talk in turn while you film them | Find each sentence, in order, in the sound of the clip. |
| Say what goes on in a diner and who works there | Compare the game's own files with the people who are there. |
| Start a story mission and give it up again | Read the mission's own stage, and compare every step of the story with how it was before. |
| [Find a command with the game closed](docs/examples.md) | Search the local command reference for a plan and the checks to run later. |

An agent writes one short script for a whole request: look things up, act, wait, check, and tell you what happened. The reference has
1,126 entries. 314 of them act on the running game; the other 812 plan and review a shot without it.

[Status and limits](docs/status.md) says for every area what was shown in the game and what was not.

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

You need the game with ViceHook 0.32.0 or newer, and [Node.js](https://nodejs.org) 22.13 or newer. A release needs nothing else: no Git, no
Visual Studio, no PowerShell 7. The [installation guide](docs/install.md) has every step, with what you should see.

1. **Get Auteur.** Unpack a release (`auteur-<version>-win64.zip`) into a folder that can stay where it is. If you have no release,
   [install from source](docs/install.md#from-source).
2. **Start the game,** so that its folder is found.
3. **Install.** Open a terminal in the unpacked folder and run these lines one by one. The second downloads about 300 MB and takes some
   minutes. The third should end with a list of tools.

```powershell
powershell -ExecutionPolicy Bypass -File tools\sync.ps1
node mcp\knowledge\build.mjs --all
node tools\mcp-call.mjs --init
```

4. **Tell your agent about it.** Run the line for your client in PowerShell, in the same folder. Any
   [client with local MCP servers over stdio](docs/install.md#connect-an-ai-agent) works.

```powershell
claude mcp add auteur -- node "$PWD\mcp\server.mjs"
codex mcp add auteur -- node "$PWD\mcp\server.mjs"
gemini mcp add auteur node "$PWD\mcp\server.mjs"
```

5. **Start a new session of your agent** and ask: “Use Auteur’s status and capabilities tools. Which build is connected, and is the
   camera available?”

You can also [try command discovery without the game](docs/examples.md).

## Documentation

| | |
|---|---|
| [docs/install.md](docs/install.md) | What you need, installing, connecting an agent, settings, updating, removing, and what to do when a step stops. |
| [docs/examples.md](docs/examples.md) | First prompts, with and without the game. |
| [docs/operator-loop.md](docs/operator-loop.md) | Direct an unfamiliar scene: survey the set, rehearse a shot list, check the take and restore the scene. |
| [docs/directing.md](docs/directing.md) | Compose rehearsal, camera inspection, frame evidence and correction without overstating what was verified. |
| [docs/preview.md](docs/preview.md) | Try the directing preview without the game, then check the candidate on Windows before merging. |
| [docs/language.md](docs/language.md) | The MCP tools, the GTA language by area, what keeps it general, and what happens when the game goes away. |
| [docs/knowledge.md](docs/knowledge.md) | Where the data comes from and what stays on your machine. |
| [docs/testing.md](docs/testing.md) | The simulator, the checks, the capture helper's test and the benchmarks. |
| [docs/bench.md](docs/bench.md) | Blind trials: fresh agents on unfamiliar requests, what each run records and how runs are compared. |
| [docs/status.md](docs/status.md) | What was shown in the game, what only in the simulator or offline, and the known limits. |
| [docs/readback.md](docs/readback.md) | Which calls change something, and what the change is read back with. |
| [docs/release-notes.md](docs/release-notes.md) | What is new, the limits, and what was repaired. |
| [docs/new-build.md](docs/new-build.md) | What happens after a game update, and how a new build is described. |
| [docs/roadmap.md](docs/roadmap.md) | The vision for agent control, next steps and how we measure progress. |
| [docs/protocol.md](docs/protocol.md) | The pipe protocol between the MCP server and the addon, and the addon's files beside ViceHook. |
| [All pages](docs/README.md) | Every page, by subject. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Working on it: layout, adding capability, checks, conventions, what never goes into a commit. |

## License

No license has been chosen for Auteur's own code yet. Until one is added, the usual default applies: you may read
it here, and other rights are reserved. Third-party material keeps its own terms: see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Credits

Auteur runs on ViceHook by 0x000NULL and is built against its SDK v0.32.0.
See [third-party credits](THIRD_PARTY_NOTICES.md) for engine adapters, NativeDB and data sources.

Auteur is an unofficial project. It is not affiliated with, endorsed by, or sponsored by Rockstar Games or Take-Two Interactive.
