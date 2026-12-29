// What an agent made in the game goes on when the agent, its server or its chat is gone (mcp/resident/, docs/resident.md): with
// the real addon in the simulator, real MCP servers, and each of them killed in turn. The simulator cannot load the plugins again:
// tools/check/check-resident.mjs shows that in the game.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { agent, alive, built, game, until } from './resident-kit.mjs';

let G, sim, Stays, stays;
const only = { skip: built ? false : 'the simulator is not built' };
before(async () => { if (!built) return; G = await game('life'); sim = await G.start(); ({ Stays } = await import('../../mcp/resident/client.mjs')); stays = new Stays(sim.bridge); });
after(async () => { await sim?.stop().catch(() => {}); G?.clean(); });

const MISSION = `const p = await me.pos(); const at = x => [p[0] + x, p[1], p[2]];
  return await mission.play({ title: 'Stay Here', people: { Marta: { model: 'a_f_x_aa_activewear_casual_mixed_mid_00', at: at(20) } }, stages: [{ id: 'choose', objective: 'Decide', goal: { choose: { Go: 'wait', No: 'end' } } }, { id: 'wait', objective: 'Wait', goal: { wait: 2 }, ending: 'Done.' }] }, { stay: true })`;

test('two agents that ask at the same moment get one resident, and each sees what the other made', only, async () => {
  const [a, b] = await Promise.all([agent('first-agent'), agent('second-agent')]);
  const rule = name => `return await game.every(200, [["GET_GAME_TIMER"]], { stay: true, name: "${name}" })`;
  await Promise.all([a.run(rule('one')), b.run(rule('two'))]);
  const list = await a.tool('routines');
  assert.match(list.text, /one: stays in the game, a rule by first-agent/); assert.match(list.text, /two: stays in the game, a rule by second-agent/);
  const [i, j] = [await stays.ask('info'), await new Stays(sim.bridge).ask('info')]; assert.equal(i.pid, j.pid);
  assert.equal(i.game, sim.bridge.hello.pid);
  // Killed with everything below them, as a client does it.
  await Promise.all([a.kill(), b.kill()]);
  const was = (await stays.list()).find(r => r.name === 'one').ticks;
  await until('the rule runs on', async () => (await stays.list()).find(r => r.name === 'one').ticks > was + 5);
  assert.ok(alive(i.pid));
});

test('a mission is played on after its server was killed, and another agent sees, answers and finds it done', only, async () => {
  const a = await agent('maker'); assert.match(await a.run(MISSION), /"stage":\s*"choose"/); await a.kill();
  const b = await agent('finder');
  const told = await b.run('return await mission.status("Stay Here")');
  assert.match(told, /without an agent goes on in this game: "Stay Here", and 2 rules|"Stay Here", 2 rules/); assert.match(told, /"state":\s*"playing"/);
  assert.match(await b.run('const s = await mission.status("Stay Here"); return [await s.cast.Marta.exists(), s.stays]'), /\[\s*true,\s*true\s*\]/);
  assert.match((await b.tool('routines')).text, /Stay Here: stays in the game, a mission by maker[\s\S]*"stage":"choose"[\s\S]*"ped":1/);
  const twice = await b.tool('run', { code: MISSION }); assert.ok(!twice.ok && /by maker/.test(twice.text), twice.text);
  await b.run('return await mission.answer("Stay Here", "Go")');
  assert.match(await b.run('return (await mission.wait("Stay Here", { seconds: 20 })).state'), /passed/);
  assert.match(await b.run('return (await world.find({ tag: "mission" })).length'), /=> 0/);
  await until('it is over for the resident too', async () => (await stays.list()).find(r => r.name === 'Stay Here').state === 'finished');
  await b.kill();
});

test('a resident that is killed: its rules end by themselves, the next agent is told, and starts them anew', only, async () => {
  const { pid } = await stays.ask('info'), job = async () => (await sim.bridge.request('job.list', { name: 'one' })).jobs[0];
  process.kill(pid); await until('its end', () => !alive(pid));
  const left = (await job()).left_ms; assert.ok(left > 0 && left <= 120000, `the game holds it ${left} ms more`);
  const rows = await stays.list(); assert.deepEqual(rows.map(r => [r.name, r.state]).sort(), [['one', 'lost'], ['two', 'lost']]);
  const b = await agent('repairer');
  assert.match((await b.tool('routines')).text, /one: lost/);
  await b.run('return await routines.again("one")');
  assert.deepEqual((await stays.list()).map(r => [r.name, r.state]).sort(), [['one', 'running'], ['two', 'lost']]);
  assert.match((await b.tool('routines', { stop: 'two' })).text, /two: stopped/);
  await b.kill();
});

test('when the game ends the resident ends, and in the next game nothing begins again without the player\'s yes', only, async () => {
  await stays.keep({ kind: 'script', name: 'waiter', spec: { code: 'while (true) await sleep(500)' } });
  await stays.keep({ kind: 'rule', name: 'about a car', spec: { steps: [], every: 100 }, again: false, why: 'it names a car' });
  const { pid } = await stays.ask('info'), key = `${sim.bridge.hello.pid}-${sim.bridge.hello.started}`;
  sim.kill(); await until('the resident ends with its game', () => !alive(pid), 10000);
  const file = path.join(process.env.AUTEUR_DATA, 'stays', `${key}.json`), kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(kept.ended); assert.deepEqual(kept.things.map(t => t.name).sort(), ['about a car', 'one', 'waiter']);
  await sim.stop().catch(() => {});

  sim = await G.start(); stays = new Stays(sim.bridge);
  const a = await agent('later');
  const quiet = await a.run('return (await routines.list()).map(r => [r.name, r.state])');
  assert.match(quiet, /"waiter",\s*"saved"/); assert.doesNotMatch(quiet, /NOTE: without/); assert.equal(await stays.reach(), false, 'nothing was started');
  // The yes, and another first contact with this game.
  await a.run('return await setup.prefer({ stays: "every game" })'); await a.kill();
  const b = await agent('after the yes'); await b.run('return (await me.pos()).length');
  const back = await until('they begin again', async () => { const r = await stays.list(); return r.filter(x => x.state === 'running').length === 2 && r; });
  assert.deepEqual(back.map(r => r.name).sort(), ['one', 'waiter'], 'what is about a car of the last game does not');
  assert.match((await b.tool('routines', { stop: 'all' })).text, /one: stopped[\s\S]*waiter: stopped|waiter: stopped[\s\S]*one: stopped/);
  await b.run('return await setup.prefer({ stays: null })'); await b.kill();
});
