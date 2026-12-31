# A new build of the game

Auteur was made on one build: GTA VI Xbox Series 1.0.2.1, PE timestamp `1794606036`. This page says what happens when there
is another, what you do, and how much of it has been tried.

## After an update of the game

One call, in a script of the agent's (give it `timeout_s: 180`):

```js
const a = await game.adapt(); return { state: a.state, on: `${a.on} of ${a.of}`, off: a.off, next: a.next }
```

No compiler and no other file is needed. `status` and the first script after the update say that the game was updated and
name this call. It

1. reads the game's own program on this computer, or a copy of the game's memory when no such file is on the disk;
2. finds in it the addresses, structures and natives Auteur needs, with fingerprints of the build before;
3. writes a description beside `ViceHook.dll` (`Auteur.build-<timestamp>.txt`) and loads the addon anew in the running game;
4. reads the last few offsets off the running game: people get a gun and a number of rounds, three props are measured, and all
   of them are taken away again;
5. says part by part what is on, and why the rest is not.

From then on the addon reads that description by itself at every start. A second call does nothing.

| It says | What it means |
|---|---|
| `adapted` | Every part is on. |
| `partial` | The parts in `off` stay off, each with its reason. The rest works. |
| `known` | Auteur knows this build: nothing was done. |
| no fingerprints | No build Auteur knows has run on this computer long enough. Look for a newer Auteur, or make them from the exe of an earlier build (below). |

**The fingerprints** are taken once, in the background, a minute after a game with a known build answers: about 40 s of one processor
core at the lowest priority, 1 MB beside `ViceHook.dll`. `game.adapt({ prepare: true })` takes them now. They are made from the game's
exe, so they are never shipped.

### Which of the three was updated

