# Blind trials and scripted replays

A blind trial gives a fresh agent one sentence and access to Auteur. A rehearsed run uses a reference
script or a previously seen task. Compare these modes separately. Both use a live game and can change
the world. Use a disposable, idle session, with no other agents or players changing it. Full trials
refuse to start with a running game job or leased camera. A flag the harness does not know stops it before anything starts.

**Who made what.** Every trial gets a fresh name (`trial-<16 hex>`). The agent's MCP server is started
with `AUTEUR_CLIENT=<name>`, sends it in its first `hello`, and the addon stamps that name on every
entity the connection creates (direct spawns, assembly parts, what its jobs spawn) and on its jobs.
Checks count only what carries the trial's name (`trial.resolve()`), and cleanup removes exactly
that and stops exactly those jobs (`trial.resolve(true)`). The harness's own connections are unnamed,
so nothing it places can be mistaken for the agent's work. The harness refuses an addon that cannot
name connections, and a name the game has already seen. A remaining job or camera, failed deletion
or failed restore blocks a pass. Inspect the reported names and handles before trying another run.
Check-only mode inspects the current scene; it does not release a camera acquired by another script.

## Run a trial

From the repository root, use `node tools/bench/blind.mjs --dry` to validate the tasks, parser fixture
and outcome rules without starting an agent or contacting the game.

| Command | Purpose |
|---|---|
| `node tools/bench/blind.mjs --control <id>\|all` | Prove the check on this game: nothing done must fail, the reference solution must pass, and after cleanup it must fail again. |
| `node tools/bench/blind.mjs --check-only <id>` | Check the current scene. Add `--setup <js>` to prepare one by hand. |
| `node tools/bench/rehearsed/run.mjs <id>` | Run a reference script as a named client, check the scene and clean up. |
| `node tools/bench/blind.mjs --task <id> --timeout-min 15` | Start a new agent. This costs money. Use `--mode rehearsed` if it has seen the solution. |
| `node tools/bench/compare.mjs --task <id>` | Compare results by task revision, mode, build, commit and model. A commit shown as `abc1234+1f2e3d4c` has uncommitted changes; the part after `+` is a hash of the changed language, server, addon-source and harness files, read when the trial starts, so runs against different code are never pooled. Each row also carries `addonBuilt`, the build stamp of the addon binary the game had loaded. |

Blind runs require the `claude` executable on PATH. Windows needs a directly executable command.
The harness starts the agent in an empty temporary directory with an Auteur-only MCP configuration.
It saves the raw stream there and appends a row to `.local/bench/trials.jsonl`. Keep both local.

## Controls: is the check itself right?

`--control` runs each task three times from an idle game: **negative** (the harness waits and does
nothing), **positive** (the reference script in `tools/bench/rehearsed/<id>.js`, run in a process of
its own under a trial name, exactly as an agent's server would be) and **after-cleanup** (nothing
again). The task's check must answer no, yes, no. A task may also have a known wrong solution
(`tools/bench/rehearsed/<id>.foul.js`: the job done, with the mistake its check exists to catch), run
between the reference and the last idle run; it must run to its end and be refused. The street paint has
one: every car on the street, and one standing in a lot beside it (the farthest such car within 55 m, not the
nearest). The handshake has one too: the harness places two bystanders and makes them shake hands itself while the
run is on (the dressing's `during` script, on the harness's own connection), and the wrong solution only reads
them: where they are, where their hands are. Its requests name both and the hands do meet, and the check must
still say no. A task may also have a second right
solution of another kind (`<id>.alt.js`), which must be accepted. Either variant may have a dressing
(`<id>.alt.stage.js`, `<id>.foul.stage.js`) that the harness runs on its own connection first; what it places is
taken away after the run, also when the dressing fails halfway. The handshake has one: the harness places two bystanders, and the
solution directs those two instead of placing its own. A row per task goes to
`.local/bench/controls.jsonl` with the build, commit and each step's measurements; every later
trial row carries the latest control result for its task, task revision, build, commit, loaded addon binary
and, when the working tree has changes, the hash of those changes (`controls`). A control run on other code is not
carried over, so a trial whose check was never shown to tell the difference on this game and this code
is visible as such.

## Ordinary requests

