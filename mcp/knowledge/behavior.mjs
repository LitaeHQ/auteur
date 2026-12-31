// How the game behaves by itself, where that turns a request into something else than was meant: people step aside for each
// other, a driver's hands stay on the wheel. Each fact is written once, in the reference entry of the call it touches most:
//
//   knows: [{ name, say, with: ['Other.call'], when: 'crowd walk; crowd follow' }]
//
// name    the fact in a few words. Whoever reads a request knows better than a list of words what it runs into, so an answer of
//         help names all of them in one line, and tells in full those whose `when` fits
// say     what the game does, and what to do about it. Only what was seen in the game
// with    the other calls it holds for: help("Other.call") prints it too
// when    what a request that runs into it is about, as ideas (everyday.mjs reads "march", "jog" and "stroll" as walk, and
//         "fifteen men" as crowd), so that it is found in other words as well. Terms side by side all have to be there, a|b is one of
//         them, ; begins another way of asking, -idea must not be there, 'word is that word itself and not what it can also mean,
//         weapon*2 asks for two different words, and led for one of the fact's calls at the head of the answer. far: a distance of 100 m or more,
//         long: something lasts a minute or more. together: all of it in one part of the request, between two commas. A fact without it is told with its calls only.
import { API } from '../lang/api.mjs';
import { commandEntry } from '../lang/scene-routes.mjs';
import { ideas, spelledOut, splitWords, stem } from './everyday.mjs';

const LEAST = 0.4;  // the share of a request an idea needs to count: less is another sense of a word, or one that only comes along
const MOST = 3;     // more facts than that nobody reads

let all = null;
export function facts() {
  return all ??= API.flatMap(a => (a.knows || []).map(k => ({ ...k, of: a, calls: [a.name, ...(k.with || [])],
    ways: (k.when || '').split(';').map(w => w.trim().split(/\s+/).filter(Boolean).map(t => t.split('|'))).filter(w => w.length) })));
}
// What holds for one call: help("name") prints it under the call.
export const factsOf = a => facts().filter(f => f.of === a || f.calls.some(n => n === a.name));

const NUMBER = { half: 0.5, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, thirty: 30, fifty: 50, hundred: 100, few: 3, several: 5, whole: 1 };
const METRES = [[/^(?:m|metres?|meters?)$/, 1], [/^(?:km|kilomet(?:re|er)s?)$/, 1000], [/^miles?$/, 1609], [/^(?:ft|feet)$/, 0.3], [/^(?:yards?)$/, 0.9]];
const SECONDS = [[/^(?:s|secs?|seconds?)$/, 1], [/^(?:mins?|minutes?)$/, 60], [/^hours?$/, 3600]];
// The largest amount of a unit that is named ("half a kilometre": 500), 0 when there is none.
function amount(words, units, before) {
  let most = 0;
  words.forEach((w, i) => {
    const unit = units.find(([re]) => re.test(w))?.[1];
    if (!unit) return;
    let n = null, k = i - 1;
    for (; k >= 0 && k >= i - 3; k--) { const x = Number(words[k]) || NUMBER[words[k]]; if (!x) break; n = n === null ? x : words[k + 1] === 'hundred' ? n * x : words[k] === 'half' ? n * 0.5 : n; }
    if (!before || before.test(words.slice(Math.max(0, k - 1), k + 1).join(' '))) most = Math.max(most, (n ?? 1) * unit);
  });
  return most;
}
function read(asked) {
  const goal = String(asked).replace(/\bdrop(?:s|ped)? (?=(?:me|us|him|her)\b)/gi, 'put ').replace(/\b(?:once more|one more time)\b/gi, 'again');  // "drop me at the docks": nothing falls
  const v = ideas(goal), words = splitWords(spelledOut(goal)), each = words.map(w => ideas(w));
  const have = new Set([...v].filter(([, share]) => share >= LEAST).map(([k]) => k));
  const raw = String(goal).toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean);
  if (amount(raw, METRES) >= 100) have.add('far');
  if (amount(raw, SECONDS, /\b(?:for|next|whole|lasts?)\b/) >= 60) have.add('long');
  // Looking at something is no mood; "looks worried" is.
  if (!words.some((w, i) => stem(w) !== 'look' && each[i].has('mood'))) have.delete('mood');
  // "A low shot of the car" is a picture: nobody fires.
  if (/\b(?:shot|shots|shoot|shooting)\b/.test(raw.join(' ')) && ['camera', 'video', 'photograph', 'picture'].some(k => have.has(k)) && !words.some((w, i) => !/^sho[ou]?t/.test(w) && each[i].has('weapon'))) for (const k of ['shoot', 'kill', 'weapon']) have.delete(k);
  const said = new Set(words.map(stem));
  const times = (idea, n) => new Set(words.filter((w, i) => each[i].has(idea)).map(stem)).size >= n;
  return function has(term, led) {
    if (term === 'led') return led;
    if (term[0] === '-') return !has(term.slice(1));
    if (term[0] === "'") return said.has(stem(term.slice(1)));
    const [idea, n] = term.split('*');
    return n ? times(idea, Number(n)) : have.has(idea);
  };
}
// The facts a request runs into. calls: the entries an answer leads with, for the facts that go with their call.
export function factsFor(goal, calls = []) {
  const has = read(goal), parts = String(goal).split(/[,.;]\s+/).map(read), leads = new Set(calls.filter(Boolean).map(a => a.name));
  return facts().map(f => {
    const led = f.calls.some(n => leads.has(n)), met = (w, h) => w.every(any => any.some(t => t === 'together' || h(t, led)));
    const way = Math.max(0, ...f.ways.filter(w => (w[0][0] === 'together' ? parts : [has]).some(h => met(w, h))).map(w => w.length));
    return { f, worth: f.ways.length ? way && way + (led ? 1 : 0) : led ? 1 : 0 };
  }).filter(x => x.worth).sort((a, b) => b.worth - a.worth).slice(0, MOST).map(x => x.f);
}
export const factLines = list => list.map(f => `  - ${f.say}`).join('\n');
// What an answer says about it: the facts that fit in full, before the script; the others by name, as its last line.
export const LOOK_UP = 'by itself';
export const told = known => (known.length ? 'The game does this by itself; plan for it:\n' + factLines(known) : '');
export const named = known => `The game also does this by itself. If the request comes near one, help("${LOOK_UP}") says what to do: ${facts().filter(f => !known.includes(f)).map(f => f.name).join('; ')}.`;
// A call a fact names that does not exist, or a name given twice: the test asks.
export const wrongCalls = () => facts().flatMap(f => (f.with || []).filter(n => !API.some(a => a.name === n) && !commandEntry(API, n)).map(n => `${f.name}: ${n}`));
