// What a script takes from the game goes back when the script is over: when it returned, when it failed, and when its
// connection dropped (addon/src/runtime/borrowed.cpp). Asked of the addon itself, in a simulator of this test's own.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..'), slot = `borrowed-${process.pid}`, dir = path.join(root, 'build', `sim-${slot}`);
let sim, host, LanguageHost;
const NATIVE = { PIN_INTERIOR_IN_MEMORY: '0x4097FE9742C2CC15', UNPIN_INTERIOR: '0x7EB09FAAF802E5F4' };
before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(root, process.env.AUTEUR_SIM_FROM ?? (f === 'Auteur.asi' ? 'addon/build' : 'build/sim'), f), path.join(dir, f));
  process.env.AUTEUR_SLOT = slot;
  sim = await (await import('../sim/session.mjs')).startSim();
  ({ LanguageHost } = await import('../../mcp/lang/host.mjs'));
  host = new LanguageHost();
});
after(async () => { await sim?.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

const TAKE = `await native.call('SET_FOCUS_POS_AND_VEL', [100, 100, 20], [0, 0, 0]); await native.call('PIN_INTERIOR_IN_MEMORY', 1234); await native.call('SET_STREAMING', false);`;
const call = (by, name, ...args) => sim.bridge.request('batch', { by, steps: [{ op: 'call', id: NATIVE[name], args }] });
const held = async () => (await sim.bridge.request('borrowed.list', {})).value.borrowed.map(b => b.what).sort();
const settled = async want => { const until = Date.now() + 5000; let now; do { now = await held(); } while (now.join() !== want.join() && Date.now() < until); assert.deepEqual(now, want); };
const ALL = ['interior', 'streaming focus', 'streaming switched off'];

test('a script that returns has given back what it took', async () => {
  const r = await host.run(`${TAKE} return 1`, { timeoutMs: 20000 });
  assert.ok(r.ok, r.error);
  await settled([]);
});

test('so has a script that failed', async () => {
  const r = await host.run(`${TAKE} throw new Error('on purpose')`, { timeoutMs: 20000 });
  assert.match(r.error, /on purpose/);
  await settled([]);
});

test('what the script gave back itself is off the list at once', async () => {
  await call('a', 'PIN_INTERIOR_IN_MEMORY', 77);
  assert.deepEqual(await held(), ['interior']);
  await call('a', 'UNPIN_INTERIOR', 77);
  assert.deepEqual(await held(), []);
});

test('a thing two scripts hold goes back with the last of them', async () => {
  await call('a', 'PIN_INTERIOR_IN_MEMORY', 88);
  await call('b', 'PIN_INTERIOR_IN_MEMORY', 88);
  assert.equal((await held()).length, 2);
  await sim.bridge.request('borrowed.over', { by: 'a' });
  assert.deepEqual(await held(), ['interior']);
  await sim.bridge.request('borrowed.over', { by: 'b' });
  assert.deepEqual(await held(), []);
});

test('a connection that drops in the middle of a script gives it all back', async () => {
  const other = new LanguageHost();
  const run = other.run(`${TAKE} log('taken'); await sleep(15000)`, { timeoutMs: 20000 }).catch(() => {});
  await settled(ALL);
  other.close();
  await settled([]);
  await run;
});
