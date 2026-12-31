// Missions of your own: data in, a mission in the game out. The plan, its rules and the walk through all its branches are in
// ../mission_plan.mjs; here is the world that runner plays in: people and cars, looks at them, objectives, marks, checkpoints.
import { tidy } from '../check_tidy.mjs';
import { planMission, rehearse, runMission, distance, GOALS, FAILS, ORDERS } from '../mission_plan.mjs';

const SPAWN_M = 180, SEES_M = 35, SEES_DEG = 60;
const EXAMPLE = `const p = await me.pos(); const at = (x, y) => [p[0] + x, p[1] + y, p[2]]; const m = { title: "The Handover", people: { Marta: { model: "a_f_x_aa_activewear_casual_mixed_mid_00", at: at(6, 0) } }, stages: [{ objective: "Talk to Marta", goal: { talk: "Marta" }, after: ["Marta: Walk to the corner. Quickly."] }, { objective: "Get to the corner", goal: { reach: at(25, 0) }, fail: { timeS: 60 }, checkpoint: true }] }; return await mission.check(m)`;
export const api = [
  { name: 'mission.play', sig: 'mission.play(data, { begin = "now" | "marker", stay = false } = {})', returns: '{ name, title, stages, state: "playing" | "waiting", stage, objective }', changes: 'the world, as the mission says',
    tags: ['make a mission', 'own mission', 'custom mission', 'create a mission', 'write a quest', 'new mission', 'heist of my own', 'mission maker', 'objectives', 'checkpoint', 'stages', 'escort mission', 'time limit', 'stealth mission', 'tutorial'],
    summary: 'Play a mission of your own, written as data. It runs in the background and goes on when this script ends; mission.status(name) tells how it stands, mission.stop(name) ends it. stay: true: it is played on when this chat and the agent are closed, and any later session finds it by its name. '
      + 'data: { title, start: place, people: { boss: { model, at, heading, side: "friend" | "enemy", weapon, in: "van", seat, voice, from: "stage id" } }, cars: { van: { model, at, heading } }, things: { bag: { model, at } }, stages: [...], retry: "checkpoint" | "start" | "none", tries = 5, reward: dollars, ending: "text", failed: "text" }. '
      + `A stage: { id, objective: "text", goal, fail, say: ["boss: line before"], after: ["boss: line after"], checkpoint: true, orders: [{ who: "boss", ${ORDERS.map(o => o === 'goTo' ? 'goTo: place' : o).join(' | ')}: "me" }], cue: "rain", next: "stage id" | "end", else: "stage to go on with when it fails, in place of a retry", reward, ending }. `
      + `goal is one of ${Object.values(GOALS).map(v => v.slice(v.indexOf('{'))).join(', ')}. fail: ${Object.entries(FAILS).map(([k, v]) => `${k} (${v})`).join(', ')}; the player's death, and losing whoever the goal is about, always fail. `
      + 'People, cars and things are put there when the player is near, and taken away at the end. The reward is real money in the save. It is walked through by mission.check first and refused with every problem named when it does not hold together. begin: "marker" waits with a mark on the map until the player comes to start.',
    example: `${EXAMPLE.replace('return await mission.check(m)', 'const r = await mission.play(m); await sleep(3000); const s = await mission.status(r.name); await mission.stop(r.name); return s')}` },
  { name: 'mission.check', sig: 'await mission.check(data)', returns: '{ ok, problems, stages, paths: [{ stages, choices?, fails?, outcome, reward }], state }',
    tags: ['test a mission', 'walk through a mission', 'validate a mission', 'mission branches', 'dry run', 'rehearse a mission'],
    summary: 'Walk through a mission of your own before anybody plays it, without touching the world: every answer of every choice, every way each stage can fail, and the retry after it, with the same rules the game is played by. problems names what is wrong and where. It does not see whether a place can be reached on foot or whether a model exists.',
    example: EXAMPLE },
  { name: 'mission.status', sig: 'mission.status(name)  |  mission.list()  |  mission.wait(name, { for: name, seconds = 60 })', returns: '{ name, state: "playing" | "waiting" | "passed" | "failed" | "stopped" | "broken", stage, objective, tries, passed: [stage ids], failures: [{ stage, by, text }], choices, reward, cast: { name: Entity }, secondsLeft, seenNow: { name: whether they see the player } }',
    tags: ['how far is the mission', 'mission progress', 'mission state', 'did the player finish', 'current objective'],
    summary: 'How a mission of your own stands: its stage and objective, how many tries, what was passed, what failed and why, and the people and cars in it as entities. mission.wait waits for its end or for one stage. For the game\'s own story: story.running().',
    example: 'const all = await mission.list(); return all.map(m => [m.name, m.state, m.stage])' },
  { name: 'mission.stop', sig: 'mission.stop(name)  |  mission.answer(name, answer)', returns: '{ name, state, removed }', changes: 'ends the mission, takes its people and cars away',
    tags: ['end my mission', 'abort the mission', 'cancel the mission', 'remove the mission', 'answer for the player'],
    summary: 'End a mission of your own: its people, cars, marks and texts go away (a car the player sits in stays), and there is no reward. mission.answer gives the answer to a choice in the player\'s place.',
    example: 'for (const m of await mission.list()) if (m.state === "playing") await mission.stop(m.name); return await mission.list()' },
];

