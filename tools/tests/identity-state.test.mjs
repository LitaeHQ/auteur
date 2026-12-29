// state.set / get between clients: two processes of their own on one data folder, as two agents on one game are.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const GAME = 4242, STARTED = Number(process.env.STATE_STARTED) || Date.now() - 3600000;
if (process.env.STATE_CLIENT) {
  const { install } = await import('../../mcp/lang/modules/identity.mjs');
  class Entity { constructor(h) { this.handle = h; } }
  // One client: an engine of its own; `game` says which game process it is connected to.
  const s = { h: { pid: GAME, started: STARTED } }, client = () => install({ E: {}, s, typed: async h => new Entity(h), GtaError: Error, Entity, Ped: class extends Entity {}, Vehicle: class extends Entity {}, files: {} }).globals.state;
  let state = client();
  const does = {
    set: (k, v) => state.set(k, v), get: (k, or) => state.get(k, or), delete: k => state.delete(k), keys: () => state.keys(),
    game: (pid, started, instance) => { s.h = { pid, ...(started ? { started } : {}), instance }; },
    entity: async k => { await state.set(k, { car: new Entity('0x1:0x2') }); const v = await state.get(k); return [v.car instanceof Entity, v.car.handle]; },
    // Many writes without a pause; every value is long, so that half a file would show.
    burst: async (keys, who, n) => { for (let i = 0; i < n; i++) for (const k of keys) await state.set(k, { who, i, long: who.repeat(20000) }); },
    watch: async (k, n) => { const bad = []; let seen = 0; for (let i = 0; i < n; i++) { const v = await state.get(k); if (v === undefined) continue; seen++; if (v.long !== v.who.repeat(20000)) bad.push(i); } return { bad, seen }; },
  };
  process.on('message', async ([id, name, args]) => { try { process.send([id, null, await does[name](...args)]); } catch (e) { process.send([id, e.message]); } });
  process.send('ready');
} else {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-state-')), started = [];
  test.after(() => { for (const p of started) p.kill(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
  let folders = 0;
  const folder = () => path.join(root, String(++folders));
  const client = async dir => {
    const p = fork(fileURLToPath(import.meta.url), { env: { ...process.env, NODE_TEST_CONTEXT: '', STATE_CLIENT: '1', STATE_STARTED: String(STARTED), AUTEUR_DATA: dir }, execArgv: [] }), open = new Map(); let n = 0;
    started.push(p); await new Promise(r => p.once('message', r));
    p.on('message', ([id, err, v]) => { const [ok, no] = open.get(id); open.delete(id); err ? no(Error(err)) : ok(v); });
    return new Proxy({ kill: () => new Promise(r => { p.once('exit', r); p.kill('SIGKILL'); }) }, { get: (o, name) => name === 'then' ? undefined : o[name] ?? ((...args) => new Promise((ok, no) => { open.set(++n, [ok, no]); p.send([n, name, args]); })) });
  };
  const two = async dir => { const both = await Promise.all([client(dir), client(dir)]); for (const c of both) await c.keys(); return both; };  // each has looked before the other writes

  test('a client sees what another stored, changed and deleted since it last looked', async () => {
    const [a, b] = await two(folder());
    await a.set('stage', 1); assert.equal(await b.get('stage'), 1);
    await b.set('stage', 2); assert.equal(await a.get('stage'), 2);
    assert.equal(await a.delete('stage'), true); assert.equal(await b.get('stage', 'none'), 'none'); assert.equal(await b.delete('stage'), false);
  });
  test('two clients writing different keys at the same time lose none', async () => {
    const dir = folder(), [a, b] = await two(dir), of = who => Array.from({ length: 12 }, (_, i) => who + i);
    await Promise.all([a.burst(of('a'), 'a', 5), b.burst(of('b'), 'b', 5)]);
    const all = [...of('a'), ...of('b')].sort(), late = await client(dir);
    for (const c of [a, b, late]) assert.deepEqual((await c.keys()).sort(), all);
    for (const k of all) assert.equal((await late.get(k)).i, 4);
  });
  test('two clients writing the same key at the same time: one whole value, the same for everybody, and never half of one', async () => {
    const dir = folder(), [a, b] = await two(dir), eye = await client(dir);
    const [, , seen] = await Promise.all([a.burst(['same'], 'a', 150), b.burst(['same'], 'b', 150), eye.watch('same', 1500)]);
    assert.deepEqual(seen.bad, []); assert.ok(seen.seen > 0, 'the reader looked while they wrote');
    const [x, y, z] = [await a.get('same'), await b.get('same'), await (await client(dir)).get('same')];
    assert.equal(x.i, 149); assert.deepEqual(y, x); assert.deepEqual(z, x);
  });
  test('it outlives the client that wrote it, killed in the middle of writing too, and nobody is kept from writing after that', async () => {
    const dir = folder(), [a, b] = await two(dir);
    await a.set('kept', { n: 7 }); a.burst(['busy'], 'a', 100000).catch(() => {});
    while (!await b.get('busy')) await new Promise(r => setTimeout(r, 20));  // it is writing now
    await a.kill();
    const late = await client(dir), busy = await late.get('busy');
    assert.deepEqual(await late.get('kept'), { n: 7 }); assert.equal(busy.long, 'a'.repeat(20000));
    await b.set('busy', 1); assert.equal(await late.get('busy'), 1); assert.deepEqual((await late.keys()).sort(), ['busy', 'kept']);
  });
  test('it outlives a reload of the addon (the same game process), and another game process starts empty', async () => {
    const [a] = await two(folder());
    await a.set('x', 1); await a.game(GAME, STARTED, 'another instance of the addon'); assert.equal(await a.get('x'), 1);
    await a.game(GAME + 1, STARTED); assert.equal(await a.get('x', 'none'), 'none'); assert.deepEqual(await a.keys(), []);
  });
  test('a new game that gets the process number of an old one starts empty, and the old one\'s values are cleared away', async () => {
    const dir = folder(), [a, b] = await two(dir), all = path.join(dir, 'state');
    await a.set('x', 1); assert.equal(fs.readdirSync(all).length, 1);
    for (const c of [a, b]) await c.game(GAME, STARTED + 60000);
    assert.equal(await a.get('x', 'none'), 'none'); assert.equal(await b.get('x', 'none'), 'none'); assert.deepEqual(await a.keys(), []);
    await b.set('x', 2); assert.equal(await a.get('x'), 2); assert.equal(fs.readdirSync(all).length, 1);
    const late = await client(dir); await late.keys(); assert.equal(await a.get('x'), 2);  // still at the old game: it clears nothing newer
  });
  test('games that are gone are cleared away, one that still runs is left alone', async () => {
    const dir = folder(), all = path.join(dir, 'state'), gone = fork('-e', [''], { execArgv: [], stdio: 'ignore' }); await new Promise(r => gone.once('exit', r));
    const [here, dead] = [`${process.pid}-5`, `${gone.pid}-5`];
    for (const d of [here, dead, String(gone.pid)]) { fs.mkdirSync(path.join(all, d), { recursive: true }); fs.writeFileSync(path.join(all, d, 'k.json'), '{"key":"k","value":1}'); }
    const a = await client(dir); await a.set('x', 1);
    assert.deepEqual(fs.readdirSync(all).sort(), [here, `${GAME}-${STARTED}`].sort());
  });
  test('an addon that does not say when the game started still keeps values', async () => {
    const [a, b] = await two(folder()); for (const c of [a, b]) await c.game(GAME);
    await a.set('x', 1); assert.equal(await b.get('x'), 1);
  });
  test('entities come back as entities, and any text is a key', async () => {
    const [a, b] = await two(folder());
    assert.deepEqual(await a.entity('getaway'), [true, '0x1:0x2']);
    for (const k of ['../up', 'a/b:c*?', 'Case', 'case', '__proto__', '', 'é'.repeat(400)]) { await a.set(k, k + '!'); assert.equal(await b.get(k), k + '!'); }
    assert.equal((await b.keys()).length, 8);
  });
  test('what an earlier version kept for this game (state.json) is still there, and never comes back once deleted', async () => {
    const dir = folder(); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ pid: GAME, values: { old: [1, 2], gone: 3 } }));
    const [a, b] = await two(dir);
    assert.deepEqual(await b.get('old'), [1, 2]); assert.equal(await a.delete('gone'), true);
    assert.deepEqual(await (await client(dir)).keys(), ['old']);
    // The same file, written before this game started: it was a former game with the same process number.
    const other = folder(), one = path.join(other, 'state.json'); fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(one, JSON.stringify({ pid: GAME, values: { old: 1 } })); fs.utimesSync(one, new Date(STARTED - 5000), new Date(STARTED - 5000));
    assert.deepEqual(await (await client(other)).keys(), []); assert.equal(fs.existsSync(one), false);
  });
}