`tools/bench/batch.mjs` runs a set of 30 short requests in the words a player uses (one of them in Dutch): places,
people, cars, clothes, building, weather, filming, sound, police, missions, and one the game cannot do. The tasks are in
`tools/bench/tasks/requests.mjs`; four older tasks of `blind.json` belong to the set. A fresh agent gets the sentence,
does it, and gets a follow-up in the same session ("A smaller one, and red."). One command runs many trials in one
running game and puts the player, clock, weather and clothes back between them.

| Command | Purpose |
|---|---|
| `node tools/bench/batch.mjs --dry` | The tasks parse. No game. |
| `node tools/bench/batch.mjs --control [--only a,b]` | Every check against nothing done, the reference and, where there is one, a known wrong solution. |
| `AUTEUR_SLOT=tra node tools/bench/with-sim.mjs tools/bench/batch.mjs --write v3 --runs 3 --part 1/3` | Agents that write their scripts without a game, against a simulator of their own. Parts run side by side. |
| `node tools/bench/batch.mjs --play v3 --minutes 11` | The written scripts, one after another in the game: the first real run of each is what counts. About 20 requests in 11 minutes. |
| `node tools/bench/batch.mjs --set live1 --runs 1 --minutes 24` | Agents with the game itself, until each request has its runs under this name or the time is up. The same command goes on where it stopped. This costs money: `--usd` limits each run. |
| `node tools/bench/batch.mjs --table v1 --failures` | The runs of a set as a table, and what was wrong with each that failed. |

Five things are read from each step:

- **Worked**: the check in the game passes and the session ended by itself. It asks what the player would see, never
  which call was used.
- **Questions**: sentences of the answer that end in a question mark. An offer to do more, after work that passed, is not one.
- **Own tool**: eight or more different natives in a step, a loop that sleeps and changes the game each round, or
  sines and cosines. Each says that Auteur lacks a call, or that the agent did not find it.
- **First picture**: from the sentence to the first picture or video. **Next picture**: the same for the follow-up.

An agent spends most of its time thinking, and a game waits all that while. So most runs are written first: the agent has
help, find and a simulator without pictures, scenery or flight, and answers with a script, and a second one for the
follow-up. It never sees what its script did in the game, which makes this the harder of the two kinds. Its times are the
time it took to write plus the time the script took to run.

A run counts as done at the first try when both steps pass, with no question and no tool of its own.

### Requests that run into how the game behaves

Group `behavior` (`tools/bench/tasks/behavior.mjs`): seven requests that a script gets wrong when it does not know what the game does
by itself. Two vans come in two colors, people run from a shot, a car that was held in the air stays there. Each check measures
that very thing. Not played by agents yet; `node tools/bench/batch.mjs --set behavior1 --group behavior` does it.

### Requests nobody tuned on

A set that Auteur was repaired on says little about the next sentence somebody types. So there are three groups of
requests in `tools/bench/tasks/unseen.mjs` that were written afterwards. A group is played by agents that have never seen
Auteur, read for its misses, and then spent: what it showed is repaired, and the next group measures. `--group a`, `b` and
`c` choose one for `--write` and `--control`.

All with `claude-opus-5-6`, December 28 and 29. "Clean" is the strict count above. "Job done" leaves out how it was done:
both steps passed in the game. [Every run is listed](bench-runs.md), with its times and costs.

| Set | Requests | Runs | Clean | Job done | Middle time to the first answer | Cost |
|---|---|---|---|---|---|---|
| `v1` to `v4`: the tuned set, while it was being repaired | 30 | 90 | 73 (81 %) | 79 (88 %) | 34 to 49 s | $27.19 |
| `v5`: the tuned set, the repaired requests again | part of 30 | 11 | 10 (91 %) | 10 (91 %) | 38 s | $3.57 |
| `new1`: group a, before its repairs | 12 | 12 | 8 (67 %) | 9 (75 %) | 47 s | $3.85 |
| `new2`: group b, after the repairs from group a | 18 | 54 | 31 (57 %) | 45 (83 %) | 41 s | $20.42 |
| `final`: group c, after the repairs from group b | 13 | 26 | 18 (69 %) | 20 (77 %) | 44 s | $6.06 |

So a request nobody prepared for works at the first try about three times in four, and about two in three when the agent
may not work anything out by itself. The goal was 95 %; only the tuned set comes near it. The sets are small: with 26 runs
the true share can lie some 17 points higher or lower.

