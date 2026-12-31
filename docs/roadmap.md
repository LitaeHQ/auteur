# Where Auteur is going

**Say what you want in the game. Your agent makes it, checks it and shows it, and nobody has to know how.**

It is for two things above all: making films and other content in the game, and doing whatever you like in it in plain words, where you
would otherwise open a mod menu.

Auteur can already do a great deal. What counts now is how easily it goes. Something is finished when an agent that has never
seen Auteur does it on the first try, without building a tool of its own. [Status and limits](status.md) says what works today.

## Six promises

| | The promise | Today | Next |
|---|---|---|---|
| 1 | **Ready at once.** From a closed game to the first picture without a detour. | Your launcher, how you start it and what you like are asked once and remembered. A release needs no Visual Studio. One call adapts Auteur to an updated game, tried on altered copies only. | A game of Auteur's own, so that yours stays as it is. A real update of the game, and an install on another PC. |
| 2 | **Plain words are enough.** You describe it, the agent finds it. | 94 in 100 new requests find their calls, and most get one script for the whole of it. Every error names the next step. | Seven in ten need two lookups or fewer; that has to be nine. A new agent does eight in ten new requests on the first try; that has to be nearly all. |
| 3 | **One shot, one description.** The agent says what the shot is, not how to record it. | One description serves the rehearsal, the live take and the exact film, and Auteur says which fits. | Several shots cut to one film from one description. |
| 4 | **People do what you picture.** Body, face and clothes. | A whole performance is one animation, walking included. Faces stop at any moment, and lips follow the words. Outfits are found by color, print and length. | Clothes that never go through each other. Performances with things in the hands. |
| 5 | **Trying again is cheap.** Change one thing, see it in seconds. | A scene is put back in seconds, after a restart too. After a small change only the changed pictures are filmed. | Joins nobody can find. "Undo that", whatever it was. |
| 6 | **Done means done.** What Auteur reports is true. | Effects are read back from the game, and 95 in 100 checks pass in one run. Auteur judges whether a picture looks right, and is right nine times in ten. | All checks pass in one run. A verdict that is right 95 times in 100, with repairs that work. |

## How we know

A new agent gets an ordinary request and nothing else, and we look at five things:

- Did it work the first time?
- How many questions did you get?
- Did the agent have to build something Auteur should have had?
- How long until the first picture?
- How long until the next one, after "change that"?

Whatever goes wrong in real use comes first, and is repaired for everyone rather than for that one request. [Blind trials](bench.md)
repeat such requests after a change.

## This cycle

