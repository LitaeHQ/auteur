// What stays in the game can do no lasting harm (mcp/resident/): a script that fails again and again, hangs, or takes too much
// memory or processor time is switched off and says why; so is what crashed the game; and one key ends everything.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { alive, built, game, until } from './resident-kit.mjs';

let G, sim, stays;
const only = { skip: built ? false : 'the simulator is not built' }, crashLog = () => path.join(G.dir, 'crashes.log');
before(async () => {
  if (!built) return;
  G = await game('limits', { AUTEUR_STAYS_HEAP_MB: '200', AUTEUR_STAYS_BUSY_S: '8' }); process.env.AUTEUR_CRASH_LOG = crashLog();
  sim = await G.start(); const { Stays } = await import('../../mcp/resident/client.mjs'); stays = new Stays(sim.bridge);
});
after(async () => { await sim?.stop().catch(() => {}); G?.clean(); });

const script = (name, code, more) => stays.keep({ kind: 'script', name, spec: { code }, by: 'a test', ...more });
const row = async name => (await stays.list()).find(r => r.name === name);
const off = (name, ms) => until(`${name} is switched off`, async () => { const r = await row(name); return r?.state === 'off' && r; }, ms);
const cars = async () => (await sim.bridge.request('ledger.list', { kind: 'vehicle' })).entities.length;

test('four that do harm at once: each is switched off for its own reason, and one beside them runs on', only, async () => {
  await script('good', 'while (true) await sleep(200)');
  // Started one after the other: each needs a second of work to load the language.
  await script('fails', 'await spawn.vehicle("emperor", { inside: false, keepPrevious: true }); await sleep(3000); throw new Error("no more fuel")');
  await script('hangs', 'await sleep(2500); while (true) {}');
  await script('eats', 'const all = []; await sleep(2500); while (true) { all.push(new Array(1e6).fill(all.length + 0.5)); await sleep(1); }');
  await script('burns', 'while (true) { const end = Date.now() + 150; while (Date.now() < end); await sleep(1); }');
  const [f, h, e, b] = await Promise.all([off('fails', 45000), off('hangs', 45000), off('eats', 45000), off('burns', 45000)]);
  assert.match(f.error, /failed 3 times.*no more fuel/s); assert.match(h.error, /never gave control back/); assert.match(e.error, /more than 200 MB/); assert.match(b.error, /% of a processor core/);
  // It is off first, and then what it made is taken back.
  await until('no car is left of three tries', async () => (await cars()) === 0, 10000);
  assert.equal((await row('good')).state, 'running');
  await stays.ask('stopAll');
});

test('a rule whose call fails is switched off, and says which', only, async () => {
  await stays.keep({ kind: 'rule', name: 'wrong', spec: { steps: [{ op: 'call', id: '0x1234', args: [] }], every: 0 } });
  assert.ok((await off('wrong', 8000)).error); await stays.ask('stopAll');
});

test('the key, held for three seconds, ends everything that stays; a short press ends nothing', only, async () => {
  await script('with a car', `const c = await spawn.vehicle("emperor", { inside: false, keepPrevious: true }); while (true) await sleep(200)`);
  await stays.keep({ kind: 'rule', name: 'beat', spec: { steps: [], every: 100 } });
  await until('its car', async () => (await cars()) === 1);
  const key = half => sim.bridge.request('key', { key: 8, only: half });
  await key('down'); await new Promise(r => setTimeout(r, 1200)); await key('up'); await new Promise(r => setTimeout(r, 1500));
  assert.equal((await row('beat')).state, 'running');
  await key('down'); await until('all ended', async () => (await stays.list()).every(r => r.state !== 'running'), 8000); await key('up');
  assert.equal(await cars(), 0);
});

test('what was at work when the game crashed stays off; what only waited may begin again', only, async () => {
  await script('at work', 'while (true) await world.scan({ radius: 200 })');
  await script('waits', 'while (true) await sleep(500)');
  const { pid } = await stays.ask('info'), h = sim.bridge.hello, key = `${h.pid}-${h.started}`;
  await new Promise(r => setTimeout(r, 1500));
  sim.kill(); fs.writeFileSync(crashLog(), `unix time ${Math.floor(Date.now() / 1000)}, process ${h.pid}\nunhandled exception 0xc0000005 at game+0x1\n`);
  await until('the resident ends', () => !alive(pid), 10000);
  const kept = JSON.parse(fs.readFileSync(path.join(process.env.AUTEUR_DATA, 'stays', `${key}.json`), 'utf8')), of = n => kept.things.find(t => t.name === n);
  assert.equal(kept.ended.crashed, true);
  assert.match(of('at work').off ?? 'on', /the game crashed while .* was under way/); assert.equal(of('waits').off, null); assert.equal(of('waits').crashes, 1);
});
