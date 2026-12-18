# GTA 6 MCP examples for Claude Code, Codex and Gemini CLI

[Auteur](../README.md) is a local MCP server for GTA VI offline Story Mode. Start with a
question the agent can answer without a game connection. Then try a shot in free roam.

## Can I try Auteur without running GTA VI?

Yes. With Node.js 22+ and a [recursive clone](install.md#install), run these commands
in PowerShell from the repository root. This example uses the built-in command reference.
It needs no game data download, client registration or add-on build.

```powershell
node tools\mcp-call.mjs --init
node tools\mcp-call.mjs run '{"code":"return (await game.routes(\"Compare dawn and noon, then restore the clock.\", {mode:\"commands\"})).paths"}'
```

Look for `auteur` and its tool list, then a **Lighting** result. The route suggests
`game.lightPlan` before the shoot, `game.lightStudy` for the comparison, and
`game.clock`, `game.weather` and `capture.observe` for verification. The terminal
should report zero requests to the game. This only plans the shot.

## How do I check that an agent can control GTA VI?

After [connecting your client](install.md#connect-claude-code-codex-or-gemini-cli),
start offline Story Mode and ask the agent:

> Use Auteur’s status and capabilities tools. Report the game build, whether the
> add-on is connected and which camera functions are available. Leave the game unchanged.

If a provider is unavailable, check the [build limits](status.md) before trying a live task.
Recording requires the Windows capture helper built by sync.

## How do I film a tracking shot with AI?

> Use Auteur to film my character standing still. Move the camera from six metres
> behind me to three metres behind and three to the right over three seconds.
> Stop the camera and recording even if the move fails. Return the MP4 path, frame
> count and whether the file contains game audio.

See the [camera script](../README.md#record-a-gta-6-camera-move-with-game-audio).
Review the take for framing and obstructions. A frame count alone cannot show those.

## Can an agent check its own work?

> In Auteur, keep the same outdoor view and compare 06:15 with noon. Change only
> the clock. Show both pictures and report the clock before and after restoration.
> If either capture fails, tell me which evidence is missing.

The [lighting guide](scene-looks.md) explains the simulator checks and remaining live
test. For a more demanding example, see [how to check a change against an untouched
copy and verify undo](preview.md).
