# The pipe protocol

`\\.\pipe\auteur` (or the name in `AUTEUR_PIPE`), UTF-8, one JSON object per line: `{"id": 1, "op": "...", ...}`
gives `{"id": 1, "ok": true, "result": ...}` or `{"id": 1, "ok": false, "error": "..."}`. Requests are served on the
game's script thread. Waiting requests are parked and revisited within the frame budget. Nothing is served while
the game is paused or loading. The pipe is local to the machine.

| op | |
|---|---|
| `hello`, `ping` | versions, the mods folder, frame time, whether this is the simulator |
| `batch` | up to 2048 of the others in order; `"$step.cell"` passes a result on. Natives go in here: `{"op": "call", "id": "0x..", "args": [...], "ret": 2}` with cells as numbers, `"0x.."`, `{"f": 1.5}`, `{"s": "text"}`, `{"buf": 64}`, `{"cells": [..]}`; `"managed": true` reads a list the native hands back |
| `each` | the same calls asked of many entities in one frame: `"over": [[a, b]...]`, or `"nearby": {hops, max, kind}` to find them; `"$e.0"`, `"$e.1"` are the entity |
| `until` | `"conds": [{id, args, as, cmp, value}]` checked on game frames. Answers with the one that held or at `timeout`. |
| `wait` | a pause |
| `job.start`, `job.list`, `job.stop` | Steps scheduled each frame or every N ms until `for_ms` or `conds`. Expiry gives `timed_out` with conditions and `done` without. |
| `nearby`, `events`, `read`, `spawn`, `notify`, `reload` | Nearby lists, jobs that ended, memory, ViceHook's spawn, a corner message and plugin reload. |
| `cancel` | `{"id":42,"op":"cancel","target":41}` for a parked request on this connection. Omit `target` to cancel all its waits. |

The engine operations the language uses on top of these (entities, spawning, MetaPed, looks, body, vehicle mods,
camera, hooks, memory, pools, scripts) are listed by the `capabilities` op. A native that faults is caught per call
and reported; the rest of the batch goes on. `Auteur.journal` beside ViceHook.dll holds every request that changes
the game, each marked when it ended.

The server name `auteur`, the pipe name, the `AUTEUR_*` variables and the protocol number are what installed addons
and MCP configurations depend on. Changing one is a protocol change.
