// What a step of a request says, as the arguments of a call need it: who does it, to what, where, how many, which colour, when. It
// uses what help knows of words (knowledge/everyday.mjs) and holds no sentences of its own. No game, no knowledge base: pure text.
import { ideas, stem } from '../../knowledge/everyday.mjs';

const NUMBERS = { a: 1, an: 1, one: 1, two: 2, both: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100, couple: 2, some: 3, few: 3, several: 4, many: 8, half: 0.5 };
export const numberOf = w => (/^\d+(?:\.\d+)?$/.test(w) ? +w : NUMBERS[w] ?? null);
const NUMBER = `\\d+(?:\\.\\d+)?|${Object.keys(NUMBERS).filter(w => w.length > 2).join('|')}|an?`;

const COLOUR = /\b((?:hot |light |dark |bright |lime |navy |matte |neon |sky |blood |deep |pale |royal |baby )?(?:red|blue|green|yellow|orange|purple|pink|black|white|gold|golden|silver|grey|gray|brown|navy|turquoise|beige|chrome|teal|lime|maroon|cyan|magenta|violet))\b/;
export const colourIn = t => COLOUR.exec(t)?.[1].replace(/^golden$/, 'gold') ?? null;

// The hour a text names: [hours, minutes], or null.
const DAY = [[/\b(?:sunset|golden hour|dusk|evening sun)\b/, [19, 30]], [/\b(?:sunrise|dawn|first light|daybreak)\b/, [6, 30]], [/\bmidnight\b/, [0, 0]], [/\b(?:noon|midday|lunchtime)\b/, [12, 0]], [/\bafternoon\b/, [15, 0]], [/\bevening\b/, [20, 0]], [/\b(?:night|nighttime|dark)\b/, [23, 0]], [/\bmorning\b/, [8, 0]], [/\b(?:daytime|daylight|day time|make it day)\b/, [13, 0]]];
export function hourIn(t) {
  // "Every morning at 7": the hour stands after the part of the day.
  const after = /\b(morning|afternoon|evening|night) at (\d{1,2})(?![:.\d]| ?(?:am|pm|o ?clock))\b/.exec(t); if (after && +after[2] <= 23) return [after[1] === 'morning' || +after[2] >= 12 || after[1] === 'night' && +after[2] < 6 ? +after[2] : +after[2] + 12, 0];
  const m = /\b(\d{1,2})(?:[:.](\d\d))? ?(am|pm|o ?clock)?(?: (?:in the |at )(morning|afternoon|evening|night))?\b/.exec(t.replace(/\b(\d{1,2}) (\d\d) ?(am|pm)\b/, '$1:$2 $3')), said = m && (m[2] || m[3] || m[4]);
  if (said && +m[1] < 25) { const late = /pm|afternoon|evening/.test(`${m[3]} ${m[4]}`) || m[4] === 'night' && +m[1] > 5; return [late && +m[1] < 12 ? +m[1] + 12 : m[3] === 'am' && +m[1] === 12 ? 0 : +m[1] % 24, +(m[2] || 0)]; }
  return DAY.find(([re]) => re.test(t))?.[1] ?? null;
}
const SKY = [[/\bthunder ?storm|\blightning storm|\bstorm(?:y)?\b/, 'THUNDERSTORM'], [/\bthunder/, 'THUNDER'], [/\bhurricane|cyclone/, 'HURRICANE'], [/\bfog(?:gy)?\b(?! ?(?:lights?|lamps?|horn))/, 'FOG'], [/\bmist|misty|hazy?\b/, 'MISTY'], [/\bdrizzl/, 'DRIZZLE'], [/\bhail/, 'HAIL'], [/\bsandstorm/, 'SANDSTORM'], [/\b(?:stops? raining|rain stops?|no rain|clear(?:s|ed)?(?: up| sky| skies| weather|(?! *(?:the|all|this|my|out|everything|everyone|away|of)\b))|sunny|sunshine|sun (?:comes )?out|nice weather)\b/, 'SUNNY'], [/\brain|downpour|pouring/, 'RAIN'], [/\bovercast|grey sky/, 'OVERCAST'], [/\bcloud/, 'CLOUDS']];
export const skyIn = t => SKY.find(([re]) => re.test(t))?.[1] ?? null;