export function install(ctx) {
  const { E, GtaError, calls, call1, sleep, point, Ped, Vehicle, Entity, me, globals } = ctx;
  const all = E.ownMissions ??= new Map();
  const find = name => { const m = all.get(String(name ?? '')) || (name === undefined && all.size === 1 ? [...all.values()][0] : null); if (!m) throw new GtaError(`There is no mission "${name}". There are: ${[...all.keys()].join(', ') || 'none; mission.play(data) starts one'}.`); return m; };
  // One that stays in the game is played by the resident program (mcp/resident/), in a language thread of its own: there it is asked.
  // What comes back is plain, so its people and cars are made entities of this script again.
  const live_ = m => !!m && ['playing', 'waiting', 'starting'].includes(m.run.state);
  const elsewhere = async name => { if (!E.stays || process.env.AUTEUR_STAYS) return null; const rows = (await E.stays.list()).filter(r => r.kind === 'mission' && r.state !== 'saved' && r.state !== 'lost'); return rows.find(r => r.name === String(name ?? '')) ?? (name === undefined && !all.size && rows.length === 1 ? rows[0] : null); };
  const there = async (name, call, ...args) => {
    if (live_(all.get(String(name ?? '')))) return null;
    let r = await elsewhere(name), got; if (!r) return null;
    const ended = () => r.state !== 'running' && { got: { name: r.name, state: r.result?.value?.state ?? (r.state === 'off' ? 'broken' : r.state), ...(r.result?.value ?? {}), cast: {}, stays: true, ...(r.error ? { error: r.error } : {}) } };
    if (ended()) return ended();
    try { got = await E.stays.ask('run', { name: r.name, code: `return await mission.${call}(${[r.name, ...args].map(a => JSON.stringify(a)).join(', ')})`, timeoutMs: 60000 }); }
    // It may end between the two questions: then how it ended is the answer.
    catch (e) { r = await elsewhere(r.name) ?? r; if (ended()) return ended(); throw e; }
    if (got?.cast) got.cast = Object.fromEntries(await Promise.all(Object.entries(got.cast).map(async ([n, e]) => [n, await globals.entity(e.handle ?? Object.values(e).find(v => /^0x/.test(v))).catch(() => null)])));
    return { got: { ...got, stays: true } };
  };
  // The mission's routine is a script of its own: whoever asks gets the people and cars as entities of their script.
  const KIND = { people: Ped, cars: Vehicle, things: Entity }, own = (m, n, e) => { const K = KIND[m.plan.cast[n].group]; return K && !(e instanceof K) ? new K(e.handle) : e; };
  const whereTo = m => { const g = m.fixed.stages.find(x => x.id === m.run.stage)?.goal; return g?.reach ?? g?.to ?? null; };
  const show = m => { const st = m.plan.stages.find(s => s.id === m.run.stage), left = m.left; return { name: m.name, title: m.plan.title, state: m.run.state, stage: m.run.stage ?? null, objective: m.run.state === 'playing' ? st?.objective ?? null : null, tries: m.run.tries ?? 0, passed: [...(m.run.passed || [])], failures: [...(m.run.failures || [])], choices: [...(m.run.choices || [])], reward: m.run.reward ?? null, ...(left !== undefined && m.run.state === 'playing' ? { secondsLeft: left } : {}), ...(m.run.state === 'playing' ? { goalAt: whereTo(m), ...(Object.keys(m.look?.seen || {}).length ? { seenNow: m.look.seen } : {}) } : {}), cast: Object.fromEntries([...m.cast].map(([n, e]) => [n, own(m, n, e)])), ...(m.notes.length ? { notes: m.notes.slice(-8) } : {}), ...(m.run.error ? { error: m.run.error } : {}) }; };
  const quiet = async (m, what, f) => { try { return await f(); } catch (e) { if (m.stopping) return null; m.notes.push(`${what}: ${e.message}`.slice(0, 240)); return null; } };

  // The game as the world a mission is played in (what each does: runMission in ../mission_plan.mjs).
  function gameWorld(m) {
    const { plan } = m, due = new Set(), gone = new Set(), marks = []; let orders = [], shown = null, lastS = 0, leader = 0, asking = null, objective = null, timer = false;
    const at = c => m.places.get(c);
    const unmark = async () => { for (const x of marks.splice(0)) await quiet(m, 'mark', () => globals.hud.unmark(x)); };
    const clearText = async () => { if (shown) await quiet(m, 'objective', () => globals.hud.clear(shown)); shown = null; if (timer) await quiet(m, 'time', () => globals.game.stopJob(`mission time ${m.name}`)); timer = false; m.left = undefined; };
    const put = async (name, spot = {}) => {
      const c = plan.cast[name], pos = spot.pos || at(c), heading = spot.heading ?? c.heading ?? 0;
      const e = c.group === 'cars' ? await globals.spawn.vehicle(c.model, { at: pos, heading, inside: false, keepPrevious: true }) : c.group === 'things' ? await globals.spawn.model(c.model, { at: pos, heading }) : await globals.spawn.ped(c.model, { at: pos, heading });
      m.cast.set(name, e); due.delete(name);
      await quiet(m, name, () => e.tag('mission', `mission:${m.name}`));
      if (c.group === 'people') {
        if (c.health) await quiet(m, `${name}: health`, () => e.setHealth(c.health));
        if (c.side) await quiet(m, `${name}: side`, () => e.side(c.side));
        if (c.weapon) await quiet(m, `${name}: weapon`, () => e.give(c.weapon));
        if (c.in && m.cast.has(c.in) && !spot.pos) await quiet(m, `${name}: seat`, () => e.getIn(m.cast.get(c.in), { seat: c.seat ?? 'driver', pace: 'warp' }).catch(() => call1('SET_PED_INTO_VEHICLE', e, m.cast.get(c.in), c.seat === 'passenger' ? 0 : -1)));
      }
      return e;
    };
    // Somebody the mission needs and who can't be put there would leave the player waiting for ever: then it ends and says who.
    const bring = async (name, spot) => { for (let i = 1; ; i++) try { return await put(name, spot); } catch (e) { if (i === 3) throw new GtaError(`"${name}" can't be put there, so the mission can't be played: ${e.message}`); await sleep(400); } };
    // Who is due comes when the player is near enough for the ground to be there. Cars first: somebody may sit in them.
    const tend = async pos => { for (const name of [...due].sort((a, b) => (plan.cast[a].group === 'cars' ? 0 : 1) - (plan.cast[b].group === 'cars' ? 0 : 1))) { const c = plan.cast[name]; if (distance(pos, at(c)) < SPAWN_M && (!c.in || m.cast.has(c.in) || gone.has(c.in))) await bring(name); } };
    const call = stage => { for (const c of Object.values(plan.cast)) if (c.from === stage.id && !m.cast.has(c.name) && !gone.has(c.name)) due.add(c.name); };
    const order = async () => {
      const left = [];
      for (const o of orders) {
        const who = m.cast.get(o.who), verb = ORDERS.find(v => o[v] !== undefined), to = o[verb] === 'me' || o[verb] === true ? me : m.cast.get(o[verb]);
        if (gone.has(o.who)) continue;
        if (!who || (typeof o[verb] === 'string' && plan.cast[o[verb]] && !to)) { left.push(o); continue; }
        await quiet(m, `${o.who}: ${verb}`, () => verb === 'goTo' ? who.goTo(to || m.places.get(o), { pace: o.pace ?? 'walk', wait: false }) : verb === 'follow' ? who.follow(to) : verb === 'handsUp' ? who.handsUp() : verb === 'stop' ? who.stop() : who[verb](to));
      }
      orders = left;
    };
    const remove = async names => { let n = 0; for (const name of names) { const e = m.cast.get(name); if (!e) continue; const r = await quiet(m, name, () => e.delete({ force: true })); if (r?.deleted) n++; m.cast.delete(name); } return n; };
    const world = {
      stopped: () => !!m.stopping,
      async keep(stage) {
        call(stage);  // whoever comes with this stage belongs to its checkpoint, or they would be missing after a retry
        const f = await world.look(stage), cast = {};
        for (const [name, e] of m.cast) if (f.cast[name]?.there && !f.cast[name].dead && !f.cast[name].gone) cast[name] = { pos: f.cast[name].pos, heading: await e.heading() };
        const kept = { pos: f.me.pos, heading: await me.heading(), in: f.me.in, cast, due: [...due], gone: [...gone] };
        m.first ??= kept;
        return kept;
      },
      async back(kept, why) {
        if (kept === 'start') kept = m.first;
        await unmark(); await clearText(); asking = null; m.choice = null;
        await quiet(m, 'text', () => globals.hud.tip(`${why.text}. Again.`, { seconds: 4 }));
        // Dead, the player is brought back by the game first; only then can they be put somewhere.
        for (let i = 0; i < 90 && !m.stopping && (await call1('IS_ENTITY_DEAD', me)); i++) await sleep(1000);
        if (why.by === 'died') await sleep(3000);
        await quiet(m, 'police', () => globals.law.clear());
        await remove([...m.cast.keys()]);
        due.clear(); gone.clear(); kept.due.forEach(n => due.add(n)); kept.gone.forEach(n => gone.add(n));
        await quiet(m, 'player', () => me.teleport(kept.pos, { exact: true })); await quiet(m, 'health', () => me.heal());
        for (const name of Object.keys(kept.cast).sort((a, b) => (plan.cast[a].group === 'cars' ? 0 : 1) - (plan.cast[b].group === 'cars' ? 0 : 1))) await bring(name, kept.cast[name]);
        if (kept.in && m.cast.has(kept.in)) await quiet(m, 'player', () => call1('SET_PED_INTO_VEHICLE', me, m.cast.get(kept.in), -1));
      },
      async begin(stage, { fresh }) {
        if (fresh) call(stage);
        await tend(await me.pos());
        orders = [...stage.orders]; leader = 0;
        await order(); m.begun = true;
        if (stage.cue && fresh) m.cues.push(await quiet(m, 'cue', () => globals.cue.play(stage.cue)));
        const g = stage.goal, names = [].concat(g.enter ?? g.defeat ?? g.follow ?? g.protect ?? g.talk ?? g.take ?? []), spot = stage.mark === false ? null : stage.mark ? m.places.get(stage) : g.reach ?? g.to ?? null;
        if (spot) marks.push(await quiet(m, 'mark', () => globals.hud.mark(spot)));
        else if (stage.mark !== false) for (const n of names) if (at(plan.cast[n])) marks.push(await quiet(m, 'mark', () => globals.hud.mark(m.cast.get(n) || at(plan.cast[n]))));
        for (let i = marks.length; i--;) if (!marks[i]) marks.splice(i, 1);
        objective = stage.objective; lastS = 0;
      },
      async say(lines) {
        for (const l of lines) {
          if (m.stopping) return;
          const who = l.who && m.cast.get(l.who), voice = who && plan.cast[l.who].voice;
          await quiet(m, 'line', () => globals.hud.subtitle(l.who ? `${l.who}: ${l.text}` : l.text, { seconds: l.seconds }));
          if (voice) await quiet(m, 'voice', () => who.say(l.text, { voice, wait: false }));
          await sleep(l.seconds * 1000);
        }
      },
      // Everything a stage asks about, read in one frame.
      async look(stage) {
        const names = [...m.cast.keys()], sees = stage.fail.seenBy.filter(n => m.cast.has(n));
        const got = await calls([{ name: 'GET_GAME_TIMER', args: [] }, { name: 'GET_ENTITY_COORDS', args: [me, false] }, { name: 'IS_ENTITY_DEAD', args: [me] }, { name: 'GET_PLAYER_WANTED_LEVEL', args: [me] }, { name: 'GET_VEHICLE_PED_IS_USING', args: [me, false] },
          ...names.flatMap(n => [{ name: 'DOES_ENTITY_EXIST', args: [m.cast.get(n)] }, { name: 'IS_ENTITY_DEAD', args: [m.cast.get(n)] }, { name: 'GET_ENTITY_COORDS', args: [m.cast.get(n), false] }]),
          ...sees.flatMap(n => [{ name: 'HAS_ENTITY_CLEAR_LOS_TO_ENTITY', args: [m.cast.get(n), me, true, false] }, { name: 'GET_ENTITY_HEADING', args: [m.cast.get(n)] }])]);
        const p = got[1], car = got[4]?.handle ? String(got[4].handle).toLowerCase() : null, xyz = v => Array.isArray(v) ? v : [v.x, v.y, v.z];
        const f = { t: Number(got[0]), me: { pos: xyz(p), dead: !!got[2], stars: Number(got[3]) || 0, in: null }, cast: {}, seen: {}, choice: m.choice ?? null };
        for (const n of Object.keys(plan.cast)) f.cast[n] = { there: false, dead: false, gone: gone.has(n), pos: null };
        names.forEach((n, i) => { const there = !!got[5 + i * 3]; f.cast[n] = { there, dead: there && !!got[6 + i * 3], gone: !there, pos: there ? xyz(got[7 + i * 3]) : null }; if (car && String(m.cast.get(n).handle).toLowerCase() === car) f.me.in = n; });
        sees.forEach((n, i) => {
          const j = 5 + names.length * 3 + i * 2, c = f.cast[n]; if (!c.pos || c.dead) return;
          // 0 is north, counter-clockwise; the native itself says it in radians.
          const h = Number(got[j + 1]), dx = f.me.pos[0] - c.pos[0], dy = f.me.pos[1] - c.pos[1], d = Math.hypot(dx, dy) || 1, ahead = (-Math.sin(h) * dx + Math.cos(h) * dy) / d;
          f.seen[n] = !!got[j] && d < SEES_M && (ahead > Math.cos(SEES_DEG * Math.PI / 180) || d < 2);
        });
        for (const [n, c] of Object.entries(f.cast)) if (c.dead || c.gone) gone.add(n);
        // Somebody killed earlier stays so for the rest of the mission, also when the game has taken the body away.
        for (const n of gone) if (f.cast[n] && !m.cast.has(n)) f.cast[n].gone = true;
        m.look = f;
        return f;
      },
      async tick(stage, f, mem) {
        const s = (f.t - mem.t0) / 1000;
        if (due.size) { await tend(f.me.pos); }
        if (orders.length) await order();
        if (stage.kind === 'follow' && m.cast.has(stage.goal.follow) && (!leader || f.t - leader > 12000)) { leader = f.t; await quiet(m, stage.goal.follow, () => m.cast.get(stage.goal.follow).goTo(stage.goal.to, { pace: stage.goal.pace, wait: false })); }
        if (stage.kind === 'choose' && !asking && !m.choice) { const a = asking = globals.hud.ask(Object.keys(stage.goal.choose), { seconds: 20 }).then(r => { if (asking === a && r.choice) m.choice = r.choice; }, () => {}).finally(() => { if (asking === a) asking = null; }); }
        const total = stage.fail.timeS ?? (stage.kind === 'protect' ? stage.goal.seconds : null);
        if (total) { m.left = Math.max(0, Math.ceil(total - s)); if (Math.floor(s) !== lastS || !timer) { lastS = Math.floor(s); timer = true; await quiet(m, 'time', () => globals.game.hud([`${Math.floor(m.left / 60)}:${String(m.left % 60).padStart(2, '0')}`], { for: 2500, name: `mission time ${m.name}` })); } }
        // The objective stands as long as the stage: asked again when the game had one of its own up, or took it down.
        if (objective && (!shown || f.t - shown.since > 25000)) { const r = await quiet(m, 'objective', () => globals.hud.objective(objective, { seconds: 30 })); if (r) shown = { ...r, since: f.t }; }
        await sleep(150);
      },
      async done(stage, { failed } = {}) { await unmark(); await clearText(); asking = null; m.choice = null;  // here and not when a stage begins: an answer may be given at once
        if (!failed && stage.kind === 'take') { await remove([stage.goal.take]); gone.delete(stage.goal.take); } },
      async end({ outcome, text, reward }) {
        const stopped = m.stopping; m.stopping = false;  // what follows cleans up, and has to run
        await unmark(); await clearText();
        for (const c of m.cues) if (c?.token) await quiet(m, 'cue', () => globals.cue.undo(c.token));
        const keepCar = m.look?.me.in; if (keepCar && m.cast.has(keepCar)) m.cast.delete(keepCar);
        m.removed = await remove([...m.cast.keys()]);
        if (text) await quiet(m, 'text', () => globals.hud.tip(text, { seconds: 6 }));
        if (outcome === 'passed' && reward) { const r = await quiet(m, 'reward', () => globals.story.addMoney(reward)); m.run.paid = r?.state === 'verified'; }
        m.stopping = stopped;
      },
    };
    return world;
  }
  // The body of the routine: it lives as long as the mission.
  async function live(name) {
    const m = find(name);
    try {
      if (m.begin === 'marker') {
        m.run.state = 'waiting';
        const spot = m.places.get(m.plan), mark = await globals.hud.mark(spot);
        while (!m.stopping && distance(await me.pos(), spot) > 6) await sleep(500);
        await globals.hud.unmark(mark);
      } else if (m.plan.start !== null && distance(await me.pos(), m.places.get(m.plan)) > 15) await me.teleport(m.places.get(m.plan));
      await runMission(m.fixed, gameWorld(m), m.run);
    } catch (e) { m.run.state = 'broken'; m.run.error = e.message; m.stopping = true; for (const e2 of m.cast.values()) await e2.delete({ force: true }).catch(() => {}); m.cast.clear(); }
    const { cast, ...said } = show(m);
    return said;
  }

  const looked = async (data, call) => {
    const { plan, problems } = planMission(data);
    const walked = problems.length ? { paths: [], problems: [], loops: [] } : await rehearse(plan);
    // A model nobody has would only show when the mission starts.
    for (const [kind, list] of [['ped', data?.people], ['vehicle', data?.cars]]) for (const [who, x] of Object.entries(list && typeof list === 'object' ? list : {}))
      if (typeof x?.model === 'string') await E.resolve?.(kind, x.model).catch(e => problems.push(`${who}: ${e.message}`));
    return { plan, problems: [...problems, ...walked.problems], paths: walked.paths, ...(walked.cut ? { cut: 'there are more ways through it than were walked' } : {}), call };
  };
  const mission = {
    async check(data) { const r = await looked(data, 'mission.check'); return { ok: !r.problems.length, problems: r.problems, stages: r.plan?.stages.map(s => ({ id: s.id, goal: s.kind, objective: s.objective })) || [], paths: r.paths, ...(r.cut ? { cut: r.cut } : {}), state: r.problems.length ? 'failed' : 'verified' }; },
    async play(data, { begin = 'now', stay = false, replace, ...more } = {}) {
      if (Object.keys(more).length || !['now', 'marker'].includes(begin)) throw new GtaError(`mission.play(data, { begin: "now" | "marker", stay }): it does not take ${Object.keys(more).join(', ') || `begin: "${begin}"`}.`);
      const { plan, problems } = await looked(data, 'mission.play');
      if (problems.length) throw new GtaError(`mission.play: this mission does not hold together, so nothing was started. ${problems.map((p, i) => `(${i + 1}) ${p}`).join('  ')}`);
      if (begin === 'marker' && plan.start === null) throw new GtaError('mission.play: begin: "marker" needs start in the mission: the place where it is waiting.');
      const other = [...all.values()].find(m => m.run.state === 'playing' || (m.run.state === 'waiting' && m.name === plan.name));
      if (other) throw new GtaError(`mission.play: "${other.name}" is ${other.run.state}. mission.stop("${other.name}") ends it.`);
      const kept = E.stays && !process.env.AUTEUR_STAYS ? (await E.stays.list()).find(r => r.kind === 'mission' && r.state === 'running' && !(replace && r.name === plan.name)) : null;
      if (kept) throw new GtaError(`mission.play: "${kept.name}" is being played and stays in the game (by ${kept.by}). mission.stop("${kept.name}") ends it.`);
      const now = await globals.story.running().catch(() => null);
      if (now?.inProgress) throw new GtaError(`mission.play: the game's own mission "${now.mission.title || now.mission.name}" is running. Play it out, or story.leave({ confirm: true }).`);
      // Every place is looked up now: a name nobody knows is said before anything happens.
      const places = new Map(), spot = async v => { const p = await point(v); return Array.isArray(p) ? p : [p.x, p.y, p.z]; };
      if (plan.start !== null) places.set(plan, await spot(plan.start));
      for (const c of Object.values(plan.cast)) places.set(c, await spot(c.at ?? plan.cast[c.in].at));
      const stages = [];
      for (const s of plan.stages) {
        const f = { ...s, goal: { ...s.goal } };
        if (s.goal.reach) f.goal.reach = await spot(s.goal.reach);
        if (s.goal.to) f.goal.to = await spot(s.goal.to);
        if (s.mark) places.set(f, await spot(s.mark));
        for (const o of s.orders) if (o.goTo && !plan.cast[o.goTo]) places.set(o, await spot(o.goTo));
        stages.push(f);
      }
      if (stay) return await E.stays.keep({ kind: 'mission', name: plan.name, spec: { data, options: { begin } }, replace }).catch(e => { throw new GtaError(`mission.play: ${e.message}`); });
      const m = { name: plan.name, plan, fixed: { ...plan, stages }, places, begin, cast: new Map(), notes: [], cues: [], run: { state: 'starting', stage: null }, stopping: false };
      all.set(plan.name, m);
      E.start(`mission ${plan.name}`, `return await mission.live(${JSON.stringify(plan.name)})`, { timeoutMs: process.env.AUTEUR_STAYS ? 20 * 86400000 : 4 * 3600000 });
      for (let i = 0; i < 100 && !m.begun && !['waiting', 'broken', 'stopped'].includes(m.run.state); i++) await sleep(250);
      if (m.run.state === 'broken') throw new GtaError(`mission.play: ${m.run.error}`);
      return { name: plan.name, title: plan.title, stages: plan.stages.length, ...((({ state, stage, objective }) => ({ state, stage, objective }))(show(m))) };
    },
    async status(name) { return (await there(name, 'status'))?.got ?? show(find(name)); },
    async list() {
      const own = [...all.values()].map(m => { const { cast, ...r } = show(m); return r; });
      const rows = E.stays && !process.env.AUTEUR_STAYS ? (await E.stays.list()).filter(r => r.kind === 'mission' && !['saved', 'lost'].includes(r.state)) : [];
      return [...own, ...rows.map(r => ({ name: r.name, title: r.name, ...(r.mission ?? r.result?.value ?? { state: r.state }), stays: true, by: r.by, since: r.since, ...(r.error ? { error: r.error } : {}) }))];
    },
    async wait(name, { for: what = 'end', seconds = 60 } = {}) {
      if (!live_(all.get(String(name ?? ''))) && await elsewhere(name)) {
        for (const end = Date.now() + seconds * 1000; ; await sleep(1000)) { const r = await mission.status(name); if (!['playing', 'waiting', 'starting'].includes(r.state) || (what !== 'end' && r.stage === what)) return r; if (Date.now() > end) return { ...r, timedOut: true }; }
      }
      const m = find(name); if (what !== 'end' && !m.plan.stages.some(s => s.id === what)) throw new GtaError(`mission.wait: "${name}" has no stage "${what}". Stages: ${m.plan.stages.map(s => s.id).join(', ')}, or "end".`);
      for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) if (!['playing', 'waiting', 'starting'].includes(m.run.state) || (what !== 'end' && m.run.stage === what)) return show(m);
      return { ...show(m), timedOut: true };
    },
    async answer(name, answer) {
      const far = await there(name, 'answer', answer); if (far) return far.got;
      const m = find(name), s = m.plan.stages.find(x => x.id === m.run.stage);
      if (m.run.state !== 'playing' || s?.kind !== 'choose') throw new GtaError(`mission.answer: "${m.name}" is not asking anything now.`);
      if (!s.goal.choose[answer]) throw new GtaError(`mission.answer: the answers are ${Object.keys(s.goal.choose).join(', ')}.`);
      m.choice = answer; return { name: m.name, answer, state: 'dispatched' };
    },
    async stop(name) {
      const far = live_(all.get(String(name ?? ''))) ? null : await elsewhere(name);
      if (far) { const r = await E.stays.ask('stop', { name: far.name }); return { name: r.name, state: r.state, removed: r.removed, ...(r.left ? { left: r.left } : {}), stays: true }; }
      const m = find(name); if (!['playing', 'waiting', 'starting'].includes(m.run.state)) return { name: m.name, state: m.run.state, removed: 0 };
      m.stopping = true; m.run.reward = null;
      for (let i = 0; i < 100 && ['playing', 'waiting', 'starting'].includes(m.run.state); i++) await sleep(150);
      for (let i = 0; i < 40 && m.removed === undefined && m.run.state === 'stopped'; i++) await sleep(150);
      // The routine was ended from outside: what the mission had put there goes all the same.
      let removed = m.removed ?? 0;
      if (m.removed === undefined) { E.stop(`mission ${m.name}`); for (const e of m.cast.values()) if ((await e.delete({ force: true }).catch(() => null))?.deleted) removed++; m.cast.clear(); m.run.state = 'stopped'; }
      return { name: m.name, state: m.run.state, removed };
    },
    live,
  };
  return { globals: { mission } };
}

