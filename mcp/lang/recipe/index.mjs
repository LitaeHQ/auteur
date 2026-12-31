// A whole request as one script: help finds the steps and the calls (knowledge/api_search.mjs), this puts them together. Who and what
// the request names is made or looked up once and used on; what a step has to wait for is waited for; a recording lies around what it
// films; and at the end every step is checked by what its call read back. Nothing here is written for one sentence: how a call takes its
// arguments stands in writers.mjs, and a call without a writer comes from its own example (adapt.mjs).
import { cannot } from '../../knowledge/cannot.mjs';
import { ruleOf } from '../../knowledge/everyday.mjs';
import { conditionFor } from '../../knowledge/triggers.mjs';
import { adapt } from './adapt.mjs';
import { Cast } from './cast.mjs';
import { hourIn, isNew, numberOf, quotesIn, skyIn, thingsIn } from './read.mjs';
import { filmOf } from './film.mjs';
import { doesHarm, ordered } from './harm.mjs';
import { READS } from './reads.mjs';
import { missionOf, performanceOf } from './whole.mjs';
import { SPEAKS, TURNED, WRITERS } from './writers.mjs';

// Over the lists of tools/check a call without a writer that scores less than this is the wrong one every second time.
const SURE = 45;
const READ = 38;  // the same for a question and the call that reads the answer
const ALSO = ['wardrobe.wear', 'Ped.give', 'Ped.goTo', 'Ped.fight', 'Ped.follow', 'Group.act'], ALSO_SAYS = { 'Ped.goTo': /\b(?:walk|run|go|come|stroll|jog)(?:s|es)? (?:over |up |in )?(?:to|into|towards?|over)\b/, 'Ped.fight': /\b(?:fight|attack|chase)\w* (?:me|us)\b/, 'Ped.follow': /\bfollow/, 'Group.act': /\b(?:danc|wav|cheer|sitting|clapping)/, 'wardrobe.wear': /\b(?:wearing|dressed|in a (?:\w+ )?(?:dress|suit|shirt|jacket|hat|coat|bikini|hoodie)|in (?:\w+ )?(?:suits|dresses|jackets|hats|uniforms|coats))\b/, 'Ped.give': /\bwith (?:an? |his |her )?\w+/ };
const q = JSON.stringify, AsyncFunction = (async () => {}).constructor;
const ASKED = /^(?:and )?(?:all (?:the )?\w+ (?:that|who|with|which)|what|whats|which|who|whos|whose|where|when|why|how|is|are|am|was|were|does|do (?:i|we|they|you)|did|has|have (?:i|we|they)|can i|could i)\b/;
export const FILMS = /\b(?:film|record|capture|video|clip|shoot (?:a|the) (?:scene|video|film))\b/;
// What the player says about themselves or the evening asks for nothing: "we're doing a bit", "i'll have finished my drink by then".
const REMARK = /^(?:(?:and|but|cause|because|so) )?(?:i am|im|i will have|ill have|we are|were|you are|its|it is|(?:he|she) is (?:sitting )?right here|(?:he|she|that \w+) was) (?!.*\b(?:want|need|film|please|can you|could you|make|put|give|let)\b)/;
// "I'm filming a little movie so can you make two guys walk in": what is asked comes after the "so can you".
const PREFACE = /^(?:i am|im|we are|its|it is|there is) .{3,60}? so (?:can|could|would) you (?:please )?(?=\w+ .)/;
const OUT = /\b(?:gets?|getting|steps?|climbs?|jumps?|hops?) out\b|\bexits?\b/;
const PICKS = /\bpick(?:s|ing)? (?:me|us) up\b|\bcollects? (?:me|us)\b/;
// "With a traffic cone on his head": a thing that is no clothing hangs on whoever the step is about.
const WORN = /(?: ?\b(?:with|wearing|has|having|puts?|gets?) |^)(an? (?:[a-z]+ ){0,2}?[a-z]+) (?:on|over|around|on top of) (his|her|their|my|its) (head|neck|back|shoulders?)\b/;
const CLOTHES = /\b(?:hat|cap|helmet|mask|scarf|hood|wig|necklace|tie|glasses|beanie|backpack)s?$/;
const BONE = { head: ['skel_head', '[0, 0, 0.15]'], neck: ['skel_neck1', '[0, 0, 0]'], back: ['skel_spine3', '[0, -0.2, 0]'], shoulder: ['skel_spine3', '[0.2, 0, 0.2]'] };
const wornIn = step => { const m = WORN.exec(step.toLowerCase()), wear = m && CLOTHES.test(m[1]) ? m[1].replace(/^an? /, '') : null, n = m && (wear ? { text: wear } : thingsIn(m[1]).find(x => x.type === 'thing')); return n ? { wear, thing: n, on: m[3].replace(/s$/, ''), mine: m[2] === 'my', rest: step.toLowerCase().replace(m[0], '').trim() } : null; };
const TOGETHER = /\bwhile\b|\bat the same time\b|\bmeanwhile\b|\bas (?:he|she|it|they)\b/;

