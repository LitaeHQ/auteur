# The pipe protocol

`\\.\pipe\auteur` (or the name in `AUTEUR_PIPE`), UTF-8, one JSON object per line: `{"id": 1, "op": "...", ...}`
gives `{"id": 1, "ok": true, "result": ...}` or `{"id": 1, "ok": false, "error": "..."}`. Requests are served on the
game's script thread. Waiting requests are parked and revisited within the frame budget. Nothing is served while
the game's scripts are not being run: paused, loading, or showing a dialog that waits for a key. The pipe is local to
the machine.

| op | |
|---|---|
| `hello`, `ping` | See below; `ping` gives the tick count and frame time. |
| `multi` | `{"op": "multi", "items": [...]}`: up to 256 requests in one line, each with its own `id`, served as if sent one by one and answered one by one. `multi` itself has no answer unless `items` is malformed. |
| `batch` | up to 2048 of the others in order; `"$step.cell"` passes a result on. Natives go in here: `{"op": "call", "id": "0x..", "args": [...], "ret": 2}` with cells as numbers, `"0x.."`, `{"f": 1.5}`, `{"s": "text"}`, `{"buf": 64}`, `{"cells": [..]}`; `"managed": true` reads a list the native hands back |
| `each` | the same calls asked of many entities in one frame: `"over": [[a, b]...]` (at most 2048), or `"nearby": {hops, max, kind}` to find them; `"$e.0"`, `"$e.1"` are the entity |
| `until` | `"conds": [{id, args, as, cmp, value}]` (1 to 16) checked on game frames. Answers with the one that held or at `timeout`. |
| `wait` | a pause |
| `job.start`, `job.list`, `job.stop` | Steps scheduled each frame or every N ms until `for_ms` or `conds`. Expiry gives `timed_out` with conditions and `done` without. |
| `nearby`, `events`, `read`, `spawn`, `text`, `rect`, `notify`, `reload` | Nearby lists, jobs that ended, memory, ViceHook's spawn, drawing, a corner message and plugin reload. |
| `native.refusals` | The refusal list (see below). |
| `cancel` | `{"id":42,"op":"cancel","target":41}` for a parked request on this connection. Omit `target` to cancel all its waits. |

## `hello`

