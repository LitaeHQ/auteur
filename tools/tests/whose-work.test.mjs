// trace.stop, hook.unwatch, hook.clear and capture.stop used to end whatever there was, whoever had begun it.
// Two clients at a simulator of this test's own, and capture.stop with a made-up helper.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..'), slot = `whose-${process.pid}`, dir = path.join(root, 'build', `sim-${slot}`);
let sim, owners;
before(async () => {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['auteur-sim.exe', 'ViceHook.dll', 'Auteur.asi']) fs.copyFileSync(path.join(root, process.env.AUTEUR_SIM_FROM ?? (f === 'Auteur.asi' ? 'addon/build' : 'build/sim'), f), path.join(dir, f));
  process.env.AUTEUR_SLOT = slot;
  sim = await (await import('../sim/session.mjs')).startSim();
  owners = await import('../check/check-owners.mjs');
});
after(async () => { await sim?.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('a trace is ended by the client that began it, by force, or when that client leaves', async () => { await owners.traceOwners(); });
test('the same for watches and for what they recorded', async () => { await owners.hookOwners(); });

test('the language: hooks.stop, hooks.clear and trace.stop act on their own client, and say whose the rest is', async () => {
  const host = new (await import('../../mcp/lang/host.mjs')).LanguageHost(), other = await owners.client('the-other');
  const run = async code => { const r = await host.run(code, { timeoutMs: 20000 }); assert.ok(r.ok, r.error); return r.value; };
  const running = async () => (await other.ask('hook.list')).value.watches.filter(w => w.running).map(w => w.name).sort();
  try {
    await other.ask('hook.watch', { name: 'theirs', natives: ['0x6C660BB25792A0F9'], for_ms: 60000 });
    await other.ask('trace.start', { duration: 60000 });
    await run(`await hooks.watch(['GET_ENTITY_COORDS'], { name: 'ours', for: 60000 })`);
    const said = await run(`const t = f => f().then(() => 'taken', e => e.message);
      return [await t(() => hooks.stop('theirs')), await t(() => hooks.clear('theirs')), await t(() => trace.stop()), await t(() => hooks.stop('theirs', { force: 'perhaps' })), await t(() => hooks.clear(undefined))]`);
    for (const s of said.slice(0, 3)) assert.match(s, /"the-other".*force: true/);
    assert.match(said[3], /force is true or false/);
    assert.match(said[4], /names nothing/);
    await run('await hooks.clear(); await hooks.stop()');
    assert.deepEqual(await running(), ['theirs']);
    await run(`await hooks.stop('theirs', { force: true }); await trace.stop({ force: true })`);
    assert.deepEqual(await running(), []);
    assert.equal((await other.ask('trace.status')).value.active, false);
  } finally { other.close(); }
});

test('capture.stop ends a clip of this client, and never one that somebody else waits for', async () => {
  const { install } = await import('../../mcp/lang/modules/capture.mjs');
  let clips = [], next = 0; const stopped = [];
  const cap = { built: () => true, status: () => ({ running: true, built: true }), stamp: () => 't', outPath: f => path.join(dir, f),
    call: async (cmd, q) => {
      if (cmd === 'clipStart') { const c = { clip: ++next, path: q.out }; clips.push(c); return { ...c, width: 1, height: 1, fps: 30, maxMs: 1 }; }
      if (cmd === 'still') return { black: false };
      if (cmd === 'clipStatus') return { clips };
      if (cmd === 'clipStop') { const id = q.clip ?? clips.at(-1)?.clip, c = clips.find(x => x.clip === id); if (!c) throw Error(`no clip ${id} is recording`); clips = clips.filter(x => x !== c); stopped.push(id); return { result: { clip: id, path: c.path, sound: 'off' } }; }
      throw Error('not made up here: ' + cmd);
    } };
  const ctx = { s: { h: { pid: 1 }, images: [] }, req: async () => ({ ok: false, state: 'unsupported', reason: 'made up' }), files: {}, GtaError: Error,
    Group: class {}, Entity: class {}, handleOf: x => x, sleep: ms => new Promise(r => setTimeout(r, ms)), me: {} };
  const { globals: { capture } } = install(ctx, cap), no = { sheetFrames: 0 }, start = () => capture.start({ audio: false });
  const one = await start(), two = await start(), three = await start();
  for (const lost of [undefined, null, '', NaN]) await assert.rejects(capture.stop(lost, no), /names nothing/, String(lost));
  await assert.rejects(capture.stop({ clip: two.clip, path: 'C:/elsewhere.mp4', owner: 'client "b"' }, no), /client "b"/);
  await assert.rejects(capture.stop({ clip: two.clip, path: 'C:/elsewhere.mp4' }, no), /another client/);
  await assert.rejects(capture.stop(99, no), /no clip 99/);
  assert.deepEqual(stopped, []);
  await capture.stop(); await capture.stop(one, no);  // the sheet of the first is asked for and refused, which is told in its answer
  assert.deepEqual(stopped, [three.clip, one.clip]);
  const waited = capture.clip({ seconds: 0.4, audio: false, sheetFrames: 0 });
  await new Promise(r => setTimeout(r, 100));
  await capture.stop();
  assert.equal(stopped.at(-1), two.clip, 'the newest is of a capture.clip that waits for it');
  await assert.rejects(capture.stop(), /capture\.clip/);
  await waited;
  await assert.rejects(capture.stop(), /records no clip/);
});