// How long: "for ten seconds", "8 seconds", "half a minute", in seconds.
export function secondsIn(t) {
  const m = new RegExp(`\\b(${NUMBER})(?: an?)? ?-?(seconds?|secs?|s|minutes?|mins?|hours?)\\b`).exec(t);
  if (!m) return null;
  return Math.round((numberOf(m[1]) ?? 1) * (/^h/.test(m[2]) ? 3600 : /^m/.test(m[2]) ? 60 : 1));
}
export const metresIn = t => { const m = new RegExp(`\\b(${NUMBER}) ?(m|meters?|metres?|feet|foot|ft|steps?|yards?)\\b`).exec(t); return m ? Math.round((numberOf(m[1]) ?? 1) * (/^f/.test(m[2]) ? 0.305 : 1) * 10) / 10 : null; };
export const kmhIn = t => { const m = /\b(\d+) ?(kmh|km h|kph|km per hour|kilomet\w+ (?:an|per) hour|mph|miles (?:an|per) hour)\b/.exec(t); return m ? Math.round(+m[1] * (/^m(?!e)/.test(m[2]) ? 1.609 : 1)) : null; };
export const moneyIn = t => { const m = /(?:\$ ?)?\b(\d[\d,. ]*\d|\d)\s*(k|grand|thousand|million|mil|m)?\b(?= ?(?:dollars?|bucks|cash|\$|in|to|for|if|when|$|,))/.exec(t); return m ? Math.round(+m[1].replace(/[, ]/g, '') * ({ k: 1e3, grand: 1e3, thousand: 1e3, million: 1e6, mil: 1e6, m: 1e6 }[m[2]] ?? 1)) : null; };

