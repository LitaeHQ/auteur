// What a goal asks for, read as labels and constraints rather than as one category.
//
// "spawn 91 bare-chested dancers in a line facing me, never flee" is not "a spawn request": it is spawn + formation
// + looks + facing + calm, with a count (91), a formation (line), a facing target (me) and a look filter
// ("bare-chested"). Every label that applies is kept, each with the engine call that does it directly, so help
// answers with the whole plan instead of the first keyword it met.
//
//   readIntents(goal)  -> { tags, constraints, parts: [{ text, tags }], multi }
//   planFor(goal)      -> { tags, constraints, steps: [{ tag, hint, apis }], apis, sketch }
//   decomposeGoal / intentHint: the earlier interface, kept for callers that use it (now multi-label).
//
// The hints name the language's own calls (lang/api.mjs).

const RANGE_GUARD = /\b(?:between|from)\s+[^\s,.;]+\s+and\s+[^\s,.;]+/gi;
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 };
const VEHICLE_WORDS = /\b(?:car|cars|vehicle|vehicles|bike|bikes|motorcycle|motorcycles|truck|trucks|plane|planes|jet|jets|airliner|helicopter|helicopters|chopper|boat|boats|tank|tanks|van|vans|bus|buses|ride)\b/;
const PEOPLE_WORDS = /\b(?:ped|peds|people|person|npc|npcs|dancers?|strippers?|guards?|bodyguards?|cops?|girls?|guys?|men|women|man|woman|characters?|actors?|crowd|cast|animals?|dogs?|cats?|mandys?|jasons?|lucias?|clones?|copies)\b/;

