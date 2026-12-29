// Missions of your own: the rules a mission is checked by, the walk through its branches, and the real module playing whole
// missions in a small made-up world with somebody in it who acts as the player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planMission, rehearse } from '../../mcp/lang/mission_plan.mjs';
import { install } from '../../mcp/lang/modules/missions.mjs';

const at = (x, y = 0) => [x, y, 5];
const boatRun = () => ({ title: 'The Boat Run', start: at(0), reward: 500, ending: 'Paid', people: { Marta: { model: 'x', at: at(10) }, guard: { model: 'y', at: at(80), weapon: 'pistol', side: 'enemy' } }, cars: { van: { model: 'z', at: at(60) } }, stages: [
  { id: 'meet', objective: 'Talk to Marta', goal: { talk: 'Marta' }, after: ['Marta: The van is behind the pier.'] },
  { id: 'guard', objective: 'Take out the guard', goal: { defeat: 'guard' }, checkpoint: true, orders: [{ who: 'guard', fight: 'me' }], fail: { dies: 'Marta' } },
  { id: 'van', objective: 'Get in the van', goal: { enter: 'van' }, checkpoint: true },
  { id: 'drive', objective: 'Bring the van to the yard', goal: { bring: 'van', to: at(300) }, fail: { timeS: 60 }, checkpoint: true },
  { id: 'pay', objective: 'What about the money?', goal: { choose: { Keep: 'end', Share: 'share' } } },
  { id: 'share', goal: { wait: 2 }, reward: 250 }] });

test('every branch, every way to fail and the retry after it is walked', async () => {
  const { plan, problems } = planMission(boatRun()); assert.deepEqual(problems, []);
  const r = await rehearse(plan);
  assert.deepEqual(r.problems, []); assert.deepEqual(r.unreached, []);
  assert.deepEqual(r.paths.filter(p => !p.fails).map(p => p.reward).sort(), [250, 500]);
  const fails = r.paths.filter(p => p.fails).map(p => p.fails);
  for (const way of ['meet: dies Marta', 'guard: died', 'guard: dies Marta', 'van: dies van', 'drive: timeS', 'drive: dies van']) assert.ok(fails.includes(way), way);
});
test('what does not hold together is named, with what would be right', async () => {
  const said = d => planMission({ title: 'x', ...d }).problems.join('\n');
  assert.match(said({}), /at least one stage/);
  assert.match(said({ stages: [{ goal: { reach: at(1), speed: 3 }, next: 'nowhere' }] }), /"speed" is not known here[\s\S]*no stage "nowhere"/);
  assert.match(said({ stages: [{ goal: { defeat: 'ghost' } }] }), /no "ghost"/);
  assert.match(said({ stages: [{ goal: { fly: true } }] }), /goal has to say one of/);
  assert.match(said({ people: { a: { model: 'x', at: [1, 2] } }, stages: [{ goal: { talk: 'a' } }] }), /height included/);
  const stuck = planMission({ title: 'x', stages: [{ id: 'a', goal: { wait: 1 }, next: 'b' }, { id: 'b', goal: { wait: 1 }, next: 'a' }] });
  assert.match((await rehearse(stuck.plan)).problems.join(), /no way through/);
  const alone = planMission({ title: 'x', stages: [{ id: 'a', goal: { wait: 1 }, next: 'end' }, { id: 'b', goal: { wait: 1 } }] });
  assert.match((await rehearse(alone.plan)).problems.join(), /"b" is never reached/);
});

