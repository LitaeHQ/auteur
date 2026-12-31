// Which calls of the language fit a goal in a player's own words. A goal is a few ordinary words ("no more cops
// please"), the reference has a thousand entries: every word is weighed by how rare it is in the reference, a word
// of an entry's name or tags counts for more than one of its text, and words players use for the same thing are read
// as each other. Calls that act on the running game come before planning tools unless the goal is about production.
import { API } from '../lang/api.mjs';
import { AREAS, areaOf, callsOf, isCore } from '../lang/areas.mjs';
import { mostUsed } from '../lang/card.mjs';
import { ASKS } from './asks.mjs';
import { keep, keptOf } from './kept.mjs';
import { rankOf } from '../lang/recipe/index.mjs';
import { ideas, meansOf, knownWord, spelledOut, RULES, stem, stepsOf, useVocabulary } from './everyday.mjs';
export { stem };

const STOPS = new Set(('a an the this that these those it its is are was were be been am i im me my mine we us our you your yours he him his she her hers they them their theirs who whom whose what which when where why how ' +
  'do does did done doing have has had having can could will would shall should may might must to of in on at by for from with without into onto as and or but if then than so not no nor too very just only also there here ' +
  'please want wants need needs let lets like make makes making made get gets getting got give gives put puts set sets go goes going some any all every each one thing things something anything somebody someone everything ' +
  'gta game now right up out off over about some more way').split(' '));
