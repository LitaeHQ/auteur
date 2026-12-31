# The phone

What the player's phone is made of, build 1794606036 (1.0.2.1), and how `phone.*` puts something of your own on it.
"Read" means: it stands in the game's scripts. "Seen" means: it happened in the game.

## Messages

| What | How it is known |
|---|---|
| A message is a key in a fixed table of the game. The record names its thread, its sender, its text label and whether it has answers. Nothing can be sent that is not in that table | read |
| `_GET_TEXT_MESSAGE_DATA(key)` gives the record, `_GET_MESSAGE_THREAD_DATA(thread)` the thread, `_GET_MESSAGE_FOR_CHARACTER(key, character, 1..3)` the message that is each answer | read |
| No native writes a message. A script object does, the message service (class `0x8AA3A8529A0B53B0` in the shared program): one function adds a message by its key, one takes it off, one gives an answer. Missions use the same functions | read; adding and taking off seen, Dec 31 |
| The save holds for each message its key and its state (unread, read, which answer), and the order of the threads | read; both tables found and compared, Dec 31 |
| `_GET_PERSCHAR_NAME(contact)` gives the label of a contact's name, `_GET_PERSCHAR_DISPLAY_NAME(contact)` the key of their picture | read; the second gave no text, Dec 31 |

So a message of your own is one of the game's that this story has not sent yet, with other words under its text label. The
game's own service puts it on the phone, so the card, the sound, the badge, the thread and the answers are the game's.

Seen in a video on December 31: the card with the name and the words, then `me.press("phone")` while the card was up, which
opens the thread at the answers with the last one chosen; `menu up` and `menu select` sent the first, and it was read back as the answer.

What follows from that:

- The sender is one of the game's contacts. `name` changes how that contact is called, everywhere on the phone, while the message is there.
- At most three answers, and only as many as a message of that contact has.
- The saves wait while the message is on the phone, the one of the pause menu too. `phone.clear()` takes it off and puts back
  what the save holds: every message, whether it was read, and the order of the threads.

## Calls

A call is a recorded conversation, played by a script object, the manager of calls (class `0x60ECDD69FF648E68` in `gamemodes`).
It has a function that queues an incoming call, and one that answers and hangs up. A call needs a conversation that exists in the
game: without one it ends at once (read). With two of its flags the game waits for a reply after the recording for as long as it takes, so
the line can be kept open without the recorded words.

Seen on December 31: a queued call rang with the game's card after 1.5 s, was answered, spoke its recording and ended by itself; a second one, its
recording stopped at the first word, stayed open for 12 s until it was hung up.

While the line is kept open the game believes that it waits for a reply: ACCEPT and DECLINE stand beside the card, and the clock of the call
stands still at 00:01. What these two do then was not tried.

The phone button (`INPUT_PHONE`, up on the D-pad) answers, once its picture stands beside the card: pressed 4 s after the call began to
ring, it answered 4 calls out of 4 on December 31, the first of them with three spoken lines, in a video. Pressed after 1.5 to 2 s it was often lost,
and taken by the game as the next press. `PHONE_NOTIFICATION_REJECT`, pressed 4 s after the ring, turned down 5 calls out of 5, within a second. `PHONE_NOTIFICATION_ACCEPT`, `menu select`
and `menu back` did nothing. The game stops ringing by itself after about 20 s, and says the same of that as of a call turned down.

## What reaches the player's save

Nothing. What `phone.message` and `phone.call` do would be in a save made meanwhile, so none is made: the phone is put back first.

| What happens while it is on the phone | The phone | The saves |
|---|---|---|
| `phone.clear()`, or its time is over | put back | wait until then; a save the game asked for is made after it |
| Another hold on the saves ends, or somebody ends all of them | stays | go on waiting |
| The agent's connection ends | a message goes when its time is over, a call is hung up at once | wait until then |
| The addon is unloaded or loaded again | put back while it is unloaded | wait until then |
| The same, and the story's script cannot be reached at that moment (a loading screen) | the next addon puts it back | wait for that. When no addon comes back, none is made until the game is closed |
| The phone cannot be put back | stays as it is | none is made until the game is closed; `phone.message` says so |
| The game is closed or ends by itself | gone with the game | the save files are those from before |

The game has four ways to save, each with one function that starts it and one caller (read from its code):

| Save | Who holds it |
|---|---|
| Free roam's autosave, `VI_START_FREE_ROAM_AUTOSAVE` | ViceHook, `holdGameSaves` |
| The save operations of scripts, `_QUEUE_SAVEGAME_OPERATION` | the same |
| Save in the pause menu | ViceHook, `holdPauseSave` |
| The story's save manager, `_REQUEST_AUTO_SAVE` | `addon/src/engine/save_routes.cpp`, for `story.holdSaves` too |

ViceHook's holds go on when the addon is gone, but the pause menu's for ten seconds only, and the last one is the addon's own. So
an addon that goes without having put the phone back closes these two in the game's code; the next one opens them again. A script's own
call of a native that saves is refused while something of a script is on the phone.

Seen on December 31, with the save files compared: the game asked for its autosave while a message was there, and no story save was written, also
when every other hold was ended; the addon was loaded again, the phone held what it held before, and only then the save was made. A
call whose connection ended was hung up, and the phone was as before. The game's process was ended with a message on the phone and a save
waiting: no story save had changed. `_REQUEST_AUTO_SAVE` waited under a hold and was made after it. A 2 KB file `Player`, which each start of
the game writes, is no story save.

Only in the simulator (`tools/tests/phone-hold.test.mjs`): a script that cannot be reached while the addon is unloaded, an addon that does not come
back, and the two closed functions. Not tried: leaving the game by its own menu, and what the save holds of contacts and SIMs.

## The screen

A picture of 512 x 1024, `le_screen_b_smartphone_01a`, that the game's interface draws in every frame. ViceHook can draw over it in
the same frame (its notes: `upstream/vicehook/docs/research/phone-screen.md`). A screen or a photo of your own is such a drawing. It is
no app of the game: the buttons still work the screen that is under it.

ViceHook knows that picture only from the moment the game makes it, and it looks from the first call on. A phone that was out
before that first call stays as it is, so `phone.screen` puts it away and takes it out once.

Seen on December 31 in two videos, on the phone in the player's hand: a screen with a title and two lines, then a photo with a line
under it, then the phone's own screen again. Both were read back as drawn (`open: true`).
