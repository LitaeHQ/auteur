// In a running test game: a mission, a script and a rule that stay go on when the MCP server that made them is killed, another
// server plays the mission to its end, the key ends the rest, and a reload of the plugins ends nothing. docs/resident.md
//   node tools/check/check-resident.mjs [--out file]          (AUTEUR_PIPE names the game)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Bridge } from '../../mcp/bridge.mjs';
import { Stays } from '../../mcp/resident/client.mjs';
import { agent, alive, until } from '../tests/resident-kit.mjs';

const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null, rows = [], t0 = Date.now();
const say = (ok, what, more) => { rows.push({ ok: !!ok, what, atS: Math.round((Date.now() - t0) / 100) / 10, ...(more !== undefined ? { more } : {}) }); console.log(ok ? 'passed' : 'FAILED', what, more === undefined ? '' : JSON.stringify(more).slice(0, 600)); };
const wait = ms => new Promise(r => setTimeout(r, ms)), bridge = new Bridge(); await bridge.connect();
const stays = new Stays(bridge), row = async name => (await stays.list()).find(r => r.name === name), agents = [];
const cpuMs = pid => Number(execFileSync('powershell', ['-NoProfile', '-c', `[long](Get-Process -Id ${pid}).TotalProcessorTime.TotalMilliseconds`], { windowsHide: true }).toString());
const frame = async (ms = 5000) => { const f = []; for (const end = Date.now() + ms; Date.now() < end; await wait(250)) f.push((await bridge.request('ping')).frame_ms); return f.sort((a, b) => a - b)[f.length >> 1]; };
const value = text => JSON.parse(/=> ([\s\S]*?)\n(?:Checks|The game|Not fully|\(\d)/.exec(text)[1]);
try {
  const a = await agent('maker'); agents.push(a);
  await a.run('await me.goto("Boone Speedway"); await world.clear({ radius: 60, kinds: ["vehicles", "peds"] }); return true', { timeout_s: 90 });
  const before = await frame();
  await a.run(`const p = await me.pos(); return await mission.play({ title: 'Played On', people: { Marta: { model: 'a_f_x_aa_activewear_casual_mixed_mid_00', at: [p[0] + 9, p[1], p[2]] } },
    stages: [{ id: 'talk', objective: 'Talk to Marta', goal: { talk: 'Marta' }, after: ['Marta: Walk to the line.'] }, { id: 'line', objective: 'Walk to the line', goal: { reach: [p[0] + 9, p[1] + 16, p[2]], withinM: 3 } }], ending: 'Played on.' }, { stay: true })`, { timeout_s: 60 });
  await a.tool('run', { stay: 'parked car', code: 'const p = await me.pos(); const c = await spawn.vehicle("emperor", { at: [p[0] - 10, p[1], p[2]], inside: false, keepPrevious: true }); await c.name("parked"); const m = await hud.mark(c); let n = 0; while (true) { await until(cond.dead(c), { timeout: 5000, soft: true }); log("round", ++n); }' });
  await a.run('return await game.every(500, [["GET_GAME_TIMER"]], { stay: true, name: "beat" })');
  await a.kill(); say(true, 'the server that made them is killed, with everything below it');
  const { pid } = await stays.ask('info'), c0 = cpuMs(pid), at = Date.now(), beats = (await row('beat')).ticks;
  const during = await frame(8000), i = await stays.ask('info'), cost = { memoryMB: i.memoryMB, corePct: Math.round((cpuMs(pid) - c0) / (Date.now() - at) * 1000) / 10, frameMsBefore: before, frameMsWith: during, each: (await stays.list()).map(r => [r.name, r.uses]) };
  say((await row('Played On')).mission.stage === 'talk' && (await row('beat')).ticks > beats + 5 && /round/.test(JSON.stringify((await row('parked car')).logs)), 'all three go on without it', cost);
  // Another agent finds the mission and is the player in it.
  const b = await agent('player'); agents.push(b);
  const list = (await b.tool('routines')).text; say(/Played On: stays in the game, a mission by maker/.test(list) && /parked car/.test(list), 'another agent is told what is there', list.slice(0, 900));
  const no = value(await b.run('const c = await entity("parked"); const d = await c.delete(), s = await world.clear({ radius: 40, kinds: "all" }); return { d, kept: s.keptStays, of: s.staysOf, there: await c.exists() }'));
  say(no.d.state === 'refused' && no.kept >= 2 && no.there, 'it cannot take away what they own in passing', no);
  const played = value(await b.run(`const walk = async to => { await native.call('TASK_GO_TO_COORD_ANY_MEANS', me, to, 2, 'none', false, 0x00104083, -1); await sleep(1500); };
    let s = await mission.status('Played On'); const seen = new Set();
    for (const end = Date.now() + 80000; s.state === 'playing' && Date.now() < end; s = await mission.status('Played On')) { seen.add(s.stage); await walk(s.stage === 'talk' ? await s.cast.Marta.pos() : s.goalAt); }
    await sleep(1500); return { state: s.state, passed: s.passed, seen: [...seen], left: (await world.find({ tag: 'mission' })).length }`, { timeout_s: 100 }));
  say(played.state === 'passed' && played.passed.join() === 'talk,line' && played.left === 0, 'the mission is played to its end by another agent, and its person is gone', played);
  // The plugins are loaded again: the game and its entities stay, the addon starts anew.
  await bridge.request('reload').catch(() => {}); await wait(3000);
  await until('the addon answers again', async () => bridge.connect().then(() => true, () => false), 40000);
  const back = await until('both go on after the reload', async () => { const [x, y] = [await row('beat').catch(() => null), await row('parked car').catch(() => null)]; return x?.state === 'running' && x.ticks > 3 && y?.state === 'running' && y.owns?.vehicle === 1 && [x, y]; }, 40000).catch(e => e.message);
  await wait(4000);  // a second car would come now
  const [again] = value(await b.run('return [(await world.find({ name: "parked" })).length]'));
  say(Array.isArray(back) && again === 1, 'after a reload of the plugins the rule and the script go on, with one car', Array.isArray(back) ? back.map(r => [r.name, r.state, r.owns, r.error]) : [back, await stays.list().catch(e => e.message)]);
  await bridge.request('key', { key: 8, only: 'down' });
  const ended = await until('the key ends all', async () => (await stays.list()).every(r => r.state !== 'running'), 9000).then(() => true, () => false); await bridge.request('key', { key: 8, only: 'up' });
  const left = value(await b.run('return { cars: (await world.find({ name: "parked" })).length, jobs: (await game.jobs()).filter(j => j.state === "running").map(j => j.name) }'));
  say(ended && left.cars === 0 && !left.jobs.includes('beat'), 'the key, held for three seconds, ends the rest and takes the car away', left);
  say(alive(pid), 'the resident waits for the end of the game', { pid });
} catch (e) { say(false, 'the check ran to its end', e.message.slice(0, 1500)); }
finally {
  await stays.ask('stopAll').catch(() => {});
  for (const a of agents) await a.kill().catch(() => {});
  if (out) fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  process.exit(rows.every(r => r.ok) ? 0 : 1);
}