export const checks = [
  { name: 'a mission of your own is walked through on every branch before it plays, and one that does not hold together is refused by name', in: ['sim', 'game'], code: `
      const at = [0, 0, 5], data = { title: 'Walked', people: { Ada: { model: 'a_f_x_aa_activewear_casual_mixed_mid_00', at } }, stages: [{ id: 'talk', goal: { talk: 'Ada' } }, { id: 'ask', goal: { choose: { Yes: 'run', No: 'end' } } }, { id: 'run', goal: { reach: [50, 0, 5] }, fail: { timeS: 20 } }] };
      const c = await mission.check(data); log(c);
      await expect('it holds together', c.ok && c.state === 'verified' && !c.problems.length);
      await expect('both answers were walked', ['Yes', 'No'].every(a => c.paths.some(p => p.choices?.includes(a))));
      await expect('the time that runs out was walked, and the retry after it passes', c.paths.some(p => p.fails === 'run: timeS' && p.outcome === 'passed'));
      data.stages[2].next = 'nowhere'; const bad = await mission.check(data); let said = 'it started'; try { await mission.play(data); } catch (e) { said = e.message; } log(said);
      await expect('the wrong stage is named, and nothing was started', !bad.ok && /no stage "nowhere"/.test(said) && !(await mission.list()).some(m => m.name === 'Walked'));
      return true` },
  // The check is the player: it walks, shoots and drives, stands still once so that the time runs out, and reads the mission's own account.
  { name: 'game: a mission of five stages is played to its end: a stage fails when its time is up, is tried again from the checkpoint, and the rest is won', in: ['game'], changes: true, timeoutS: 240, waits: 'half a second between two looks at the mission while the check plays it', code: tidy(`
      if ((await story.status()).savesHeldForS < 600) await story.holdSaves(600);
      // The drive needs a road: the people stand beside it, the van is on it and goes along it.
      await me.teleport([-2548.4, -3213.3]); let road = await until(async () => { const r = await world.street(me, { lineM: 120 }); return r.line?.length > 1 && r; }, { timeout: 20000, soft: true });
      await expect('the check stands at a street it can follow', !!road?.line); await me.teleport(road.line[0]); await world.clear({ radius: 120, kinds: ['vehicles', 'peds'] }); await world.population({ traffic: 0 }).catch(e => log('traffic:', e.message));
      const line = road.line, p = await me.pos(), flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), along = m => { let left = m; for (let i = 1; i < line.length; i++) { const d = flat(line[i - 1], line[i]); if (d >= left) return line[i - 1].map((v, k) => v + (line[i][k] - v) * left / d); left -= d; } return line.at(-1); }, body = 'a_m_x_aa_activewear_casual_mixed_mid_00'; log('road:', road.line.length, flat(line[0], line.at(-1)));
      const way = Math.atan2(-(along(20)[0] - line[0][0]), along(20)[1] - line[0][1]) * 180 / Math.PI;
      const before = (await story.status()).money.wallet;
      const r = await mission.play({ title: 'Last Delivery', start: p, reward: 400, ending: 'The van is home.', tries: 4,
        people: { Marta: { model: 'a_f_x_aa_activewear_casual_mixed_mid_00', at: along(9) }, guard: { model: body, at: along(24), health: 120, from: 'guard' } }, cars: { van: { model: 'burrito', at: along(16), heading: way, from: 'van' } },
        stages: [{ id: 'meet', objective: 'Talk to Marta', goal: { talk: 'Marta' }, after: ['Marta: Somebody is watching the van.'] }, { id: 'guard', objective: 'Take out the guard', goal: { defeat: 'guard' }, fail: { dies: 'Marta' }, checkpoint: true },
          { id: 'run', objective: 'Get back in time', goal: { reach: p, withinM: 4 }, fail: { timeS: 14 }, checkpoint: true }, { id: 'van', objective: 'Get in the van', goal: { enter: 'van' } }, { id: 'drive', objective: 'Bring the van to the yard', goal: { bring: 'van', to: line.at(-1), withinM: 12 }, fail: { timeS: 60 }, checkpoint: true }] });
      // Asked for again in every round: the way back to a checkpoint ends whatever the player was doing.
      const walk = async (to, speed) => { await native.call('TASK_GO_TO_COORD_ANY_MEANS', me, to, speed, 'none', false, 0x00104083, -1); for (const end = Date.now() + 2500; Date.now() < end && flat(await me.pos(), to) > 1.5; ) await sleep(200); };
      let s = await mission.status(r.name), clock = false; const seen = new Set();
      try {
        for (const end = Date.now() + 170000; s.state === 'playing' && Date.now() < end; s = await mission.status(r.name)) {
          seen.add(s.stage); if (s.secondsLeft) clock = true;
          await (s.stage === 'meet' && s.cast.Marta ? walk(await s.cast.Marta.pos(), 2) : s.stage === 'guard' && s.cast.guard ? me.give('pistol').then(() => me.shoot(s.cast.guard, { shots: 4 })) : s.stage === 'run' && s.tries > 1 ? walk(s.goalAt, 3) : s.stage === 'van' && s.cast.van ? me.enter(s.cast.van) : s.stage === 'drive' && s.cast.van ? me.drive(s.cast.van, { to: s.goalAt, speedKmh: 40 }).then(() => until(async () => (await mission.status(r.name)).stage !== 'drive', { timeout: 5000 }).catch(() => {})) : sleep(400)).catch(e => { log(s.stage, e.message); return sleep(500); });
        }
        await sleep(1500); s = await mission.status(r.name); log(s, [...seen]);
        await expect('all five stages were played, in order', s.state === 'passed' && s.passed.join() === 'meet,guard,run,van,drive');
        await expect('the timed stage failed once because the time was up, with its clock running, and was tried again', s.failures.length === 1 && s.failures[0].stage === 'run' && s.failures[0].by === 'timeS' && s.tries === 2 && clock);
        await expect('the reward was paid', (await story.status()).money.wallet === before + 400);
        await expect('Marta and the guard are gone; the van the player sits in stays', !(await world.find({ tag: 'mission' })).some(e => e.kind === 'ped'));
      } finally { await world.population(null).catch(() => {}); await mission.stop(r.name).catch(() => {}); await story.addMoney(-((await story.status()).money.wallet - before)).catch(() => {}); if (await me.vehicle()) await me.leave().catch(() => {}); await world.clear({ radius: 100, kinds: ['vehicles'] }).catch(() => {}); }
      return true`) },
  { name: 'game: a mission of your own is stopped half way, one answers a question, and one where somebody sees the player is lost', in: ['game'], changes: true, timeoutS: 90, waits: 'five seconds in which nobody notices the player: that nothing happens can only be watched', code: tidy(`
      await me.goto('Boone Speedway'); await world.clear({ radius: 60, kinds: ['vehicles', 'peds'] });
      const q = await me.pos(), watch = heading => ({ title: heading === 90 ? 'Seen' : 'Unseen', retry: 'none', people: { lookout: { model: 'a_m_x_aa_activewear_casual_mixed_mid_00', at: [q[0] + 8, q[1], q[2]], heading } }, stages: [{ id: 'past', objective: 'Do not be seen', goal: { reach: [q[0] + 60, q[1], q[2]] }, fail: { seenBy: 'lookout', noticeS: 1 } }] });
      await mission.play(watch(90)); const seen = await mission.wait('Seen', { seconds: 15 }); log(seen);
      await expect('looked at by somebody, the mission is lost', seen.state === 'failed' && seen.failures[0]?.by === 'seenBy');
      await mission.play(watch(270)); await sleep(5000); const quiet = await mission.status('Unseen'), stop = await mission.stop('Unseen'); log(quiet, stop);
      await expect('behind their back it goes on', quiet.state === 'playing' && !quiet.failures.length);
      await expect('stopped, nobody of it is left', stop.state === 'stopped' && stop.removed === 1 && !(await world.find({ tag: 'mission' })).length);
      await mission.play({ title: 'Ask', stages: [{ id: 'q', objective: 'Decide', goal: { choose: { Yes: 'end', No: 'end' } } }] }); await mission.wait('Ask', { for: 'q', seconds: 5 }); await sleep(800); await mission.answer('Ask', 'No');
      const a = await mission.wait('Ask', { seconds: 8 }); await expect('the answer ended it', a.state === 'passed' && a.choices.join() === 'No');
      return true`) },
];
