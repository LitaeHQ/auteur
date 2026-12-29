// Requests that one call takes whole: a mission as data for mission.play, a performance of one person for anim.compose. Each step
// becomes a stage or a step of that description. What a step does not say (where, how many) is put in and named in `unsure`.
import { isNew, metresIn, moneyIn, numberOf, secondsIn, spokenIn, thingsIn } from './read.mjs';
import { ideas, stepsOf } from '../../knowledge/everyday.mjs';

const q = JSON.stringify, cap = t => (t ? t[0].toUpperCase() + t.slice(1) : t);
const ASKS = /\b(?:make|create|build|design|write|set up|give|play|want|do|script|invent|come up with|start)\b.*\b(?:mission|quest|heist|job|side ?quest)\b|\b(?:mission|quest|heist)\b (?:where|in which|that|with|:)/;
const OLD = /\b(?:skip|restart|retry|replay|pass|fail|leave|quit|next|current|this|last|story|which|what|how many)\b(?: \w+)? (?:mission|missions|quest|heist)\b/;

export function missionOf(goal, { cast }) {
  const g = goal.toLowerCase().trim(); if (!ASKS.test(g) || OLD.test(g) || /\b(?:save|before|after|during) (?:\w+ ){0,3}?(?:the|this|that|my) (?:\w+ )?(?:mission|heist|quest)\b/.test(g)) return null;
  const tail = g.replace(/^.*?\b(?:mission|quest|heist|job)\b\s*(?:for me)?\s*(?:where|in which|that|with|:|,)?\s*/, ''), people = new Map(), cars = new Map(), things = new Map(), stages = [], unsure = [], before = [];
  const reward = /\b(?:reward|pays?|earn|get|for)\b/.test(g) ? moneyIn(g.replace(/.*\b(?:reward|pays?|earn|get|for)\b/, '')) : null;
  let far = 0, side = 0;
  const put = (kind, n, extra = {}) => {
    const group = { vehicle: cars, thing: things }[kind] ?? people, name = n.word.replace(/s$/, ''), had = [...group.keys()].filter(k => k.replace(/ \d+$/, '') === name);
    if (had.length) return had;
    const search = kind === 'vehicle' ? 'vehicle' : kind === 'thing' ? 'object' : 'ped', model = cast.word(search, n.text) ?? (kind === 'vehicle' ? 'car' : kind === 'thing' ? 'bag' : 'man'), many = Math.min(8, n.count > 1 ? n.count : n.many ? 3 : 1), names = [];
    for (let i = 0; i < many; i++) { const k = many > 1 ? `${name} ${i + 1}` : name; names.push(k); group.set(k, { model, at: `at(${20 + 6 * side++ % 24}, ${4 * (side % 4) - 6})`, ...extra }); }
    return names;
  };
  const spot = n => { const hit = n && cast.search(n.text, 'place'); if (hit?.score >= 130) return q(hit.name); const k = `goal${++far}`; before.push(`const ${k} = (await world.roadSpot({ minM: ${120 * far}, maxM: ${120 * far + 250} })).pos;`); if (n) unsure.push(`"${n.text}" is no place with a name: the script takes a point on a road; put a place or [x, y, z] in ${k}`); return k; };
  for (const raw of stepsOf(tail)) {
    const s = raw.replace(/^then /, ''), t = thingsIn(s), v = t.find(n => n.type === 'vehicle'), p = t.find(n => ['person', 'people'].includes(n.type) && !n.pronoun), it = t.find(n => n.type === 'thing' && !n.pronoun), to = t.findLast(n => n.type === 'place'), secs = secondsIn(s), stage = { objective: cap(s.replace(/^(?:i|you|we|the player|he) (?:have to |need to |must |should |can )?/, '').replace(/\bmy\b/g, 'your').replace(/\bme\b/g, 'you')) };
    const held = [...cars.keys()][0] ?? [...things.keys()][0] ?? [...people.keys()][0];
    if (/\b(?:kill|defeat|fight|take out|shoot|eliminate|beat)/.test(s)) stage.goal = { defeat: put('person', p ?? { word: 'guard', text: 'guard', count: 2 }, { side: '"enemy"', weapon: '"pistol"' }) };
    else if (/\b(?:escape|lose the|get away|evade)/.test(s)) stage.goal = { escape: true };
    else if (/\b(?:protect|defend|guard)\b/.test(s) && p) stage.goal = { protect: put('person', p)[0], seconds: secs ?? 60 };
    else if (/\b(?:follow|tail)/.test(s) && (p || v)) stage.goal = { follow: put(p ? 'person' : 'vehicle', p ?? v)[0], to: '\u0000' + spot(to) };
    else if (/\b(?:deliver|bring|take|drive|drop)\b/.test(s) && (to || /\bto\b/.test(s)) && (held || v || p || it)) { const what = v ? put('vehicle', v)[0] : it ? put('thing', it)[0] : p ? put('person', p)[0] : held; stage.goal = { bring: what, to: '\u0000' + spot(to) }; }
    else if (/\b(?:steal|get in|enter|hop in|drive|hijack|take)\b/.test(s) && v) stage.goal = { enter: put('vehicle', v)[0] };
    else if (/\b(?:steal|pick up|grab|take|get|find|collect|rob)\b/.test(s) && it) stage.goal = { take: put('thing', it)[0] };
    else if (/\b(?:meet|talk|speak|find|ask|see)\b/.test(s) && p) stage.goal = { talk: put('person', p)[0] };
    else if (/\b(?:survive|wait|hold out)\b/.test(s)) stage.goal = { wait: secs ?? 60 };
    else if (/\b(?:go|drive|run|reach|get to|race|arrive|walk|swim|fly)\b/.test(s)) stage.goal = { reach: '\u0000' + spot(to) };
    else { if (ideas(s).size && !/\b(?:reward|pays?|film|dollars|time limit)\b/.test(s)) unsure.push(`"${s}" is no stage yet: a goal is one of reach, enter, defeat, bring, follow, protect, talk, take, escape, wait, choose`); continue; }
    if (secs && !stage.goal.wait && !stage.goal.protect) stage.fail = { timeS: secs };
    const said = spokenIn(s); if (said && stage.goal.talk) stage.after = [`${stage.goal.talk}: ${cap(said)}`];
    if (stages.length) stage.checkpoint = true;
    stages.push(stage);
  }
  if (!stages.length) return null;
  const code = o => q(o).replace(/"\\u0000((?:[^"\\]|\\.)*)"/g, (_, x) => JSON.parse(`"${x}"`)).replace(/"(\w+)":/g, '$1: ').replace(/,(?=\S)/g, ', '), group = (name, m) => (m.size ? [`  ${name}: { ${[...m].map(([k, v]) => `${q(k)}: { ${Object.entries({ ...v, model: q(v.model) }).map(([a, b]) => `${a}: ${b}`).join(', ')} }`).join(', ')} },`] : []);
  const lines = ['const p = await me.pos(), at = (east, north) => [p[0] + east, p[1] + north, p[2]];  // metres from the player', ...before, 'const data = {', `  title: ${q(cap(stages.at(-1).objective).slice(0, 40))},`, ...group('people', people), ...group('cars', cars), ...group('things', things), '  stages: [', ...stages.map(s => `    ${code(s)},`), '  ],', ...(reward ? [`  reward: ${reward},`] : []), '};',
    'const plan = await mission.check(data);  // walks through every way it can go, without the game', 'if (plan.problems.length) return plan.problems;', 'const m = await mission.play(data);', 'await check("the mission runs", m.state === "playing");', 'return { mission: m, status: await mission.status(m.name) };'];
  return { lines, calls: ['mission.check', 'mission.play', 'mission.status'], unsure, whole: 'mission.play' };
}

