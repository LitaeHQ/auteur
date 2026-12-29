// A mission as data, without the game: what a mission may say, whether it holds together, how it runs, and a rehearsal that
// walks every branch of it. The runner here is the one that plays the mission in the game (modules/missions.mjs gives it the
// game as its world); the rehearsal gives it a made-up world, so what was walked through is what is played.

export const GOALS = {
  reach: 'the player comes to a place: { reach: place, withinM = 6, in: a car of the mission }',
  enter: 'the player gets into a car: { enter: "van" }',
  defeat: 'everybody named is dead: { defeat: ["guard", "boss"] }',
  bring: 'a car, person or thing comes to a place: { bring: "van", to: place, withinM = 8 }',
  follow: 'somebody goes to a place and the player stays with them: { follow: "runner", to: place, loseM = 60, pace = "walk" }',
  protect: 'somebody stays alive for a time: { protect: "witness", seconds = 30 }',
  talk: 'the player comes up to somebody: { talk: "giver", withinM = 3 }',
  take: 'the player picks a thing up: { take: "bag", withinM = 2 }',
  escape: 'the police have lost the player: { escape: true }',
  wait: 'a time goes by: { wait: seconds }',
  choose: 'the player picks an answer with a button: { choose: { "Let him go": "stage id", "Take him in": "stage id" } }',
};
export const FAILS = {
  timeS: 'the time is up (seconds, shown on the screen)', dies: 'one of these people is dead or one of these cars wrecked', seenBy: 'one of these people has seen the player for noticeS seconds (1.5)',
  stars: 'the player has this many stars', leaves: 'the player goes further than this many metres from where the stage began',
};
const TOP = ['name', 'title', 'about', 'start', 'people', 'cars', 'things', 'stages', 'retry', 'tries', 'reward', 'ending', 'failed'];
const STAGE = ['id', 'objective', 'goal', 'fail', 'say', 'after', 'checkpoint', 'orders', 'mark', 'next', 'else', 'ending', 'reward', 'cue'];
const CAST = { people: ['model', 'at', 'heading', 'side', 'weapon', 'in', 'seat', 'from', 'health', 'voice'], cars: ['model', 'at', 'heading', 'from'], things: ['model', 'at', 'heading', 'from'] };
const EXTRA = { reach: ['withinM', 'in'], bring: ['to', 'withinM'], follow: ['to', 'loseM', 'pace'], protect: ['seconds'], talk: ['withinM'], take: ['withinM'] };
export const ORDERS = ['fight', 'goTo', 'follow', 'flee', 'handsUp', 'stop'];
const WITH_NOTICE = [...Object.keys(FAILS), 'noticeS'], RETRY = ['checkpoint', 'start', 'none'];

const list = v => v === undefined || v === null ? [] : [].concat(v);
const isPlace = v => (typeof v === 'string' && !!v.trim()) || (Array.isArray(v) && v.length >= 2 && v.length <= 3 && v.every(Number.isFinite));
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const positive = v => Number.isFinite(v) && v > 0;
export const goalKind = goal => Object.keys(GOALS).find(k => goal?.[k] !== undefined);

