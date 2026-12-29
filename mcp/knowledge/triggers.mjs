// "Every time X, do Y": how such a rule is written, with the condition for the usual kinds of X. Fresh agents looked these natives up
// one by one, and most did not see that game.when takes natives only, so they rebuilt calls of the language out of natives.
import { spelledOut } from './everyday.mjs';
import { placeKind } from './place_words.mjs';
import { hourIn, secondsIn } from '../lang/recipe/read.mjs';

const ON = [
  [/\b(?:in|into|enter|get in)\b.*\b(?:car|vehicle|truck|boat|bike|motorbike|helicopter|plane)\b|\b(?:car|vehicle|bike)\b.*\bget in\b/, 'in a vehicle: cond.inVehicle(me)'],
  [/\b(?:bicycle|on a (?:motor)?bike|cycling|motorcycle)\b/, 'on a bike of any kind: cond.native(["IS_PED_ON_ANY_BIKE", me], "==", 1)'],
  [/\b(?:out of|leave|get off|exit)\b.*\b(?:car|vehicle|truck|boat|bike)\b|\bget out\b/, 'out of it again: cond.inVehicle(me, false)'],
  [/\bshoot|\bfire\b|\bshot\b/, 'shooting: cond.native(["IS_PED_SHOOTING", me], "==", 1)'],
  [/\b(?:honk|horn)/, 'the horn: cond.native(["_IS_PED_PRESSING_HORN", me], "==", 1)'],
  [/\baim/, 'aiming: cond.native(["IS_PLAYER_FREE_AIMING", 0], "==", 1)'],
  [/\b(?:punch|hits? (?!zero|the ground|0)|kick|melee|beat)/, 'punching: cond.native(["IS_PED_IN_MELEE_COMBAT", me], "==", 1); whom it hit: HAS_ENTITY_BEEN_DAMAGED_BY_ENTITY(ped, me, true, false) for each of world.peds(5)'],
  [/\b(?:fight|combat)/, 'fighting: cond.native(["IS_PED_IN_MELEE_COMBAT", me], "==", 1)'],
  [/\b(?:die|died|dead|wasted|killed)\b/, 'dead: cond.dead(me), or events.next(["player_died"])'],
  [/\b(?:hurt|damage|health)\b/, 'hurt: cond.hurt(me, 50)'],
  [/\b(?:cops|police|stars|wanted|busted)\b/, 'wanted: cond.wanted(1), or events.next(["wanted_changed"])'],
  [/\bmission\b/, 'a mission: events.next(["mission_started"]) or "mission_ended"'],
  [/\b(?:rain|rains|raining|storm)\b/, 'rain: cond.native(["GET_RAIN_LEVEL"], ">", 0)'],
  [/\b(?:water|swim|swimming)\b/, 'in the water: cond.native(["IS_ENTITY_IN_WATER", me], "==", 1)'],
  [/\b(?:sun|dark|night|morning|evening|noon|midnight|dawn|dusk|sunset|sunrise|o ?clock|hour|every day|in game)\b|\bat \d/, 'an hour of the game\'s clock: cond.native(["GET_CLOCK_HOURS"], "==", 7), and ["GET_CLOCK_MINUTES"] beside it'],
  [/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend)\b/, 'a day of the week: ["GET_CLOCK_DAY_OF_WEEK"], a number (in earlier GTAs 0 is Sunday: read it once)'],
  [/\b(?:talk|talks|talking|says|speak|speaks|speaking)\b/, 'somebody speaking: cond.native(["IS_ANY_SPEECH_PLAYING", ped], "==", 1)'],
  [/\bjump/, 'jumping: cond.native(["IS_PED_JUMPING", me], "==", 1)'],
  [/\b(?:press|key|button)\b/, 'a key: cond.key("K")'],
  [/\b(?:minutes?|seconds?|half hour)\b/, 'real time: await sleep(minutes * 60000)'],
];
export function triggerText(when, then) {
  const t = spelledOut(when), low = when.toLowerCase() + ' ' + t, on = ON.filter(([re]) => re.test(low)).slice(0, 3).map(x => x[1]);
  const again = /\b(?:whenever|every|each|any ?time|always|from now on|as long as|while)\b/.test(low);
  return `A rule. ${on.length ? `What sets it off: ${on.join('; ')}.` : 'What sets it off: a cond.* condition, or an event (events.next).'}\n` +
    `  With calls of this language as the effect, a script run in the background (run with background: true, for at most an hour at a time):\n` +
    `    ${again ? 'for (;;) { ' : ''}await until(<condition>, { timeout: 3500000 }); <the calls for "${then.slice(0, 60)}">;${again ? ' await until(<the opposite>, { timeout: 3500000 }); }' : ''}\n` +
    '  With natives, a text or a notice as the effect, game.when(<condition>, { then: [...], once: false, for: 3600000 }) does it inside the game, on the very frame.';
}
// The same as code, for a script help writes: { cond, not (its opposite), sleep (seconds of real time), unsure }.
export function conditionFor(when) {
  const t = spelledOut(when), low = when.toLowerCase() + ' ' + t, wait = secondsIn(low), hour = hourIn(low);
  if (wait && /\b(?:in|after|every|each)\b/.test(low)) return { sleep: wait, ...(/\bin[- ]?game\b|\bgame (?:time|minutes|hours)\b/.test(low) ? { unsure: 'the wait is in real time; for the game\'s own time read GET_CLOCK_HOURS and GET_CLOCK_MINUTES' } : {}) };
  // "When it hits zero": the clock that was started before (recipe/index.mjs knows when it has run out).
  if (/\b(?:it|clock|timer|countdown|time) (?:hits?|reach(?:es)?|gets? to|is at|ends?|finish(?:es)?|is (?:up|over|done)|runs? out)\b/.test(low) && /\b(?:zero|0|ends?|finish(?:es)?|up|over|done|out)\b/.test(low)) return { clock: true };
  if (/\b(?:chorus|bass|beat|song|music|verse|drums?)\b/.test(low)) return null;  // nothing in the game says where a song is
  const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].findIndex(d => low.includes(d));
  if (day >= 0) return { cond: `cond.native(["GET_CLOCK_DAY_OF_WEEK"], "==", ${day})`, not: `cond.native(["GET_CLOCK_DAY_OF_WEEK"], "!=", ${day})`, unsure: `a day is a number, 0 for Sunday in earlier games: read it once${hour ? `. The hour is one more wait after it: cond.native(["GET_CLOCK_HOURS"], "==", ${hour[0]})` : ''}` };
  // The game hears neither words nor a whistle: a key stands for them.
  if (/\bi (?:say|shout|yell|type|tell you|whistle|snap|clap)\b/.test(low)) return { cond: 'cond.key("K")', not: 'cond.native(["IS_PLAYER_PLAYING", 0], "==", 1)', unsure: `"${when.trim()}": the game cannot hear that, so the key K sets it off here; or do it in a later script, when the user writes the word in the chat` };
  if (/\bi (?:stop|stand still|am standing still)\b/.test(low) && !/\bstop \w+ing\b/.test(low)) return { cond: 'cond.slower(me, 1)', not: 'cond.faster(me, 3)' };
  const sun = /\bsun (?:goes down|sets|is down)\b|\b(?:gets?|is) dark\b/.test(low) ? 20 : /\bsun (?:comes up|rises|is up)\b|\bgets light\b/.test(low) ? 6 : null;
  if (sun) return { cond: `cond.native(["GET_CLOCK_HOURS"], "==", ${sun})`, not: `cond.native(["GET_CLOCK_HOURS"], "!=", ${sun})` };
  const goes = /\b(?:walk|run|go|come|get|drive|step|be|am|arrive)(?:s|es)? (?:in|into|to|past|by|near|at|inside|out of)\b|\b(?:enter|reach|visit|leave)(?:s|es)?\b/.test(low), kind = goes && low.split(/\b(?:the|a|an|any|my|out|of|in|into|to|past|by|near|at|inside|enter|reach|visit)\b/).map(x => x.trim()).map(x => (x === 'beach' ? x : placeKind(x)?.venue)).find(Boolean);
  if (kind) { const near = `cond.near(me, (await world.venues({ kind: ${JSON.stringify(kind)}, limit: 1 }))[0].pos, ${kind === 'beach' ? 60 : 15})`; return { cond: near, not: near.replace('near(', 'far(').replace(/, (\d+)\)$/, (_, m) => `, ${2 * m})`), unsure: `it watches the ${kind} that is nearest when the script starts: world.venues({ kind: ${JSON.stringify(kind)} }) lists the others` }; }
  // "Whenever I walk past" a man or a car the script has: WHO is put in where that is known.
  if (/\bi (?:walk|go|come|drive|run|get|am|pass)\b.*\b(?:past|by|near|close|pass)\b|\bi pass\b/.test(low) && !hour) return { cond: 'cond.near(me, WHO, 5)', not: 'cond.far(me, WHO, 12)' };
  const near = /\b(?:near|reach|arrive|get to|come close|walks? (?:in|into|past|by))\b/.test(low) && !/\b(?:car|vehicle|truck|boat|bike)\b/.test(low);
  if (hour && !near) return { cond: `cond.native(["GET_CLOCK_HOURS"], "==", ${hour[0]})`, not: `cond.native(["GET_CLOCK_HOURS"], "!=", ${hour[0]})` };
  const key = /\bpress(?:es)? (?:the )?(?:key )?([a-z0-9]{1,3})\b/.exec(low); if (key) return { cond: `cond.key(${JSON.stringify(key[1].toUpperCase())})`, not: 'cond.native(["IS_PLAYER_PLAYING", 0], "==", 1)' };
  if (/\b(?:crash|collid|bump)\w*\b/.test(low)) { const hit = 'cond.native(["HAS_ENTITY_COLLIDED_WITH_ANYTHING", (await me.vehicle()) ?? me], "==", 1)'; return { cond: hit, not: hit.replace('1)', '0)') }; }
  const on = ON.map(([re, say]) => (re.test(low) ? /cond\.\w+\((?:[^()]|\([^()]*\))*\)/.exec(say)?.[0] : null)).find(Boolean);
  if (on && !/\bped\b/.test(on)) return { cond: on, not: opposite(on) };
  return null;
}
const opposite = c => (/"==", 1\)$/.test(c) ? c.replace(/"==", 1\)$/, '"==", 0)') : /">", 0\)$/.test(c) ? c.replace(/">", 0\)$/, '"==", 0)') : /^cond\.inVehicle\(me\)$/.test(c) ? 'cond.inVehicle(me, false)' : /me, false\)$/.test(c) ? 'cond.inVehicle(me)' : /^cond\.wanted/.test(c) ? 'cond.native(["GET_PLAYER_WANTED_LEVEL", 0], "==", 0)' : /^cond\.dead/.test(c) ? 'cond.native(["IS_ENTITY_DEAD", me], "==", 0)' : /^cond\.hurt/.test(c) ? 'cond.native(["GET_ENTITY_HEALTH", me], ">", 50)' : null);
