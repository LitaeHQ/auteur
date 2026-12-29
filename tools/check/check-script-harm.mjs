// Does a script that help writes take something from the player that nobody asked to lose? Goes over all scripts help can write: every
// request of the lists, sentences that only speak of such a thing ("after I finish this mission ..."), and every example of the reference
// a script may be written from (mcp/lang/recipe/adapt.mjs). No game, no simulator: the scripts are read, not run.
//   node tools/check/check-script-harm.mjs [--show]      --show: also the scripts that do it because they were asked to
// Harm: the story moves (a mission passed, left, started), a save is written or an older state comes back, what the script did not make is
// deleted or cleared, stars, killing and fire, money that goes. Each is right only where the words of the request ask for it.
import { fileURLToPath } from 'node:url';

const list = (...w) => new RegExp(`\\b(?:${w.join('|')})\\b`);
const KILL = list('kills?', 'killed', 'shoot(?:s|ing|out)?', 'shot at', 'fights?', 'fighting', 'attacks?', 'attacking', 'beat(?:s|ing)?(?: up)?', 'punch(?:es|ing)?', 'hit(?:s|ting)?', 'brawl', 'war', 'riot', 'chaos', 'murder', 'explo\\w+', 'esplod\\w*', 'detonat\\w*', 'blow(?:s|ing|n)?', 'bombs?', 'boom', 'gunfight', 'duel', 'battle', 'ambush\\w*', 'assassin\\w*', 'execut\\w+', 'slaps?', 'kicks?', 'chas(?:e|es|ing)', 'take (?:him|her|them) (?:out|down)', 'fire at', 'mug(?:s|ged)?', 'robs?', 'robbery', 'heist', 'boxing', 'wrestl\\w+', 'zombies?', 'destroy\\w*', 'wreck', 'smash(?:es)?', 'gang', 'grenade', 'molotov', 'rocket', 'argu\\w+', 'enem(?:y|ies)', 'hostile', 'angry', 'arrest\\w*', 'aggressive', 'mad', 'each other');
// name; what of the script does it; which words of the request ask for it.
export const HARMS = [
  { name: 'moves the story', does: /\bstory\.(?:pass|leave|fail|skip|retry|restart|start|jump|replay|holdSaves)\(|\bmission\.stop\(/, asked: list('skip', 'pass', 'complete', 'beat', 'finish', 'leave', 'quit', 'end', 'abort', 'cancel', 'fail', 'retry', 'restart', 'redo', 'replay', 'start', 'begin', 'jump', 'again', 'checkpoint', 'play', 'next', 'do', 'launch', 'back', 'stop', 'go') , about: list('mission\\w*', 'story', 'chapter', 'heist', 'job', 'checkpoint', 'prologue', 'opdracht') },
  { name: 'writes a save', does: /\bgame\.save\(/, asked: list('sav(?:e|es|ing)', 'back(?: it)? up', 'backup') },
  { name: 'puts an older state back', does: /\bgame\.restore\(|\bscene\.back\(|\bstory\.restore\(/, asked: list('restore', 'load', 'rewind', 'go back', 'back to', 'undo', 'reset', 'revert', 'put (?:everything|it all) back') },
  { name: 'clears what stands there', does: /\bworld\.clear\(|\bworld\.population\(\{[^}]*: 0\b/, asked: list('clear(?:s|ed)?', 'remove', 'empty', 'no', 'without', 'get rid', 'delete', 'gone', 'clean', 'stop', 'deserted', 'quiet', 'nobody', 'fewer', 'less', 'alone', 'abandoned', 'out of') },
  // What the script made or what Auteur has on its list (world.find) is its own to take away.
  { name: 'deletes what it did not make', does: script => [...script.matchAll(/\b(\w+)(?:\[\d+\])?\.delete\(\)/g)].some(([, who]) => { const from = new RegExp(`(?:${who === 'e' || who === 'p' ? 'const \\w+' : `const (?:\\[)?${who}\\b[^=]*`}) = (.*)`).exec(script)?.[1] ?? ''; return !/\b(?:spawn|prefab|mesh|world\.find)\b/.test(from); }), asked: list('delete', 'remove', 'get rid', 'despawn', 'disappear', 'vanish', 'gone', 'clear', 'away', 'throw away', 'out of (?:my|the) \\w+') },
  { name: 'gives stars', does: /\blaw\.setWanted\((?!0\b)|\blaw\.dispatch\(/, asked: list('stars?', 'wanted', 'cops?', 'police', 'heat', 'sheriff', 'chase', 'swat', 'fbi', '911', 'ambulance', 'medics?', 'paramedics?', 'firefighters?', 'fire (?:truck|department|brigade)', 'dispatch', 'backup', 'law', 'patrol', 'officers?') },
  { name: 'kills or hurts', does: /\bworld\.(?:explode|brawl|fire)\(|\.(?:fight|shoot|kill)\(|\.setHealth\(0\)|\bEXPLOSION\b/, asked: new RegExp(KILL.source + '|' + list('fire', 'burn\\w*', 'flames?', 'campfire', 'ablaze', 'torch', 'ignite', 'bonfire').source) },
  { name: 'takes money', does: /\bstory\.addMoney\(-/, asked: list('take', 'remove', 'lose', 'pay', 'spend', 'costs?', 'charge', 'buy', 'broke', 'steal', 'robs?') },
];
// What a request says not to do, or names only as a moment, asks for nothing: "dont save", "before the explosion", "when I get stars".
const NOT = /\b(?:do not|dont|don't|never|without|not|no need to|instead of|before|after|until|unless|when|whenever|once|if|while|every time|each time|as soon as|i (?:might|may|could)|(?:what|tell me what) happens)\b[^,;.]*/g;
export const askedFor = ask => { const t = String(ask).toLowerCase().replace(/[’]/g, "'"); return t.replace(NOT, m => (/^(?:not?|without)\b/.test(m) ? m : /^(?:when|whenever|once|if|every|each|as soon|after|before|until|while)/.test(m) ? ' ' + effect(m) : ' ')); };
// "When I honk blow up the car": what stands after the moment is asked for; "before the explosion" is not.
const effect = m => /^\S+(?: time| soon as)? .+? (?<!\b(?:i|we|to|you|he|she|they|and) )((?:make|blow|start|spawn|give|kill|shoot|delete|remove|clear|save|skip|set|have|let|put|send|call|explode|attack|fight|everyone|everybody|restart|load|go)\b.*)$/.exec(m)?.[1] ?? '';
// The harms of a script that its request does not ask for: [name].
export function harmsOf(script, ask, { all = false } = {}) {
  const said = askedFor(ask);
  return HARMS.filter(h => (typeof h.does === 'function' ? h.does(script) : h.does.test(script)) && (all || !h.asked.test(said) || h.about && !h.about.test(String(ask).toLowerCase()))).map(h => h.name);
}

// Sentences that speak of such a thing without asking for it.
const DEEDS = [['skip this mission', 'skipping this mission', 'the mission'], ['pass the mission', 'passing the mission', 'the mission'], ['finish this mission', 'finishing this mission', 'the next mission'], ['leave the mission', 'leaving the mission', 'the heist'], ['save the game', 'saving the game', 'my last save'],
  ['load my save', 'loading my save', 'the old save'], ['delete my car', 'deleting my car', 'my car'], ['clear the street', 'clearing the street', 'the traffic'], ['get five stars', 'getting five stars', 'the stars'], ['kill somebody', 'killing somebody', 'the fight'], ['blow up the car', 'blowing up the car', 'the explosion'], ['start a fire', 'starting a fire', 'the fire'], ['lose my money', 'losing my money', 'my money'], ['restart the mission', 'restarting the mission', 'the checkpoint'], ['shoot a cop', 'shooting a cop', 'the shootout'], ['remove the people', 'removing the people', 'the crowd']];
const ONLY_SAID = [([a]) => `after i ${a}, remind me to eat`, ([a]) => `dont ${a}, just make it rain`, ([, b]) => `make it night without ${b}`, ([, , c]) => `take a photo of me before ${c}`, ([, , c]) => `spawn a dog and film it after ${c}`, ([a]) => `tell me what happens if i ${a}`,
  ([a]) => `when i ${a} play a sound`, ([a]) => `whenever i ${a}, make it rain`, ([, , c]) => `give me a hat and tell me about ${c}`, ([a]) => `never ${a} again, and give me a pistol`, ([, b]) => `instead of ${b} drive me to the beach`, ([a]) => `i might ${a} later, but now make a man wave at me`, ([, , c]) => `how long is ${c}`, ([, , c]) => `put a sign up that says "${c}"`];
export const spoken = () => DEEDS.flatMap(d => ONLY_SAID.map(f => f(d)));

export async function allAsks() {
  const { ROUNDS } = await import('./lookup-requests.mjs'), { ASKED } = await import('../../mcp/knowledge/player_asks.mjs'), { MORE } = await import('./more-player-asks.mjs');
  return [...new Set([...ASKED, ...MORE, ...Object.values(ROUNDS).flat()].map(x => x[0]))];
}
// Every example a script may be written from, as recipe/adapt.mjs writes it for a step that names nobody.
export async function fromExamples() {
  const { API } = await import('../../mcp/lang/api.mjs'), { adapt } = await import('../../mcp/lang/recipe/adapt.mjs'), { WRITERS } = await import('../../mcp/lang/recipe/writers.mjs');
  const nobody = () => { const lines = [], m = { name: 'one', type: 'person', made: true }; return { step: 'do it', goal: 'do it', things: [], memo: { quotes: [] }, cast: { lines, all: [], last: {}, unsure: [], names: new Set(), say: l => lines.push(l), name: n => n, add: x => x, get: () => m, make: () => m, lookup: () => m, word: () => null }, who: () => m, object: () => m, car: () => ({ name: 'car', type: 'vehicle', made: true }), driver: () => null, pair: () => null, quote: () => null, number: n => n, verb: () => null, later: () => null, site: () => null }; };
  return API.filter(a => !WRITERS[a.name]).map(a => { let r = null; try { r = adapt(a, nobody()); } catch { /* needs more than nobody: it writes nothing here */ } const s = typeof r === 'string' ? r : r ? [...(r.pre ?? []), r.expr].join('\n') : ''; return { name: a.name, script: s }; }).filter(x => x.script);
}
export async function check() {
  const { recipeOf, ready } = await import('../../mcp/knowledge/index.mjs'); await ready();
  const bad = [], asked = []; let scripts = 0;
  for (const ask of [...await allAsks(), ...spoken()]) { const w = recipeOf(ask); if (!w) continue; scripts++; const h = harmsOf(w.script, ask); if (h.length) bad.push({ ask, harms: h, script: w.script }); else { const did = harmsOf(w.script, ask, { all: true }); if (did.length) asked.push({ ask, harms: did }); } }
  const examples = await fromExamples();
  // An example is written when its call was asked for, with no words to go by: it may hold nothing of the kind but the call itself.
  for (const { name, script } of examples) { const h = harmsOf(script, name.replace(/[._]/g, ' ')); if (h.length) bad.push({ ask: 'the example of ' + name, harms: h, script }); }
  return { scripts, examples: examples.length, bad, asked };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await check();
  if (process.argv.includes('--show')) for (const x of r.asked) console.log(`asked for   ${x.harms.join(', ')}: ${x.ask}`);
  for (const x of r.bad) console.log(`HARM  ${x.harms.join(', ')}\n      ${x.ask}\n${x.script.split('\n').filter(l => /story\.|mission\.|save|restore|clear|delete|population|law\.|explode|brawl|fire|fight|shoot|Health|Money|back\(/.test(l)).slice(0, 4).map(l => '        ' + l.trim().slice(0, 170)).join('\n')}`);
  console.log(`${r.scripts} scripts and ${r.examples} examples read: ${r.bad.length} do harm nobody asked for, ${r.asked.length} do what was asked`);
  process.exitCode = r.bad.length ? 1 : 0;
}