// Left: what a player says. Right: words of the reference. Whole words after stemming; both sides are stemmed here.
const SAME = [
  ['cop cops police policeman officer sheriff swat feds pigs', 'police cops wanted'], ['heat wanted star stars bounty', 'wanted stars police'], ['chasing chased pursuit', 'chase police'],
  ['heavier heavy weight weigh lighter light mass', 'heavy mass'], ['slide sliding drift drifts drifting ice slippery grip traction', 'drift slippery grip'], ['faster quicker', 'top speed'],
  ['tyre tyres tire tires', 'tyres wheels'], ['slipping spinning spin wheelspin burnout', 'wheelspin slip'], ['gas throttle accelerate floor', 'throttle accelerate'], ['brakes brake stop', 'brake'],
  ['tell tells told say says speak talk talking typed voice words hello', 'say speak talk voice'], ['million dollar dollars money cash rich bucks funds bank', 'money cash'],
  ['clothes clothing outfit dress wear wears dressed costume suit', 'outfit clothes wear'], ['eyes pov viewpoint firstperson', 'pov first person'], ['subtitles subtitle caption', 'subtitle'],
  ['choice choose option options prompt press question', 'prompt choice button'], ['midnight noon sunset sunrise dawn dusk morning evening night day time clock oclock', 'clock time'],
  ['rain sunny storm thunderstorm snow fog cloudy hurricane', 'weather'], ['bike motorbike motorcycle car truck van helicopter plane boat vehicle ride', 'vehicle car'],
  ['tune tuned tuning upgrade upgrades mods modded', 'mods parts customise'], ['respray repaint colour color', 'paint colour'],
  ['brawl riot fight fights fighting punch attack', 'fight brawl attack'], ['burn burning fire flames ignite torch', 'fire burn'], ['noise sound sounds sfx song music audio gunshot', 'sound music'],
  ['picture photo screenshot see look snapshot', 'picture screenshot'], ['film filming video footage movie', 'video film record'], ['ghost empty deserted nobody abandoned', 'empty streets'],
  ['busy busier crowded packed traffic road roads', 'traffic busy'], ['mission missions quest job heist', 'mission'], ['die dies died dead death killed', 'died dead'],
  ['knee knees arm arms leg legs elbow head hand hands bend raise lift', 'bones arm bend'], ['surrender', 'hands up'], ['arrest arrested handcuff cuff bust busted', 'arrest'],
  ['plate licence license registration', 'plate licence'], ['bright brighter dark darker brightness exposure', 'brightness exposure'], ['bullet bullets ammo rounds magazine', 'ammo bullets'],
  ['accurate accuracy recoil aim spread', 'accuracy recoil spread'], ['guy man woman girl boy person people npc pedestrian dude lady character', 'ped npc people'],
  ['delete remove clear despawn destroy rid wipe clean', 'delete remove'], ['teleport bring travel warp', 'teleport travel'], ['spawned created earlier before previous', 'earlier previous'],
  ['weapon gun rifle pistol', 'weapons gun'], ['follow follows following chase escort', 'follow drive task'], ['attach glue stick mount fasten', 'attach mount'], ['build built construct contraption props prop', 'prefab build contraption prop'],
  ['slow slowmo bullet-time matrix', 'slow motion'], ['script scripts code decompiled', 'script'], ['memory address pointer', 'memory'], ['limit limits maximum many', 'limit capacity'], ['undo revert back', 'undo restore'],
  ['sun sunlight daylight moon', 'clock time weather'], ['crash crashes collide collision ram rams smash bump hits', 'push drive ram'], ['quiet silent mute loud volume', 'sound noise volume'],
  ['giant huge big enormous tiny small mini large size bigger smaller', 'scale size'], ['cheer applaud clap celebrate gesture nod shrug', 'gesture animation play perform'], ['armour armor vest', 'armour item'],
  ['close shut', 'close shut'], ['frozen freeze stay keep hold still', 'freeze hold'], ['chat conversation', 'talk say speak'], ['zombie monster creature alien', 'ped'], ['party concert festival show', 'crowd dance people'],
  ['distance far away', 'distance path'], ['shift nudge slide', 'move position'], ['worth price cost expensive cheap', 'price facts'], ['invincible godmode immortal god', 'invincible'], ['heal health revive', 'health heal'], ['door doors', 'door'], ['notify notification message text', 'message text'], ['phone sms call', 'phone'], ['vintage retro sepia noir filter filmic', 'filter look'], ['alive', 'health dead'], ['sign label nametag banner billboard poster logo mural graffiti', 'sign picture text'], ['rename nickname', 'name'],
];
// Words nearly every request has: they say what it is about, not what to do with it.
const GENERIC = new Set(['car', 'vehicle', 'ped', 'player', 'world', 'people', 'npc'].map(w => stem(w)));
// Expressions whose words say nothing one by one (or are read as something else): read as the word on the right.
const SAID = [[/\bmade (?:out )?of\b/g, 'material'], [/\bget(?:ting)? rid of\b/g, 'delete'], [/\b(?:close|near) ?by\b|\baround here\b|\bnear me\b/g, 'near'], [/\bhow far\b/g, 'distance'], [/\b(?:the |a )?(?:closest|nearest)\b/g, 'nearest'],
  // Whether a business is open is its hours; a door that is open is a door.
  [/\b(?:shops?|stores?|bars?|clubs?|restaurants?|banks?|gyms?|diners?|market|pharmacy) (?:is |are |still |now )*(?:open|closed|shut)\b(?! the)/g, 'venue hours'],
  [/\bwhat (?:is|are) (?:he|she|they|that \w+|this \w+|the \w+) (?:doing|up to)\b/g, 'activity routine'], [/\bhow (?:fast|quick)\b/g, 'speed'],
  [/\bhow much (?:is|does|do)\b|\bafford\b/g, 'price money'], [/\bupside down\b|\bflipped over\b|\bon (?:its|the) (?:side|back)\b/g, 'flip upright'], [/\btake (?:a )?(?:look|picture|photo) (?:at|of)\b/g, 'picture'], [/\bout loud\b/g, 'say'], [/\b(?:run|runs|running) (?:away|off)\b/g, 'flee'],
  [/\bknock(?:ed)? (?:him|her|them)? ?out\b/g, 'knockout'], [/\bon fire\b/g, 'fire burning'], [/\bturn(?:ed)? around\b/g, 'heading face'], [/\bin front of\b|\bnext to\b|\bbeside\b/g, 'near at'],
  [/\b(?:behind|at) the wheel\b|\bin the driver'?s? seat\b/g, 'enter driver seat'], [/\bon (?:its|his|her|their) roof\b/g, 'flip upright'],
  [/\b(?:stop|no more|fewer|less|without) (?:spawning )?(?:(?:any|new) )?(?:cars|traffic|vehicles|people|peds|pedestrians)\b(?! (?:from|chas|shoot|attack|follow))/g, 'population empty traffic'],
  [/\b(?:keep|keeps) (?:getting|being) (?:arrested|busted|caught)\b/g, 'wanted police ignore']];
// What the shape of a request says, whatever thing it is about: the words of the calls that do such a thing.
// "Make a ladder" makes a thing; "make a crowd dance" tells somebody what to do, and there a verb of the language follows.
const FRAMES = [
  [/^(?:please |can you |could you |i want you to )?(?:make|build|create|put|place|drop|add|give me|get me|i want|i need|i would like|let there be) (?:me )?(?:an?|some|two|three|four|five|ten|several|many|a few|lots of|a lot of) /, ['spawn', 'build', 'prop'], 'makes'],
  [/^(?:are|is) there (?:an?|any|some)\b|\bhow many .+ (?:are|is) (?:there|here|near|around)\b|^(?:find|where is|where are|locate) (?:the |a |an |any )?(?:nearest|closest)?/, ['scan', 'nearby', 'find'], 'looks'],
  [/^(?:who|what) (?:is|are|was) (?:that|this|these|those|he|she)\b|^what (?:kind|type|sort|model) of\b/, ['name', 'model', 'info', 'inspect'], 'asks'],
  [/^(?:when|whenever|if|every time|each time|as soon as|once) \S+ /, ['rule', 'whenever', 'condition'], 'waits']];
const idioms = t => SAID.reduce((s, [re, to]) => s.replace(re, to), String(t).toLowerCase());
const split = t => String(t || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const same = new Map();
for (const [said, meant] of SAME) for (const s of said.split(' ')) same.set(stem(s), [...(same.get(stem(s)) || []), ...meant.split(' ').map(stem)]);

const PRODUCTION = /\b(?:storyboard|dailies|edit(?:ing|orial)?|otio|edl|conform|grade|lut|matte|matchmove|blocking plan|continuity|call ?sheet|review(?:er)?|turnover|delivery|proxy|rehears\w*|supplied|footage|previs|shot list|coverage|caption|credits|stereo|panorama|plan(?:ning)?|witness|evidence)\b/i;
// The families of planning tools a goal names in full ("four bar", "dolly zoom"): as they stand in a call's name.
let families = null;
function familiesIn(goal) {
  families ??= [...new Set(API.filter(a => !isCore(a.name) && !a.dynamic).map(a => a.name.split('.')[0]))].map(f => [f, split(f).map(stem)]).filter(([, w]) => w.length > 1);
  const said = new Set(split(goal).map(stem));
  return new Set(families.filter(([, w]) => w.every(x => said.has(x))).map(([f]) => f));
}
// Whether the words ask for planning, review or work on supplied material, or name a family of such tools.
export const asksPlanning = goal => PRODUCTION.test(goal) || familiesIn(goal).size > 0;
// What a planning family offers beside its first call: it works on what that one answered.
const COMPANION = /\.(?!plan$|solve$|fit$|render$|schema$)(\w+)$/;
// The calls such a request comes down to.
const DOES = { makes: ['spawn.model', 'prefab.build', 'spawn.ped'], looks: ['world.scan', 'world.find'], asks: ['Entity', 'world.scan'], waits: ['game.when'] };
const CLASS = /^(?:Entity|Ped|Vehicle|Group|Assembly|Door|Rope|me)\./;
const MOST = new Set(mostUsed);
// Whom or what a family of calls works on, by its name. A request about a car alone is not for a call that poses people.
const WORKS_ON = [[/^(?:Ped|Group|anim|wardrobe|looks|metaped)\b/, 'person'], [/^Vehicle\b/, 'vehicle'], [/^(?:Door)\b/, 'door']];
const worksOn = name => WORKS_ON.find(([re]) => re.test(name))?.[1];
let index = null;
useVocabulary(() => index?.idf || []);
function build() {
  const docs = [], df = new Map();
  for (const a of API) {
    const w = new Map();
    const put = (text, weight) => { for (const t of split(text)) { if (STOPS.has(t)) continue; const s = stem(t); if ((w.get(s) || 0) < weight) w.set(s, weight); } };
    // What a call does stands in its first sentence; what comes after mentions the rest of the world.
    const first = /^[\s\S]*?(?:[.:](?=\s)|$)/.exec(a.summary)[0];
    put(first, 1.6); put(a.summary.slice(first.length), 0.7);
    put(a.sig, 1.2);
    // The expressions above are read the same way here as in a goal, or "knock him out" would not find its own words.
    const tags = a.tags.map(idioms);
    put(tags.join(' '), 3);
    put(callsOf(a).join(' '), 3);
    const asks = (ASKS[a.name] || '').split(';').map(t => split(idioms(t)).filter(x => !STOPS.has(x)).map(stem)).filter(t => t.length);
    for (const t of asks) put(t.join(' '), 2.6);
    put(a.name, 3.5);
    for (const s of w.keys()) df.set(s, (df.get(s) || 0) + 1);
    docs.push({ a, w, core: isCore(a.name) || !!a.dynamic, tags: [...tags.map(t => split(t).map(stem)), ...asks].filter(t => t.length > 1), size: Math.sqrt(1 + w.size / 60) });
  }
  const idf = new Map([...df].map(([s, n]) => [s, Math.log(1 + docs.length / n)]));
  const has = new Map();  // word -> the entries it stands in, with its weight there
  for (const d of docs) for (const [w, x] of d.w) { if (!has.has(w)) has.set(w, []); has.get(w).push([d, x]); }
  // Which name comes first in the alphabet, asked for every two calls that fit equally well.
  const nth = new Map(docs.map(d => d.a).sort((x, y) => x.name.localeCompare(y.name)).map((a, i) => [a, i]));
  return { docs, idf, has, nth, ...sayings(docs) };
}
// Every way of asking for a call that acts on the game, as ideas (everyday.mjs): the phrases of asks.mjs, its tags, its name
// and the first thing its text says. A new call is found by its own tags and summary, before anybody writes phrases for it.
function sayings(docs) {
  const phrases = [], calls = new Map(), seenIn = new Map();
  // What each phrase says is kept (kept.mjs) by the phrase, as [entries, what else ideas() tells of it].
  const said = keptOf('phrases') ?? new Map();
  let more = false;
  const meant = text => {
    const x = said.get(text);
    if (x) return meansOf(text, Object.assign(new Map(x[0]), x[1]));
    const v = ideas(text, true);
    more = true; said.set(text, [[...v], { ...v }]);
    return v;
  };
  const add = (a, text, worth) => {
    const v = meant(text);
    if (!v.size) return;
    // "Car" alone says what a call is about, not what it does: it fits every request about a car.
    if (v.bare && v.types.length && !v.has('new')) worth *= 0.5;
    phrases.push({ a, text, v, worth, type: v.type, question: v.question, on: worksOn(a.name), self: v.has('self'), fresh: v.has('new'), spawns: v.has('spawn'), ped: a.name.startsWith('Ped.'), makes: /^spawn\.(?!recent)/.test(a.name), mine: a.name.startsWith('me.') && a.name !== 'me.switchTo' });
    for (const k of v.keys()) { if (!seenIn.has(k)) seenIn.set(k, new Set()); seenIn.get(k).add(a); }
  };
  for (const { a, core } of docs) {
    if (!core) continue;
    calls.set(a, MOST.has(a.name) ? 1.06 : 1);
    for (const t of (ASKS[a.name] || '').split(';')) if (t.trim()) add(a, t, 1);
    for (const t of a.tags) add(a, t, /\s/.test(t) ? 0.97 : 0.8);
    for (const c of callsOf(a)) add(a, c.split('.').slice(CLASS.test(c) ? 1 : 0).join(' '), 0.85);
    add(a, /^[\s\S]*?(?:[.:;(](?=\s|$)|$)/.exec(a.summary)[0].slice(0, 160), 0.85);
  }
  if (more) keep('phrases', said);
  const rare = new Map([...seenIn].map(([k, of]) => [k, Math.log(1 + calls.size / of.size)]));
  const post = new Map();
  phrases.forEach((p, i) => {
    let n = 0;
    for (const [k, share] of p.v) { const w = share * rare.get(k); n += w * w; if (!post.has(k)) post.set(k, []); post.get(k).push([i, w]); }
    p.norm = Math.sqrt(n);
  });
  return { phrases, calls, rare, post };
}
// The entries that fit, best first: [{ a, score, words, phrase }] (words: the goal's own, as stems, that it was
// found by; phrase: a tag of several words is in the goal whole;
// whole: every word of the goal that says something is in it).
// extra: calls that a thing named in the goal is used with ("dolphin" is somebody the game can make: spawn.ped).
// The planning tools that a goal's own words name, for a goal that did not ask for planning: said beside the calls that act
// on the game, never in their place.
export const planningFor = (goal, limit = 3) => (asksPlanning(goal) ? [] : rankApi(goal, { limit: 400, min: 1 }).filter(x => x.behind && x.own && x.words.length > 1)
  .filter((x, i, l) => l.findIndex(y => y.a.name.split('.')[0] === x.a.name.split('.')[0]) === i).slice(0, limit).map(x => x.a));
// One answer of help ranks the same goal several times: the last goal's list is kept.
let last = null;
export function rankApi(goal, { limit = 8, min = 4, extra = [] } = {}) {
  const key = goal + '\n' + extra.join();
  if (last?.key !== key) last = { key, list: rankAll(goal, extra) };
  return last.list.filter(x => x.score >= min).slice(0, limit);
}
function rankAll(goal, extra) {
  index ??= build();
  const list = byWords(goal, extra);
  return asksPlanning(goal) ? list : byIdeas(goal, list, extra);
}
// What looks at a thing changes nothing on it: the camera going round a statue does not make the statue spin.
const SEES = /^(?:cam|film|capture|shot|controller)\b/;
// What a step of a request says, beside every way of asking for a call: how alike the two are, 0 to 1 and a little over.
function alike(step) {
  let v = ideas(step);
  // "Paramedics", "boat": somebody or something and nothing else. Who types that wants one.
  if (v.bare && !v.question && !v.has('new') && ['person', 'vehicle', 'thing'].includes(v.type) && !v.has('self') && !/^(?:the|my|this|that|his|her|these|those)\b/.test(step)) v = Object.assign(new Map([...v, ['new', 1], ['spawn', 0.4]]), { type: v.type, types: v.types, question: v.question });
  const rules = RULES.filter(r => v.has(r)), got = new Float64Array(index.phrases.length), hit = [];
  let n = 0;
  for (const [k, share] of v) {
    const w = share * (index.rare.get(k) ?? 3.5);  // an idea no call knows is a part of the request that nothing answers
    n += w * w;
    for (const [i, x] of index.post.get(k) || []) { if (!got[i]) hit.push(i); got[i] += w * x; }
  }
  const norm = Math.sqrt(n), best = new Map(), self = v.has('self'), fresh = v.has('new'), spawns = v.has('spawn'), person = v.has('person'), vehicle = v.has('vehicle');
  const driven = ['drive', 'follow', 'fly', 'enter', 'exit', 'chase'].some(k => v.has(k)), rides = driven && !v.has('enter') && !v.has('exit');  // somebody sits in a car that follows
  const about = ['vehicle', 'thing', 'building', 'picture', 'door', 'person'].includes(v.type);
  for (const i of hit) {
    const p = index.phrases[i];
    let s = p.worth * got[i] / (norm * p.norm);
    if (rules.length && rules.some(r => p.v.has(r))) s = 0.7 + 0.35 * s;
    // The same kind of thing speaks for a call, another kind against it, and "fix me" is not about a car.
    if (v.type && p.type) s *= v.type === p.type ? 1.05 : v.has(p.type) || p.v.has(v.type) ? 1 : 0.75;
    else if (v.type) s *= p.self && !self ? 0.75 : 0.93;
    if (p.on && !driven && about && !self && !v.has(p.on) && !p.v.has(v.type)) s *= 0.85;
    // "The dog" is there already, "a dog" has to be made; and who does a thing that nobody is named for is the player.
    if (p.fresh && p.spawns && v.types.length && !fresh && !spawns) s *= 0.85;
    // "Make a table smaller" is about its size: a way of asking that only shares the table is not about that.
    if (v.changes && (!v.changes.some(k => p.v.has(k)) || SEES.test(p.a.name))) s *= 0.7;
    if (p.ped && !rides && !person && !v.question && v.type) s *= 0.93;
    if (fresh && spawns && p.fresh && p.spawns) s *= 1.1;  // "a fast car" is wanted, not a car made faster
    if (v.question && p.makes) s *= 0.75;  // "does the game have a tank" makes none
    if (p.mine && person && !self) s *= 0.88;  // "give him a rifle" is not for the player
    if (p.on === 'vehicle' && v.type && !vehicle) s *= 0.9;
    if (v.question !== p.question) s *= v.question ? 0.88 : 0.86;
    const had = best.get(p.a);
    if (!had) best.set(p.a, [s, 0, p]); else if (s > had[0]) { had[1] = had[0]; had[0] = s; had[2] = p; } else if (s > had[1]) had[1] = s;
  }
  return new Map([...best].map(([a, [x, y, p]]) => [a, { near: (x + 0.12 * y) * index.calls.get(a), text: p.text, beside: !!v.changes && !v.changes.some(k => p.v.has(k)) }]));
}
// What stands at the head of a step and is not there yet has to be made first: "a red car drives up", "two men get out".
const MADE = { vehicle: () => 'spawn.vehicle', person: many => (many ? 'spawn.peds' : 'spawn.ped'), thing: () => 'spawn.model' };
// "Helicopter lands and ...": somebody or something named without "the" is new as well.
const BARE = /^(?!(?:he|she|they|it|him|her|them|everyone|everybody|people|jason|lucia|cops|police|traffic)\b)([a-z]+) (?!and\b)[a-z]+/;
const HEAD = /^(?:please |have |let |make |spawn |create |add |and |there is |there are )*(an?|some|two|three|four|five|six|seven|eight|nine|ten|many|several|\d+) /;
// Every call for one step, best first: how alike it is to a way of asking for the call, and which words of the reference it shares.
function scored(step, list) {
  const near = alike(step), words = new Map(list.map(x => [x.a, x])), all = new Set([...near.keys(), ...list.filter(x => x.core && !x.behind).map(x => x.a)]);
  return [...all].map(a => {
    const n = near.get(a)?.near || 0, lex = Math.min(45, words.get(a)?.score || 0) * (near.get(a)?.beside ? 0.7 : 1);
    // To make one first is the way there, and what changes it the answer (the script makes it for that call).
    return { a, near: n, phrase: near.get(a)?.text, lex, s: (34 * n + 0.4 * lex) * (near.get(a)?.beside && a.name.startsWith('spawn.') ? 0.85 : 1) };
  }).sort((x, y) => y.s - x.s || index.nth.get(x.a) - index.nth.get(y.a));
}
// Why a request gets the calls it gets: for whoever changes the phrases (tools/check/check-player-asks.mjs --why "...").
export const explain = step => { index ??= build(); return scored(step, byWords(step, [])); };
// "Unlock the door, open it": what "it" is was said a step before. "She walks over, kisses him and leaves": so was who.
const WHO = /^(?:then |and |the |an? |two |three |\d+ )*(he|she|they|\w+) (?!and\b)\w+/, GOES_ON = /^(?:then |and )*(?!(?:his|this|its|is|was|yes|us|as|does|has)\b)\w+[^s\W]s\b/;
const PARTS = ['trunk', 'bonnet', 'window', 'light', 'radio', 'music', 'engine'];  // what "it" can be beside a kind of thing
function pointed(steps) {
  let what = null, who = null, some = false;
  return steps.map(step => {
    const subject = WHO.exec(step)?.[1], is = subject && ideas(subject);
    if (who && GOES_ON.test(step) && !(is?.types.length && !is.has('animation'))) step = who + ' ' + step.replace(/^(?:then |and )+/, '');
    else if (is?.types[0]?.type === 'person') who = /^(?:he|she|they)$/.test(subject) ? subject : 'he'; else who = null;
    const m = ideas(step), named = m.types.find(x => x.type !== 'person' && x.type !== 'camera') || PARTS.filter(k => m.get(k) >= 0.9).map(idea => ({ idea }))[0];
    // "Spawn a zombie and let it chase me": a zombie is somebody.
    if (m.types[0]?.type === 'person' && m.types[0].fresh) some = true;
    else if (some && !named && !what && /\bit\b/.test(step)) return step.replace(/\bit\b/, 'him');
    if (what === 'vehicle' && named?.type === 'door') return step.replace(/\b(?=doors?\b)/, 'car ');
    if (named && !(what && /\b(?:it|them)\b/.test(step))) what = named.idea;
    return !named && what && /\bit\b/.test(step) && !/^(?:then |and )?(?:film|record|capture)\b/.test(step) ? step.replace(/\bit\b/, 'the ' + (what === 'thing' ? 'object' : what)) : step;
  });
}
function byIdeas(goal, list, extra) {
  const steps = pointed(stepsOf(goal).slice(0, 6)), byCall = new Map(list.map(x => [x.a, x]));
  const entry = (a, s, sure) => { const x = byCall.get(a); return { ...(x || { a, words: ideas(goal).words, phrase: false, whole: false, said: ideas(goal).words.length, core: true, own: 0 }), score: s, ...(sure ? { phrase: true, whole: true } : {}) }; };
  const ranked = steps.map(step => scored(step, steps.length > 1 ? byWords(step, []) : list));
  const behind = list.filter(x => !x.core);
  // A planning tool that is named by all of the words, and by more of them than any call on the game is ("light falloff in lux") is what is meant,
  // unless one of those is asked for nearly word for word.
  const best = ranked[0][0];
  if (steps.length < 2 && best && best.near < 0.93) for (const x of behind) if (!x.behind && x.whole) x.score = Math.max(x.score, best.s + 1);
  if (steps.length < 2) return [...ranked[0].map(x => entry(x.a, x.s, x.near > 0.93)), ...behind].sort((x, y) => (x.behind ? 1 : 0) - (y.behind ? 1 : 0) || y.score - x.score);
  // Several steps: each step's call in the order they were said, before it what has to be made for it, then the second choices.
  const order = [], take = a => { if (a && !order.includes(a)) order.push(a); };
  steps.forEach((step, i) => {
    const head = HEAD.exec(step), bare = !head && BARE.exec(step), first = bare && knownWord(stem(bare[1])) ? ideas(bare[1]) : null;
    const type = head ? ideas(step).types[0]?.type : first?.type && first.type !== 'thing' && !first.has('drive') ? first.type : null;
    if (MADE[type] && !/^spawn\./.test(ranked[i][0]?.a.name || '')) take(API.find(a => a.name === MADE[type](head ? !/^an?$/.test(head[1]) : /s$/.test(bare[1]))));
    take(ranked[i][0]?.a);
  });
  // Where the first two are close, the second may be the one that is meant: those stand first.
  ranked.flatMap(r => r.slice(1, 3).map((x, k) => ({ a: x.a, sure: x.s / r[0].s - 0.15 * k }))).sort((x, y) => y.sure - x.sure).forEach(x => take(x.a));
  const out = order.map((a, i) => ({ ...entry(a, 60 - 3 * i, false), step: true }));
  return [...out, ...list.filter(x => !order.includes(x.a)).map(x => ({ ...x, score: Math.min(x.score, 8) }))].sort((x, y) => (x.behind ? 1 : 0) - (y.behind ? 1 : 0) || y.score - x.score);
}
// The steps of a request with the calls that fit each, best first: what a script is written from (lang/recipe).
export function rankedSteps(goal) {
  index ??= build();
  const steps = pointed(stepsOf(goal).slice(0, 8));
  return { steps: steps.map(s => s.trim()), ranked: steps.map(step => scored(step, byWords(step, [])).slice(0, 12)) };
}
rankOf.set(rankedSteps);
export const stepsIn = goal => (asksPlanning(goal) ? [goal] : stepsOf(goal).slice(0, 6));
function byWords(goal, extra) {
  const production = asksPlanning(goal), named = familiesIn(goal);
  goal = production ? goal : spelledOut(goal);
  const plain = split(idioms(goal)), said = [...new Set(plain.filter(w => !STOPS.has(w)).map(stem))];
  if (!said.length) return [];
  const all = new Set(plain.map(stem));
  const low = String(goal).toLowerCase().trim(), frames = FRAMES.filter(([re]) => re.test(low)).map(([, words, kind]) => ({ words: words.map(stem), kind }));
  // "A ladder up to the roof", "a truck into the shop": what follows the preposition says where, not what is wanted.
  const cut = plain.findIndex((w, i) => i > 1 && /^(?:on|onto|in|into|inside|at|to|above|over|under|below|behind|near|from|through|across|along)$/.test(w)), place = new Set(cut < 0 ? [] : plain.slice(cut + 1).map(stem).filter(w => !plain.slice(0, cut).map(stem).includes(w)));
  const out = [], found = new Map();  // doc -> { s, own, words }; own: words of the goal that stand in its name or tags, not only in its text
  const at = d => found.get(d) || (found.set(d, { s: 0, own: 0, words: [] }), found.get(d));
  for (const w of said) {
    const best = new Map(), alike = same.get(w) || [], less = (GENERIC.has(w) || alike.some(m => GENERIC.has(m)) ? 0.4 : 1) * (place.has(w) ? 0.7 : 1);
    for (const m of [w, ...alike]) {
      const worth = (m === w ? 1 : 0.75) * (index.idf.get(m) || 0);
      for (const [d, x] of index.has.get(m) || []) { if ((best.get(d) || 0) < worth * x) best.set(d, worth * x); if (m === w && x >= 2.6) at(d).own++; }
    }
    for (const [d, x] of best) { const f = at(d); f.s += x * less; f.words.push(w); }
  }
  for (const d of index.docs) if (!found.has(d) && (extra.includes(d.a.name) || frames.some(f => DOES[f.kind].includes(d.a.name)))) at(d);
  for (const [d, f0] of found) {
    let { s } = f0;
    const { own, words } = f0;
    // The shape of the request counts like one more word, and only for calls that something else of it speaks for too,
    // or that are what such a request is always about.
    let spoken = words.length;
    for (const f of frames) if (DOES[f.kind].includes(d.a.name)) { s += 9; spoken += 1; } else if (s && f.words.some(w => (d.w.get(w) || 0) >= 3)) s += 2;
    if (extra.includes(d.a.name)) { s += 9; spoken += 1; }
    if (!s) continue;
    // A tag of several words that the goal holds whole says exactly this.
    const phrase = d.tags.find(t => t.every(x => all.has(x)));
    if (phrase) s += 6 + 2 * phrase.length;
    s = s / d.size * (0.55 + 0.45 * Math.min(1, spoken / said.length));
    if (!production) s *= d.core ? 1.5 : 0.7;
    else if (named.has(d.a.name.split('.')[0])) s *= 1.3;
    const companion = !d.core && COMPANION.exec(d.a.name);
    if (companion && !split(companion[1]).some(w => all.has(stem(w)))) s *= 0.75;
    if (s >= 1) out.push({ a: d.a, score: s, words, phrase: !!phrase, whole: words.length === said.length, said: said.length, core: d.core, own });
  }
  // Nobody asked for planning: a planning tool that shares a word or two stands behind every call that acts on the game,
  // however rare the word is. One that is named by more of the goal's words than any of those keeps its place.
  if (!production) {
    const most = Math.max(1, ...out.filter(x => x.core).map(x => x.own));
    for (const x of out) if (!x.core) { if (x.own > most && x.own > x.said / 2) x.score *= 1.5 / 0.7; else x.behind = true; }
  }
  return out.sort((x, y) => (x.behind ? 1 : 0) - (y.behind ? 1 : 0) || y.score - x.score || index.nth.get(x.a) - index.nth.get(y.a));
}