In December an agent made a 54 second film with Auteur, start to finish. It got there, but it had to build its own editor, arm rig, film
light and script runner on the way. These are the gaps it showed, in the order in which they are worked on. Each is repaired
[at its cause](../CONTRIBUTING.md#fix-the-cause-not-the-case), not for that one film.

### Where it stands on December 31

"Done" is what the last column of the item asks for. All of it together passed the offline tests and 14 of the new checks in the game;
the full run there has not been done on it. In the simulator one line is open: no check calls `phone.screen` yet. [Status and limits](status.md) has the evidence.

| | Item | Stands | Missing |
|---|---|---|---|
| 1 | A game of Auteur's own | Nearly | It starts, and no file of the launcher changed. No film was made in it yet. |
| 2 | Ready to film on any settings | In part | At 30 frames a second a car that drives by itself is 3 to 4 m further on live than frame by frame. Frame generation by DLSS never ran. |
| 3 | Held saves stay held | Done | |
| 4 | Help knows everything there is | Done | About 35 calls have no text yet. |
| 5 | Nothing goes wrong in silence | Nearly | The planning calls have to be measured again. What happens to other people and cars is told only when switched on: the game has not shown it. |
| 6 | The agent knows how the game behaves | In part | `help` brought the right fact for 5 of 17 requests in new words. New agents have not tried it. |
| 7 | Scripts and data from files | Done | |
| 8 | Turn anything any way | Done | |
| 9 | What is borrowed is given back | Nearly | All seven endings gave the street back. After several cutscenes in a row it was once less sharp; the cause is not known. |
| 10 | Editing, built in and open | Nearly | Three shots from one description became one film in the game. A shot filmed again was put in its place offline only, and no real editor has opened the timeline. |
| 11 | Light for film | Done | Shown with one car. The lamp's check, a face in a car in the shade through a moving take, passed in the game. |
| 12 | Acting while seated | In part | Any clip on any seat works. A driver who waves does not work every time and is left out. |
| 13 | Gestures on the beat | Done | |
| 14 | Which way a thing faces | Nearly | 78 of 80 answers were right, but for 59 of 139 new props the answer was "unsure". |
| 15 | The game's own sounds | Done | |
| 16 | The phone is yours | Done | Leaving by the game's own menu with a message on the phone is untried. |

Begun and not in yet, each with work to go on from: undo of whatever it was, clothes that go through each other, joins in a film, the
judge's repairs, missions that wait for the player.

### Your game stays yours

| | What | Done when |
|---|---|---|
| 1 | **A game of Auteur's own.** The agent starts one with its own settings, saves, mods and caches, set for clean pictures: no frame generation, HDR, motion blur or overlay. Your settings and saves are only read. It uses your game when you say so, when you want to play, or when it already runs. If a film then needs settings your game does not have, the agent asks before it closes anything or starts a second game. The test games of `tools/game.ps1` work this way already; `status` still sends agents to the way you start your own. | An agent that is only asked for a film leaves every file of your launcher as it was. A launcher that cannot start a second set of settings is said to be one, and the agent asks. |
| 2 | **Ready to film on any settings.** One check before every kind of recording: frame generation, frame rate and its limit, HDR, ray reconstruction, motion blur, overlays, the size and shape of the window, free memory. It changes what can be changed for the take and put back. For the rest it takes another way, such as playing at half speed and speeding the film up, or says in one sentence what to change. | The recording checks pass with each of these settings on and off, and no take fails halfway for a reason that could be read before it began. |
| 3 | **Held saves stay held.** Today a hold ends when the agent's connection does, and the game then saves. It has to last for the time asked, through a new connection too, and say so when it has ended. It still ends by itself when no agent comes back. | The save files are the same before and after a job of many separate connections. |

### Right the first time

| | What | Done when |
|---|---|---|
| 4 | **Help knows everything there is.** Methods that come with an answer or a shorthand count too: today it says that there is no `Entity.scale`, and there is. The list is made from the language itself, not kept by hand. Plain wishes such as "make a chair bigger" find the call before a wiki page. | Every method an agent can call is found by its name. |
| 5 | **Nothing goes wrong in silence.** A call refuses a value it cannot use, and names what it did besides what was asked: the player was put in the new car, your own car was cleared away, something already stands there. Gone through for all calls, not only for those that failed. | Wrong values for every option of every call are refused, and side effects are in the answer. |
| 6 | **The agent knows how the game behaves before it begins.** People step aside for each other, a driver's hands belong to the wheel, a car and a crowd never do the same thing twice. Such facts stand with the calls they touch, each written once. | New agents get requests that run into such a behavior right on the first try, without a call made for them. |
| 7 | **Scripts and data from files.** A long script, or thousands of numbers for an animation, is handed over as a file instead of being typed into the request. | A script of any length runs with a data file beside it, over the usual connection. |
| 8 | **Turn anything any way.** Tilt and roll in degrees for everything that has a heading, read back like the rest. | It holds for objects, vehicles and people, or the answer says why not. |
| 9 | **What is borrowed from the game is given back.** After one of the game's own cutscenes the rest of the world stayed without textures until a restart. Find out why first, then make sure that scenes, cameras and loaded places are let go when a script ends, also when it fails. | The world loads as before after each kind of scene, without a restart. |

### Content from start to finish

| | What | Done when |
|---|---|---|
| 10 | **Editing, built in and open.** Built in: order, trim, speed, crop, color, titles, music, voice and loudness, with a check for frozen, dark, flickering or repeated pictures, sound that is off, and words that are cut short. `film.cut` does the first half on a branch that is not merged yet. Open: the same edit also comes out as clean files and a timeline that other editors read, so an agent can go on with its own tools, or with another app it is connected to, such as DaVinci Resolve. Auteur needs no special part for any one of them. | One description gives a finished film. The same edit opens in another editor with nothing missing, and a shot that is filmed again takes its old place in both. |
| 11 | **Light for film.** A lamp with brightness and color that stays with a person, a car or a place, without flicker, by day too. Stills at several hours side by side, to choose the sun. | A face in a car in the shade is lit evenly through a whole moving take. |
| 12 | **Acting while seated.** Sit on anything with any clip, at the right height, with something in the hand. In a car the hands are free to act and go back to the wheel after. | Nobody floats or sinks in, on chairs, stools, loungers and car seats, and a driver can wave. |
| 13 | **Gestures on the beat.** Say where the hands are and when, and get one smooth clip that fits the words, standing, walking or seated. | Hands reach their marks on time and move without a jerk at 60 pictures a second. |
| 14 | **Which way a thing faces.** The agent knows the front of a prop, and which sides have no surface. First comes what the game already has: where people sit on it, how the game placed it itself, and its shape. | It is right for props nobody looked at before, and says so when a thing has no front. |

### New in the game

| | What | Done when |
|---|---|---|
| 15 | **The game's own sounds.** Find them in plain words, listen, play them at a place or on something that moves, and use them in a film. The game's scripts load whole sets of them, but by number, so the catalog has to be made by listening. | "The beep of a truck in reverse" is found, heard and in the film, without a recording from traffic. |
| 16 | **The phone is yours.** Open it, use it and change it: messages, contacts, calls, photos, wallpaper, and in the end screens and apps of your own, for the player or anybody else. Today Auteur opens it by its button and reads its messages, no more. The game has calls to take it out, change its state and use its camera; none that writes is known yet, so finding out what its screens are made of comes first. | A message of your own arrives, is read and answered on the real phone, on camera. Then the same for a call, a photo and a screen of your own. |

## Later

A performance taken from a video of a real person, with body and hands. New things to do in the game get their place here once they are
chosen. They have to keep the same six promises.