// The view a writer has on one step.
function view(step, i, all, cast, memo) {
  const tokens = step.toLowerCase().split(/[^a-z0-9']+/).filter(Boolean).filter(w => !['then', 'and', 'please', 'now'].includes(w));
  const things = thingsIn(step), first = things[0], persons = ['person', 'animal', 'people', 'all', 'jason', 'lucia'];
  const heads = first && (/^(?:make|let|have|get|tell|ask|send|order|want)$/.test(tokens[0]) || first.at <= (/^(?:then|and)/.test(step) ? 1 : 0) || tokens[0] === 'i' );
  const led = heads ? things.find(n => [...persons, 'me'].includes(n.type) && (!n.prep || n.at < 2)) : null;
  // Who a word of this step means is asked once: a second question would make a second man.
  const asked = new Map(), meant = (n, make) => { if (!asked.has(n)) asked.set(n, cast.get(n, make)); return asked.get(n); };
  const s = {
    step, goal: memo.goal, cast, things, memo, over: i === all.length - 1, stays: true,
    who() {
      if (/^one$/.test(tokens[0]) && first?.type !== 'vehicle') { const g = cast.all.findLast(x => x.many && x.type !== 'thing' && x.list); if (g) return memo.next = { name: `${g.list}[0]`, type: 'person', word: 'one', of: g }; }
      // "Put him in the passenger seat": he is who gets in.
      const put = /^(?:put|seat|place|sit|get|throw)$/.test(tokens[0]) && first?.pronoun && first.at === 1 && first.type === 'person'; if (put) return memo.next = meant(first);
      if (/^(?:sit|seat)$/.test(tokens[0]) && first?.type === 'me' && first.at === 1) return memo.next = { name: 'me', type: 'person', me: true };
      let m = led && !(led.type === 'me' && things.length > 1 && /^(?:make|let|have|get|send)$/.test(tokens[0]) && false) ? meant(led, { opts: memo.hold ? ['hold: true'] : [] }) : null;
      if (!m && heads && first?.type === 'vehicle') m = null;
      if (!m) { const atMe = things.some(n => n.type === 'me' && n.prep); m = memo.subject && (memo.subject.list || !memo.subject.me) ? memo.subject : atMe || /^[a-z]+s$/.test(tokens[0] || '') ? cast.last.person ?? null : null; }
      if (m?.type === 'vehicle' || m?.type === 'thing') return null;  // no person: the call is not the one that is meant
      m ??= { name: 'me', type: 'person', me: true };
      memo.next = m;
      return m;
    },
    // Who drives, when somebody else than the player is named: "a car drives up" names nobody.
    driver() { const n = things.find(x => persons.includes(x.type) && !x.prep) ; const m = n ? meant(n) : first?.type === 'vehicle' ? null : memo.subject; return m && !m.me ? m : null; },
    object() { const g = /\bthe other\b/.test(step) && cast.all.findLast(x => x.many && x.type !== 'thing' && x.list); if (g) return { name: `${g.list}[1]`, type: 'person', word: 'other' };
      const n = things.find(x => x !== led && x.type !== 'me' && !['place', 'door', 'weapon'].includes(x.type)); return n ? meant(n) : null; },
    car(soft) {
      const n = things.find(x => x.type === 'vehicle') ?? things.find(x => x.pronoun && x.type === 'thing' && cast.last.it?.type === 'vehicle');
      const m = n ? meant(n) : cast.last.vehicle;
      if (m || soft) return m ?? null;
      return cast.lookup({ type: 'vehicle', word: 'car', text: 'car', det: 'my' });
    },
    pair() { const a = s.who(), b = s.object(); if (a.list && (!b || b === a)) return [`${a.list}[0]`, `${a.list}[1]`]; if (!b || b === a) return a.me ? null : [a.name, 'me']; return [a.name, b.name]; },
    quote() { if (!memo.quotes.length) return null; return memo.quotes.shift(); },
    number(or) { const m = /\b(\w+) (?:times|shots|bullets|blasts)\b/.exec(step); return (m && numberOf(m[1])) || or; },
    verb() {
      const skip = new Set(); for (const n of things) if (n.type !== 'thing' || n.pronoun) for (let k = n.at; k <= n.end; k++) skip.add(k);
      const w = step.toLowerCase().split(/[^a-z0-9'.-]+/).filter(Boolean);
      return w.filter((x, k) => !skip.has(k) && !/^(?:make|makes|let|have|get|do|does|doing|the|a|an|to|at|then|and|for|some|starts?|begins?|little|please|with|in|on|like|his|her|their|my|film|record|capture|video|clip|\d+|seconds?|\w+ly|again|also|now)$/.test(x)).map(x => x.replace(/([^s])s$/, '$1')).slice(0, 3).join(' ') || null;
    },
    each(m, f) { if (!m.list) return `await ${f(m.name)}`; const c = f('p'); return `await Promise.all(${m.list}.map(${/\bawait\b/.test(c) ? 'async ' : ''}p => ${c}))`; },
    one(m, f) { return `await ${f(m.list ? `${m.list}[0]` : m.name)}`; },
    site(n) { return memo.site(n); },
  };
  s.eachOf = s.each;
  return s;
}

// steps: the steps of the request in order; ranked: for each the calls that fit, best first [{ a: entry, s: score }]; search(words, kind): the best
// record of the game's data. -> { script, calls: [names in order], unsure: [text], whole? } or null when this is no request to do something.
export function writeScript(goal, { steps, ranked, search, inside = false, cast = new Cast(search) }) {
  const rule = inside ? null : ruleOf(goal);
  if (!steps.length) return inside ? { lines: [`// HERE: ${goal.trim()} -> no call was found for it`], calls: [], unsure: [`"${goal.trim()}": no call was found for it`], open: [{ step: goal.trim(), fits: [] }] } : null;
  // Only questions: answered by what reads the game, where every one of them has such a call.
  if (!inside && !rule && steps.every(x => ASKED.test(x.trim()))) return steps.some((x, i) => READS[ranked[i]?.[0]?.a.name] && ranked[i][0].s >= READ) ? questions(steps, ranked, cast, goal) : null;
  const counted = inside ? null : countOf(goal); if (counted) return counterScript(counted);
  if (rule) return ruleScript(goal, rule, { steps, ranked, search });
  // One call takes the whole of it: a mission, a performance, a scene to film.
  for (const whole of inside ? [] : [c => missionOf(goal, { cast: c }), c => performanceOf(goal, steps, { cast: c }), (c, unsure) => filmOf(steps, { cast: c, quotes: quotesIn(goal), unsure })]) {
    const asked = [], w = whole(new Cast(search), asked), done = w && sound({ ...w, unsure: [...asked, ...(w.unsure ?? [])] }); if (done) return done;
  }
  const unsure = [], parts = [], sites = [];
  const memo = { goal, quotes: quotesIn(goal), subject: null, hold: true,
    // A place that is near a scene: the game's nearest of that kind, and the player goes there first when it is far off.
    site(n) {
      const had = sites.find(x => x.word === n.word); if (had) return had.expr;
      const expr = cast.where(n);
      if (expr) sites.push({ word: n.word, expr }); return expr;
    } };
  ({ steps, ranked } = halved(steps, ranked));
  // "A backflip in slow motion": how a step is seen is set before it begins.
  for (let i = 1; i < steps.length; i++) if (/^(?:in )?slow ?mo(?:tion)?$/.test(steps[i].trim())) { steps = [...steps]; ranked = [...ranked]; [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; [ranked[i - 1], ranked[i]] = [ranked[i], ranked[i - 1]]; }
  const films = steps.map(x => FILMS.test(x) && !/\b(?:magazine|ammo)\b/.test(x));
  const worn = steps.map(wornIn);
  const hang = (w, m) => {
    if (w.wear) { const p = m && !m.list && m.name; return p ? `await wardrobe.wear(${q(w.wear)}${m.me || p === 'me' ? '' : `, { ped: ${p} }`})` : null; }
    const model = cast.word('object', w.thing.text), who = m?.list ? `${m.list}[0]` : m?.name, [bone, offset] = BONE[w.on]; if (!model || !who) return null;
    const it = cast.make({ ...w.thing, det: 'a', count: 1 }); if (!it) return null;
    unsure.push(`"${w.thing.text}" on the ${w.on}: offset and rot in attachTo are a first guess; look with shot()`);
    return `await ${it.name}.attachTo(${who}, { bone: "${bone}", offset: ${offset} })`;
  };
  // What is worn is seen to by itself, and the rest of its step is looked up without it: "a guy with a cone on his head follows me" is
  // about following, not about cones. Without a lookup at hand the calls that make things do not compete for it.
  if (worn.some(w => w?.rest)) {
    steps = steps.map((x, i) => worn[i]?.rest || x);
    ranked = ranked.map((r, i) => (worn[i]?.rest ? rankOf.get()?.(worn[i].rest).ranked[0] ?? r.filter(x => !/^spawn\.models?$/.test(x.a.name)) : r));
  }
  for (const [i, step] of steps.entries()) {
    if (worn[i] && !worn[i].rest) { const e = hang(worn[i], worn[i].mine ? { name: 'me' } : memo.subject ?? cast.last.person); if (e) { parts.push({ step, name: worn[i].wear ? 'wardrobe.wear' : 'Entity.attachTo', result: { expr: e }, lines: cast.lines.splice(0) }); continue; } }
    // "But first save" inside a step that does something else: said, so that it is not passed over.
    if (/\bbut (?:first|before that) (?:save|tell|ask|check)\b/.test(step)) unsure.push(`"${step.trim()}": what is to come first ("${/\bbut ((?:first|before that) .*)$/.exec(step)[1].slice(0, 60)}") is not written; put it before this step`);
    // One step the game cannot do is said as that, and the others are written all the same.
    const no = steps.length > 1 && cannot(step); if (no) { unsure.push(`"${step.trim()}" is not possible: ${no.why}${no.say ? `. ${no.say}` : ''}. Do the rest and tell the user this`); parts.push({ step, name: '', open: `// HERE: ${step.trim()} -> not possible in this game (${no.name}): leave it out and tell the user` }); continue; }
    const best = ranked[i]?.[0]; if (REMARK.test(step.trim()) && steps.length > 1) continue;
    if (!best) { unsure.push(`"${step}": no call was found for it`); parts.push({ step, name: '', open: `// HERE: ${step.trim()} -> no call was found for it` }); continue; }
    const when = !inside && i > 0 && /\b(?:if|when|whenever|every|each|once|as soon as)\b/.test(step) && ruleOf(step), then = when && ruleScript(step, when, { search, cast });
    if (then) { parts.push({ step, name: 'until', rule: then }); unsure.push(...then.unsure); continue; }
    if (ASKED.test(step.trim())) { parts.push({ step, name: best.a.name, asks: true, result: best.s >= READ && read(best.a.name, view(step, i, steps, cast, memo)) || lookUp(best.a, step), lines: cast.lines.splice(0) }); continue; }
    // Over the lists: the best call is right in nine of ten from 40 on, one that comes well after it hardly ever.
    const near = ranked[i].filter(x => (x.s >= best.s * 0.94 ? x.s >= 28 : x.s >= best.s * 0.8 && x.s >= 40)).slice(0, 7), fresh = /^(?:please )?(?:spawn|create|summon|bring in|i want|i need) /.test(step.trim()) && thingsIn(step).find(n => n.type !== 'me');
    // "Spawn three guys to fight me" is won by its fight: who is to be there comes first.
    if (fresh && isNew(fresh) && ['person', 'animal', 'vehicle'].includes(fresh.type)) near.unshift({ a: { name: fresh.type === 'vehicle' ? 'spawn.vehicle' : fresh.count > 1 ? 'spawn.peds' : 'spawn.ped' }, s: best.s });
    if (/\b(?:last|latest|newest|everything|all)\b.* (?:i|we|you|auteur) (?:have |just |ve )?(?:built|made|placed|spawned|put|created|added)\b/.test(step) && /\b(?:delete|remove|get rid|clear|take away)\b/.test(step)) near.unshift({ a: { name: 'Entity.delete' }, s: best.s });
    if ((PICKS.test(step) || /\bbring (?:me )?(?:my|the|a|that) \w+(?: \w+)? ?(?:round|around|over|here|to me|back)?$/.test(step.trim())) && thingsIn(step)[0]?.type === 'vehicle') near.unshift({ a: { name: 'journey.drive' }, s: best.s });
    if (/\bramp\b/.test(step) && /\b(?:build|make|put|place|add|spawn|give|want|need)\b/.test(step)) near.unshift({ a: { name: 'prefab.ramp' }, s: best.s });
    const said = step.toLowerCase(), some = thingsIn(step).filter(n => isNew(n) && n.count > 1), first = name => near.unshift({ a: { name }, s: best.s });
    if (/^(?:please |can you |then |and |now )*(?:put|take|bring|send|teleport|get|move|drop) me\b/.test(said) && thingsIn(step).some(n => n.type === 'place' && n.prep) && !/\b(?:drive|fly|walk)\b/.test(said)) first('me.goto');
    if (/\b(?:campfire|bonfire)\b/.test(said) && !/\b(?:around|round|out|extinguish)\b/.test(said)) first('spawn.model');
    if (some.some(n => n.type === 'thing') && /\b(?:put|place|spawn|make|build|set|create|line up|add|arrange|surround|circle of|ring of|row of)\b|\baround\b/.test(said) && !/\bwall\b|\bon top\b/.test(said)) first('spawn.models');
    if (some.some(n => ['person', 'people'].includes(n.type)) && /\bsit(?:s|ting)?\b|\bstanding\b|\bdancing\b/.test(said) && /\b(?:round|around|circle)\b/.test(said)) first('Group.act');
    if (/\bsit(?:s|ting)?\b/.test(said) && !/\b(?:round|around|circle|ground|floor)\b/.test(said) && cast.all.some(m => m.type === 'thing' && /chair|stool|bench|sofa|couch/.test(m.word))) first('Ped.sitOn');
    if (/\b(?:street|road|highway)\b/.test(said) && /\b(?:block|barricade|close(?: off)?)\b/.test(said) && thingsIn(step).some(n => n.type === 'vehicle') || /\b(?:two|three|four|\d) \w*(?: \w+)? ?rac(?:e|ing) (?:each other|one another|down|along)/.test(said)) first('spawn.onStreet');
    if (TURNED.test(said) && !/\b(?:camera|cam|head|picture|photo|page)\b/.test(said)) first('Entity.turn');
    let done = null;
    for (const x of near) {
      const keep = { all: [...cast.all], lines: cast.lines.length, names: new Set(cast.names), last: { ...cast.last }, unsure: cast.unsure.length, beside: cast.beside, quotes: [...memo.quotes], unsure2: unsure.length, sites: sites.length };
      const s = view(step, i, steps, cast, memo), write = WRITERS[x.a.name];
      memo.next = undefined;
      // Whoever gets out of a car that drives up sits in it from the start.
      s.later = () => steps.slice(i + 1).map(t => (OUT.test(t) ? thingsIn(t).find(n => ['person', 'animal'].includes(n.type) && isNew(n) && !n.prep) : null)).find(Boolean);
      const fits = SPEAKS[x.a.name]?.test(step.toLowerCase().replace(/\b(?:bus|truck|gas|police|fire) (?:stop|station)s?\b/g, 'place')) ?? true;
      let r = write && fits ? write(s) : null;
      if (!write && x === near[0] && x.s >= SURE) r = adapt(x.a, s);
      if (typeof r === 'string') r = { expr: r };
      if (r?.drives) r = drives(r.drives, s, cast);
      // What takes something from the player is written only where the step orders it.
      if (r && doesHarm([r.expr, ...(r.pre ?? []), r.last ?? ''].join('\n'))) { const left = ordered(step, goal); if (!left || !(SPEAKS[x.a.name]?.test(left) ?? true)) r = null; }
      if (r) { done = { step, name: r.name ?? (r.film?.drives ? 'journey.drive' : x.a.name), result: r, how: [x.s, near[0].s, i], second: near.find(y => y !== x && y.s >= x.s * 0.94 && WRITERS[y.a.name])?.a.name }; memo.subject = memo.next !== undefined ? memo.next : r.made && r.made.type !== 'vehicle' && r.made.type !== 'thing' ? r.made : memo.subject; if (/\bclock\b/.test(x.a.name)) memo.clockSet = true; if (s.kept) memo.kept = s.kept; break; }
      Object.assign(cast, { all: keep.all, names: keep.names, last: keep.last, beside: keep.beside }); cast.lines.length = keep.lines; cast.unsure.length = keep.unsure; unsure.length = keep.unsure2; sites.length = keep.sites; memo.quotes = keep.quotes;
    }
    // "Three guys to fight me", "a woman in a red dress": who is made is also to do or wear something, which is a call of its own.
    const also = [];
    if (done?.result.made && !done.result.expr) for (const x of ALSO) {
      if (x === done.name || !(SPEAKS[x]?.test(step.toLowerCase()) ?? true) || !ALSO_SAYS[x].test(step.toLowerCase())) continue;
      const s = view(step, i, steps, cast, memo); memo.subject = done.result.made; s.who = () => done.result.made; s.object = () => null; s.made = done.result.made; s.things = s.things.filter(n => ['me', 'weapon', 'place'].includes(n.type));
      const w = WRITERS[x](s), e = typeof w === 'string' ? { expr: w } : w; if (e?.expr) also.push({ step, name: x, result: e });
    }
    // Who is new in a step that stays open is made all the same: the next steps are about them, not about the player.
    if (!done) { const who = thingsIn(step).find(n => ['person', 'animal'].includes(n.type) && isNew(n) && !n.prep), m = who && who.det && steps.length > 1 && !/\b(?:music|song|theme|sound|sign|text|story)\b/.test(step) && cast.get(who); if (m) { memo.subject = m; parts.push({ step, name: m.many ? 'spawn.peds' : 'spawn.ped', result: { made: m }, lines: cast.lines.splice(0), silent: true }); }
      const fit = ranked[i].slice(0, 3).map(x => x.a.name.split(' ')[0]).filter((x, k, l) => l.indexOf(x) === k); unsure.push(`"${step.trim()}" is not written: ${fit.join(' or ')} (below)`); parts.push({ step, name: fit[0], fits: fit, open: `// HERE: ${step.trim()} -> ${fit.join(' or ')}` }); continue; }
    done.lines = cast.lines.splice(0);
    // "Circling me on the roof, golden hour": what a step says of the hour, the sky and the place is done or named, not dropped.
    const low = step.toLowerCase(), expr = [done.result.expr, ...(done.result.pre ?? []), ...done.lines].join(' ');
    if (!inside && !/clock|setClock|daySpeed|weather/i.test(expr) && !/^(?:game|cue)\./.test(done.name)) for (const [name, says] of [['game.clock', hourIn(low.replace(/\b(?:tonight|last night|night ?club|night vision|good (?:morning|night))\b/g, ''))], ['game.weather', skyIn(low)]]) {
      if (!says || parts.some(p => p.name === name)) continue;
      const w = WRITERS[name](view(step, i, steps, cast, memo)); if (w) parts.push({ step: low.trim(), name, result: typeof w === 'string' ? { expr: w } : w });
    }
    if (!inside && /. (?:in )?slow ?mo(?:tion)?\b/.test(low) && !/slowMotion/.test(expr) && !parts.some(p => p.name === 'world.slowMotion')) { const r = WRITERS['world.slowMotion'](view(step, i, steps, cast, memo)); if (r?.expr) parts.push({ step: 'slow motion', name: 'world.slowMotion', result: { ...r, last: 'await sleep(3000); await world.slowMotion(1);' } }); }
    const where = thingsIn(step).find(n => n.type === 'place' && n.prep && !['of', 'for'].includes(n.prep));
    if (where && !sites.some(x => x.word === where.word) && !/goto|roof/.test(expr)) unsure.push(`"${step.trim()}": the script does not go to "${where.text}"; me.goto(place) before it does, with a place, [x, y, z] or { arrive: "roof" }`);
    // "Make a statue spin": a script that only makes the statue says what it leaves out.
    if (done.result.made && !done.result.expr && !also.length) { const rest = leftOver(step, done.result.made); if (rest) unsure.push(`"${step.trim()}": the script only makes the ${done.result.made.word}; "${rest}" is not written. help("${rest} the ${done.result.made.word}") looks for its call`); }
    if (done.result.choice) unsure.push(`"${step.trim()}": ${done.result.choice}`);
    done.together = TOGETHER.test(step) || i > 0 && TOGETHER.test(between(goal, steps[i - 1], step));
    // It hangs there before they do what they do: who is made comes first, then the thing, then the step.
    if (worn[i]?.rest) { const e = hang(worn[i], worn[i].mine ? { name: 'me' } : memo.subject ?? cast.last.person); if (e) { parts.push({ step: `the ${worn[i].wear ?? worn[i].thing.text} on the ${worn[i].on}`, name: worn[i].wear ? 'wardrobe.wear' : 'Entity.attachTo', result: { expr: e }, lines: [...done.lines, ...cast.lines.splice(0)] }); done.lines = []; } }
    parts.push(done, ...also);
  }
  unsure.push(...cast.unsure);
  const written = parts.filter(p => !p.open);
  if (!written.length && !inside || !inside && written.every(p => p.asks) && steps.length < 2) return null;
  // A call that films by itself needs no recording around it.
  const own = parts.some(p => /^film\./.test(p.name ?? '') && p.result?.expr), film = !own && films.some(Boolean) || parts.some(p => p.result?.films !== undefined);
  const body = assemble(parts, film, cast);
  const open = parts.flatMap(p => (p.open ? [{ step: p.step.trim(), fits: p.fits ?? [] }] : p.rule?.open ?? []));
  const far = parts.some(p => p.result?.far);  // a drive of minutes
  return inside ? { ...body, unsure, open } : sound({ ...body, unsure, open, ...(far ? { background: true } : {}) });
}
// "A truck with huge wheels", "ammo and a golf club": one step for the eye, two calls. A half that has a clear call of its own is a step.
function halved(steps, ranked) {
  const out = { steps: [], ranked: [] }, rank = rankOf.get();
  for (const [i, step] of steps.entries()) {
    // "Lower it, black rims, tint the windows": every part with a clear call of its own is a step.
    const list = rank && step.includes(', ') ? step.split(/, (?:and )?/).map(x => ({ x, r: rank(x)?.ranked?.[0] ?? [] })) : [];
    if (list.length > 1 && list.every(p => p.r[0]?.s >= 30 && WRITERS[p.r[0].a.name]) && new Set(list.map(p => p.r[0].a.name)).size === list.length) { for (const p of list) { out.steps.push(p.x); out.ranked.push(p.r); } continue; }
    const m = /^(\S+ .{4,}?) (?:and|with|but|(?<!\b(?:of|on|in|at|to|by|from|near|under|over|behind) )that) (.{4,})$/.exec(step), a = m && rank?.(m[1])?.ranked?.[0], b = m && rank?.(m[2])?.ranked?.[0];
// "A table with four chairs", "a campfire with four people around it": the first is made, then what is counted out beside it.
    const set = /^(.+?)(?: (?:here|there|down))? with ((?:two|three|four|five|six|seven|eight|nine|ten|\d+) .+)$/.exec(step), one = set && thingsIn(set[1]).find(n => n.type === 'thing' && isNew(n)), more = set && thingsIn(set[2])[0];
    if (rank && one && more && ['thing', 'person'].includes(more.type) && isNew(more)) { const b2 = /\b(?:around|round|circle)\b/.test(set[2]) || more.type === 'person' ? set[2] : `${set[2].replace(/ (?:here|there)$/, '')} around it`; out.steps.push(set[1], 'put ' + b2); out.ranked.push(rank(set[1])?.ranked?.[0] ?? [], rank('put ' + b2)?.ranked?.[0] ?? []); continue; }
        const asked = step.replace(PREFACE, '');
    if (asked !== step && rank) { const r = rank(asked); out.steps.push(...r.steps); out.ranked.push(...r.ranked); continue; }
    const own = a?.[0]?.s >= 38 && b?.[0]?.s >= 38 && a[0].a !== b[0].a && !/^(?:spawn|prefab)\b/.test(b[0].a.name) && !/\b(?:says?|called|named|saying)\b/.test(m[1]);
    if (own) { out.steps.push(m[1], m[2]); out.ranked.push(a, b); } else { out.steps.push(step); out.ranked.push(ranked[i]); }
  }
  return out;
}
// What a step says of somebody or something behind their name, up to where a place or a further remark begins: "spin", "turn slowly".
function leftOver(step, made) {
  const n = thingsIn(step).find(x => x.word === made.word), w = step.toLowerCase().split(/[^a-z0-9'.-]+/).filter(Boolean), rest = n ? w.slice(n.end + 1) : [];
  const stop = rest.findIndex(x => /^(?:on|onto|in|into|inside|at|above|over|under|below|behind|near|by|next|beside|between|against|outside|from|around|here|there|with|for|of|and|to|that|who|please|now|somewhere|right|up|down|out|ahead|before|across|along|close|beneath)$/.test(x));
  return (stop < 0 ? rest : rest.slice(0, stop)).join(' ');
}
// The words of the request between two steps say whether they go together ("while").
function between(goal, a, b) { const g = goal.toLowerCase(), i = g.indexOf(b.trim().split(' ').slice(0, 3).join(' ')); return i > 0 ? g.slice(Math.max(0, i - 18), i) : ''; }

// A car that comes, goes or takes somebody somewhere.
function drives({ car, to, away, speed, driver }, s, cast) {
  const later = !driver && s.later(), pre = [];
  let man = driver;
  if (!man) { const m = later ? cast.make(later, { at: `await ${car.name}.spot({ right: 3 })` }) : car.driver ?? cast.make({ word: 'driver', text: 'man', type: 'person', count: 1, det: 'a' }, { at: `await ${car.name}.spot({ right: 3 })` }); man = m.name; if (later) cast.waiting = m; car.driver = m; }
  const seat = car.many ? null : `await ${car.name}.put(${man}, "driver");`;
  if (car.many) return null;
  if (car.wheel !== man) pre.push(seat);
  car.wheel = man;
  // "A limo picks me up": it comes, and the player gets in.
  const picks = PICKS.test(s.step), rides = !picks && s.things.some(n => n.type === 'me' && !n.prep) || !picks && !driver && /^(?:and |then )?(?:drive|cruise|race)\b/.test(s.step.trim()) || !picks && /\b(?:drives?|takes?|brings?) (?:me|us)\b/.test(s.step) || car.carries;
  if (rides && !car.carries) pre.push(`await me.enter(${car.name}, "passenger");`);
  if (rides || picks) car.carries = true;
  // A named place can be kilometres away: the usual minute of journey.drive is not enough for that.
  const far = to && /^"|facts\.query/.test(to);
  car.comes = !away && to === 'me';
  if (away || !to) return { pre, expr: `await ${man}.drive(${car.name}, { speedKmh: ${speed}${speed > 60 ? ', style: "fast"' : ''} })`, film: { drives: car, away: true, speed } };
  return { pre, expr: `await journey.drive(${man}, ${car.name}, [${to === 'me' ? 'await me.pos()' : to}], { speedKmh: ${far ? Math.max(speed, 60) : speed}, radiusM: 12${far ? ', timeoutMs: 900000' : ''}${speed > 60 ? ', style: "fast"' : ''}${rides ? ', passenger: me' : ''} })`, film: { drives: car, to, speed }, comes: to === 'me' ? car : null, far, ...(picks ? { post: () => [`await me.enter(${car.name}, "passenger");`] } : {}) };
}
const read = (name, s) => { const r = READS[name]?.(s); return typeof r === 'string' ? { expr: r } : r ?? null; };
function questions(steps, ranked, cast, goal) {
  const memo = { goal, quotes: [], subject: null }, lines = [], kept = [], calls = [];
  for (const [i, step] of steps.entries()) {
    const best = ranked[i]?.[0], known = best && READS[best.a.name] && best.s >= READ, r = known ? read(best.a.name, view(step, i, steps, cast, memo)) : { expr: `await facts.find(${q(step.trim())}, { limit: 5 })`, name: 'facts.find' }; if (!r) return null;
    if (!known) cast.unsure.push(`"${step.trim()}": no call reads that; facts.find looks through what is on file, wiki.search(words) through the wiki`);
    const name = `r${i + 1}`; kept.push(name); calls.push(r.name ?? best.a.name.split(' ')[0]);
    lines.push(...cast.lines.splice(0), ...(r.pre ?? []), `const ${name} = ${r.expr};`);
  }
  return sound({ lines: [...lines, kept.length > 1 ? `return { ${kept.join(', ')} };` : 'return r1;'], calls, unsure: cast.unsure, open: [], how: steps.map((x, i) => [calls[i], ranked[i]?.[0]?.s ?? 0, ranked[i]?.[0]?.s ?? 0, i]) });
}
// A question among the steps: what is looked up, and shown.
const lookUp = (a, step) => (/^(?:facts|wiki)\./.test(a.name) ? { expr: `await facts.find(${q(step)}, { limit: 5 })` } : WRITERS[a.name] ? null : { expr: a.example && !/;/.test(a.example) ? a.example.replace(/^return /, '') : `await help(${q(a.name)})` });

// The calls of a script by their names in the reference, in the order of the steps.
function called(parts) {
  const names = [];
  for (const p of parts) {
    const made = (p.lines || []).join(' '), own = p.open ? [] : p.rule ? p.rule.calls : [...(/ spawn\.vehicle\(/.test(made) ? ['spawn.vehicle'] : []), ...(/ spawn\.ped\(/.test(made) ? ['spawn.ped'] : []), p.name.split(' ')[0]];
    for (const n of own) if (!names.includes(n)) names.push(n);
  }
  return names;
}
function assemble(parts, film, cast) {
  const out = [], after = [], saw = [], kept = []; let recorded = 0;
  const all = parts.filter(p => p.rule || p.open || p.result && p.result.films === undefined);
  const took = () => { const name = `r${cast.results = (cast.results || 0) + 1}`; kept.push(name); return name; };
  // A car that comes needs a road to come along.
  for (const p of all) if (p.result?.comes) p.lines = p.lines.map(l => l.replace(/(spawn\.vehicle\("[^"]+", \{ )at: await me\.spot\([^)]*\), inside: false/, '$1at: road.pos, heading: road.headingDeg, inside: false')).flatMap(l => (l.includes('road.pos') ? ['const road = await world.roadSpot({ minM: 40, maxM: 90 }) ?? { pos: await me.spot({ ahead: 40 }), headingDeg: await me.heading() + 180 };', l] : [l]));
  if (film) { for (const p of all) { out.push(...(p.lines || [])); p.lines = []; } const s = parts.find(p => p.result?.films)?.result.films; out.push(`const clip = await capture.start({ maxSeconds: ${Math.max(60, s || 0)} });`); recorded = s || 0; }
  for (const [i, p] of all.entries()) {
    if (p.open) { out.push(p.open); continue; }
    if (p.rule) { out.push(...p.rule.lines.filter(l => !/^(?:await check\(|return )/.test(l))); continue; }
    const r = p.result; out.push(...(p.lines || []), ...(r.pre || []));
    if (r.wait && !r.expr) { out.push(r.wait); continue; }
    if (r.made && !r.expr) { if (!p.silent && !all.some(x => x !== p && x.step === p.step && x.result?.expr)) after.push(r.made.many ? `await check(${q(p.step.trim())}, ${r.made.list ?? r.made.name}.length > 0);` : `await check(${q(p.step.trim())}, () => ${r.made.name}.exists());`); continue; }
    const name = took(), next = all[i + 1];
    if (next?.together && next.result?.expr && !r.wait && !next.result.pre?.length && !next.lines?.length && !r.post && !next.result.post) {
      const other = took(); out.push(`const [${name}, ${other}] = await Promise.all([${r.expr.replace(/^await /, '')}, ${next.result.expr.replace(/^await /, '')}]);  // together`);
      saw.push([p.step, name], [next.step, other]); all.splice(i + 1, 1); continue;
    }
    out.push(`const ${name} = ${r.expr};`);
    if (r.wait) out.push(r.wait); else if (r.lastsS && (film || next)) out.push(`await sleep(${r.lastsS * 1000});  // it is seen for ${r.lastsS} s`);
    if (r.post) out.push(...r.post(name));
    if (!/shot\(/.test(r.expr)) saw.push([p.step, name]);
    if (r.last) after.push(r.last);
  }
  if (film) { out.push(...(recorded ? [`await sleep(${recorded * 1000});`] : []), 'const take = await capture.stop(clip.clip);'); after.push('await check("the film is saved", take.file?.ok !== false && !!take.path);'); }
  for (const [step, names] of Map.groupBy(saw, x => x[0].trim())) out.push(`await check(${q(step)}, ${names.length > 1 ? `[${names.map(x => x[1]).join(', ')}]` : names[0][1]});`);
  out.push(...after);
  out.push(`return { ${[...kept, ...(film ? ['film: take.path'] : [])].join(', ')} };`);
  const named = list => [...called(list), ...(film && list.length === parts.length && !called(list).includes('capture.clip') ? ['capture.clip'] : [])];
  return { lines: out, calls: named(parts), row: parts.flatMap(p => (p.open ? p.fits ?? [] : p.rule ? p.rule.row ?? p.rule.calls : named([p]))), order: parts.flatMap(p => (p.open ? (p.fits?.length ? [`${p.fits.join(' or ')} (open: ${q(p.step.trim())})`] : []) : p.rule ? p.rule.order ?? p.rule.calls : named([p]))).filter((n, i, l) => l.indexOf(n) === i), how: parts.map(p => [p.name, ...(p.how ?? [])]) };
}

// "Every time X, do Y": the condition, and the script of Y in it.
function ruleScript(goal, rule, { search, cast }) {
  const said = /^(?:please )?(?:remind|tell|warn|notify|text) me (?:that |to |about )?(?!(?:his|her|their|its|the|what|who|how|where|which|if)\b)(.+?)(?:,? and (?:pause|save)\b.*)?$/.exec(rule.then.trim());
  let at = conditionFor(rule.when); const again = /\b(?:whenever|every|each|any ?time|always)\b/.test(rule.when), done = rankOf.get()?.(rule.then); if (!done) return null;
  cast ??= new Cast(search);
  const before = rule.before ? writeScript(rule.before, { ...rankOf.get()(rule.before), search, inside: true, cast }) : null;
  // A reminder is one text, whatever it speaks of; what is done with it (a pause) is a step of its own.
  const more = /\b(?:and|,) (pause|save)\b/.exec(rule.then)?.[1];
  const inner = said && !quotesIn(goal).length ? { lines: [`const r1 = await game.notify(${q(said[1][0].toUpperCase() + said[1].slice(1))});`, ...(more ? [`const r2 = await game.${more === 'pause' ? 'pause({ seconds: 60 })' : 'save()'};`] : []), `return { r1${more ? ', r2' : ''} };`], calls: ['game.notify', ...(more ? [`game.${more}`] : [])], unsure: [] } : writeScript(rule.then, { ...done, search, inside: true, cast }); if (!inner?.lines) return null;
  // What sets it off or what it does may be unknown: that stands open in its place. Both unknown is no script.
  // "Whenever I walk into the safehouse": a place the script can look up.
  const into = !at && /\b(?:walk|run|go|come|get|drive|step|arrive|enter|reach|leave)s?\b/.test(rule.when) && thingsIn(rule.when).find(n => n.type === 'place'), spot = into && cast.where(into);
  if (spot && !/^"/.test(spot)) at = { cond: `cond.near(me, ${spot}, 20)`, not: `cond.far(me, ${spot}, 40)`, unsure: `"${rule.when}": it watches 20 m around ${spot}` };
  if (!at && !inner.calls.length) return null;
  const openWhen = !at || /\bWHO\b/.test(at.cond ?? '') && !cast.all.some(m => !m.me);
  if (openWhen) at = { cond: 'async () => false', open: true, unsure: `"${rule.when}" is not written: it stands as "async () => false". Put a cond.* there (cond.native([...], "==", 1) with a native that native.find(words) knows), an event (events.next), or cond.key("K") if a key may set it off` };
  const body = inner.lines.filter(l => !/^(?:await check\(|return )/.test(l)), calls = [...(before?.calls || []), ...(at.clock ? [] : [at.sleep ? 'sleep' : 'until']), ...inner.calls];
  // "If he gets hurt": he is the one the script has already.
  const who = /\b(?:he|she|it|they|him|her)\b/.test(rule.when) ? cast.all.findLast(m => m.type !== 'thing' && m.type !== 'vehicle' && !m.many) : cast.all.find(m => !m.many && m.type !== 'vehicle' && rule.when.split(' ').includes(m.word));
  const passed = cast.all.findLast(m => !m.me && m.type !== 'thing') ?? cast.all.findLast(m => !m.me);
  for (const k of ['cond', 'not']) if (at[k]) at[k] = /\bWHO\b/.test(at[k]) ? at[k].replace('WHO', passed.list ? `${passed.list}[0]` : passed.name) : who ? at[k].replace(/\bme\b/, who.name) : at[k];
  // "When it hits zero": the clock of the step before has run out when its call answers.
  const ran = at.clock && before?.lines.some(l => /clock\(\)/.test(l));
  if (at.clock && !ran) return null;
  const wait = ran ? '// the clock has run out' : at.sleep ? `await sleep(${at.sleep * 1000});` : `await until(${at.cond}, { timeout: 3500000 });`;
  const lines = [...(before?.lines.filter(l => !/^(?:await check\(|return )/.test(l)) || []), ...(again ? ['for (;;) {', '  ' + wait, ...body.map(l => '  ' + l), ...(at.sleep ? [] : [at.not ? `  await until(${at.not}, { timeout: 3500000 });  // until it is over, for the next time` : '  await sleep(5000);  // not twice for the same time']), '}'] : [wait, ...inner.lines])];
  return sound({ lines, calls, row: [...(before?.row ?? []), at.sleep ? 'sleep' : 'until', ...(inner.row ?? inner.calls)], order: [...(before?.order ?? []), at.sleep ? 'sleep' : 'until', ...(inner.order ?? inner.calls)], unsure: [...(at.unsure ? [at.unsure] : []), ...inner.unsure], open: [...(before?.open ?? []), ...(inner.open ?? [])], background: true });
}
// "Count how many times I crash and keep it in the corner": { of }, what is counted.
function countOf(goal) {
  const t = goal.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim(), m = /\b(?:count(?:er|s|ing)?|keep (?:track|count|score)|tally)\b.*?\b(?:how many times|how often|every time|each time|whenever|how many (?=people|cars|peds)) ?(.+)$/.exec(t);
  return m && !/^(?:count )?(?:is|are|was|do|does)\b/.test(t) ? { of: m[1].replace(/[,.;]? (?:and )?(?:keep|show|put|display) (?:it|that|the (?:count|score|number))\b.*$/, '').replace(/ (?:in|on) (?:the )?(?:(?:top|bottom|left|right|upper|lower) )*(?:corner|screen)\b.*$/, '').replace(/^(?:ive|i have|i) /, 'i ').replace(/[.!?]+$/, '').trim() } : null;
}
function counterScript({ of }) {
  const at = conditionFor(of), cond = at?.cond && !/\bWHO\b/.test(at.cond) ? at.cond : null, name = of.replace(/^i /, '').split(' ').slice(0, 3).join(' ');
  const lines = [`let n = await state.get("count") ?? 0;`, 'for (;;) {', `  await game.hud([\`${name.replace(/[`$\\]/g, '')}: \${n}\`], { for: 3600000, name: "count" });`,
    `  await until(${cond ?? 'async () => false'}, { timeout: 3500000 });`, '  await state.set("count", ++n);  // kept, also for a later script', at?.not && cond ? `  await until(${at.not}, { timeout: 3500000 });  // until it is over, for the next time` : '  await sleep(2000);  // not twice for the same time', '}'];
  return sound({ lines, calls: ['until', 'game.hud', 'state'], background: true, open: [], unsure: [...(at?.unsure ? [at.unsure] : []), ...(cond ? [] : [`what is counted ("${of}") is not written: it stands as "async () => false". Put a cond.* there: cond.native([...], "==", 1) with a native that native.find(words) knows`])] });
}
// How a request that is part of another one is read: given by knowledge/api_search.mjs, which reads this file's callers.
let ranker = null;
export const rankOf = { set: f => { ranker = f; }, get: () => ranker };

// Only a script that parses is given.
function sound(w) {
  const script = w.script ?? w.lines.join('\n');
  try { new AsyncFunction(script); } catch (e) { if (process.env.AUTEUR_RECIPE) console.error(e.message + '\n' + script); return null; }
  return { ...w, script };
}