// A made-up game: a clock that sleep moves, things with a place, and `act`, which is asked before every look what the player does.
function game(act) {
  let now = 1000, n = 0; const things = new Map(), told = [], marks = new Set();
  const w = { me: { pos: at(500), dead: false, stars: 0, in: null }, told, marks, things, paid: 0, sees: false, get now() { return now; } };
  const sleep = ms => { now += ms; return new Promise(r => setImmediate(r)); };
  const make = (model, { at: pos, heading = 0 }) => { if (model === 'missing') throw Error('no such model'); const e = { handle: `0x${(++n).toString(16)}:0x1`, model, at: [...pos], h: heading, dead: false, orders: [], tag: async () => e, setHealth: async () => {}, side: async () => {}, give: async () => {}, heading: async () => e.h, fight: async t => { e.orders.push(['fight', t]); }, goTo: async (to) => { e.to = to; }, follow: async () => {}, flee: async () => {}, stop: async () => {}, handsUp: async () => {}, getIn: async c => { e.in = c; }, say: async () => {}, delete: async () => ({ deleted: things.delete(e.handle) }) }; things.set(e.handle, e); return e; };
  const me = { isMe: true, pos: async () => w.me.pos, heading: async () => 0, heal: async () => {}, teleport: async p => { w.me.pos = [...p]; w.me.in = null; } };
  const natives = { GET_GAME_TIMER: () => now, GET_PLAYER_WANTED_LEVEL: () => w.me.stars, GET_VEHICLE_PED_IS_USING: () => w.me.in, IS_ENTITY_DEAD: e => e.isMe ? w.me.dead : e.dead, DOES_ENTITY_EXIST: e => things.has(e.handle), GET_ENTITY_COORDS: e => e.isMe ? w.me.pos : e.at, HAS_ENTITY_CLEAR_LOS_TO_ENTITY: () => w.sees, GET_ENTITY_HEADING: e => e.h * Math.PI / 180,
    SET_PED_INTO_VEHICLE: (e, car) => { if (e.isMe) { w.me.in = car; w.me.pos = car.at; } } };
  const call1 = async (name, ...a) => natives[name](...a);
  class GtaError extends Error {}
  const E = { start: (name, code) => { w.done = mission.live(/live\((".*")\)/.exec(code)[1].replace(/^"|"$/g, '')); }, stop: () => {} };
  const globals = {
    spawn: { ped: async (m, o) => make(m, o), vehicle: async (m, o) => make(m, o), model: async (m, o) => make(m, o) },
    hud: { mark: async x => { marks.add(x); return x; }, unmark: async x => { marks.delete(x); }, objective: async t => { told.push(['objective', t]); return { t }; }, clear: async () => {}, tip: async t => { told.push(['tip', t]); }, subtitle: async t => { told.push(['line', t]); }, ask: async () => ({ choice: null }) },
    game: { hud: async l => { told.push(['time', l[0]]); }, stopJob: async () => {} }, law: { clear: async () => { w.me.stars = 0; } }, cue: { play: async () => ({ token: 1 }), undo: async () => {} },
    story: { running: async () => ({ inProgress: false }), addMoney: async v => { w.paid += v; return { state: 'verified' }; } },
  };
  const calls = async list => { w.look = (w.look || 0) + 1; if (list[0].name === 'GET_GAME_TIMER') { for (const e of things.values()) if (e.to) { const d = Math.hypot(e.to[0] - e.at[0], e.to[1] - e.at[1]); if (d > 1) e.at = e.at.map((v, i) => i < 2 ? v + (e.to[i] - v) / d : v); } const m = [...E.ownMissions.values()].at(-1); await act(w, m.run.stage, m); } return list.map(c => natives[c.name](...c.args)); };
  const { mission } = install({ E, GtaError, calls, call1, sleep, point: async p => p, handleOf: e => e.handle, me, globals, log: () => {} }).globals;
  return { w, mission };
}
const go = (w, to) => { w.me.pos = [...to]; if (w.me.in) w.me.in.at = [...to]; };

