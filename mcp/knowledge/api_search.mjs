// Which calls of the language fit a goal in a player's own words. A goal is a few ordinary words ("no more cops
// please"), the reference has a thousand entries: every word is weighed by how rare it is in the reference, a word
// of an entry's name or tags counts for more than one of its text, and words players use for the same thing are read
// as each other. Calls that act on the running game come before planning tools unless the goal is about production.
import { API } from '../lang/api.mjs';
import { AREAS, areaOf, callsOf, isCore } from '../lang/areas.mjs';
import { ASKS } from './asks.mjs';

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
// Forms that no ending gives away: what is said on the left, the word it is a form of on the right.
const IRREGULAR = new Map(('drove drive driven drive ran run shot shoot threw throw thrown throw broke break broken break fell fall fallen fall flew fly flown fly sat sit stood stand lay lie lying lie ' +
  'held hold hid hide hidden hide told tell heard hear took take taken take gave give went go gone go came come left leave brought bring caught catch fought fight stole steal stolen steal wore wear worn wear ' +
  'woke wake sank sink sunk sink swam swim dead die dying die burnt burn lit light spun spin swung swing tore tear torn tear blew blow blown blow threw throw built build men man women woman children child').split(' ').reduce((l, w, i, a) => (i % 2 ? l : [...l, [w, a[i + 1]]]), []));
// "Quieter" and "the darkest" ask for quiet and dark. Only from this list: "water" and "corner" compare nothing.
for (const a of ('quiet loud bright dark fast quick slow big small tall short heavy light strong weak warm cold hot wet dry clean dirty near close wide narrow long high low soft hard smooth rough deep old young new thick thin ' +
  'large tiny fat slim sharp calm angry happy sad nice cheap rich poor busy empty crazy funny scary wild cool safe').split(' ')) {
  const base = /[^aeiou][aeiou][bdgnt]$/.test(a) ? a + a.at(-1) : /[^aeiou]y$/.test(a) ? a.slice(0, -1) + 'i' : a.replace(/e$/, '');
  for (const end of ['er', 'est']) IRREGULAR.set(base + end, a);
}
export const stem = w => {
  w = IRREGULAR.get(w) || w;
  if (w.length > 4 && /ies$/.test(w)) w = w.slice(0, -3) + 'y';   // allies, parties, bodies
  if (w.length > 5 && /ing$/.test(w)) w = w.slice(0, -3).replace(/([bdfgmnprt])\1$/, '$1');
  else if (w.length > 4 && /ed$/.test(w)) w = w.slice(0, -2).replace(/([bdfgmnprt])\1$/, '$1');
  else if (w.length > 3 && /[^su]s$/.test(w)) w = w.slice(0, -1).replace(/(ch|sh|x|ss)e$/, '$1');
  return w.length > 4 ? w.replace(/[ey]$/, '') : w;
};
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
// The calls such a request comes down to.
const DOES = { makes: ['spawn.model', 'prefab.build', 'spawn.ped'], looks: ['world.scan', 'world.find'], asks: ['Entity', 'world.scan'], waits: ['game.when'] };
let index = null;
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
    docs.push({ a, w, core: isCore(a.name), tags: [...tags.map(t => split(t).map(stem)), ...asks].filter(t => t.length > 1), size: Math.sqrt(1 + w.size / 60) });
  }
  const idf = new Map([...df].map(([s, n]) => [s, Math.log(1 + docs.length / n)]));
  return { docs, idf };
}
// Every call that acts on the running game, as short as it can be said: names by area, the shared first part written once.
let short = null;
export function callIndex() {
  if (short) return short;
  const lines = [];
  for (const [key, title] of AREAS) {
    const roots = new Map();
    for (const a of API) {
      if (!isCore(a.name) || areaOf(a.name) !== key) continue;
      const [root, ...rest] = a.name.split('.');
      if (!roots.has(root)) roots.set(root, new Set());
      if (rest.length) roots.get(root).add(rest.join('.'));
      if (['Entity', 'Ped', 'Vehicle'].includes(a.name)) for (const c of callsOf(a)) if (c.includes('.')) roots.get(root).add(c.split('.')[1]);
    }
    if (roots.size) lines.push(title + ': ' + [...roots].map(([r, m]) => r + (m.size ? '.{' + [...m].join(' ') + '}' : '')).join('; '));
  }
  return short = lines.join('\n  ');
}
// A word the reference does not know may be a known one with a slip of the finger in it: one letter wrong, missing, too
// many, or two changed places. Only for longer words, whose first letter is right, and only when it can be read one way.
const slips = new Map();
function meant(w) {
  if (w.length < 5 || /\d/.test(w) || index.idf.has(w) || same.has(w)) return null;
  if (slips.has(w)) return slips.get(w);
  const near = v => {
    if (v[0] !== w[0] || Math.abs(v.length - w.length) > 1) return false;
    let i = 0; while (i < v.length && v[i] === w[i]) i++;
    return v.slice(i + 1) === w.slice(i + 1) || v.slice(i) === w.slice(i + 1) || v.slice(i + 1) === w.slice(i) || (v[i] === w[i + 1] && v[i + 1] === w[i] && v.slice(i + 2) === w.slice(i + 2));
  };
  const hits = [...new Set([...same.keys(), ...[...index.idf.keys()].filter(v => !/\d/.test(v))])].filter(v => v.length > 3 && near(v));
  slips.set(w, hits.length === 1 ? hits[0] : null);
  return slips.get(w);
}
// The entries that fit, best first: [{ a, score, words, phrase }] (words: the goal's own, as stems, that it was
// found by; phrase: a tag of several words is in the goal whole;
// whole: every word of the goal that says something is in it).
// extra: calls that a thing named in the goal is used with ("dolphin" is somebody the game can make: spawn.ped).
export function rankApi(goal, { limit = 8, min = 4, extra = [] } = {}) {
  index ??= build();
  const production = PRODUCTION.test(goal);
  const plain = split(idioms(goal)), said = [...new Set(plain.filter(w => !STOPS.has(w)).map(stem).map(w => meant(w) || w))];
  if (!said.length) return [];
  const all = new Set(plain.map(stem));
  const low = String(goal).toLowerCase().trim(), frames = FRAMES.filter(([re]) => re.test(low)).map(([, words, kind]) => ({ words: words.map(stem), kind }));
  // "A ladder up to the roof", "a truck into the shop": what follows the preposition says where, not what is wanted.
  const cut = plain.findIndex((w, i) => i > 1 && /^(?:on|onto|in|into|inside|at|to|above|over|under|below|behind|near|from|through|across|along)$/.test(w)), place = new Set(cut < 0 ? [] : plain.slice(cut + 1).map(stem).filter(w => !plain.slice(0, cut).map(stem).includes(w)));
  const out = [];
  for (const d of index.docs) {
    let s = 0;
    const words = [];
    for (const w of said) {
      let best = (d.w.get(w) || 0) * (index.idf.get(w) || 0);
      for (const m of same.get(w) || []) best = Math.max(best, 0.75 * (d.w.get(m) || 0) * (index.idf.get(m) || 0));
      if (place.has(w)) best *= 0.7;
      if (best) { s += GENERIC.has(w) || [...(same.get(w) || [])].some(m => GENERIC.has(m)) ? best * 0.4 : best; words.push(w); }
    }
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
    if (s >= min) out.push({ a: d.a, score: s, words, phrase: !!phrase, whole: words.length === said.length, said: said.length });
  }
  return out.sort((x, y) => y.score - x.score || x.a.name.localeCompare(y.a.name)).slice(0, limit);
}