// One entry per label. re: what in the goal means it. apis: the calls that do it. hint: one line, engine first.
// Order is the order a script does them in.
const TAGS = [
  { tag: 'switch', re: /\b(?:switch(?:ing)? (?:to|from|me|protagonists?|characters?)|swap (?:to|me|protagonists?|characters?)|(?:play|spawn me|control|be) as (?:the real )?(?:jason|lucia)|other protagonist|real (?:jason|lucia)|protagonist)\b/,
    apis: ['me.switchTo'],
    hint: c => 'me.switchTo(' + (c.who ? JSON.stringify(c.who) : '"Jason" | "Lucia"') + ') is the real protagonist switch (the story character, at your spot): not a model change.' },
  { tag: 'become', re: /\b(?:turn (?:me|myself) into|become|make me (?:look like |into )?|look like|model changer|change (?:my )?model|dress(?:ed)? (?:me )?(?:up )?as)\b/,
    apis: ['Ped', 'looks'],
    hint: () => 'To look like someone: me.wearLook(index, donorModel) wears that model\'s Look on the player directly (looks.list(model) lists them); facts.query("ped", { query }) finds the model. me.switchTo() is for Jason/Lucia themselves.' },
  { tag: 'teleport', re: /\b(?:teleport|tp|warp|goto|go to|take me to|bring me to|put me (?:at|on top of|back at))\b/,
    apis: ['me.goto', 'me.teleport'],
    hint: () => 'me.goto(placeName) or me.teleport([x, y]) (ground found, world streamed, rolled back if it fails); a vehicle you are in comes along.' },
  { tag: 'spawn', re: /\b(?:spawn(?:ing|ed)?|summon|create|bring in|populate|generate|place \d+|put \d+|add \d+|line up|get me (?:all|every|\d+)|give me \d+)\b/,
    apis: c => (c.subject === 'vehicle' ? ['spawn.vehicle'] : c.count > 1 || c.formation || c.plural ? ['spawn.peds'] : ['spawn.ped', 'spawn.peds']),
    hint: c => (c.subject === 'vehicle'
      ? 'spawn.vehicle(what, { at, heading, inside }) creates it through the engine; facts.query("vehicle", ...) picks the model.'
      : `spawn.peds(modelOrList, ${c.count || 'count'}, { formation, spacing, facing, hold }) creates the whole cast in one call and returns a Group${c.count > 64 ? ' (' + c.count + ' is fine: created in batches, laid out as one formation)' : ''}; facts.query("ped", { query }) finds models.`) },
  { tag: 'formation', re: /\b(?:in a (?:line|row|grid|circle|ring|arc|semicircle|queue)|line|row|rows|grid|circle|ring|arc|semi-?circle|formation|shoulder to shoulder|side by side|single[- ]file|lined? up|queue|spaced|apart)\b/,
    apis: ['spawn.peds', 'Group'],
    hint: c => `Formation is an option, not a loop: { formation: "${c.formation || 'line'}"${c.spacing ? ', spacing: ' + c.spacing : ', spacing'} } on spawn.peds, or group.layout({ formation, spacing, at, heading }) for peds that already exist.` },
  { tag: 'looks', re: /\b(?:looks?|variants?|bare[- ]?chested|topless|shirtless|appearance|outfit variants?|same outfit|different outfits?|wearing|dressed in|in (?:a |her |his |their )?(?:bikini|underwear|lingerie|uniform|suit|swimsuit))\b/,
    apis: ['looks', 'Ped'],
    hint: c => `A model's variants are Looks: ped.looks() / looks.list(ped) lists them, ped.wearLook(index) wears one directly${c.look ? `; for "${c.look}" use looks.query(ped, { lacks: [...] }) where the addon reports each look's parts, else wear a look and read ped.metaped()` : ', looks.query(ped, { has, lacks }) filters them'}.` },
  { tag: 'strip', re: /\b(?:undress(?:ed|ing)?|naked|nude|take (?:it |them |everything )?off|taking off|without (?:any )?cloth\w*|no cloth\w*|cloth(?:es|ing) (?:off|removed)|remove (?:all )?(?:the |their |her |his |my )?cloth\w*|strip (?:them|her|him|me|all|every\w*|the)|stripped)\b/,
    apis: ['metaped'],
    hint: () => 'metaped.strip(pedOrGroupOrList) (or group.strip() / ped.strip()) removes clothing by handle, many peds in one settled call; metaped.policy(ped, { stayUndressed }) keeps it.' },
  { tag: 'body', re: /\b(?:body (?:shape|slider\w*|type|fat|muscle)|sliders?|muscle|physique|breasts?|butt|curv\w+|slim|skinny|buff)\b/,
    apis: ['Ped'],
    hint: () => 'ped.body() reads the body-shape controls of any ped and ped.setBody({ control: value }) sets them (the player too: me.setBody).' },
  { tag: 'calm', re: /\b(?:never (?:flee\w*|run\w*|scared|leave|react|attack)|(?:don'?t|do not|won'?t|not|no|without) (?:flee\w*|run(?:ning)?(?: away)?|scared|react\w*|panic\w*|attack\w*|mov\w+)|stay (?:calm|put|in place|there|still)|keep (?:them|her|him|it) (?:calm|still|there|in place)|calm|stand still|hold (?:still|position|their position)|frozen|freeze|not hostile|non-?hostile|peaceful|passive|ignore me)\b/,
    apis: ['Ped', 'Group'],
    hint: () => 'ped.hold() / group.hold() (or hold: true at spawn) blocks flee and combat reactions, keeps the task and freezes in place; ped.release() undoes it. One call, no per-frame native loop.' },
  { tag: 'face', re: /\b(?:fac(?:e|es|ing)(?! paint| mask)|look(?:ing)? at|turn(?:ed|ing)? (?:to|toward|towards|around)|toward(?:s)? me|same (?:way|direction)|heading|pointing (?:at|toward|towards))\b/,
    apis: ['Ped', 'Group'],
    hint: c => `ped.face(${c.facing === 'me' ? 'me' : 'target | degrees'}) / group.face(...) (or facing at spawn) turns them; headings in the language are DEGREES. The raw natives (SET_/GET_ENTITY_HEADING, GET_GAMEPLAY_CAM_ROT) are RADIANS: native.info(name) shows the unit.` },
  { tag: 'heal', re: /\b(?:heal|full health|restore (?:my )?(?:health|vitals)|revive)\b/,
    apis: ['me.heal'],
    hint: () => 'me.heal() restores health and vitals directly and keeps clothes and appearance.' },
  { tag: 'stats', re: /\b(?:max(?:ed)? stats|stats|stamina|god ?mode|invincib\w+|abilities|unlimited (?:ammo|stamina|focus))\b/,
    apis: ['Entity'],
    hint: () => 'entity.invincible(true) / setHealth work on any entity by handle, the player included (me). GTA VI has no skill-stat sliders.' },
  { tag: 'weapons', re: /\b(?:weapons?|guns?|loadout|ammo|explosives?|rifle|pistol|shotgun|smg|sniper|launcher|rpg|armed)\b/,
    apis: ['me.give', 'facts.query'],
    hint: () => 'me.give(weapon) by name or record; facts.query("weapon", ...) lists shop items and "weapontype" the engine figures. The player carries at most two long guns.' },
  { tag: 'activity', re: /\b(?:lap ?dance|private dance|dance|dancing|animations?|anim|anims|animscenes?|scenes?|cutscenes?|emotes?|scenarios?|pose|posing|sequence|clips?|activity|activities|perform\w*|sit(?:ting)?|lean(?:ing)?)\b/,
    apis: ['anim', 'scripts.search'],
    hint: () => 'anim.resolve(query) says what it is: a scenario (ped.scenario(hash)), an AnimScene (anim.scene.*), or only a clip dictionary. anim.clips(query) lists dictionaries with their clips: a dictionary is an asset, not something a ped plays by name. scripts.search(words) finds the game script that runs it.' },
  { tag: 'camera', re: /\b(?:screenshot|shot|picture|photo|camera|close-?up|zoom|focus on|film|frame)\b/,
    apis: ['shot', 'cam'],
    hint: () => 'shot({ focus: entityOrGroup, distance }) frames it with a leased camera and restores the view; cam.closeup(ped, "face") / cam.lookAt for more. The player is never moved for a picture.' },
  { tag: 'everyone', re: /\b(?:every(?:one|body)|every (?:ped|person|car|vehicle|npc)|all (?:the )?(?:peds|people|cars|vehicles|npcs|objects|entities)|whole (?:map|city|world)|entire (?:map|city|world)|pools?|around me|nearby)\b/,
    apis: ['world.scan', 'world.pools'],
    hint: () => 'world.scan({ radius }) reads everything the AI knows nearby in one frame; world.pools() walks the engine\'s own entity pools when the addon has them (it says so when it does not). Act on many with native.batch([...]).' },
  { tag: 'discovery', re: /\b(?:hooks?|hooking|wiretap|intercept|trace|tracing|record(?:ing)?|capture|watch what|(?:what|which) (?:natives? )?(?:does|did|do) the game (?:call|do|run|use)|(?:which|what) natives?|reverse|sniff|log (?:the )?(?:calls|natives))\b/,
    apis: ['hooks', 'trace', 'scripts.source'],
    hint: () => 'hooks.watch(namespacesOrNatives, { for }) records the natives the game itself calls, with arguments, while the thing happens (hooks.read() returns them); then scripts.callers(native) and scripts.source(name, { search }) show the game\'s own code for it.' },
  { tag: 'scripts', re: /\b(?:scripts?|decompil\w+|missions?|triggers?|how (?:does|do|is|are) (?:the game|gta|it|missions?)|game logic|source code|script (?:thread|vm)|threads?|what calls|callers?)\b/,
    apis: ['scripts.search', 'scripts.source', 'scripts'],
    hint: () => 'The game\'s own scripts are readable: scripts.search(words) finds them by name, by the names they use and the natives they call; scripts.source(name, { search }) reads the lines; scripts.callers(NATIVE) shows how the game passes its arguments. Live threads: scripts.threads().' },
  { tag: 'memory', re: /\b(?:memory|pointers?|address(?:es)?|offsets?|structs?|bytes|pattern scan|signature scan|aob|read (?:the )?(?:value|field|flag)s? (?:at|from)|rva|engine (?:struct|field|flag)s?)\b/,
    apis: ['mem', 'world.pools'],
    hint: () => 'mem.read(address, type) / mem.scan(pattern) / mem.module() read the game\'s memory with guarded access; mem.write needs { confirm: true }. The addon says when it was built without them.' },
];
const BY_TAG = new Map(TAGS.map(t => [t.tag, t]));
// The same hints in a line each, for a goal that carries many labels at once (help has a size limit).
const BRIEF = {
  switch: "me.switchTo(\"Jason\" | \"Lucia\"): the real protagonist switch, not a model change.",
  become: "me.wearLook(index, donorModel) wears another model's Look on the player; facts.query(\"ped\", { query }) finds the model.",
  teleport: "me.goto(place) / me.teleport([x, y]): ground found, world streamed, rolled back on failure.",
  spawn: "spawn.peds(models, count, opts) -> Group: any count in one call (batches of 64, one formation); models from facts.query(\"ped\", { query }).",
  formation: "formation / spacing / at are spawn.peds options; group.layout({ ... }) rearranges peds that exist.",
  looks: "ped.looks() lists a model's Looks, ped.wearLook(index) wears one; looks.query(ped, { has, lacks }) filters where parts are known, else read ped.metaped().",
  strip: "metaped.strip(pedOrGroupOrList) / group.strip(): clothing off by handle, many peds in one settled call.",
  body: "ped.body() reads and ped.setBody({ control: value }) sets the body shape of any ped.",
  calm: "hold: true at spawn, ped.hold() / group.hold(): stays put, never flees or fights; release() undoes it.",
  face: "facing: me at spawn, ped.face(target | degrees) / group.face(): the language speaks DEGREES; raw heading natives are RADIANS (native.info).",
  camera: "shot({ focus: entityOrGroup, distance }) frames it with a leased camera; the player is never moved.",
  activity: "anim.resolve(query): scenario, AnimScene or only a clip dictionary; anim.clips(query) lists clips; scripts.search(words) finds the game script behind it.",
  discovery: "hooks.watch(natives, { for }) then hooks.read(): what the game itself calls; scripts.callers(native) shows its source.",
  scripts: "scripts.search(words) / scripts.source(name, { search }) / scripts.callers(NATIVE) read the game's decompiled scripts.",
  everyone: "world.scan({ radius }) nearby in one frame; world.pools() the engine's own pools where the addon has them."
};
// The earlier single-label names, for callers that still switch on them.
const LEGACY = { strip: 'metaped.strip', become: 'become_or_wear_look', stats: 'stats_abilities', weapons: 'weapon_loadout', camera: 'camera_capture', calm: 'choreography', face: 'choreography', scripts: 'discovery' };

function protectSpans(text) {
  const saved = [];
  let s = String(text || '');
  s = s.replace(/"[^"]*"|'[^']*'/g, m => { saved.push(m); return `__SPAN_${saved.length - 1}__`; });
  s = s.replace(RANGE_GUARD, m => { saved.push(m); return `__SPAN_${saved.length - 1}__`; });
  return { s, restore: x => x.replace(/__SPAN_(\d+)__/g, (_, i) => saved[Number(i)]) };
}

function tagsOf(text) {
  const low = String(text || '').toLowerCase();
  return TAGS.filter(t => t.re.test(low)).map(t => t.tag);
}

// The numbers and choices a goal states: { count, plural, subject, formation, spacing, facing, calm, look, who, strip }.
export function constraintsOf(goal) {
  const low = String(goal || '').toLowerCase();
  const c = {};
  // How many: a number in front of what is made ("91 dancers", "20 mandys", "nine strippers"), not a time or a speed.
  const digits = /(?:^|[^\w.:$])(\d{1,4})(?![\w.:%]|\s*(?:km|kph|mph|m\b|meters?|metres?|am\b|pm\b|o'?clock|seconds?|minutes?|hours?|degrees?|deg\b|%))/.exec(low);
  const word = new RegExp('\\b(' + Object.keys(NUMBER_WORDS).join('|') + ')\\b(?!\\s*(?:of the|by one|at a time))').exec(low);
  if (digits) c.count = Number(digits[1]);
  else if (word && /\b(?:spawn|summon|create|line|row|get me|give me|bring|add|place|put)\b/.test(low)) c.count = NUMBER_WORDS[word[1]];
  if (/\b(?:all|every|each|many|several|multiple|a (?:bunch|group|crowd|line|row) of)\b/.test(low) || /\b(?:peds|people|npcs|dancers|strippers|guards|cops|girls|guys|men|women|characters|clones|copies|mandys)\b/.test(low)) c.plural = true;
  if (VEHICLE_WORDS.test(low) && !PEOPLE_WORDS.test(low)) c.subject = 'vehicle';
  else if (PEOPLE_WORDS.test(low)) c.subject = 'ped';
  // Formation and spacing.
  if (/\b(?:grid|rows|ranks|block)\b/.test(low)) c.formation = 'grid';
  else if (/\b(?:circle|ring|surround(?:ing)? me)\b/.test(low) && !/\bsemi-?circle\b/.test(low)) c.formation = 'circle';
  else if (/\b(?:arc|semi-?circle|half[- ]circle)\b/.test(low)) c.formation = 'arc';
  else if (/\b(?:line|row|shoulder to shoulder|side by side|single[- ]file|lined? up|queue)\b/.test(low)) c.formation = 'line';
  const apart = /(\d+(?:\.\d+)?)\s*(?:m|meters?|metres?)\s*(?:apart|spacing|between)/.exec(low);
  if (apart) c.spacing = Number(apart[1]);
  else if (/\bshoulder to shoulder\b/.test(low)) c.spacing = 0.7;
  // Which way they face.
  if (/\b(?:facing|face|faces|looking at|look at|toward|towards|turned to) (?:me|the player|us|the camera)\b/.test(low)) c.facing = 'me';
  else if (/\baway from (?:me|the player)\b/.test(low)) c.facing = 'away';
  else if (/\bsame (?:way|direction)\b/.test(low)) c.facing = 'same';
  else { const d = /\bfac(?:e|ing) (north|south|east|west)\b/.exec(low); if (d) c.facing = { north: 0, west: 90, south: 180, east: 270 }[d[1]]; }
  if (BY_TAG.get('calm').re.test(low)) c.calm = true;
  const look = /\b(bare[- ]?chested|topless|shirtless|in (?:a |her |his |their )?(?:bikini|underwear|lingerie|uniform|suit|swimsuit))\b/.exec(low);
  if (look) c.look = look[1];
  // Who to be: the one named after "to" / "as" ("switch from Lucia to the real Jason"), else the last one named.
  const who = /\b(?:to|as|into|become|be)\s+(?:the\s+)?(?:real\s+)?(jason|lucia)\b/.exec(low) || [...low.matchAll(/\b(jason|lucia)\b/g)].pop();
  if (who) c.who = who[1][0].toUpperCase() + who[1].slice(1);
  return c;
}

// The goal as clauses, each with every label that applies to it, and the labels and constraints of the whole.
export function readIntents(goal) {
  const raw = String(goal || '').trim();
  if (!raw) return { tags: [], constraints: {}, parts: [], multi: false };
  const { s, restore } = protectSpans(raw);
  const clauses = s.split(/\s*(?:;|\bthen\b|\band then\b|\bplus\b|,\s*(?:and\s+)?|\s+\band\b\s+|\s*&\s*)\s*/i).map(p => restore(p).trim()).filter(Boolean);
  const parts = [];
  for (const text of clauses) {
    const tags = tagsOf(text);
    // A clause with no label of its own belongs to the one before it ("91 dancers in a line, bare-chested").
    if (!tags.length && parts.length) { parts[parts.length - 1].text += ', ' + text; continue; }
    parts.push({ text, tags });
  }
  // Labels are read from the whole goal too: a phrase a split cut in two ("line up ... , facing me") still counts.
  const all = tagsOf(raw);
  const tags = TAGS.map(t => t.tag).filter(t => all.includes(t) || parts.some(p => p.tags.includes(t)));
  const constraints = constraintsOf(raw);
  // What the constraints imply even where no trigger word stood: a count of people is a spawn of several.
  if (constraints.look && !tags.includes('looks')) tags.push('looks');
  if (constraints.facing !== undefined && !tags.includes('face')) tags.push('face');
  if (constraints.formation && !tags.includes('formation')) tags.push('formation');
  // A number only counts as "how many" where something is made or arranged ("under 200 km/h" is not a cast of 200).
  if (!tags.includes('spawn') && !tags.includes('formation')) delete constraints.count;
  if (!tags.includes('formation')) delete constraints.formation;
  const ordered = TAGS.map(t => t.tag).filter(t => tags.includes(t));
  return { tags: ordered, constraints, parts, multi: ordered.length > 1 || parts.filter(p => p.tags.length).length > 1 };
}

// The one call a cast request amounts to, written out from the constraints.
function sketchOf(tags, c) {
  if (!tags.includes('spawn') || c.subject === 'vehicle') return null;
  if (!(tags.includes('formation') || tags.includes('calm') || tags.includes('face') || tags.includes('looks') || (c.count || 0) > 1)) return null;
  const opts = [];
  opts.push(`formation: "${c.formation || 'line'}"`);
  if (c.spacing) opts.push(`spacing: ${c.spacing}`);
  if (c.facing === 'me') opts.push('facing: me');
  else if (typeof c.facing === 'number') opts.push(`heading: ${c.facing}`);
  if (c.calm) opts.push('hold: true');
  const lines = [`const cast = await spawn.peds(models, ${c.count || 'count'}, { ${opts.join(', ')} });   // models: one name or a list, from facts.query("ped", { query })`];
  if (tags.includes('looks')) lines.push(`for (const p of cast.members) { const { looks } = (await p.looks()).value; await p.wearLook(/* index of the look wanted${c.look ? ': ' + c.look : ''} */ 0); }`);
  if (tags.includes('strip')) lines.push('await cast.strip();');
  if (c.facing === 'same' || c.facing === 'away') lines.push(`await cast.face(${c.facing === 'away' ? '((await me.heading()) + 180) % 360' : 'await me.heading()'});   // degrees`);
  lines.push('await check("all there", () => cast.length === ' + (c.count || 'count') + '); return cast.report();');
  return lines.join('\n');
}

// Everything help needs for the action side of a goal: which labels, which numbers, which calls, in order.
export function planFor(goal) {
  const { tags, constraints, parts, multi } = readIntents(goal);
  const steps = tags.map(tag => {
    const t = BY_TAG.get(tag);
    return { tag, hint: t.hint(constraints), brief: BRIEF[tag] || t.hint(constraints), apis: typeof t.apis === 'function' ? t.apis(constraints) : t.apis };
  });
  const apis = [...new Set(steps.flatMap(s => s.apis))];
  return { tags, constraints, parts, multi, steps, apis, sketch: sketchOf(tags, constraints) };
}

// The words of a goal that only said what to do or how to arrange it: taken out before the goal is read as a
// question of the game's data, so "spawn" is never mistaken for a category of some catalogue.
export function withoutActions(goal, tags = readIntents(goal).tags) {
  let s = String(goal || '');
  for (const tag of tags) {
    if (['weapons', 'activity', 'scripts', 'everyone', 'stats', 'body', 'looks', 'memory', 'heal'].includes(tag)) continue;  // their words name things the data has
    s = s.replace(new RegExp(BY_TAG.get(tag).re.source, 'gi'), ' ');
  }
  return s.replace(/\b(?:in a|me|them|her|him)\b\s*(?=[,.;]|$)/gi, ' ').replace(/\s*,\s*(?=,|$)/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

// ---- the earlier interface --------------------------------------------------------------------------------
// decomposeGoal(goal).intents: one entry per clause, with `operation` (its first label, under the name it had) and
// now `tags` (all of them); `tags` and `constraints` of the whole goal beside it.
export function decomposeGoal(goal) {
  const { tags, constraints, parts, multi } = readIntents(goal);
  const intents = parts.map(p => ({ operation: p.tags.length ? LEGACY[p.tags[0]] || p.tags[0] : 'query', tags: p.tags, text: p.text }));
  return { intents, multi, tags, constraints };
}

// The hint for a label, or for an intent of decomposeGoal (every label it has, joined).
export function intentHint(intent, constraints = {}) {
  const tags = typeof intent === 'string' ? [intent] : intent && intent.tags && intent.tags.length ? intent.tags : intent && intent.operation ? [Object.keys(LEGACY).find(k => LEGACY[k] === intent.operation) || intent.operation] : [];
  const hints = tags.map(t => BY_TAG.get(t)).filter(Boolean).map(t => t.hint(constraints));
  return hints.length ? hints.join(' ') : null;
}

export const INTENT_TAGS = TAGS.map(t => t.tag);