test('six stages are played to the end: a failure goes back to the checkpoint, the clock runs out once, the answer is taken', async t => {
  let late = 0;
  const { w, mission } = game((w, stage, m) => {
    const c = n => m.cast.get(n);
    if (stage === 'meet' && c('Marta')) go(w, c('Marta').at);
    if (stage === 'guard' && c('guard')) { if (m.run.tries === 1) { w.me.dead = true; } else { w.me.dead = false; c('guard').dead = true; } }
    if (stage === 'van' && c('van')) { go(w, c('van').at); w.me.in = c('van'); }
    if (stage === 'drive') { if (m.run.tries === 2) late++; else go(w, at(300)); }
    if (stage === 'pay') m.choice = 'Share';
  });
  // The game brings a dead player back by itself.
  const life = setInterval(() => { w.me.dead = false; }, 5); t.after(() => clearInterval(life));
  const r = await mission.play(boatRun()); assert.equal(r.stages, 6);
  const end = await mission.wait(r.name, { seconds: 30 }); await w.done;
  assert.equal(end.state, 'passed', JSON.stringify(end)); assert.deepEqual(end.passed, ['meet', 'guard', 'van', 'drive', 'pay', 'share']);
  assert.deepEqual((await mission.status(r.name)).failures.map(f => `${f.stage} ${f.by}`), ['guard died', 'drive timeS']); assert.ok(late > 100);
  assert.equal(w.paid, 250); assert.equal(w.marks.size, 0); assert.ok(w.told.some(([k, t]) => k === 'time' && t === '0:01'));
  assert.ok(w.told.some(([k, t]) => k === 'line' && t.startsWith('Marta:')));
  // The car the player sits in stays; everybody else is gone.
  assert.deepEqual([...w.things.values()].map(e => e.model), ['z']);
});
test('staying unseen: being seen for a moment is nothing, being seen for longer fails, and with no retry the mission is over', async () => {
  const data = { title: 'Quiet', retry: 'none', people: { lookout: { model: 'x', at: at(20), heading: 90 } }, stages: [{ id: 'past', goal: { reach: at(200) }, fail: { seenBy: 'lookout', noticeS: 1.5 } }] };
  const play = async forMs => { let t0 = null; const { w, mission } = game((w, stage, m) => { if (!m.cast.has('lookout')) return go(w, at(30)); t0 ??= w.now; go(w, at(30)); w.sees = w.now - t0 < forMs; if (w.now - t0 > 5000) go(w, at(200)); }); w.me.pos = at(30); const r = await mission.play(data); const e = await mission.wait(r.name, { seconds: 20 }); await w.done; return [e.state, (await mission.status(r.name)).failures.map(f => f.by)]; };
  // Heading 90 looks to the west; the player stands to the east, so they are not seen at all.
  assert.deepEqual(await play(9000), ['passed', []]);
  data.people.lookout.heading = 270;
  assert.deepEqual(await play(600), ['passed', []]);
  assert.deepEqual(await play(9000), ['failed', ['seenBy']]);
});
test('following: they walk there, falling behind fails it, and the retry goes on from the checkpoint', async () => {
  let behind = true;
  const { w, mission } = game((w, stage, m) => { const r = m.cast.get('runner'); if (!r) return; if (m.run.tries > 1) behind = false; go(w, behind ? at(400) : r.at); });
  w.me.pos = at(0);
  const r = await mission.play({ title: 'Tail', people: { runner: { model: 'x', at: at(5) } }, stages: [{ id: 'tail', goal: { follow: 'runner', to: at(60), loseM: 50 } }] }), e = await mission.wait(r.name, { seconds: 20 }); await w.done;
  assert.equal(e.state, 'passed'); assert.deepEqual((await mission.status(r.name)).failures.map(f => f.by), ['lost']);
});
test('a mission is stopped with everything it put there, pays nothing, and only one plays at a time', async () => {
  const { w, mission } = game(() => {}); w.me.pos = at(0);
  const r = await mission.play(boatRun()); await mission.wait(r.name, { for: 'meet', seconds: 5 });
  await assert.rejects(mission.play({ ...boatRun(), title: 'Another' }), /"The Boat Run" is playing/);
  await assert.rejects(mission.answer(r.name, 'Keep'), /not asking/);
  assert.deepEqual((await mission.list()).map(m => m.name), ['The Boat Run']);
  const s = await mission.stop(r.name); assert.equal(s.state, 'stopped'); assert.equal(w.things.size, 0); assert.equal(w.paid, 0); assert.equal(w.marks.size, 0);
});
test('an answer given for the player counts, and a mission that does not hold together never starts', async () => {
  const { w, mission } = game(() => {}); w.me.pos = at(0);
  const data = { title: 'Ask', stages: [{ id: 'q', goal: { choose: { Yes: 'end', No: 'end' } } }] };
  const r = await mission.play(data); await mission.wait(r.name, { for: 'q', seconds: 5 });
  await mission.answer(r.name, 'No'); assert.deepEqual((await mission.wait(r.name, { seconds: 5 })).choices, ['No']); await w.done;
  await assert.rejects(mission.play({ title: 'Bad', stages: [{ goal: { enter: 'van' } }] }), /nothing was started[\s\S]*no "van"/);
  assert.equal((await mission.check(boatRun())).ok, true); assert.equal((await mission.check({ stages: [] })).state, 'failed');
});
test('somebody who cannot be put there ends the mission at once, by name, and leaves nobody behind', async () => {
  const { w, mission } = game(() => {}); w.me.pos = at(0);
  await assert.rejects(mission.play({ title: 'No one', people: { ghost: { model: 'missing', at: at(9) } }, cars: { van: { model: 'z', at: at(6) } }, stages: [{ goal: { talk: 'ghost' } }] }), /"ghost" can't be put there[\s\S]*no such model/);
  assert.equal((await mission.list())[0].state, 'broken'); assert.equal(w.things.size, 0); assert.equal(w.marks.size, 0);
});