// The mission with everything filled in, and what is wrong with it. Nothing is guessed silently: a word it does not know is a problem.
export function planMission(data) {
  const problems = [], bad = (where, what) => problems.push(`${where}: ${what}`);
  if (!isObject(data)) return { plan: null, problems: ['a mission is an object: { title, stages: [{ objective, goal }] }'] };
  const unknown = (o, known, where) => { for (const k of Object.keys(o)) if (!known.includes(k)) bad(where, `"${k}" is not known here. Known: ${known.join(', ')}`); };
  unknown(data, TOP, 'mission');
  const plan = { name: String(data.name || data.title || 'mission').trim(), title: String(data.title || data.name || 'Mission').trim(), about: data.about ?? null, start: data.start ?? null, retry: data.retry ?? 'checkpoint', tries: data.tries ?? 5, reward: data.reward ?? 0, ending: data.ending ?? null, failed: data.failed ?? 'Mission failed', cast: {}, stages: [] };
  if (plan.start !== null && !isPlace(plan.start)) bad('start', 'a place name or [x, y, z]');
  if (!RETRY.includes(plan.retry)) bad('retry', `one of ${RETRY.join(', ')}`);
  if (!(Number.isInteger(plan.tries) && plan.tries >= 1)) bad('tries', 'how often it may be tried: a whole number from 1');
  const money = (v, where) => { if (!(Number.isInteger(v) && v >= 0)) bad(where, 'whole dollars, 0 or more'); };
  money(plan.reward, 'reward');

  const stages = Array.isArray(data.stages) ? data.stages : [];
  if (!stages.length) bad('stages', 'at least one stage: [{ objective: "Go to the pier", goal: { reach: [x, y, z] } }]');
  const ids = stages.map((s, i) => String(s?.id ?? `stage ${i + 1}`));
  ids.forEach((id, i) => { if (ids.indexOf(id) !== i) bad(`stage "${id}"`, 'two stages have this id'); if (id === 'end') bad('stage "end"', '"end" is the word for the end of the mission'); });
  const stageOf = (v, where) => { if (v !== 'end' && !ids.includes(v)) bad(where, `there is no stage "${v}". Stages: ${ids.join(', ')}, end`); };

  for (const group of Object.keys(CAST)) {
    if (data[group] !== undefined && !isObject(data[group])) { bad(group, 'an object by name: { boss: { model, at } }'); continue; }
    for (const [name, c] of Object.entries(data[group] || {})) {
      const where = `${group}.${name}`;
      if (!isObject(c)) { bad(where, 'an object: { model, at }'); continue; }
      if (plan.cast[name] || ['me', 'player'].includes(name)) bad(where, 'this name is taken');
      unknown(c, CAST[group], where);
      if (typeof c.model !== 'string' || !c.model.trim()) bad(where, 'model is missing');
      if (c.in === undefined && !(isPlace(c.at) && (typeof c.at === 'string' || c.at.length === 3))) bad(where, 'at is missing: a place name or [x, y, z], height included');
      if (c.in !== undefined && !isObject(data.cars?.[c.in])) bad(where, `in: there is no car "${c.in}"`);
      if (c.from !== undefined) stageOf(c.from, `${where}.from`);
      plan.cast[name] = { ...c, group, name, from: c.from ?? ids[0] };
    }
  }
  const castOf = (names, groups, where) => { for (const n of list(names)) if (!plan.cast[n] || !groups.includes(plan.cast[n].group)) bad(where, `there is no "${n}" among the ${groups.join(' or ')}. There are: ${Object.values(plan.cast).filter(c => groups.includes(c.group)).map(c => c.name).join(', ') || 'none'}`); };
  const lines = (v, where) => list(v).map(l => {
    const said = typeof l === 'string' ? (/^([^:]{1,40}):\s*(.+)$/s.exec(l) ? { who: RegExp.$1.trim(), text: RegExp.$2.trim() } : { who: null, text: l.trim() }) : { who: l?.who ?? null, text: String(l?.text ?? '').trim(), ...(l?.seconds !== undefined ? { seconds: l.seconds } : {}) };
    if (!said.text) bad(where, 'a line needs text: "boss: You are late."');
    return { ...said, seconds: positive(said.seconds) ? said.seconds : Math.min(8, Math.max(2, Math.round(said.text.length / 14 * 10) / 10)) };
  });

  stages.forEach((s, i) => {
    const id = ids[i], where = `stage "${id}"`;
    if (!isObject(s)) { bad(where, 'an object: { objective, goal }'); return; }
    unknown(s, STAGE, where);
    const goal = isObject(s.goal) ? s.goal : {}, kinds = Object.keys(GOALS).filter(k => goal[k] !== undefined), kind = kinds[0];
    if (kinds.length !== 1) bad(where, `goal has to say one of: ${Object.keys(GOALS).join(', ')}`);
    else unknown(goal, [kind, ...(EXTRA[kind] || [])], `${where}.goal`);
    if (kind === 'reach') { if (!isPlace(goal.reach)) bad(`${where}.goal.reach`, 'a place name or [x, y, z]'); if (goal.in !== undefined) castOf(goal.in, ['cars'], `${where}.goal.in`); }
    if (kind === 'enter') castOf(goal.enter, ['cars'], `${where}.goal.enter`);
    if (kind === 'defeat') { if (!list(goal.defeat).length) bad(`${where}.goal.defeat`, 'who'); castOf(goal.defeat, ['people'], `${where}.goal.defeat`); }
    if (kind === 'bring') { castOf(goal.bring, ['cars', 'people', 'things'], `${where}.goal.bring`); if (!isPlace(goal.to)) bad(`${where}.goal.to`, 'where to: a place name or [x, y, z]'); }
    if (kind === 'follow') { castOf(goal.follow, ['people'], `${where}.goal.follow`); if (!isPlace(goal.to)) bad(`${where}.goal.to`, 'where they go: a place name or [x, y, z]'); }
    if (kind === 'protect') castOf(goal.protect, ['people', 'cars'], `${where}.goal.protect`);
    if (kind === 'talk') castOf(goal.talk, ['people'], `${where}.goal.talk`);
    if (kind === 'take') castOf(goal.take, ['things'], `${where}.goal.take`);
    if (kind === 'wait' && !positive(goal.wait)) bad(`${where}.goal.wait`, 'seconds, more than 0');
    if (kind === 'choose') { const n = isObject(goal.choose) ? Object.keys(goal.choose).length : 0; if (n < 2 || n > 4) bad(`${where}.goal.choose`, 'two to four answers, each with the stage it leads to'); else for (const to of Object.values(goal.choose)) stageOf(to, `${where}.goal.choose`); }
    for (const k of ['withinM', 'loseM', 'seconds']) if (goal[k] !== undefined && !positive(goal[k])) bad(`${where}.goal.${k}`, 'a number above 0');
    const fail = isObject(s.fail) ? s.fail : {};
    if (s.fail !== undefined && !isObject(s.fail)) bad(`${where}.fail`, `an object: ${WITH_NOTICE.join(', ')}`);
    unknown(fail, WITH_NOTICE, `${where}.fail`);
    for (const k of ['timeS', 'stars', 'leaves', 'noticeS']) if (fail[k] !== undefined && !positive(fail[k])) bad(`${where}.fail.${k}`, 'a number above 0');
    castOf(fail.dies, ['people', 'cars'], `${where}.fail.dies`); castOf(fail.seenBy, ['people'], `${where}.fail.seenBy`);
    if (kind === 'defeat') for (const n of list(fail.dies)) if (list(goal.defeat).includes(n)) bad(`${where}.fail.dies`, `"${n}" has to be defeated here, so their death cannot fail it`);
    const orders = list(s.orders);
    for (const o of orders) {
      const verb = isObject(o) ? ORDERS.find(v => o[v] !== undefined) : null;
      if (!verb || !o.who) { bad(`${where}.orders`, `{ who: "name", ${ORDERS.join(' | ')}: a name, "me" or a place }`); continue; }
      unknown(o, ['who', 'pace', verb], `${where}.orders`); castOf(o.who, ['people'], `${where}.orders.who`);
      if (verb === 'goTo' ? !(plan.cast[o.goTo] || isPlace(o.goTo)) : ['fight', 'follow', 'flee'].includes(verb) && o[verb] !== 'me' && !plan.cast[o[verb]]) bad(`${where}.orders.${verb}`, `"${o[verb]}" is nobody here: a name of the cast or "me"`);
    }
    if (s.next !== undefined) { if (kind === 'choose') bad(`${where}.next`, 'the answers say where it goes on'); else stageOf(s.next, `${where}.next`); }
    if (s.else !== undefined) stageOf(s.else, `${where}.else`);
    if (s.reward !== undefined) money(s.reward, `${where}.reward`);
    if (s.mark !== undefined && s.mark !== false && !isPlace(s.mark)) bad(`${where}.mark`, 'a place name, [x, y, z] or false');
    // Losing the one a stage is about fails it, without having to say so.
    const about = { bring: goal.bring, follow: goal.follow, protect: goal.protect, talk: goal.talk, enter: goal.enter, reach: goal.in }[kind], dies = [...new Set([...list(fail.dies), ...list(about).filter(n => plan.cast[n] && plan.cast[n].group !== 'things')])];
    plan.stages.push({ id, objective: s.objective ? String(s.objective) : null, kind, goal: { ...goal, ...({ reach: { withinM: goal.withinM ?? 6 }, bring: { withinM: goal.withinM ?? 8 }, follow: { loseM: goal.loseM ?? 60, pace: goal.pace ?? 'walk', withinM: 5 }, protect: { seconds: goal.seconds ?? 30 }, talk: { withinM: goal.withinM ?? 3 }, take: { withinM: goal.withinM ?? 2 } }[kind] || {}) },
      fail: { ...fail, dies, seenBy: list(fail.seenBy), noticeS: fail.noticeS ?? 1.5 }, say: lines(s.say, `${where}.say`), after: lines(s.after, `${where}.after`), orders, checkpoint: i === 0 || !!s.checkpoint, mark: s.mark, cue: s.cue ?? null,
      next: kind === 'choose' ? null : s.next ?? ids[i + 1] ?? 'end', else: s.else ?? null, ending: s.ending ?? null, reward: s.reward ?? null });
  });
  return { plan, problems };
}

