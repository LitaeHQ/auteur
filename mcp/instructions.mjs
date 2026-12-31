// What an agent is told when it connects. Clients cut this text at different lengths, some near two thousand characters,
// one seen near four thousand, so it is written in order of need. essentials() stands on its own: how to work, how to
// find anything, and every area with its main calls. Next, within CORE characters, come the rules that cost real sessions
// when they are not known and the calls used most. What is left explains more, and help says it too.
// tools/tests/instructions.test.mjs holds the lengths and what stands before each. Calls are named only when this build
// has them.
import { byName, operations } from './lang/api.mjs';
import { shortCard } from './lang/card.mjs';
import { preferencesLine } from './setup.mjs';

const has = name => byName.has(name) || operations.has(name);
const when = (name, text) => (has(name) ? text : '');

export const ESSENTIALS = 2000, CORE = 4000;  // characters
export const ROOM = 150;  // of the first, kept free: clients count differently, and a new area has to fit

export function essentials() {
  return [
    `Auteur connects you to a running GTA VI. Write scripts for the run tool: the body of an async JavaScript function whose globals are the game. One script does a whole request: look up, act, wait, check, return what happened. ${when('file.read', 'Long script, much data: files (run\'s file, file.read).')}`,
    `Finding a call (hundreds more than this text names):
- help("the whole request, in English") writes a script for all its steps or names the calls, and says what can't be done. Do this first; once is mostly enough.
- help("Ped.follow, radio.now; wedding cake") prints calls and searches, help("vehicles") lists an area, find("words") searches vehicles, weapons, places, animations, natives. Both work in scripts too.
- No call for it? native.find(words), scripts.search(words), then native.call.`,
    `Areas (word in brackets: for help):
[player] me.goto, me.give, me.spot; [people] spawn.ped, Ped.goTo, anim, wardrobe; [vehicles] spawn.vehicle, Vehicle, radio
[making] spawn.model, prefab.build, place; [anything] entity(name), Entity.setPos, state; [world] world.scan, world.find, law (police), fx, Door
[screen] shot, cam, timeline, capture.clip, hud, sound.play; [game] game.weather, game.clock, game.when, story, events, weapons, scripts, hooks
[known] facts.query, wiki; [flow] until, check`,
    `With no game running, status says how to start one: Auteur's own, or the user's if they mean theirs. ${when('setup.save', 'Keep what they answer with setup.save, and what you learn about their launcher with setup.note. ')}You start it, with your own tools.`,
    `Rules: await every game call. Metres, degrees, positions [x, y, z]. "verified" means the effect was read back; report partial, dispatched, unsupported and failed as what they are. Wait with until.*, repeat with game.every, never loop with sleep. Name what you want again: await car.name("getaway"), later await entity("getaway"). Look with shot() when it is visual.`,
  ].join('\n\n');
}

export function instructions() {
  const paragraphs = [
    essentials(),

    // Within the room kept free above, so it survives the shortest cut too.
    preferencesLine(),

    `A script's variables end with it; the world does not. Never spawn a replacement for something that still exists: ${when('entity', 'world.find() lists what Auteur created. ')}When a script fails part-way, the error lists what the game had already done (that stands) and what was left in the world.`,

    `Believe the answers, including what they say they did not do: a radius that was clamped, a list that was cut, a fallback that was taken. Say what the user asked for with check("label", fn), and report the checks. unsupported and supported: false are the truth about this game build.`,

    `The calls used most (help("name") has options, units and an example; help() names every call):\n${shortCard()}`,

    // ---- a client that keeps CORE characters has everything above ----

    `Seeing is cheap. world.scan() gives everything around with positions and state in one request${when('world.surfaces', '; world.surfaces() and world.raycast() tell roofs from floors from streets and what is in the way')}. ${when('capture.sheet', 'capture.sheet() shows a few seconds of motion as one picture, capture.clip() records video with sound. ')}`,

    [when('prefab.build', 'Build things as wholes: prefab.build() takes a root and a tree of parts (model, offset, rotation, scale, tint) and gives back one assembly that moves, changes and is deleted together.'),
      when('timeline', 'Anything timed (a camera move, a cut, things moving in step, cues) is one timeline that the game plays by itself.'),
      'until.near(), until.native() and until.any({ arrived: ..., wrecked: ... }) cost one request however long they wait.'].filter(Boolean).join(' '),

    `When the language lacks what you need, read how the game does it (scripts.callers(NATIVE) shows the exact arguments it passes), look the native up (native.info: parameters, units, struct fields; raw natives use radians), call it${when('native.call', ' (native.call takes structs, buffers and pointers)')} and confirm the effect. ${when('ext', 'Keep what worked with ext.define: the next request just uses it. ')}Say so when something rests on a native that has not run here before, and do not try one while the player is flying or falling.`,

    `The game can be lost. If it goes away in the middle of a script, the error says which request was on its way (its outcome is unknown, not failed) and status says what the journal and the launcher's crash log show. Natives that stopped the game are refused from then on.`,

    `There are also a few hundred planning and review tools for film-like productions. They work on what you hand them and mostly do not touch the game: help("production"). What help marks [no game needed] answers with the game closed.`,

    `For a review of supplied footage, stills or an authored scene, start with help({ scope: "supplied", goal: "the requested result" }): it does not contact the game, read the files or run the plan. When a check is unavailable there, do not substitute a capture, a live native or other evidence; a result stays scoped to its exact materials.`,

    `Be direct: do what was asked and report what the game answered. Most changes are undone by the same call; say so when something is not easily undone (deleting entities, mem.write).`,
  ];
  return paragraphs.filter(Boolean).join('\n\n');
}
