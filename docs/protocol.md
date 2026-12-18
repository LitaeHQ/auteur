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

**Naming a connection.** A client may send `client` in a `hello` (`{"op":"hello","client":"trial-0123abcd"}`, up to 64 of
`A-Z a-z 0-9 . _ : -`). The first name a connection gives is kept for the life of that connection and cannot be changed;
`hello` answers with `client` (the connection's name, `""` for none) and `conn`. From then on every entity that connection
creates is recorded in the ledger with that `client` (direct spawns, assembly parts, and what its jobs spawn later), and its
jobs carry it in `job.list`. `ledger.list` takes `client` to list one connection's entities (`""` for the unnamed ones) and
entity inspection reports it. The MCP server and the language host send the name in `AUTEUR_CLIENT` when it is set; in the
language it is `game.status().client`, `spawn.recent({ client })` and `game.jobs()[i].client`. The benchmark harness uses it to
tell an agent's work from its own ([bench](bench.md)).

`client.addressed` `{ client }` answers `{ client, handles, by, dropped, gone }`: the entities that client's requests addressed by
handle, oldest first, and per handle what addressed it (`by`: the id of each native and the name of each operation,
with its action, that carried the handle; the newest 24 kinds). In a `batch` or `multi` each step is recorded by
itself; a request with steps of its own (`each`, `until`, `job.start`) is one unit, and its entities carry every
native in it. The addon does not judge which of them read and which act: it has no names for natives. The language
does (`game.addressed().directed`). A handle counts when a request that is not a plain listing (`hello`, `ledger.list`, `spawn.list`,
`world.discover`, `world.pools`, `nearby`) carries it, as text in an operation's fields or as the two cells of a native call's
entity argument. The newest 512 per client are kept (`dropped` counts older ones) and only handles that are entities now are
returned (`gone` counts the rest). `hello` also answers `built`, the build stamp of the addon binary; the language shows it as
`game.status().addonBuilt`.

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
### Material regions

`materials.regions` takes `entity` (a handle) and an optional `lod` (0 to 3, default 0). It returns the
geometry each shader slot draws, in the model's local space and in metres. It reads only memory, through guarded
reads, and changes nothing.

The walk goes drawable, then LOD, then `grmModel`, then `grmGeometry`. The bounds come from the authored AABB
structs: one per drawable and one per geometry. Vertex buffers are not read. Those offsets follow the RAGE gen8
resource layout and are not yet verified statically on build `1794606036`. Each value is checked before it is
used: floats must be finite with min <= max, a geometry box must lie inside the drawable box, and the counts must
agree. `value.layout` names this assumption.

| Field | Meaning |
|---|---|
| `drawable.aabb`, `drawable.sphere` | The whole drawable's box (`min`, `max`, `center`, `size`) and its bounding sphere. These are left out if they fail the check. |
| `boundsSource` | Where the boxes come from: the `grmModel` per-geometry AABB array, the drawable AABB only, or `none`. |
| `countsSource` | Where the counts come from: `grmGeometry` index, triangle and vertex counts, or `none`. |
| `models`, `geometryCount` | How many models and geometries the chosen LOD has. |
| `materials[]` | One entry per shader slot, in `materials.inspect` order: `shader` (index), `name`, `hash`, `role`, `geometryCount`, `aabb` (the union of its geometries, or null), `vertices`, `triangles`, and `geometries[]` (`lod`, `model`, `geometry`, `aabb`, `vertices`, `triangles`). The shader-map index links each geometry to its slot. |
| `notes` | Each layer that failed its check, and why. |

`state` is `verified` when every geometry has a checked box and a shader slot. It is `partial` when only some do,
or when only the drawable box was read. It is `failed` when no bounds could be read. The simulator has no geometry,
so there the operation answers `unsupported`.

## Anim scenes and engine methods

Engine type methods do not pass through the native table. The addon finds a method from the object's
type record and calls its handler with the object as `this`, under the same fault guard as
`native.callDirect`. Method names are the case-sensitive Jenkins hash of the plain name.

| Operation | Fields | Result |
|---|---|---|
| `object.methods` | `objectId` or `address`, or a type with no live object: `type` (a `script.types` token) or `record` (a `0x` record address) | `typeToken`, `count`, `methods: [{ slot, hash, token, argCells, resultCells, kinds, handlerRva }]`; `record` too when listed by type |
| `call` with `method` | `method` (name, `0x` hash or `slot:N`), `this` (`{ objectId }`, `0x` address or `$step.cell`), `args` (cells) | `{ cells, method }`. Works inside batches and jobs. |
| `animscene.create` | `scene`, `flags` | A pinned `objectId` (`scene:N`) |
| `animscene.bind` | `objectId`, `role`, `ped` or `entity`, `flags`, `remove` | `SetEntity` or `RemoveEntity`, then `GetPed` readback. Verified when it matches. |
| `animscene.start` | `objectId`, `reset`, `timeoutMs` | Async. Load if needed, wait for `IsLoaded`, `Start`, then check `IsRunning`. Needs a pinned `objectId`: a raw address is refused, because the wait re-resolves the scene every frame and the GC moves objects. |
| `animscene.stop` | `objectId`, `mode` | `Abort`, then `IsRunning` |
| `animscene.state` | `objectId` (or `ped` for a ped's playback) | `IsLoaded`, `IsRunning`, `IsFinished`, phase, rate, time and duration |

A raw `this` or `address` is checked before anything is called or read through it: the address must be
readable and its first qword must be a type record that `script.types` lists (on a record boundary inside a
module's own record array). Anything else is refused with `does not read as a managed object`. The method
must be one of the engine methods in that type's slot table. A `record` given to `object.methods` gets the
same check, and a `type` token must lie in one of the program's token ranges. Listing by type reads the record
directly: the slot table at +0x58, the slot count at +0x7E and the type's token at +0x1C.

`argCells` counts argument cells after `this`. An entity and a `Vector3` take two cells each. The kind's
low nibble gives the result type: 0 void, 1 integer or boolean, 3 float, 7 handle. Any entity field also
accepts `"player"` or `"me"`. The simulator answers these operations as unsupported.

### Watching engine method calls

`hook.watch` with `"methods": true` records every engine method call the game's scripts make. These calls go
through the VM's method invoker (RVA 0x03DE2250), not the native call window. The first such watch installs a
17-byte detour at the invoker's entry. Before patching, the addon checks the invoker's prologue
(`41 56 56 57 55 53 48 83 EC 40 8B AC 24 90 00 00 00`), the resolver call at 0x03DE229B (`E8 60 48 7E 01`) and
the dispatch at 0x03DE2344 (`FF 10`). A build where any of them differs is answered `unsupported`. The detour
jumps to a stub that is never freed. The stub passes the invoker's five arguments (VM context, token, argument
cells, result cells, argument count override) to a pre hook, then runs the 17 original bytes from a trampoline
and jumps back to 0x03DE2261. None of the addon's frames is on the stack while a method runs. When the watch is
off, a call costs one relaxed atomic load.

`hook.unwatch` with `"methods": true`, or with `"all": true`, stops recording and writes the original bytes
back. Without `natives`, it no longer clears native watches. At addon shutdown the stub's pre hook is pointed at
a `ret` inside the stub, and the detour stays in place, passing calls straight through. This avoids suspending
threads under the loader lock. The next load finds the stub by its magic (`AUTEUR02`) and re-attaches to it.

Method events go into a ring of their own (8,192 events), separate from the native ring.
`hook.events` with `"methods": true` reads that ring. `since` is a method-ring sequence number, and `limit`,
`scriptHash`, `token` and `nameHash` filter the results. Each event looks like this:

| Field | Meaning |
|---|---|
| `seq` | Method-ring sequence number (pass the answer's `nextSeq` as the next `since`) |
| `tMs` | Milliseconds since the watch was installed |
| `token` | The method token the VM passed (`0x` hex) |
| `tokenForm` | `descriptor` when bit 30 of the token is set. The descriptor is `(*(base+0x098C4848))[token & 0x3FFFFFFF]`. `record` when bit 30 is clear: the 0x20-byte record at `[(base+0x0ABC3CB0) + ((token>>16)&0x3FFF)*0x88 + 0x28] + (token&0xFFFF)*0x20`. |
| `nameHash` | The method name's case-sensitive Jenkins hash (descriptor +0x00), the same hash `object.methods` lists. Set only for the `descriptor` form, otherwise null. |
| `rva` | The handler's RVA (descriptor +0x20). Set only for the `descriptor` form. |
| `argc`, `retc` | Argument and result cells. `argc` is the caller's override when it is not -1, otherwise the descriptor's or record's +0x15. `retc` is +0x14. -1 means it could not be read. |
| `args` | The first `min(argc, 4)` argument cells (`0x` hex). For an instance method, cell 0 is `this`. |
| `threadId`, `scriptHash` | The calling script thread, when the addon's TLS slot is known (it is found by the native scan); otherwise 0 |

The answer also carries `headSeq`, `nextSeq`, `droppedBefore` (events already overwritten), `watching` and
`installed`. `hook.status` reports `watchMethods`, `methodHookInstalled`, `methodSeq` and
`methodRingCapacity`. `hook.clear` empties both rings. Result cells are not recorded, because the hook runs
only before the call. The simulator has no method invoker: a methods watch there is accepted, and its method ring stays empty.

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