const near = (a, b, m) => !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1]) <= m && (b[2] === undefined || a[2] === undefined || Math.abs(a[2] - b[2]) <= Math.max(4, m));
export const distance = (a, b) => a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity;
const lost = c => !!c && c.there !== false && (c.dead || c.gone);

// Is the stage's goal met? f is one look at the world: { t ms, me: { pos, dead, stars, in }, cast: { name: { there, dead, gone, pos } }, seen: { name: bool }, choice }.
// mem is what the stage remembers: when it began and where.
export function goalMet(stage, f, mem) {
  const g = stage.goal, c = n => f.cast[n] || {}, s = (f.t - mem.t0) / 1000;
  switch (stage.kind) {
    case 'reach': return near(f.me.pos, g.reach, g.withinM) && (!g.in || f.me.in === g.in);
    case 'enter': return f.me.in === g.enter;
    case 'defeat': return list(g.defeat).every(n => lost(c(n)));
    case 'bring': return near(c(g.bring).pos, g.to, g.withinM);
    case 'follow': return near(c(g.follow).pos, g.to, g.withinM) && distance(f.me.pos, c(g.follow).pos) <= g.loseM;
    case 'protect': return s >= g.seconds;
    case 'talk': return near(f.me.pos, c(g.talk).pos, g.withinM);
    case 'take': return near(f.me.pos, c(g.take).pos, g.withinM);
    case 'escape': return mem.hadStars ? f.me.stars === 0 : s >= 3 && f.me.stars === 0;
    case 'wait': return s >= g.wait;
    case 'choose': return !!g.choose[f.choice];
    default: return false;
  }
}
// What ended the try, or null. Being seen and falling behind count only when they last.
export function failure(stage, f, mem) {
  const x = stage.fail, lasts = (key, on, seconds) => { if (!on) { delete mem[key]; return false; } mem[key] ??= f.t; return (f.t - mem[key]) / 1000 >= seconds; };
  if (f.me.dead) return { by: 'died', text: 'You died' };
  for (const n of x.dies) if (lost(f.cast[n])) return { by: 'dies', who: n, text: `${n} was lost` };
  if (x.timeS && (f.t - mem.t0) / 1000 >= x.timeS) return { by: 'timeS', text: 'The time is up' };
  if (x.stars && f.me.stars >= x.stars) return { by: 'stars', text: 'The police are after you' };
  if (x.leaves && distance(f.me.pos, mem.from) > x.leaves) return { by: 'leaves', text: 'You went too far away' };
  for (const n of x.seenBy) if (lasts('seen ' + n, !!f.seen?.[n] && !lost(f.cast[n]), x.noticeS)) return { by: 'seenBy', who: n, text: `${n} saw you` };
  if (stage.kind === 'follow' && lasts('behind', f.cast[stage.goal.follow]?.there !== false && distance(f.me.pos, f.cast[stage.goal.follow]?.pos) > stage.goal.loseM, 3)) return { by: 'lost', who: stage.goal.follow, text: `You lost ${stage.goal.follow}` };
  return null;
}
// The ways a stage can fail, as failure() names them.
export const waysToFail = stage => ['died', ...stage.fail.dies.map(n => `dies ${n}`), ...['timeS', 'stars', 'leaves'].filter(k => stage.fail[k]), ...stage.fail.seenBy.map(n => `seenBy ${n}`), ...(stage.kind === 'follow' ? ['lost'] : [])];