`auteur` (version), `protocol` (4), `multi` (true: `multi` is understood), `capability_rev`, `instance`,
`game_build`, `vicehook`, `mods_dir`, `pid`, `built` (the addon build's stamp, date and time), `base`, `scheduler`
(`frame_budget_ms`, `max_conns`), the counters `ticks`, `requests`, `clients`, `frame_ms`, `waiting`, `jobs`,
`native_calls`, `events_seq`, `simulator`, and `player` (the player ped's handle, when there is one).

## Engine operations

The operations the language uses on top of these (entities and the ledger, spawning, MetaPed, looks, body, the
garage, weapons, the camera and timelines, prefabs, perception, materials, hooks, memory, pools, scripts) are listed
by `capabilities` and described one by one by `describe`. Each engine module registers its own from its own file.
They answer with an envelope: `state` is one of `verified`, `dispatched`, `partial`, `unsupported`, `unavailable`,
`refused`, `timed_out` or `failed`, with `value`, `verification`, `warnings` and `reason`.

An operation whose effect shows only on a later frame is held by the pipe and answered then; nothing else
waits meanwhile. One that runs across frames is an operation with an id: the request is parked until it ends, or with
`"async": true` answered at once as `dispatched` with the id, to follow with `operation.get`, `operation.cancel` and
`operation.list`.

A native that faults is caught per call and reported; the rest of the batch goes on.

### Scripted ped clips

Direct pipe clients first send `anim.dictionary` with `dict` and `action: "load"`. Wait for
`value.loaded` before sending `anim.play`. The latter takes a ped handle, a dictionary and a clip
(`ped`, `dict`, `clip`). Both names and 32-bit hashes work on build `1794606036`.

| `anim.play` action | Result |
|---|---|
| `play` (default) | Dispatch the task and check the exact pair on subsequent frames. If it was already playing, a restart is unconfirmed and the result is `partial`. |
| `status` | Read `value.playing` without changing the task. A verified read can return false. |
| `stop` | Stop only that pair and check that it is inactive. An already inactive pair needs no dispatch. |

Playback defaults to `durationMs: 5500` with `blendIn` and `blendOut` of 0.125 seconds each.
Play and stop wait up to 1.2 seconds for the expected state. A successful start says nothing about
later interruption. Release your dictionary request with `anim.dictionary` and `action: "remove"`.
The asset may stay resident if another user holds it.

The language handles streaming in `anim.play`. Search, timed actor cues and checkpoints are language
features documented in [Animation and directing actors](language.md#animation-and-directing-actors-animation).
The separate `animscene.bind`, `animscene.start` and `animscene.stop` operations remain unsupported.

## Files beside ViceHook.dll

| File | |
|---|---|
| `Auteur.journal` | Every request that changes the game, written before it runs and marked when it ends: `<date> <time> <pid> <mark> <seq> <text>`, mark `>` started, `<` ended well, `x` ended with an error, `!` faulted, `#` a note. Notes: `started process N addon built <stamp>`, `died process N stopped inside native 0x.. build B`, `ended process N with operations in flight: <ops> build B`. Starts over past 4 MB. |
| `Auteur.now` | The marker, mapped into memory: the native this process is inside right now, and the operations running across frames. Its bytes outlive the process, so the next start (and the server, when the game hangs) can say where it stopped. A native the game died inside is added to the refusals. |
| `Auteur.refused` | The persisted refusal list. |
| `Auteur.ledger` | What the entity ledger holds (what Auteur made, and what scripts named or tagged), so ids, names and tags survive a reload of the plugins. A file written by another game process is ignored: its handles mean nothing in this one. |

The server name `auteur`, the pipe name, the `AUTEUR_*` variables and the protocol number are what installed addons
and MCP configurations depend on. Changing one is a protocol change.

## Typed native arguments (capability revision 5)

A pointer cell can be `{"name":"p","size":32,"struct":[[16,"hash","cue"],[24,"i32",1]]}`.
Fields are `[byteOffset,type,value]`, little endian, written in order over zeroes. Omit size for the
last occupied byte plus one (1..65536 bytes). Types are `i32`, `u32`, `float`, `hash` (uint32, `"0x..."` hex, or name),
`i64`, `u64` (use decimal strings for exact integers), `entity` (two cells), `vector3` (three floats,
12 bytes), `text` (UTF-8 string pointer), `ptr` (any cell, including a nested buffer), and `inline`
(another struct copied in place). An entity cell can be `{"ledger":"driver","part":0}` or part 1.
`{"objectId":"..."}` resolves a live GC pin at call time. Pass it afresh each call. A struct does
not allocate a managed object. A managed result can feed the next call via `"$step.cell"` in the same tick.

`cells` accepts nested cells including `s`, `buf` and `struct`. Give any buffer an optional unique
`name`, then use `{"use":"p","offset":4}` (default 0) in that batch, including after waits.
Storage lasts one batch, one entity of `each`, or one job tick (8 MiB of buffers, nesting limit 16).
On a call or batch, `"read":{"p":{"variant":[24,"i32"]}}` returns
`"buffers":{"p":{"hex":"...","fields":{"variant":1}}}` at completion. Use the same scalar, vector
and entity types. Pointers and u64 return hex addresses or values, i64 decimal strings, entities handle strings.
Use an empty layout for bytes only. In JavaScript, the same request goes in the options of
`native.call` or `native.batch` (batch with read returns `{results,buffers}`). JavaScript also accepts
`struct:{0x10:["hash","cue"],0x18:["i32",1]}` and entity objects, ledger ids or names.

`{"op":"native.refusals","add":["0x..."],"remove":[]}` returns `{ids,persisted}`. Omit both arrays
to list. The list is kept in `Auteur.refused` beside the journal; a native the marker shows the game died inside is
added to it at the next start. Built-in refusals cannot be removed. Refusals are enforced on every native-call route
(`call`, `batch`, `each`, `until`, `job.*`, `native.callDirect`). Only `"unsafe":true` on an individual call or
condition overrides a refusal. A caught native fault still fails that call.