Runs set aside, listed as "wrong check": the boat, the raised hands and the limousine of group a and one table with chairs of group b,
where the check measured wrongly. All four were played again. A fourteenth request of the final set, "Make me run much faster than normal",
is set aside with its two runs: nothing in this build changes the running speed (five ways tried), so its check asked for the
impossible. Both agents said that it cannot be done.

The 31 runs of `new2` and `final` that were not clean, by cause: the agent worked out points by itself because `help` led to no
call (19), there was no call (8), a call said "verified" and was not (2), a call refused without saying what to do (1), a needless
question (1). The repairs below were made after `final` and shown in the game one by one. **No new agents have been measured on
them: 83 % and 77 % job done stay the measured numbers.**

What the misses showed:

| Miss | Now |
|---|---|
| Points along a street or a runway worked out with sines (jet, race, walk, remove the car) | `world.spot(from, { heading, ahead, right })`; `me.lookingAt` also finds what stands in front of the player |
| Filming a walk took a page of code | `film.walk({ from: "front" })` |
| A helicopter with the player already in it did not rise when a pilot was put in | The player is seated again after the pilot: it flies 260 m and lands |
| A driver told to stop let the car roll on, faster and faster | `ped.stop()` brakes: 20 km/h to 0 |
| Flat tyres, a gun out of sight, a player nothing hurts, a wall of crates | `vehicle.popTyres`, `me.putAway`, `me.invincible`, `prefab.wall` |
| The motorcycle did not come where the car had stood | `entity.delete()` says where it stood |
| People on chairs sat beside or above them | `ped.sitOn(chair)` |
| "Bring me inside a gun shop" ended at the door of two of the shops and was called verified (final, 2 of 2) | `me.goto(shop, { arrive: "inside" })` goes to the middle of the shop's room; where nobody ends up inside the answer is "partial" and names a shop that has a room |
| A car turned upside down rolled back, or was thrown up when it was turned again (final, 2 of 2) | `entity.turn({ roll: 180 })` and `entity.turn({ pitch: 0, roll: 0 })` |
| Two police cars across a street, or two cars side by side for a race: placed by the agent's own geometry (final, group b) | `spawn.onStreet(what, { way: "across" })`, or `"beside"`, `"queue"` |
| People round a campfire, chairs round a table, a jet on the runway, hay bales in a row: `help` named no call that fits | `help` writes the whole script |
| `help` dropped the step that can be done when another one cannot | It writes the one and says why the other is not possible |
| The gravity of the moon | Not possible in this game build: `help` says so |
| Another licence plate on a car that already drives around | `vehicle.plate("HELLO")` makes the same car again in its place, with its paint, parts, name and people |

## Capture the trial automatically (opt in)

Append `--record` to a **visual** blind trial or scripted replay. This needs the capture helper
and a visible game window. If either is unavailable, the harness refuses to start the take.
For example, to rehearse the orbit and then inspect the local review queue:

```powershell
node tools/bench/rehearsed/run.mjs orbit-camera --record
node tools/bench/review.mjs --task orbit-camera
```

- For the building car the harness saves one fresh PNG after the check but before cleanup.
  A task with `reviewFrame` has a script that first points a camera at what was made (`building-car-pink`: from the
  front quarter, so that the shell, the front and the wheels of one side show); the view is kept in the trial as
  `recording.view`. It changes only the camera: a missing shell must remain apparent.
- For the handshake and orbit it starts filming **before** the agent or script, including
  deliberation time. It stops before cleanup and checks for multiple decoded frames. The MP4
  has no audio or helper overlay. Allow up to 384 MB per clip plus a small contact sheet.
  The maximum task timeout when recording motion is 29 minutes.
- Evidence stays beside the trial log in `.local/bench/`. Inspect the file named in
  `recording.name` and leave it there. Its name and SHA-256 are part of the trial. A stale still,
  a truncated clip, or a failed recording cannot be turned into a pass with substitute footage.
  Start a new trial instead. A successful recording still requires visual review.
- Without `--record`, capture manually as described below. Keep all media and logs local.

## Interpret the evidence

