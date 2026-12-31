# How your agent starts the game

Auteur needs a running game. When there is none, your agent starts [one of Auteur's own](#a-game-of-auteurs-own): with its own settings,
saves, mods and caches, so that yours stays as it is. It uses your game when you say so, when you want to play, or when it already runs.
How you start yours is asked once and kept on your computer.

## What happens

| When an agent needs the game | It is told |
|---|---|
| A game runs | Whose it is, and in yours: to ask you before it closes it or starts another. |
| It is closed, and your launcher can start a second set of settings | The command that starts Auteur's own game. After it, how you start yours, for when you mean that one. |
| It is closed, and your launcher cannot | That it cannot, and to ask you before it starts your game. |
| Your setup is saved | How you start your game, what you want each time, and the notes: short ones in full, long ones by title. |
| Only the folder is known (`sync.ps1` saved it) | The folder, and to ask you only how you start the game. |
| Nothing is saved | To look for likely installs, ask you what you use, and save the answer, with the call that saves it. |

This comes with `status` and with the error of any call that needs the game: in full the first time, then as one line. `setup.get()` gives
it at any time. When a program from the saved folder already runs but no Auteur answers, the agent is told to look before it starts
anything, because a game that is still loading does not answer yet.

The server only keeps and tells. It starts nothing and changes no launcher: the agent runs the command with its own tools.

## A game of Auteur's own

| | |
|---|---|
| Start, in Auteur's folder | `powershell -ExecutionPolicy Bypass -File tools\game.ps1 start -Lane own -Wait` |
| End | `powershell -ExecutionPolicy Bypass -File tools\game.ps1 stop -Lane own` |
| Where it is | `.local\lanes\own` in Auteur's folder: about 4 GB, copied from the launcher at the first start, with no game running |
| Picture | Your graphics settings, without generated frames, HDR, motion blur, vignette, ray reconstruction or overlay; 2560x1440, at most 60 pictures a second |
| Saves | A copy of yours from the first start. `reset -Lane own` takes a new copy |
| Mods | ViceHook and Auteur, none of your others |

It starts behind your windows and silent; recordings have their sound. `-Front -Sound` starts it like any game, and a saved wish for a
window or for sound does the same. `-Set "draw_scale=80%;frame_rate=30"` changes graphics settings for one start, by the names in the
launcher's `settings.ini`.

This works with Tequila. For another launcher the agent looks whether it can start a second game with folders of its own, and saves the
command with `setup.save({ own: "..." })`; what it starts needs `AUTEUR_PIPE=\\.\pipe\auteur-own` in its environment, which is how a session
tells the two games apart. `setup.save({ own: false })` says that the launcher cannot. [`tools/launchers.json`](../tools/launchers.json) lists the
launchers that need no looking.

When your game runs and a film needs a setting it does not have, the agent asks you: close yours and film in Auteur's own, start that one
beside yours (two games need about twice the memory), or film in yours as it is. With both running, a session speaks to yours unless it
began in Auteur's own; `setup.use("own")` and `setup.use("user")` change that. Work that began in Auteur's own game never goes on in yours by itself.

## The calls

They all work in a `run` script with the game closed.

```js
await setup.save({ name: "My launcher", location: "D:/Games/Launcher", start: "Open launcher.exe, choose the game, press Play", version: "1.4" })
await setup.note({ title: "Graphics presets", text: "Low, Medium and High, under Settings > Graphics" })
return await setup.notes("graphics")
```

| Call | What it does |
|---|---|
| `setup.get(name?)` | The setup with its notes, and `next`: what to do when something is missing. |
| `setup.use("own")`, `setup.use("user")` | With two games running: which one this session speaks to. |
| `setup.save({ ... })` | Saves only the fields you give; `null` clears one. `start` is a command, or the steps in words. `own` is the command for a game of Auteur's own, or `false`. Another `name` makes another setup, and `default: true` makes it the usual one. |
| `setup.prefer({ ... })` | Saves what you always want ([below](#what-you-always-want)). Without anything it lists every preference. |
| `setup.check()` | What is wrong with the install, each with the next step ([install.md](install.md#when-something-does-not-work)). |
| `setup.note({ title, text })` | Writes a note, or replaces the one with that title. The title alone confirms that the note still holds. |
| `setup.notes(words)` | The notes that hold all of the words, in full. |
| `setup.forget({ note })`, `setup.forget({ setup })` | Removes a note, or a whole setup. The answer holds what was removed. |

`help("start the game")`, `help("graphics presets")` and `help("launcher settings")` bring up the same notes.

## What you always want

The first time an agent needs a closed game, it is handed one short question for you: window or full screen, sound or silent, pictures or
video. If the game already runs, the question comes with the first result it shows you. It is handed out once, over all sessions, whether
you answer or not. Without an answer the defaults hold. Say "never ask" and that is kept too. If you saved a wish before, you are not asked.

You can say any of these at any time; the agent saves it with `setup.prefer`, and every later session follows it:

| Preference | Values | Default | Who follows it |
|---|---|---|---|
| `window` | `"windowed"`, `"borderless"`, `"fullscreen"` | as the game is set | the agent, when it starts the game |
| `sound` | `"on"`, `"silent"` | `"on"` | the agent, when it starts the game (`AUTEUR_SILENT=on`; recordings keep their sound) |
| `show` | `"pictures"`, `"video"`, `"both"`, `"nothing"` | `"pictures"` | `capture.show()` |
| `ask` | `"never"`, `"when unclear"`, `"before big changes"` | `"when unclear"` | the agent |
| `overlay` | `true`, `false`: Auteur's text on the screen | `true` | `shot`, `capture.sheet`, `burst`, `clip`, `start` |
| `videoWidth`, `videoFps` | 320 to 3840, 5 to 60 | 1280, 30 | `capture.clip`, `capture.start` |
| `folder` | a full path | `build/captures` | every picture and clip that is kept as a file |

An option in a script goes before a preference. When a call took something from here, its answer says so in `fromPreferences`. An agent
reads the preferences when it connects and in `status`. They hold for all setups. A wish that has no value here is text:
`setup.save({ preferences: "..." })`.

## When the launcher changes

Each note has its date and the version it was seen on. Auteur also remembers what some of the launcher's files looked like: those named in
`files`, or else up to eight programs directly in `location`. When one has changed, or another version was saved since, the note comes back
marked "may be outdated: check it again". A version file is the best choice for `files`. A file up to 64 KB counts by what is in it, a
larger one by its size and time.

`crashLog` names the launcher's crash log, or the folder it is in. `status` then says whether a game that is gone had crashed. It reads
entries in the form `unix time <seconds>, process <id>` with the reason on the next line.

## Where it is kept

In `auteur.setup.json` in Auteur's folder, beside `auteur.local.json`. It is not in git and goes nowhere by itself. Your agent reads it,
so keep passwords and tokens out of it. An empty-looking `auteur.setup.json.asked` beside it means that you were asked what you like. When
you move to a new folder of Auteur, copy `auteur.local.json` and everything that begins with `auteur.setup.json`.

Several sessions can write at the same time: each change reads the file again and replaces it in one step. A file that cannot be read is
reported and left exactly as it is, and nothing is saved until it is repaired or moved aside.

`AUTEUR_SETUP` names another folder in which the server looks for both files.