// Plays a plan in a world. The world does things and looks; what happens next is decided here and nowhere else.
//   begin(stage, { fresh })  puts people there, gives orders, shows the objective and the mark    look(stage) -> a look, as above
//   keep() -> a checkpoint   back(checkpoint, why)   say(lines)   choice(stage)   end(outcome)   tick(stage, look, mem)   stopped() -> bool
export async function runMission(plan, world, state = {}) {
  const byId = new Map(plan.stages.map(s => [s.id, s]));
  Object.assign(state, { state: 'playing', stage: plan.stages[0].id, tries: 1, failures: [], passed: [], choices: [], reward: null });
  let stage = plan.stages[0], checkpoint = null, at = stage, reward = plan.reward, ending = plan.ending;
  const stop = () => { state.state = 'stopped'; };
  for (let fresh = true; stage;) {
    if (world.stopped()) { stop(); break; }
    state.stage = stage.id;
    if (fresh && stage.checkpoint) { checkpoint = await world.keep(stage); at = stage; }
    await world.begin(stage, { fresh });
    if (fresh && stage.say.length) await world.say(stage.say, stage);
    let f = await world.look(stage), why = null;
    const mem = { t0: f.t, from: f.me.pos, hadStars: f.me.stars > 0 };
    for (;;) {
      if (world.stopped()) break;
      if (f.me.stars > 0) mem.hadStars = true;
      // A goal met on the very look that also fails it counts as met, but never by a dead player.
      if (!f.me.dead && goalMet(stage, f, mem)) break;
      why = failure(stage, f, mem);
      if (why) break;
      await world.tick(stage, f, mem);
      f = await world.look(stage);
    }
    if (world.stopped()) { stop(); break; }
    if (why) {
      state.failures.push({ stage: stage.id, ...why });
      if (stage.else && why.by !== 'died') { await world.done(stage, { failed: why }); state.passed.push(`${stage.id} (${why.by})`); stage = stage.else === 'end' ? null : byId.get(stage.else); fresh = true; continue; }
      if (plan.retry === 'none' || state.tries >= plan.tries) { state.state = 'failed'; await world.end({ outcome: 'failed', text: plan.failed, why, reward: 0 }); return state; }
      state.tries++;
      if (plan.retry === 'start') at = plan.stages[0], state.passed = [], state.choices = [];
      else { const cut = state.passed.lastIndexOf(at.id); if (cut >= 0) state.passed.length = cut; }
      await world.back(plan.retry === 'start' ? 'start' : checkpoint, why);
      stage = at; fresh = false; continue;
    }
    state.passed.push(stage.id);
    if (stage.kind === 'choose') state.choices.push(f.choice);
    if (stage.reward !== null) reward = stage.reward;
    if (stage.ending !== null) ending = stage.ending;
    await world.done(stage, {});
    if (stage.after.length) await world.say(stage.after, stage);
    const to = stage.kind === 'choose' ? stage.goal.choose[f.choice] : stage.next;
    stage = to === 'end' ? null : byId.get(to); fresh = true;
  }
  if (state.state === 'playing') { state.state = 'passed'; state.stage = null; state.reward = reward; await world.end({ outcome: 'passed', text: ending || 'Mission passed', reward }); } else await world.end({ outcome: state.state, text: null, reward: 0 });
  return state;
}

