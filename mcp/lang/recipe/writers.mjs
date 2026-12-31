// How a call is written for a step of a request: its arguments, from what the step says (read.mjs) and who is in the script
// (cast.mjs). One writer for each call that people ask for most; every other call is written from its own example (adapt.mjs).
// A writer gives the expression whose answer is kept ({ expr, pre, post }, or a text), or null when the step does not hold what
// the call needs: then the call was not the one that is meant, and the next best is asked.
import { searchClips } from '../../knowledge/clips_index.mjs';
import { tiltIn } from '../attitude.mjs';
import { colourNamed } from '../colour_names.mjs';
import { colourIn, hourIn, isNew, kmhIn, metresIn, moneyIn, numberOf, secondsIn, skyIn, spokenIn, thingsIn } from './read.mjs';

const q = JSON.stringify;
// The first words of a step the game has a clip for: "backflip off" has none, "backflip" has one. Null when no word has any; the words
// as they are where the list of clips is not on this computer.
export function clipWords(words) {
  const w = String(words).split(' ');
  for (let n = w.length; n > 0; n--) { const t = w.slice(0, n).join(' '), r = searchClips(t, { limit: 1, clipsPerDict: 1 }); if (!r.available) return words; if (t.length > 2 && r.matches.length) return t; }
  return null;
}
const has = (s, re) => re.test(s.step);
const PACE = s => (has(s, /\b(?:run|runs|running|sprint|sprints|rush|rushes)\b/) ? 'run' : has(s, /\bjog/) ? 'jog' : 'walk');
const seconds = (s, or) => secondsIn(s.step) ?? or;
const opts = o => { const x = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false); return x.length ? `{ ${x.map(([k, v]) => `${k}: ${v}`).join(', ')} }` : ''; };
const args = (...a) => a.filter(Boolean).join(', ');

// Where a step goes to or happens: an expression for a place, a person or a spot, or null.
export function place(s) {
  const n = s.things.findLast(x => ['place', 'me', 'vehicle', 'person', 'animal', 'thing', 'people'].includes(x.type) && x.prep && !/^(?:of|by|with|for|from|off)$/.test(x.prep));
  if (has(s, /\b(?:over|up|towards?|to|closer to) (?:to )?(?:me|us)\b/)) return 'me';
  if (n?.type === 'place') return s.site(n) ?? undefined;
  if (n) { const m = s.cast.get(n); if (m) return m.list ? `${m.list}[0]` : m.name; }
  if (has(s, /\b(?:over|here|closer|up)\b/)) return 'me';
  return null;
}
const onMe = m => (m.me ? 'me' : m.name);
const whom = (s, or = 'me') => { const me = s.things.findLast(x => x.type === 'me' && x.at > 0); const m = s.object(); return m ? (m.list ? `${m.list}[0]` : onMe(m)) : me ? 'me' : or; };

const wear = s => {
  const m = /\b(?:wear(?:s|ing)?|put(?:s|ting)? on|dress(?:es|ed)?(?: (?:me|him|her|them|\w+))?(?: up)?(?: in| as| like)?|chang(?:e|es)(?: (?:me|him|her))? into|in|with|give(?:s)? (?:me|him|her|them|lucia|jason)|put (?:me|him|her|them|lucia|jason) in|get (?:me|him|her) (?:in)?(?:to)?)\b (?:on )?(.+)$/.exec(s.step.replace(/\bput (?!on|me|him|her|them)(.+) on (?:me|him|her|them|myself|jason|lucia|the \w+)$/, 'wear $1')) ?? /^(?:then )?(an? (?:\w+ ){0,3}(?:jacket|coat|hat|cap|shirt|dress|suit|pair of \w+))()$/.exec(s.step.trim())?.toSpliced(0, 1, '');
  return m?.[1].replace(/ (?:who|that|which|walks?|walking|comes?|coming|stands?|standing|sits?|sitting|danc\w+|wav\w+)\b.*$/, '').replace(/ (?:for (?:me|tonight|the|this).*|tonight|please|too|instead|now)$/, '').split(/,? (?:and|with) |, /).map(x => x.replace(/^(?:an?|some|the|my|his|her|something|anything|all) /, '').trim()).filter(Boolean) ?? null;
};
// A step that says how something is to be turned, in words no other call is asked with.
export const TURNED = /\bupside down\b|\bon (?:its|his|her|their) (?:left |right )?(?:side|nose|roof|tail|wheels)\b|\bflip (?:the|that|this|my|his|her|it)\b(?!.*\boff\b)|\b(?:tilt|bank)(?:s|ed|ing)?\b|\b(?:lean|rotate|tip|roll|pitch|turn) .*\b\d+ ?(?:degrees?|deg|°).*\b(?:left|right|forwards?|back(?:wards?)?|up|down)\b|\blying flat\b.*\bair\b/;
const NEEDS_BODY = /\b(?:hood|bonnet|roof|wing)\b/;

// The player gets in: at the wheel, or beside whoever has it already.
const boards = s => { const car = s.car(), beside = car.driver || has(s, /passenger|shotgun|back/); if (car.driver) car.carries = true; return `await me.enter(${car.name}${beside ? ', "passenger"' : ''})`; };
// "A helicopter lands" names nobody: whoever gets out of it in a later step flies it, else a pilot who is made for it.
const flier = (s, car) => { if (s.things[0]?.type !== 'vehicle' || s.things.some(n => n.type === 'me')) return null; const later = s.later(), m = car.driver ?? s.cast.make(later ?? { word: 'pilot', text: 'man', type: 'person', count: 1, det: 'a' }, { at: `await ${car.name}.spot({ right: 4 })` }); if (later) s.cast.waiting = m; car.driver = m;
  // What lands comes out of the air.
  if (has(s, /\bland/)) s.cast.lines.forEach((l, i, all) => { if (l.startsWith(`const ${car.name} = `)) all[i] = l.replace(/at: await me\.spot\([^)]*\)/, 'at: await me.spot({ ahead: 40, up: 35 })'); });
  return m; };
// Somebody at the wheel takes the player along: "it takes me to the airport".
const taken = s => { const car = s.cast.last.vehicle; return car?.driver && has(s, /\b(?:takes?|drives?|brings?|carr(?:y|ies)|get|go|goes|to)\b/) && !has(s, /\bteleport|\bwarp/) ? WRITERS['journey.drive'](s) : null; };