// ---- who and what ---------------------------------------------------------------------------------------------
const DET = /^(?:an?|another|the|my|your|his|her|their|our|this|that|these|those|its|some|all|every|each|both|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|fifty|many|several|few|couple|dozen|\d+)$/;
const ENDS = /^(?:to|on|onto|in|into|inside|at|above|over|under|below|behind|near|through|across|along|beside|next|between|against|outside|before|after|from|around|with|and|then|who|that|which|is|are|was|up|down|off|out|away|by|of|for|as|while|until|when|so|it|me|him|them|us|he|she|they|i|you)$/;
const PRONOUN = { he: 'person', she: 'person', him: 'person', they: 'people', them: 'people', it: 'thing', me: 'me', i: 'me', myself: 'me', everyone: 'all', everybody: 'all', people: 'all', pedestrians: 'all', peds: 'all', npcs: 'all', bystanders: 'all', jason: 'jason', lucia: 'lucia' };
const PREP = /^(?:to|on|onto|in|into|inside|at|above|over|under|below|behind|near|through|across|along|beside|between|against|outside|from|around|with|of|by|for|off|towards?)$/;
const TYPE = new Map([['vehicle', 'vehicle'], ['person', 'person'], ['thing', 'thing'], ['weapon', 'weapon'], ['building', 'place'], ['door', 'door']]);
const PLACES = /^(?:beach|airport|harbou?r|marina|dock|docks|pier|city|hospital|park|stadium|mall|casino|bridge|bar|club|nightclub|restaurant|gym|diner|cafe|shop|store|station|church|bank|hotel|motel|garage|house|alley|corner|runway|airstrip|roof|street|road|parking|lot|warehouse|lighthouse|boardwalk|swamp|building|tavern|pub|office|prison|school|market|villa|mansion)$/;
const JOBS = /^(?:lifeguard|guard|driver|pilot|passenger|bartender|waiter|waitress|friend|dancer|thief|robber|soldier|boss|biker|clown|worker|mechanic|nurse|singer|crowd|gang|group|team|couple|twins?|zombie|suspect|witness|hostage|chef|clerk|cashier|photographer|bouncer|paramedics?|firem[ae]n|fighters?|boxers?|bodyguards?)$/;
const WORN = /^(?:hat|cap|helmet|mask|boots?|jacket|vest|suit|shirt|outfit|uniform|costume|coat|dress|badge|gloves|glasses)s?$/;
const ANIMAL = w => ideas(w).types.some(x => x.idea === 'animal');
// What kind of thing a noun is: vehicle, person, animal, thing, weapon, place, door, or null.
export function typeOf(word) {
  const s = stem(word);
  if (/^(?:bales?|campfires?|bonfires?)$/.test(word)) return 'thing';
  if (PLACES.test(word) || PLACES.test(s)) return 'place';
  if (JOBS.test(word) || JOBS.test(s)) return 'person';
  const m = ideas(word), t = m.types[0];
  if (!t) return null;
  return t.type === 'person' && (t.idea === 'animal' || ANIMAL(s)) ? 'animal' : TYPE.get(t.type) ?? null;
}
// Everybody and everything a step names, in order: { word (the head noun), text (as it was said, without the article), type, det, count, at, prep }.
export function thingsIn(step) {
  const w = String(step).toLowerCase().replace(/\bjet ?skis?\b/g, 'jetski').split(/[^a-z0-9'.-]+/).filter(Boolean).map(x => x.replace(/^[.'-]+|[.'-]+$/g, '')).filter(Boolean), out = [];
  for (let i = 0; i < w.length; i++) {
    const prep = PREP.test(w[i - 1] || '') ? w[i - 1] : w[i - 1] === 'next' ? 'beside' : null;
    if (PRONOUN[w[i]] && !(w[i] === 'her' && w[i + 1] && typeOf(w[i + 1]) && !/^(?:have|make|let|get|tell|ask|see|watch)$/.test(w[i - 1] || ''))) { out.push({ word: w[i], text: w[i], type: PRONOUN[w[i]], pronoun: true, det: 'the', count: 1, at: i, end: i, prep }); continue; }
    if (/^(?:like|as)$/.test(w[i - 1] || '') && DET.test(w[i])) continue;  // "like a dog" is about how, and about no dog
    if (/^(?:no|without)$/.test(w[i - 1] || '')) continue;                 // "no guns" names what is not to be there
    const det = DET.test(w[i]) && !(w[i] === 'her' && /^(?:have|make|let|get|tell|ask|see|watch)$/.test(w[i - 1] || ''));
    if (!det && !(typeOf(w[i]) && (i === 0 || PREP.test(w[i - 1]) || !out.length))) continue;
    if (!det && i === 0 && (DET.test(w[1] || '') || /^(?:up|down|off|out|away|over)$/.test(w[1] || ''))) continue;  // "blow up my car": the first word is what is done
    // From the article to the last noun of the phrase: "the back of a police car" gives "a police car".
    let from = det ? i + 1 : i, head = -1;
    let count = 1, d = det ? w[i] : '';
    while (DET.test(w[from] || '') && from < w.length) { if (numberOf(w[from]) > 1) d = w[from]; from++; }
    if (numberOf(d) > 1) count = numberOf(d);
    if (w[from] === 'of') { from++; if (DET.test(w[from])) from++; }
    // "Four people" are four to be made; "people" alone is everybody there.
    if (numberOf(d) > 1 && /^(?:people|pedestrians|peds|npcs)$/.test(w[from] || '')) { out.push({ word: w[from], text: 'people', type: 'person', det: d, count: numberOf(d), many: true, at: i, end: from, prep }); i = from; continue; }
    for (let k = from; k < w.length && k < from + 4 && !ENDS.test(w[k]) && !DET.test(w[k]) && !PRONOUN[w[k]]; k++) {
      if (typeOf(w[k])) head = k;
      else if (head >= 0) break;                // "a man waves": the phrase ends where the verb begins
    }
    if (head < 0 || typeOf(w[head]) === 'person' && WORN.test(w[head + 1] || '')) continue;  // "a cowboy hat" is no cowboy
    const word = w[head], many = /[^su]s$|men$|people$/.test(word) && !/^(?:police|cops?)$/.test(word) || /^cops$/.test(word);
    out.push({ word, text: w.slice(from, head + 1).join(' '), type: typeOf(word), det: d, count: count > 1 ? count : many ? (/^(?:some|many|)$/.test(d) ? NUMBERS[d] ?? 3 : 0) : 1, many: many || count > 1, at: i, end: head, prep });
    i = head;
  }
  return out;
}
export const isNew = n => !n.pronoun && /^(?:an?|another|some|many|several|few|couple|dozen|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|fifty|\d+|)$/.test(n.det);

// Words that are to be shown or said: what stands in quotes in the request, else what follows "saying", "that says", "called".
export function quotesIn(goal) { return [...String(goal).matchAll(/["“”«»]([^"“”«»]{1,200})["“”«»]|(?:^|\s)['‘]([^'‘’]{2,200})['’](?=[\s,.;!?]|$)/g)].map(m => (m[1] ?? m[2]).trim()); }
export function spokenIn(step) {
  const m = /\b(?:that says|which says|saying|says|say|said|shouts?|yells?|whispers?|reads?|reading|write|writes|called|named|titled|with the (?:words|text|title))\b:? (?:to me |to him |to her |to them |out loud |loudly )?(.{2,120}?)(?: (?:in (?:big|large|huge|red|white|giant|the middle)|on (?:the|my) screen|across the screen|at the (?:top|bottom)|to (?:me|him|her|them))\b.*)?$/.exec(step);
  return m?.[1].replace(/^(?:the word |the words |something like )/, '').trim() || null;
}
export const wordsOf = t => String(t).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