// ---- The rehearsal ----------------------------------------------------------------------------
// A made-up world in which every stage first fails in one given way or passes at once. It makes looks, never answers: whether a
// stage is met or failed is left to the same rules as in the game.
function madeUpWorld(plan, script) {
  let t = 0, tries = {}, turn = null; const said = [], places = new Map(), place = p => { if (Array.isArray(p)) return p; if (!places.has(p)) places.set(p, [5000 + places.size * 500, 5000, 10]); return places.get(p); };
  const home = name => { const c = plan.cast[name]; return place(c.at ?? plan.cast[c.in].at); };
  const fixed = s => ({ ...s, goal: { ...s.goal, ...(s.goal.reach ? { reach: place(s.goal.reach) } : {}), ...(s.goal.to ? { to: place(s.goal.to) } : {}) } });
  const plain = () => ({ t, me: { pos: [0, 0, 0], dead: false, stars: 0, in: null }, cast: Object.fromEntries(Object.keys(plan.cast).map(n => [n, { there: true, dead: false, gone: false, pos: home(n) }])), seen: {}, choice: null });
  return {
    said, fixed, stopped: () => t > 1e9, keep: async () => ({ t }), back: async () => {}, done: async () => {}, end: async () => {}, say: async l => { said.push(...l); },
    begin: async s => { tries[s.id] = (tries[s.id] || 0) + 1; turn = { n: 0, way: tries[s.id] === 1 && script.fail?.stage === s.id ? script.fail.way : null }; },
    tick: async () => { t += 1000; },
    async look(s) {
      const f = plain(), g = s.goal, first = turn.n++ === 0;
      if (g.follow) { f.cast[g.follow].pos = [20, 0, 0]; }
      if (first) return f;
      if (turn.n > 5000) throw Error(`stage "${s.id}" never ended`);
      const [by, who] = (turn.way || '').split(/ (.*)/s);
      if (by === 'died') f.me.dead = true;
      else if (by === 'dies') f.cast[who].dead = true;
      else if (by === 'stars') f.me.stars = s.fail.stars;
      else if (by === 'leaves') f.me.pos = [s.fail.leaves + 1, 0, 0];
      else if (by === 'seenBy') f.seen[who] = true;
      else if (by === 'lost') f.cast[g.follow].pos = [g.loseM * 3, 0, 0];
      else if (by === 'timeS') t += s.fail.timeS * 1000, f.t = t;
      else if (s.kind === 'reach') { f.me.pos = g.reach; f.me.in = g.in || null; }
      else if (s.kind === 'enter') f.me.in = g.enter;
      else if (s.kind === 'defeat') for (const n of list(g.defeat)) f.cast[n].dead = true;
      else if (s.kind === 'bring') f.cast[g.bring].pos = g.to;
      else if (s.kind === 'follow') f.cast[g.follow].pos = f.me.pos = g.to;
      else if (s.kind === 'talk' || s.kind === 'take') f.me.pos = f.cast[g[s.kind]].pos;
      else if (s.kind === 'choose') f.choice = script.choices[s.id] ?? Object.keys(g.choose)[0];
      return f;
    },
  };
}
// Walks every branch: each answer of each choice, and each way each stage can fail, with the retry after it.
export async function rehearse(plan, { most = 2000 } = {}) {
  const paths = [], problems = [], reached = new Set(), byId = new Map(plan.stages.map(s => [s.id, s]));
  // The routes from start to end, by choice and by "else". A loop is walked once.
  const routes = [], open = [{ id: plan.stages[0].id, choices: {}, elses: {}, been: [] }];
  while (open.length && routes.length < most) {
    const r = open.pop();
    if (r.id === 'end') { routes.push(r); continue; }
    const s = byId.get(r.id);
    if (r.been.includes(r.id)) { routes.push({ ...r, loop: r.id }); continue; }
    const been = [...r.been, r.id];
    if (s.kind === 'choose') for (const [label, to] of Object.entries(s.goal.choose)) open.push({ id: to, choices: { ...r.choices, [r.id]: label }, elses: r.elses, been });
    else open.push({ ...r, id: s.next, been });
    if (s.else) open.push({ ...r, id: s.else, been, elses: { ...r.elses, [r.id]: true } });
  }
  const loops = routes.filter(r => r.loop), whole = routes.filter(r => !r.loop);
  if (!whole.length) problems.push('no way through this mission comes to its end');
  const walk = async (route, fail) => {
    const world = madeUpWorld(plan, { choices: route.choices, fail }), fixed = { ...plan, stages: plan.stages.map(world.fixed) }, state = {};
    try { await runMission(fixed, world, state); } catch (e) { state.state = 'broken'; state.error = e.message; }
    return state;
  };
  const tried = new Set();
  for (const route of whole) {
    route.been.forEach(id => reached.add(id));
    // A route that needs a stage to fail is walked with that failure; the others clean first.
    const forced = Object.keys(route.elses)[0], start = forced ? { stage: forced, way: waysToFail(byId.get(forced)).find(w => w !== 'died') } : null;
    if (forced && !start.way) { problems.push(`stage "${forced}": else is never taken, as nothing can fail it but the player's death: give it a fail`); continue; }
    const clean = await walk(route, start);
    paths.push({ stages: clean.passed, choices: clean.choices, outcome: clean.state, reward: clean.reward });
    if (clean.state !== 'passed') problems.push(`the way ${route.been.join(' > ')} ends ${clean.state}${clean.error ? ': ' + clean.error : ''}`);
    if (forced) continue;
    for (const id of route.been) for (const way of waysToFail(byId.get(id))) {
      if (tried.has(`${id}|${way}`)) continue;
      tried.add(`${id}|${way}`);
      const f = await walk(route, { stage: id, way }), want = byId.get(id).else && way !== 'died' ? 'passed' : plan.retry === 'none' || plan.tries < 2 ? 'failed' : 'passed';
      paths.push({ stages: f.passed, fails: `${id}: ${way}`, outcome: f.state, reward: f.reward });
      if (!f.failures?.some(x => x.stage === id)) problems.push(`stage "${id}" does not fail by ${way}: its goal is met first`);
      else if (f.state !== want) problems.push(`stage "${id}" fails by ${way}, and then the mission is ${f.state}${f.error ? ': ' + f.error : ''}`);
    }
  }
  const unreached = plan.stages.map(s => s.id).filter(id => !reached.has(id));
  for (const id of unreached) problems.push(`stage "${id}" is never reached`);
  return { paths, problems, reached: [...reached], unreached, loops: loops.map(r => r.loop), cut: open.length > 0 };
}