const PERFORMS = /\b(?:animation|animate|performance|choreograph\w*|act out)\b/;
export function performanceOf(goal, steps, { cast }) {
  const g = goal.toLowerCase(), body = /\bslows? down\b/.test(g) && /\bwalk/.test(g) && !/\b(?:car|time|game|film|run|talk|say|says)\b/.test(g);
  // "She walks up to me, slows down, stops and waves": one body that never comes to rest between two calls.
  if (!PERFORMS.test(g) && !body || /\b(?:find|list|which|stop|what)\b/.test(g)) return null;
  const list = [], over = [], unsure = []; let who = null;
  for (const raw of steps) {
    const s = raw.toLowerCase().replace(/^then /, ''), n = thingsIn(s).find(x => ['person', 'jason', 'lucia', 'me'].includes(x.type) && (!x.prep || x.prep === 'of')); if (n && !who || n?.type === 'me' && !who) who = n;
    const pace = /\bslow/.test(s) ? 'slow' : /\bfast|\bquick/.test(s) ? 'fast' : null, had = list.length;
    if (/\bwalk|\bstroll|\bstep/.test(s)) list.push(`{ walk: ${metresIn(s) ?? 5}${pace ? `, pace: "${pace}"` : ''} }`);
    if (/\bslows? down/.test(s)) list.push('{ walk: 1.5, pace: "slow" }');
    if (/\bturn/.test(s)) list.push(`{ turn: "${/\bleft/.test(s) ? 'left' : /\bright/.test(s) ? 'right' : 'around'}" }`);
    if (/\b(?:sit|sits|sitting)\b/.test(s)) { list.push('{ sit: (await world.activity()).free[0], seconds: 4 }'); unsure.push(`"${s}": it is the nearest free seat; world.activity().free lists them`); }
    if (/\bwav/.test(s)) { if (!list.length || had === list.length) list.push('{ stand: 3 }'); over.push(`{ step: ${list.length - 1}, at: 0.3, seconds: 2.2, bones: { rightUpperArm: { 0: [0, 0, 0], 0.4: [0, -80, 0], 1.3: [0, -80, 0], 1.7: [0, 0, 0] } } }`); }
    if (/\b(?:stand|wait|pause|stop)/.test(s) && had === list.length) list.push(`{ stand: ${secondsIn(s) ?? 2} }`);
    if (had === list.length && !PERFORMS.test(s)) return null;
  }
  if (list.length < 2) return null;
  const made = who?.type === 'person' && (isNew(who) || who.pronoun) ? who : null, name = made ? cast.name(made.pronoun ? (/^(?:she|her)$/.test(made.word) ? 'woman' : 'man') : made.word) : null, lines = [], toMe = /\b(?:up to|to|towards?|over to) me\b/.test(g);
  if (made?.pronoun) unsure.push(`nobody is named: the script makes a ${name}; for somebody who is there: who: await me.lookingAt({ kind: "ped" })`);
  if (name) lines.push(`const ${name} = await spawn.ped(${q(made.pronoun ? name : cast.word('ped', who.text) ?? 'man')}, { at: await me.spot({ ahead: ${toMe ? 8 : 4} }), ${toMe ? 'facing: me, ' : ''}hold: true });`);
  lines.push('const r = await anim.compose({', `  who: ${name ?? 'me'},`, `  steps: [${list.join(', ')}],`, ...(over.length ? [`  over: [${over.join(', ')}],`] : []), '});', 'await r.play();', `await check("the performance was played", async () => (await ${name ?? 'me'}.distance(r.end.pos)) < 2);`, 'return { seconds: r.seconds, end: r.end };');
  return { lines, calls: [...(name ? ['spawn.ped'] : []), 'anim.compose'], unsure, whole: 'anim.compose' };
}