The game, ViceHook and the program that runs the game (the launcher's) are updated apart from each other. Auteur remembers what it saw
last (`Auteur.seen.json`) and says once what changed and what to do:

| Changed | What to do |
|---|---|
| The game | `await game.adapt()` |
| ViceHook | Nothing for Auteur. When ViceHook does not know the build of the game, its own spawning, weapon and story tools stay off until there is a newer one; Auteur says so. |
| The launcher's program | Mostly nothing. When it changes a routine Auteur uses, that part is off and the routine is named. |

## Why the description can be trusted

A wrong address can end the game, so a file is not believed because it is there (`addon/src/engine/builds/from_file.h`):

- **It is whole.** A sum over all of it stands in its last line. One line that is not understood, a name twice or an address outside its
  part of the image, and all of it is refused, with the line.
- **It is for this Auteur.** A sum over `needs.h`, which says what every name means, has to be the same.
- **It is of this game.** Timestamp, size and the end of the code are compared, and then the game itself: nine in ten of its
  routines have to stand in memory, byte for byte, or none is used.
- **Each thing is confirmed before its part is switched on**: a routine by its bytes, and data, which has none, by an instruction
  of the game that names it.
- **A structure** counts as the same only when the code that works on it reads the same offsets as before. Else its part stays off.
- **Missions** go by numbers from the game's scripts. The addon looks at the scripts that are loaded and switches them on
  only when the same classes and functions stand at those places in all four of them.
- **On trial.** A part that is used for the first time is written down before. When the game ends within half a minute, that part stays
  off the next time and says so. `game.adapt({ retry: true })` tries it again.

A build this addon was made with never reads such a file.

## Before anything is done

On a build without a description nothing is guessed. `game.build()` says so:

- What goes by **native number** works: spawning, moving, tasks, cameras, the clock, most of the language.
- What reads or calls the **game's own code or structures** is off, 33 parts of it. Each says why, also in the reason of
  every call that needs it (`unsupported`, with the number of the build).
- **Clips and scripts** on this machine are those of build 1794606036. They still answer, and `game.build().data` says
  that they are another build's. What the scripts tell about the cells of a native is not carried over.
- Without a table of natives with the new timestamp a call to the game is refused. `game.adapt()` makes it.

### Tequila's native engine is not a new build

Its `native\tequila.exe` is the game's program with sections added behind it, so its image is larger. We compared both programs on
December 26 (Tequila 0.7.1): all ten sections of the game are the same byte for byte and stand in the same places. Auteur takes such an
image for the known build when the code ends where it did and the first new section starts right where the game's image ended
(`addon/src/engine/image.h`). The bytes of each routine are still compared before it is used. All parts are on there. The porting tool
is not needed for it.

One thing is different: the native engine has no Xbox storage interface, which ViceHook swaps textures through. There Auteur hands a
picture or a shape over itself, where the game orders the pieces of a file (`addon/src/engine/store_swap.cpp`). Tequila's cache of
unpacked textures does not get to see them.

## For who builds Auteur

The same tool writes a file that is compiled in. Do this for a release, so that nobody has to adapt to that build.

1. **Look for everything.** Only the game's exe is read, never changed.

   ```
   node tools/data/port-build.mjs <the new exe> --out build/port     into a folder, to read first
   node tools/data/port-build.mjs <the new exe>                      into the addon
   ```

   It writes `where_<timestamp>.h` (addresses, the bytes that stand there, field offsets), `all.h` (the list of builds the
   addon is made with), `natives-<timestamp>.json`, and a report: what was found and by what, what is ambiguous (with the
   candidates), what is missing, and which part each missing thing switches off.
2. **Read the report.** `moved` means that a part's structures have changed: read that part's code again.
3. **Build** the addon (`addon/build.bat`). It chooses by the timestamp in the exe's own header.
4. **In the game**, in this order: `return await game.build()`, then `node tools/check/verify.mjs`, then `--all`.
5. **Its data**: `node tools/data/index-clips.mjs` for the clips, `node tools/data/index-sounds.mjs` for the sounds, an export of the scripts, then `node tools/data/mine-natives.mjs`.
   A set stands in `mcp/knowledge/data` as `<kind>-<timestamp>`, or together with the others of its build in a folder
   `<timestamp>/`. The one of the running game is taken.
6. **Learn from the new build** when it works, so that the build after it is compared with this one:
   `node tools/data/port-build.mjs <exe> --learn`.

Write nothing in by guessing. A missing address switches a part off; a wrong one can end the game. An address found by hand goes into the
file as `AT(name, 0x…, "bytes")`, a field as `OFFSET(name, 0x…, checked)`, structures that were compared as `LAYOUT(part, checked)`.

What is needed stands in `addon/src/engine/builds/needs.h`: every address, every field, every part and what it needs. **A new use of an
address in the addon starts there**, never as a number in the source, and in the file of each known build. A place Auteur writes a jump
over also gets a `HOOK` line: which registers and which part of the stack the hook relies on. Then `--learn`.

## How it finds things

The tool compares with the fingerprints of about 1,450 functions, which hold no address. A fingerprint is what the instructions are
without registers, addresses and distances; the rare strings and constants a function uses (a native's number is one); who calls it and
whom it calls; its place in a table of functions, and its neighbours there. An address is taken when enough of these agree and
nothing else comes near. Otherwise it is reported.

- **A place in a function that gets a hook** has to be used in the same way: the same instructions there, the registers filled by the same
  instruction before, the same things on the stack.
- **A field's offset** is read where a pointer to that structure is really used: the tool follows it from the function that gives it.
  That the same number stands somewhere else means nothing.
- **Four offsets in a gun and one in the draw data** stand in no code that can be told apart. They are read off the running game:
  only an offset that fits every gun, every number of rounds or every prop, and is the only one that does, is taken.
- **Structures** are the same when every offset their code reads is confirmed, but for one in twenty.

## What is proven, and what is not

There is one build of the game on the computer this was made on. **None of this was tested on a second build.** In its place:

| What | How | Result |
|---|---|---|
| The tool finds what is known | The real exe with its addresses withheld (`--check`) | 179 of 179 addresses, none wrong. 64 of 69 field offsets, none wrong; the other five are read off the running game |
| It finds things that have moved and changed | 42 altered copies of the real exe (`--prove`): every function, global and padding moved, then numbers, registers, field offsets and instructions changed in up to two thirds of all functions, or up to 60 of the needed functions taken out | 7,029 of 7,073 addresses (99.4%; 96.3% before December 28), **none wrong**, no field wrong, and none that was taken out was taken for another. Everything moved: all. An eighth, a third and two thirds of the functions changed: 99.6, 99.1 and 98.9%. Needed functions taken out: 98.3 to 99.7% of the rest |
| It says when structures are the same | The same copies; in twelve of them no field was moved | There it says so for 316 of 324 parts. In the others a field was moved in nearly every part on purpose: "the same" was said 62 times, and was right 62 times |
| The addon uses the file | `tools/data/port-try.mjs`: the addon's own code, compiled for a test, on an altered copy with a timestamp of its own, and `game.adapt()` with the copy on the disk and in memory | Eight copies, all 41 checks each: every address, field and part is what it has to be; `game.adapt()` took 9 to 21 s. Where the structures were left alone 30 and 31 of 33 parts come on, and the other two or three need the running game; 16 spoiled files are refused as a whole; one changed byte switches its part off; a part that ended the game stays off |
| It works in the running game | `tools/check/check-adapt.mjs`: the addon is told not to use what is built in, and has to work from what `game.adapt()` makes of the installed exe | December 29, five games as parts were added: every address was found again (186 of 186 in the last) in 31 to 62 s, and all parts came on (35 of 35) and stayed on. All 49 checks that go through them passed from the file: 46 at the first try, two at the second, and one that failed twice in one game passed in the next two. `--compare` then ran that one five times each way: 5 of 5 from the file, 5 of 5 with the built-in description |
| An unknown build is taken well | `tools/check/verify-unknown-build.mjs`: the simulator with a made-up timestamp | All 12 pass: refused without a table of natives, every part off with its reason, natives and cameras work, and the call that helps is named |

An altered copy is a guess at what an update does. A real one also brings another compiler, functions that were merged,
split or inlined, and structures that changed in ways nobody guessed. Only a real second build can show how many
addresses are found there, that none is wrong, that a part whose structures look the same works, and that a native still
takes the cells it did.
