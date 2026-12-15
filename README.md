<p align="center"><img src="branding/auteur.png#gh-dark-mode-only" alt="Auteur" width="420"></p>

# Auteur

Auteur is an independent, non-commercial MCP server and [ViceHook](https://github.com/ACDevkit/vicehook) add-on for GTA VI's offline Story Mode.

Use Claude, Codex, or Gemini to query game data, control characters and vehicles, and direct the camera.
You can also [run scripts from the terminal](docs/language.md) without an agent.

![An AI agent communicates with Auteur over MCP. A local pipe connects Auteur to the ViceHook add-on inside GTA VI.](branding/auteur-flow.svg)

One `run` call executes a script that looks things up, acts, waits for the outcome and checks it:

```js
const [bike] = await facts.query("vehicle", { where: { class: "motorcycle" }, sort: "-topSpeedKmh", limit: 1 });
const ride = await spawn.vehicle(bike);
const guard = await spawn.bodyguard({ toughness: "Invincible" });
const trip = await guard.drive(ride, { to: "VCIA" });          // you are moved to the passenger seat
await check("I am a passenger", async () => (await me.seat()) === 0);
const there = (await facts.get("place", "VCIA")).pos;
return await until.any({ arrived: cond.near(ride, there, 60), wrecked: cond.dead(ride) }, { timeout: 600000 });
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
| [docs/language.md](docs/language.md) | The MCP tools and the GTA language, and what keeps it general. |
| [docs/knowledge.md](docs/knowledge.md) | Where the data comes from and what stays on your machine. |
| [docs/testing.md](docs/testing.md) | The simulator, the checks and the benchmark. |
| [docs/status.md](docs/status.md) | What is checked in the game, what only in the simulator, and the known limits. |
| [docs/protocol.md](docs/protocol.md) | The pipe protocol between the MCP server and the addon. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Working on it: layout, checks, conventions, what never goes into a commit. |

## License

No license has been chosen for Auteur's own code yet. Until one is added, the usual default applies: you may read
it here, and other rights are reserved. Third-party material keeps its own terms: see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Credits

Auteur runs on ViceHook by 0x000NULL, using ACDevkit's `larp-support` branch.
See [third-party credits](THIRD_PARTY_NOTICES.md) for engine adapters, NativeDB and data sources.

Auteur is an unofficial project. It is not affiliated with, endorsed by, or sponsored by Rockstar Games or Take-Two Interactive.