const POINTS = /^(?:this|that|these|those|my|his|her|their)$/;  // somebody who is there, not to be made
export const WRITERS = {
  // ---- made ----
  'spawn.vehicle': s => { const n = s.things.find(x => x.type === 'vehicle'); if (!n) return null; const m = s.cast.get({ ...n, det: isNew(n) ? n.det : 'a' }, { inside: has(s, /\b(?:put me in|with me in|i(?: am)? (?:driv|sit)|and get in)/) }); return m && { made: m }; },
  'spawn.ped': s => { const n = s.things.find(x => (x.type === 'person' || x.type === 'animal') && !POINTS.test(x.det)); if (!n) return null; const m = s.cast.get({ ...n, det: isNew(n) ? n.det : 'a', count: n.count || 3 }, { opts: s.stays ? ['hold: true'] : [] }); return m && { made: m }; },
  'spawn.peds': s => { const n = s.things.find(x => (x.type === 'person' || x.type === 'animal') && !POINTS.test(x.det)); if (!n) return null; const m = s.cast.get({ ...n, det: isNew(n) ? n.det : 'some', count: Math.max(2, n.count || 5) }, { opts: s.stays ? ['hold: true'] : [] }); return m && { made: m }; },
  'spawn.model': s => { const n = s.things.find(x => x.type === 'thing'); if (!n) return null; const m = s.cast.get({ ...n, det: 'a' }); return m && { made: m }; },
  'spawn.models': s => { const n = s.things.find(x => x.type === 'thing'), round = /\b(?:around|circle|ring)\b/.test(s.step); const w = n && s.cast.word('object', n.text); if (!w) return null;
    // "Four chairs around a table": the table is there first, and they stand close to it.
    const c = s.things.find(x => x !== n && ['around', 'round'].includes(x.prep) && x.type !== 'me'), mid = c && s.cast.get(c, { at: 'await me.spot({ ahead: 5 })' }), name = s.cast.name(/s$/.test(n.word) ? n.word : n.word + 's'), close = !round && has(s, /\b(?:next to|against|beside) (?:each other|one another)\b|\bin a row\b/);
    s.cast.say(`const ${name} = (await spawn.models(${q(w)}, ${opts({ count: n.count > 1 ? n.count : 8, shape: q(round ? 'circle' : 'line'), around: round ? mid ? mid.name : 'me' : null, radiusM: mid?.type === 'thing' ? '1.6' : null, spacing: close ? '1.6' : null })})).things;`);
    return { made: s.cast.add({ name, list: name, many: true, made: true, type: 'thing', word: n.word, text: n.text }) }; },
  // On the street, by the street's own direction: a road block, the start of a race.
  'spawn.onStreet': s => { const n = s.things.find(x => x.type === 'vehicle'), race = has(s, /\brac(?:e|es|ing)\b/), across = has(s, /\bblock|\bclos|\bbarricad|\bacross\b/), w = n && s.cast.word('vehicle', n.text) || (across ? 'police car' : 'car'); if (!race && !across && !has(s, /\b(?:side by side|next to|street|road)\b/)) return null;
    const line = s.cast.name('line'), list = s.cast.name('cars'); s.cast.say(`const ${line} = await spawn.onStreet(${q(w)}, ${opts({ way: q(across ? 'across' : 'beside'), count: n?.count > 1 ? n.count : across ? null : 2, aheadM: across ? 25 : 12 })}), ${list} = ${line}.vehicles;`);
    const m = s.cast.add({ name: list, list, many: true, made: true, type: 'vehicle', word: n?.word ?? 'car', text: n?.text ?? 'car' });
    return race ? { made: m, expr: `await Promise.all(${list}.map(async c => { const p = await spawn.ped("man", { at: await c.spot({ right: 3 }) }); await c.put(p, "driver"); return await p.drive(c, { to: (await world.spot(${line}.at, { heading: ${line}.heading, ahead: 400 })).pos, speedKmh: 100, style: "fast" }); }))`, lastsS: 8 } : { made: m, expr: line }; },
  'Entity.turn': s => {
    // "Flip my car back on its wheels": back and wheels say how, not what. "That sign", which no list knows, is a thing all the same.
    const what = s.step.toLowerCase().replace(/\b(?:back|over|upside down|sideways|upright|flat|(?:on|onto) (?:its|the|his|her|their) (?:left |right )?\w+|(?:nose|face|front) ?(?:up|down)|in the air|by \d+|\d+ ?(?:degrees?|deg|°).*)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    const n = thingsIn(what).find(x => ['vehicle', 'thing', 'person', 'animal', 'people'].includes(x.type) && !x.prep), noun = !n && /^(?:please |then |and )*(?:tilt|lean|flip|turn|lay|put|stand|tip|rotate|roll) (the|that|this|my|an?) (?:\w+ )?(\w+)$/.exec(what);
    const m = (n ? s.cast.get(n) : noun ? s.cast.get({ word: noun[2], text: noun[2], type: 'thing', det: noun[1], count: 1, many: false }) : null) ?? s.car(true) ?? s.who(); if (!m || m.me) return null;
    // "My car lies on its side" tells what is wrong with it: it is to stand again.
    const t = /\b(?:is|lies|landed|ended up)\b/.test(s.step) && n?.det === 'my' ? { pitch: 0, roll: 0 } : tiltIn(s.step, { alive: ['person', 'animal', 'people'].includes(m.type), vehicle: m.type === 'vehicle' }); if (!t) return null;
    // In the air is where it is put, not only how it is turned.
    return t.hold && !m.list && has(s, /\bair\b|\bfloat|\bhover/) ? `await ${m.name}.setPos(await me.spot({ ahead: ${m.type === 'vehicle' ? 14 : 6}, up: 3 }), ${opts({ ...t, exact: true })})` : s.each(m, p => `${p}.turn(${opts(t)})`); },
  'Vehicle.plate': s => { const t = s.quote() ?? spokenIn(s.step)?.replace(/[^\w ]/g, '') ?? /\b(?:to|says?|say|saying|reads?|with|called) (?:the (?:text|word|name) )?([a-z0-9]{1,8})(?: on it)?$/.exec(s.step.toLowerCase().trim())?.[1], m = s.car(); return t && m && s.each(m, p => `${p}.plate(${q(String(t).toUpperCase().slice(0, 8))})`); },
  'Ped.sitOn': s => { const seats = s.cast.all.findLast(x => x.type === 'thing' && /chair|stool|bench|sofa|couch|seat/.test(x.word)); if (!seats) return null; let m = s.things.find(x => ['person', 'people'].includes(x.type) && isNew(x) && !x.pronoun); m = m ? s.cast.get(m, { opts: ['hold: true'] }) : s.who(); if (!m) return null;
    return seats.list ? m.list ? `await Promise.all(${m.list}.slice(0, ${seats.list}.length).map((p, i) => p.sitOn(${seats.list}[i])))` : `await ${m.name}.sitOn(${seats.list}[0])` : `await ${m.list ? m.list + '[0]' : m.name}.sitOn(${seats.name})`; },
  'spawn.bodyguard': s => { const n = s.things.find(x => x.type === 'person'), many = (n?.count || 1) > 1, name = s.cast.name(many ? 'guards' : 'guard'); s.cast.say(`const ${name} = await spawn.bodyguard({ ${many ? `count: ${n.count}, ` : ''}weapons: "rifle" });`); return { made: s.cast.add({ name, list: many ? name : null, many, type: 'person', word: many ? 'bodyguards' : 'bodyguard', made: true }) }; },
  'prefab.ramp': s => { const h = metresIn(s.step); return `await prefab.ramp(${opts({ heightM: h ?? (has(s, /\b(?:huge|big|giant|massive)\b/) ? 5 : 2) })})`; },

  // ---- people ----
  'Ped.goTo': s => { const to = place(s) ?? (metresIn(s.step) ? null : undefined), m = s.who(); if (!m) return null;
    if (to === undefined) return has(s, /\baway\b|\boff\b/) ? WRITERS['Ped.goAway'](s) : null;
    if (m.me) return to && `await me.goto(${to})`;
    const o = opts({ pace: PACE(s) === 'walk' ? null : q(PACE(s)), withinM: 2 });
    // A bar or a pier may be a kilometre away: the scene is put there first, and they walk the last metres.
    // "She walks to the bar" with nobody named: she is made, for a passer-by does not live through the way there.
    if (/^"|facts\.query/.test(to) && !m.made && m.word === 'person') s.cast.instead(m, /\b(?:she|her|woman|lady|girl)\b/.test(s.goal.toLowerCase()) ? 'woman' : 'man');
    if (/^"|facts\.query/.test(to) && (m.made || m.list)) { const spot = s.cast.name('there'); return { pre: [`const ${spot} = await me.goto(${to}, { with: ${m.list ?? m.name} });  // the scene is there`, m.list ? `for (const [i, p] of ${m.list}.entries()) await p.setPos(await me.spot({ ahead: -10, right: 1.2 * i }));` : `await ${m.name}.setPos(await me.spot({ ahead: -10 }));`], expr: s.each(m, p => `${p}.goTo(${spot}.pos, ${o})`) }; }
    return s.each(m, p => `${p}.goTo(${to ?? `await ${p}.spot({ ahead: ${metresIn(s.step)} })`}, ${o})`); },
  'Ped.goAway': s => { const m = s.who(); return m && !m.me && s.each(m, p => `${p}.goAway({ distanceM: ${metresIn(s.step) ?? 15}${PACE(s) === 'walk' ? '' : `, pace: ${q(PACE(s))}`} })`); },
  'Ped.follow': s => { const m = s.who(); if (!m || m.me) return null; return s.each(m, p => `${p}.follow(${whom(s)}${m.type === 'animal' ? ', { keepUp: true }' : ''})`); },
  'Ped.getIn': s => { const out = has(s, /\b(?:out|exits?|leaves?|off)\b/), m = s.who(); if (!m) return null;
    if (m.me) return out ? 'await me.leave()' : boards(s);
    if (out) return s.each(m, p => `${p}.getOut()`);
    const car = s.car(), seat = has(s, /\b(?:passenger|shotgun|next to me|beside me)\b/) || car.mine && !has(s, /\bdriv/) ? 'passenger' : null;
    if (m.many) return `await Promise.all(${m.list}.map((p, i) => p.getIn(${car.name}, { seat: i - 1 })))`;
    return `await ${m.name}.getIn(${car.name}${seat ? `, { seat: ${q(seat)} }` : ''})`; },
  'me.enter': s => { const m = s.who(); return m && !m.me ? WRITERS['Ped.getIn'](s) : boards(s); },
  'me.leave': s => { const m = s.who(); return m && !m.me ? WRITERS['Ped.getIn'](s) : 'await me.leave()'; },
  'Group.act': s => {
    // "Four people sitting around a fire", "in a circle": they are made in a ring, all looking to its middle.
    const some = s.things.find(x => ['person', 'people'].includes(x.type) && isNew(x) && !x.pronoun && x.count > 1), ring = some && has(s, /\b(?:sit|sits|sitting|stand|standing|danc\w+)\b.*\b(?:round|around|circle)\b/);
    if (ring) { const c = s.things.find(x => x !== some && ['around', 'round'].includes(x.prep)), at = !c || c.type === 'me' ? null : s.cast.get(c, { at: 'await me.spot({ ahead: 6 })' }), mid = c?.type === 'me' ? 'me' : at?.name ?? s.cast.name('middle'), g = s.cast.name('people'), w = s.cast.word('ped', some.text) ?? 'man', does = has(s, /\bdanc/) ? 'dance' : has(s, /\bstand/) ? null : 'sit'; if (!at && mid !== 'me') s.cast.say(`const ${mid} = await me.spot({ ahead: 6 });`);
      s.cast.say(`const ${g} = await spawn.peds(${q(w)}, ${some.count}, { formation: "circle", at: ${mid}, spacing: 1.8, facing: ${mid}, hold: true });`); const m = s.cast.add({ name: g, list: `${g}.members`, many: true, made: true, type: some.type === 'people' ? 'person' : some.type, word: some.word, text: some.text });
      return does ? { made: m, expr: `await ${g}.act(${q(does)}, { facing: ${mid} })` } : { made: m }; }
    const m = s.who(), act = [['dance', /\bdanc/], ['wave', /\bwav/], ['sit', /\bsits?\b|\bsitting/], ['lie', /\blies?\b|\blying|\blay/], ['cheer', /\bcheer|\bclap|\bapplaud/], ['yoga', /\byoga/], ['selfie', /\bselfie/], ['phone', /\bphone/], ['kneel', /\bkneel/], ['sunbathe', /\bsunbath/], ['sit-ups', /\bsit ?ups/]].find(([, re]) => has(s, re))?.[0]; if (!m || !act) return null;
    if (has(s, /\bwhere (?:i|we|he|she|they)\b/)) return null;
    const f = has(s, /\b(?:at|to|for|toward) me\b/) ? 'me' : null, o = opts({ facing: f, seconds: secondsIn(s.step) ?? (act === 'wave' ? 4 : null) });
    return { name: 'Group.act', expr: m.many ? `await group(${m.list}).act(${args(q(act), o)})` : `await ${m.name}.act(${args(q(act), o)})`, lastsS: act === 'wave' ? 3 : 4 }; },
  'anim.perform': s => { const m = s.who(); if (!m) return null; const act = WRITERS['Group.act'](s); if (act) return act; const words = s.verb() && clipWords(s.verb()); if (!words) return null; return { expr: s.eachOf(m, p => `anim.perform(${p}, ${q(words)})`), lastsS: 3, choice: `the clip is the first one for "${words}"; find(${q(words)}, { kind: "clip" }) lists others` }; },
  'anim.pair': s => { const two = s.pair(); return two && `await anim.pair(${two.join(', ')}, ${q(has(s, /\bhug|embrac/) ? 'hug' : has(s, /\bkiss/) ? 'kiss' : 'handshake')})`; },
  'Ped.say': s => { const m = s.who(), text = s.quote() ?? spokenIn(s.step); return m && text && s.one(m, p => `${p}.say(${q(text[0].toUpperCase() + text.slice(1))}, { subtitle: true })`); },
  'Ped.fight': s => { const m = s.who(), flee = has(s, /\b(?:flee|flees|run(?:s|ning)? away|escape|runs? for (?:their|his|her) (?:life|lives))\b/), arrest = has(s, /\b(?:arrest|bust)/); if (!m) return null; if (m.me) return null;
    if (!flee && !arrest && !has(s, /\b(?:fight|attack|kill|beat|punch|chas|hit|brawl|war|slap|kick|box|wrestl|rob|mug|duel)\w*\b/)) return null;
    if (!flee && !arrest && /\beach other\b|\bone another\b/.test(s.step)) return m.many ? `await world.brawl({ peds: ${m.list}, max: ${m.list}.length })` : null;
    return s.each(m, p => `${p}.${flee ? 'flee' : arrest ? 'arrest' : 'fight'}(${whom(s)})`); },
  'world.brawl': () => 'await world.brawl({ radius: 40 })',
  'Ped.shoot': s => { const m = s.who(), o = s.object(), at = o?.list ? { name: `${o.list}[0]` } : o; if (!m || !at && m.me || has(s, /\b(?:no|without) (?:guns?|weapons?|shooting)\b/)) return null; const gun = m.armed ? null : s.each(m, p => `${p}.give("pistol")`); m.armed = true; return { pre: gun ? [gun + ';'] : [], expr: s.each(m, p => `${p}.shoot(${at ? onMe(at) : 'me'}, { shots: ${s.number(3)} })`) }; },
  'Ped.aim': s => { const m = s.who(); if (!m) return null; const gun = m.armed ? null : s.each(m, p => `${p}.give("pistol")`); m.armed = true; return { pre: gun ? [gun + ';'] : [], expr: s.each(m, p => `${p}.aim(${whom(s)}, { seconds: ${seconds(s, 5)} })`) }; },
  'Ped.handsUp': s => { const m = s.who(); return m && s.each(m, p => `${p}.handsUp(${has(s, /knee/) ? '{ pose: "kneeling" }' : ''})`); },
  'Ped.cower': s => { const m = s.who(); return m && s.each(m, p => `${p}.cower()`); },
  'Ped.takeCover': s => { const m = s.who(), b = s.things.find(x => x.prep === 'behind' && x.type !== 'me'), c = b && s.cast.get(b); return m && !m.me && s.each(m, p => `${p}.takeCover(${c ? `{ behind: ${c.name} }` : ''})`); },
  'Ped.crouch': s => { const m = s.who(); return m && s.each(m, p => `${p}.crouch()`); },
  'Ped.jump': s => { const m = s.who(); return m && s.each(m, p => `${p}.jump()`); },
  'Ped.climb': s => { const m = s.who(), o = s.car(true); return m && !m.me && s.each(m, p => `${p}.climb(${o ? `{ over: ${o.name} }` : ''})`); },
  'Ped.wander': s => { const m = s.who(); return m && !m.me && s.each(m, p => `${p}.wander()`); },
  'Ped.knockOut': s => { const m = s.who() ?? s.object(); return m && !m.me && s.each(s.object() && !s.object().me ? s.object() : m, p => `${p}.knockOut()`); },
  'Ped.ragdoll': s => { const m = s.who(); return m && s.each(m, p => `${p}.ragdoll({ seconds: ${seconds(s, 3)} })`); },
  'Ped.carry': s => { const m = s.who(), o = s.object(); if (!m || !o || o === m || o.type === 'vehicle' || o.type === 'thing') return null; if (has(s, /\b(?:puts? (?:him|her|them)? ?down|drops?)\b/)) return `await ${m.name}.putDown()`; return { pre: m.me && !o.made ? [`await me.goto(${o.name});  // near enough to lift`] : [], expr: `await ${m.name}.carry(${o.name})` }; },
  'Ped.stop': s => { const m = s.who(); return m && !m.me && s.each(m, p => `${p}.stop()`); },
  'Ped.hold': s => { const m = s.who(); return m && !m.me && s.each(m, p => `${p}.hold()`); },
  'Ped.calm': s => { const m = s.who(); return m && !m.me && s.each(m, p => `${p}.calm()`); },
  'Ped.cuff': s => { const m = s.object() ?? s.who(); return m && !m.me && s.each(m, p => `${p}.cuff()`); },
  'Ped.pointAt': s => { const m = s.who(); return m && !m.me && s.each(m, p => `${p}.pointAt(${whom(s)})`); },
  'Ped.throw': s => { const m = s.who(), what = /\b(molotov|grenade|sticky bomb|flash grenade|football|basketball)\b/.exec(s.step)?.[1]; return m && what && `await ${m.name}.throw(${q(what)}, ${s.object() ? onMe(s.object()) : `await ${m.name}.spot({ ahead: 15 })`})`; },
  'Ped.mood': s => { const m = s.who(), mood = /\b(happy|angry|sad|scared|drunk|flirty|bored|nervous|surprised|disgusted|furious|tired|in pain|sleeping)\b/.exec(s.step)?.[1]; return m && mood && s.each(m, p => `${p}.mood(${q(mood)})`); },
  'Ped.expression': s => { const m = s.who(), e = /\b(smile|smirk|wink|laugh|kiss|yawn|scream|surprised)/.exec(s.step)?.[1]; return m && e && s.each(m, p => `${p}.expression(${q(e)})`); },
  'Ped.walkStyle': s => { const m = s.who(), w = /\b(sneak|zombie|shuffl|dazed|swagger|tired|drunk|limp|scared|nervous|angry)/.exec(s.step)?.[1], style = { sneak: 'sneaking', shuffl: 'shuffling', limp: 'limping' }[w] ?? w; return m && style && s.each(m, p => `${p}.walkStyle(${q(style)})`); },
  'Ped.condition': s => { if (has(s, /\b(?:tyres?|tires?|car|truck|van|bike|windows?)\b/)) return null; const m = s.who(), o = { drunk: has(s, /\bdrunk|tipsy|wasted\b/) ? 1 : null, wet: has(s, /\b(?:wet|soak)/) ? 1 : null, sweat: has(s, /\bsweat/) ? 1 : null, limp: has(s, /\blimp/) ? 0.7 : null, marks: has(s, /\bblood/) ? '["blood spatter"]' : has(s, /\bmud/) ? '["muddy"]' : has(s, /\b(?:beaten|bruis)/) ? '["beaten up"]' : null, clean: has(s, /\bclean/) ? 'true' : null }, t = opts(o); return m && t && s.each(m, p => `${p}.condition(${t})`); },
  'Ped.side': s => { const m = s.who(), side = has(s, /\b(?:enemy|enemies|hostile|hate)/) ? 'enemy' : 'friend'; return m && !m.me && s.each(m, p => `${p}.side(${q(side)})`); },
  'Ped.give': s => { const w = s.things.find(x => x.type === 'weapon' && s.cast.word('weapon', x.text)), m = s.things.find(x => ['person', 'people', 'all', 'animal'].includes(x.type)); if (!w) return null; const p0 = m && s.cast.get(m); if (p0) p0.armed = true; return p0 && !p0.me ? s.each(p0, p => `${p}.give(${q(s.cast.word('weapon', w.text))})`) : `await me.give(${q(s.cast.word('weapon', w.text))})`; },
  'me.give': s => WRITERS['Ped.give'](s),
  'Ped.hand': s => { const m = s.who(), n = s.things.find(x => x.type === 'thing' && !x.pronoun), w = n && s.cast.word('object', n.text); return m && w && { pre: [`const [${n.word}Record] = await facts.query("object", { query: ${q(w)}, limit: 1 });`], expr: `await ${m.name}.hand(${n.word}Record.name)` }; },
  'Ped.endless': s => { const o = opts({ ammo: has(s, /\bammo|bullet|reload/) ? 'true' : null, magazine: has(s, /\breload/) ? 'true' : null, stamina: has(s, /\bstamina|tired|run forever|sprint/) ? 'true' : null }); return o && `await me.endless(${o})`; },
  'Ped.armour': s => { const m = s.who(); return m && s.each(m, p => `${p}.armour(100)`); },
  'Ped.fly': s => { const m = s.who(), car = s.car(true); if (!car || !m || /^(?:car|truck|van|cruiser|taxi|bus|limo|boat|yacht|bike|motorbike)$/.test(car.word)) return null; const pilot = m.me ? flier(s, car) : null, o = has(s, /\bcircl/) ? `circle: ${whom(s)}` : has(s, /\bfollow/) ? `follow: ${whom(s)}` : has(s, /\bland/) ? `land: ${place(s) ?? 'await me.spot({ ahead: 20 })'}, wait: true` : place(s) ? `to: ${place(s)}` : ''; return `await ${(pilot ?? m).name}.fly(${car.name}${o ? `, { ${o} }` : ''})`; },
  'Ped.magazine': s => (has(s, /\b(?:fill|full|refill|max|more|load|give)/) ? { expr: 'await me.give((await me.ammo()).weapon ?? "pistol")' } : null),
  'Ped.ammo': s => (has(s, /\b(?:same|keep|swap)/) ? null : WRITERS['Ped.magazine'](s)) ?? 'await me.ammo()',
  // "Give Lucia a cowboy hat": a look with a name is searched for, a thing to wear is put on.
  'looks.find': s => { if (!has(s, /\b(?:give|put|wear|dress|get)/) || !SPEAKS['wardrobe.wear'].test(s.step)) return null; const w = WRITERS['wardrobe.wear'](s); return w && { ...(typeof w === 'string' ? { expr: w } : w), name: 'wardrobe.wear' }; },
  'Ped.doing': s => (has(s, /\bsits?\b|\bsitting/) ? WRITERS['Group.act'](s) : null),
  'me.goto': s => {
    // "On the runway in a private jet": there first, then into what they are to sit in.
    const ride = s.things.find(x => x.type === 'vehicle' && x.prep === 'in' && isNew(x)), at = ride && s.things.find(x => x.type === 'place'), there = at && s.site(at), w = there && (s.cast.word('vehicle', ride.text) ?? s.cast.word('vehicle', ride.word));
    if (w) { const m = s.cast.name(ride.word), strip = /runway/.test(there); s.cast.add({ name: m, type: 'vehicle', word: ride.word, text: ride.text, made: true });
      return { pre: strip ? [`const [strip] = await facts.query("place", { query: ${there}, limit: 1 });`, `await me.goto(strip.pos);`, `const start = await world.spot(strip.pos, { heading: strip.heading, ahead: 60 });`] : [`await me.goto(${there});`], expr: `await spawn.vehicle(${q(w)}, { ${strip ? 'at: start.pos, heading: start.heading, ' : ''}inside: true })`, post: () => [`const ${m} = r1;`].slice(1) }; }
    const by = taken(s); if (by) return by; if (has(s, /\b(?:roof|rooftop)\b/) && !s.things.some(x => x.type === 'place' && !/^roof/.test(x.word))) return 'await me.goto(await me.pos(), { arrive: "roof" })'; const to = place(s); return to && to !== 'me' ? `await me.goto(${to}${/\binside\b/.test(s.step) && /^"/.test(to) ? ', { arrive: "inside" }' : ''})` : null; },
  'me.teleport': s => WRITERS['me.goto'](s),
  'me.heal': s => { const m = s.object(); return m && !m.me && m.type === 'person' ? s.each(m, p => `${p}.setHealth(200)`) : m?.type === 'vehicle' ? null : 'await me.heal()'; },
  'me.switchTo': s => { const w = /\b(jason|lucia)\b/.exec(s.step)?.[1]; return w && `await me.switchTo(${q(w[0].toUpperCase() + w.slice(1))})`; },
  'me.become': s => { const n = s.things.find(x => ['person', 'animal'].includes(x.type) && !x.pronoun), m = n && s.cast.get(n); return m && !m.me && `await me.become(${m.list ? m.list + '[0]' : m.name})`; },
  'me.vision': s => `await me.vision(${q(has(s, /\b(?:off|normal|stop|back)\b/) ? 'normal' : has(s, /\b(?:thermal|heat|infrared)/) ? 'heat' : 'night')})`,
  'me.press': s => { const c = /\b(jump|crouch|sprint|aim|reload|honk|horn|brake|handbrake|wheelie)\b/.exec(s.step)?.[1]; return c && `await me.press(${q({ honk: 'horn', wheelie: 'gas' }[c] ?? c)}, { seconds: ${seconds(s, 1)} })`; },

  // ---- vehicles ----
  'journey.drive': s => { let car = s.car(); if (car.list) car = { ...car, name: `${car.list}[0]`, many: false }; const to = (has(s, /\bpick(?:s|ing)? (?:me|us) up\b/) ? 'me' : place(s)) ?? (has(s, /\bup\b|\barriv|\bpulls? (?:up|over|in)|\bpast\b|\bby\b/) ? 'me' : null), away = !to && has(s, /\b(?:off|away)\b/), m = s.driver();
    const driver = m && !m.me ? m.list ? `${m.list}[0]` : m.name : null, speed = kmhIn(s.step) ?? (has(s, /\b(?:fast|speed|race)/) ? 90 : 35);
    if ((!to || to === car.name) && /^(?:boat|yacht|speedboat|ship|jetski|plane|jet|helicopter|chopper)$/.test(car.word)) return null;  // these need somewhere to go
    return { drives: { car, to: to === car.name ? null : to, away, speed, driver }, expr: null }; },
  'Vehicle.paint': s => { const c = paintOf(s.step), car = s.car(); return c && car && s.each(car, p => `${p}.paint(${q(c)})`); },
  'Vehicle.repair': s => s.each(s.car(), p => `${p}.repair()`),
  'Vehicle.windowTint': s => `await ${s.car().name}.windowTint(${q(colourIn(s.step.replace(/dark\w*/, '')) ?? 'black')})`,
  'Vehicle.wheels': s => ({ pre: colourIn(s.step) ? [`const coloured = (await ${s.car().name}.customs()).slots.some(x => x.name === "Rim Colorway");  // not every car has rims in colours`] : [], expr: `await ${s.car().name}.wheels(0${colourIn(s.step) ? `, coloured ? { colour: ${q(paintOf(s.step) ?? 'black')} } : {}` : ''})`, choice: 'the number is one of the rims of this car: car.customs() lists them' }),
  'Vehicle.fit': s => { const p = /\b(spoiler|bumper|exhaust|hood|roof rack|skirt|grille|fender|turbo|engine|brakes|suspension)\b/.exec(s.step)?.[1] ?? (has(s, /\b(?:lower|lift|raise|slam)/) ? 'suspension' : null); return p && { pre: [`const slot = (await ${s.car().name}.customs()).slots.find(x => String(x.name).toLowerCase().includes(${q(p)}));`], expr: `slot ? await ${s.car().name}.fit(slot.parts.at(-1).item) : { state: "unsupported", reason: ${q('this car has no part called ' + p)} }` }; },
  'Vehicle.handling': s => { const o = opts({ grip: has(s, /\b(?:grip|corner|stick)/) ? 2 : has(s, /\b(?:drift|slid|slip)/) ? 0.5 : null, speedCap: has(s, /\b(?:slow|slower)\b/) ? 10 : has(s, /\b(?:fast|faster|speed)/) ? 90 : null, estimatedTopSpeed: has(s, /\b(?:fast|faster)\b/) ? 90 : null }); return o && `await ${s.car().name}.handling(${o})`; },
  'Vehicle.lights': s => { if (has(s, /\b(?:street|city|traffic|house|string) ?lights?\b/)) return null; const o = opts({ siren: has(s, /\bsirens?\b/) ? (has(s, /\boff\b/) ? 'false' : 'true') : null, alarm: has(s, /\balarm/) ? 'true' : null, indicators: has(s, /\b(?:hazard|blinker|indicator|flash)/) ? '"hazard"' : null, on: has(s, /\blights?\b|headlight/) && !has(s, /siren/) ? (has(s, /\boff\b/) ? 'false' : 'true') : null }); return o && s.each(s.car(), p => `${p}.lights(${o})`); },
  'Vehicle.doors': s => { const which = /\b(trunk|boot|hood|bonnet|driver|passenger)\b/.exec(s.step)?.[1], d = q({ boot: 'trunk', bonnet: 'hood' }[which] ?? which ?? 'all'), car = s.car(); return `await ${car.name}.doors(${has(s, /\bunlock/) ? '{ lock: false }' : has(s, /\block/) ? '{ lock: true }' : has(s, /\b(?:clos|shut)/) ? `{ close: ${d} }` : `{ open: ${d} }`})`; },
  'Vehicle.windows': s => `await ${s.car().name}.windows(${q(has(s, /\bup\b|\bclos/) ? 'up' : has(s, /smash|break/) ? 'smash' : 'down')})`,
  'Vehicle.horn': s => `await ${s.car().name}.horn({ times: ${/\btwice\b/.test(s.step) ? 2 : s.number(1)} })`,
  'Vehicle.dirt': s => `await ${s.car().name}.dirt(${has(s, /\b(?:clean|wash)/) ? 0 : 1})`,
  'Vehicle.roof': s => `await ${s.car().name}.roof(${q(has(s, /\bup\b|\bclos/) ? 'up' : 'down')})`,
  'Vehicle.fuel': s => `await ${s.car().name}.fuel(${has(s, /\b(?:empty|drain)/) ? 0 : 100})`,
  'Vehicle.trunk': s => { const p = s.object() ?? s.who(), car = s.car(); return p && !p.me && p !== car ? `await ${car.name}.trunk(${p.name})` : null; },
  'Vehicle.tow': s => { if (!has(s, /\btow|\bpull|\bdrag|\bhook|\btrailer/)) return null; const v = s.things.filter(x => x.type === 'vehicle' || x.type === 'thing').map(x => s.cast.get(x)).filter(x => x && !x.many); return v.length > 1 && v[0] !== v[1] ? `await ${v[0].name}.tow(${v[1].name})` : null; },

  // ---- anything ----
  'Entity': s => { const name = s.quote() ?? /\b(?:called|named?|call)(?: (?:him|her|it|them|the \w+|my \w+|to))* ([a-z][\w-]*)/.exec(s.step)?.[1], m = s.object() ?? s.who(); return has(s, /\b(?:call|called|name|named)\b/) && name && m && !m.me && !m.many ? { expr: `await ${m.name}.name(${q(name[0].toUpperCase() + name.slice(1))})`, bare: true } : null; },
  'entity': s => WRITERS.Entity(s),
  'Vehicle': s => (has(s, /\b(?:fix|repair|mend)/) ? WRITERS['Vehicle.repair'](s) : has(s, /\bengine\b.*\b(?:on|off)\b|\b(?:on|off|start) (?:the )?(?:car|engine)\b/) ? `await ${s.car().name}.engine(${!has(s, /\boff\b/)})` : WRITERS.Entity(s)),
  'Entity.push': s => { const m = s.object() ?? s.car(true) ?? s.who(); if (!m) return null; const up = has(s, /\b(?:up|air|sky|fly|flying|jump)/) ? 40 : 0; return s.each(m, p => `${p}.push({ kmh: ${kmhIn(s.step) ?? 50}${up ? `, up: ${up}` : ''} })`); },
  'Entity.delete': s => {
    // "The last three things I built", "everything you made except the fence": what Auteur made is on its list, newest first.
    const mine = /\b(?:(?:the )?(?:last|latest|newest)(?: (\w+))? things?|(everything|all(?: the)? (?:things|stuff))(?: that)?) (?:i|we|you|auteur)(?: have| just|ve)? (?:built|made|placed|spawned|put|created|added)\b/.exec(s.step);
    if (mine) { const keep = /\b(?:but (?:keep|not|leave)|except(?: for)?|apart from) (?:the |my |that )?(\w+)/.exec(s.step)?.[1], n = mine[2] ? 200 : numberOf(mine[1] ?? 'one') ?? 1;
      return { pre: [...(keep ? [`const keep = (await world.find({ name: ${q(keep)} })).map(e => e.id);`] : []), `const made = (await world.find({ limit: ${mine[2] || keep ? 200 : n} }))${keep ? `.filter(e => !keep.includes(e.id) && !\`\${e.label} \${e.tags}\`.toLowerCase().includes(${q(keep)}))` : ''}${!mine[2] && keep ? `.slice(0, ${n})` : ''};`], expr: 'await Promise.all(made.map(e => e.delete()))', choice: `only what Auteur made is on this list, newest first${keep ? `; "${keep}" is kept by its name, label or tag: look at world.find() first` : ''}` }; }
    if (has(s, /\b(?:placed|made|built|spawned|hud|popup|pop up|screen)\b|\b(?:cars|vehicles|trucks|traffic)\b/)) return null; const m = s.object() ?? (has(s, /\b(?:this|that)$/) ? s.cast.lookup({ type: 'thing', word: 'thing', text: 'thing', det: 'this' }) : s.who()); if (!m || m.me) return null; return s.each(m, p => `${p}.delete()`); },
  'Entity.gravity': s => { if (has(s, /\bsign\b/)) return null; const m = s.object() ?? s.who(); return m && s.each(m, p => `${p}.gravity(false)`); },
  'Entity.color': s => { const c = colourIn(s.step), m = s.object() ?? s.who(); if (!c || !m) return null; return m.type === 'vehicle' ? WRITERS['Vehicle.paint'](s) : s.each(m, p => `${p}.color(${q(c)})`); },
  'Entity.appearance': s => { const m = s.object(); if (!m || m.type !== 'thing') { return m && has(s, /\binvisible|disappear|hide/) ? s.each(m, p => `${p}.appearance({ visible: false })`) : null; }
    if (has(s, /\binvisible|disappear|\bhid(?:e|den)\b/)) return s.each(m, p => `${p}.appearance({ visible: false })`);
    if (has(s, /\b(?:transparent|see ?through|ghost)/)) return s.each(m, p => `${p}.appearance({ alpha: 100 })`);
    const times = numberOf(/\b(\w+) times\b/.exec(s.step)?.[1] ?? '');
    return s.each(m, p => `${p}.appearance({ scale: ${times || (has(s, /\bhalf\b/) ? 0.5 : has(s, /\b(?:small|tiny|shrink|mini)/) ? 0.4 : has(s, /\b(?:twice|double)\b/) ? 2 : 3)} })`); },
  'Entity.attachTo': s => { const v = s.things.map(x => s.cast.get(x)).filter(x => x && !x.many); return v.length > 1 && !v[0].me && v[0] !== v[1] ? `await ${v[0].name}.attachTo(${v[1].name}, { offset: [0, 0, 1] })` : null; },
  'place.on': s => { if (/^me$/.test(s.things[0]?.word) || has(s, /\b(?:rooftop|overlooking)\b/)) return null; const v = s.things.filter(x => ['thing', 'person', 'animal', 'vehicle', 'me'].includes(x.type)), what = v[0] && s.cast.get(v[0]), on = /\b(?:on|onto|on top of)\b (?:to )?(.+)$/.exec(s.step)?.[1]; if (!what || !on) return null; const to = v[1] && !NEEDS_BODY.test(s.step) && s.cast.get(v[1]); return `await place.on(${what.name}, ${to && to !== what ? to.name : q(on.replace(/^top of /, ''))})`; },
  'world.explode': s => { if (/\b(?:before|after|from|during) (?:the|that) (?:explosion|blast|bomb)\b/i.test(s.goal)) return null; const n = s.things.find(x => x.type !== 'me' && (x.pronoun || ['vehicle', 'thing', 'person'].includes(x.type))), m = n && s.cast.get(n); return m && !m.me ? s.eachOf(m, p => `world.explode(${p})`) : `await world.explode(await me.spot({ ahead: 25 }))`; },
  'world.fire': s => { if (has(s, /\b(?:put out|extinguish)/)) return 'await world.extinguish(me, 40)'; const m = s.object(); return m && !m.me ? s.eachOf(m, p => `world.fire(${p})`) : 'await world.fire(await me.spot({ ahead: 8 }))'; },
  // "She slows down" is about her, not about the speed of the game.
  'world.slowMotion': s => (has(s, /\bslows? down\b/) && s.things.some(n => n.type !== 'me' && !n.prep) || has(s, /^(?:then |and )*slows down\b/) ? null : has(s, /\b(?:normal|stop|off|back|end)\b/) ? 'await world.slowMotion(1)' : { expr: 'await world.slowMotion(0.3)', ...(secondsIn(s.step) ? { post: () => [`await sleep(${secondsIn(s.step) * 1000}); await world.slowMotion(1);`] } : {}), last: /\b(?:film|filming|record|recording|video|clip|capture|scene)\b/i.test(s.goal) ? 'await world.slowMotion(1);' : null, ...(s.over && !secondsIn(s.step) && !/\b(?:film|record|video|clip|capture|scene)/i.test(s.goal) ? { choice: 'it stays slow until world.slowMotion(1)' } : {}) }),
  // Everything within a hundred metres goes: only where many are meant. "Delete that fence" is about one thing.
  'world.clear': s => !has(s, /\b(?:cars|vehicles|trucks|traffic|jam|streets?|roads?|area|everything)\b/) && !(has(s, /\b(?:people|everyone|everybody|peds|pedestrians|npcs)\b/) && has(s, /\b(?:clear|remove|empty|get rid|delete|gone)\b/)) ? null : `await world.clear({ radius: ${metresIn(s.step) ?? 100}, kinds: ${has(s, /\b(?:people|everyone|everybody|peds|pedestrians|npcs)\b/) ? (has(s, /\b(?:cars?|traffic|vehicles)\b/) ? '["vehicles", "peds"]' : '"peds"') : '"vehicles"'} })`,
  'world.population': s => { const n = has(s, /\b(?:no|empty|remove|without|deserted|get rid|clear|stop)\b/) ? 0 : has(s, /\b(?:less|fewer)\b/) ? 0.3 : 2, people = has(s, /\b(?:people|pedestrians|peds|npcs|crowd|everyone|street|city|town)/), cars = has(s, /\b(?:traffic|cars|vehicles|street|city|town|road)/); return `await world.population(${opts({ people: people || !cars ? n : null, scenarioPeople: people || !cars ? n : null, traffic: cars || !people ? n : null, parked: cars && !n ? 0 : null })})`; },
  'world.water': s => { const o = opts({ levelM: has(s, /\b(?:flood|rise|higher|tsunami)/) ? 3 : has(s, /\b(?:dry|drain|lower|empty)/) ? -10 : null, waves: has(s, /\bcalm|flat|mirror/) ? 0 : has(s, /\bwave|rough|storm/) ? 10 : null }); return o && `await world.water(${o})`; },
  'world.lightning': s => { const m = s.object(); return `await world.lightning(${m ? onMe(m) : 'await me.spot({ ahead: 30 })'})`; },
  'world.rope': s => { const v = s.things.filter(x => x.type !== 'place' && x.word !== 'rope').map(x => s.cast.get(x)).filter(Boolean).flatMap(m => (m.list ? [0, 1].map(i => ({ name: `${m.list}[${i}]` })) : [m])); return v.length > 1 ? `await world.rope(${v[0].name}, ${v[1].name}, { lengthM: ${metresIn(s.step) ?? 5} })` : null; },
  'Door.open': s => ({ pre: ['const door = await world.door(me, { radius: 25 });'], expr: `await door.${has(s, /\bunlock/) ? 'unlock' : 'open'}()` }), 'Door.lock': () => ({ pre: ['const door = await world.door(me, { radius: 25 });'], expr: 'await door.lock()' }),
  'Door.unlock': () => ({ pre: ['const door = await world.door(me, { radius: 25 });'], expr: 'await door.unlock()' }),
  'fx.play': s => { const f = /\b(firework|confetti|smoke|spark|bubble|snow|fog|steam|flare|money|leaves|feathers|dust)/.exec(s.step)?.[1]; return f && `await fx.play(${q(f === 'firework' ? 'fireworks' : f)}, { at: await me.spot({ ahead: 15 }), seconds: ${seconds(s, 8)} })`; },

  // ---- the game ----
  'game.clock': s => { if (has(s, /\b(?:remind|stop playing|bedtime)\b/)) return null; const h = hourIn(s.step); return h && `await game.setClock(${h[0]}, ${h[1]})`; },
  'game.daySpeed': s => { const h = hourIn(s.step), stop = has(s, /\b(?:keep|freeze|stay|stays|stop|hold|still|forever|always|lock|move|moving)\b/); return { pre: h && !s.clockSet ? [`await game.setClock(${h[0]}, ${h[1]});`] : [], expr: `await game.daySpeed(${stop ? '{ stopped: true }' : '{ dayMinutes: 2 }'})` }; },
  'game.weather': s => { const w = skyIn(s.step); return w && `await game.weather(${q(w)}${has(s, /\b(?:slowly|gradually)\b/) ? ', { transitionS: 60 }' : ''})`; },
  'game.pause': s => { const n = Math.min(120, seconds(s, 60)); return `await game.pause({ seconds: ${n} })`; },
  // "Load my save" is the opposite of saving, which would write over what the user wants back.
  'game.save': s => (has(s, /\b(?:load|from|back|restore|last|old|earlier|delete|dont|don't|not|never|without)\b/) || !has(s, /\bsav(?:e|es|ing)\b/) ? null : 'await game.save()'),
  'game.snapshot': () => 'await game.snapshot()',
  'sleep': s => { const t = secondsIn(s.step); return t && { expr: null, wait: `await sleep(${t * 1000});` }; },
  'story.addMoney': s => { const n = moneyIn(s.step); return n && `await story.addMoney(${has(s, /\b(?:take|remove|lose|pay (?:him|her|them))/) ? -n : n})`; },
  'law.setWanted': s => { if (has(s, /\b(?:no|clear|lose|remove|delete|not|stop|get rid|zero|without|gone|0)\b/) && !has(s, /\bnow\b.*\bstars\b/)) return 'await law.clear()'; if (!has(s, /\b(?:stars?|wanted|heat)\b|\b(?:cops?|police)\b.*\b(?:chas\w*|after|on me|hunt\w*|come|look\w*|search\w*|arrest\w*)\b|\b(?:chas\w*|hunt\w*|wanted) by\b/)) return null; const n = /\b(one|two|three|four|five|six|\d)[ -]stars?\b/.exec(s.step); return `await law.setWanted(${n ? Math.min(6, numberOf(n[1])) : has(s, /\b(?:max|full|all)/) ? 6 : 3}${has(s, /\b(?:keep|stay|hold|forever)/) ? ', { hold: true }' : ''})`; },
  'law.ignorePlayer': s => `await law.ignorePlayer(${has(s, /\b(?:again|stop ignoring|back)\b/) ? 'false' : ''})`,
  'law.dispatch': s => (!has(s, /\b(?:cops?|police|sheriff|officers?|ambulance|medics?|paramedics?|fire ?(?:truck|fighters?|department|brigade|engine)|911|backup|swat|dispatch|crime|emergency)\b/) ? null : 'await law.dispatch(me, { wait: 60 })'),
  'law.patrol': s => { const name = s.cast.name('patrol'); s.cast.say(`const ${name} = await law.patrol(me, { wait: 60 });`); s.cast.add({ name: `${name}.officers[0]`, list: `${name}.officers`, many: true, type: 'person', word: 'cops', made: true }); s.cast.add({ name: `${name}.car`, type: 'vehicle', word: 'police', made: true }); return { expr: name, bare: true }; },
  // Passing or leaving a mission changes the story: only where the step orders it, never where a mission's end is the moment to wait for.
  'story.pass / leave / fail / skip / retry / restart': s => !has(s, /\b(?:skip|pass|complete|beat|leave|quit|end|fail|retry|restart|redo|checkpoint|again)\b/) || has(s, /\b(?:after|when|whenever|once|until|before|if|as soon as) (?:i|we|this|that|the|my)\b|\b(?:leave|pass|end) (?:me|us|him|her|them)\b|\b(?:cut ?scenes?|dialogue|bit|part|song|track|chapter)\b/) ? null : `await story.${has(s, /\bskip/) ? 'pass' : has(s, /\brestart|\bagain|\bredo/) ? 'restart' : has(s, /\bretry|checkpoint/) ? 'retry' : has(s, /\bleave|\bquit|\bend\b/) ? 'leave' : 'pass'}({ confirm: true })`,

  // ---- clothes ----
  'wardrobe.wear': s => { const p = wear(s), m = s.things.find(x => ['person', 'people', 'jason', 'lucia'].includes(x.type)), who = s.made ?? (m && s.cast.get(m)); if (!p?.length) return null; const c = p.length === 1 && colourIn(p[0]) === p[0] ? `{ category: "tops", colour: ${q(p[0])}${who && !who.me ? ', ped: PED' : ''} }` : null;
    const code = ped => (c ? `wardrobe.wear(${c.replace('PED', ped)})` : `wardrobe.wear(${args(...p.map(x => q(x)), ped === 'me' ? '' : `{ ped: ${ped} }`)})`);
    return who && !who.me ? s.eachOf(who, code) : `await ${code('me')}`; },
  'looks.save': s => { const m = s.who(), k = s.quote() ?? /\b(?:as|called|named) (?:my )?(.+?)(?: (?:outfit|fit|look))?$/.exec(s.step)?.[1] ?? 'outfit'; s.kept = k; return { expr: `await looks.save(${m && !m.me ? m.name : 'me'})`, post: r => [`await state.set(${q(k)}, ${r}.outfit);  // back on, also in a later script: await looks.put(me, await state.get(${q(k)}))`] }; },
  'looks.put': s => (s.memo.kept ? `await looks.put(me, await state.get(${q(s.memo.kept)}))` : null),

  // ---- seen and heard ----
  'shot': s => { const o = s.object(), m = s.things.some(x => x.type === 'me') && !has(s, /\bshow me\b/) ? { name: 'me' } : o; return `await shot({ overlay: false${m ? `, focus: ${m.list ? m.list + '[0]' : m.name}` : ''} })`; },
  'cam.orbit': s => { const t = seconds(s, 8); return { name: 'cam.orbit', expr: `await cam.orbit(${whom(s)}, { seconds: ${t}${has(s, /\blow\b/) ? ', height: 0.5' : ''} })`, wait: `await sleep(${t * 1000});`, post: r => [`await ${r}.stop();`] }; },
  'cam.push': s => { const t = seconds(s, 4); return { expr: `await cam.push(${whom(s)}, { seconds: ${t}${has(s, /\b(?:out|back|away)\b/) ? ', direction: "out"' : ''} })`, wait: `await sleep(${t * 1000});`, post: r => [`await ${r}.stop();`] }; },
  'cam.flyover': s => { if (has(s, /\bcircl|\borbit/)) return WRITERS['cam.orbit'](s); const t = seconds(s, 8); return { expr: `await cam.flyover(await me.spot({ ahead: -30, up: 25 }), await me.spot({ ahead: 30, up: 25 }), { lookAt: ${whom(s)}, seconds: ${t} })`, wait: `await sleep(${t * 1000});`, post: r => [`await ${r}.stop();`] }; },
  'cam.view': s => `await cam.view(${q(has(s, /\bfirst/) ? 'first' : has(s, /\bthird/) ? 'third' : 'game')})`,
  'cam.focus': s => { const w = whom(s), had = s.memo.camera; s.memo.camera = true; return { pre: had ? [] : [`await cam.set({ pos: await ${w}.spot({ ahead: 3, right: 1, up: 1.5 }), target: ${w}, fov: 40 });`], expr: `await cam.focus(${w}, { aperture: 1.4 })` }; },
  'cam.behind': s => `await cam.behind(${whom(s)})`,
  'capture.clip': s => ({ films: seconds(s, null), expr: null }),
  'hud.title': s => { const t = s.quote() ?? spokenIn(s.step), c = colourIn(s.step); return t && { expr: `await hud.title(${q(t)}, ${opts({ seconds: Math.min(600, seconds(s, 5)), at: has(s, /\bbottom/) ? '"bottom"' : has(s, /\btop\b/) ? '"top"' : null, size: has(s, /\b(?:big|huge|giant|large)/) ? 0.12 : null, color: c && HEX[c] ? q(HEX[c]) : null })})` }; },
  // The clips and the song are files only the user has: their names in quotes, else two that stand for them.
  'film.cut': s => {
    const said = [...s.goal.matchAll(/["“']([^"“”']+\.(\w{3,4}))["”']/g)], of = kinds => said.filter(m => kinds.test(m[2])).map(m => m[1]), clips = of(/^(?:mp4|mov|mkv|avi|wmv|png|jpe?g)$/i), song = of(/^(?:mp3|wav|m4a|flac|wma|aac|ogg)$/i)[0];
    const music = song ?? (has(s, /\b(?:music|song|soundtrack)\b/) ? 'song.mp3' : null), text = [s.quote(), spokenIn(s.step)].find(t => t && !/\.\w{3,4}$/.test(t)), title = text ?? (has(s, /\btitle/) ? 'Title' : null);
    const join = has(s, /\b(?:cross ?fade|dissolve)/) ? 'crossfade' : has(s, /\b(?:to|through) black\b/) ? 'black' : null, own = [clips.length ? null : 'the paths of the clips, or what capture.clip and film.take answered', music && !song ? 'the path of the song' : null, title && !text ? 'the text of the title' : null].filter(Boolean);
    return { expr: `await film.cut([${(clips.length ? clips : ['clip-1.mp4', 'clip-2.mp4']).map(q).join(', ')}], ${opts({ join: join && q(join), music: music && q(music), titles: title && q(title) })})`, ...(own.length ? { choice: `put there ${own.join(', ')}` } : {}) };
  },
  'hud.objective': s => { const t = s.quote() ?? spokenIn(s.step); return t && `await hud.objective(${q(t)})`; },
  'game.notify': s => { const t = s.quote() ?? spokenIn(s.step) ?? /\b(?:remind|tell|notify) (?:me )?(?:to |that |about )?(.+)$/.exec(s.step)?.[1]; return t && `await game.notify(${q(t[0].toUpperCase() + t.slice(1))})`; },
  'game.hud': s => {
    // A clock runs inside the game: the time is worked out from the game's own timer, second by second.
    if (has(s, /\b(?:countdown|count(?:s|ing)? down|timer|stopwatch)\b/)) { const n = secondsIn(s.step) ?? numberOf(/\bfrom (\w+)\b/.exec(s.step)?.[1] ?? ''), down = !has(s, /\bstopwatch|count(?:s|ing)? up/);
      return { pre: [`const clock = async () => { let r; for (let n = 0; n <= ${n ?? 60}; n++) { r = await game.hud([String(${down ? `${n ?? 60} - n` : 'n'})], { for: 1500, size: 0.05, name: "clock" }); await sleep(1000); } return r; };`], expr: 'await clock()', ...(n ? {} : { choice: 'how long the clock runs: 60 seconds here' }) }; }
    const t = s.quote() ?? spokenIn(s.step); return t && `await game.hud([${q(t)}], { for: ${seconds(s, 15) * 1000} })`; },
  'hud.mark': s => { const m = s.object(), to = m ? (m.list ? `${m.list}[0]` : m.name) : place(s); return to && to !== 'me' && `await hud.mark(${to})`; },
  'radio.now': s => { if (has(s, /\b(?:off|no|stop|silent|mute)\b/)) return `await radio.volume(0, ${s.car().name})`; const k = /\b(rap|hip ?hop|rock|country|jazz|classical|pop|electronic|dance|reggae|latin|metal|soul|funk|news|talk)\b/.exec(s.step)?.[1]; return { pre: s.memo.seated ? [] : [`if (!(await me.vehicle())) await me.enter(${s.car().name});`], expr: `await radio.tune(${q(k ?? 'rock')})`, ...(k ? {} : { choice: 'which music: radio.stations() lists the stations with what they play' }) }; },
  'radio.volume': s => `await radio.volume(${has(s, /\b(?:down|quiet|low)/) ? 20 : has(s, /\b(?:off|mute|silent)/) ? 0 : 100}, ${s.car().name})`,
  // A song is a file of the user's; any other noise the game has itself, by the words it was asked for with.
  'sound.play': s => {
    const m = /\b(?:sounds?|noise) (?:of|like) (.+)$/.exec(s.step) ?? /\bplay (.+?)(?: (?:sound|noise)s?)?$/.exec(s.step), what = m?.[1].replace(/\s+(?:on|at|near|next to|beside|by|from|behind|in) (?:the|a|an|my|his|her|me|it|them)\b.*$/, '').replace(/^(?:the|an?|some) /, '').trim();
    if (!what || has(s, /\b(?:music|song|mp3|wav|file|track|tune)\b/)) return { expr: 'await sound.play("C:/Windows/Media/tada.wav")', choice: 'the sound: put the path of a file of the user\'s there' };
    // What it sounds from comes last: the truck in "the beep of a truck" is no truck to put it on.
    const last = s.things.at(-1), on = !/\b(?:on|from) (?:it|him|her|the|my)\b/.test(s.step) || !last ? null : /\b(?:on|from) it\b/.test(s.step) ? s.cast.last.it : ['vehicle', 'person', 'animal'].includes(last.type) ? s.cast.get(last) : null;
    return { expr: `await sound.play(${q(what)}${on && !on.list && on.name ? `, { on: ${on.name}, range: 40 }` : ''})`, choice: 'the sound: sound.find(words) lists what the game has' };
  },
  'file.read': s => ({ expr: `await file.read("C:/work/data.${/\bcsv|spreadsheet|table\b/i.test(s.step) ? 'csv' : /\bnpy|numpy\b/i.test(s.step) ? 'npy' : /\btext\b/i.test(s.step) ? 'txt' : 'json'}")`, choice: 'the data: put the path of the user\'s file there; what is done with it comes after' }),
};
// The colour as Vehicle.paint knows it: "matte purple" is purple.
const paintOf = t => { const c = colourIn(t); if (!c) return null; for (const k of [c, c.replace(/^\S+ /, ''), c.split(' ')[0]]) if (colourNamed(k)) return k; return null; };
const HEX = { red: '#FF2020', blue: '#3060FF', green: '#30D050', yellow: '#FFE030', orange: '#FF9020', pink: '#FF60B0', purple: '#A040FF', white: '#FFFFFF', black: '#000000', gold: '#FFC830' };
export { thingsIn };
// A word of the step has to speak for some calls, however near the rest of the step comes to them: "a photo of me next to a
// helicopter" enters none.
const NO_PICTURE = /^(?!.*\b(?:photo|photos|picture|pictures|photograph|screenshot|selfie|film|video|record)\b)/;
export const SPEAKS = {
  'Ped.mood': /\b(?:mood|feel|look|make|act|be|is|are|seem|get)\w*\b(?!.*\b(?:billboard|sign|says)\b)/, 'Ped.magazine': /\b(?:ammo|magazine|rounds|bullets)\b/, 'Ped.give': /\b(?:give|gives|hand|get|equip|with|arm|pull|draw|want|need|holding)\w*\b/, 'Vehicle.roof': /^(?!.*\b(?:fell|fall|off)\b).*\b(?:convertible|roof|top) ?(?:down|up|open|closed?)?\b(?!.*\b(?:fell|fall|off)\b)/,
  'me.enter': /\b(?:enter|get(?:s|ting)? (?:me )?(?:in|into|on)|hop|jump(?:s)? in|put me (?:in|on)|sit|drive|ride|board|in it|behind the wheel|take me)\b/, 'me.leave': /\b(?:out|off|leave|exit)\b/,
  'Ped.getIn': /\b(?:in|into|on|out|off|enters?|leaves?|exits?|boards?|shotgun|passenger|rides?)\b/, 'Ped.goTo': /\b(?:go(?:es)?|walk|run|come|jog|head|move|step|approach|march|over|stroll|sprint|enter|cross|climb)\w*\b/,
  'Ped.follow': /\b(?:follow|chas|(?:come|walk|go)(?:s)? (?:with|along)|tail|behind me|everywhere|accompan|around|after)\w*\b/, 'Ped.fight': /\b(?:fight|attack|kill|beat|punch|flee|run|escape|arrest|bust|chas|hit|brawl|war|slap|kick|jump)\w*\b/, 'Ped.fly': /\b(?:fl(?:y|ies|ying)|circl|hover|land|follow|take ?off|pilot|above|over|arriv|come)\w*\b/,
  'Ped.wander': /\b(?:wander|stroll|walk around|roam|around|about|normal)\b/, 'Ped.stop': /\b(?:stop|stand|still|freeze|wait)\w*\b/, 'Ped.hold': /\b(?:stay|still|freeze|frozen|stand|hold|wait|not move|stop)\w*\b/, 'Ped.calm': /\b(?:calm|friendly|relax|not (?:run|flee|panic|react)|peaceful|normal)\w*\b/,
  'Ped.knockOut': /\b(?:knock|unconscious|faint|pass(?:es)? out|out cold|sleep)\w*\b/, 'Ped.ragdoll': /\b(?:fall|falls|trip|ragdoll|collapse|stumble|slip|drop)\w*\b/, 'Ped.cower': /\b(?:cower|scared|afraid|fear|duck|terrified|panic)\w*\b/, 'Ped.climb': /\bclimb/, 'Ped.jump': /\b(?:jump|leap|hop)/, 'Ped.crouch': /\b(?:crouch|duck|sneak|low)/,
  'Ped.shoot': /\b(?:shoots?|shooting|fires?|firing|open fire|guns? down|shot (?:him|her|them|at|in))\b(?! (?:a|the|my|this|some) (?:scene|video|film|movie|clip|photo|picture|footage)\b)/, 'Ped.takeCover': /\b(?:cover|hide|hides|hiding|behind)\b/, 'Ped.handsUp': /\b(?:hands|surrender|give up|gives up)\b/, 'Ped.cuff': /\bcuff|handcuff|tie/, 'Ped.carry': /\b(?:carr|lift|pick|shoulder|put (?:him|her) down|drop)/, 'Ped.pointAt': /\bpoint/, 'Ped.armour': /\barmou?r|vest/, 'Ped.side': /\b(?:friend|enem|side|hostile|team|like|love|hate)/,
  'journey.drive': /\b(?:pick|collect|driv|rac|pull|arriv|come|cruis|park|past|by|take me|ride|bring|speed|roll)\w*\b/, 'Vehicle.repair': /\b(?:fix|repair|mend|new|broken|damage|scratch|dent)/, 'Vehicle.windowTint': /\btint|\bdark/, 'Vehicle.wheels': /\b(?:wheel|rim)/, 'Vehicle.doors': /\b(?:door|trunk|boot|hood|bonnet|lock|unlock)/, 'Vehicle.windows': /\bwindow/, 'Vehicle.horn': /\b(?:horn|honk|beep)/, 'Vehicle.dirt': /\b(?:dirt|clean|wash|mud|filthy|dust)/, 'Vehicle.roof': /\b(?:roof|top)\b/, 'Vehicle.fuel': /\b(?:fuel|gas|tank|petrol)/, 'Vehicle.tow': /\b(?:tow|pull|hook|hang|trailer|drag|lift)/, 'Vehicle.trunk': /\b(?:trunk|boot)\b/,
  'Entity.push': /\b(?:push|launch|fling|throw|fly|flying|air|boost|shove|kick|sky|speed|jump|send|punch|hurl|shoot)/, 'Entity.delete': /\b(?:delete|remove|despawn|gone|get rid|disappear|clear|vanish|away|take)/, 'Entity.gravity': /\b(?:gravity|float|levitat|weightless)/, 'Entity.attachTo': /\b(?:attach|strap|tie|glue|stick|put|mount|hang|fix|on)\b/, 'place.on': /\b(?:put|place|set|on|sit|lay|stand)\b/,
  'world.explode': /\b(?:explo|blow|bomb|detonat|boom|blast)/, 'world.fire': /\b(?:fire|burn|flame|extinguish|ablaze|torch|ignite)/, 'world.brawl': /\b(?<!to )(?:brawl|fight|riot|chaos|each other)/, 'world.slowMotion': /\b(?:slow|speed|normal|matrix|bullet time)/, 'world.clear': /^(?!.*\b(?:it|sky|weather) clear\b).*\b(?:clear|remove|empty|get rid|no|without|delete|gone|clean|stop)\b/, 'world.population': /\b(?:no|less|fewer|more|empty|busy|deserted|remove|clear|without|bijna|get rid|crowded?|full|quiet|alone)\b.*\b(?:people|traffic|crowd|street|streets|pedestrians|cars|npcs|peds|city|town)\b|\b(?:people|traffic|streets?|city)\b.*\b(?:empty|busy|deserted|gone|crowded|quiet)\b/, 'world.water': /\b(?:water|sea|ocean|wave|flood|tide)/, 'world.lightning': /\blightning|\bbolt/, 'world.rope': /\b(?:rope|leash|tie|chain|cable)/,
  'Door.open': /\bdoor|\bgate/, 'Door.lock': /\block/, 'Door.unlock': /\bunlock/, 'game.pause': /\bpause|\bfreeze the game/, 'game.save': /\bsav/, 'game.daySpeed': /\b(?:keep|freeze|stay|stop|hold|still|forever|always|lock|move|faster|speed|moving|race|lapse)\w*\b/, 'game.snapshot': /\b(?:snapshot|restore|remember|back)\b/,
  'law.setWanted': /\b(?:star|wanted|heat|cops|police)/, 'law.ignorePlayer': /\b(?:ignore|alone|blind|not (?:chase|arrest|react)|leave me|cops|police)/, 'law.dispatch': /\b(?:call|send|dispatch|report|911|backup)/, 'law.patrol': /\b(?:cop|police|patrol|sheriff)/, 'me.heal': /\b(?:heal|health|hp|patch)/,
  'shot': /\b(?:photo|photos|picture|pictures|photograph|screenshot|snapshot|selfie|portrait|headshot|shot|pic|show me|snap)\b/, 'cam.orbit': /\b(?:orbit|circl|around|drone|spin)/, 'cam.push': /\b(?:push|zoom|dolly|close|toward|pull|closeup)/, 'cam.flyover': /\b(?:fly|drone|above|aerial|over|helicopter)/, 'cam.view': /\b(?:person|view|pov)/, 'cam.focus': /\b(?:focus|blur|bokeh|depth|sharp)/, 'cam.behind': /\bbehind/,
  'capture.clip': /\b(?:film|record|video|clip|capture|footage|movie)/, 'radio.now': /\b(?:radio|station|music|song|tune|play)/, 'radio.volume': /\b(?:volume|loud|quiet|down|mute|up|off)/, 'sound.play': /\b(?:sound|play|noise|music|song)/, 'file.read': /^\s*(?:read|open|load|import)\b/, 'story.pass / leave / fail / skip / retry / restart': /\b(?:skip|pass|mission|retry|restart|leave)/, 'spawn.bodyguard': /\b(?:bodyguard|protect|guard|crew|backup)/, 'spawn.vehicle': NO_PICTURE, 'spawn.ped': NO_PICTURE, 'spawn.model': NO_PICTURE, 'spawn.peds': NO_PICTURE, 'prefab.ramp': /\bramp/,
  'hud.mark': /\b(?:mark|map|gps|pin|blip|waypoint|route)/, 'anim.pair': /\b(?:hand|hug|kiss|embrace|greet|high five|shake)/, 'looks.save': /\b(?:save|keep|remember)/, 'looks.put': /\b(?:back|again|old|earlier|before|saved)/, 'wardrobe.wear': /\b(?:wear|dress|put|suit|shirt|hat|jacket|clothes|outfit|cloth|shoes|change|give|glasses|trousers|jeans|hair|beard|coat|mask|tie|boots|sneakers|shorts|cap)/,
  'me.become': /\b(?:play as|become|be|turn me|switch|as a|into)\b/, 'me.switchTo': /\b(?:jason|lucia)\b/,
};