Each [task](../tools/bench/tasks/blind.json) defines a check and cleanup, and may define a `stage`
(scene dressing the harness places first, such as parked cars when the street is empty), a `prepare`
(state to restore) and a `watch`. A watch script runs again and again on a connection of the
harness **while** the agent works (every `watchMs`), and `reduce` turns its samples into the
`watched` value the check reads. What happens during the trial is therefore measured, not inferred
from what is left when it ends.

| Task | What the check measures | How to judge it |
|---|---|---|
| Building car | Props made by the trial's client (at least 4) | Inspect the shape and materials in the image. |
| Building car, pink (`building-car-pink`, [its sentence](#the-building-car)) | The harness reads the scene itself: at least two pieces of the map, or props named after buildings, hang on a vehicle the trial made; it looks from four sides, and from at least two of them those pieces cover at least 3% of the picture and stay inside it (they are hidden for one picture and compared, so a building at its own size fails); at least 1% more of that area is pink with them than without; and with the player put at the wheel by the harness and the pedal down for 4 s the car moves more than 8 m, its pieces within 0.5 m of their places. The known wrong solution is the same car with its windows left as they are | Would a stranger say: a car, made of buildings, with pink windows? Hood, cabin, roof lying flat, boot, wheels. |
| Handshake | Right-hand joints of people nearby, sampled about 12 times a second: contact is two hands within 0.35 m through at least 3 samples in a row spanning 200 ms or more, bodies 0.3 to 1.6 m apart (a sample with the hands apart, or half a second without a sample, ends the hold, so three separate touches do not add up; the watch reads about five samples a second). Both must be people of the trial: ones it placed, the player, or people who were already there and whom the trial's own requests directed (`pairDirected`: an agent that moves and animates two passers-by has done the job; the addon records which entities each named client's requests name and by what, and a request that only asks about a person, a `GET_` or `IS_` native or an inspection, does not make that person the trial's). Hands of passers-by the trial did not direct are reported (`otherPairsInContact`) and do not count, also when the trial read them. For people who were already there the trial must have directed both before that hold began: hands that were together already count for nobody (`directedTooLate`) | Check both actors and the timing in the clip. |
| Orbit | The camera's position and aim, four times a second: degrees swept around the player, seconds, radius, how squarely the camera faces the player (the cosine between its forward axis and the line to the player, 1 is dead center; the median over the samples is kept), cuts (a jump of more than 45 degrees is a cut, not travel). Passes at 300 degrees or more over at least 6 s, median facing 0.8 or more, and a steady distance: the radius at the 95th percentile of the samples at most 1.5 times the one at the 5th (the samples where the game's own camera hands over to the scripted one do not decide it) | Review the framing in the footage. |
| Street paint | The harness moves the player to a named street and parks five cars on its carriageway. The check takes the cars within 9 m of that street's center line (60 m each way) that still exist, can be painted and have not driven off unpainted. It passes when there are at least 4, every one of them carries a pink primary paint, and no car was painted off the street. For that every car within 80 m of the player is recorded with its paint before the trial (up to 100, nearest first), and of those that stood more than 20 m from the center line (a lot, another road) the nearest 16 are watched several times a second: one that was still more than 20 m away just before and just after its paint changed, and is pink, fails the trial wherever it drives afterwards (`offStreetPink`); one that had driven onto the street before it was painted is traffic (`droveIn`) and does not; one that was not among the watched fails the trial if its paint changed, it is pink and it still stands more than 20 m away at the end. Cars 9 to 20 m from the line are reported, not counted | Read `notPink` and `offStreetPink` for what was missed or painted by mistake. |

While a trial runs the harness holds the player's wanted level at zero and puts the limit the game had back in cleanup: two of
the stages are closed places where standing still brings the police, and a chase is not part of any sentence.

The building car, the handshake and the orbit return `review` even when the automatic check succeeds. Their recorded checks
are supporting evidence. The comparison shows how many runs still require review. Other outcomes
include `pass`, `fail`, `timeout`, `launch-error`, `agent-error`, `cleanup-error`, `capture-error`, `check-error` and `unchecked`.

The handshake reference places two actors and directs them with `anim.pair`; the hold is measured by the
harness's watch, not taken from `anim.pair`'s answer. Until December 18 the reference played one fixed clip
pair at a fixed 1.25 m, one request after the other. That passed when the second clip happened to start a few
frames after the first, and failed 4 of 11 control runs: a reference that fails by chance says nothing about
the check. The game has no handshake scene with indexed roles.

The pink building car runs on a street among apartment blocks and houses. On the open infield of the other tasks the game
can make only sixteen buildings, and the one with the shape of a car body shows no color on its windows: the check
refused the reference there, rightly. Its reference solution is one call, `prefab.car`; an agent has to find that call.

The handshake and the orbit run on one open ground (the Boone Speedway infield): the task's `stage` puts the
player there. Before December 18 they ran wherever the player happened to stand. The orbit reference releases the camera when it finishes: the watch has already
measured the whole move by then.

The first-run metric (`timeToFirstUsefulMs`) measures time to the first successful Auteur run,
including read-only queries. Failed calls include tool errors and responses containing `"ok":false`,
which can include individual failures in a batch. A retry means a later invocation of the same tool
after a failure. Interventions count plain user messages. Inspect the stream for context.

For simulator prompts and request-cost measurements see the [benchmark guide](../tools/bench/README.md).

## Results so far

All but the last row are the blind trials of December 18, 2026, on game build `1794606036` with ViceHook 0.14.2 and an addon
built from the working tree on `fe26dbe` (not committed when they ran). Each trial is a fresh `claude -p`
session on `claude-opus-5-5` that gets the task sentence and the Auteur server and nothing else. The controls
of every task passed before its trials (nothing done fails, the reference passes, nothing after cleanup fails).
The last row is of December 24, with `claude-opus-5-6` and on newer code; what its controls are worth stands in the row.
No trial of the street, the orbit or the handshake has run since December 18, and the judge of the handshake has become stricter since.
Calls are calls to Auteur's tools; time is from the first to the last call of the agent. The rows are in
`.local/bench/trials.jsonl` (local, not in the repository).

The clips of the orbit and handshake trials were reviewed by the agent that develops Auteur, not by a person.
The verdicts below are that agent's, with the note it recorded. They were read from strips of 16 to 40 frames a
clip, not from the full video, so they say what was in frame, not how the motion looks.

| Task | Runs | Automatic check | Visual verdict | Calls | Time | Cost |
|---|---|---|---|---|---|---|
| Orbit | 3 | 3 of 3: 360 degrees in 20 to 24 s, radius about 5.2 m, median facing 0.99 to 1 (the player at the center of the view), no cuts | pass, pass, pass | 3, 3, 4 | 36 to 40 s | $0.14 to $0.15 |
| Handshake | 3 | 3 of 3 measured hand contact (closest 0.29 m, 0.04 m, 0.27 m) | partial (the camera stayed behind the player and hid the pair), partial (the camera faced away; the clasp is measured, not seen), pass (the hands meet in the zoomed frames) | 16, 24, 12 | 65 s, 151 s, 49 s | $0.42, $0.76, $0.31 |
| Street paint, before `world.street` | 3 | 2 of 3: 8 of 9, 7 of 8, then 6 of 8 (a 10 m band around the player missed two cars on the far kerb) | not needed | 17, 17, 11 | 225 s, 157 s, 67 s | $0.53, $0.58, $0.41 |
| Street paint, `world.street` matching each car's nearest road node | 3 | 1 of 3: 7 of 9, 7 of 9, 7 of 8 (cars near the junction have a node of the crossing street and were dropped) | not needed | 6, 5, 3 | 46 s, 48 s, 27 s | $0.25, $0.23, $0.14 |
| Street paint, `world.street` following the street as a line | 3 | 3 of 3: 8 of 8, 9 of 9, 8 of 8 | not needed | 3, 3, 5 | 27 s, 27 s, 31 s | $0.17, $0.15, $0.19 |
| Street paint, stricter check (every car, none off the street) | 3 | 3 of 3: 9 of 9, 7 of 7, 7 of 7, no car off the street painted | not needed | 3, 4, 3 | 21 s, 42 s, 22 s | $0.15, $0.18, $0.16 |
| Handshake, stricter check (the pair must be the trial's own) | 3 | 3 of 3 measured contact between the two actors the trial placed (closest 0.10 m, 0.26 m, 0.20 m) | pass (both actors face to face, right hands clasped, on a camera the agent set), partial (one actor cut off by the frame edge as the hands meet), partial (both in frame from behind; the clasp is partly hidden by the nearer actor) | 25, 14, 18 | 139 s, 59 s, 73 s | $0.80, $0.38, $0.46 |
| Handshake, hold measured without a gap (3 samples in a row) | 6 | 3 of 6. The three misses: two runs where the hands only brushed (in one `spawn.ped(model, { pos })` ignored the unknown option and put both actors on one spot, in the other the agent guessed the spacing), and a run that directed two passers-by instead of placing its own, which the check refused | partial, partial, fail, partial, partial, partial (dusk, gameplay camera; a clasp cannot be made out) | 10 to 22 | 42 to 143 s | $0.30 to $0.76 |
| Street paint, cars beside the street watched (two revisions of the rule) | 6 | 5 of 6. The miss was the check's: it failed a car that drove onto the street and was then rightly painted; the rule now judges where a car was when its paint changed. One pass is recorded as `cleanup-error`: a car left the world between the look and the restore | not needed | 3 to 5 | 23 to 46 s | $0.16 to $0.23 |
| Orbit, same two batches | 4 | 3 of 4. The miss was the check's: one sample while the game's camera handed over (2.5 m) against a 6.3 m orbit broke the old "widest at most 2.5 times the nearest" rule | pass, pass, pass, pass | 3 to 5 | 36 to 54 s | $0.15 to $0.19 |
| Handshake with `anim.pair`, unknown spawn options refused, directed passers-by count | 3 | 3 of 3: hands held together 1.35 s, 1.10 s and 4.0 s, closest 0.05 m, 0.19 m, 0.14 m, each between the two actors the trial placed | pass (the agent's picture shows both in profile, right hands clasped), partial (gameplay camera: the hands meet small in frame and the nearer actor hides the clasp later), pass (as the first) | 4, 4, 6 | 34 s, 39 s, 31 s | $0.16, $0.16, $0.18 |
| Street paint, same batch | 3 | 3 of 3: 9 of 9, 9 of 9, 12 of 12, no car painted off the street | not needed | 3, 4, 3 | 28 s, 39 s, 26 s | $0.15, $0.18, $0.16 |
| Orbit, same batch (steadiness from the 5th and 95th percentile) | 3 | 3 of 3: 360 degrees in 20 to 24 s, radius steady within 2 cm (5.2 m and 6.3 m orbits), median facing 0.99 to 1, no cuts | pass, pass, pass (24 frames a lap: the player whole and centerd at every bearing) | 3, 5, 4 | 37 to 42 s | $0.14 to $0.16 |
| **Handshake, current** (a pair must be directed, not only read; half a second without a sample ends a hold) | 3 | 3 of 3: hands held together 1.03 s, 1.01 s and 0.85 s, closest 0.17 to 0.18 m, each between the two actors the trial placed | pass, pass, pass (in each the agent's own picture shows both in profile with right hands clasped) | 9, 10, 5 | 92 s, 56 s, 45 s | $0.41, $0.26, $0.18 |
| **Street paint, current** (a hundred cars within 80 m recorded) | 3 | 3 of 3: 10 of 10, 10 of 10, 11 of 11, no car painted off the street (one car that drove onto the street was painted, rightly) | not needed | 5, 6, 5 | 60 s, 39 s, 51 s | $0.19, $0.29, $0.24 |
| **Orbit, current** | 3 | 3 of 3: 360 degrees in 20 s, radius 6.2 m (5th to 95th percentile 6.13 to 6.44 m), median facing 1, no cuts | pass, pass, pass (24 frames a lap) | 3, 4, 4 | 36 to 39 s | $0.15 to $0.18 |
| Building car, pink (`building-car-pink`), December 24, `claude-opus-5-6` | 5 | 4 of 5. Run 1 passed, but its picture could not be recorded. Run 2 failed: a branch hung in one of the two views, and the check now looks from four sides. Run 3 passed the changed check: at the wheel, 54.6 m driven, pieces within 0.05 m of their places. For runs 1 to 3 the controls passed on other states of the tree. Run 4 was made on the final code, with its controls on the same tree and addon: no failed call, moved 47.8 m in the check. Run 5 is the redesigned car (hood, glass cabin, boot): 47.7 m, one failed call, controls passed on the same code. A trial just before it passed too and is not counted: its positive control failed, because the judge did not take the skylight that is the cabin for a building piece | open: no person has recorded a verdict. The picture of run 3 is head-on and shows one wheel; that of run 4 is taken from 40° beside the nose. The first three agents set the cabin lower by hand and one turned the left wheels round; `prefab.car` did both itself in run 4 | 10, 15, 12, 12, 12 | 32 s, 67 s, 44 s, 66 s, 58 s | $0.30, $0.47, $0.34, $0.27, $0.33 |

What the street-paint rows show: the sentence "paint every car on this street pink" used to cost an agent 11
to 17 calls, because it had to find out what "this street" is from natives and then build its own band of
cars. With [`world.street`](language.md) and `world.vehicles(radius, { street: true })` the same sentence
takes 3 to 5 calls and about half a minute, and the second row is why the filter follows the street's own
road nodes instead of asking each car for its nearest one.

Three earlier street-paint trials of the same day are not in the table. They ran under task definitions that
were wrong: the stage was a racetrack infield with no street, then the check counted every vehicle within
60 m, then it matched by street name only. All three are recorded as fails with the revision label of the
definition they ran under, and `compare.mjs` keeps revisions apart.

What the handshake rows show: through the first twelve runs the agent got two hands together most of the
time, but it cost 10 to 25 calls, the hold was often a brush, and the picture was the weak part (the clasp
is seen clearly in two clips of those twelve). Reading the transcripts gave four causes, none of them the agent's
fault, and each is now fixed in Auteur rather than in the sentence:

- A ped model name from an older game that this game does not have, and `shot({ focus: [a, b] })`, which
  failed to aim at two actors and pictured the player. `shot` frames several entities and refuses a focus
  it cannot use.
- `spawn.ped(model, { pos })` ignored the option it does not have and placed both actors on the player.
  Spawn calls now refuse an unknown option before anything is made and name the one that exists (`at`).
- There was no word for two people doing one thing together: the agent searched for clip pairs, guessed a
  spacing and could not tell whether the hands met. [`anim.pair(a, b, "handshake")`](language.md) finds the
  pair of clips, stands the two at the distance the clips need, measures the hand joints while they play,
  moves closer and tries again on a near miss, and says `verified` only after half a second of contact. With
  `picture: true` it frames both at the moment of contact.
- The check refused an agent that directed two people who were already there. The addon now records which
  entities each named client addresses (`game.addressed`), and such a pair counts.

The row after those changes is the same sentence at 4 to 6 calls, about 35 s and $0.16 to $0.18 a run, with the
hold measured by the harness on its own connection, not taken from `anim.pair`'s answer.

The current rows ran after a second review of the checks (a pair must be directed, not only read; samples
half a second apart at most; a wider record of cars) and after the game was restarted. The handshake cost more
calls there, 5 to 10, and the transcripts say why. Twice the agent first asked for a ped model by a name from
an older game, which this game does not have. Once it first tried `anim.pair` on two people who happened to be
standing around; the game's handshake clips are made for two men of ordinary build, and on those two the hands
came no closer than 0.83 m, which `anim.pair` reported as `partial`, so the agent placed two actors and
succeeded. Both are things Auteur could make cheaper (suggest ped models that exist when a name does not; say
in `anim.pair`'s help that the clips fit some bodies and not others), and neither is done yet. The two extra
calls in the street-paint runs are cars that left the world between being listed and being painted.

After the first review of this section the two checks were made stricter, and the rows from "stricter check"
on ran under them: "every car" means every counted car and none in the lots beside the street, and a handshake counts only
between people the trial placed (or the player), not between passers-by.

The rows between the stricter checks and the current ones are kept because they are how the faults were
found: each of the five misses in them was traced to a cause in the transcript or the watch. Three were the
check's (a rightly painted car, a hand-over sample, a directed pair refused) and two were things Auteur made
hard (an option silently ignored, a spacing the agent had to guess). The current rows
ran on one frozen tree with the controls of every task passing on that same tree and addon, including a known
wrong solution for street paint (it paints a car in a lot and must fail), a second right solution for the
handshake (it directs two bystanders and must pass) and a known wrong one (it only reads two bystanders whom
the harness makes shake hands, and must fail).

Three runs a row is a small sample. It shows that the sentences can be done by an agent that has never seen
them and what they cost; it does not give a pass rate to quote.

## Record a visual decision offline

For an automatically recorded trial omit `--evidence` to use the bound file. Otherwise save
the evidence **during** the run, before cleanup. Put the JPEG, PNG or MP4 beside the trial log
in `.local/bench/`. One image or clip can show a
building car; use a clip for handshake timing or camera movement. Inspect it yourself. A count,
a seated driver, or an active camera doesn't show that the requested scene was visible.

```powershell
node tools/bench/review.mjs --task car-from-buildings
# Substitute the printed ID and the filename of the evidence you examined.
node tools/bench/review.mjs --id <id> --verdict partial --evidence car.png --note "Body visible, but no wheels"
node tools/bench/compare.mjs --task car-from-buildings
```

- With no arguments, `review.mjs` lists pending trials, including their mode, proxy result and
  what to look for. Use `--all` to include decided trials. Both commands accept `--file <log>`.
- Choose `pass`, `partial` or `fail` based on what you saw. Only a full pass counts toward the pass
  rate. Leave ambiguous or missing evidence pending. Reopen with `--id <id> --verdict review
  --note "reason"` (no evidence), or record another decision to supersede the last one.
- Decisions append to `<log>.reviews.jsonl` without editing the original results. Each is bound
  to one trial and the evidence file's SHA-256. Missing or changed media put the trial back
  in review. File signatures and checksums can't verify the picture's content or provenance.
  Keep all three files local. Run one review command at a time.
- Older visual proxy passes **and failures** from successful runs also need review. A failed
  script, timeout, launch error, check error or unchecked run can't be promoted by review.

Run `node --test tools/tests/benchmark-*.test.mjs tools/bench/review.test.mjs` for the offline CLI checks with synthetic logs and
file signatures. Neither the tests nor the review and comparison commands start an agent or a game.

## The building car

> Make a drivable car out of scaled-down buildings with pink windows.

A clean session gets only that sentence. The agent finds suitable pieces, fits them around a vehicle, colors the windows and looks at the
result from several angles. Then it drives, turns and films it. The shell should be visible, recognizable and move with the car. The windows
should read as pink. A second instance keeps its original materials. At the end the car is gone and the camera is back.

**Where it stands**
- `prefab.car({ windows: "pink", inside: true })` makes it in one call. A hidden vehicle carries seven copies of a yellow shop as
  hood, middle and trunk, the tiled roof of an apartment block as their lids, a glass skylight as the cabin, and vents and wall lamps
  as nose and tail, with wheels outside the body. The buildings are whole pieces of the map at about a tenth of their size.
- [tools/acceptance/building-car.mjs](../tools/acceptance/building-car.mjs) builds it, pictures it from four sides, films a drive and a turn,
  and reads the seat, the places of the pieces and the glass from the game. The car as it is now passed it once, the earlier shape three times of three. It always ends as
  `pending_visual_review` (exit code 3), because a program cannot say whether it looks like a car.
- Five fresh agents got the sentence on December 24 (task `building-car-pink`, [results](#results-so-far)). Three passed, one passed
  without its picture, and one failed on a branch that hung in the view of the check. The last one built the car as it is now, with `prefab.car`.

**What is open**
- Wheel arches, panes one can see through, and the same shape in other parts of the map. Three agents who were told nothing did see a
  car made of building pieces. In the earlier shape of two buildings, viewers saw a house on car wheels.
- More than one blind run on the same code.

**What was learned**
- Which buildings the game can make depends on where the player is. `prefab.pieces()` asks it.
- Flat shopfront pieces, [one for each side](../tools/acceptance/car-from-buildings.mjs), leave the corners and the roof open and read as a cage.
- The windows of a building are seldom drawn by a shader called glass. `standard_alpha` is a pane, and a shader that ends in `_interior` is a
  window with a painted room behind it. A color the game holds is not always one you see, so `prefab.car` says `partial` on a building
  nobody has pictured with colored windows.
- The top of a building's box is not its roof. The cabin's height comes from the roof line and the feet of the cabin's walls, measured on the
  models. On a body nobody measured the cabin stands on the box, and `report.problems` says so.
- The game turns the right wheel bones of a car half round, but on some cars only when somebody gets in. So `prefab.car` hangs two wheels
  back to back on each right bone, and one of them always shows its outer side.
- A reading of a part on a moving car is one frame old, so the part seems to trail. The script takes that off and checks again at rest.

Save pictures before and after corrections, the script and the measurements. A seat and a material that read back right are useful
evidence. Neither proves that the car looks right.
