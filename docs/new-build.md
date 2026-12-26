# A new build of the game

Auteur was made on one build: GTA VI Xbox Series 1.0.2.1, PE timestamp `1794606036`. This page says what to do when
there is another, what happens before that is done, and how much of it has been tried.

## Before anything is done

On a build Auteur has no description of nothing is guessed. `game.build()` says so:

- What goes by **native number** works: spawning, moving, tasks, cameras, the clock, most of the language.
- What reads or calls the **game's own code or structures** is off, 31 parts of it. Each says why, also in the reason of
  every call that needs it (`unsupported`, with the number of the build).
- **Clips and scripts** on this machine are those of build 1794606036. They still answer, and `game.build().data` says
  that they are another build's. What the scripts tell about the cells of a native is not carried over.
- The language wants a table of natives with the new timestamp and refuses to run without one. The porting tool writes it.

### Tequila's native engine is not a new build

Its `native\tequila.exe` is the game's program with sections added behind it, so its image is larger. We compared both programs on
December 26 (Tequila 0.7.1): all ten sections of the game are the same byte for byte and stand in the same places. Auteur takes such an
image for the known build when the code ends where it did and the first new section starts right where the game's image ended
(`addon/src/engine/image.h`). The bytes of each routine are still compared before it is used. All 31 parts are on there. The porting tool
is not needed for it.

One thing is different: the native engine has no Xbox storage interface, which ViceHook swaps textures through. There Auteur hands a
picture or a shape over itself, where the game orders the pieces of a file (`addon/src/engine/store_swap.cpp`). Tequila's cache of
unpacked textures does not get to see them.

## The steps

1. **ViceHook first.** It has a procedure of its own: `upstream/vicehook/docs/NEW-BUILD.md`. Until it knows the build
   (its `kBuilds` table), its spawning, weapons and story tools stay off, whatever Auteur has found.
2. **Look for everything.** Only the game's exe is read, never changed.

   ```
   node tools/data/port-build.mjs <the new exe> --out build/port     into a folder, to read first
   node tools/data/port-build.mjs <the new exe>                      into the addon
   ```

   It writes `where_<timestamp>.h` (addresses, the bytes that stand there, field offsets), `all.h` (the list of builds the
   addon is made with), `natives-<timestamp>.json`, and a report: what was found and by what, what is ambiguous (with the
   candidates), what is missing, and which part each missing thing switches off.
3. **Read the report.** A part is on only when every address and field it needs was found, and when the code that works on
   its structures reads the same offsets as before. `moved` means they have changed: read that part's code again.
4. **Build** the addon (`addon/build.bat`). It holds every build there is a file for and chooses by the timestamp in the
   exe's own header. The bytes at an address are compared before it is used; if they differ, that part is off and says which.
5. **In the game**, in this order: `return await game.build()`, then `node tools/check/verify.mjs`, then `--all`.
6. **Its data**: `node tools/data/index-clips.mjs` for the clips, an export of the scripts, then `node tools/data/mine-natives.mjs`.
   A set stands in `mcp/knowledge/data` as `<kind>-<timestamp>`, or together with the others of its build in a folder
   `<timestamp>/`. The one of the running game is taken.
7. **Learn from the new build** when it works, so that the build after it is compared with this one:
   `node tools/data/port-build.mjs <exe> --learn`.

## What the tool cannot find

- Write nothing in by guessing. A missing address switches a part off; a wrong one can end the game.
- An address found by hand goes into the file as `AT(name, 0x…, "bytes")`, a field as `OFFSET(name, 0x…, checked)`.
- `LAYOUT(part, unknown)` or `moved`: compare the part's structures in the new exe. When they are the same, write `checked`.
- `story` is always `unchecked`: it has numbers from the game's script programs (`story.cpp`, `story_classes.h`) that no
  search in the exe can confirm. ViceHook treats its own story tools the same way.

What is needed stands in `addon/src/engine/builds/needs.h`: every address, every field, every part and what it needs.
A new use of an address in the addon starts there and in the file of each known build; then `--learn`.

## How it finds things

The tool compares with the fingerprints of about 1,300 functions (`tools/port/fingerprints.json.gz`), which hold no address. They are
made from the game's exe, so they are not in the repository: `node tools/data/port-build.mjs <the exe of a build Auteur knows> --learn` makes
them on your machine. Do that **before** the game updates, or keep a copy of the old exe. A
fingerprint is what the instructions are without registers, addresses and distances; the rare strings and constants a
function uses (a native's number is one); who calls it and whom it calls; its place in a table of functions; its
neighbours there. An address is taken when enough of these agree and nothing else comes near. Otherwise it is reported.
Field offsets are read from the instructions that use them.

## What is proven, and what is not

There is one build of the game on the computer this was made on. **None of this was tested on a second build.** In its place:

| What | How | Result |
|---|---|---|
| The tool finds what is known | The real exe with its addresses withheld (`--check`) | 153 of 153 addresses, none wrong. 64 of 68 field offsets, none wrong; the other four (`draw_radius`, `weapon_hash`, `weapon_ammo`, `weapon_record`) are not found by any search yet |
| It finds things that have moved and changed | 42 altered copies of the real exe (`--prove`): every function, global and padding moved, then numbers, registers, field offsets and instructions changed in up to all functions, or up to 60 of the needed functions taken out | 5,764 of 5,984 addresses (96.3%), **none wrong**, no field wrong. Only moved: all. Changed: 97.9% (lightly) down to 92.2% (nearly every function). With needed functions taken out: 95.1 to 96.6% of the rest, and none taken for another |
| The addon uses what the tool writes | `tools/data/port-try.mjs`: the addon's own selection code on an altered copy with a timestamp of its own | Three copies, all 12 checks each: every address and field it uses is right, the same parts are on as in the report, one changed byte switches its part off, a timestamp nobody knows switches everything off |
| The addon still does the same | The file the tool writes for the real exe has the same 153 addresses and bytes as the one in use, and the 64 fields it finds are the same. Then checks in the game on the addon in use | Three runs each: 26 of 26 parts on; 102 routines compared with the game's memory, those that differ (three to six) are Auteur's own hooks, and one byte further none fits. Doors, car paint, car parts, materials, a part changed alone and pools pass. Clothes, looks, body, settings, mood, pause, story, doors and native watching answer (read only) |
| An unknown build is taken well | `tools/check/verify-unknown-build.mjs`: the simulator with a made-up timestamp | Three runs, 9 of 9: refused without a table of natives, every part off with its reason, natives and cameras work. Of the simulator's own suite 243 of 244 checks pass normally and 222 as the made-up build; the 22 are all about materials, car parts, clothes, looks, pools, or data mined from the scripts |

Most parts are **off** on the altered copies, though nearly every address is found: fields were moved there on purpose, and a
part whose structures moved stays off until its code is read again. In 119 verdicts none said "the same" where a field had
moved, but only 7 of them said "the same" at all. The places the addon writes a jump over (watching natives and methods, a car's own
colour) are the most often missing: they are only taken when the registers around them are the same.

An altered copy is a guess at what an update does. A real one also brings another compiler, functions that were merged,
split or inlined, and structures that changed in ways nobody guessed. Only a real second build can show how many
addresses are found there, that none is wrong, that a part whose structures look the same works, and that a native still
takes the cells it did.
